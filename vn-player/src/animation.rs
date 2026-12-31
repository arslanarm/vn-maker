//! Animation atlas manifest, deterministic playback and LRU bookkeeping.
//! Pure (no macroquad) so timing/mode/LRU behaviour is unit-tested.
#![allow(dead_code)]

use std::collections::BTreeMap;

use crate::SUPPORTED_ANIMATIONS_VERSION;
pub use vn_core::animation::manifest::{
    AnimationEntry as AnimationDef, AnimationFrame, AnimationsManifest,
};
use vn_core::animation::AnimationMode;

pub const ATLAS_BUDGET_BYTES: usize = 96 * 1024 * 1024;

/// Convenience accessors over the shared `vn-core` manifest entry.
pub trait AnimationExt {
    fn delay_ms(&self, frame: usize) -> f64;
    fn logical_dimensions(&self) -> (u32, u32);
    fn stop_frame(&self) -> usize;
}

impl AnimationExt for AnimationDef {
    fn delay_ms(&self, frame: usize) -> f64 {
        self.frames
            .get(frame)
            .map(|f| f.delay_ms.max(1) as f64)
            .unwrap_or(80.0)
    }

    fn logical_dimensions(&self) -> (u32, u32) {
        let [w, h] = self.logical_size;
        (w.max(1), h.max(1))
    }

    fn stop_frame(&self) -> usize {
        match self.mode {
            AnimationMode::Once => self
                .rest_frame
                .or(self.frames.len().checked_sub(1).map(|i| i as u32))
                .unwrap_or(0) as usize,
            AnimationMode::Loop | AnimationMode::PingPong => {
                self.loop_start
                    .min(self.frames.len().saturating_sub(1) as u32) as usize
            }
        }
    }
}

/// Parse `animations.json`; refuses future versions and malformed frames.
pub fn parse_manifest(bytes: &[u8]) -> Result<AnimationsManifest, String> {
    let manifest: AnimationsManifest = serde_json::from_slice(bytes)
        .map_err(|error| format!("invalid animations.json: {error}"))?;
    if manifest.animations_version > SUPPORTED_ANIMATIONS_VERSION {
        return Err(format!(
            "animations_version {} is newer than supported version {}",
            manifest.animations_version, SUPPORTED_ANIMATIONS_VERSION
        ));
    }
    for (path, def) in &manifest.animations {
        if def.frames.is_empty() {
            return Err(format!("animation `{path}` has no frames"));
        }
        if def.loop_start as usize >= def.frames.len() {
            return Err(format!("animation `{path}` loop_start is out of range"));
        }
        if let Some(rest) = def.rest_frame {
            if rest as usize >= def.frames.len() {
                return Err(format!("animation `{path}` rest_frame is out of range"));
            }
        }
        for frame in &def.frames {
            if frame.w == 0 || frame.h == 0 {
                return Err(format!("animation `{path}` has an empty frame"));
            }
        }
    }
    Ok(manifest)
}

/// Runtime playback for one animation instance. Phase is never saved.
#[derive(Clone, Debug, PartialEq)]
pub struct Playback {
    pub frame: usize,
    pub elapsed_ms: f64,
    pub direction: i32,
    pub done: bool,
}

impl Playback {
    /// Natural start: loops at loop_start, ping-pong at loop_start, once at 0.
    pub fn start(def: &AnimationDef) -> Self {
        let start = match def.mode {
            AnimationMode::Once => 0,
            AnimationMode::Loop | AnimationMode::PingPong => {
                (def.loop_start as usize).min(def.frames.len() - 1)
            }
        };
        Playback {
            frame: start,
            elapsed_ms: 0.0,
            direction: 1,
            done: false,
        }
    }

    /// Deterministic settled state after load/rollback/still:
    /// once -> rest/last, loop/ping_pong -> loop_start.
    pub fn settled(def: &AnimationDef) -> Self {
        Playback {
            frame: def.stop_frame(),
            elapsed_ms: 0.0,
            direction: 1,
            done: def.mode == AnimationMode::Once,
        }
    }

