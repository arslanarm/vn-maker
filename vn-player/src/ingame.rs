//! Pure in-game UI logic: shared quick-bar availability, drawer state/focus,
//! and ADV quote/indicator helpers. No macroquad dependency so tests run
//! headless and the runtime uses the exact same rules for inline, drawer and
//! hidden quick bars.

use std::f64::consts::PI;

use vn_core::theme::{AdvStyle, DialogueMode, QuickAction};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StoryMode {
    Blank,
    Line,
    Choice,
    End,
}

/// Inputs for the shared availability table (spec/screens §5.1).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct QuickContext {
    pub mode: StoryMode,
    pub quick_save_exists: bool,
    pub any_save_exists: bool,
    pub backlog_len: usize,
    /// Current line is skippable under the current skip-unread/seen policy.
    pub line_skippable: bool,
}

impl QuickContext {
    pub fn resumable(self) -> bool {
        matches!(self.mode, StoryMode::Line | StoryMode::Choice)
    }
}

/// One availability table shared by inline, drawer and hidden quick bars.
/// Text-item-only actions (back/hotspot hint) follow the same resumable rule.
pub fn quick_action_available(action: QuickAction, ctx: QuickContext) -> bool {
    match action {
        QuickAction::Quicksave => !matches!(ctx.mode, StoryMode::End | StoryMode::Blank),
        QuickAction::Quickload => ctx.quick_save_exists,
        QuickAction::Backlog => ctx.backlog_len > 0,
        QuickAction::Save => ctx.resumable(),
        QuickAction::Load => ctx.any_save_exists,
        QuickAction::Settings => true,
        QuickAction::Auto => !matches!(ctx.mode, StoryMode::Choice | StoryMode::End),
        QuickAction::Skip => {
            !matches!(
                ctx.mode,
                StoryMode::Choice | StoryMode::End | StoryMode::Blank
            ) && ctx.line_skippable
        }
        QuickAction::Back => ctx.resumable(),
        QuickAction::ShowHotspots | QuickAction::Hint => ctx.resumable(),
    }
}

/// Enabled flags in theme button order.
pub fn quick_enabled_flags(
    buttons: &[vn_core::theme::QuickButton],
    ctx: QuickContext,
) -> Vec<bool> {
    buttons
        .iter()
        .map(|button| quick_action_available(button.action, ctx))
        .collect()
}

fn should_skip(active: bool, skip_unread: bool, was_seen: bool) -> bool {
    active && (skip_unread || was_seen)
}

/// Auto-advance timer tick. An open drawer pauses the timer without resetting
/// the accumulated wait, so closing resumes from the same point.
pub fn auto_should_advance(
    drawer_open: bool,
    auto_advance: bool,
    page_fully_revealed: bool,
    auto_wait: &mut f64,
    dt: f64,
    auto_delay: f32,
) -> bool {
    if drawer_open {
        return false;
    }
    if auto_advance && page_fully_revealed {
        *auto_wait += dt;
        *auto_wait >= auto_delay as f64
    } else {
        *auto_wait = 0.0;
        false
    }
}

/// Whether skip would advance this line right now; an open drawer pauses skip.
pub fn skip_should_advance(
    drawer_open: bool,
    skip_active: bool,
    skip_unread: bool,
    was_seen: bool,
) -> bool {
    if drawer_open {
        false
    } else {
        should_skip(skip_active, skip_unread, was_seen)
    }
}

/// A confirm click/key advances the story only when no drawer is consuming it.
pub fn click_should_advance(drawer_open: bool, confirm: bool) -> bool {
    confirm && !drawer_open
}

/// First enabled item in the quick-bar ring, if any.
pub fn first_enabled(enabled: &[bool]) -> Option<usize> {
    enabled.iter().position(|value| *value)
}

