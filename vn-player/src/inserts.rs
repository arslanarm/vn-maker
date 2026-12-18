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

/// Outer rectangle of an insert (frame included), centred on its position.
/// `image` is the picture size; `frame` is the transition's x/y offset (stage
/// fractions) and scale. Shared by drawing and `visual_query`.
pub fn insert_rect(
    state: &vn_core::model::InsertState,
    image: (f32, f32),
    frame: (f32, f32, f32),
    stage_w: f32,
    stage_h: f32,
) -> crate::layout::Area {
    let base_w = state.width as f32 * stage_w;
    let base_h = match state.height {
        Some(height) => height as f32 * stage_h,
        None if image.0 > 0.0 => base_w * (image.1 / image.0),
        None => base_w,
    };
    let (w, h) = (base_w * frame.2, base_h * frame.2);
    crate::layout::Area {
        x: (state.position.x as f32 + frame.0) * stage_w - w / 2.0,
        y: (state.position.y as f32 + frame.1) * stage_h - h / 2.0,
        w,
        h,
    }
}

/// Insert ids back to front: by `z`, then in show order.
pub fn insert_draw_order(visual: &vn_core::story::VisualState) -> Vec<&str> {
    let mut order: Vec<(i32, &str)> = visual
        .insert_order
        .iter()
        .filter_map(|id| visual.inserts.get(id).map(|state| (state.z, id.as_str())))
        .collect();
    order.sort_by_key(|(z, _)| *z);
    order.into_iter().map(|(_, id)| id).collect()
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

/// Inset a rect by asymmetric padding (already in the same units as the rect).
#[allow(clippy::too_many_arguments)]
pub fn padded_rect(
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    left: f32,
    right: f32,
    top: f32,
    bottom: f32,
) -> (f32, f32, f32, f32) {
    (
        x + left,
        y + top,
        (w - left - right).max(1.0),
        (h - top - bottom).max(1.0),
    )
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
    fn padded_rect_handles_asymmetric_padding() {
        let (x, y, w, h) = padded_rect(10.0, 20.0, 100.0, 80.0, 4.0, 12.0, 6.0, 2.0);
        assert!((x - 14.0).abs() < 1e-6);
        assert!((y - 26.0).abs() < 1e-6);
        assert!((w - 84.0).abs() < 1e-6);
        assert!((h - 72.0).abs() < 1e-6);
    }

    #[test]
    fn insert_transitions_inherit_theme_and_fallback() {
        use vn_core::model::Transition;
        let fallback = vn_core::transitions::insert_fallback(None);
        let resolved = vn_core::transitions::resolve(&[None], Some(&fallback));
        assert_eq!(resolved.kind, TransitionKind::Fade);
        assert_eq!(resolved.duration_ms, 200.0);

        let theme_show = Transition {
            kind: Some(TransitionKind::Zoom),
            duration_ms: Some(350.0),
            ..Default::default()
        };
        let themed = vn_core::transitions::insert_fallback(Some(&theme_show));
        let kind_only = Transition {
            kind: Some(TransitionKind::Fade),
            ..Default::default()
        };
        let resolved = vn_core::transitions::resolve(&[Some(&kind_only)], Some(&themed));
        assert_eq!(resolved.kind, TransitionKind::Fade);
        assert_eq!(resolved.duration_ms, 350.0);

        let explicit_none = Transition {
            kind: Some(TransitionKind::None),
            ..Default::default()
        };
        let resolved = vn_core::transitions::resolve(&[Some(&explicit_none)], Some(&themed));
        assert_eq!(resolved.kind, TransitionKind::None);
        assert_eq!(resolved.duration_ms, 0.0);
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
}
