//! Shared transition patch validation, field-wise resolver and scene-change
//! priority (explicit > source exit > target enter > theme).

use crate::model::{Easing, Transition, TransitionDirection, TransitionKind, TransitionPhase};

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

/// Validate present fields of a transition patch in its context.
pub fn validate(t: &Transition, context: TransitionContext) -> Vec<TransitionProblem> {
    let mut out = Vec::new();
    let mut push = |reason: &'static str, message: String, value: Option<String>| {
        out.push(TransitionProblem {
            reason,
            message,
            value,
        });
    };
    if let Some(kind) = t.kind {
        if !context.allows(kind) {
            push(
                "kind",
                format!("Transition kind {kind:?} is not allowed in this context."),
                Some(format!("{kind:?}")),
            );
        }
    }
    if let Some(duration) = t.duration_ms {
        if !duration.is_finite() || !(0.0..=5000.0).contains(&duration) {
            push(
                "duration",
                format!("Transition duration_ms must be 0..=5000 (got {duration})."),
                Some(duration.to_string()),
            );
        }
    }
    if t.wait == Some(true) && context.is_full_frame() {
        push(
            "wait",
            "Transition wait is only valid for element transitions.".into(),
            None,
        );
    }
    for (name, scale) in [("scale_from", t.scale_from), ("scale_to", t.scale_to)] {
        if let Some(scale) = scale {
            if let Some(kind) = t.kind {
                if !matches!(kind, TransitionKind::Zoom | TransitionKind::FadeZoom) {
                    push(
                        "scale",
                        format!("{name} is only valid on zoom/fade_zoom transitions."),
                        Some(scale.to_string()),
                    );
                }
            }
            if !scale.is_finite() || !(0.1..=4.0).contains(&scale) {
                push(
                    "scale",
                    format!("{name} must be 0.1..=4 (got {scale})."),
                    Some(scale.to_string()),
                );
            }
        }
    }
    if t.phase.is_some() && !(context.is_full_frame() && t.kind == Some(TransitionKind::Fade)) {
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
            Some(TransitionKind::Slide | TransitionKind::Push | TransitionKind::Wipe) => horizontal,
            Some(TransitionKind::Zoom | TransitionKind::FadeZoom) => scale_dir,
            Some(_) => false,
            None => true,
        };
        if !ok {
            push(
                "direction",
                format!(
                    "Transition direction {direction:?} is not valid for kind {:?}.",
                    t.kind
                ),
                Some(format!("{direction:?}")),
            );
        }
    }
    out
}

/// Concrete transition the runtime works with after merging patches/defaults.
#[derive(Clone, Debug, PartialEq)]
pub struct ResolvedTransition {
    pub kind: TransitionKind,
    pub duration_ms: f64,
    pub easing: Easing,
    pub direction: Option<TransitionDirection>,
    pub color: String,
    pub phase: TransitionPhase,
    pub scale_from: f64,
    pub scale_to: f64,
    /// Whether `scale_from` / `scale_to` came from an explicit patch rather
    /// than the resolver defaults (element hide zoom has its own defaults).
    pub scale_from_explicit: bool,
    pub scale_to_explicit: bool,
    pub skippable: bool,
    pub wait: bool,
}

impl Default for ResolvedTransition {
    fn default() -> Self {
        ResolvedTransition {
            kind: TransitionKind::None,
            duration_ms: 0.0,
            easing: Easing::EaseInOut,
            direction: None,
            color: "#000000".into(),
            phase: TransitionPhase::OutIn,
            scale_from: 0.92,
            scale_to: 1.0,
            scale_from_explicit: false,
            scale_to_explicit: false,
            skippable: true,
            wait: false,
        }
    }
}

impl ResolvedTransition {
    pub fn is_none(&self) -> bool {
        self.kind == TransitionKind::None
    }
}

/// Field-wise merge: patches are ordered highest priority first; each present
/// field wins, absent fields fall through to the next patch/theme default.
/// An explicit `kind: "none"` disables the transition.
pub fn resolve(
    patch_chain: &[Option<&Transition>],
    theme_default: Option<&Transition>,
) -> ResolvedTransition {
    let mut out = ResolvedTransition::default();
    let patches = patch_chain.iter().flatten().copied().chain(theme_default);
    let mut kind: Option<TransitionKind> = None;
    let mut duration = None;
    let mut easing = None;
    let mut direction = None;
    let mut color = None;
    let mut phase = None;
    let mut scale_from = None;
    let mut scale_to = None;
    let mut skippable = None;
    let mut wait = None;
    for patch in patches {
        if kind.is_none() {
            kind = patch.kind;
        }
        if duration.is_none() {
            duration = patch.duration_ms;
        }
        if easing.is_none() {
            easing = patch.easing;
        }
        if direction.is_none() {
            direction = patch.direction;
        }
        if color.is_none() {
            color = patch.color.clone();
        }
        if phase.is_none() {
            phase = patch.phase;
        }
        if scale_from.is_none() {
            scale_from = patch.scale_from;
        }
        if scale_to.is_none() {
            scale_to = patch.scale_to;
        }
        if skippable.is_none() {
            skippable = patch.skippable;
        }
        if wait.is_none() {
            wait = patch.wait;
        }
    }
    if let Some(kind) = kind {
        out.kind = kind;
    }
    if let Some(duration) = duration {
        out.duration_ms = duration;
    }
    if let Some(easing) = easing {
        out.easing = easing;
    }
    out.direction = direction;
    if let Some(color) = color {
        out.color = color;
    }
    if let Some(phase) = phase {
        out.phase = phase;
    }
    out.scale_from_explicit = scale_from.is_some();
    out.scale_to_explicit = scale_to.is_some();
    if let Some(v) = scale_from {
        out.scale_from = v;
    } else if matches!(kind, Some(TransitionKind::Zoom | TransitionKind::FadeZoom))
        && direction == Some(TransitionDirection::Out)
    {
        out.scale_from = 1.08;
    }
    if let Some(v) = scale_to {
        out.scale_to = v;
    }
    if let Some(v) = skippable {
        out.skippable = v;
    }
    if let Some(v) = wait {
        out.wait = v;
    }
    if out.kind == TransitionKind::None {
        out.duration_ms = 0.0;
    }
    out
}

