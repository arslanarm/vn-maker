//! Talking-animation state synced to the rich-text typewriter. Pure timing
//! logic (fake-clock unit tests); runtime.rs only feeds the cue and draws the
//! returned frame.

use std::collections::BTreeMap;

use crate::animation::{AnimationDef, Playback};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cue {
    /// Typewriter is revealing characters (not paused).
    Running,
    /// A `{w}` pause: hold the current talk frame.
    Paused,
    /// Line finished, clicked, instant speed/skip, reduce motion, or no speaker.
    Rest,
}

impl Default for Cue {
    fn default() -> Self {
        Cue::Rest
    }
}

struct Rep {
    asset: String,
    playback: Playback,
    resting: bool,
    was_active: bool,
    last_frame: u64,
    cut_seen: u64,
}

#[derive(Default)]
pub struct Talk {
    reps: BTreeMap<String, Rep>,
    cuts: BTreeMap<String, u64>,
    active_speaker: Option<String>,
    cue: Cue,
    frame_id: u64,
    dt_ms: f64,
    still: bool,
}

/// Talk stop frame for every mode: `rest_frame ?? last` (never `loop_start`).
pub fn talk_stop_frame(def: &AnimationDef) -> usize {
    let len = def.frames.len();
    if len == 0 {
        return 0;
    }
    def.rest_frame
        .map(|r| r as usize)
        .filter(|&r| r < len)
        .unwrap_or(len - 1)
}

fn start_at_zero() -> Playback {
    Playback {
        frame: 0,
        elapsed_ms: 0.0,
        direction: 1,
        done: false,
    }
}

impl Talk {
    pub fn new() -> Self {
        Self::default()
    }

    /// Start of a rendered frame; `speaker` is the character id of the current
    /// Line or `None` for narration/choices/end/menus.
    pub fn begin_frame(&mut self, speaker: Option<&str>, cue: Cue, dt_ms: f64, still: bool) {
        self.frame_id += 1;
        self.active_speaker = speaker.map(str::to_string);
        self.cue = if still { Cue::Rest } else { cue };
        self.dt_ms = dt_ms.max(0.0);
        self.still = still;
    }

    /// Reset on new game / load / rollback; the next draw shows stop frames for
    /// the current speaker only, all other representations use base/idle.
    pub fn reset(&mut self) {
        self.reps.clear();
        self.cuts.clear();
        self.active_speaker = None;
        self.cue = Cue::Rest;
    }

    /// Hide/remove a representation: its talk memory (and held stop frame) ends.
    pub fn forget_rep(&mut self, rep: &str) {
        self.reps.remove(rep);
    }

    /// A repeated `insert_show` with the same id is a cut. If its character is
    /// speaking, every talk animation of that character restarts at frame 0;
    /// otherwise the insert shows its base/idle animation again.
    pub fn note_insert_cut(&mut self, character: Option<&str>, rep: &str) {
        let Some(character) = character else {
            self.reps.remove(rep);
            return;
        };
        if self.active_speaker.as_deref() == Some(character)
            && matches!(self.cue, Cue::Running | Cue::Paused)
        {
            *self.cuts.entry(character.to_string()).or_insert(0) += 1;
        } else {
            self.reps.remove(rep);
        }
    }

