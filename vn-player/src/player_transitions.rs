//! Shared player-side transition resolution helpers.

use vn_core::model::{Easing, Transition};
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

pub fn resolve_transition(
    patch: Option<&Transition>,
    theme_default: &Transition,
) -> ResolvedTransition {
    vn_core::transitions::resolve(&[patch], Some(theme_default))
}

#[cfg(test)]
mod tests {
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
