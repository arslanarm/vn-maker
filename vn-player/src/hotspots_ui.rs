//! Runtime glue for the hotspots/investigation screen. Modal state lives here;
//! geometry/timers come from `crate::hotspots`.

use super::*;
use crate::hotspots::{self, HintTimer, Rect, ScreenShape, TapMachine, TapOutcome, ViewDirection};
use vn_core::story::HotspotViewInfo;

thread_local! {
    static STATE: RefCell<HotspotUi> = RefCell::new(HotspotUi::default());
    /// What the last frame drew, for the `?debug_state=1` probe.
    static DRAWN: RefCell<Drawn> = RefCell::new(Drawn::default());
    static LAST_CURSOR: RefCell<Option<macroquad::miniquad::CursorIcon>> =
        const { RefCell::new(None) };
}

#[derive(Clone)]
struct HoverAnim {
    trans: crate::element_transitions::ElementTransition,
    on: bool,
}

#[derive(Clone)]
enum HoverStep {
    Keep,
    Set(HoverAnim),
    Remove,
}

/// Priority for hotspot view transitions: step > theme > built-in slide.
pub(super) fn resolve_view_transition(
    step: Option<&vn_core::model::Transition>,
    theme: &vn_core::model::Transition,
) -> vn_core::transitions::ResolvedTransition {
    crate::player_transitions::resolve_transition(step, theme)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum ViewTransitionAction {
    None,
    Finish,
    Pause,
    QuickSave,
    QuickLoad,
    Rollback,
}

/// Input during a view transition: Esc/right-click pauses, F5/F9 and
/// skippable rollback settle first; non-skippable ignores confirm and rollback.
pub(super) fn view_transition_action(
    confirm: bool,
    escape: bool,
    right_click: bool,
    f5: bool,
    f9: bool,
    page_up_or_wheel_up: bool,
    skippable: bool,
) -> ViewTransitionAction {
    if escape || right_click {
        ViewTransitionAction::Pause
    } else if f5 {
        ViewTransitionAction::QuickSave
    } else if f9 {
        ViewTransitionAction::QuickLoad
    } else if page_up_or_wheel_up {
        if skippable {
            ViewTransitionAction::Rollback
        } else {
            ViewTransitionAction::None
        }
    } else if confirm && skippable {
        ViewTransitionAction::Finish
    } else {
        ViewTransitionAction::None
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct HotspotVisual {
    pub marker_visible: bool,
    pub highlighted: bool,
    pub hover_art: bool,
    pub tooltip: bool,
}

/// Focus uses the same art/tooltip as mouse hover.
pub(super) fn hotspot_visual_state(
    hovered: bool,
    focused: bool,
    hinted: bool,
    show_all: bool,
    fading_out: bool,
) -> HotspotVisual {
    HotspotVisual {
        marker_visible: show_all || hovered || focused || hinted || fading_out,
        highlighted: hovered || focused || hinted || fading_out,
        hover_art: hovered || focused,
        tooltip: hovered || focused,
    }
}

pub(super) fn hint_control_visible(has_eligible_target: bool) -> bool {
    has_eligible_target
}

/// A hidden control (quick bar / hint) must not intercept pointer/touch input.
pub(super) fn ui_control_accepts(visible: bool, inside: bool) -> bool {
    visible && inside
}

/// Next hover animation for a hotspot when its hovered/focused/hint flag
/// changes. Pure: the draw loop ticks the returned animation. Hover is not a
/// show: while on it holds the hover transition's `scale_to`; on leave the
/// scale returns to 1.0.
fn next_hover_anim(
    existing: Option<&HoverAnim>,
    on: bool,
    tr: &vn_core::transitions::ResolvedTransition,
    instant: bool,
) -> HoverStep {
    use crate::element_transitions::{
        hover_in_from, hover_in_target, hover_out_target, ElementContext, ElementTransition,
    };
    match existing {
        Some(anim) if anim.on == on => HoverStep::Keep,
        Some(anim) => {
            let current = anim.trans.current;
            let to = if on {
                hover_in_target(tr)
            } else {
                hover_out_target(tr, current)
            };
            let trans =
                ElementTransition::start(tr.clone(), ElementContext::Insert, current, to, instant);
            if trans.finished && !on {
                HoverStep::Remove
            } else {
                HoverStep::Set(HoverAnim { trans, on })
            }
        }
        None => {
            if !on {
                return HoverStep::Keep;
            }
            let trans = ElementTransition::start(
                tr.clone(),
                ElementContext::Insert,
                hover_in_from(tr),
                hover_in_target(tr),
                instant,
            );
            HoverStep::Set(HoverAnim { trans, on: true })
        }
    }
}

#[derive(Default)]
struct Drawn {
    hovered: Option<String>,
    tooltip: Option<String>,
    show_all: bool,
}

/// The zones of the pending step for the `?debug_state=1` probe: what the
/// last frame drew (hover, tooltip, all zones) and which zones are visited.
pub fn debug_snapshot(story: &Story) -> Option<crate::preview::HotspotsDebug> {
    let list = story.current_hotspots()?;
    let drawn = DRAWN.with(|cell| {
        let d = cell.borrow();
        (d.hovered.clone(), d.tooltip.clone(), d.show_all)
    });
    Some(crate::preview::HotspotsDebug {
        hovered: drawn.0,
        tooltip: drawn.1,
        visited: list
            .iter()
            .filter(|h| h.visited)
            .map(|h| h.id.clone())
            .collect(),
        show_all: drawn.2,
    })
}

#[derive(Default)]
struct HotspotUi {
    fingerprint: String,
    focus: Option<usize>,
    hovered: Option<usize>,
    hint: HintTimer,
    show_all: bool,
    tap: TapMachine,
    appear: Option<crate::element_transitions::ElementTransition>,
    hover: std::collections::BTreeMap<String, HoverAnim>,
}

fn theme_transition_patch(t: &vn_core::theme::Transition) -> vn_core::model::Transition {
    serde_json::from_value(serde_json::to_value(t).unwrap_or_default()).unwrap_or_default()
}

/// Appear/hover transitions for the pending step: step override > theme
/// defaults. `wait` is ignored (hotspot transitions are non-blocking).
pub(super) fn resolved_hotspot_transitions(
    story: &Story,
    theme: &Theme,
) -> (
    vn_core::transitions::ResolvedTransition,
    vn_core::transitions::ResolvedTransition,
) {
    let theme_appear = theme_transition_patch(&theme.hotspots.appear_transition);
    let theme_hover = theme_transition_patch(&theme.hotspots.hover_transition);
    let mut step_appear = None;
    let mut step_hover = None;
    if let Some(pending) = story.state().pending_hotspots.as_ref() {
        if let Some(vn_core::Step::Hotspots {
            appear_transition,
            hover_transition,
            ..
        }) = story
            .project()
            .scene(&pending.scene)
            .and_then(|scene| scene.steps.get(pending.step))
        {
            step_appear = appear_transition.clone();
            step_hover = hover_transition.clone();
        }
    }
    let mut appear =
        crate::player_transitions::resolve_transition(step_appear.as_ref(), &theme_appear);
    let mut hover =
        crate::player_transitions::resolve_transition(step_hover.as_ref(), &theme_hover);
    appear.wait = false;
    hover.wait = false;
    (appear, hover)
}

fn ensure_step_anims(
    st: &mut HotspotUi,
    fp: &str,
    appear_tr: &vn_core::transitions::ResolvedTransition,
    instant: bool,
) {
    if st.fingerprint == fp {
        return;
    }
    use crate::element_transitions::{show_from, show_target, ElementContext, ElementTransition};
    st.fingerprint = fp.to_string();
    st.focus = None;
    st.hovered = None;
    st.tap.reset();
    st.hover.clear();
    st.appear = Some(ElementTransition::start(
        appear_tr.clone(),
        ElementContext::Insert,
        show_from(appear_tr),
        show_target(appear_tr),
        instant,
    ));
}

fn fingerprint(story: &Story) -> String {
    let pending = story.state().pending_hotspots.as_ref();
    match pending {
        Some(p) => format!(
            "{}:{}:{:?}:{:?}",
            p.scene, p.step, p.current_view, p.step_id
        ),
        None => String::new(),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum ArrowDir {
    Left,
    Right,
    Up,
    Down,
}

pub(crate) fn arrow_rect(
    theme: &Theme,
    layout: &UiLayout,
    dir: ArrowDir,
    fallback_pos: (f64, f64),
) -> Rect {
    let a = &theme.hotspots.nav_arrows;
    let cfg = match dir {
        ArrowDir::Left => a.left.as_ref(),
        ArrowDir::Right => a.right.as_ref(),
        ArrowDir::Up => a.up.as_ref(),
        ArrowDir::Down => a.down.as_ref(),
    };
    let (x, y, size) = match cfg {
        Some(c) => (c.position.x, c.position.y, c.size),
        None => (fallback_pos.0, fallback_pos.1, 56.0),
    };
    let size = layout.w(size) as f64;
    Rect {
        x: x * layout.window_w as f64 - size / 2.0,
        y: y * layout.window_h as f64 - size / 2.0,
        w: size,
        h: size,
    }
}

#[cfg(target_arch = "wasm32")]
extern "C" {
    fn vn_touch_active() -> i32;
}

fn touch_recent() -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        unsafe { vn_touch_active() != 0 }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        false
    }
}

/// Modal input for a pending hotspots step. Direct view switches are applied
/// here; activating a hotspot returns an Intent handled by the runtime pump.
pub(super) fn input(
    story: &mut Story,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) -> Intent {
    if !hotspots::hotspots_active(story) {
        return Intent::None;
    }
    let Some(list) = story.current_hotspots() else {
        return Intent::None;
    };
    if scene_transition_active() || bg_transition_active() {
        let confirm = is_mouse_button_pressed(MouseButton::Left)
            || is_key_pressed(KeyCode::Space)
            || is_key_pressed(KeyCode::Enter)
            || is_key_pressed(KeyCode::KpEnter);
        let escape = is_key_pressed(KeyCode::Escape);
        let right_click = is_mouse_button_pressed(MouseButton::Right);
        let f5 = is_key_pressed(KeyCode::F5);
        let f9 = is_key_pressed(KeyCode::F9);
        let (_, wheel) = mouse_wheel();
        let page_up = is_key_pressed(KeyCode::PageUp) || wheel > 0.0;
        if scene_transition_active() {
            if confirm && scene_transition_click_consumes().is_some() {
                camera_finish();
                effects_finish_if_active();
            }
            return Intent::None;
        }
        let skippable =
            bg_transition_skippable().is_some_and(crate::player_transitions::click_finishes);
        match view_transition_action(confirm, escape, right_click, f5, f9, page_up, skippable) {
            ViewTransitionAction::Pause => {
                bg_transition_finish();
                return Intent::OpenPause;
            }
            ViewTransitionAction::QuickSave => {
                bg_transition_finish();
                return Intent::QuickSave;
            }
            ViewTransitionAction::QuickLoad => {
                bg_transition_finish();
                return Intent::QuickLoad;
            }
            ViewTransitionAction::Rollback => {
                bg_transition_finish();
                return Intent::Rollback;
            }
            ViewTransitionAction::Finish => bg_transition_finish(),
            ViewTransitionAction::None => {}
        }
        return Intent::None;
    }
    if element_blocking() {
        if effects_instant_flag() {
            element_transitions_finish();
        } else {
            if is_key_pressed(KeyCode::F5) {
                element_transitions_finish();
                return Intent::QuickSave;
            }
            if is_key_pressed(KeyCode::F9) {
                element_transitions_finish();
                return Intent::QuickLoad;
            }
            if is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right) {
                element_transitions_finish();
                return Intent::OpenPause;
            }
            let confirm = is_mouse_button_pressed(MouseButton::Left)
                || is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter);
            if confirm {
                element_finish_skippable_blocking();
            }
            return Intent::None;
        }
    }
    // Common game intents stay available during an investigation.
    if is_key_pressed(KeyCode::F5) {
        return Intent::QuickSave;
    }
    if is_key_pressed(KeyCode::F9) {
        return Intent::QuickLoad;
    }
    if is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right) {
        return Intent::OpenPause;
    }
    let (_, wheel) = mouse_wheel();
    if is_key_pressed(KeyCode::PageUp) || wheel > 0.0 {
        return Intent::Rollback;
    }
    if is_key_pressed(KeyCode::PageDown) || wheel < 0.0 {
        return Intent::RollbackForward;
    }
    // Quick bar takes priority over hotspots beneath it. Global H hide-UI
    // consumes input before hotspots_ui::input, so the bar is visible here.
    let hint_visible = hint_control_visible(story.hint_target().is_some());
    let buttons = quick_buttons(theme);
    let rects = quick_menu_rects(fonts, theme, layout);
    if let Some(i) = clicked(&rects) {
        if let Some(b) = buttons.get(i) {
            match b.action {
                QuickAction::Hint => trigger_hint(story, theme),
                QuickAction::ShowHotspots => STATE.with(|c| {
                    let mut st = c.borrow_mut();
                    st.show_all = !st.show_all;
                }),
                action => return quick_action_intent(action),
            }
            return Intent::None;
        }
    }
    // Touch taps activate the topmost hotspot directly (no hover/tooltip).
    // Taps on quick bar/hint/nav arrows fall through to the shared mouse path
    // (web touch simulates mouse clicks).
    let touch_pos = touches()
        .into_iter()
        .find(|t| t.phase == TouchPhase::Started)
        .map(|t| (t.position.x as f64, t.position.y as f64))
        .or_else(|| {
            if touch_recent() && is_mouse_button_pressed(MouseButton::Left) {
                let (x, y) = mouse_position();
                Some((x as f64, y as f64))
            } else {
                None
            }
        });
    if let Some((tx, ty)) = touch_pos {
        let on_ui = ui_control_accepts(hint_visible, clicked_hint_rect(theme, layout, tx, ty))
            || quick_bar_hit(fonts, theme, layout, tx, ty)
            || arrow_hit(story, theme, layout, tx, ty);
        if !on_ui {
            let mut combined = shapes(story, theme, layout, bundle, textures, &list);
            combined.extend(target_shapes(story, theme, layout, bundle, textures, &list));
            let hit = hotspots::pick(&combined, &[], tx, ty)
                .and_then(|id| list.iter().position(|h| h.id == id));
            let outcome = STATE.with(|cell| cell.borrow_mut().tap.tap(hit));
            match outcome {
                TapOutcome::Activate(i) => return Intent::HotspotAct(i),
                TapOutcome::None => return Intent::None,
            }
        }
    }
    let fp = fingerprint(story);
    let (appear_tr, _) = resolved_hotspot_transitions(story, theme);
    let instant = effects_instant_flag();
    STATE.with(|cell| {
        let mut st = cell.borrow_mut();
        ensure_step_anims(&mut st, &fp, &appear_tr, instant);
        st.hint.tick(get_frame_time() as f64);
    });
    let (mx, my) = mouse_position();
    let hovered = {
        let mut combined = shapes(story, theme, layout, bundle, textures, &list);
        combined.extend(target_shapes(story, theme, layout, bundle, textures, &list));
        hotspots::pick(&combined, &[], mx as f64, my as f64)
            .and_then(|id| list.iter().position(|h| h.id == id))
    };
    STATE.with(|cell| {
        let mut st = cell.borrow_mut();
        st.hovered = hovered;
        if let Some(i) = hovered {
            st.focus = Some(i);
        }
    });
    apply_cursor(story, theme, layout, &list, hovered, mx as f64, my as f64);
    // View switching: explicit nav links win, otherwise Left/Right cycle views.
    let nav = current_nav(story);
    let views = views_of(story);
    let switch_dir = if is_key_pressed(KeyCode::Left) || is_key_pressed(KeyCode::Right) {
        Some(if is_key_pressed(KeyCode::Left) {
            ViewDirection::Prev
        } else {
            ViewDirection::Next
        })
    } else {
        None
    };
    if let Some(dir) = switch_dir {
        let linked = match dir {
            ViewDirection::Prev => nav.as_ref().and_then(|n| n.left.clone()),
            ViewDirection::Next => nav.as_ref().and_then(|n| n.right.clone()),
        };
        if let Some(view) = linked {
            switch_view(story, theme, &view);
            return Intent::None;
        }
        if views.len() > 1 {
            let cur = current_view_index(story, &views);
            if let Some(next) = hotspots::cycle_view(cur, views.len(), dir) {
                switch_view(story, theme, &views[next]);
                return Intent::None;
            }
        }
    }
    if is_key_pressed(KeyCode::Down) {
        if let Some(view) = nav.as_ref().and_then(|n| n.down.clone()) {
            switch_view(story, theme, &view);
            return Intent::None;
        }
        STATE.with(|cell| {
            let mut st = cell.borrow_mut();
            st.focus = hotspots::cycle_focus(st.focus, list.len(), 1);
        });
    }
    if is_key_pressed(KeyCode::Up) {
        if let Some(view) = nav.as_ref().and_then(|n| n.up.clone()) {
            switch_view(story, theme, &view);
            return Intent::None;
        }
        STATE.with(|cell| {
            let mut st = cell.borrow_mut();
            st.focus = hotspots::cycle_focus(st.focus, list.len(), -1);
        });
    }
    if is_key_pressed(KeyCode::Tab) {
        let delta = if is_key_down(KeyCode::LeftShift) || is_key_down(KeyCode::RightShift) {
            -1
        } else {
            1
        };
        STATE.with(|cell| {
            let mut st = cell.borrow_mut();
            st.focus = hotspots::cycle_focus(st.focus, list.len(), delta);
        });
    }
    // Theme nav arrows (click = same as the matching key).
    let (mx_a, my_a) = mouse_position();
    if is_mouse_button_pressed(MouseButton::Left) {
        let views = views_of(story);
        let nav = current_nav(story);
        let arrows: Vec<(ArrowDir, Rect)> = [
            (ArrowDir::Left, ViewDirection::Prev, (0.04, 0.5)),
            (ArrowDir::Right, ViewDirection::Next, (0.96, 0.5)),
        ]
        .into_iter()
        .filter_map(|(dir, _v, pos)| {
            let configured = match dir {
                ArrowDir::Left => theme.hotspots.nav_arrows.left.is_some(),
                ArrowDir::Right => theme.hotspots.nav_arrows.right.is_some(),
                _ => false,
            };
            (configured || views.len() > 1).then(|| (dir, arrow_rect(theme, layout, dir, pos)))
        })
        .chain(
            [(ArrowDir::Up, (0.5, 0.08)), (ArrowDir::Down, (0.5, 0.92))]
                .into_iter()
                .filter_map(|(dir, pos)| {
                    let linked = match dir {
                        ArrowDir::Up => nav.as_ref().is_some_and(|n| n.up.is_some()),
                        ArrowDir::Down => nav.as_ref().is_some_and(|n| n.down.is_some()),
                        _ => false,
                    };
                    linked.then(|| (dir, arrow_rect(theme, layout, dir, pos)))
                }),
        )
        .collect();
        for (dir, rect) in arrows {
            if rect.contains(mx_a as f64, my_a as f64) {
                let target = match dir {
                    ArrowDir::Left => nav
                        .as_ref()
                        .and_then(|n| n.left.clone())
                        .or_else(|| cycle_target(story, ViewDirection::Prev)),
                    ArrowDir::Right => nav
                        .as_ref()
                        .and_then(|n| n.right.clone())
                        .or_else(|| cycle_target(story, ViewDirection::Next)),
                    ArrowDir::Up => nav.as_ref().and_then(|n| n.up.clone()),
                    ArrowDir::Down => nav.as_ref().and_then(|n| n.down.clone()),
                };
                if let Some(view) = target {
                    switch_view(story, theme, &view);
                    return Intent::None;
                }
            }
        }
    }

    // Hint button.
    let hint_rect = hint_button_rect(theme, layout);
    let hint_visible = hint_control_visible(story.hint_target().is_some());
    let clicked_hint = ui_control_accepts(hint_visible, clicked_rect(hint_rect));
    if clicked_hint || (hint_visible && is_key_pressed(KeyCode::F1)) {
        trigger_hint(story, theme);
        if clicked_hint {
            return Intent::None;
        }
    }
    // Activate hovered/focused hotspot.
    let activate = is_key_pressed(KeyCode::Enter)
        || is_key_pressed(KeyCode::KpEnter)
        || is_mouse_button_pressed(MouseButton::Left);
    if activate {
        let index = if is_mouse_button_pressed(MouseButton::Left) && !clicked_hint {
            hovered
        } else {
            STATE.with(|cell| {
                let st = cell.borrow();
                st.focus
            })
        };
        if let Some(i) = index {
            if i < list.len() {
                return Intent::HotspotAct(i);
            }
        }
    }
    Intent::None
}