    /// Frame index for one character representation, or `None` when this
    /// representation has not talked for its current expression yet (the
    /// caller draws the base expression / idle animation). Only the speaker's
    /// current talk engages/animates; after it spoke, its stop frame is held
    /// until expression change, hide, or a cut without speech.
    pub fn frame_for(
        &mut self,
        rep: &str,
        character: &str,
        asset: &str,
        def: &AnimationDef,
    ) -> Option<usize> {
        if def.frames.is_empty() {
            return Some(0);
        }
        let active = self.active_speaker.as_deref() == Some(character);
        let cue = if active { self.cue } else { Cue::Rest };
        let cut_gen = self.cuts.get(character).copied().unwrap_or(0);
        let frame_id = self.frame_id;
        let dt_ms = self.dt_ms;
        let still = self.still;
        let stop = talk_stop_frame(def);

        // Expression change ends any held talk frame for this representation.
        let stale = self
            .reps
            .get(rep)
            .is_some_and(|existing| existing.asset != asset);
        if stale {
            self.reps.remove(rep);
        }

        if !self.reps.contains_key(rep) {
            if !active {
                return None;
            }
            self.reps.insert(
                rep.to_string(),
                Rep {
                    asset: asset.to_string(),
                    playback: start_at_zero(),
                    resting: false,
                    was_active: true,
                    last_frame: frame_id,
                    cut_seen: cut_gen,
                },
            );
        }
        let r = self.reps.get_mut(rep)?;
        if r.cut_seen != cut_gen {
            r.cut_seen = cut_gen;
            r.playback = start_at_zero();
            r.resting = false;
            r.last_frame = frame_id;
        }
        let was_active = r.was_active;
        r.was_active = active;

        if active && !was_active {
            // Same character speaking again (or first frame after load): frame 0.
            r.playback = start_at_zero();
            r.resting = false;
            r.last_frame = frame_id;
        } else if active && r.resting && cue == Cue::Running {
            // New page/talk begins after a rest: start from frame 0 again.
            r.playback = start_at_zero();
            r.resting = false;
            r.last_frame = frame_id;
        }

        if cue == Cue::Rest {
            if !r.resting {
                r.playback.frame = stop;
                r.playback.elapsed_ms = 0.0;
                r.playback.done = true;
                r.resting = true;
            }
        } else {
            r.resting = false;
            if cue == Cue::Running && !still && r.last_frame != frame_id {
                r.last_frame = frame_id;
                r.playback.advance(def, dt_ms);
            }
        }
        Some(r.playback.frame.min(def.frames.len() - 1))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::animation::AnimationFrame;
    use vn_core::animation::AnimationMode;

    fn make_def(mode: AnimationMode, rest: Option<u32>) -> AnimationDef {
        AnimationDef {
            atlas: "atlas.png".into(),
            frames: (0..4)
                .map(|i| AnimationFrame {
                    x: i * 10,
                    y: 0,
                    w: 10,
                    h: 10,
                    delay_ms: 100,
                })
                .collect(),
            logical_size: [10, 10],
            mode,
            loop_start: 1,
            rest_frame: rest,
        }
    }

    fn frame_opt(t: &mut Talk, def: &AnimationDef, cue: Cue, dt_ms: f64) -> Option<usize> {
        t.begin_frame(Some("anna"), cue, dt_ms, false);
        t.frame_for("sprite:anna", "anna", "talk.json", def)
    }

    fn frame(t: &mut Talk, def: &AnimationDef, cue: Cue, dt_ms: f64) -> usize {
        frame_opt(t, def, cue, dt_ms).expect("speaker is engaged")
    }

    #[test]
    fn once_starts_at_zero_once_and_holds_rest_or_last() {
        let def = make_def(AnimationMode::Once, Some(2));
        let mut t = Talk::new();
        assert_eq!(
            frame(&mut t, &def, Cue::Running, 100.0),
            0,
            "first rendered frame is 0"
        );
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 1);
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 2);
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 3);
        assert_eq!(
            frame(&mut t, &def, Cue::Running, 100.0),
            2,
            "holds rest frame"
        );
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 2);

        let last = make_def(AnimationMode::Once, None);
        let mut t = Talk::new();
        for _ in 0..10 {
            frame(&mut t, &last, Cue::Running, 100.0);
        }
        assert_eq!(
            frame(&mut t, &last, Cue::Running, 100.0),
            3,
            "no rest frame holds last"
        );
    }

    #[test]
    fn loop_and_ping_pong_start_at_zero_cycle_then_stop_frame() {
        let loop_def = make_def(AnimationMode::Loop, None);
        let mut t = Talk::new();
        // 0 drawn first; then wraps to loop_start (1): 0,1,2,3,1,2
        let seq: Vec<usize> = (0..6)
            .map(|_| frame(&mut t, &loop_def, Cue::Running, 100.0))
            .collect();
        assert_eq!(seq, vec![0, 1, 2, 3, 1, 2]);
        // talk stop for a loop without rest_frame is last (3), not loop_start.
        assert_eq!(frame(&mut t, &loop_def, Cue::Rest, 100.0), 3);

        // Explicit rest_frame wins for every mode.
        let loop_rest = make_def(AnimationMode::Loop, Some(0));
        let mut t = Talk::new();
        frame(&mut t, &loop_rest, Cue::Running, 100.0);
        assert_eq!(frame(&mut t, &loop_rest, Cue::Rest, 100.0), 0);

        let pp = make_def(AnimationMode::PingPong, None);
        let mut t = Talk::new();
        // 0 drawn first; 1,2,3,2,1
        let seq: Vec<usize> = (0..6)
            .map(|_| frame(&mut t, &pp, Cue::Running, 100.0))
            .collect();
        assert_eq!(seq, vec![0, 1, 2, 3, 2, 1]);
        assert_eq!(frame(&mut t, &pp, Cue::Rest, 100.0), 3);
        let pp_rest = make_def(AnimationMode::PingPong, Some(2));
        let mut t = Talk::new();
        frame(&mut t, &pp_rest, Cue::Running, 100.0);
        assert_eq!(frame(&mut t, &pp_rest, Cue::Rest, 100.0), 2);
    }

    #[test]
    fn wait_pause_freezes_and_click_instant_skip_go_to_rest() {
        let loop_def = make_def(AnimationMode::Loop, None);
        let mut t = Talk::new();
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 0);
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 1);
        // {w}: paused holds frame even after a long frame time.
        assert_eq!(frame(&mut t, &loop_def, Cue::Paused, 1000.0), 1);
        assert_eq!(frame(&mut t, &loop_def, Cue::Paused, 1000.0), 1);
        // Resume continues from the held frame.
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 2);
        // Click/instant/skip -> talk stop frame (last frame, not loop_start).
        assert_eq!(frame(&mut t, &loop_def, Cue::Rest, 100.0), 3);
        // Next talk starts from frame 0 again (draws 0 first).
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 0);
    }

    #[test]
    fn after_line_holds_stop_frame_until_next_talk() {
        let def = make_def(AnimationMode::Once, Some(2));
        let mut t = Talk::new();
        frame(&mut t, &def, Cue::Running, 100.0);
        // Line ends/narration: nobody active -> held stop frame (rest_frame).
        t.begin_frame(None, Cue::Rest, 100.0, false);
        assert_eq!(
            t.frame_for("sprite:anna", "anna", "talk.json", &def),
            Some(2)
        );
        t.begin_frame(None, Cue::Rest, 100.0, false);
        assert_eq!(
            t.frame_for("sprite:anna", "anna", "talk.json", &def),
            Some(2)
        );
        // Next talk starts from 0 again.
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 0);
    }

    #[test]
    fn repeated_insert_show_cut_restarts_from_frame_zero_or_returns_to_base() {
        let loop_def = make_def(AnimationMode::Loop, None);
        let mut t = Talk::new();
        frame(&mut t, &loop_def, Cue::Running, 100.0);
        frame(&mut t, &loop_def, Cue::Running, 100.0);
        frame(&mut t, &loop_def, Cue::Running, 100.0);
        // Speaking: cut restarts from frame 0 (drawn first), then continues.
        t.note_insert_cut(Some("anna"), "insert:pic");
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 0.0), 0);
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 1);
        // Cut while nobody speaks: the insert returns to its base/idle asset.
        t.begin_frame(None, Cue::Rest, 100.0, false);
        t.note_insert_cut(Some("anna"), "insert:pic");
        assert_eq!(
            t.frame_for("insert:pic", "anna", "talk.json", &loop_def),
            None
        );
        // The sprite representation still holds its stop frame.
        assert_eq!(
            t.frame_for("sprite:anna", "anna", "talk.json", &loop_def),
            Some(3)
        );
    }

    #[test]
    fn unspoken_representation_keeps_base_until_it_speaks_then_holds_stop() {
        let loop_def = make_def(AnimationMode::Loop, Some(0));
        let mut t = Talk::new();
        // Bob is visible and has a talk map, but Anna is speaking.
        t.begin_frame(Some("anna"), Cue::Running, 100.0, false);
        assert_eq!(
            t.frame_for("sprite:bob", "bob", "bob_talk.json", &loop_def),
            None,
            "unspoken talk-capable rep keeps base/idle animation"
        );
        assert_eq!(
            t.frame_for("sprite:anna", "anna", "talk.json", &loop_def),
            Some(0)
        );
        // Bob speaks: starts at 0 then animates; after the line he holds stop.
        t.begin_frame(Some("bob"), Cue::Running, 100.0, false);
        assert_eq!(
            t.frame_for("sprite:bob", "bob", "bob_talk.json", &loop_def),
            Some(0)
        );
        assert_eq!(
            t.frame_for("sprite:bob", "bob", "bob_talk.json", &loop_def),
            Some(0),
            "same frame draws frame 0 without advancing"
        );
        t.begin_frame(None, Cue::Rest, 100.0, false);
        assert_eq!(
            t.frame_for("sprite:bob", "bob", "bob_talk.json", &loop_def),
            Some(0),
            "rest_frame wins after it spoke"
        );
        // Expression change: new talk asset -> base again until the next talk.
        assert_eq!(
            t.frame_for("sprite:bob", "bob", "bob_talk_smile.json", &loop_def),
            None
        );
        // Hide forgets the held stop frame.
        t.begin_frame(Some("bob"), Cue::Running, 100.0, false);
        t.frame_for("sprite:bob", "bob", "bob_talk_smile.json", &loop_def);
        t.forget_rep("sprite:bob");
        t.begin_frame(None, Cue::Rest, 100.0, false);
        assert_eq!(
            t.frame_for("sprite:bob", "bob", "bob_talk_smile.json", &loop_def),
            None
        );
    }

    #[test]
    fn only_speaker_animates_and_still_reduce_motion_show_stop_frame() {
        let loop_def = make_def(AnimationMode::Loop, None);
        let once = make_def(AnimationMode::Once, Some(2));
        let mut t = Talk::new();
        t.begin_frame(Some("anna"), Cue::Running, 100.0, false);
        assert_eq!(
            t.frame_for("sprite:bob", "bob", "bob.json", &loop_def),
            None,
            "non-speaker that never spoke uses base"
        );
        assert_eq!(
            t.frame_for("sprite:anna", "anna", "talk.json", &loop_def),
            Some(0)
        );
        // Still/save/load: speaker shows talk stop frame (rest_frame ?? last).
        t.begin_frame(Some("anna"), Cue::Running, 100.0, true);
        assert_eq!(
            t.frame_for("sprite:anna", "anna", "talk.json", &loop_def),
            Some(3)
        );
        // Reset + fully revealed restored line (Rest): stop frame, not animation.
        t.reset();
        t.begin_frame(Some("anna"), Cue::Rest, 100.0, false);
        assert_eq!(
            t.frame_for("sprite:anna", "anna", "talk.json", &once),
            Some(2)
        );
    }
}
