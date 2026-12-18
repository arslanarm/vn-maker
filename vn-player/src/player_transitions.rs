//! Shared player-side transition resolution helpers.

use vn_core::model::{Easing, Transition, TransitionDirection, TransitionKind, TransitionPhase};
use vn_core::transitions::ResolvedTransition;

/// Resolve a step/event transition patch against its theme default using the
/// core field-wise resolver (explicit > theme default).
/// Shared easing curve for transitions/effects/inserts.
pub fn ease(kind: Easing, t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    match kind {
        Easing::Linear => t,
        Easing::EaseIn => t * t,
        Easing::EaseOut => 1.0 - (1.0 - t) * (1.0 - t),
        Easing::EaseInOut => {
            if t < 0.5 {
                2.0 * t * t
            } else {
                1.0 - (-2.0 * t + 2.0).powi(2) / 2.0
            }
        }
    }
}

/// Progress in 0..=1 from elapsed/duration, or 1.0 when instant/no duration.
pub fn progress(elapsed_ms: f64, duration_ms: f64) -> f64 {
    if duration_ms <= 0.0 {
        1.0
    } else {
        (elapsed_ms / duration_ms).clamp(0.0, 1.0)
    }
}

/// Normalized screen-space offset for a transition direction.
pub fn direction_vec(direction: Option<TransitionDirection>) -> (f32, f32) {
    match direction {
        Some(TransitionDirection::Right) => (1.0, 0.0),
        Some(TransitionDirection::Up) => (0.0, -1.0),
        Some(TransitionDirection::Down) => (0.0, 1.0),
        _ => (-1.0, 0.0),
    }
}

/// Per-frame composite parameters for old (`from`) and new (`to`) frames.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Composite {
    pub old_alpha: f32,
    pub new_alpha: f32,
    pub old_offset: (f32, f32),
    pub new_offset: (f32, f32),
    pub old_scale: f32,
    pub new_scale: f32,
    /// Fraction of the screen revealed for `Wipe` (1.0 for other kinds).
    pub wipe: f32,
    pub backdrop_alpha: f32,
}

/// Evaluate a full-frame composite at eased progress `t`.
pub fn composite(
    kind: TransitionKind,
    phase: TransitionPhase,
    t: f64,
    direction: Option<TransitionDirection>,
    scale_from: f64,
) -> Composite {
    let t = t.clamp(0.0, 1.0);
    let (dx, dy) = direction_vec(direction);
    let mut out = Composite {
        old_alpha: 1.0,
        new_alpha: 0.0,
        old_offset: (0.0, 0.0),
        new_offset: (0.0, 0.0),
        old_scale: 1.0,
        new_scale: 1.0,
        wipe: 1.0,
        backdrop_alpha: 0.0,
    };
    match kind {
        TransitionKind::None => {
            out.old_alpha = 0.0;
            out.new_alpha = 1.0;
        }
        TransitionKind::Fade => match phase {
            TransitionPhase::OutIn => {
                if t < 0.5 {
                    out.old_alpha = (1.0 - 2.0 * t) as f32;
                    out.new_alpha = 0.0;
                    out.backdrop_alpha = (2.0 * t) as f32;
                } else {
                    out.old_alpha = 0.0;
                    out.new_alpha = (2.0 * t - 1.0) as f32;
                    out.backdrop_alpha = (2.0 - 2.0 * t) as f32;
                }
            }
            TransitionPhase::In => {
                out.old_alpha = 0.0;
                out.new_alpha = 1.0;
                out.backdrop_alpha = (1.0 - t) as f32;
            }
        },
        TransitionKind::Dissolve | TransitionKind::FadeZoom => {
            // Old stays opaque underneath; the incoming frame blends over it,
            // so a 50/50 dissolve is a true cross-fade without darkening.
            out.old_alpha = 1.0;
            out.new_alpha = t as f32;
            if kind == TransitionKind::FadeZoom {
                let sf = scale_from.clamp(0.1, 4.0);
                let old_scale = 1.0 + (sf - 1.0) * t;
                let new_scale = sf + (1.0 - sf) * t;
                out.old_scale = old_scale as f32;
                out.new_scale = new_scale as f32;
            }
        }
        TransitionKind::Slide => {
            let r = (1.0 - t) as f32;
            out.old_alpha = 1.0;
            out.new_alpha = 1.0;
            out.new_offset = (dx * r, dy * r);
        }
        TransitionKind::Push => {
            let r = t as f32;
            out.old_alpha = 1.0;
            out.new_alpha = 1.0;
            out.old_offset = (-dx * r, -dy * r);
            out.new_offset = (dx * (1.0 - r), dy * (1.0 - r));
        }
        TransitionKind::Wipe => {
            out.old_alpha = 1.0;
            out.new_alpha = 1.0;
            out.wipe = t as f32;
        }
        TransitionKind::Zoom => {
            let sf =
                if (scale_from - 1.0).abs() < 1e-6 && direction == Some(TransitionDirection::Out) {
                    1.08
                } else {
                    scale_from.clamp(0.1, 4.0)
                };
            out.old_alpha = 1.0;
            out.new_alpha = 1.0;
            out.new_scale = (sf + (1.0 - sf) * t) as f32;
        }
    }
    out
}

