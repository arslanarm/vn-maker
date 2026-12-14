//! Shared player-side transition resolution helpers.

use vn_core::model::Transition;
use vn_core::transitions::ResolvedTransition;

/// Resolve a step/event transition patch against its theme default using the
/// core field-wise resolver (explicit > theme default).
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