/// Move focus through enabled items only; disabled items are skipped.
/// With no current focus, forward picks the first enabled item and backward
/// picks the last one so Enter/Up/Down never lands on a disabled item.
pub fn focus_next_enabled(
    enabled: &[bool],
    current: Option<usize>,
    forward: bool,
) -> Option<usize> {
    let count = enabled.len();
    if count == 0 || !enabled.iter().any(|value| *value) {
        return None;
    }
    let start = match current {
        Some(index) => {
            let step = if forward { 1isize } else { -1 };
            (index.min(count - 1) as isize + step).rem_euclid(count as isize)
        }
        None => {
            if forward {
                0
            } else {
                count as isize - 1
            }
        }
    };
    let mut index = start;
    for _ in 0..count {
        if enabled[index as usize] {
            return Some(index as usize);
        }
        index = (index + if forward { 1 } else { -1 }).rem_euclid(count as isize);
    }
    None
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct DrawerState {
    pub open: bool,
    /// 0 = closed/off-screen, 1 = fully open; animated by `tick`.
    pub anim: f32,
    /// Focused quick-bar item while open; `None` means the story has focus.
    pub focus: Option<usize>,
}

impl DrawerState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn reset(&mut self) {
        self.open = false;
        self.anim = 0.0;
        self.focus = None;
    }

    /// Open focuses the first enabled item; closing returns focus to the story.
    pub fn toggle(&mut self, enabled: &[bool]) {
        if self.open {
            self.close();
        } else if let Some(first) = first_enabled(enabled) {
            self.open = true;
            self.focus = Some(first);
        }
    }

    pub fn close(&mut self) {
        self.open = false;
        self.focus = None;
    }

    pub fn tick(&mut self, dt_ms: f64, open_ms: u32, reduce_motion: bool) {
        let target = if self.open { 1.0 } else { 0.0 };
        if reduce_motion || open_ms == 0 || !dt_ms.is_finite() || dt_ms <= 0.0 {
            self.anim = target;
            return;
        }
        let step = (dt_ms / open_ms as f64) as f32;
        if self.open {
            self.anim = (self.anim + step).min(1.0);
        } else {
            self.anim = (self.anim - step).max(0.0);
        }
    }

    pub fn fraction(&self) -> f32 {
        self.anim.clamp(0.0, 1.0)
    }

    pub fn move_focus(&mut self, enabled: &[bool], forward: bool) {
        if !self.open {
            return;
        }
        self.focus = focus_next_enabled(enabled, self.focus, forward);
    }

    /// Reconcile focus after availability changes (e.g. a save appears).
    pub fn reconcile_focus(&mut self, enabled: &[bool]) {
        if !self.open {
            self.focus = None;
            return;
        }
        match self.focus {
            Some(index) if enabled.get(index).copied().unwrap_or(false) => {}
            _ => self.focus = first_enabled(enabled),
        }
    }
}

/// Where a Tab key press goes: menus consume it themselves (never Skip),
/// hotspots use it for focus, and an in-game line toggles Skip only when the
/// shared availability rule allows Skip right now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TabRoute {
    ToggleSkip,
    FocusHotspots,
    None,
}

pub fn tab_route(menu_open: bool, hotspots_active: bool, context: QuickContext) -> TabRoute {
    if menu_open {
        TabRoute::None
    } else if hotspots_active {
        TabRoute::FocusHotspots
    } else if quick_action_available(QuickAction::Skip, context) {
        TabRoute::ToggleSkip
    } else {
        TabRoute::None
    }
}

/// One frame of Hide-UI (H) input: H hides the in-game UI; while hidden any
/// key/click restores it (consumed, never advancing the story), except S which
/// captures a UI-free screenshot and keeps the hidden state. `can_toggle_hide`
/// is false in menus/hotspots so H there keeps its existing behaviour.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HideUiStep {
    pub hidden: bool,
    pub screenshot: bool,
    pub consume: bool,
}