/// Resolve a step/event transition patch against its theme default using the
/// core field-wise resolver (explicit > theme default).
pub fn resolve_transition(
    patch: Option<&Transition>,
    theme_default: &Transition,
) -> ResolvedTransition {
    vn_core::transitions::resolve(&[patch], Some(theme_default))
}

/// What the pump should do with a `Background` event during a transition.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackgroundPumpAction {
    /// First background of an incoming scene: apply instantly, no bg transition.
    Instant,
    /// Normal in-scene background change: start the background transition and stall.
    StartTransition,
}

pub fn background_pump_action(scene_transition_active: bool) -> BackgroundPumpAction {
    if scene_transition_active {
        BackgroundPumpAction::Instant
    } else {
        BackgroundPumpAction::StartTransition
    }
}

/// Event class for the pump decision table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PumpEvent {
    Background,
    Line,
    Choice,
    End,
    Other,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PumpAction {
    BackgroundInstant,
    BackgroundStartStall,
    Stop,
    Continue,
}

/// Pure pump decision: how a story event is handled during a transition.
pub fn pump_action(
    event: PumpEvent,
    scene_transition_active: bool,
    has_bg_transition: bool,
) -> PumpAction {
    match event {
        PumpEvent::Background => {
            if scene_transition_active {
                PumpAction::BackgroundInstant
            } else if has_bg_transition {
                PumpAction::BackgroundStartStall
            } else {
                PumpAction::Continue
            }
        }
        PumpEvent::Line | PumpEvent::Choice | PumpEvent::End => PumpAction::Stop,
        PumpEvent::Other => PumpAction::Continue,
    }
}

/// Navigation intent while a blocking transition is active.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TransitionNav {
    Rollback,
    RollbackForward,
}

/// PageUp/wheel-up during a transition maps to Rollback; PageDown/wheel-down to
/// RollbackForward (settle/refuse is then decided by rollback::step).
pub fn transition_nav_action(page_up: bool, wheel: f32, page_down: bool) -> Option<TransitionNav> {
    if page_up || wheel > 0.0 {
        Some(TransitionNav::Rollback)
    } else if page_down || wheel < 0.0 {
        Some(TransitionNav::RollbackForward)
    } else {
        None
    }
}

/// A click finishes blocking skippable work; non-skippable work ignores clicks.
pub fn click_finishes(skippable: bool) -> bool {
    skippable
}

/// The fade backdrop must be drawn *after* the background frames: `Fade` with
/// `phase: In` keeps the incoming frame fully opaque and only varies the
/// backdrop alpha, so drawing the backdrop first would hide it under the frame.
pub fn bg_backdrop_after_frames(comp: &Composite) -> bool {
    comp.backdrop_alpha > 0.001
}