fn step_view_transition(story: &Story) -> Option<vn_core::model::Transition> {
    let p = story.state().pending_hotspots.as_ref()?;
    let scene = story.project().scene(&p.scene)?;
    match scene.steps.get(p.step) {
        Some(vn_core::Step::Hotspots {
            view_transition, ..
        }) => view_transition.clone(),
        _ => None,
    }
}

/// A hint is on show, or the next one waits for its time.
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
pub fn hint_timed() -> bool {
    STATE.with(|cell| {
        let st = cell.borrow();
        st.hint.active() || st.hint.cooling_down()
    })
}

fn switch_view(story: &mut Story, theme: &Theme, view: &str) {
    let step_tr = step_view_transition(story);
    let theme_tr: vn_core::model::Transition = serde_json::from_value(
        serde_json::to_value(&theme.hotspots.view_transition).unwrap_or_default(),
    )
    .unwrap_or_default();
    let resolved = resolve_view_transition(step_tr.as_ref(), &theme_tr);
    let instant = effects_instant_flag()
        || crate::preview::still()
        || scene_transition_active()
        || bg_transition_active();
    let from = story.visual().background.clone();
    if let Err(error) = story.switch_view(view) {
        let _ = error;
        return;
    }
    camera_snap(story.visual().camera);
    bg_transition_start(from, &resolved, instant);
}

