//! Per-element transition interpolation (sprites, inserts, hotspot highlights).
//! Pure state: runtime draws using the evaluated `ElementFrame`.

use crate::player_transitions::{ease, progress};
use vn_core::model::{TransitionDirection, TransitionKind};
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ElementContext {
    Show,
    Hide,
    Move,
    Expression,
    Insert,
}

fn dir_vec(d: Option<TransitionDirection>) -> (f32, f32) {
    match d {
        Some(TransitionDirection::Right) => (1.0, 0.0),
        Some(TransitionDirection::Up) => (0.0, -1.0),
        Some(TransitionDirection::Down) => (0.0, 1.0),
        Some(TransitionDirection::Left) => (-1.0, 0.0),
        _ => (-1.0, 0.0),
    }
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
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
        let mut tr = transition;
        if context == ElementContext::Hide {
            // Hide zoom defaults 1.0 -> 0.92; explicit scale_to is used exactly.
            if tr.kind == TransitionKind::Zoom && (tr.scale_to - 1.0).abs() < 1e-9 {
                tr.scale_to = 0.92;
            }
        }
        let finished = instant || tr.kind == TransitionKind::None || tr.duration_ms <= 0.0;
        let from = current;
        let mut out = ElementTransition {
            transition: tr,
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
        let t = ease(
            self.transition.easing,
            progress(self.elapsed_ms, self.transition.duration_ms),
        ) as f32;
        let kind = self.transition.kind;
        let (dx, dy) = dir_vec(self.transition.direction);
        let mut out = ElementFrame {
            x: lerp(self.from.x, self.to.x, t),
            y: lerp(self.from.y, self.to.y, t),
            scale: lerp(self.from.scale, self.to.scale, t),
            alpha: lerp(self.from.alpha, self.to.alpha, t),
            old_alpha: 1.0,
            new_alpha: t,
        };
        match kind {
            TransitionKind::None => {
                out.x = self.to.x;
                out.y = self.to.y;
                out.scale = self.to.scale;
                out.alpha = self.to.alpha;
                out.old_alpha = 0.0;
                out.new_alpha = 1.0;
            }
            TransitionKind::Fade => {
                out.x = lerp(self.from.x, self.to.x, 1.0);
                out.y = lerp(self.from.y, self.to.y, 1.0);
                out.scale = lerp(self.from.scale, self.to.scale, 1.0);
                out.alpha = lerp(self.from.alpha, self.to.alpha, t);
                out.old_alpha = 0.0;
                out.new_alpha = 1.0;
            }
            TransitionKind::Dissolve => {
                out.old_alpha = 1.0;
                out.new_alpha = t;
            }
            TransitionKind::Slide | TransitionKind::Push => {
                out.x = lerp(self.from.x, self.to.x, t);
                out.y = lerp(self.from.y, self.to.y, t);
                out.scale = self.to.scale;
                out.alpha = self.to.alpha;
                out.old_alpha = 0.0;
                out.new_alpha = 1.0;
            }
            TransitionKind::Zoom | TransitionKind::FadeZoom => {
                let sf = self.transition.scale_from as f32;
                let target_scale = if self.context == ElementContext::Hide {
                    self.transition.scale_to as f32
                } else {
                    self.to.scale
                };
                let start_scale = if self.context == ElementContext::Hide {
                    self.from.scale
                } else {
                    target_scale * sf
                };
                out.scale = lerp(start_scale, target_scale, t);
                if kind == TransitionKind::FadeZoom {
                    out.alpha = lerp(self.from.alpha, self.to.alpha, t);
                } else {
                    out.alpha = self.to.alpha;
                }
                out.old_alpha = 0.0;
                out.new_alpha = 1.0;
            }
            TransitionKind::Wipe => {
                out.old_alpha = 1.0;
                out.new_alpha = t;
            }
        }
        if self.context == ElementContext::Expression {
            // Cross-fade keeping the old texture underneath; geometry static.
            out.x = self.to.x;
            out.y = self.to.y;
            out.scale = self.to.scale;
            out.alpha = self.to.alpha;
            out.old_alpha = 1.0;
            out.new_alpha = t;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::model::Easing;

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
        let mut t = ElementTransition::start(
            tr(TransitionKind::Fade, 100.0),
            ElementContext::Show,
            start,
            target(),
            false,
        );
        t.tick(50.0, false);
        let f = t.frame();
        assert!((f.alpha - 0.5).abs() < 1e-4);
        let mut t = ElementTransition::start(
            tr(TransitionKind::Slide, 100.0),
            ElementContext::Move,
            start,
            target(),
            false,
        );
        t.tick(50.0, false);
        assert!(t.frame().x < target().x);
        let mut t = ElementTransition::start(
            tr(TransitionKind::Zoom, 100.0),
            ElementContext::Hide,
            target(),
            ElementState {
                alpha: 0.0,
                ..Default::default()
            },
            false,
        );
        t.tick(50.0, false);
        assert!(t.frame().scale < 1.0 && t.frame().scale >= 0.92);
        let mut t = ElementTransition::start(
            tr(TransitionKind::Dissolve, 100.0),
            ElementContext::Expression,
            target(),
            target(),
            false,
        );
        t.tick(50.0, false);
        let f = t.frame();
        assert_eq!(f.old_alpha, 1.0);
        assert!((f.new_alpha - 0.5).abs() < 1e-4);
        let mut t = ElementTransition::start(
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
        let start = ElementState::default();
        let mut t = ElementTransition::start(
            tr(TransitionKind::Fade, 100.0),
            ElementContext::Show,
            start,
            target(),
            false,
        );
        t.tick(50.0, false);
        let mid = t.frame();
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
        t2.tick(100.0, false);
        assert_eq!(t2.frame().x, target2.x);
    }

    #[test]
    fn wait_skippable_and_reduce_motion() {
        let mut tr0 = tr(TransitionKind::Fade, 100.0);
        tr0.wait = true;
        let mut t = ElementTransition::start(
            tr0.clone(),
            ElementContext::Show,
            ElementState::default(),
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
            ElementState::default(),
            target(),
            false,
        );
        assert!(!t.click_consumes());
        assert!(!t.finished);
        let mut t = ElementTransition::start(
            tr(TransitionKind::Fade, 100.0),
            ElementContext::Show,
            ElementState::default(),
            target(),
            true,
        );
        assert!(t.finished);
    }
}