    /// `reduce_motion`: rest_frame ?? 0 (static).
    pub fn reduced(def: &AnimationDef) -> Self {
        Playback {
            frame: def.rest_frame.unwrap_or(0).min(def.frames.len() as u32 - 1) as usize,
            elapsed_ms: 0.0,
            direction: 1,
            done: true,
        }
    }

    pub fn advance(&mut self, def: &AnimationDef, dt_ms: f64) {
        if self.done || def.frames.len() <= 1 {
            if def.mode == AnimationMode::Once && !self.done {
                self.done = true;
            }
            return;
        }
        // dt is clamped to <= 100 ms per frame to avoid huge jumps after a
        // tab switch / focus loss.
        self.elapsed_ms += dt_ms.clamp(0.0, 100.0);
        let count = def.frames.len();
        let loop_start = (def.loop_start as usize).min(count - 1);
        let mut guard = 0;
        while self.elapsed_ms >= def.delay_ms(self.frame) && guard < 1024 {
            self.elapsed_ms -= def.delay_ms(self.frame);
            guard += 1;
            match def.mode {
                AnimationMode::Once => {
                    let stop = def.stop_frame();
                    if self.frame + 1 < count {
                        self.frame += 1;
                    } else {
                        self.frame = stop;
                        self.done = true;
                        break;
                    }
                }
                AnimationMode::Loop => {
                    if self.frame + 1 < count {
                        self.frame += 1;
                    } else {
                        self.frame = loop_start;
                    }
                }
                AnimationMode::PingPong => {
                    if count == 1 {
                        break;
                    }
                    if self.direction >= 0 {
                        if self.frame + 1 < count {
                            self.frame += 1;
                        } else {
                            self.direction = -1;
                            self.frame = count.saturating_sub(2).max(loop_start);
                        }
                    } else if self.frame > loop_start {
                        self.frame -= 1;
                    } else {
                        self.direction = 1;
                        self.frame = (loop_start + 1).min(count - 1);
                    }
                }
            }
            if self.done {
                break;
            }
        }
    }
}

/// Pure LRU index: tracks resident atlas sizes and returns keys evicted to fit
/// the byte budget.
#[derive(Debug)]
pub struct LruIndex {
    budget: usize,
    clock: u64,
    entries: BTreeMap<String, (usize, u64)>,
}

impl LruIndex {
    pub fn new(budget: usize) -> Self {
        LruIndex {
            budget,
            clock: 0,
            entries: BTreeMap::new(),
        }
    }

    pub fn total_bytes(&self) -> usize {
        self.entries.values().map(|(bytes, _)| bytes).sum()
    }

    pub fn contains(&self, key: &str) -> bool {
        self.entries.contains_key(key)
    }

    /// Mark `key` resident and most-recently-used; returns evicted keys (never
    /// the key just touched unless it alone exceeds the budget).
    pub fn touch(&mut self, key: &str, bytes: usize) -> Vec<String> {
        self.clock += 1;
        self.entries.insert(key.to_string(), (bytes, self.clock));
        let mut evicted = Vec::new();
        while self.total_bytes() > self.budget {
            let Some((victim, _)) = self
                .entries
                .iter()
                .filter(|(candidate, _)| candidate.as_str() != key)
                .min_by_key(|(_, (_, used))| *used)
                .map(|(name, value)| (name.clone(), *value))
            else {
                break;
            };
            self.entries.remove(&victim);
            evicted.push(victim);
        }
        evicted
    }

    pub fn remove(&mut self, key: &str) {
        self.entries.remove(key);
    }
}

/// Per-instance once-per-frame guard: each animation advances at most once in
/// a rendered frame, even if the frame is drawn twice (e.g. thumbnail capture).
#[derive(Debug, Default)]
pub struct AdvanceTracker {
    frame: u64,
    last: BTreeMap<String, u64>,
}

