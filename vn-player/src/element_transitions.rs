//! Per-element transition interpolation (sprites, inserts, hotspot highlights).
//! Pure state: runtime draws using the evaluated `ElementFrame`.

use crate::player_transitions::{direction_vec, ease, progress};
use vn_core::model::TransitionKind;
use vn_core::transitions::ResolvedTransition;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ElementState {
    pub x: f32,
    pub y: f32,
    pub scale: f32,
    pub alpha: f32,
}

impl Default for ElementState {
    fn default() -> Self {
        ElementState {
            x: 0.0,
            y: 0.0,
            scale: 1.0,
            alpha: 1.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ElementFrame {
    pub x: f32,
    pub y: f32,
    pub scale: f32,
    pub alpha: f32,
    /// Cross-fade weights for expression transitions (old texture underneath).
    pub old_alpha: f32,
    pub new_alpha: f32,
}

impl Default for ElementFrame {
    fn default() -> Self {
        ElementFrame {
            x: 0.0,
            y: 0.0,
            scale: 1.0,
            alpha: 1.0,
            old_alpha: 0.0,
            new_alpha: 1.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ElementContext {
    Show,
    Hide,
    Move,
    Expression,
    Insert,
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

/// Effective `(scale_from, scale_to)` for a show/hover-in zoom transition.
/// The resolver defaults match the show defaults (0.92 -> 1.0); explicit
/// values are used exactly.
pub fn show_scales(tr: &ResolvedTransition) -> (f32, f32) {
    (tr.scale_from as f32, tr.scale_to as f32)
}

/// Effective `(scale_from, scale_to)` for a hide/hover-out zoom transition.
/// Hide defaults are 1.0 -> 0.92 unless `scale_from`/`scale_to` were explicit.
pub fn hide_scales(tr: &ResolvedTransition) -> (f32, f32) {
    let from = if tr.scale_from_explicit {
        tr.scale_from as f32
    } else {
        1.0
    };
    let to = if tr.scale_to_explicit {
        tr.scale_to as f32
    } else {
        0.92
    };
    (from, to)
}

/// Start state for a fresh show / appear / hover-in transition.
pub fn show_from(tr: &ResolvedTransition) -> ElementState {
    let mut state = ElementState::default();
    match tr.kind {
        TransitionKind::Fade | TransitionKind::Dissolve | TransitionKind::FadeZoom => {
            state.alpha = 0.0;
        }
        TransitionKind::Slide => {
            let (dx, dy) = direction_vec(tr.direction);
            state.x = dx;
            state.y = dy;
        }
        TransitionKind::Zoom => {
            state.scale = show_scales(tr).0;
        }
        _ => {}
    }
    if tr.kind == TransitionKind::FadeZoom {
        state.scale = show_scales(tr).0;
    }
    state
}

/// Target state for a show / appear / hover-in transition. Shown elements
/// always settle at scale 1.0 (`scale_to` is ignored on show; hide uses
/// `hide_scales` for its explicit exit scale).
pub fn show_target(_tr: &ResolvedTransition) -> ElementState {
    ElementState::default()
}

/// Start state for a fresh hotspot hover-in transition.
pub fn hover_in_from(tr: &ResolvedTransition) -> ElementState {
    show_from(tr)
}

/// Target state while a hotspot is hovered/focused. Hover is temporary, not
/// a show: zoom/fade_zoom holds its explicit/resolved `scale_to` while on.
pub fn hover_in_target(tr: &ResolvedTransition) -> ElementState {
    let mut state = ElementState::default();
    if matches!(tr.kind, TransitionKind::Zoom | TransitionKind::FadeZoom) {
        state.scale = tr.scale_to as f32;
    }
    state
}

/// Target state when the cursor leaves a hotspot: the highlight fades/slides
/// out and the scale smoothly returns to 1.0.
pub fn hover_out_target(tr: &ResolvedTransition, current: ElementState) -> ElementState {
    let mut state = hide_target(tr, current);
    state.scale = 1.0;
    state
}

/// Target state for a fresh hide / hover-out transition, starting at
/// `current`. Direction is the side the element exits toward.
pub fn hide_target(tr: &ResolvedTransition, current: ElementState) -> ElementState {
    let mut state = current;
    match tr.kind {
        TransitionKind::None
        | TransitionKind::Fade
        | TransitionKind::Dissolve
        | TransitionKind::Push
        | TransitionKind::Wipe => {
            state.alpha = 0.0;
        }
        TransitionKind::FadeZoom => {
            state.alpha = 0.0;
            state.scale = hide_scales(tr).1;
        }
        TransitionKind::Zoom => {
            state.scale = hide_scales(tr).1;
        }
        TransitionKind::Slide => {
            let (dx, dy) = direction_vec(tr.direction);
            state.x = current.x + dx;
            state.y = current.y + dy;
        }
    }
    state
}

/// Start state for a fresh hide. Explicit zoom `scale_from` is used exactly;
/// otherwise the element's current scale is the start.
pub fn hide_from(tr: &ResolvedTransition, current: ElementState) -> ElementState {
    let mut state = current;
    if matches!(tr.kind, TransitionKind::Zoom | TransitionKind::FadeZoom) && tr.scale_from_explicit
    {
        state.scale = hide_scales(tr).0;
    }
    state
}

/// Start state for a fresh expression cross-fade (geometry stays settled).
pub fn expression_from() -> ElementState {
    ElementState::default()
}

#[derive(Clone, Debug)]
pub struct ElementTransition {
    pub transition: ResolvedTransition,
    pub context: ElementContext,
    pub from: ElementState,
    pub to: ElementState,
    pub current: ElementState,
    pub elapsed_ms: f64,
    pub finished: bool,
}

impl ElementTransition {
    pub fn start(
        transition: ResolvedTransition,
        context: ElementContext,
        current: ElementState,
        target: ElementState,
        instant: bool,
    ) -> Self {
        let finished =
            instant || transition.kind == TransitionKind::None || transition.duration_ms <= 0.0;
        let from = current;
        let mut out = ElementTransition {
            transition,
            context,
            from,
            to: target,
            current: from,
            elapsed_ms: 0.0,
            finished,
        };
        if finished {
            out.current = target;
        }
        out
    }

    pub fn tick(&mut self, dt_ms: f64, instant: bool) {
        if self.finished {
            return;
        }
        if instant {
            self.finish();
            return;
        }
        self.elapsed_ms = (self.elapsed_ms + dt_ms.max(0.0)).min(self.transition.duration_ms);
        if self.elapsed_ms >= self.transition.duration_ms {
            self.current = self.to;
            self.finished = true;
        } else {
            let f = self.frame();
            self.current = ElementState {
                x: f.x,
                y: f.y,
                scale: f.scale,
                alpha: f.alpha,
            };
        }
    }

    pub fn finish(&mut self) {
        self.elapsed_ms = self.transition.duration_ms;
        self.current = self.to;
        self.finished = true;
    }

    pub fn click_consumes(&mut self) -> bool {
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

    pub fn is_blocking(&self) -> bool {
        !self.finished && self.transition.wait
    }

    pub fn frame(&self) -> ElementFrame {
        let progress = progress(self.elapsed_ms, self.transition.duration_ms);
        let t = ease(self.transition.easing, progress) as f32;
        let kind = self.transition.kind;
        let geometry = ElementFrame {
            x: lerp(self.from.x, self.to.x, t),
            y: lerp(self.from.y, self.to.y, t),
            scale: lerp(self.from.scale, self.to.scale, t),
            alpha: lerp(self.from.alpha, self.to.alpha, t),
            old_alpha: 0.0,
            new_alpha: 1.0,
        };
        match kind {
            TransitionKind::None => ElementFrame {
                x: self.to.x,
                y: self.to.y,
                scale: self.to.scale,
                alpha: self.to.alpha,
                old_alpha: 0.0,
                new_alpha: 1.0,
            },
            TransitionKind::Fade
            | TransitionKind::Slide
            | TransitionKind::Push
            | TransitionKind::Zoom
            | TransitionKind::FadeZoom
            | TransitionKind::Wipe => geometry,
            TransitionKind::Dissolve => {
                if self.context == ElementContext::Expression {
                    ElementFrame {
                        old_alpha: 1.0,
                        new_alpha: t,
                        ..geometry
                    }
                } else {
                    // Element show/hide/insert dissolve is an alpha fade.
                    geometry
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::model::{Easing, TransitionDirection};

    fn tr(kind: TransitionKind, duration: f64) -> ResolvedTransition {
        ResolvedTransition {
            kind,
            duration_ms: duration,
            easing: Easing::Linear,
            ..Default::default()
        }
    }
    fn target() -> ElementState {
        ElementState {
            x: 0.5,
            y: 0.4,
            scale: 1.0,
            alpha: 1.0,
        }
    }

    #[test]
    fn each_kind_and_context() {
        let start = ElementState {
            x: 0.0,
            y: 0.2,
            scale: 0.8,
            alpha: 0.0,
        };
        let fade = tr(TransitionKind::Fade, 100.0);
        let mut t = ElementTransition::start(
            fade.clone(),
            ElementContext::Show,
            show_from(&fade),
            target(),
            false,
        );
        t.tick(50.0, false);
        let f = t.frame();
        assert!((f.alpha - 0.5).abs() < 1e-4);
        assert_eq!((f.old_alpha, f.new_alpha), (0.0, 1.0));

        let slide = tr(TransitionKind::Slide, 100.0);
        let mut t =
            ElementTransition::start(slide.clone(), ElementContext::Move, start, target(), false);
        t.tick(50.0, false);
        assert!(t.frame().x < target().x);

        // Slide show enters from the start side; hide exits toward it.
        let mut slide_right = slide.clone();
        slide_right.direction = Some(TransitionDirection::Right);
        let from = show_from(&slide_right);
        assert_eq!((from.x, from.y), (1.0, 0.0));
        let mut t = ElementTransition::start(
            slide_right.clone(),
            ElementContext::Show,
            from,
            target(),
            false,
        );
        t.tick(50.0, false);
        assert!((t.frame().x - 0.75).abs() < 1e-4);
        let mut hide_tr = slide_right.clone();
        hide_tr.kind = TransitionKind::Slide;
        let current = ElementState::default();
        let target_out = hide_target(&hide_tr, current);
        assert_eq!((target_out.x, target_out.y), (1.0, 0.0));
        assert_eq!(target_out.alpha, 1.0);
        let mut t =
            ElementTransition::start(hide_tr, ElementContext::Hide, current, target_out, false);
        t.tick(50.0, false);
        assert!(t.frame().x > 0.0 && t.frame().x < 1.0);

        // Hide zoom defaults 1.0 -> 0.92; explicit values are used exactly.
        let zoom = tr(TransitionKind::Zoom, 100.0);
        let current = ElementState::default();
        let ht = hide_target(&zoom, current);
        assert!((ht.scale - 0.92).abs() < 1e-4);
        let mut t =
            ElementTransition::start(zoom.clone(), ElementContext::Hide, current, ht, false);
        t.tick(50.0, false);
        assert!(t.frame().scale < 1.0 && t.frame().scale >= 0.92);
        let mut explicit = zoom.clone();
        explicit.scale_from = 0.5;
        explicit.scale_to = 0.6;
        explicit.scale_from_explicit = true;
        explicit.scale_to_explicit = true;
        let from = hide_from(&explicit, current);
        let to = hide_target(&explicit, from);
        assert_eq!((from.scale, to.scale), (0.5, 0.6));

        let dissolve = tr(TransitionKind::Dissolve, 100.0);
        let mut t = ElementTransition::start(
            dissolve,
            ElementContext::Expression,
            expression_from(),
            ElementState::default(),
            false,
        );
        t.tick(50.0, false);
        let f = t.frame();
        assert_eq!(f.old_alpha, 1.0);
        assert!((f.new_alpha - 0.5).abs() < 1e-4);

        // Dissolve on show is the same alpha fade as fade.
        let dissolve = tr(TransitionKind::Dissolve, 100.0);
        let mut t = ElementTransition::start(
            dissolve.clone(),
            ElementContext::Insert,
            show_from(&dissolve),
            ElementState::default(),
            false,
        );
        t.tick(50.0, false);
        let f = t.frame();
        assert!((f.alpha - 0.5).abs() < 1e-4);
        assert_eq!((f.old_alpha, f.new_alpha), (0.0, 1.0));

        let t = ElementTransition::start(
            tr(TransitionKind::None, 100.0),
            ElementContext::Insert,
            start,
            target(),
            false,
        );
        assert!(t.finished);
        assert_eq!(t.frame().alpha, 1.0);
    }

    #[test]
    fn replace_mid_transition_starts_from_current() {
        let start = ElementState {
            x: 0.0,
            y: 0.2,
            scale: 0.5,
            alpha: 0.0,
        };
        let mut t = ElementTransition::start(
            tr(TransitionKind::Fade, 100.0),
            ElementContext::Show,
            start,
            target(),
            false,
        );
        t.tick(50.0, false);
        let mid = t.frame();
        assert!((mid.alpha - 0.5).abs() < 1e-4);
        assert!((mid.scale - 0.75).abs() < 1e-4);
        let target2 = ElementState {
            x: 1.0,
            y: 1.0,
            scale: 1.2,
            alpha: 1.0,
        };
        let mid_state = ElementState {
            x: mid.x,
            y: mid.y,
            scale: mid.scale,
            alpha: mid.alpha,
        };
        let mut t2 = ElementTransition::start(
            tr(TransitionKind::Slide, 100.0),
            ElementContext::Move,
            mid_state,
            target2,
            false,
        );
        let f0 = t2.frame();
        assert!((f0.x - mid.x).abs() < 1e-4);
        assert!(
            (f0.alpha - mid.alpha).abs() < 1e-4,
            "alpha continues: {}",
            f0.alpha
        );
        assert!(
            (f0.scale - mid.scale).abs() < 1e-4,
            "scale continues: {}",
            f0.scale
        );
        t2.tick(100.0, false);
        assert_eq!(t2.frame().x, target2.x);
        assert_eq!(t2.frame().alpha, target2.alpha);
        assert_eq!(t2.frame().scale, target2.scale);
    }

    #[test]
    fn wait_skippable_click_and_reduce_motion() {
        let mut tr0 = tr(TransitionKind::Fade, 100.0);
        tr0.wait = true;
        let mut t = ElementTransition::start(
            tr0.clone(),
            ElementContext::Show,
            show_from(&tr0),
            target(),
            false,
        );
        assert!(t.is_blocking());
        assert!(t.click_consumes());
        assert!(t.finished);
        tr0.skippable = false;
        let mut t = ElementTransition::start(
            tr0,
            ElementContext::Show,
            show_from(&tr(TransitionKind::Fade, 100.0)),
            target(),
            false,
        );
        assert!(!t.click_consumes());
        assert!(!t.finished);
        let t = ElementTransition::start(
            tr(TransitionKind::Fade, 100.0),
            ElementContext::Show,
            show_from(&tr(TransitionKind::Fade, 100.0)),
            target(),
            true,
        );
        assert!(t.finished);
    }

    #[test]
    fn hotspot_hover_holds_scale_then_returns_to_one() {
        let mut zoom = tr(TransitionKind::Zoom, 100.0);
        zoom.scale_from = 0.8;
        zoom.scale_to = 1.15;
        zoom.scale_from_explicit = true;
        zoom.scale_to_explicit = true;
        let mut on = ElementTransition::start(
            zoom.clone(),
            ElementContext::Insert,
            hover_in_from(&zoom),
            hover_in_target(&zoom),
            false,
        );
        on.tick(100.0, false);
        assert!((on.frame().scale - 1.15).abs() < 1e-4, "holds hover scale");
        let out_target = hover_out_target(&zoom, on.current);
        assert_eq!(out_target.scale, 1.0);
        let mut off = ElementTransition::start(
            zoom.clone(),
            ElementContext::Insert,
            on.current,
            out_target,
            false,
        );
        off.tick(50.0, false);
        let mid = off.frame().scale;
        assert!(mid > 1.0 && mid < 1.15, "returns smoothly: {mid}");
        off.tick(50.0, false);
        assert!((off.frame().scale - 1.0).abs() < 1e-4);
        // Default hover zoom (scale_to 1.0) also ends at 1.0.
        let plain = tr(TransitionKind::FadeZoom, 100.0);
        assert_eq!(hover_in_target(&plain).scale, 1.0);
        assert_eq!(hover_in_from(&plain).alpha, 0.0);
    }

    #[test]
    fn zoom_show_and_hide_scales_use_defaults_or_explicit_values() {
        let zoom = tr(TransitionKind::Zoom, 100.0);
        assert_eq!(show_scales(&zoom), (0.92, 1.0));
        assert_eq!(hide_scales(&zoom), (1.0, 0.92));
        assert_eq!(show_target(&zoom).scale, 1.0);
        assert_eq!(show_from(&zoom).scale, 0.92);
        let mut explicit = zoom;
        explicit.scale_from = 0.4;
        explicit.scale_to = 0.8;
        explicit.scale_from_explicit = true;
        explicit.scale_to_explicit = true;
        assert_eq!(show_scales(&explicit), (0.4, 0.8));
        assert_eq!(hide_scales(&explicit), (0.4, 0.8));
        // Show ignores scale_to: scale_from -> 1.0, no end snap.
        assert_eq!(show_target(&explicit).scale, 1.0);
        assert_eq!(show_from(&explicit).scale, 0.4);
        let mut t = ElementTransition::start(
            explicit.clone(),
            ElementContext::Show,
            show_from(&explicit),
            show_target(&explicit),
            false,
        );
        t.tick(50.0, false);
        assert!((t.frame().scale - 0.7).abs() < 1e-4);
        t.tick(50.0, false);
        assert!((t.frame().scale - 1.0).abs() < 1e-4);
        // Hide still uses explicit scale_to exactly.
        let from = hide_from(&explicit, ElementState::default());
        let to = hide_target(&explicit, from);
        assert_eq!((from.scale, to.scale), (0.4, 0.8));
    }
}