fn trigger_hint(story: &mut Story, theme: &Theme) {
    let Some(key) = story.hint_target() else {
        return;
    };
    let current = story
        .state()
        .pending_hotspots
        .as_ref()
        .and_then(|p| p.current_view.clone());
    if key.view_id.is_some() && key.view_id != current {
        if let Some(view) = key.view_id.clone() {
            switch_view(story, theme, &view);
        }
    }
    STATE.with(|cell| {
        cell.borrow_mut().hint.trigger(
            key,
            theme.hotspots.hint_seconds,
            theme.hotspots.hint_cooldown_seconds,
        );
    });
}

fn clicked_rect(rect: Rect) -> bool {
    if !is_mouse_button_pressed(MouseButton::Left) {
        return false;
    }
    let (mx, my) = mouse_position();
    rect.contains(mx as f64, my as f64)
}

pub(crate) fn hint_button_rect(theme: &Theme, layout: &UiLayout) -> Rect {
    let h = &theme.hotspots.hint_button;
    let size = layout.w(h.size) as f64;
    let (sw, sh) = (layout.window_w as f64, layout.window_h as f64);
    Rect {
        x: h.position.x * sw - size / 2.0,
        y: h.position.y * sh - size / 2.0,
        w: size,
        h: size,
    }
}

fn icon_for(cursor: vn_core::model::HotspotCursor) -> macroquad::miniquad::CursorIcon {
    use macroquad::miniquad::CursorIcon;
    use vn_core::model::HotspotCursor;
    match cursor {
        HotspotCursor::Pointer => CursorIcon::Pointer,
        HotspotCursor::Default => CursorIcon::Default,
        HotspotCursor::Crosshair => CursorIcon::Crosshair,
        HotspotCursor::Help => CursorIcon::Help,
    }
}

