//! Shared transition validation rules and scene-change priority resolver.

use crate::model::{Transition, TransitionDirection, TransitionKind};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TransitionContext {
    Scene,
    Background,
    Show,
    Hide,
    Move,
    Expression,
    Insert,
}

impl TransitionContext {
    pub fn allows(self, kind: TransitionKind) -> bool {
        use TransitionKind::*;
        match self {
            Self::Scene | Self::Background => {
                matches!(kind, None | Fade | Dissolve | Slide | Push | Wipe | Zoom)
            }
            Self::Show | Self::Hide | Self::Insert => {
                matches!(kind, None | Fade | Dissolve | Slide | Zoom | FadeZoom)
            }
            Self::Move => matches!(kind, None | Slide),
            Self::Expression => matches!(kind, None | Dissolve),
        }
    }
    pub fn is_full_frame(self) -> bool {
        matches!(self, Self::Scene | Self::Background)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TransitionProblem {
    pub reason: &'static str,
    pub message: String,
    pub value: Option<String>,
}

/// Validate one transition value in its context. Unknown fields/kinds are
/// already rejected by serde; this checks policy and value ranges.
pub fn validate(t: &Transition, context: TransitionContext) -> Vec<TransitionProblem> {
    let mut out = Vec::new();
    let mut push = |reason: &'static str, message: String, value: Option<String>| {
        out.push(TransitionProblem {
            reason,
            message,
            value,
        });
    };
    if !context.allows(t.kind) {
        push(
            "kind",
            format!(
                "Transition kind {:?} is not allowed in this context.",
                t.kind
            ),
            Some(format!("{:?}", t.kind)),
        );
    }
    if !t.duration_ms.is_finite() || !(0.0..=5000.0).contains(&t.duration_ms) {
        push(
            "duration",
            format!(
                "Transition duration_ms must be 0..=5000 (got {}).",
                t.duration_ms
            ),
            Some(t.duration_ms.to_string()),
        );
    }
    if context.is_full_frame() && t.wait {
        push(
            "wait",
            "Transition wait is only valid for element transitions.".into(),
            None,
        );
    }
    for (name, scale) in [("scale_from", t.scale_from), ("scale_to", t.scale_to)] {
        if let Some(scale) = scale {
            if !matches!(t.kind, TransitionKind::Zoom | TransitionKind::FadeZoom) {
                push(
                    "scale",
                    format!("{name} is only valid on zoom/fade_zoom transitions."),
                    Some(scale.to_string()),
                );
            } else if !scale.is_finite() || !(0.1..=4.0).contains(&scale) {
                push(
                    "scale",
                    format!("{name} must be 0.1..=4 (got {scale})."),
                    Some(scale.to_string()),
                );
            }
        }
    }
    if t.phase.is_some() && !(context.is_full_frame() && t.kind == TransitionKind::Fade) {
        push(
            "phase",
            "phase is only valid on full-frame fade transitions.".into(),
            None,
        );
    }
    if let Some(color) = &t.color {
        let ok = color.strip_prefix('#').is_some_and(|hex| {
            (hex.len() == 3 || hex.len() == 6) && hex.chars().all(|c| c.is_ascii_hexdigit())
        });
        if !ok {
            push(
                "color",
                format!("Transition color \"{color}\" must be #rgb or #rrggbb."),
                Some(color.clone()),
            );
        }
    }
    if let Some(direction) = t.direction {
        let horizontal = matches!(
            direction,
            TransitionDirection::Left
                | TransitionDirection::Right
                | TransitionDirection::Up
                | TransitionDirection::Down
        );
        let scale_dir = matches!(
            direction,
            TransitionDirection::In | TransitionDirection::Out
        );
        let ok = match t.kind {
            TransitionKind::Slide | TransitionKind::Push | TransitionKind::Wipe => horizontal,
            TransitionKind::Zoom | TransitionKind::FadeZoom => scale_dir,
            _ => false,
        };
        if !ok {
            push(
                "direction",
                format!(
                    "Transition direction {:?} is not valid for kind {:?}.",
                    direction, t.kind
                ),
                Some(format!("{direction:?}")),
            );
        }
    }
    out
}

/// Scene-change priority: explicit step/jump/option > source exit > target
/// enter > theme default > built-in none. An explicit `kind:"none"` disables.
pub fn resolve_scene_change(
    explicit: Option<&Transition>,
    source_exit: Option<&Transition>,
    target_enter: Option<&Transition>,
    theme: Option<&Transition>,
) -> Transition {
    explicit
        .or(source_exit)
        .or(target_enter)
        .or(theme)
        .cloned()
        .unwrap_or_default()
}

pub const TRANSITION_REASONS: &[&str] = &[
    "kind",
    "duration",
    "wait",
    "scale",
    "phase",
    "color",
    "direction",
    "continue_transition",
];