/// Built-in insert fallback: theme `transitions.show`, otherwise fade 200 ms.
pub fn insert_fallback(theme_show: Option<&Transition>) -> Transition {
    let fallback = Transition {
        kind: Some(TransitionKind::Fade),
        duration_ms: Some(200.0),
        easing: Some(Easing::EaseInOut),
        skippable: Some(true),
        ..Transition::default()
    };
    let base = theme_show.cloned().unwrap_or_default();
    Transition {
        kind: base.kind.or(fallback.kind),
        duration_ms: base.duration_ms.or(fallback.duration_ms),
        easing: base.easing.or(fallback.easing),
        direction: base.direction,
        color: base.color,
        phase: base.phase,
        scale_from: base.scale_from,
        scale_to: base.scale_to,
        skippable: base.skippable.or(fallback.skippable),
        wait: base.wait,
    }
}

/// Scene-change priority: explicit step/jump/option > source exit > target
/// enter > theme. Each level merges field-wise.
pub fn resolve_scene_change(
    explicit: Option<&Transition>,
    source_exit: Option<&Transition>,
    target_enter: Option<&Transition>,
    theme: Option<&Transition>,
) -> ResolvedTransition {
    resolve(&[explicit, source_exit, target_enter], theme)
}

/// Theme transition defaults converted to project transition patches.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TransitionDefaults {
    pub scene: Transition,
    pub background: Transition,
    pub show: Transition,
    pub hide: Transition,
    pub r#move: Transition,
    pub expression: Transition,
}

fn from_theme_easing(e: crate::theme::Easing) -> Easing {
    match e {
        crate::theme::Easing::Linear => Easing::Linear,
        crate::theme::Easing::EaseIn => Easing::EaseIn,
        crate::theme::Easing::EaseOut => Easing::EaseOut,
        crate::theme::Easing::EaseInOut => Easing::EaseInOut,
    }
}

fn from_theme_transition(t: &crate::theme::Transition) -> Transition {
    use crate::theme::TransitionDirection as D;
    use crate::theme::TransitionKind as K;
    use crate::theme::TransitionPhase as P;
    Transition {
        kind: Some(match t.kind {
            K::None => TransitionKind::None,
            K::Fade => TransitionKind::Fade,
            K::Dissolve => TransitionKind::Dissolve,
            K::Slide => TransitionKind::Slide,
            K::Push => TransitionKind::Push,
            K::Wipe => TransitionKind::Wipe,
            K::Zoom => TransitionKind::Zoom,
            K::FadeZoom => TransitionKind::FadeZoom,
        }),
        duration_ms: Some(t.duration_ms),
        easing: Some(from_theme_easing(t.easing)),
        direction: t.direction.map(|d| match d {
            D::Left => TransitionDirection::Left,
            D::Right => TransitionDirection::Right,
            D::Up => TransitionDirection::Up,
            D::Down => TransitionDirection::Down,
            D::In => TransitionDirection::In,
            D::Out => TransitionDirection::Out,
        }),
        color: t.color.clone(),
        phase: t.phase.map(|p| match p {
            P::OutIn => TransitionPhase::OutIn,
            P::In => TransitionPhase::In,
        }),
        scale_from: t.scale_from,
        scale_to: t.scale_to,
        skippable: Some(t.skippable),
        wait: Some(t.wait),
    }
}

/// Convert one theme transitions category into a project transition patch
/// (including the theme `color` fallback for full-frame categories).
pub fn theme_category_patch(
    transitions: &crate::theme::Transitions,
    category: &str,
) -> Option<Transition> {
    let source = match category {
        "scene" => &transitions.scene,
        "background" => &transitions.background,
        "show" => &transitions.show,
        "hide" => &transitions.hide,
        "move" => &transitions.r#move,
        "expression" => &transitions.expression,
        _ => return None,
    };
    let mut patch = from_theme_transition(source);
    if patch.color.is_none() {
        patch.color = Some(transitions.color.clone());
    }
    Some(patch)
}

impl TransitionDefaults {
    pub fn from_theme(transitions: &crate::theme::Transitions) -> Self {
        let convert = |t: &crate::theme::Transition| {
            let mut patch = from_theme_transition(t);
            if patch.color.is_none() {
                patch.color = Some(transitions.color.clone());
            }
            patch
        };
        TransitionDefaults {
            scene: convert(&transitions.scene),
            background: convert(&transitions.background),
            show: convert(&transitions.show),
            hide: convert(&transitions.hide),
            r#move: convert(&transitions.r#move),
            expression: convert(&transitions.expression),
        }
    }
}