fn apply_cursor(
    story: &Story,
    theme: &Theme,
    layout: &UiLayout,
    list: &[HotspotViewInfo],
    hovered: Option<usize>,
    x: f64,
    y: f64,
) {
    let icon = if let Some(i) = hovered {
        list.get(i)
            .map(|h| icon_for(h.cursor))
            .unwrap_or(macroquad::miniquad::CursorIcon::Pointer)
    } else if arrow_hit(story, theme, layout, x, y) {
        macroquad::miniquad::CursorIcon::Pointer
    } else {
        macroquad::miniquad::CursorIcon::Default
    };
    set_cursor_icon(icon);
}

fn set_cursor_icon(icon: macroquad::miniquad::CursorIcon) {
    LAST_CURSOR.with(|cell| {
        let mut last = cell.borrow_mut();
        if *last != Some(icon) {
            *last = Some(icon);
            macroquad::miniquad::window::set_mouse_cursor(icon);
        }
    });
}

pub(super) fn reset_cursor() {
    set_cursor_icon(macroquad::miniquad::CursorIcon::Default);
}

fn clicked_hint_rect(theme: &Theme, layout: &UiLayout, x: f64, y: f64) -> bool {
    hint_button_rect(theme, layout).contains(x, y)
}

fn quick_bar_hit(fonts: &FontRoles, theme: &Theme, layout: &UiLayout, x: f64, y: f64) -> bool {
    quick_menu_rects(fonts, theme, layout).iter().any(|r| {
        r.x as f64 <= x && x <= (r.x + r.w) as f64 && r.y as f64 <= y && y <= (r.y + r.h) as f64
    })
}

fn arrow_hit(story: &Story, theme: &Theme, layout: &UiLayout, x: f64, y: f64) -> bool {
    let views = views_of(story);
    let nav = current_nav(story);
    let mut rects = Vec::new();
    if views.len() > 1 || theme.hotspots.nav_arrows.left.is_some() {
        rects.push(arrow_rect(theme, layout, ArrowDir::Left, (0.04, 0.5)));
    }
    if views.len() > 1 || theme.hotspots.nav_arrows.right.is_some() {
        rects.push(arrow_rect(theme, layout, ArrowDir::Right, (0.96, 0.5)));
    }
    if nav.as_ref().is_some_and(|n| n.up.is_some()) {
        rects.push(arrow_rect(theme, layout, ArrowDir::Up, (0.5, 0.08)));
    }
    if nav.as_ref().is_some_and(|n| n.down.is_some()) {
        rects.push(arrow_rect(theme, layout, ArrowDir::Down, (0.5, 0.92)));
    }
    rects.iter().any(|r| r.contains(x, y))
}

fn cycle_target(story: &Story, dir: ViewDirection) -> Option<String> {
    let views = views_of(story);
    if views.len() <= 1 {
        return None;
    }
    let cur = current_view_index(story, &views);
    hotspots::cycle_view(cur, views.len(), dir).map(|i| views[i].clone())
}

fn current_nav(story: &Story) -> Option<vn_core::model::HotspotNav> {
    let p = story.state().pending_hotspots.as_ref()?;
    let scene = story.project().scene(&p.scene)?;
    let Some(vn_core::Step::Hotspots { views, .. }) = scene.steps.get(p.step) else {
        return None;
    };
    let view = p
        .current_view
        .as_deref()
        .and_then(|id| views.iter().find(|v| v.id == id))
        .or_else(|| views.first())?;
    view.nav.clone()
}

fn views_of(story: &Story) -> Vec<String> {
    let Some(p) = story.state().pending_hotspots.as_ref() else {
        return Vec::new();
    };
    let Some(scene) = story.project().scene(&p.scene) else {
        return Vec::new();
    };
    match scene.steps.get(p.step) {
        Some(vn_core::Step::Hotspots { views, .. }) => views.iter().map(|v| v.id.clone()).collect(),
        _ => Vec::new(),
    }
}

fn current_view_index(story: &Story, views: &[String]) -> usize {
    let cur = story
        .state()
        .pending_hotspots
        .as_ref()
        .and_then(|p| p.current_view.as_deref());
    views
        .iter()
        .position(|v| Some(v.as_str()) == cur)
        .unwrap_or(0)
}

fn shapes(
    story: &Story,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    list: &[HotspotViewInfo],
) -> Vec<(String, ScreenShape)> {
    let _ = theme;
    let (sw, sh) = (layout.window_w as f64, layout.window_h as f64);
    let (tex_w, tex_h) = background_dims(story, layout, bundle, textures);
    let cam = story.visual().camera;
    let mut out = Vec::new();
    for h in list {
        if let Some(area) = &h.area {
            let shape = hotspots::area_to_screen(area, cam, tex_w, tex_h, sw, sh);
            out.push((h.id.clone(), shape));
        }
    }
    out
}

fn target_shapes(
    story: &Story,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    list: &[HotspotViewInfo],
) -> Vec<(String, ScreenShape)> {
    let mut out = Vec::new();
    for h in list {
        let Some(target) = &h.target else {
            continue;
        };
        let rect = match target {
            vn_core::model::HotspotTarget::Sprite { character } => {
                sprite_rect(story, theme, layout, bundle, textures, character)
            }
            vn_core::model::HotspotTarget::Insert { insert } => {
                insert_rect(story, theme, layout, bundle, textures, insert)
            }
        };
        if let Some(r) = rect {
            out.push((h.id.clone(), ScreenShape::Rect(r)));
        }
    }
    out
}

fn background_dims(
    story: &Story,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) -> (f64, f64) {
    let (sw, sh) = (layout.window_w as f64, layout.window_h as f64);
    let Some(asset) = story.visual().background.as_deref() else {
        return (sw, sh);
    };
    if let Some((_, def, _)) = animation_frame(
        bundle,
        textures,
        "hotspot-bg-dims",
        asset,
        true,
        false, // dimensions only; motion mode is irrelevant here
    ) {
        let (w, h) = def.logical_dimensions();
        return (w as f64, h as f64);
    }
    if let Some(tex) = textures.get(bundle, asset) {
        return (tex.width() as f64, tex.height() as f64);
    }
    (sw, sh)
}

fn world_view(
    story: &Story,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) -> (f64, f64, f64, f64, vn_core::story::CameraState) {
    let (sw, sh) = (layout.window_w as f64, layout.window_h as f64);
    let (tex_w, tex_h) = background_dims(story, layout, bundle, textures);
    let (world_w, world_h) = hotspots::cover_world(tex_w, tex_h, sw, sh);
    let camera = clamp_to_view(story.visual().camera, tex_w, tex_h, sw, sh);
    (sw, sh, world_w, world_h, camera)
}

fn asset_dims(bundle: &Bundle, textures: &mut Textures, asset: &str) -> Option<(f32, f32)> {
    if let Some((_, def, _)) = animation_frame(
        bundle,
        textures,
        "hotspot-dims",
        asset,
        true,
        false, // dimensions only; motion mode is irrelevant here
    ) {
        let (w, h) = def.logical_dimensions();
        return Some((w as f32, h as f32));
    }
    textures.get(bundle, asset).map(|t| (t.width(), t.height()))
}

pub(crate) fn sprite_rect(
    story: &Story,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    character: &str,
) -> Option<Rect> {
    let sprite = story.visual().sprite(character)?;
    let (sw, sh, world_w, world_h, camera) = world_view(story, layout, bundle, textures);
    let (tw, th) = sprite
        .asset
        .as_deref()
        .and_then(|a| asset_dims(bundle, textures, a))
        .unwrap_or((1.0, 2.0));
    let _ = theme;
    let aspect = tw / th.max(1.0);
    let base = crate::layout::sprite_stage_rect(
        sw as f32,
        sh as f32,
        aspect,
        &sprite.position,
        sprite.scale,
    );
    let rect = crate::layout::sprite_camera_rect(
        base,
        sw as f32,
        sh as f32,
        world_w as f32,
        world_h as f32,
        camera,
    );
    Some(Rect {
        x: rect.x as f64,
        y: rect.y as f64,
        w: rect.w as f64,
        h: rect.h as f64,
    })
}