impl AdvanceTracker {
    pub fn begin_frame(&mut self) {
        self.frame += 1;
    }

    pub fn current_frame(&self) -> u64 {
        self.frame
    }

    /// True when `instance` has not advanced in the current frame yet.
    pub fn should_advance(&mut self, instance: &str) -> bool {
        if self.last.get(instance) == Some(&self.frame) {
            false
        } else {
            self.last.insert(instance.to_string(), self.frame);
            true
        }
    }
}

/// Queue for deferred atlas decoding: at most one atlas is decoded per frame,
/// so a cache miss draws a fallback this frame and the animation appears on the
/// next frame (no synchronous PNG decode mid-line).
#[derive(Debug, Default)]
pub struct AtlasQueue {
    queue: Vec<String>,
}

impl AtlasQueue {
    pub fn request(&mut self, atlas: &str) {
        if !self.queue.iter().any(|item| item == atlas) {
            self.queue.push(atlas.to_string());
        }
    }

    pub fn is_empty(&self) -> bool {
        self.queue.is_empty()
    }

    pub fn next(&mut self) -> Option<String> {
        if self.queue.is_empty() {
            None
        } else {
            Some(self.queue.remove(0))
        }
    }
}

/// Phase for the shared animation instant decision.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum InstantPhase {
    Running,
    Settled,
    Still,
}

/// One shared decision for which playback state an asset animation starts/resumes in.
/// `reduce_motion` always wins: `Playback::reduced` (`rest_frame ?? 0`).
pub fn instant_for(
    def: &AnimationDef,
    phase: InstantPhase,
    still: bool,
    reduce_motion: bool,
) -> Playback {
    if reduce_motion {
        Playback::reduced(def)
    } else if phase == InstantPhase::Running && !still {
        Playback::start(def)
    } else {
        Playback::settled(def)
    }
}