/// Frame alphas when the backdrop is drawn on top of the frames. For `Fade`
/// the visible frame is drawn opaque and the backdrop above it does the lerp to
/// the fade colour, so `OutIn` gives `old*(1-2t)+color*2t` (and the same for the
/// incoming half) instead of darkening twice. Other kinds keep their alphas.
pub fn bg_frame_alphas(kind: TransitionKind, comp: &Composite) -> (f32, f32) {
    if kind == TransitionKind::Fade {
        (
            if comp.old_alpha > 0.001 { 1.0 } else { 0.0 },
            if comp.new_alpha > 0.001 { 1.0 } else { 0.0 },
        )
    } else {
        (comp.old_alpha, comp.new_alpha)
    }
}

/// Only wipe transitions clip the incoming background; others stay whole.
pub fn background_wipe(kind: TransitionKind, composite_wipe: f32) -> Option<f32> {
    if kind == TransitionKind::Wipe {
        Some(composite_wipe.clamp(0.0, 1.0))
    } else {
        None
    }
}

/// Which side of a transition is being drawn.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TransitionSide {
    Outgoing,
    Incoming,
}

/// Whether a transition side draws a captured frame or the live world.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FrameSource {
    Frozen,
    Live,
}

/// Pure frozen-vs-live source choice shared by scene, background and view
/// transitions. An active transition freezes the outgoing side (captured at
/// the start or at its recorded animation frame) and renders the incoming side
/// live so its animations keep advancing. A settled/instant transition (kind
/// `none`, `settle`, still preview, reduce motion) has no transition running,
/// so both sides draw the settled live frame. A full-frame `fade` with phase
/// `in` never shows the outgoing side, so it needs no frozen source.
pub fn transition_source(
    kind: TransitionKind,
    phase: TransitionPhase,
    side: TransitionSide,
    settle: bool,
    still: bool,
    reduce_motion: bool,
) -> FrameSource {
    let active = !settle && !still && !reduce_motion && kind != TransitionKind::None;
    if !active {
        return FrameSource::Live;
    }
    match (side, kind, phase) {
        (TransitionSide::Outgoing, TransitionKind::Fade, TransitionPhase::In) => FrameSource::Live,
        (TransitionSide::Outgoing, _, _) => FrameSource::Frozen,
        (TransitionSide::Incoming, _, _) => FrameSource::Live,
    }
}

/// Where the outgoing and incoming frames of a scene change come from. The
/// editor's still preview and reduce motion draw both live (settled), except
/// while the editor scrubs the change (`scene_transition_scrub_version`): then
/// the old scene is the frozen capture and the new one is live, as in play, so
/// an animated background coming in keeps its own clock.
pub fn scene_frame_sources(
    kind: TransitionKind,
    phase: TransitionPhase,
    still: bool,
    reduce_motion: bool,
    scrubbing: bool,
) -> (FrameSource, FrameSource) {
    let still = still && !scrubbing;
    let reduce_motion = reduce_motion && !scrubbing;
    (
        transition_source(
            kind,
            phase,
            TransitionSide::Outgoing,
            false,
            still,
            reduce_motion,
        ),
        transition_source(
            kind,
            phase,
            TransitionSide::Incoming,
            false,
            still,
            reduce_motion,
        ),
    )
}

/// Story UI (dialogue/choice/end/typewriter) is hidden while any blocking
/// scene/background transition runs; the story advances only after it ends.
pub fn transition_hides_story_ui(scene_active: bool, bg_active: bool) -> bool {
    scene_active || bg_active
}

/// Whether transition RTs can be allocated for this frame.
pub fn world_rt_available(width: f32, height: f32, disabled_by_env: bool) -> bool {
    !disabled_by_env && width.is_finite() && height.is_finite() && width >= 2.0 && height >= 2.0
}

/// Pure ping-pong plan for the two world render targets. During a transition
/// the outgoing slot is frozen so frame N>1 still reads the old scene.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct WorldPlan {
    pub last_a: bool,
    pub has_prev: bool,
    pub frozen: bool,
    pub frozen_cur_a: bool,
}