pub(crate) fn insert_rect(
    story: &Story,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    id: &str,
) -> Option<Rect> {
    let state = story.visual().inserts.get(id)?;
    let _ = (theme, bundle, textures);
    let (sw, sh) = (layout.window_w as f64, layout.window_h as f64);
    let w = state.width * sw;
    let h = state.height.map(|h| h * sh).unwrap_or(w * 0.5);
    Some(Rect {
        x: state.position.x * sw - w / 2.0,
        y: state.position.y * sh - h / 2.0,
        w,
        h,
    })
}

/// Draw markers/hint/progress/nav/tooltip over the world for a pending step.
#[allow(clippy::too_many_arguments)]
pub(super) fn draw(
    story: &Story,
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    if !hotspots::hotspots_active(story) {
        return;
    }
    let Some(list) = story.current_hotspots() else {
        return;
    };
    if list.is_empty() || scene_transition_active() || bg_transition_active() {
        return;
    }
    let (appear_tr, hover_tr) = resolved_hotspot_transitions(story, theme);
    let instant = effects_instant_flag();
    let (show_all, hovered, focus, hint_target) = STATE.with(|cell| {
        let mut st = cell.borrow_mut();
        let fp = fingerprint(story);
        ensure_step_anims(&mut st, &fp, &appear_tr, instant);
        (
            is_key_down(KeyCode::Space) || st.show_all,
            st.hovered,
            st.focus,
            st.hint.target().cloned(),
        )
    });
    DRAWN.with(|cell| {
        *cell.borrow_mut() = Drawn {
            hovered: hovered
                .or(focus)
                .and_then(|i| list.get(i))
                .map(|h| h.id.clone()),
            tooltip: None,
            show_all,
        };
    });
    let dt_ms = get_frame_time() as f64 * 1000.0;
    let on_flags: Vec<(String, bool)> = list
        .iter()
        .enumerate()
        .map(|(i, h)| {
            let is_hover = hovered == Some(i);
            let is_focus = focus == Some(i);
            let is_hint = hint_target.as_ref().is_some_and(|k| {
                k.hotspot_id == h.id && (k.view_id == h.view_id || k.view_id.is_none())
            });
            (h.id.clone(), is_hover || is_focus || is_hint)
        })
        .collect();
    let (appear_frame, hover_frames) = STATE.with(|cell| {
        use crate::element_transitions::ElementFrame;
        let mut st = cell.borrow_mut();
        if let Some(a) = &mut st.appear {
            a.tick(dt_ms, instant);
        }
        for (id, on) in &on_flags {
            let step = {
                let existing = st.hover.get(id);
                next_hover_anim(existing, *on, &hover_tr, instant)
            };
            match step {
                HoverStep::Keep => {}
                HoverStep::Set(anim) => {
                    st.hover.insert(id.clone(), anim);
                }
                HoverStep::Remove => {
                    st.hover.remove(id);
                }
            }
        }
        for anim in st.hover.values_mut() {
            anim.trans.tick(dt_ms, instant);
        }
        st.hover.retain(|_, a| !(a.trans.finished && !a.on));
        let appear_frame = st
            .appear
            .as_ref()
            .map(|a| a.frame())
            .unwrap_or_else(ElementFrame::default);
        let hover_frames: std::collections::BTreeMap<String, (ElementFrame, bool)> = st
            .hover
            .iter()
            .map(|(id, a)| (id.clone(), (a.trans.frame(), a.on)))
            .collect();
        (appear_frame, hover_frames)
    });
    let shapes = shapes(story, theme, layout, bundle, textures, &list);
    let targets = target_shapes(story, theme, layout, bundle, textures, &list);
    let styles = &theme.hotspots;
    for (i, h) in list.iter().enumerate() {
        let is_hover = hovered == Some(i);
        let is_focus = focus == Some(i);
        let is_hint = hint_target.as_ref().is_some_and(|k| {
            k.hotspot_id == h.id && (k.view_id == h.view_id || k.view_id.is_none())
        });
        let hover_entry = hover_frames.get(&h.id);
        let hover_frame = hover_entry
            .map(|(f, _)| *f)
            .unwrap_or_else(crate::element_transitions::ElementFrame::default);
        let fading_out = hover_entry.is_some_and(|(f, on)| !*on && f.alpha > 0.001);
        let visible_marker = show_all || is_hover || is_focus || is_hint || fading_out;
        let shape = shapes
            .iter()
            .find(|(id, _)| id == &h.id)
            .map(|(_, s)| s.clone())
            .or_else(|| {
                targets
                    .iter()
                    .find(|(id, _)| id == &h.id)
                    .map(|(_, s)| s.clone())
            });
        let Some(shape) = shape else { continue };
        let visited_mark = if h.visited {
            styles.visited.mark.as_deref()
        } else {
            None
        };
        let alpha = (appear_frame.alpha * hover_frame.alpha).clamp(0.0, 1.0);
        let scale = appear_frame.scale * hover_frame.scale;
        let ox = (appear_frame.x + hover_frame.x) * sw;
        let oy = (appear_frame.y + hover_frame.y) * sh;
        let tshape = transformed_shape(&shape, scale, ox, oy);
        if !visible_marker {
            if let Some(mark) = visited_mark {
                if alpha > 0.001 {
                    draw_visited_mark(&tshape, mark, bundle, textures, alpha);
                }
            }
            continue;
        }
        let highlighted = is_hint || is_hover || is_focus || fading_out;
        let style = if highlighted {
            &styles.focus
        } else {
            &styles.highlight
        };
        if alpha <= 0.001 {
            continue;
        }
        let mut fill = style
            .fill
            .as_deref()
            .or(styles.outline.fill.as_deref())
            .map(theme_color);
        // Visited tint applies to the base/highlight style only; hover and
        // focus keep their own fill so keyboard focus always stays visible.
        if h.visited && !highlighted {
            if let Some(tint) = styles.visited.tint.as_deref() {
                fill = Some(theme_color(tint));
            }
        }
        let mut outline = style
            .outline
            .as_deref()
            .map(theme_color)
            .unwrap_or_else(|| theme_color(&styles.outline.color));
        let visited_dim = if h.visited {
            1.0 - styles.visited.dim.clamp(0.0, 1.0)
        } else {
            1.0
        };
        let (fill_opacity, outline_opacity) =
            marker_opacities(style.opacity, styles.outline.opacity, alpha, visited_dim);
        outline.a *= outline_opacity;
        draw_shape(&tshape, fill, fill_opacity, outline, styles.outline.width);
        let visual = hotspot_visual_state(is_hover, is_focus, is_hint, show_all, fading_out);
        if visual.hover_art {
            if let Some(img) = h.hover_image.as_deref().or(styles.hover_image.as_deref()) {
                if let (Some(tex), ScreenShape::Rect(r)) = (textures.get(bundle, img), &tshape) {
                    draw_texture_ex(
                        &tex,
                        r.x as f32,
                        r.y as f32,
                        Color::new(1.0, 1.0, 1.0, style.opacity as f32 * alpha),
                        DrawTextureParams {
                            dest_size: Some(vec2(r.w as f32, r.h as f32)),
                            ..Default::default()
                        },
                    );
                }
            }
            if visual.tooltip {
                if let Some(text) = h.tooltip.as_deref() {
                    let (mx, my) = if is_hover {
                        mouse_position()
                    } else {
                        match &tshape {
                            ScreenShape::Rect(r) => ((r.x + r.w / 2.0) as f32, (r.y + r.h) as f32),
                            ScreenShape::Polygon(points) => {
                                let (sx, sy) = points
                                    .iter()
                                    .fold((0.0, 0.0), |acc, p| (acc.0 + p.0, acc.1 + p.1));
                                let n = points.len().max(1) as f64;
                                ((sx / n) as f32, (sy / n) as f32)
                            }
                        }
                    };
                    draw_tooltip(text, mx, my, theme, layout, fonts);
                    DRAWN.with(|cell| cell.borrow_mut().tooltip = Some(text.to_string()));
                }
            }
        }
        if let Some(mark) = visited_mark {
            draw_visited_mark(&tshape, mark, bundle, textures, alpha);
        }
    }
    if hint_control_visible(story.hint_target().is_some()) {
        let hr = hint_button_rect(theme, layout);
        let hint = &styles.hint_button;
        let enabled = STATE.with(|c| c.borrow().hint.can_trigger());
        let hovered = mouse_position_opt()
            .map(|(x, y)| {
                hr.x as f32 <= x
                    && x <= (hr.x + hr.w) as f32
                    && hr.y as f32 <= y
                    && y <= (hr.y + hr.h) as f32
            })
            .unwrap_or(false);
        let art =
            hint_button_art(hint, enabled, hovered).and_then(|path| textures.get(bundle, path));
        let alpha = if enabled { 1.0 } else { 0.5 };
        if let Some(texture) = art {
            let aspect = if texture.height() > 0.0 {
                texture.width() / texture.height()
            } else {
                1.0
            };
            let w = hr.w as f32;
            let h = (w / aspect).min(hr.h as f32);
            let x = hr.x as f32 + (hr.w as f32 - w) * 0.5;
            let y = hr.y as f32 + (hr.h as f32 - h) * 0.5;
            draw_texture_ex(
                &texture,
                x,
                y,
                with_opacity(WHITE, alpha * hint.opacity),
                DrawTextureParams {
                    dest_size: Some(vec2(w, h)),
                    ..Default::default()
                },
            );
        } else {
            let bg = style_or(&hint.style);
            let color = theme_color(&bg);
            draw_rectangle(
                hr.x as f32,
                hr.y as f32,
                hr.w as f32,
                hr.h as f32,
                with_opacity(color, alpha * hint.opacity),
            );
            let fs = (hr.h * 0.5) as u16;
            let dims = measure_text(&hint.fallback, Some(&fonts.ui), fs, 1.0);
            draw_text_ex(
                &hint.fallback,
                hr.x as f32 + hr.w as f32 / 2.0 - dims.width / 2.0,
                hr.y as f32 + hr.h as f32 / 2.0 + dims.height / 4.0,
                TextParams {
                    font: Some(&fonts.ui),
                    font_size: fs,
                    color: WHITE,
                    ..Default::default()
                },
            );
        }
    }
    // Progress only for all_required.
    if let (true, Some((done, total))) = (styles.progress.show, story.hotspot_progress()) {
        let text = hotspots::progress_text(&styles.progress.format, done, total);
        let size = layout.font_size(styles.progress.style.size);
        let font = style_font(
            fonts,
            styles.progress.style.font,
            vn_core::theme::FontRole::Ui,
        );
        let p = styles.progress.position;
        let x = p.x * sw as f64;
        let y = p.y * sh as f64;
        let dims = measure_text(&text, Some(font), size, 1.0);
        if let Some(bg) = styles.progress.background.as_deref() {
            let pad_x = layout.w(6.0);
            let pad_y = layout.h(4.0);
            let bg_rect = progress_background_rect(
                x as f32,
                y as f32,
                dims.width,
                dims.height,
                dims.offset_y,
                pad_x,
                pad_y,
            );
            draw_rectangle(
                bg_rect.x,
                bg_rect.y,
                bg_rect.w,
                bg_rect.h,
                with_opacity(theme_color(bg), styles.progress.opacity.clamp(0.0, 1.0)),
            );
        }
        draw_text_ex(
            &text,
            x as f32,
            y as f32,
            TextParams {
                font: Some(font),
                font_size: size,
                color: theme_color(&styles.progress.style.color),
                ..Default::default()
            },
        );
    }
    // View nav arrows: theme image/hover_image when set, chevron fallback.
    let views = views_of(story);
    let nav = current_nav(story);
    let (mx, my) = mouse_position();
    let mut arrows: Vec<(ArrowDir, ViewDirection, (f64, f64))> = Vec::new();
    if views.len() > 1 || theme.hotspots.nav_arrows.left.is_some() {
        arrows.push((ArrowDir::Left, ViewDirection::Prev, (0.04, 0.5)));
    }
    if views.len() > 1 || theme.hotspots.nav_arrows.right.is_some() {
        arrows.push((ArrowDir::Right, ViewDirection::Next, (0.96, 0.5)));
    }
    if nav.as_ref().and_then(|n| n.up.as_ref()).is_some() {
        arrows.push((ArrowDir::Up, ViewDirection::Prev, (0.5, 0.08)));
    }
    if nav.as_ref().and_then(|n| n.down.as_ref()).is_some() {
        arrows.push((ArrowDir::Down, ViewDirection::Next, (0.5, 0.92)));
    }
    for (dir, view_dir, pos) in arrows {
        let rect = arrow_rect(theme, layout, dir, pos);
        if !rect.contains(mx as f64, my as f64) && !arrow_visible(theme, dir) {
            continue;
        }
        let cfg = match dir {
            ArrowDir::Left => theme.hotspots.nav_arrows.left.as_ref(),
            ArrowDir::Right => theme.hotspots.nav_arrows.right.as_ref(),
            ArrowDir::Up => theme.hotspots.nav_arrows.up.as_ref(),
            ArrowDir::Down => theme.hotspots.nav_arrows.down.as_ref(),
        };
        let hovered = rect.contains(mx as f64, my as f64);
        let image = cfg.and_then(|c| {
            if hovered {
                c.hover_image.as_deref().or(c.image.as_deref())
            } else {
                c.image.as_deref()
            }
        });
        let opacity = cfg.map(|c| c.opacity).unwrap_or(1.0).clamp(0.0, 1.0) as f32;
        if let Some(path) = image {
            if let Some(tex) = textures.get(bundle, path) {
                draw_texture_ex(
                    &tex,
                    rect.x as f32,
                    rect.y as f32,
                    Color::new(1.0, 1.0, 1.0, opacity),
                    DrawTextureParams {
                        dest_size: Some(vec2(rect.w as f32, rect.h as f32)),
                        ..Default::default()
                    },
                );
                continue;
            }
        }
        let label = match dir {
            ArrowDir::Left | ArrowDir::Up
                if view_dir == ViewDirection::Prev && dir == ArrowDir::Up =>
            {
                "^"
            }
            ArrowDir::Left => "<",
            ArrowDir::Right => ">",
            ArrowDir::Up => "^",
            ArrowDir::Down => "v",
        };
        draw_text_ex(
            label,
            rect.x as f32 + rect.w as f32 * 0.3,
            rect.y as f32 + rect.h as f32 * 0.7,
            TextParams {
                font: Some(&fonts.ui),
                font_size: (rect.w as f32 * 0.7) as u16,
                color: with_opacity(WHITE, opacity as f64),
                ..Default::default()
            },
        );
    }
}