/// Step one animation instance. Tracks the reduce_motion flag so toggling on
/// snaps to reduced immediately, and toggling off resumes from a deterministic
/// start (`Playback::start` while running, `Playback::settled` otherwise).
#[allow(clippy::too_many_arguments)]
pub fn step_playback(
    tracked: Option<(&str, &Playback, bool)>,
    asset: &str,
    def: &AnimationDef,
    phase: InstantPhase,
    still: bool,
    reduce_motion: bool,
    dt_ms: f64,
    advance: bool,
) -> (Playback, bool) {
    let same = tracked.is_some_and(|(path, _, _)| path == asset);
    let flag_changed = tracked.is_some_and(|(_, _, reduced)| reduced != reduce_motion);
    let resuming = !same || flag_changed || tracked.is_none();
    let mut playback = if resuming {
        instant_for(def, phase, still, reduce_motion)
    } else {
        tracked.expect("checked above").1.clone()
    };
    if reduce_motion {
        playback = Playback::reduced(def);
    } else if phase == InstantPhase::Running && !still && advance && !resuming {
        playback.advance(def, dt_ms);
    }
    (playback, reduce_motion)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn def(
        mode: AnimationMode,
        delays: &[u32],
        loop_start: u32,
        rest: Option<u32>,
    ) -> AnimationDef {
        AnimationDef {
            atlas: "atlas.png".into(),
            frames: delays
                .iter()
                .enumerate()
                .map(|(i, delay)| AnimationFrame {
                    x: i as u32 * 10,
                    y: 0,
                    w: 10,
                    h: 10,
                    delay_ms: *delay,
                })
                .collect(),
            logical_size: [10, 10],
            mode,
            loop_start,
            rest_frame: rest,
        }
    }

    #[test]
    fn once_steps_to_last_and_holds_rest() {
        let d = def(AnimationMode::Once, &[50, 50, 50], 0, Some(1));
        let mut p = Playback::start(&d);
        assert_eq!(p.frame, 0);
        p.advance(&d, 50.0);
        assert_eq!(p.frame, 1);
        p.advance(&d, 50.0);
        assert_eq!(p.frame, 2);
        p.advance(&d, 50.0);
        assert!(p.done);
        assert_eq!(p.frame, 1, "once stops at rest_frame");
    }

    #[test]
    fn loop_wraps_to_loop_start() {
        let d = def(AnimationMode::Loop, &[40, 40, 40], 1, None);
        let mut p = Playback::start(&d);
        assert_eq!(p.frame, 1);
        p.advance(&d, 40.0);
        assert_eq!(p.frame, 2);
        p.advance(&d, 40.0);
        assert_eq!(p.frame, 1);
    }

    #[test]
    fn ping_pong_bounces() {
        let d = def(AnimationMode::PingPong, &[50, 50, 50], 0, None);
        let mut p = Playback::start(&d);
        p.advance(&d, 50.0);
        assert_eq!(p.frame, 1);
        p.advance(&d, 50.0);
        assert_eq!(p.frame, 2);
        p.advance(&d, 50.0);
        assert_eq!(p.frame, 1);
        p.advance(&d, 50.0);
        assert_eq!(p.frame, 0);
    }

    #[test]
    fn dt_is_clamped_to_100ms() {
        let d = def(AnimationMode::Loop, &[100, 100, 100], 0, None);
        let mut p = Playback::start(&d);
        p.advance(&d, 10_000.0);
        assert_eq!(p.frame, 1, "a huge dt advances at most ~one 100ms frame");
    }

    #[test]
    fn settled_and_reduced_are_deterministic() {
        let once = def(AnimationMode::Once, &[50, 50, 50], 0, Some(2));
        assert_eq!(Playback::settled(&once).frame, 2);
        assert!(Playback::settled(&once).done);
        assert_eq!(Playback::reduced(&once).frame, 2);
        let looped = def(AnimationMode::Loop, &[50, 50, 50], 1, None);
        assert_eq!(Playback::settled(&looped).frame, 1);
        assert_eq!(Playback::reduced(&looped).frame, 0);
    }

    #[test]
    fn settled_loop_starts_playing_but_once_holds() {
        let looped = def(AnimationMode::Loop, &[50, 50, 50], 1, None);
        let mut p = Playback::settled(&looped);
        assert_eq!(p.frame, 1);
        p.advance(&looped, 50.0);
        assert_eq!(p.frame, 2, "loaded loop animation continues playing");
        let once = def(AnimationMode::Once, &[50, 50, 50], 0, Some(2));
        let mut p = Playback::settled(&once);
        p.advance(&once, 100.0);
        assert_eq!(p.frame, 2, "loaded once animation holds rest");
    }

    #[test]
    fn every_instance_advances_once_per_frame() {
        let mut tracker = AdvanceTracker::default();
        let mut bg = 0usize;
        let mut sprite = 0usize;
        for _ in 0..5 {
            tracker.begin_frame();
            if tracker.should_advance("bg") {
                bg += 1;
            }
            if tracker.should_advance("sprite:anna") {
                sprite += 1;
            }
            // Drawing the same instance a second time in the same frame must not advance it.
            assert!(!tracker.should_advance("bg"));
            assert!(!tracker.should_advance("sprite:anna"));
        }
        assert_eq!(bg, 5);
        assert_eq!(sprite, 5);
    }

    #[test]
    fn atlas_queue_decodes_one_per_frame_and_dedupes() {
        let mut queue = AtlasQueue::default();
        assert_eq!(queue.next(), None);
        queue.request("a");
        queue.request("a");
        queue.request("b");
        assert_eq!(queue.next().as_deref(), Some("a"));
        assert_eq!(queue.next().as_deref(), Some("b"));
        assert_eq!(queue.next(), None);
    }

    #[test]
    fn lru_evicts_least_recently_used_by_bytes() {
        let mut lru = LruIndex::new(100);
        assert!(lru.touch("a", 40).is_empty());
        assert!(lru.touch("b", 40).is_empty());
        lru.touch("a", 40); // a is now newer
        assert_eq!(lru.touch("c", 40), vec!["b".to_string()]);
        assert!(lru.contains("a"));
        assert!(!lru.contains("b"));
    }

    #[test]
    fn fixture_manifest_and_atlas_parse() {
        let manifest = parse_manifest(include_bytes!(
            "../tests/fixtures/animations/animations.json"
        ))
        .expect("fixture manifest");
        let def = manifest
            .animations
            .get("assets/images/test.anim.json")
            .expect("fixture entry");
        assert_eq!(def.frames.len(), 2);
        assert_eq!(def.logical_dimensions(), (32, 32));
        assert_eq!(def.frames[1].x, 38);
        let atlas = include_bytes!("../tests/fixtures/animations/atlas_0.png");
        assert_eq!(&atlas[1..4], b"PNG");
    }

    #[test]
    fn manifest_parser_rejects_future_versions_and_bad_frames() {
        let ok = parse_manifest(
            br#"{"animations_version":1,"animations":{"a.anim.json":{"atlas":"atlas.png","frames":[{"x":0,"y":0,"w":10,"h":10,"delay_ms":50}],"logical_size":[10,10],"mode":"loop"}}}"#,
        )
        .unwrap();
        assert_eq!(ok.animations.len(), 1);
        assert!(parse_manifest(br#"{"animations_version":2,"animations":{}}"#).is_err());
        assert!(parse_manifest(
            br#"{"animations_version":1,"animations":{"a.anim.json":{"atlas":"atlas.png","frames":[]}}}"#
        )
        .is_err());
    }
    #[test]
    fn instant_for_reduce_motion_and_modes() {
        for mode in [
            AnimationMode::Once,
            AnimationMode::Loop,
            AnimationMode::PingPong,
        ] {
            let d = def(mode, &[50, 50, 50], 1, Some(2));
            let reduced = instant_for(&d, InstantPhase::Running, false, true);
            assert_eq!(reduced.frame, 2, "reduce_motion always uses rest_frame");
            assert!(reduced.done);
            let running = instant_for(&d, InstantPhase::Running, false, false);
            let expected_start = if mode == AnimationMode::Once { 0 } else { 1 };
            assert_eq!(running.frame, expected_start);
            assert!(!running.done);
            let settled = instant_for(&d, InstantPhase::Settled, false, false);
            assert_eq!(settled.frame, d.stop_frame());
        }
        let d = def(AnimationMode::Loop, &[50, 50], 0, None);
        let still = instant_for(&d, InstantPhase::Running, true, false);
        assert_eq!(still.frame, d.stop_frame());
    }

    #[test]
    fn step_playback_toggles_reduce_motion_both_ways() {
        let d = def(AnimationMode::Loop, &[100, 100, 100, 100], 0, Some(1));
        let mut tracked: Option<(String, Playback, bool)> = None;
        let phase = InstantPhase::Running;
        let run = |tracked: &mut Option<(String, Playback, bool)>, rm: bool, advance: bool| {
            let tup = tracked.as_ref().map(|(a, p, r)| (a.as_str(), p, *r));
            let (p, flag) = step_playback(tup, "a.anim.json", &d, phase, false, rm, 100.0, advance);
            *tracked = Some(("a.anim.json".into(), p.clone(), flag));
            p.frame
        };
        // on: advancing N ms never changes the reduced frame
        let f1 = run(&mut tracked, true, true);
        run(&mut tracked, true, true);
        assert_eq!(run(&mut tracked, true, true), f1);
        // off: resumes from deterministic start and animates
        let f_off = run(&mut tracked, false, true);
        assert_eq!(f_off, Playback::start(&d).frame);
        assert_ne!(run(&mut tracked, false, true), f_off);
        // on again: snap back to reduced
        assert_eq!(run(&mut tracked, true, true), f1);
    }
}