impl WorldPlan {
    /// Returns `(current_slot_is_a, outgoing_slot_is_a)`.
    pub fn begin(&mut self, transition_active: bool) -> (bool, Option<bool>) {
        if transition_active {
            if !self.frozen {
                self.frozen = true;
                let old = if self.has_prev {
                    Some(self.last_a)
                } else {
                    None
                };
                let cur = !self.last_a;
                self.frozen_cur_a = cur;
                self.last_a = cur;
                return (cur, old);
            }
            let cur = self.frozen_cur_a;
            let old = !cur;
            self.last_a = cur;
            return (cur, Some(old));
        }
        self.frozen = false;
        let prev = if self.has_prev {
            Some(self.last_a)
        } else {
            None
        };
        let cur = !self.last_a;
        self.last_a = cur;
        self.has_prev = true;
        (cur, prev)
    }
}

/// Timing/input state of one full-frame transition.
#[derive(Clone, Debug)]
pub struct Playback {
    pub transition: ResolvedTransition,
    pub elapsed_ms: f64,
    pub finished: bool,
}

impl Playback {
    pub fn start(transition: ResolvedTransition, instant: bool) -> Self {
        let finished =
            instant || transition.kind == TransitionKind::None || transition.duration_ms <= 0.0;
        Playback {
            transition,
            elapsed_ms: 0.0,
            finished,
        }
    }

    pub fn tick(&mut self, dt_ms: f64, instant: bool) {
        if self.finished {
            return;
        }
        if instant {
            self.finished = true;
            self.elapsed_ms = self.transition.duration_ms;
            return;
        }
        self.elapsed_ms = (self.elapsed_ms + dt_ms.max(0.0)).min(self.transition.duration_ms);
        if self.elapsed_ms >= self.transition.duration_ms {
            self.finished = true;
        }
    }

    /// Click handling: a skippable transition is finished and consumes the
    /// click; a non-skippable one ignores it (returns false).
    pub fn click(&mut self) -> bool {
        if self.finished {
            return false;
        }
        if self.transition.skippable {
            self.finish();
            true
        } else {
            false
        }
    }

    pub fn finish(&mut self) {
        self.finished = true;
        self.elapsed_ms = self.transition.duration_ms;
    }

    pub fn is_blocking(&self) -> bool {
        !self.finished && self.transition.wait
    }

    pub fn eased_progress(&self) -> f64 {
        ease(
            self.transition.easing,
            progress(self.elapsed_ms, self.transition.duration_ms),
        )
    }