fn arrow_visible(theme: &Theme, dir: ArrowDir) -> bool {
    let a = &theme.hotspots.nav_arrows;
    let cfg = match dir {
        ArrowDir::Left => a.left.as_ref(),
        ArrowDir::Right => a.right.as_ref(),
        ArrowDir::Up => a.up.as_ref(),
        ArrowDir::Down => a.down.as_ref(),
    };
    cfg.is_some_and(|c| c.visible != "never" && c.visible != "false")
}

fn style_or(style: &vn_core::theme::ButtonStyle) -> String {
    style.normal.color.clone()
}

/// Which hint-button image to draw for the current enabled/hover state.
pub(super) fn hint_button_art(
    hint: &vn_core::theme::HintButton,
    enabled: bool,
    hovered: bool,
) -> Option<&str> {
    if enabled && hovered {
        hint.hover_image.as_deref().or(hint.image.as_deref())
    } else {
        hint.image.as_deref()
    }
}

fn shape_bounds(shape: &ScreenShape) -> Rect {
    match shape {
        ScreenShape::Rect(r) => *r,
        ScreenShape::Polygon(points) => {
            let mut min_x = f64::INFINITY;
            let mut min_y = f64::INFINITY;
            let mut max_x = f64::NEG_INFINITY;
            let mut max_y = f64::NEG_INFINITY;
            for (x, y) in points {
                min_x = min_x.min(*x);
                min_y = min_y.min(*y);
                max_x = max_x.max(*x);
                max_y = max_y.max(*y);
            }
            Rect {
                x: min_x,
                y: min_y,
                w: (max_x - min_x).max(0.0),
                h: (max_y - min_y).max(0.0),
            }
        }
    }
}

