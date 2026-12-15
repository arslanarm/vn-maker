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

/// A click finishes blocking skippable work; non-skippable work ignores clicks.
pub fn click_finishes(skippable: bool) -> bool {
    skippable
}

/// Only wipe transitions clip the incoming background; others stay whole.
pub fn background_wipe(kind: TransitionKind, composite_wipe: f32) -> Option<f32> {
    if kind == TransitionKind::Wipe {
        Some(composite_wipe.clamp(0.0, 1.0))
    } else {
        None
    }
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
    use super::*;

    /// Straight-alpha "layer over opaque destination" used by the player's
    /// full-frame composites: dst*(1-a) + src*a.
    fn layer_over(dst: [f32; 3], src: [f32; 3], alpha: f32) -> [f32; 3] {
        let a = alpha.clamp(0.0, 1.0);
        [
            dst[0] * (1.0 - a) + src[0] * a,
            dst[1] * (1.0 - a) + src[1] * a,
            dst[2] * (1.0 - a) + src[2] * a,
        ]
    }

    /// Regression: a background dissolve must not darken at mid-transition.
    /// The world RT blends old (opaque) and new (alpha t) into its RGB; its
    /// alpha channel accumulates (`a_rt = t*t + (1-t)`) and must be ignored
    /// when the RT is drawn to the screen, otherwise the midpoint falls below
    /// both source backgrounds.
    #[test]
    fn dissolve_midpoint_lies_between_the_two_backgrounds() {
        let clear = [8.0, 10.0, 16.0];
        let old = [188.4, 147.7, 112.6]; // bg_golden mean
        let new = [120.8, 118.3, 122.7]; // bg_hall mean
        let c = composite(
            TransitionKind::Dissolve,
            TransitionPhase::In,
            0.5,
            None,
            1.0,
        );
        assert_eq!(c.old_alpha, 1.0);
        assert!((c.new_alpha - 0.5).abs() < 1e-6);
        // Draw layers into the RT over its opaque clear.
        let rt_rgb_old = layer_over(clear, old, c.old_alpha);
        let rt_rgb = layer_over(rt_rgb_old, new, c.new_alpha);
        // Draw the RT to the screen using only the transition tint alpha
        // (RT texture alpha ignored — the fixed path).
        let screen = layer_over(clear, rt_rgb, 1.0);
        for i in 0..3 {
            let lo = old[i].min(new[i]);
            let hi = old[i].max(new[i]);
            assert!(
                screen[i] >= lo && screen[i] <= hi,
                "channel {}: {} not between {} and {}",
                i,
                screen[i],
                lo,
                hi
            );
            let expected = old[i] * 0.5 + new[i] * 0.5;
            assert!(
                (screen[i] - expected).abs() < 1.0,
                "channel {}: {} != {}",
                i,
                screen[i],
                expected
            );
        }
        // The previous behaviour multiplied the RT by its accumulated alpha
        // (0.5*0.5 + 0.5 = 0.75), which lands below both backgrounds.
        let rt_alpha = c.new_alpha * c.new_alpha + c.old_alpha * (1.0 - c.new_alpha);
        assert!((rt_alpha - 0.75).abs() < 1e-6);
        let darkened = layer_over(clear, rt_rgb, rt_alpha);
        assert!(darkened[0] < old[0].min(new[0]));
        // Scene dissolve draws the old and new RTs directly to the screen with
        // tint alphas; both RTs are opaque, so the same midpoint check holds.
        let scene_mid = layer_over(layer_over(clear, old, c.old_alpha), new, c.new_alpha);
        for i in 0..3 {
            assert!(scene_mid[i] >= old[i].min(new[i]) && scene_mid[i] <= old[i].max(new[i]));
        }
    }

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