pub fn hide_ui_step(
    hidden: bool,
    can_toggle_hide: bool,
    h_pressed: bool,
    s_pressed: bool,
    any_input: bool,
) -> HideUiStep {
    if hidden {
        if s_pressed {
            HideUiStep {
                hidden: true,
                screenshot: true,
                consume: true,
            }
        } else if any_input {
            HideUiStep {
                hidden: false,
                screenshot: false,
                consume: true,
            }
        } else {
            HideUiStep {
                hidden: true,
                screenshot: false,
                consume: true,
            }
        }
    } else {
        let h = can_toggle_hide && h_pressed;
        HideUiStep {
            hidden: h,
            screenshot: s_pressed,
            consume: h,
        }
    }
}

/// What the global Hide-UI (H) state hides in-game. One flag set covers box /
/// ADV dialogue, captions, choices, quick bar/drawer handle, hotspot markers and
/// toasts; a second H or any click restores everything.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HideUiVisibility {
    pub box_and_caption: bool,
    pub quick_bar: bool,
    pub hotspots: bool,
}

pub fn hide_ui_visibility(hidden: bool) -> HideUiVisibility {
    let visible = !hidden;
    HideUiVisibility {
        box_and_caption: visible,
        quick_bar: visible,
        hotspots: visible,
    }
}

/// ADV quotes wrap only spoken lines (speaker present); narration and captions
/// stay unquoted, and box mode never adds quotes.
/// The other way round: the quotes `adv_display_text` added to a shown line,
/// and the line as written. Lines without quotes come back whole.
pub fn split_adv_quotes(
    shown: &str,
    speaker_present: bool,
    mode: DialogueMode,
    adv: &AdvStyle,
) -> (String, String, String) {
    if mode == DialogueMode::Adv && speaker_present {
        if let Some(text) = shown
            .strip_prefix(adv.quote_open.as_str())
            .and_then(|rest| rest.strip_suffix(adv.quote_close.as_str()))
        {
            return (
                adv.quote_open.clone(),
                adv.quote_close.clone(),
                text.to_string(),
            );
        }
    }
    (String::new(), String::new(), shown.to_string())
}

pub fn adv_display_text(
    raw: &str,
    speaker_present: bool,
    is_caption: bool,
    mode: DialogueMode,
    adv: &AdvStyle,
) -> String {
    if mode == DialogueMode::Adv && speaker_present && !is_caption {
        format!("{}{}{}", adv.quote_open, raw, adv.quote_close)
    } else {
        raw.to_string()
    }
}