fn draw_visited_mark(
    shape: &ScreenShape,
    mark: &str,
    bundle: &Bundle,
    textures: &mut Textures,
    alpha: f32,
) {
    let Some(texture) = textures.get(bundle, mark) else {
        return;
    };
    let bounds = shape_bounds(shape);
    let max_size = bounds.w.min(bounds.h) * 0.45;
    if max_size <= 0.0 || texture.width() <= 0.0 || texture.height() <= 0.0 {
        return;
    }
    let aspect = texture.width() / texture.height();
    let (w, h) = if aspect >= 1.0 {
        (max_size as f32, (max_size / aspect as f64) as f32)
    } else {
        ((max_size * aspect as f64) as f32, max_size as f32)
    };
    draw_texture_ex(
        &texture,
        (bounds.x + bounds.w * 0.5) as f32 - w * 0.5,
        (bounds.y + bounds.h * 0.5) as f32 - h * 0.5,
        with_opacity(WHITE, alpha as f64),
        DrawTextureParams {
            dest_size: Some(vec2(w, h)),
            ..Default::default()
        },
    );
}

/// Opacity of a hotspot marker's fill and outline. A visited zone is dimmed
/// as a whole, including outline-only markers (the default style has no fill).
fn marker_opacities(
    style_opacity: f64,
    outline_opacity: f64,
    alpha: f32,
    visited_dim: f64,
) -> (f64, f32) {
    (
        style_opacity * alpha as f64 * visited_dim,
        alpha * outline_opacity.clamp(0.0, 1.0) as f32 * visited_dim as f32,
    )
}

fn draw_shape(shape: &ScreenShape, fill: Option<Color>, opacity: f64, outline: Color, width: f64) {
    match shape {
        ScreenShape::Rect(r) => {
            if let Some(c) = fill {
                draw_rectangle(
                    r.x as f32,
                    r.y as f32,
                    r.w as f32,
                    r.h as f32,
                    with_opacity(c, opacity),
                );
            }
            draw_rectangle_lines(
                r.x as f32,
                r.y as f32,
                r.w as f32,
                r.h as f32,
                width as f32,
                outline,
            );
        }
        ScreenShape::Polygon(points) => {
            if let Some(c) = fill {
                if points.len() >= 3 {
                    let (x0, y0) = points[0];
                    for w in points.windows(2) {
                        draw_triangle(
                            vec2(x0 as f32, y0 as f32),
                            vec2(w[0].0 as f32, w[0].1 as f32),
                            vec2(w[1].0 as f32, w[1].1 as f32),
                            with_opacity(c, opacity),
                        );
                    }
                }
            }
            for i in 0..points.len() {
                let a = points[i];
                let b = points[(i + 1) % points.len()];
                draw_line(
                    a.0 as f32,
                    a.1 as f32,
                    b.0 as f32,
                    b.1 as f32,
                    width as f32,
                    outline,
                );
            }
        }
    }
}

fn transformed_shape(shape: &ScreenShape, scale: f32, ox: f32, oy: f32) -> ScreenShape {
    if (scale - 1.0).abs() < 1e-4 && ox.abs() < 1e-3 && oy.abs() < 1e-3 {
        return shape.clone();
    }
    match shape {
        ScreenShape::Rect(r) => {
            let cx = r.x + r.w * 0.5 + ox as f64;
            let cy = r.y + r.h * 0.5 + oy as f64;
            let w = r.w * scale as f64;
            let h = r.h * scale as f64;
            ScreenShape::Rect(Rect {
                x: cx - w * 0.5,
                y: cy - h * 0.5,
                w,
                h,
            })
        }
        ScreenShape::Polygon(points) => {
            let n = points.len().max(1) as f64;
            let cx = points.iter().map(|p| p.0).sum::<f64>() / n;
            let cy = points.iter().map(|p| p.1).sum::<f64>() / n;
            ScreenShape::Polygon(
                points
                    .iter()
                    .map(|(x, y)| {
                        (
                            cx + (x - cx) * scale as f64 + ox as f64,
                            cy + (y - cy) * scale as f64 + oy as f64,
                        )
                    })
                    .collect(),
            )
        }
    }
}

/// Pure tooltip box layout: wraps at `max_width`, uses the given baseline
/// step (`size * 1.25 + line_spacing`), and keeps equal top/bottom padding
/// using each line's `offset_y`/height ink metrics.
struct TooltipBox {
    lines: Vec<String>,
    top: f32,
    line_step: f32,
    width: f32,
    height: f32,
}

fn layout_tooltip(
    text: &str,
    max_width: f32,
    line_step: f32,
    padding: f32,
    mut measure: impl FnMut(&str) -> (f32, f32, f32),
) -> TooltipBox {
    let lines = crate::layout::wrap_with(text, max_width.max(1.0), |trial| measure(trial).0);
    let mut max_w = 0.0f32;
    let mut top = 0.0f32;
    let mut descent = 0.0f32;
    for line in &lines {
        let (w, h, offset_y) = measure(line);
        max_w = max_w.max(w);
        top = top.max(offset_y);
        descent = descent.max((h - offset_y).max(0.0));
    }
    let line_step = line_step.max(0.0);
    let height = top + line_step * lines.len().saturating_sub(1) as f32 + descent + padding * 2.0;
    TooltipBox {
        lines,
        top,
        line_step,
        width: max_w + padding * 2.0,
        height,
    }
}

fn progress_background_rect(
    x: f32,
    y: f32,
    text_w: f32,
    text_h: f32,
    offset_y: f32,
    pad_x: f32,
    pad_y: f32,
) -> Area {
    Area {
        x: x - pad_x,
        y: y - offset_y - pad_y,
        w: text_w + pad_x * 2.0,
        h: text_h + pad_y * 2.0,
    }
}

