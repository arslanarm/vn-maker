//! Pure helpers for image inserts: contain-fit geometry and transitions.

use vn_core::model::{Easing, TransitionKind};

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

/// Fit an image of `tex_w x tex_h` inside `(content_w, content_h)` keeping aspect.
/// Returns `(dx, dy, dw, dh)` relative to the content top-left.
pub fn contain_rect(
    content_w: f32,
    content_h: f32,
    tex_w: f32,
    tex_h: f32,
) -> (f32, f32, f32, f32) {
    let cw = content_w.max(1.0);
    let ch = content_h.max(1.0);
    let tex_aspect = (tex_h / tex_w.max(1.0)).max(0.0001);
    let box_aspect = ch / cw;
    let (dw, dh) = if tex_aspect > box_aspect {
        (ch / tex_aspect, ch)
    } else {
        (cw, cw * tex_aspect)
    };
    ((cw - dw) / 2.0, (ch - dh) / 2.0, dw, dh)
}

/// `(alpha, scale)` for a transition at eased progress `t`.
pub fn transition_factors(
    kind: TransitionKind,
    t: f64,
    exiting: bool,
    scale_from: f64,
) -> (f64, f64) {
    let use_fade = matches!(
        kind,
        TransitionKind::Fade | TransitionKind::Dissolve | TransitionKind::FadeZoom
    );
    let use_scale = matches!(kind, TransitionKind::Zoom | TransitionKind::FadeZoom);
    let alpha = if exiting || use_fade {
        if exiting {
            1.0 - t
        } else {
            t
        }
    } else {
        1.0
    };
    let scale = if use_scale {
        if exiting {
            1.0 + (scale_from - 1.0) * t
        } else {
            scale_from + (1.0 - scale_from) * t
        }
    } else {
        1.0
    };
    (alpha, scale)
}

/// Whether insert transitions should be instant.
pub fn instant_for(still: bool, reduce_motion: bool, ctrl: bool, skip: bool) -> bool {
    still || reduce_motion || ctrl || skip
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contain_fit_letterboxes_wide_and_tall() {
        let (dx, dy, dw, dh) = contain_rect(200.0, 200.0, 400.0, 200.0);
        assert!((dw - 200.0).abs() < 1e-4);
        assert!((dh - 100.0).abs() < 1e-4);
        assert!((dx).abs() < 1e-4);
        assert!((dy - 50.0).abs() < 1e-4);
        let (dx, dy, dw, dh) = contain_rect(200.0, 100.0, 100.0, 200.0);
        assert!((dw - 50.0).abs() < 1e-4);
        assert!((dh - 100.0).abs() < 1e-4);
        assert!((dx - 75.0).abs() < 1e-4);
        assert!((dy).abs() < 1e-4);
    }

    #[test]
    fn transitions_fade_zoom_and_exit() {
        let (a, s) = transition_factors(TransitionKind::Fade, 0.5, false, 0.8);
        assert!((a - 0.5).abs() < 1e-6);
        assert_eq!(s, 1.0);
        let (a, s) = transition_factors(TransitionKind::Zoom, 0.5, false, 0.8);
        assert_eq!(a, 1.0);
        assert!((s - 0.9).abs() < 1e-6);
        let (a, s) = transition_factors(TransitionKind::FadeZoom, 0.25, true, 0.8);
        assert!((a - 0.75).abs() < 1e-6);
        assert!((s - 0.95).abs() < 1e-6);
        let (a, s) = transition_factors(TransitionKind::None, 0.0, false, 0.8);
        assert_eq!((a, s), (1.0, 1.0));
    }

    #[test]
    fn instant_sources() {
        assert!(!instant_for(false, false, false, false));
        assert!(instant_for(true, false, false, false));
        assert!(instant_for(false, true, false, false));
        assert!(instant_for(false, false, true, false));
        assert!(instant_for(false, false, false, true));
    }
}