/// ADV continue-indicator alpha; reduce motion disables the pulse.
pub fn adv_indicator_alpha(time_secs: f64, pulse: bool, reduce_motion: bool) -> f32 {
    if !pulse || reduce_motion {
        1.0
    } else {
        (0.65 + 0.35 * (0.5 + 0.5 * (time_secs * 2.0 * PI * 0.8).sin())) as f32
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::theme::QuickButton;

    fn buttons() -> Vec<QuickButton> {
        [
            QuickAction::Quicksave,
            QuickAction::Quickload,
            QuickAction::Backlog,
            QuickAction::Save,
            QuickAction::Load,
            QuickAction::Settings,
            QuickAction::Auto,
            QuickAction::Skip,
        ]
        .into_iter()
        .map(|action| QuickButton {
            action,
            label: None,
            show: true,
        })
        .collect()
    }

    fn ctx(mode: StoryMode) -> QuickContext {
        QuickContext {
            mode,
            quick_save_exists: true,
            any_save_exists: true,
            backlog_len: 2,
            line_skippable: true,
        }
    }

    #[test]
    fn availability_table_each_rule() {
        let line = ctx(StoryMode::Line);
        for action in [
            QuickAction::Quicksave,
            QuickAction::Quickload,
            QuickAction::Backlog,
            QuickAction::Save,
            QuickAction::Load,
            QuickAction::Settings,
            QuickAction::Auto,
            QuickAction::Skip,
        ] {
            assert!(quick_action_available(action, line), "{action:?} on line");
        }

        // quicksave: disabled at End/Blank; enabled at Choice.
        let mut end = ctx(StoryMode::End);
        assert!(!quick_action_available(QuickAction::Quicksave, end));
        let blank = ctx(StoryMode::Blank);
        assert!(!quick_action_available(QuickAction::Quicksave, blank));
        let choice = ctx(StoryMode::Choice);
        assert!(quick_action_available(QuickAction::Quicksave, choice));

        // quickload: disabled without a quick save.
        end.quick_save_exists = false;
        assert!(!quick_action_available(QuickAction::Quickload, end));
        assert!(quick_action_available(
            QuickAction::Quickload,
            QuickContext {
                quick_save_exists: true,
                ..end
            }
        ));

        // backlog: disabled when empty.
        let empty_log = QuickContext {
            backlog_len: 0,
            ..line
        };
        assert!(!quick_action_available(QuickAction::Backlog, empty_log));
        assert!(quick_action_available(QuickAction::Backlog, line));

        // save: disabled without resumable state (Blank/End), enabled Line/Choice.
        let no_slot_ctx = QuickContext {
            any_save_exists: false,
            ..line
        };
        assert!(!quick_action_available(QuickAction::Save, blank));
        assert!(!quick_action_available(QuickAction::Save, end));
        assert!(quick_action_available(QuickAction::Save, line));
        assert!(quick_action_available(QuickAction::Save, choice));

        // load: disabled with no save slots.
        assert!(!quick_action_available(QuickAction::Load, no_slot_ctx));
        assert!(quick_action_available(QuickAction::Load, line));

        // settings: always available.
        for mode in [
            StoryMode::Blank,
            StoryMode::Line,
            StoryMode::Choice,
            StoryMode::End,
        ] {
            assert!(quick_action_available(QuickAction::Settings, ctx(mode)));
        }

        // auto: disabled at Choice/End.
        assert!(!quick_action_available(QuickAction::Auto, choice));
        assert!(!quick_action_available(QuickAction::Auto, end));
        assert!(quick_action_available(QuickAction::Auto, line));

        // skip: disabled at Choice/End and when nothing is skippable.
        assert!(!quick_action_available(QuickAction::Skip, choice));
        assert!(!quick_action_available(QuickAction::Skip, end));
        assert!(!quick_action_available(
            QuickAction::Skip,
            QuickContext {
                line_skippable: false,
                ..line
            }
        ));
        assert!(quick_action_available(QuickAction::Skip, line));

        // Back follows resumable state; flags preserve button order.
        assert!(quick_action_available(QuickAction::Back, line));
        assert!(!quick_action_available(QuickAction::Back, blank));
        let flags = quick_enabled_flags(&buttons(), no_slot_ctx);
        assert!(!flags[4], "Load disabled without slots");
        assert!(flags[5], "Settings always enabled");
    }

    #[test]
    fn adv_quotes_split_off_the_shown_line() {
        let adv = AdvStyle::default();
        let shown = adv_display_text("Hi {b}you{/b}", true, false, DialogueMode::Adv, &adv);
        assert_eq!(
            split_adv_quotes(&shown, true, DialogueMode::Adv, &adv),
            ("«".into(), "»".into(), "Hi {b}you{/b}".into())
        );
        // Narration and box mode have no quotes to take off.
        assert_eq!(
            split_adv_quotes("«odd»", false, DialogueMode::Adv, &adv),
            (String::new(), String::new(), "«odd»".into())
        );
        assert_eq!(
            split_adv_quotes("«odd»", true, DialogueMode::Box, &adv),
            (String::new(), String::new(), "«odd»".into())
        );
    }

    #[test]
    fn adv_quote_rule_speaker_vs_narration() {
        let adv = AdvStyle::default();
        assert_eq!(
            adv_display_text("Hello", true, false, DialogueMode::Adv, &adv),
            "«Hello»"
        );
        assert_eq!(
            adv_display_text("The bell rings.", false, false, DialogueMode::Adv, &adv),
            "The bell rings."
        );
        assert_eq!(
            adv_display_text("Caption", true, true, DialogueMode::Adv, &adv),
            "Caption",
            "captions are never quoted"
        );
        assert_eq!(
            adv_display_text("Hello", true, false, DialogueMode::Box, &adv),
            "Hello",
            "box mode stays unchanged"
        );
        let custom = AdvStyle {
            quote_open: "\"".into(),
            quote_close: "\"".into(),
            ..AdvStyle::default()
        };
        assert_eq!(
            adv_display_text("Hi", true, false, DialogueMode::Adv, &custom),
            "\"Hi\""
        );
    }

    #[test]
    fn open_drawer_pauses_auto_and_skip_and_click_does_not_advance() {
        let mut wait = 5.0;
        assert!(!auto_should_advance(true, true, true, &mut wait, 10.0, 3.0));
        assert_eq!(wait, 5.0, "open drawer pauses without resetting auto wait");
        assert!(auto_should_advance(false, true, true, &mut wait, 10.0, 3.0));
        assert_eq!(wait, 15.0);

        assert!(!skip_should_advance(true, true, true, true));
        assert!(!skip_should_advance(false, true, false, false));
        assert!(skip_should_advance(false, true, false, true));
        assert!(skip_should_advance(false, true, true, false));

        assert!(!click_should_advance(true, true));
        assert!(click_should_advance(false, true));
        assert!(!click_should_advance(false, false));
    }

    #[test]
    fn drawer_focus_skips_disabled_items_and_returns_to_story_on_close() {
        let enabled = [false, true, false, true, false];
        assert_eq!(first_enabled(&enabled), Some(1));
        assert_eq!(focus_next_enabled(&enabled, None, true), Some(1));
        assert_eq!(focus_next_enabled(&enabled, None, false), Some(3));
        assert_eq!(focus_next_enabled(&enabled, Some(1), true), Some(3));
        assert_eq!(focus_next_enabled(&enabled, Some(3), true), Some(1));
        assert_eq!(focus_next_enabled(&enabled, Some(1), false), Some(3));
        assert_eq!(focus_next_enabled(&[false, false], None, true), None);

        let mut drawer = DrawerState::new();
        drawer.toggle(&enabled);
        assert!(drawer.open);
        assert_eq!(drawer.focus, Some(1), "opens on first enabled item");
        drawer.move_focus(&enabled, true);
        assert_eq!(drawer.focus, Some(3));
        drawer.move_focus(&enabled, true);
        assert_eq!(drawer.focus, Some(1), "wraps past disabled items");
        drawer.close();
        assert!(!drawer.open);
        assert_eq!(drawer.focus, None, "focus returns to the story on close");

        // Availability change moves focus off a newly disabled item.
        drawer.toggle(&enabled);
        drawer.focus = Some(1);
        drawer.reconcile_focus(&[false, false, true, true, false]);
        assert_eq!(drawer.focus, Some(2));
    }

    #[test]
    fn drawer_animation_open_ms_and_reduce_motion() {
        let mut drawer = DrawerState::new();
        drawer.toggle(&[true, true]);
        drawer.tick(70.0, 140, false);
        assert!((drawer.fraction() - 0.5).abs() < 1e-5);
        drawer.tick(70.0, 140, false);
        assert_eq!(drawer.fraction(), 1.0);
        drawer.close();
        drawer.tick(70.0, 140, false);
        assert!((drawer.fraction() - 0.5).abs() < 1e-5);
        drawer.tick(70.0, 140, false);
        assert_eq!(drawer.fraction(), 0.0);

        drawer.toggle(&[true]);
        drawer.tick(16.0, 140, true);
        assert_eq!(drawer.fraction(), 1.0, "reduce motion opens instantly");
        drawer.close();
        drawer.tick(16.0, 140, true);
        assert_eq!(drawer.fraction(), 0.0, "reduce motion closes instantly");
    }

    #[test]
    fn adv_indicator_pulse_respects_reduce_motion() {
        assert_eq!(adv_indicator_alpha(0.0, false, false), 1.0);
        let a = adv_indicator_alpha(0.1, true, false);
        let b = adv_indicator_alpha(0.7, true, false);
        assert!((a - b).abs() > 0.05, "pulse changes alpha over time");
        assert_eq!(adv_indicator_alpha(0.1, true, true), 1.0);
        assert_eq!(adv_indicator_alpha(0.7, true, true), 1.0);
    }

    #[test]
    fn tab_routing_story_skip_hotspots_focus_menu_and_unavailable_noop() {
        let story = QuickContext {
            mode: StoryMode::Line,
            quick_save_exists: false,
            any_save_exists: false,
            backlog_len: 1,
            line_skippable: true,
        };
        assert_eq!(tab_route(false, false, story), TabRoute::ToggleSkip);
        assert_eq!(tab_route(false, true, story), TabRoute::FocusHotspots);
        assert_eq!(tab_route(true, false, story), TabRoute::None);
        assert_eq!(tab_route(true, true, story), TabRoute::None);
        let unread_unskippable = QuickContext {
            line_skippable: false,
            ..story
        };
        assert_eq!(
            tab_route(false, false, unread_unskippable),
            TabRoute::None,
            "unavailable Skip ignores Tab"
        );
        assert_eq!(
            tab_route(
                false,
                false,
                QuickContext {
                    mode: StoryMode::Choice,
                    ..story
                }
            ),
            TabRoute::None
        );
        assert_eq!(
            tab_route(
                false,
                false,
                QuickContext {
                    mode: StoryMode::End,
                    ..story
                }
            ),
            TabRoute::None
        );
    }

    #[test]
    fn global_hide_ui_covers_dialogue_adv_hotspots_captions_and_restores() {
        // H hides only when in-game (menus leave H to menu input).
        let hidden = hide_ui_step(false, true, true, false, true);
        assert!(hidden.hidden && hidden.consume && !hidden.screenshot);
        assert!(!hide_ui_step(false, false, true, false, true).hidden);

        // While hidden, box/ADV text, captions, the quick bar and hotspot
        // markers are all hidden (the same global state for every screen).
        let vis = hide_ui_visibility(hidden.hidden);
        assert!(!vis.box_and_caption);
        assert!(!vis.quick_bar);
        assert!(!vis.hotspots);

        // A second H restores everything and is consumed.
        let second_h = hide_ui_step(hidden.hidden, true, true, false, true);
        assert!(!second_h.hidden && second_h.consume);
        let restored = hide_ui_visibility(second_h.hidden);
        assert!(restored.box_and_caption && restored.quick_bar && restored.hotspots);

        // A click while hidden restores everything and is consumed (never
        // advances or activates a hotspot).
        let click = hide_ui_step(true, true, false, false, true);
        assert!(!click.hidden && click.consume && !click.screenshot);
        assert_eq!(hide_ui_visibility(click.hidden), restored);

        // S while hidden captures the UI-free frame without restoring.
        let shot = hide_ui_step(true, true, false, true, true);
        assert!(shot.hidden && shot.screenshot && shot.consume);
        assert!(!hide_ui_visibility(shot.hidden).box_and_caption);
        // Idle hidden frames stay consumed/hidden.
        let idle = hide_ui_step(true, true, false, false, false);
        assert!(idle.hidden && idle.consume && !idle.screenshot);
        // S while visible requests a screenshot without consuming other input.
        let visible_s = hide_ui_step(false, true, false, true, true);
        assert!(!visible_s.hidden && visible_s.screenshot && !visible_s.consume);
    }
}