fn draw_tooltip(text: &str, x: f32, y: f32, theme: &Theme, layout: &UiLayout, fonts: &FontRoles) {
    let ts = &theme.hotspots.tooltip;
    let size = layout.font_size(ts.style.size);
    let font = style_font(fonts, ts.style.font, vn_core::theme::FontRole::Ui);
    let max_width = layout.w(ts.max_width).max(1.0);
    let line_spacing = layout.h(ts.style.line_spacing).max(0.0);
    let line_step = size as f32 * 1.25 + line_spacing;
    let pad = 8.0;
    let boxed = layout_tooltip(text, max_width, line_step, pad, |trial| {
        let dims = measure_text(trial, Some(font), size, 1.0);
        (dims.width, dims.height, dims.offset_y)
    });
    let w = boxed.width;
    let h = boxed.height;
    let bx = (x + 14.0).min(layout.window_w - w).max(0.0);
    let by = (y + 18.0).min(layout.window_h - h).max(0.0);
    if let Some(bg) = ts.background.as_deref() {
        draw_rectangle(bx, by, w, h, with_opacity(theme_color(bg), ts.opacity));
    }
    let color = theme_color(&ts.style.color);
    for (index, line) in boxed.lines.iter().enumerate() {
        draw_text_ex(
            line,
            bx + pad,
            by + pad + boxed.top + index as f32 * boxed.line_step,
            TextParams {
                font: Some(font),
                font_size: size,
                color,
                ..Default::default()
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::model::{Easing, TransitionKind};
    use vn_core::transitions::ResolvedTransition;

    #[test]
    fn tooltip_layout_wraps_at_max_width_and_uses_line_step() {
        let measure = |text: &str| (text.chars().count() as f32 * 10.0, 20.0, 15.0);
        let tight = layout_tooltip("Find the hidden key", 100.0, 20.0, 8.0, measure);
        assert!(tight.lines.len() > 1, "{:?}", tight.lines);
        for line in &tight.lines {
            assert!(measure(line).0 <= 100.0, "line too wide: {line:?}");
        }
        assert_eq!(tight.lines.join(" "), "Find the hidden key");
        assert_eq!(tight.top, 15.0);
        assert_eq!(tight.line_step, 20.0);
        assert_eq!(tight.width, 116.0);
        assert_eq!(
            tight.height,
            15.0 + 20.0 * (tight.lines.len() - 1) as f32 + 5.0 + 16.0
        );

        let spaced = layout_tooltip("Find the hidden key", 100.0, 26.0, 8.0, measure);
        assert_eq!(spaced.line_step, 26.0);
        assert_eq!(
            spaced.height - tight.height,
            6.0 * (tight.lines.len() - 1) as f32
        );

        let single = layout_tooltip("Door", 100.0, 20.0, 8.0, measure);
        assert_eq!(single.lines, vec!["Door"]);
        assert_eq!(single.height, 20.0 + 16.0);
        assert_eq!(single.top, 15.0);
    }

    #[test]
    fn progress_background_rect_wraps_the_measured_text() {
        let rect = progress_background_rect(100.0, 80.0, 40.0, 18.0, 14.0, 6.0, 4.0);
        assert_eq!(rect.x, 94.0);
        assert_eq!(rect.y, 62.0);
        assert_eq!(rect.w, 52.0);
        assert_eq!(rect.h, 26.0);
    }

    #[test]
    fn hotspot_hover_holds_scale_and_unhover_returns_to_one() {
        let mut zoom = ResolvedTransition {
            kind: TransitionKind::Zoom,
            duration_ms: 100.0,
            easing: Easing::Linear,
            scale_from: 0.8,
            scale_to: 1.15,
            scale_from_explicit: true,
            scale_to_explicit: true,
            ..Default::default()
        };
        let mut anim = match next_hover_anim(None, true, &zoom, false) {
            HoverStep::Set(a) => a,
            _ => panic!("hover on starts an animation"),
        };
        anim.trans.tick(100.0, false);
        assert!((anim.trans.frame().scale - 1.15).abs() < 1e-4);
        // Staying hovered keeps (holds) the animation/scale.
        assert!(matches!(
            next_hover_anim(Some(&anim), true, &zoom, false),
            HoverStep::Keep
        ));
        let mut out = match next_hover_anim(Some(&anim), false, &zoom, false) {
            HoverStep::Set(a) => a,
            _ => panic!("unhover starts an animation"),
        };
        assert!(!out.on);
        out.trans.tick(50.0, false);
        let mid = out.trans.frame().scale;
        assert!(mid > 1.0 && mid < 1.15, "smooth return: {mid}");
        out.trans.tick(50.0, false);
        assert!((out.trans.frame().scale - 1.0).abs() < 1e-4);
        // Default hover zoom ends at scale 1.0 as well.
        zoom.scale_to = 1.0;
        zoom.scale_to_explicit = false;
        let anim = match next_hover_anim(None, true, &zoom, false) {
            HoverStep::Set(a) => a,
            _ => panic!("hover on"),
        };
        assert!((anim.trans.frame().scale - 0.8).abs() < 1e-4);
        assert_eq!(
            crate::element_transitions::hover_in_target(&zoom).scale,
            1.0
        );
    }
    #[test]
    fn hotspot_v7_fix_pure_rules() {
        use vn_core::model::{Transition, TransitionKind, TransitionPhase};
        let theme_tr = Transition {
            kind: Some(TransitionKind::Slide),
            duration_ms: Some(1000.0),
            ..Default::default()
        };
        let step_tr = Transition {
            kind: Some(TransitionKind::Fade),
            color: Some("#00ff00".into()),
            phase: Some(TransitionPhase::In),
            duration_ms: Some(1500.0),
            ..Default::default()
        };
        let step_res = resolve_view_transition(Some(&step_tr), &theme_tr);
        assert_eq!(step_res.kind, TransitionKind::Fade);
        assert_eq!(step_res.duration_ms, 1500.0);
        let theme_res = resolve_view_transition(None, &theme_tr);
        assert_eq!(theme_res.kind, TransitionKind::Slide);
        // Non-skippable ignores confirm; skippable finishes.
        assert_eq!(
            view_transition_action(true, false, false, false, false, false, false),
            ViewTransitionAction::None
        );
        assert_eq!(
            view_transition_action(true, false, false, false, false, false, true),
            ViewTransitionAction::Finish
        );
        // Esc/right-click, F5/F9 and rollback rules.
        assert_eq!(
            view_transition_action(false, true, false, false, false, false, false),
            ViewTransitionAction::Pause
        );
        assert_eq!(
            view_transition_action(false, false, true, false, false, false, false),
            ViewTransitionAction::Pause
        );
        assert_eq!(
            view_transition_action(false, false, false, true, false, false, false),
            ViewTransitionAction::QuickSave
        );
        assert_eq!(
            view_transition_action(false, false, false, false, true, false, false),
            ViewTransitionAction::QuickLoad
        );
        assert_eq!(
            view_transition_action(false, false, false, false, false, true, true),
            ViewTransitionAction::Rollback
        );
        assert_eq!(
            view_transition_action(false, false, false, false, false, true, false),
            ViewTransitionAction::None
        );
        // A visited marker is dimmed as a whole, even when it has no fill.
        let (fill, outline) = marker_opacities(0.4, 1.0, 1.0, 0.65);
        assert!((fill - 0.26).abs() < 1e-6);
        assert!((outline - 0.65).abs() < 1e-6);
        let (fill, outline) = marker_opacities(0.4, 1.0, 1.0, 1.0);
        assert!((fill - 0.4).abs() < 1e-6);
        assert!((outline - 1.0).abs() < 1e-6);
        let hover = hotspot_visual_state(true, false, false, false, false);
        let focus = hotspot_visual_state(false, true, false, false, false);
        assert_eq!(hover.hover_art, focus.hover_art);
        assert_eq!(hover.tooltip, focus.tooltip);
        assert!(hover.hover_art && hover.tooltip && focus.tooltip);
        // Hint is hidden without an eligible required target.
        assert!(hint_control_visible(true));
        assert!(!hint_control_visible(false));
        let mut hint = vn_core::theme::HintButton {
            image: Some("assets/images/hint.png".into()),
            hover_image: Some("assets/images/hint_hover.png".into()),
            ..Default::default()
        };
        assert_eq!(
            hint_button_art(&hint, true, false),
            Some("assets/images/hint.png")
        );
        assert_eq!(
            hint_button_art(&hint, true, true),
            Some("assets/images/hint_hover.png")
        );
        assert_eq!(
            hint_button_art(&hint, false, true),
            Some("assets/images/hint.png")
        );
        hint.hover_image = None;
        assert_eq!(
            hint_button_art(&hint, true, true),
            Some("assets/images/hint.png")
        );
        assert!(ui_control_accepts(true, true));
        assert!(!ui_control_accepts(false, true));
        assert!(!ui_control_accepts(true, false));
    }
    #[test]
    fn story_step_view_transition_overrides_theme_on_real_story_path() {
        use std::collections::BTreeMap;
        let mut files: BTreeMap<String, String> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            r#"{"format_version":7,"title":"Hot","start_scene":"s","variables":[]}"#.into(),
        );
        files.insert(
            "scenes/s.json".into(),
            r##"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
                {"type":"hotspots","id":"h1","view_transition":{"kind":"fade","duration_ms":1500,"color":"#00ff00","phase":"in"},"hotspots":[],"views":[{"id":"a","hotspots":[{"id":"x","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2}}]},{"id":"b","hotspots":[{"id":"x","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2}}]}]}
            ],"exit":{"type":"end"}}"##.into(),
        );
        let project = vn_core::Project::from_files(files).unwrap();
        let mut story = Story::new(&project).unwrap();
        let _ = story.advance();
        let step_tr =
            step_view_transition(&story).expect("step view transition from pending hotspots");
        let theme_tr = vn_core::model::Transition {
            kind: Some(vn_core::model::TransitionKind::Slide),
            duration_ms: Some(1000.0),
            ..Default::default()
        };
        let resolved = resolve_view_transition(Some(&step_tr), &theme_tr);
        assert_eq!(resolved.kind, vn_core::model::TransitionKind::Fade);
        assert_eq!(resolved.duration_ms, 1500.0);
        assert_eq!(resolved.color, "#00ff00");
    }
}