    pub fn composite(&self) -> Composite {
        composite(
            self.transition.kind,
            self.transition.phase,
            self.eased_progress(),
            self.transition.direction,
            self.transition.scale_from,
        )
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_scrubbed_scene_change_draws_the_old_scene_frozen_and_the_new_one_live() {
        use TransitionKind::*;
        // The still preview and reduce motion settle a scene change: both live.
        for (still, reduce_motion) in [(true, false), (false, true), (true, true)] {
            assert_eq!(
                scene_frame_sources(
                    Dissolve,
                    TransitionPhase::OutIn,
                    still,
                    reduce_motion,
                    false
                ),
                (FrameSource::Live, FrameSource::Live)
            );
        }
        // A scrub is asked for: old frozen, new live, whatever the settings.
        for kind in [Fade, Dissolve, Slide, Push, Wipe, Zoom] {
            for (still, reduce_motion) in [(true, false), (true, true), (false, false)] {
                assert_eq!(
                    scene_frame_sources(kind, TransitionPhase::OutIn, still, reduce_motion, true),
                    (FrameSource::Frozen, FrameSource::Live),
                    "{kind:?}"
                );
            }
        }
        // A fade that cuts in under the colour has no old frame, as in play.
        assert_eq!(
            scene_frame_sources(Fade, TransitionPhase::In, true, true, true),
            (FrameSource::Live, FrameSource::Live)
        );
    }

    use super::*;
    use vn_core::model::TransitionKind;

    #[test]
    fn easing_and_progress() {
        assert_eq!(ease(Easing::Linear, 0.5), 0.5);
        assert!((ease(Easing::EaseIn, 0.5) - 0.25).abs() < 1e-9);
        assert!((ease(Easing::EaseOut, 0.5) - 0.75).abs() < 1e-9);
        assert!((ease(Easing::EaseInOut, 0.5) - 0.5).abs() < 1e-9);
        assert_eq!(progress(100.0, 200.0), 0.5);
        assert_eq!(progress(10.0, 0.0), 1.0);
        assert_eq!(progress(500.0, 200.0), 1.0);
    }

    #[test]
    fn composites_fade_dissolve_and_motion() {
        let f = composite(
            TransitionKind::Fade,
            TransitionPhase::OutIn,
            0.25,
            None,
            1.0,
        );
        assert!((f.old_alpha - 0.5).abs() < 1e-5);
        assert_eq!(f.new_alpha, 0.0);
        let f = composite(
            TransitionKind::Fade,
            TransitionPhase::OutIn,
            0.75,
            None,
            1.0,
        );
        assert_eq!(f.old_alpha, 0.0);
        assert!((f.new_alpha - 0.5).abs() < 1e-5);
        let d = composite(
            TransitionKind::Dissolve,
            TransitionPhase::In,
            0.25,
            None,
            1.0,
        );
        assert_eq!(d.old_alpha, 1.0);
        assert!((d.new_alpha - 0.25).abs() < 1e-5);
        let s = composite(
            TransitionKind::Slide,
            TransitionPhase::In,
            0.25,
            Some(TransitionDirection::Right),
            1.0,
        );
        assert_eq!(s.new_offset, (0.75, 0.0));
        let p = composite(
            TransitionKind::Push,
            TransitionPhase::In,
            0.25,
            Some(TransitionDirection::Up),
            1.0,
        );
        assert_eq!(p.old_offset, (0.0, 0.25));
        assert_eq!(p.new_offset, (0.0, -0.75));
        let w = composite(TransitionKind::Wipe, TransitionPhase::In, 0.4, None, 1.0);
        assert!((w.wipe - 0.4).abs() < 1e-5);
        let z = composite(TransitionKind::Zoom, TransitionPhase::In, 0.5, None, 0.8);
        assert!((z.new_scale - 0.9).abs() < 1e-5);
        let n = composite(TransitionKind::None, TransitionPhase::In, 0.0, None, 1.0);
        assert_eq!((n.old_alpha, n.new_alpha), (0.0, 1.0));
    }

    #[test]
    fn bg_fade_in_backdrop_is_drawn_over_the_opaque_new_frame() {
        let mid = composite(TransitionKind::Fade, TransitionPhase::In, 0.5, None, 1.0);
        assert_eq!(mid.old_alpha, 0.0);
        assert_eq!(mid.new_alpha, 1.0);
        assert!(mid.backdrop_alpha > 0.4);
        assert!(bg_backdrop_after_frames(&mid));
        let done = composite(TransitionKind::Fade, TransitionPhase::In, 1.0, None, 1.0);
        assert!(!bg_backdrop_after_frames(&done));
        let dissolve = composite(
            TransitionKind::Dissolve,
            TransitionPhase::In,
            0.5,
            None,
            1.0,
        );
        assert!(!bg_backdrop_after_frames(&dissolve));
    }

    #[test]
    fn bg_fade_out_in_is_a_pure_lerp_to_the_backdrop_colour() {
        let first = composite(
            TransitionKind::Fade,
            TransitionPhase::OutIn,
            0.25,
            None,
            1.0,
        );
        assert!((first.backdrop_alpha - 0.5).abs() < 1e-5);
        let (old_a, new_a) = bg_frame_alphas(TransitionKind::Fade, &first);
        assert_eq!((old_a, new_a), (1.0, 0.0));
        let second = composite(
            TransitionKind::Fade,
            TransitionPhase::OutIn,
            0.75,
            None,
            1.0,
        );
        assert!((second.backdrop_alpha - 0.5).abs() < 1e-5);
        let (old_a, new_a) = bg_frame_alphas(TransitionKind::Fade, &second);
        assert_eq!((old_a, new_a), (0.0, 1.0));
        let mid = composite(TransitionKind::Fade, TransitionPhase::In, 0.5, None, 1.0);
        assert_eq!(bg_frame_alphas(TransitionKind::Fade, &mid), (0.0, 1.0));
        let dissolve = composite(
            TransitionKind::Dissolve,
            TransitionPhase::In,
            0.5,
            None,
            1.0,
        );
        assert_eq!(
            bg_frame_alphas(TransitionKind::Dissolve, &dissolve),
            (1.0, 0.5)
        );
    }

    #[test]
    fn legacy_fade_in_uses_color_not_crossfade() {
        for t in [0.0, 0.5, 1.0] {
            let c = composite(TransitionKind::Fade, TransitionPhase::In, t, None, 1.0);
            assert_eq!((c.old_alpha, c.new_alpha), (0.0, 1.0));
            assert!((c.backdrop_alpha - (1.0 - t) as f32).abs() < 1e-5);
        }
        let z = composite(
            TransitionKind::Zoom,
            TransitionPhase::In,
            0.5,
            Some(TransitionDirection::Out),
            1.0,
        );
        assert_eq!(z.new_alpha, 1.0);
        assert!((z.new_scale - 1.04).abs() < 1e-5);
    }

    #[test]
    fn pump_stall_hides_ui_and_typewriter_until_transition_ends() {
        assert!(!transition_hides_story_ui(false, false));
        assert!(transition_hides_story_ui(true, false));
        assert!(transition_hides_story_ui(false, true));
        assert!(transition_hides_story_ui(true, true));
        assert_eq!(background_pump_action(true), BackgroundPumpAction::Instant);
        assert_eq!(
            background_pump_action(false),
            BackgroundPumpAction::StartTransition
        );
        // Flow: a skippable scene transition hides UI until click finishes it.
        let mut p = Playback::start(
            ResolvedTransition {
                kind: TransitionKind::Slide,
                duration_ms: 500.0,
                skippable: true,
                wait: true,
                ..Default::default()
            },
            false,
        );
        let active = !p.finished;
        assert!(transition_hides_story_ui(active, false));
        assert!(p.click());
        assert!(!transition_hides_story_ui(!p.finished, false));
    }

    #[test]
    fn transition_source_table_covers_scene_background_view_still_and_reduce_motion() {
        use TransitionSide::{Incoming, Outgoing};
        // (case, kind, phase, side, settle, still, reduce_motion, expected)
        let cases = [
            // Scene transition: outgoing snapshot frozen, new scene live.
            (
                "scene dissolve outgoing",
                TransitionKind::Dissolve,
                TransitionPhase::In,
                Outgoing,
                false,
                false,
                false,
                FrameSource::Frozen,
            ),
            (
                "scene dissolve incoming",
                TransitionKind::Dissolve,
                TransitionPhase::In,
                Incoming,
                false,
                false,
                false,
                FrameSource::Live,
            ),
            (
                "scene fade out_in outgoing",
                TransitionKind::Fade,
                TransitionPhase::OutIn,
                Outgoing,
                false,
                false,
                false,
                FrameSource::Frozen,
            ),
            // Background change inside a scene (and hotspot view transitions
            // use the same background transition engine).
            (
                "background slide outgoing",
                TransitionKind::Slide,
                TransitionPhase::In,
                Outgoing,
                false,
                false,
                false,
                FrameSource::Frozen,
            ),
            (
                "background slide incoming",
                TransitionKind::Slide,
                TransitionPhase::In,
                Incoming,
                false,
                false,
                false,
                FrameSource::Live,
            ),
            (
                "background wipe outgoing",
                TransitionKind::Wipe,
                TransitionPhase::In,
                Outgoing,
                false,
                false,
                false,
                FrameSource::Frozen,
            ),
            // View transition (e.g. built-in/hotspot slide or zoom).
            (
                "view slide outgoing",
                TransitionKind::Slide,
                TransitionPhase::In,
                Outgoing,
                false,
                false,
                false,
                FrameSource::Frozen,
            ),
            (
                "view zoom incoming",
                TransitionKind::Zoom,
                TransitionPhase::In,
                Incoming,
                false,
                false,
                false,
                FrameSource::Live,
            ),
            // Fade phase `in` never draws the old side.
            (
                "fade in outgoing not drawn",
                TransitionKind::Fade,
                TransitionPhase::In,
                Outgoing,
                false,
                false,
                false,
                FrameSource::Live,
            ),
            // Kind none and settled transitions have no frozen frame.
            (
                "kind none outgoing",
                TransitionKind::None,
                TransitionPhase::In,
                Outgoing,
                false,
                false,
                false,
                FrameSource::Live,
            ),
            (
                "settled outgoing",
                TransitionKind::Dissolve,
                TransitionPhase::In,
                Outgoing,
                true,
                false,
                false,
                FrameSource::Live,
            ),
            (
                "settled incoming",
                TransitionKind::Dissolve,
                TransitionPhase::In,
                Incoming,
                true,
                false,
                false,
                FrameSource::Live,
            ),
            // Still preview renders the settled frame live on both sides.
            (
                "still outgoing",
                TransitionKind::Dissolve,
                TransitionPhase::In,
                Outgoing,
                false,
                true,
                false,
                FrameSource::Live,
            ),
            (
                "still incoming",
                TransitionKind::Fade,
                TransitionPhase::OutIn,
                Incoming,
                false,
                true,
                false,
                FrameSource::Live,
            ),
            // Reduce motion makes transitions instant -> both sides live.
            (
                "reduce motion outgoing",
                TransitionKind::Dissolve,
                TransitionPhase::In,
                Outgoing,
                false,
                false,
                true,
                FrameSource::Live,
            ),
            (
                "reduce motion incoming",
                TransitionKind::Slide,
                TransitionPhase::In,
                Incoming,
                false,
                false,
                true,
                FrameSource::Live,
            ),
        ];
        for case in cases {
            assert_eq!(
                transition_source(case.1, case.2, case.3, case.4, case.5, case.6),
                case.7,
                "{}",
                case.0
            );
        }
    }

    #[test]
    fn test_tables() {
        assert_eq!(background_wipe(TransitionKind::Wipe, 0.4), Some(0.4));
        for k in [
            TransitionKind::Dissolve,
            TransitionKind::Slide,
            TransitionKind::Fade,
        ] {
            assert_eq!(background_wipe(k, 0.4), None);
        }
        assert_eq!(
            pump_action(PumpEvent::Background, true, true),
            PumpAction::BackgroundInstant
        );
        assert_eq!(
            pump_action(PumpEvent::Background, false, true),
            PumpAction::BackgroundStartStall
        );
        assert_eq!(
            pump_action(PumpEvent::Background, false, false),
            PumpAction::Continue
        );
        for e in [PumpEvent::Line, PumpEvent::Choice, PumpEvent::End] {
            assert_eq!(pump_action(e, false, false), PumpAction::Stop);
        }
        assert_eq!(
            pump_action(PumpEvent::Other, false, false),
            PumpAction::Continue
        );
    }

    #[test]
    fn background_fade_color_precedence() {
        let step_color = Transition {
            kind: Some(TransitionKind::Fade),
            color: Some("#ff0000".into()),
            ..Default::default()
        };
        let no_color = Transition {
            kind: Some(TransitionKind::Fade),
            ..Default::default()
        };
        let theme = Transition {
            kind: Some(TransitionKind::Fade),
            color: Some("#3366cc".into()),
            ..Default::default()
        };
        assert_eq!(
            resolve_transition(Some(&step_color), &theme).color,
            "#ff0000"
        );
        assert_eq!(resolve_transition(Some(&no_color), &theme).color, "#3366cc");
        assert_eq!(
            resolve_transition(Some(&no_color), &Transition::default()).color,
            "#000000"
        );
    }

    #[test]
    fn page_up_during_transition_requests_rollback() {
        assert_eq!(
            transition_nav_action(true, 0.0, false),
            Some(TransitionNav::Rollback)
        );
        assert_eq!(
            transition_nav_action(false, 1.0, false),
            Some(TransitionNav::Rollback)
        );
        assert_eq!(
            transition_nav_action(false, 0.0, true),
            Some(TransitionNav::RollbackForward)
        );
        assert_eq!(transition_nav_action(false, 0.0, false), None);
    }

    #[test]
    fn click_finishes_rule() {
        assert!(click_finishes(true));
        assert!(!click_finishes(false));
    }

    #[test]
    fn rt_fallback_decision() {
        assert!(world_rt_available(1280.0, 720.0, false));
        assert!(!world_rt_available(1280.0, 720.0, true));
        assert!(!world_rt_available(1.0, 720.0, false));
        assert!(!world_rt_available(f32::NAN, 720.0, false));
    }

    #[test]
    fn world_plan_freezes_outgoing_during_transition() {
        let mut plan = WorldPlan::default();
        let (first_cur, first_prev) = plan.begin(false);
        assert!(first_prev.is_none());
        for _ in 0..3 {
            plan.begin(false);
        }
        let (new_slot, first_out) = plan.begin(true);
        assert!(first_out.is_some());
        let (new_slot2, outgoing) = plan.begin(true);
        assert_eq!(new_slot2, new_slot);
        assert_eq!(outgoing, first_out);
        for _ in 0..10 {
            let (cur, out) = plan.begin(true);
            assert_eq!(cur, new_slot);
            assert_eq!(out, first_out, "frame N>1 must keep old scene");
        }
        let _ = first_cur;
    }

    #[test]
    fn legacy_v2_fade_in_composites_through_color() {
        let theme = vn_core::theme::Theme::from_json(
            r#"{"theme_version":2,"transitions":{"scene_fade_ms":300}}"#,
        )
        .unwrap();
        let defaults = vn_core::transitions::TransitionDefaults::from_theme(&theme.transitions);
        for default in [&defaults.scene, &defaults.background] {
            let resolved = resolve_transition(None, default);
            assert_eq!(resolved.kind, TransitionKind::Fade);
            assert_eq!(resolved.phase, TransitionPhase::In);
            let c0 = composite(resolved.kind, resolved.phase, 0.0, None, 1.0);
            assert!((c0.backdrop_alpha - 1.0).abs() < 1e-5);
            assert_eq!((c0.old_alpha, c0.new_alpha), (0.0, 1.0));
            let c5 = composite(resolved.kind, resolved.phase, 0.5, None, 1.0);
            assert!((c5.backdrop_alpha - 0.5).abs() < 1e-5);
            let c1 = composite(resolved.kind, resolved.phase, 1.0, None, 1.0);
            assert!(c1.backdrop_alpha.abs() < 1e-5);
        }
    }

    #[test]
    fn playback_skippable_input_instant_and_auto() {
        let tr = ResolvedTransition {
            kind: TransitionKind::Fade,
            duration_ms: 400.0,
            skippable: true,
            wait: true,
            ..Default::default()
        };
        let mut p = Playback::start(tr.clone(), false);
        assert!(p.is_blocking());
        assert!(p.click());
        assert!(p.finished);
        assert!(!p.is_blocking());
        let mut p = Playback::start(tr.clone(), false);
        p.tick(400.0, false);
        assert!(p.finished);
        let p = Playback::start(tr.clone(), true);
        assert!(p.finished);
        let mut nonskip = tr.clone();
        nonskip.skippable = false;
        let mut p = Playback::start(nonskip, false);
        assert!(!p.click());
        assert!(!p.finished);
        let mut p = Playback::start(tr, false);
        p.finish();
        assert!(p.finished);
    }

    #[test]
    fn resolves_patch_then_theme_default() {
        let theme = Transition {
            kind: Some(TransitionKind::Fade),
            duration_ms: Some(300.0),
            ..Default::default()
        };
        let none = resolve_transition(None, &theme);
        assert_eq!(none.kind, TransitionKind::Fade);
        assert_eq!(none.duration_ms, 300.0);
        let patch = Transition {
            duration_ms: Some(500.0),
            ..Default::default()
        };
        let patched = resolve_transition(Some(&patch), &theme);
        assert_eq!(patched.kind, TransitionKind::Fade);
        assert_eq!(patched.duration_ms, 500.0);
    }
}
