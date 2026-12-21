//! Splash, Help, Credits and Extras (achievements gallery) screens driven by
//! `screens.json` content and theme v3 styles (`spec/screens`).
//!
//! Pure sequencing/state/geometry helpers live here so they can be unit-tested
//! without a window; the draw/input glue uses the same geometry rectangles.

use super::*;
use crate::credits_scroll::{edge_opacity, CreditsScroll, ScrollArea, ScrollInput};
use crate::jukebox::{JukeboxAction, JukeboxFocus, JukeboxState, JukeboxTransport};
use crate::layout::{Area, UiLayout};
use crate::ui_blocks::{card_layout, grid_rects, tab_bar_rects};
use std::collections::BTreeSet;
use vn_core::save::Settings;
use vn_core::screens::{Achievement, CreditSection, HelpSection, Screens, SplashEntry};
use vn_core::theme::{FontRole, GridSpec, SliderStyle, TabOrientation, TextStyle};

pub(super) const BTN_SCREEN_TABS: u8 = 10;
const BTN_SCREEN_BACK: u8 = 11;
const BTN_EXTRA_CARDS: u8 = 12;
const BTN_EXTRA_PAGES: u8 = 13;
const BTN_JUKEBOX_TRACKS: u8 = 14;
pub(super) const BTN_JUKEBOX_TRANSPORT: u8 = 15;

// ---------------------------------------------------------------------------
// Splash
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
pub(super) struct SplashState {
    pub index: usize,
    pub elapsed_ms: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum SplashAdvance {
    Keep,
    Finished,
}

pub(crate) fn splash_preview_entry(entry_count: usize, requested: usize) -> usize {
    if entry_count > 0 && requested < entry_count {
        requested
    } else {
        0
    }
}

pub(super) fn splash_start(screens: &Screens) -> Option<SplashState> {
    splash_start_at(screens, 0)
}

/// Start the splash preview at one entry (out of range falls back to the first).
pub(super) fn splash_start_at(screens: &Screens, entry: usize) -> Option<SplashState> {
    (!screens.splash.is_empty()).then_some(SplashState {
        index: splash_preview_entry(screens.splash.len(), entry),
        elapsed_ms: 0.0,
    })
}

fn splash_step(state: &mut SplashState, entries: &[SplashEntry]) -> SplashAdvance {
    if state.index + 1 < entries.len() {
        state.index += 1;
        state.elapsed_ms = 0.0;
        SplashAdvance::Keep
    } else {
        state.index = entries.len();
        SplashAdvance::Finished
    }
}

pub(super) fn splash_tick(
    state: &mut SplashState,
    dt_ms: f64,
    entries: &[SplashEntry],
) -> SplashAdvance {
    let Some(entry) = entries.get(state.index) else {
        return SplashAdvance::Finished;
    };
    state.elapsed_ms += dt_ms.max(0.0);
    if let Some(duration) = entry.duration_ms {
        if duration > 0 && state.elapsed_ms >= duration as f64 {
            return splash_step(state, entries);
        }
    }
    SplashAdvance::Keep
}

pub(super) fn splash_click(state: &mut SplashState, entries: &[SplashEntry]) -> SplashAdvance {
    let Some(entry) = entries.get(state.index) else {
        return SplashAdvance::Finished;
    };
    let can_click =
        entry.click_to_continue || entry.duration_ms.is_none_or(|duration| duration == 0);
    if can_click {
        splash_step(state, entries)
    } else {
        SplashAdvance::Keep
    }
}

/// Splash text fade; reduce motion always shows the text fully opaque.
pub(super) fn splash_alpha(elapsed_ms: f64, duration_ms: Option<u32>, reduce_motion: bool) -> f32 {
    if reduce_motion {
        return 1.0;
    }
    const FADE_MS: f64 = 200.0;
    let fade_in = (elapsed_ms / FADE_MS).clamp(0.0, 1.0);
    let fade_out = match duration_ms {
        Some(duration) if duration > 0 => {
            let remaining = duration as f64 - elapsed_ms;
            (remaining / FADE_MS).clamp(0.0, 1.0)
        }
        _ => 1.0,
    };
    fade_in.min(fade_out) as f32
}

/// Splash is shown once at launch before the title; never when returning to
/// the title, when starting directly in a scene, or when the list is empty.
pub(super) fn should_show_splash(
    screens: Option<&Screens>,
    start_scene_present: bool,
    at_launch: bool,
) -> bool {
    at_launch && !start_scene_present && screens.is_some_and(|s| !s.splash.is_empty())
}

pub(super) fn splash_input(
    index: &mut usize,
    elapsed_ms: &mut f64,
    dt_ms: f64,
    screens: Option<&Screens>,
) -> Intent {
    let Some(screens) = screens else {
        return Intent::GoTitle;
    };
    if screens.splash.is_empty() {
        return Intent::GoTitle;
    }
    let mut state = SplashState {
        index: (*index).min(screens.splash.len() - 1),
        elapsed_ms: *elapsed_ms,
    };
    let confirm = is_mouse_button_pressed(MouseButton::Left)
        || is_key_pressed(KeyCode::Enter)
        || is_key_pressed(KeyCode::KpEnter)
        || is_key_pressed(KeyCode::Space);
    let advance = if confirm {
        splash_click(&mut state, &screens.splash)
    } else {
        splash_tick(&mut state, dt_ms, &screens.splash)
    };
    *index = state.index;
    *elapsed_ms = state.elapsed_ms;
    match advance {
        SplashAdvance::Keep => Intent::None,
        SplashAdvance::Finished => Intent::GoTitle,
    }
}

/// Text block rectangle for the current splash entry (centred on the theme
/// position; also used by the geometry test).
#[allow(dead_code)]
pub(crate) fn splash_text_area(layout: &UiLayout, theme: &Theme, line_count: usize) -> Area {
    let style = &theme.splash;
    let size = layout.font_size(style.text.size).min(240);
    let line_h = size as f32 * 1.25 + layout.h(style.text.line_spacing);
    let h = line_count.max(1) as f32 * line_h;
    let w = layout.area.w * 0.8;
    let center_x = layout.area.x + layout.area.w * style.position.x as f32;
    let top = layout.area.y + layout.area.h * style.position.y as f32 - h * 0.5;
    Area {
        x: center_x - w * 0.5,
        y: top,
        w,
        h,
    }
}

pub(super) fn draw_splash(
    entry: Option<&SplashEntry>,
    elapsed_ms: f64,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    reduce_motion: bool,
) {
    let style = &theme.splash;
    clear_background(theme_color(&style.background.color));
    let Some(entry) = entry else {
        return;
    };
    let font = style_font(fonts, style.text.font, FontRole::Ui);
    let size = layout.font_size(style.text.size).min(240);
    let line_h = size as f32 * 1.25 + layout.h(style.text.line_spacing);
    let max_w = layout.area.w * 0.8;
    let lines = wrap(&entry.text, Some(font), size, max_w);
    let total_h = lines.len() as f32 * line_h;
    let center_x = layout.area.x + layout.area.w * style.position.x as f32;
    let top = layout.area.y + layout.area.h * style.position.y as f32 - total_h * 0.5;
    let alpha = splash_alpha(elapsed_ms, entry.duration_ms, reduce_motion);
    let color = with_opacity(theme_color(&style.text.color), alpha as f64);
    for (i, line) in lines.iter().enumerate() {
        let width = measure_text(line, Some(font), size, 1.0).width;
        let x = match style.text.align {
            vn_core::theme::Align::Left => center_x,
            vn_core::theme::Align::Center => center_x - width * 0.5,
            vn_core::theme::Align::Right => center_x - width,
        };
        let y = top + i as f32 * line_h + size as f32;
        draw_text_ex(
            line,
            x,
            y,
            TextParams {
                font: Some(font),
                font_size: size,
                color,
                ..Default::default()
            },
        );
    }
}

// ---------------------------------------------------------------------------
// Availability, ordering, state
// ---------------------------------------------------------------------------

pub(crate) fn help_available(screens: Option<&Screens>) -> bool {
    screens.is_some_and(|s| !s.help.is_empty())
}

pub(super) fn credits_available(screens: Option<&Screens>) -> bool {
    screens.is_some_and(|s| !s.credits.is_empty())
}

pub(super) fn help_tab_labels(sections: &[HelpSection]) -> Vec<&str> {
    sections
        .iter()
        .map(|section| section.title.as_str())
        .collect()
}

pub(super) fn tab_step(current: usize, count: usize, forward: bool) -> usize {
    if count == 0 {
        return 0;
    }
    let current = current.min(count - 1);
    if forward {
        (current + 1) % count
    } else {
        (current + count - 1) % count
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ExtraCollection {
    Jukebox,
    Achievements,
    Credits,
}

/// Visible Extras tabs in `extras_order` order; empty collections are hidden,
/// omitted non-empty collections are appended in default order
/// (jukebox → achievements → credits).
pub(crate) fn extras_collections(screens: &Screens) -> Vec<ExtraCollection> {
    let mut out = Vec::new();
    let add = |out: &mut Vec<ExtraCollection>, kind: ExtraCollection| {
        if !out.contains(&kind) {
            out.push(kind);
        }
    };
    let present = |kind: ExtraCollection| match kind {
        ExtraCollection::Jukebox => !screens.jukebox.tracks.is_empty(),
        ExtraCollection::Achievements => !screens.achievements.is_empty(),
        ExtraCollection::Credits => !screens.credits.is_empty(),
    };
    if let Some(order) = &screens.extras_order {
        for item in order {
            let kind = match item.as_str() {
                "jukebox" => ExtraCollection::Jukebox,
                "achievements" => ExtraCollection::Achievements,
                "credits" => ExtraCollection::Credits,
                _ => continue,
            };
            if present(kind) {
                add(&mut out, kind);
            }
        }
    }
    for default in [
        ExtraCollection::Jukebox,
        ExtraCollection::Achievements,
        ExtraCollection::Credits,
    ] {
        if present(default) {
            add(&mut out, default);
        }
    }
    out
}

pub(crate) fn extras_available(screens: Option<&Screens>) -> bool {
    screens.is_some_and(|s| !extras_collections(s).is_empty())
}

pub(crate) fn extra_label(kind: ExtraCollection, theme: &Theme) -> String {
    match kind {
        ExtraCollection::Jukebox => theme.strings.menu.jukebox.clone(),
        ExtraCollection::Achievements => theme.strings.menu.achievements.clone(),
        ExtraCollection::Credits => theme.strings.menu.credits.clone(),
    }
}

pub(super) fn jukebox_transport_label(action: JukeboxTransport, theme: &Theme) -> String {
    match action {
        JukeboxTransport::Prev => theme.strings.menu.jukebox_prev.clone(),
        JukeboxTransport::Play => theme.strings.menu.jukebox_play.clone(),
        JukeboxTransport::Stop => theme.strings.menu.jukebox_stop.clone(),
        JukeboxTransport::Next => theme.strings.menu.jukebox_next.clone(),
        JukeboxTransport::Loop => theme.strings.menu.jukebox_loop.clone(),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub(super) enum AchievementCardView {
    Unlocked { title: String, description: String },
    Locked { title: String },
    LockedHidden { title: String },
}

pub(super) fn achievement_card_view(
    achievement: &Achievement,
    unlocked: &std::collections::BTreeSet<String>,
    locked_text: &str,
) -> AchievementCardView {
    if unlocked.contains(&achievement.id) {
        AchievementCardView::Unlocked {
            title: achievement.title.clone(),
            description: achievement.description.clone(),
        }
    } else if achievement.hidden {
        AchievementCardView::LockedHidden {
            title: locked_text.to_string(),
        }
    } else {
        AchievementCardView::Locked {
            title: achievement.title.clone(),
        }
    }
}

pub(crate) fn achievements_page_count(total: usize, columns: usize, rows: usize) -> usize {
    let per_page = columns.max(1) * rows.max(1);
    total.div_ceil(per_page).max(1)
}

pub(crate) fn achievements_page_bounds(
    total: usize,
    page: usize,
    columns: usize,
    rows: usize,
) -> (usize, usize) {
    let per_page = columns.max(1) * rows.max(1);
    let pages = achievements_page_count(total, columns, rows);
    let page = page.min(pages - 1);
    let start = (page * per_page).min(total);
    let end = (start + per_page).min(total);
    (start, end)
}

// ---------------------------------------------------------------------------
// Geometry (draw == hit-test)
// ---------------------------------------------------------------------------

fn back_area(layout: &UiLayout) -> Area {
    let area = layout.area;
    Area {
        x: area.x + area.w * 0.06,
        y: area.y + area.h - layout.h(70.0),
        w: layout.w(180.0),
        h: layout.h(46.0),
    }
}

fn heading_area(layout: &UiLayout) -> Area {
    let area = layout.area;
    Area {
        x: area.x,
        y: area.y + area.h * 0.06,
        w: area.w,
        h: layout.h(54.0),
    }
}

#[allow(dead_code)]
fn in_area(area: &Area, x: f32, y: f32) -> bool {
    x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct HelpRowGeometry {
    pub row: Area,
    pub key: Area,
    pub action: Area,
    pub rule: Area,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct HelpGeometry {
    pub heading: Area,
    pub tabs: Vec<Area>,
    pub rows: Vec<HelpRowGeometry>,
    pub back: Area,
}

/// The help section the preview shows: the requested one when it exists,
/// otherwise the first (out-of-range section falls back to 0).
pub(crate) fn help_preview_tab(section_count: usize, requested: usize) -> usize {
    if section_count > 0 && requested < section_count {
        requested
    } else {
        0
    }
}

pub(crate) fn help_geometry(
    layout: &UiLayout,
    theme: &Theme,
    tab_widths: &[f32],
    row_count: usize,
) -> HelpGeometry {
    let area = layout.area;
    let heading = heading_area(layout);
    let back = back_area(layout);
    let tab_area = Area {
        x: area.x + area.w * 0.06,
        y: area.y + area.h * 0.15,
        w: area.w * 0.88,
        h: area.h * 0.12,
    };
    let tabs = tab_bar_rects(tab_area, &theme.help.tabs, tab_widths, layout);
    let tabs_bottom = tabs
        .iter()
        .map(|tab| tab.y + tab.h)
        .fold(tab_area.y, f32::max);
    let content_x = area.x + area.w * 0.06;
    let content_w = area.w * 0.88;
    let top = tabs_bottom + layout.h(14.0);
    let bottom = (back.y - layout.h(12.0)).max(top);
    let row_style = &theme.help.row;
    let font_h =
        layout.font_size(row_style.key_style.size.max(row_style.action_style.size)) as f32 * 1.35;
    let row_h = (font_h + layout.h(row_style.gap)).max(layout.h(24.0));
    let fit = (((bottom - top) / row_h.max(1.0)).floor() as usize).min(row_count);
    let gap = layout.w(row_style.gap);
    let key_w = content_w * 0.34;
    let rule_h = layout.h(row_style.rule.width).max(1.0);
    let mut rows = Vec::with_capacity(fit);
    for i in 0..fit {
        let y = top + i as f32 * row_h;
        let row = Area {
            x: content_x,
            y,
            w: content_w,
            h: row_h,
        };
        let key = Area {
            x: content_x,
            y,
            w: key_w,
            h: font_h,
        };
        let action = Area {
            x: content_x + key_w + gap,
            y,
            w: (content_w - key_w - gap).max(1.0),
            h: font_h,
        };
        let rule = Area {
            x: content_x,
            y: y + font_h + layout.h(2.0),
            w: content_w,
            h: rule_h,
        };
        rows.push(HelpRowGeometry {
            row,
            key,
            action,
            rule,
        });
    }
    HelpGeometry {
        heading,
        tabs,
        rows,
        back,
    }
}

#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ScreenHit {
    Tab(usize),
    Back,
    Card(usize),
    PrevPage,
    NextPage,
}

#[allow(dead_code)]
pub(super) fn help_hit(geom: &HelpGeometry, x: f32, y: f32) -> Option<ScreenHit> {
    if in_area(&geom.back, x, y) {
        return Some(ScreenHit::Back);
    }
    geom.tabs
        .iter()
        .position(|tab| in_area(tab, x, y))
        .map(ScreenHit::Tab)
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct CreditsGeometry {
    pub heading: Area,
    pub content: Area,
    pub back: Area,
}

pub(crate) fn credits_geometry(layout: &UiLayout, _theme: &Theme) -> CreditsGeometry {
    let area = layout.area;
    let heading = heading_area(layout);
    let back = back_area(layout);
    let content = Area {
        x: area.x + area.w * 0.08,
        y: area.y + area.h * 0.16,
        w: area.w * 0.84,
        h: (back.y - layout.h(12.0) - (area.y + area.h * 0.16)).max(1.0),
    };
    CreditsGeometry {
        heading,
        content,
        back,
    }
}

#[allow(dead_code)]
pub(super) fn credits_hit(geom: &CreditsGeometry, x: f32, y: f32) -> Option<ScreenHit> {
    in_area(&geom.back, x, y).then_some(ScreenHit::Back)
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct ExtrasGeometry {
    pub heading: Area,
    pub tabs: Vec<Area>,
    pub divider: Area,
    pub content: Area,
    pub cards: Vec<Area>,
    pub page_prev: Area,
    pub page_next: Area,
    pub page_label: Area,
    pub back: Area,
}

pub(crate) fn extras_geometry(
    layout: &UiLayout,
    theme: &Theme,
    tab_widths: &[f32],
    page_count: usize,
    card_count: usize,
    grid: &GridSpec,
) -> ExtrasGeometry {
    let area = layout.area;
    let heading = heading_area(layout);
    let back = back_area(layout);
    let tab_x = area.x + area.w * 0.06;
    let tab_y = area.y + area.h * 0.17;
    let tab_h = area.h * 0.42;
    let tab_area = Area {
        x: tab_x,
        y: tab_y,
        w: area.w * 0.2,
        h: tab_h,
    };
    let tabs = tab_bar_rects(tab_area, &theme.extras.tabs, tab_widths, layout);
    let tabs_right = tabs
        .iter()
        .map(|tab| tab.x + tab.w)
        .fold(tab_area.x, f32::max);
    let divider_w = if theme.extras.divider.image.is_some() {
        layout.w(theme.extras.divider.width.clamp(2.0, 120.0))
    } else {
        layout.w(2.0)
    };
    let divider = Area {
        x: tabs_right + layout.w(10.0),
        y: area.y + area.h * 0.17,
        w: divider_w,
        h: area.h * 0.68,
    };
    let content = Area {
        x: divider.x + divider.w + layout.w(18.0),
        y: area.y + area.h * 0.17,
        w: (area.x + area.w * 0.94 - (divider.x + divider.w + layout.w(18.0))).max(1.0),
        h: area.h * 0.68,
    };
    let arrow_h = layout.h(44.0);
    let arrows_y = content.y + content.h - arrow_h;
    let grid_bottom = (arrows_y - layout.h(10.0)).max(content.y);
    let grid_area = Area {
        x: content.x,
        y: content.y,
        w: content.w,
        h: (grid_bottom - content.y).max(1.0),
    };
    let cards = if card_count == 0 {
        Vec::new()
    } else {
        grid_rects(grid_area, grid, card_count, layout)
    };
    let prev_w = layout.w(56.0);
    let page_next = Area {
        x: content.x + content.w - prev_w,
        y: arrows_y,
        w: prev_w,
        h: arrow_h,
    };
    let page_label_w = layout.w(84.0);
    let page_label = Area {
        x: page_next.x - layout.w(8.0) - page_label_w,
        y: arrows_y,
        w: page_label_w,
        h: arrow_h,
    };
    let page_prev = Area {
        x: page_label.x - layout.w(8.0) - prev_w,
        y: arrows_y,
        w: prev_w,
        h: arrow_h,
    };
    let _ = page_count;
    ExtrasGeometry {
        heading,
        tabs,
        divider,
        content,
        cards,
        page_prev,
        page_next,
        page_label,
        back,
    }
}

#[allow(dead_code)]
pub(crate) fn extras_hit(geom: &ExtrasGeometry, x: f32, y: f32) -> Option<ScreenHit> {
    if in_area(&geom.back, x, y) {
        return Some(ScreenHit::Back);
    }
    if in_area(&geom.page_prev, x, y) {
        return Some(ScreenHit::PrevPage);
    }
    if in_area(&geom.page_next, x, y) {
        return Some(ScreenHit::NextPage);
    }
    if let Some(i) = geom.tabs.iter().position(|tab| in_area(tab, x, y)) {
        return Some(ScreenHit::Tab(i));
    }
    geom.cards
        .iter()
        .position(|card| in_area(card, x, y))
        .map(ScreenHit::Card)
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct JukeboxGeometry {
    pub now_playing: Area,
    pub progress: Area,
    pub first_track: usize,
    pub tracks: Vec<Area>,
    pub transport: Vec<Area>,
    pub volume_label: Area,
    pub volume: Area,
    pub volume_value: Area,
}

/// Jukebox content geometry inside the Extras content area. Every area drawn
/// by `draw_extras` is also used by `extras_input` for hit-testing.
pub(crate) fn jukebox_geometry(
    layout: &UiLayout,
    base: &ExtrasGeometry,
    track_count: usize,
    selected: usize,
) -> JukeboxGeometry {
    let content = base.content;
    let now_playing = Area {
        x: content.x,
        y: content.y,
        w: content.w,
        h: layout.h(34.0),
    };
    let progress = Area {
        x: content.x,
        y: now_playing.y + now_playing.h + layout.h(10.0),
        w: content.w,
        h: layout.h(40.0),
    };
    let transport_h = layout.h(48.0);
    let volume_h = layout.h(44.0);
    let section_gap = layout.h(12.0);
    let volume_y = content.y + content.h - volume_h;
    let transport_y = volume_y - section_gap - transport_h;
    let tracks_top = progress.y + progress.h + layout.h(14.0);
    let tracks_bottom = transport_y - layout.h(10.0);
    let row_h = layout.h(46.0);
    let row_gap = layout.h(8.0);
    let available = (tracks_bottom - tracks_top).max(row_h);
    let visible = (((available + row_gap) / (row_h + row_gap)).floor() as usize)
        .max(1)
        .min(track_count.max(1));
    let first_track = selected.saturating_sub(visible.saturating_sub(1));
    let shown = track_count.saturating_sub(first_track).min(visible);
    let mut tracks = Vec::with_capacity(shown);
    for i in 0..shown {
        tracks.push(Area {
            x: content.x,
            y: tracks_top + i as f32 * (row_h + row_gap),
            w: content.w,
            h: row_h,
        });
    }
    let transport_gap = layout.w(10.0);
    let button_w = ((content.w - transport_gap * 4.0) / 5.0).max(1.0);
    let transport = (0..5)
        .map(|i| Area {
            x: content.x + i as f32 * (button_w + transport_gap),
            y: transport_y,
            w: button_w,
            h: transport_h,
        })
        .collect();
    let volume_label = Area {
        x: content.x,
        y: volume_y,
        w: content.w * 0.22,
        h: volume_h,
    };
    let value_w = layout.w(70.0);
    let volume_x = volume_label.x + volume_label.w + layout.w(12.0);
    let volume_value = Area {
        x: content.x + content.w - value_w,
        y: volume_y,
        w: value_w,
        h: volume_h,
    };
    let volume = Area {
        x: volume_x,
        y: volume_y,
        w: (volume_value.x - layout.w(12.0) - volume_x).max(1.0),
        h: volume_h,
    };
    JukeboxGeometry {
        now_playing,
        progress,
        first_track,
        tracks,
        transport,
        volume_label,
        volume,
        volume_value,
    }
}

fn slider_track_in(area: Area, style: &SliderStyle, layout: &UiLayout) -> Area {
    let pad = layout.w(style.padding.max(0.0));
    let track_h = layout.h(style.track_height).max(2.0);
    Area {
        x: area.x + pad,
        y: area.y + (area.h - track_h) * 0.5,
        w: (area.w - pad * 2.0).max(1.0),
        h: track_h,
    }
}

fn slider_fill_in(track: Area, fraction: f32) -> Area {
    Area {
        x: track.x,
        y: track.y,
        w: track.w * fraction.clamp(0.0, 1.0),
        h: track.h,
    }
}

fn slider_knob_in(track: Area, style: &SliderStyle, fraction: f32, layout: &UiLayout) -> Area {
    let size = layout.w((style.knob_size + style.padding.max(0.0) * 2.0).max(1.0));
    let cx = track.x + track.w * fraction.clamp(0.0, 1.0);
    let cy = track.y + track.h * 0.5;
    Area {
        x: cx - size * 0.5,
        y: cy - size * 0.5,
        w: size,
        h: size,
    }
}

fn quantize_volume(value: f32) -> f32 {
    ((value.clamp(0.0, 1.0) / 0.05).round() * 0.05).clamp(0.0, 1.0)
}

fn volume_at_x(x: f32, track: Area) -> f32 {
    if track.w <= 0.0 {
        return 0.0;
    }
    quantize_volume((x - track.x) / track.w)
}

/// Draw a slider from ready track/fill/knob geometry. Shared by the Music tab
/// volume slider and the Settings sliders so their art selection cannot drift.
/// `state_art` gates only the filled-part picture and the hover/drag knob
/// pictures; the track and usual knob pictures are always drawn.
#[allow(clippy::too_many_arguments)]
pub(crate) fn draw_slider_parts(
    track: Area,
    fill: Area,
    knob: Area,
    style: &SliderStyle,
    state_art: bool,
    active: bool,
    focused: bool,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    if let Some(texture) = style
        .track_image
        .as_deref()
        .and_then(|image| textures.get(bundle, image))
    {
        draw_nine_slice(
            &texture,
            track,
            &style.track_slice,
            layout.font_scale,
            WHITE,
        );
    } else {
        draw_rectangle(
            track.x,
            track.y,
            track.w,
            track.h,
            theme_color(&style.track_color),
        );
    }
    if fill.w > 0.0 {
        if let Some(texture) = crate::ui_blocks::slider_fill_image(style, state_art)
            .and_then(|image| textures.get(bundle, image))
        {
            draw_texture_ex(
                &texture,
                fill.x,
                fill.y,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(fill.w, fill.h)),
                    ..Default::default()
                },
            );
        } else {
            draw_rectangle(
                fill.x,
                fill.y,
                fill.w,
                fill.h,
                theme_color(&style.fill_color),
            );
        }
    }
    let knob_image = crate::ui_blocks::slider_knob_image(style, state_art, active, focused);
    if let Some(texture) = knob_image.and_then(|image| textures.get(bundle, image)) {
        draw_texture_ex(
            &texture,
            knob.x,
            knob.y,
            WHITE,
            DrawTextureParams {
                dest_size: Some(vec2(knob.w, knob.h)),
                ..Default::default()
            },
        );
    } else {
        draw_circle(
            knob.x + knob.w * 0.5,
            knob.y + knob.h * 0.5,
            knob.w * 0.5,
            theme_color(&style.knob_color),
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_slider_style(
    area: Area,
    style: &SliderStyle,
    fraction: f32,
    active: bool,
    focused: bool,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let track = slider_track_in(area, style, layout);
    let fill = slider_fill_in(track, fraction);
    let knob = slider_knob_in(track, style, fraction, layout);
    draw_slider_parts(
        track, fill, knob, style, true, active, focused, layout, bundle, textures,
    );
}

// ---------------------------------------------------------------------------
// Credits text lines
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CreditLineKind {
    SectionTitle,
    Heading,
    Body,
}

struct CreditLine {
    text: String,
    kind: CreditLineKind,
    height: f32,
    /// The credits[] part this line belongs to.
    section: usize,
    /// The credits[].sections[] entry inside the part; `None` for its title/spacer.
    entry: Option<usize>,
}

fn credits_text_style(kind: CreditLineKind, theme: &Theme) -> &TextStyle {
    match kind {
        CreditLineKind::SectionTitle | CreditLineKind::Heading => {
            &theme.extras.credits.heading_style
        }
        CreditLineKind::Body => &theme.extras.credits.body_style,
    }
}

fn credit_lines(
    sections: &[CreditSection],
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    max_width: f32,
) -> Vec<CreditLine> {
    let mut out = Vec::new();
    for (si, section) in sections.iter().enumerate() {
        if si > 0 {
            out.push(CreditLine {
                text: String::new(),
                kind: CreditLineKind::Body,
                height: layout.h(14.0),
                section: si,
                entry: None,
            });
        }
        let mut push_text = |text: &str, kind: CreditLineKind, entry: Option<usize>| {
            if text.trim().is_empty() {
                return;
            }
            let style = credits_text_style(kind, theme);
            let font = style_font(fonts, style.font, FontRole::Ui);
            let size = layout.font_size(style.size).min(120);
            let line_h =
                credit_line_height(size as f32, layout.h(6.0), layout.h(style.line_spacing));
            for line in wrap(text, Some(font), size, max_width) {
                out.push(CreditLine {
                    text: line,
                    kind,
                    height: line_h,
                    section: si,
                    entry,
                });
            }
        };
        push_text(&section.title, CreditLineKind::SectionTitle, None);
        for (bi, block) in section.sections.iter().enumerate() {
            push_text(&block.heading, CreditLineKind::Heading, Some(bi));
            push_text(&block.body, CreditLineKind::Body, Some(bi));
        }
    }
    out
}

/// Where each credits[].sections[] entry is drawn, per part, from the same
/// lines `draw_credits_lines` writes. Clipped to the content area; an entry
/// fully outside it has a zero-height rect at its edge (never a stray click).
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
pub(crate) fn credit_block_rects(
    sections: &[CreditSection],
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    content: Area,
    scroll: CreditsScroll,
) -> Vec<Vec<Area>> {
    let lines = credit_lines(sections, theme, fonts, layout, content.w);
    credit_block_rects_from_lines(&lines, sections, theme, layout, content, scroll)
}

fn credit_block_rects_from_lines(
    lines: &[CreditLine],
    sections: &[CreditSection],
    theme: &Theme,
    layout: &UiLayout,
    content: Area,
    scroll: CreditsScroll,
) -> Vec<Vec<Area>> {
    let skipped: f32 = if theme.extras.credits.auto_scroll {
        layout.h(scroll.offset())
    } else {
        lines.iter().take(scroll.line).map(|line| line.height).sum()
    };
    let mut bounds: Vec<Vec<Option<(f32, f32)>>> = sections
        .iter()
        .map(|section| vec![None; section.sections.len()])
        .collect();
    let mut y = content.y - skipped;
    for line in lines {
        let top = y;
        let bottom = y + line.height;
        if let Some(entry) = line.entry {
            if let Some(slot) = bounds
                .get_mut(line.section)
                .and_then(|part| part.get_mut(entry))
            {
                *slot = Some(match *slot {
                    Some((was_top, was_bottom)) => (was_top.min(top), was_bottom.max(bottom)),
                    None => (top, bottom),
                });
            }
        }
        y = bottom;
    }
    let bottom_edge = content.y + content.h;
    bounds
        .into_iter()
        .map(|part| {
            part.into_iter()
                .map(|bound| match bound {
                    Some((top, bottom)) => {
                        let clipped_top = top.max(content.y);
                        let clipped_bottom = bottom.min(bottom_edge);
                        if clipped_bottom > clipped_top {
                            Area {
                                x: content.x,
                                y: clipped_top,
                                w: content.w,
                                h: clipped_bottom - clipped_top,
                            }
                        } else {
                            Area {
                                x: content.x,
                                y: if bottom <= content.y {
                                    content.y
                                } else {
                                    bottom_edge
                                },
                                w: content.w,
                                h: 0.0,
                            }
                        }
                    }
                    None => Area {
                        x: content.x,
                        y: bottom_edge,
                        w: content.w,
                        h: 0.0,
                    },
                })
                .collect()
        })
        .collect()
}

/// Scroll the credits preview so the given entry starts at the top (for the
/// editor jumping there from Problems or Add element).
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
#[allow(clippy::too_many_arguments)]
pub(crate) fn scroll_credits_to_entry(
    scroll: &mut CreditsScroll,
    sections: &[CreditSection],
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    content: Area,
    part: usize,
    entry: usize,
) {
    let lines = credit_lines(sections, theme, fonts, layout, content.w);
    let mut offset_px = 0.0f32;
    let mut found = None;
    for (line_index, line) in lines.iter().enumerate() {
        if line.section == part && line.entry == Some(entry) {
            found = Some((line_index, offset_px));
            break;
        }
        offset_px += line.height;
    }
    let Some((line, offset_px)) = found else {
        return;
    };
    let total_px: f32 = lines.iter().map(|line| line.height).sum();
    let scale = layout.scale_y.max(f32::EPSILON);
    let max =
        crate::credits_scroll::max_offset((total_px / scale) as f64, (content.h / scale) as f64);
    scroll.show_at(line, (offset_px / scale) as f64, max);
}

/// Base credits line height (`size * 1.25 + gap`) keeps the old look when
/// `line_spacing` is 0; extra spacing is added on top.
fn credit_line_height(size_px: f32, base_gap_px: f32, line_spacing_px: f32) -> f32 {
    size_px * 1.25 + base_gap_px + line_spacing_px.max(0.0)
}

fn credits_scroll_limits(lines: &[CreditLine], content_h: f32) -> (usize, usize) {
    let visible_h = content_h.max(1.0);
    let mut visible = 0usize;
    let mut acc = 0.0;
    for line in lines {
        if acc + line.height > visible_h {
            break;
        }
        acc += line.height;
        visible += 1;
    }
    (lines.len(), visible.max(1))
}

pub(super) fn clamp_credits_scroll(scroll: usize, total: usize, visible: usize) -> usize {
    scroll.min(total.saturating_sub(visible.max(1)))
}

fn adjust_credits_scroll(
    scroll: &mut usize,
    delta: i32,
    sections: &[CreditSection],
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    content: Area,
) {
    if delta == 0 {
        return;
    }
    let lines = credit_lines(sections, theme, fonts, layout, content.w);
    let (total, visible) = credits_scroll_limits(&lines, content.h);
    let next = (*scroll as i32 + delta).clamp(0, i32::MAX) as usize;
    *scroll = clamp_credits_scroll(next, total, visible);
}

/// Wheel, keys and drag of the credits, plus their own movement when the theme
/// turns it on.
#[allow(clippy::too_many_arguments)]
fn credits_scroll_input(
    scroll: &mut CreditsScroll,
    sections: &[CreditSection],
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    content: Area,
    reduce_motion: bool,
    dt_ms: f64,
) {
    let (_, wheel) = mouse_wheel();
    let mut lines = 0;
    for (key, step) in [
        (KeyCode::Down, 1),
        (KeyCode::Up, -1),
        (KeyCode::PageDown, 8),
        (KeyCode::PageUp, -8),
    ] {
        if is_key_pressed(key) {
            lines += step;
        }
    }
    if wheel.abs() > 0.0 {
        lines -= wheel.signum() as i32;
    }
    if !theme.extras.credits.auto_scroll {
        adjust_credits_scroll(
            &mut scroll.line,
            lines,
            sections,
            theme,
            fonts,
            layout,
            content,
        );
        return;
    }
    let (x, y) = mouse_position();
    let held = is_mouse_button_down(MouseButton::Left)
        && (scroll.is_dragged()
            || (is_mouse_button_pressed(MouseButton::Left) && in_area(&content, x, y)));
    let input = ScrollInput {
        by: lines as f64 * credits_line_step(theme),
        held_y: held.then(|| (y / layout.scale_y) as f64),
        key_held: [
            KeyCode::Down,
            KeyCode::Up,
            KeyCode::PageDown,
            KeyCode::PageUp,
        ]
        .into_iter()
        .any(is_key_down),
    };
    let area = credits_scroll_area(sections, theme, fonts, layout, content, reduce_motion);
    scroll.step(input, area, dt_ms);
}

/// One wheel notch or arrow key in the smooth credits: a line of names.
fn credits_line_step(theme: &Theme) -> f64 {
    let body = &theme.extras.credits.body_style;
    credit_line_height(body.size as f32, 6.0, body.line_spacing as f32) as f64
}

fn credits_scroll_area(
    sections: &[CreditSection],
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    content: Area,
    reduce_motion: bool,
) -> ScrollArea {
    let height: f32 = credit_lines(sections, theme, fonts, layout, content.w)
        .iter()
        .map(|line| line.height)
        .sum();
    ScrollArea {
        auto_scroll: theme.extras.credits.auto_scroll,
        reduce_motion,
        speed: theme.extras.credits.scroll_speed,
        content: (height / layout.scale_y) as f64,
        viewport: (content.h / layout.scale_y) as f64,
    }
}

/// The content box the Extras Credits tab draws into (same as `draw_extras`).
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
pub(crate) fn extras_credits_content(
    screens: &Screens,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
) -> Area {
    let collections = extras_collections(screens);
    let labels: Vec<String> = collections
        .iter()
        .map(|kind| extra_label(*kind, theme))
        .collect();
    let widths = tab_widths(&labels, &theme.extras.tabs, fonts, layout);
    extras_geometry(
        layout,
        theme,
        &widths,
        1,
        0,
        &theme.extras.achievements.grid,
    )
    .content
}

/// The editor's still preview takes no input, but the Credits tab still shows
/// how the credits move by themselves.
pub(super) fn preview_credits_scroll(
    menu: &mut Menu,
    screens: Option<&Screens>,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    reduce_motion: bool,
    dt_ms: f64,
) {
    let (
        Menu::Extras {
            tab,
            credits_scroll,
            ..
        },
        Some(screens),
    ) = (menu, screens)
    else {
        return;
    };
    let collections = extras_collections(screens);
    if !theme.extras.credits.auto_scroll || collections.get(*tab) != Some(&ExtraCollection::Credits)
    {
        return;
    }
    let labels: Vec<String> = collections
        .iter()
        .map(|kind| extra_label(*kind, theme))
        .collect();
    let widths = tab_widths(&labels, &theme.extras.tabs, fonts, layout);
    let content = extras_geometry(
        layout,
        theme,
        &widths,
        1,
        0,
        &theme.extras.achievements.grid,
    )
    .content;
    let area = credits_scroll_area(
        &screens.credits,
        theme,
        fonts,
        layout,
        content,
        reduce_motion,
    );
    credits_scroll.step(ScrollInput::default(), area, dt_ms);
}

/// Extras tab the editor preview opens: the asked one, else the first.
pub(crate) fn preview_extras_tab(
    collections: &[ExtraCollection],
    credits: bool,
    achievements: bool,
) -> usize {
    let wanted = if credits {
        Some(ExtraCollection::Credits)
    } else if achievements {
        Some(ExtraCollection::Achievements)
    } else {
        None
    };
    wanted
        .and_then(|kind| collections.iter().position(|item| *item == kind))
        .unwrap_or(0)
}

fn draw_credits_lines(
    sections: &[CreditSection],
    scroll: CreditsScroll,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    content: Area,
) {
    let lines = credit_lines(sections, theme, fonts, layout, content.w);
    let smooth = theme.extras.credits.auto_scroll;
    let skipped: f32 = if smooth {
        layout.h(scroll.offset())
    } else {
        lines.iter().take(scroll.line).map(|line| line.height).sum()
    };
    let x = content.x;
    let mut y = content.y - skipped;
    let bottom = content.y + content.h;
    for (i, line) in lines.iter().enumerate() {
        let line_bottom = y + line.height;
        let opacity = if smooth {
            edge_opacity(y - content.y, line.height, content.h)
        } else if i >= scroll.line {
            1.0
        } else {
            0.0
        };
        if line_bottom > content.y - 0.5
            && y < bottom + 0.5
            && opacity > 0.0
            && !line.text.is_empty()
        {
            let style = credits_text_style(line.kind, theme);
            let font = style_font(fonts, style.font, FontRole::Ui);
            let size = layout.font_size(style.size).min(120);
            let mut color = if line.kind == CreditLineKind::Body {
                with_opacity(theme_color(&style.color), 0.92)
            } else {
                theme_color(&style.color)
            };
            color.a *= opacity;
            let mut baseline = (y + line.height - layout.h(8.0)).min(y + size as f32);
            if smooth {
                // Whole pixels keep moving letters sharp.
                baseline = baseline.round();
            }
            draw_text_ex(
                &line.text,
                x,
                baseline,
                TextParams {
                    font: Some(font),
                    font_size: size,
                    color,
                    ..Default::default()
                },
            );
        }
        y = line_bottom;
        if y >= bottom {
            break;
        }
    }
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

pub(crate) fn tab_widths(
    labels: &[String],
    style: &vn_core::theme::TabBarSpec,
    fonts: &FontRoles,
    layout: &UiLayout,
) -> Vec<f32> {
    let font = style_font(fonts, style.style.text.font, FontRole::Ui);
    let size = layout.font_size(style.style.text.size);
    labels
        .iter()
        .map(|label| measure_text(label, Some(font), size, 1.0).width)
        .collect()
}

#[allow(clippy::too_many_arguments)]
fn draw_tabs(
    rects: &[Rect],
    labels: &[String],
    active: usize,
    style: &vn_core::theme::ButtonStyle,
    section: u8,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let hovered_idx = hovered(rects);
    for (i, rect) in rects.iter().enumerate() {
        let state = if pressed_in(section, i) {
            ButtonState::Pressed
        } else if i == active || hovered_idx == Some(i) {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        };
        draw_button(
            *rect,
            labels.get(i).map(String::as_str).unwrap_or(""),
            style,
            state,
            true,
            fonts,
            FontRole::Ui,
            layout,
            bundle,
            textures,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_back_button(
    area: Area,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let rect = to_mq_rect(area);
    let hovered_now = mouse_position_opt().is_some_and(|(x, y)| point_in_rect(x, y, rect));
    let state = if pressed_in(BTN_SCREEN_BACK, 0) {
        ButtonState::Pressed
    } else if hovered_now {
        ButtonState::Hover
    } else {
        ButtonState::Normal
    };
    draw_button(
        rect,
        &theme.strings.menu.back,
        &theme.menus.button,
        state,
        true,
        fonts,
        FontRole::Ui,
        layout,
        bundle,
        textures,
    );
}

#[allow(clippy::too_many_arguments)]
fn draw_screen_frame(
    heading: &str,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    draw_menu_backdrop(
        theme,
        None,
        layout,
        bundle,
        textures,
        sw,
        sh,
        theme.menus.background_opacity,
    );
    draw_rectangle(
        layout.area.x,
        layout.area.y + layout.area.h * 0.12,
        layout.area.w,
        1.0,
        Color::from_rgba(60, 90, 150, 255),
    );
    draw_menu_text(
        heading,
        &theme.menus.heading,
        fonts,
        layout,
        layout.area.y + layout.area.h * 0.1,
    );
}

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------

pub(super) fn help_input(
    tab: &mut usize,
    screens: Option<&Screens>,
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
) -> Intent {
    let Some(screens) = screens else {
        return Intent::CloseMenu;
    };
    if screens.help.is_empty() {
        return Intent::CloseMenu;
    }
    *tab = (*tab).min(screens.help.len() - 1);
    let labels: Vec<String> = help_tab_labels(&screens.help)
        .into_iter()
        .map(str::to_string)
        .collect();
    let widths = tab_widths(&labels, &theme.help.tabs, fonts, layout);
    let geom = help_geometry(layout, theme, &widths, screens.help[*tab].rows.len());
    if clicked_section(&[to_mq_rect(geom.back)], BTN_SCREEN_BACK).is_some() {
        return Intent::CloseMenu;
    }
    let rects: Vec<Rect> = geom.tabs.iter().map(|a| to_mq_rect(*a)).collect();
    if let Some(i) = clicked_section(&rects, BTN_SCREEN_TABS) {
        crate::control_sounds::note_click(crate::control_sounds::Control::HelpTab);
        *tab = i.min(screens.help.len() - 1);
        return Intent::None;
    }
    let horizontal = matches!(theme.help.tabs.orientation, TabOrientation::Horizontal);
    let prev = if horizontal {
        is_key_pressed(KeyCode::Left)
    } else {
        is_key_pressed(KeyCode::Up)
    };
    let next = if horizontal {
        is_key_pressed(KeyCode::Right)
    } else {
        is_key_pressed(KeyCode::Down)
    };
    let before = *tab;
    if prev {
        *tab = tab_step(*tab, screens.help.len(), false);
    } else if next {
        *tab = tab_step(*tab, screens.help.len(), true);
    } else if is_key_pressed(KeyCode::Tab) {
        let back = is_key_down(KeyCode::LeftShift) || is_key_down(KeyCode::RightShift);
        *tab = tab_step(*tab, screens.help.len(), !back);
    }
    if *tab != before {
        crate::control_sounds::note_click(crate::control_sounds::Control::HelpTab);
    }
    Intent::None
}

#[allow(clippy::too_many_arguments)]
pub(super) fn draw_help(
    screens: Option<&Screens>,
    tab: usize,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    draw_screen_frame(
        &theme.strings.menu.help,
        theme,
        fonts,
        layout,
        bundle,
        textures,
        sw,
        sh,
    );
    let Some(screens) = screens else {
        draw_back_button(back_area(layout), theme, fonts, layout, bundle, textures);
        draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
        return;
    };
    if screens.help.is_empty() {
        draw_back_button(back_area(layout), theme, fonts, layout, bundle, textures);
        draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
        return;
    }
    let tab = tab.min(screens.help.len() - 1);
    let labels: Vec<String> = help_tab_labels(&screens.help)
        .into_iter()
        .map(str::to_string)
        .collect();
    let widths = tab_widths(&labels, &theme.help.tabs, fonts, layout);
    let geom = help_geometry(layout, theme, &widths, screens.help[tab].rows.len());
    let tab_rects: Vec<Rect> = geom.tabs.iter().map(|a| to_mq_rect(*a)).collect();
    draw_tabs(
        &tab_rects,
        &labels,
        tab,
        &theme.help.tabs.style,
        BTN_SCREEN_TABS,
        fonts,
        layout,
        bundle,
        textures,
    );
    let row_style = &theme.help.row;
    let key_font = style_font(fonts, row_style.key_style.font, FontRole::Ui);
    let action_font = style_font(fonts, row_style.action_style.font, FontRole::Ui);
    let key_size = layout.font_size(row_style.key_style.size);
    let action_size = layout.font_size(row_style.action_style.size);
    for (row, geom_row) in screens.help[tab].rows.iter().zip(&geom.rows) {
        let key = clip_to_width(&row.keys, key_font, key_size, geom_row.key.w);
        draw_text_ex(
            &key,
            geom_row.key.x,
            geom_row.key.y + key_size as f32,
            TextParams {
                font: Some(key_font),
                font_size: key_size,
                color: theme_color(&row_style.key_style.color),
                ..Default::default()
            },
        );
        let action = clip_to_width(&row.action, action_font, action_size, geom_row.action.w);
        draw_text_ex(
            &action,
            geom_row.action.x,
            geom_row.action.y + action_size as f32,
            TextParams {
                font: Some(action_font),
                font_size: action_size,
                color: theme_color(&row_style.action_style.color),
                ..Default::default()
            },
        );
        draw_rectangle(
            geom_row.rule.x,
            geom_row.rule.y,
            geom_row.rule.w,
            geom_row.rule.h,
            with_opacity(theme_color(&row_style.rule.color), 0.7),
        );
    }
    draw_back_button(geom.back, theme, fonts, layout, bundle, textures);
    draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
}

// ---------------------------------------------------------------------------
// Credits
// ---------------------------------------------------------------------------

pub(super) fn credits_input(
    scroll: &mut CreditsScroll,
    screens: Option<&Screens>,
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
    settings: &Settings,
    dt_ms: f64,
) -> Intent {
    let Some(screens) = screens else {
        return Intent::CloseMenu;
    };
    let geom = credits_geometry(layout, theme);
    if clicked_section(&[to_mq_rect(geom.back)], BTN_SCREEN_BACK).is_some() {
        return Intent::CloseMenu;
    }
    credits_scroll_input(
        scroll,
        &screens.credits,
        theme,
        fonts,
        layout,
        geom.content,
        settings.reduce_motion,
        dt_ms,
    );
    Intent::None
}

#[allow(clippy::too_many_arguments)]
pub(super) fn draw_credits(
    screens: Option<&Screens>,
    scroll: CreditsScroll,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    draw_screen_frame(
        &theme.strings.menu.credits,
        theme,
        fonts,
        layout,
        bundle,
        textures,
        sw,
        sh,
    );
    let geom = credits_geometry(layout, theme);
    if let Some(screens) = screens {
        draw_credits_lines(&screens.credits, scroll, theme, fonts, layout, geom.content);
    }
    draw_back_button(geom.back, theme, fonts, layout, bundle, textures);
    draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
}

// ---------------------------------------------------------------------------
// Extras (achievements gallery + credits)
// ---------------------------------------------------------------------------

fn jukebox_action_intent(action: Option<JukeboxAction>) -> Intent {
    match action {
        Some(JukeboxAction::Play { track }) => Intent::JukeboxPlay(track),
        Some(JukeboxAction::Stop) => Intent::JukeboxStop,
        None => Intent::None,
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn extras_input(
    tab: &mut usize,
    page: &mut usize,
    selected: &mut usize,
    credits_scroll: &mut CreditsScroll,
    jukebox: &mut JukeboxState,
    durations: &[f64],
    screens: Option<&Screens>,
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
    unlocked: &BTreeSet<String>,
    settings: &Settings,
    dt_ms: f64,
) -> Intent {
    let Some(screens) = screens else {
        return Intent::CloseMenu;
    };
    let collections = extras_collections(screens);
    if collections.is_empty() {
        return Intent::CloseMenu;
    }
    *tab = (*tab).min(collections.len() - 1);
    let columns = theme.extras.achievements.grid.columns.clamp(1, 8) as usize;
    let rows = theme.extras.achievements.grid.rows.clamp(1, 8) as usize;
    let page_count = achievements_page_count(screens.achievements.len(), columns, rows);
    *page = (*page).min(page_count - 1);
    let card_count = match collections[*tab] {
        ExtraCollection::Achievements => {
            let (start, end) =
                achievements_page_bounds(screens.achievements.len(), *page, columns, rows);
            end - start
        }
        ExtraCollection::Jukebox | ExtraCollection::Credits => 0,
    };
    let labels: Vec<String> = collections
        .iter()
        .map(|kind| extra_label(*kind, theme))
        .collect();
    let widths = tab_widths(&labels, &theme.extras.tabs, fonts, layout);
    let geom = extras_geometry(
        layout,
        theme,
        &widths,
        page_count,
        card_count,
        &theme.extras.achievements.grid,
    );
    if clicked_section(&[to_mq_rect(geom.back)], BTN_SCREEN_BACK).is_some() {
        return Intent::CloseMenu;
    }
    let mut new_tab = None;
    let tab_rects: Vec<Rect> = geom.tabs.iter().map(|a| to_mq_rect(*a)).collect();
    if let Some(i) = clicked_section(&tab_rects, BTN_SCREEN_TABS) {
        crate::control_sounds::note_click(crate::control_sounds::Control::ExtrasTab);
        new_tab = Some(i.min(collections.len() - 1));
    }
    if is_key_pressed(KeyCode::Tab) {
        let back = is_key_down(KeyCode::LeftShift) || is_key_down(KeyCode::RightShift);
        new_tab = Some(tab_step(*tab, collections.len(), !back));
        if collections.len() > 1 {
            crate::control_sounds::note_click(crate::control_sounds::Control::ExtrasTab);
        }
    }
    if let Some(i) = new_tab {
        if i != *tab {
            let old = collections[*tab];
            *tab = i;
            *page = 0;
            *selected = 0;
            *credits_scroll = CreditsScroll::default();
            if old == ExtraCollection::Jukebox {
                jukebox.stop();
                return Intent::JukeboxLeave;
            }
            if collections[i] == ExtraCollection::Jukebox {
                return Intent::JukeboxEnter;
            }
        }
        return Intent::None;
    }
    match collections[*tab] {
        ExtraCollection::Jukebox => {
            let tracks = &screens.jukebox.tracks;
            jukebox.clamp(tracks);
            if let Some(action) = jukebox.tick(dt_ms, durations) {
                return jukebox_action_intent(Some(action));
            }
            let jgeom = jukebox_geometry(layout, &geom, tracks.len(), jukebox.selected);
            let row_rects: Vec<Rect> = jgeom.tracks.iter().map(|a| to_mq_rect(*a)).collect();
            if let Some(local) = clicked_section(&row_rects, BTN_JUKEBOX_TRACKS) {
                let index = jgeom.first_track + local;
                return jukebox_action_intent(jukebox.select_track(index, tracks, unlocked));
            }
            let transport_rects: Vec<Rect> =
                jgeom.transport.iter().map(|a| to_mq_rect(*a)).collect();
            if let Some(local) = clicked_section(&transport_rects, BTN_JUKEBOX_TRANSPORT) {
                crate::control_sounds::note_click(crate::control_sounds::Control::JukeboxTransport);
                let action = JukeboxTransport::from_index(local);
                return jukebox_action_intent(jukebox.activate_transport(action, tracks, unlocked));
            }
            let slider = &theme.menus.slider;
            let track_area = slider_track_in(jgeom.volume, slider, layout);
            let (mx, my) = mouse_position();
            let hover_vol = point_in_rect(mx, my, to_mq_rect(jgeom.volume));
            if is_mouse_button_pressed(MouseButton::Left) && hover_vol {
                jukebox.volume_drag = true;
                jukebox.focus = JukeboxFocus::Volume;
                return Intent::JukeboxVolume(volume_at_x(mx, track_area));
            }
            if jukebox.volume_drag {
                if is_mouse_button_down(MouseButton::Left) {
                    return Intent::JukeboxVolume(volume_at_x(mx, track_area));
                }
                jukebox.volume_drag = false;
            }
            let (_, wheel) = mouse_wheel();
            if hover_vol && wheel.abs() > 0.0 {
                let step = if wheel > 0.0 { 0.05 } else { -0.05 };
                return Intent::JukeboxVolume(quantize_volume(settings.music_volume + step));
            }
            let confirm = is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter)
                || is_key_pressed(KeyCode::Space);
            match jukebox.focus {
                JukeboxFocus::Track(_) => {
                    if is_key_pressed(KeyCode::Up) {
                        jukebox.move_selection(-1, tracks);
                        return Intent::None;
                    }
                    if is_key_pressed(KeyCode::Down) {
                        jukebox.move_selection(1, tracks);
                        return Intent::None;
                    }
                    if is_key_pressed(KeyCode::Right) {
                        jukebox.focus = JukeboxFocus::Transport(JukeboxTransport::Play);
                        return Intent::None;
                    }
                    if confirm {
                        return jukebox_action_intent(jukebox.play_selected(tracks, unlocked));
                    }
                }
                JukeboxFocus::Transport(action) => {
                    if is_key_pressed(KeyCode::Left) {
                        jukebox.focus = JukeboxFocus::Transport(action.step(false));
                        return Intent::None;
                    }
                    if is_key_pressed(KeyCode::Right) {
                        jukebox.focus = JukeboxFocus::Transport(action.step(true));
                        return Intent::None;
                    }
                    if is_key_pressed(KeyCode::Up) {
                        jukebox.focus = JukeboxFocus::Track(jukebox.selected);
                        return Intent::None;
                    }
                    if is_key_pressed(KeyCode::Down) {
                        jukebox.focus = JukeboxFocus::Volume;
                        return Intent::None;
                    }
                    if confirm {
                        crate::control_sounds::note_click(
                            crate::control_sounds::Control::JukeboxTransport,
                        );
                        return jukebox_action_intent(
                            jukebox.activate_transport(action, tracks, unlocked),
                        );
                    }
                }
                JukeboxFocus::Volume => {
                    if is_key_pressed(KeyCode::Left) || is_key_pressed(KeyCode::A) {
                        return Intent::JukeboxVolume(quantize_volume(
                            settings.music_volume - 0.05,
                        ));
                    }
                    if is_key_pressed(KeyCode::Right) || is_key_pressed(KeyCode::D) {
                        return Intent::JukeboxVolume(quantize_volume(
                            settings.music_volume + 0.05,
                        ));
                    }
                    if is_key_pressed(KeyCode::Up) {
                        jukebox.focus = JukeboxFocus::Transport(JukeboxTransport::Loop);
                        return Intent::None;
                    }
                    if is_key_pressed(KeyCode::Down) {
                        jukebox.focus = JukeboxFocus::Track(jukebox.selected);
                        return Intent::None;
                    }
                }
            }
        }
        ExtraCollection::Achievements => {
            let page_rects = [to_mq_rect(geom.page_prev), to_mq_rect(geom.page_next)];
            if page_count > 1 {
                if let Some(i) = clicked_section(&page_rects, BTN_EXTRA_PAGES) {
                    let next = if i == 0 {
                        (*page + page_count - 1) % page_count
                    } else {
                        (*page + 1) % page_count
                    };
                    *page = next;
                    *selected = 0;
                    return Intent::None;
                }
            }
            let (_, wheel) = mouse_wheel();
            let mut page_delta = 0i32;
            if is_key_pressed(KeyCode::PageDown) || wheel < -0.0 {
                page_delta += 1;
            }
            if is_key_pressed(KeyCode::PageUp) || wheel > 0.0 {
                page_delta -= 1;
            }
            if page_delta != 0 && page_count > 1 {
                let next = (*page as i32 + page_delta).rem_euclid(page_count as i32) as usize;
                if next != *page {
                    *page = next;
                    *selected = 0;
                }
                return Intent::None;
            }
            let card_rects: Vec<Rect> = geom.cards.iter().map(|a| to_mq_rect(*a)).collect();
            if let Some(i) = clicked_section(&card_rects, BTN_EXTRA_CARDS) {
                *selected = i.min(card_count.saturating_sub(1));
                return Intent::None;
            }
            if card_count > 0 {
                let current = (*selected).min(card_count - 1);
                let mut next = current;
                if is_key_pressed(KeyCode::Right)
                    && current % columns + 1 < columns
                    && current + 1 < card_count
                {
                    next = current + 1;
                }
                if is_key_pressed(KeyCode::Left) && !current.is_multiple_of(columns) {
                    next = current - 1;
                }
                if is_key_pressed(KeyCode::Down) && current + columns < card_count {
                    next = current + columns;
                }
                if is_key_pressed(KeyCode::Up) && current >= columns {
                    next = current - columns;
                }
                *selected = next;
            }
        }
        ExtraCollection::Credits => credits_scroll_input(
            credits_scroll,
            &screens.credits,
            theme,
            fonts,
            layout,
            geom.content,
            settings.reduce_motion,
            dt_ms,
        ),
    }
    Intent::None
}

#[allow(clippy::too_many_arguments)]
fn draw_achievement_card(
    rect: Rect,
    achievement: &Achievement,
    unlocked: &std::collections::BTreeSet<String>,
    selected: bool,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let style = &theme.extras.achievements.card;
    let area = area_of_rect(rect);
    draw_panel(
        area,
        &style.background,
        style.opacity,
        style.image.as_deref(),
        &style.slice,
        &style.border,
        bundle,
        textures,
        layout,
    );
    if selected {
        let color = theme
            .menus
            .button
            .hover
            .border
            .color
            .as_deref()
            .map(theme_color)
            .unwrap_or_else(|| theme_color(style.border.color.as_deref().unwrap_or("#ffffff")));
        draw_rectangle_lines(
            rect.x,
            rect.y,
            rect.w,
            rect.h,
            layout.h(3.0).max(2.0),
            color,
        );
    }
    let parts = card_layout(area, style, layout);
    let view = achievement_card_view(
        achievement,
        unlocked,
        &theme.extras.achievements.locked_text,
    );
    let icon = achievement
        .icon
        .as_deref()
        .and_then(|path| textures.get(bundle, path));
    if let Some(texture) = icon {
        let fit = match style.thumb.fit {
            vn_core::theme::ThumbFit::Cover => {
                (parts.thumb.w / texture.width()).max(parts.thumb.h / texture.height())
            }
            _ => (parts.thumb.w / texture.width()).min(parts.thumb.h / texture.height()),
        };
        let w = texture.width() * fit;
        let h = texture.height() * fit;
        if style.thumb.frame_image.is_some() && style.thumb.fit == vn_core::theme::ThumbFit::Cover {
            // A framed achievement clips the icon to the thumbnail like a
            // save-card thumbnail. Without a frame the old unclipped drawing
            // stays so migrated projects look unchanged.
            let source = crate::ui_blocks::cover_crop_source(
                texture.width(),
                texture.height(),
                parts.thumb.w,
                parts.thumb.h,
            )
            .map(|(x, y, w, h)| Rect::new(x, y, w, h));
            draw_texture_ex(
                &texture,
                parts.thumb.x,
                parts.thumb.y,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(parts.thumb.w, parts.thumb.h)),
                    source,
                    ..Default::default()
                },
            );
        } else {
            draw_texture_ex(
                &texture,
                parts.thumb.x + (parts.thumb.w - w) * 0.5,
                parts.thumb.y + (parts.thumb.h - h) * 0.5,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(w, h)),
                    ..Default::default()
                },
            );
        }
    } else {
        let dim: f64 = match view {
            AchievementCardView::Unlocked { .. } => 1.0,
            _ => 0.55,
        };
        draw_rectangle(
            parts.thumb.x,
            parts.thumb.y,
            parts.thumb.w,
            parts.thumb.h,
            Color::new(1.0, 1.0, 1.0, (0.08 * dim) as f32),
        );
        draw_rectangle_lines(
            parts.thumb.x,
            parts.thumb.y,
            parts.thumb.w,
            parts.thumb.h,
            layout.h(2.0).max(1.0),
            with_opacity(theme_color(&style.title_style.color), 0.35 * dim),
        );
        let glyph = match view {
            AchievementCardView::Unlocked { .. } => "*",
            _ => "?",
        };
        let font = style_font(fonts, style.title_style.font, FontRole::Ui);
        let size = layout
            .font_size(style.title_style.size * 1.6)
            .min(parts.thumb.h as u16);
        let w = measure_text(glyph, Some(font), size, 1.0).width;
        draw_text_ex(
            glyph,
            parts.thumb.x + (parts.thumb.w - w) * 0.5,
            parts.thumb.y + parts.thumb.h * 0.5 + size as f32 * 0.3,
            TextParams {
                font: Some(font),
                font_size: size,
                color: with_opacity(theme_color(&style.title_style.color), 0.5 * dim),
                ..Default::default()
            },
        );
    }
    if let Some(frame) = style.thumb.frame_image.as_deref() {
        if let Some(frame_texture) = textures.get(bundle, frame) {
            let slice = style.thumb.frame_slice.unwrap_or_default();
            draw_nine_slice(
                &frame_texture,
                parts.thumb,
                &slice,
                layout.font_scale,
                WHITE,
            );
        }
    }
    let title_font = style_font(fonts, style.title_style.font, FontRole::Ui);
    let title_size = layout.font_size(style.title_style.size);
    let (title, desc, dim) = match view {
        AchievementCardView::Unlocked { title, description } => (title, Some(description), 1.0),
        AchievementCardView::Locked { title } => (title, None, 0.55),
        AchievementCardView::LockedHidden { title } => (title, None, 0.55),
    };
    let title = clip_to_width(&title, title_font, title_size, parts.title.w);
    draw_text_ex(
        &title,
        parts.title.x,
        parts.title.y + title_size as f32,
        TextParams {
            font: Some(title_font),
            font_size: title_size,
            color: with_opacity(theme_color(&style.title_style.color), dim),
            ..Default::default()
        },
    );
    if let Some(desc) = desc {
        let font = style_font(fonts, style.preview_style.font, FontRole::Ui);
        let size = layout.font_size(style.preview_style.size);
        let desc_lines = wrap(&desc, Some(font), size, parts.preview.w);
        let line_h = size as f32 * 1.25;
        for (i, line) in desc_lines.iter().enumerate().take(3) {
            let y = parts.preview.y + size as f32 + i as f32 * line_h;
            if y > parts.preview.y + parts.preview.h {
                break;
            }
            draw_text_ex(
                line,
                parts.preview.x,
                y,
                TextParams {
                    font: Some(font),
                    font_size: size,
                    color: with_opacity(theme_color(&style.preview_style.color), 0.9),
                    ..Default::default()
                },
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_jukebox_tab(
    screens: &Screens,
    base: &ExtrasGeometry,
    jukebox: &JukeboxState,
    durations: &[f64],
    unlocked: &BTreeSet<String>,
    settings: &Settings,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let tracks = &screens.jukebox.tracks;
    let jgeom = jukebox_geometry(layout, base, tracks.len(), jukebox.selected);

    // Now-playing label + progress bar (display-only; seeking is not supported).
    let now_style = &theme.extras.jukebox.now_playing_style;
    if let Some(title) = jukebox.now_playing_title(tracks) {
        let font = style_font(fonts, now_style.font, FontRole::Ui);
        let size = layout.font_size(now_style.size);
        let text = format!(
            "{}: {}",
            theme.strings.menu.jukebox_now_playing,
            clip_to_width(title, font, size, jgeom.now_playing.w)
        );
        draw_text_ex(
            &text,
            jgeom.now_playing.x,
            jgeom.now_playing.y + jgeom.now_playing.h * 0.72,
            TextParams {
                font: Some(font),
                font_size: size,
                color: theme_color(&now_style.color),
                ..Default::default()
            },
        );
    }
    draw_slider_style(
        jgeom.progress,
        &theme.extras.jukebox.progress,
        jukebox.progress(durations),
        false,
        false,
        layout,
        bundle,
        textures,
    );

    // Track rows: unlocked titles / locked text, disabled when locked.
    let locked_text = &theme.extras.achievements.locked_text;
    for (local, area) in jgeom.tracks.iter().enumerate() {
        let index = jgeom.first_track + local;
        let Some(track) = tracks.get(index) else {
            continue;
        };
        let view = jukebox::track_view(track, unlocked, locked_text);
        let rect = to_mq_rect(*area);
        let focused = matches!(jukebox.focus, JukeboxFocus::Track(i) if i == index)
            || jukebox.selected == index;
        let hovered_now = mouse_position_opt().is_some_and(|(x, y)| point_in_rect(x, y, rect));
        let state = if pressed_in(BTN_JUKEBOX_TRACKS, local) && !view.locked {
            ButtonState::Pressed
        } else if (focused || hovered_now) && !view.locked {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        };
        draw_button(
            rect,
            &view.title,
            &theme.menus.button,
            state,
            !view.locked,
            fonts,
            FontRole::Ui,
            layout,
            bundle,
            textures,
        );
        if view.locked && focused {
            let color = theme
                .menus
                .button
                .hover
                .border
                .color
                .as_deref()
                .map(theme_color)
                .unwrap_or_else(|| theme_color(&theme.menus.button.hover.color));
            draw_rectangle_lines(
                rect.x,
                rect.y,
                rect.w,
                rect.h,
                layout.h(theme.menus.button.hover.border.width).max(2.0),
                with_opacity(color, 0.65),
            );
        }
    }

    // Transport: prev / play / stop / next / loop, release-activated buttons.
    let transport_style = &theme.extras.jukebox.transport_style;
    let focused_transport = match jukebox.focus {
        JukeboxFocus::Transport(action) => Some(action),
        _ => None,
    };
    for (index, area) in jgeom.transport.iter().enumerate() {
        let action = JukeboxTransport::from_index(index);
        let rect = to_mq_rect(*area);
        let hovered_now = mouse_position_opt().is_some_and(|(x, y)| point_in_rect(x, y, rect));
        let active_loop = action == JukeboxTransport::Loop && jukebox.loop_enabled;
        let state = if pressed_in(BTN_JUKEBOX_TRANSPORT, index) {
            ButtonState::Pressed
        } else if focused_transport == Some(action) || hovered_now || active_loop {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        };
        draw_button(
            rect,
            &jukebox_transport_label(action, theme),
            transport_style,
            state,
            true,
            fonts,
            FontRole::Ui,
            layout,
            bundle,
            textures,
        );
    }

    // Volume: the persistent music setting, no separate jukebox volume.
    let label_font = style_font(fonts, theme.menus.button.text.font, FontRole::Ui);
    let label_size = layout.font_size(theme.menus.button.text.size).min(24);
    let label = clip_to_width(
        &theme.strings.settings.music_volume,
        label_font,
        label_size,
        jgeom.volume_label.w,
    );
    draw_text_ex(
        &label,
        jgeom.volume_label.x,
        jgeom.volume_label.y + jgeom.volume_label.h * 0.62,
        TextParams {
            font: Some(label_font),
            font_size: label_size,
            color: theme_color(&theme.menus.button.text.color),
            ..Default::default()
        },
    );
    let value_text = format!("{}%", (settings.music_volume * 100.0).round() as i32);
    let value_w = measure_text(&value_text, Some(label_font), label_size, 1.0).width;
    draw_text_ex(
        &value_text,
        jgeom.volume_value.x + (jgeom.volume_value.w - value_w).max(0.0),
        jgeom.volume_value.y + jgeom.volume_value.h * 0.62,
        TextParams {
            font: Some(label_font),
            font_size: label_size,
            color: theme_color(&theme.menus.button.text.color),
            ..Default::default()
        },
    );
    draw_slider_style(
        jgeom.volume,
        &theme.menus.slider,
        settings.music_volume,
        jukebox.volume_drag,
        matches!(jukebox.focus, JukeboxFocus::Volume),
        layout,
        bundle,
        textures,
    );
}

#[allow(clippy::too_many_arguments)]
pub(super) fn draw_extras(
    screens: Option<&Screens>,
    tab: usize,
    page: usize,
    selected: usize,
    credits_scroll: CreditsScroll,
    jukebox: &JukeboxState,
    durations: &[f64],
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    unlocked: &BTreeSet<String>,
    settings: &Settings,
    sw: f32,
    sh: f32,
) {
    draw_screen_frame(
        &theme.strings.menu.extras,
        theme,
        fonts,
        layout,
        bundle,
        textures,
        sw,
        sh,
    );
    let Some(screens) = screens else {
        draw_back_button(back_area(layout), theme, fonts, layout, bundle, textures);
        draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
        return;
    };
    let collections = extras_collections(screens);
    if collections.is_empty() {
        draw_back_button(back_area(layout), theme, fonts, layout, bundle, textures);
        draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
        return;
    }
    let tab = tab.min(collections.len() - 1);
    let columns = theme.extras.achievements.grid.columns.clamp(1, 8) as usize;
    let rows = theme.extras.achievements.grid.rows.clamp(1, 8) as usize;
    let page_count = achievements_page_count(screens.achievements.len(), columns, rows);
    let page = page.min(page_count - 1);
    let (start, end) = achievements_page_bounds(screens.achievements.len(), page, columns, rows);
    let card_count = match collections[tab] {
        ExtraCollection::Achievements => end - start,
        ExtraCollection::Jukebox | ExtraCollection::Credits => 0,
    };
    let labels: Vec<String> = collections
        .iter()
        .map(|kind| extra_label(*kind, theme))
        .collect();
    let widths = tab_widths(&labels, &theme.extras.tabs, fonts, layout);
    let geom = extras_geometry(
        layout,
        theme,
        &widths,
        page_count,
        card_count,
        &theme.extras.achievements.grid,
    );
    let tab_rects: Vec<Rect> = geom.tabs.iter().map(|a| to_mq_rect(*a)).collect();
    draw_tabs(
        &tab_rects,
        &labels,
        tab,
        &theme.extras.tabs.style,
        BTN_SCREEN_TABS,
        fonts,
        layout,
        bundle,
        textures,
    );
    let divider = &theme.extras.divider;
    if let Some(image) = divider.image.as_deref() {
        if let Some(texture) = textures.get(bundle, image) {
            draw_texture_ex(
                &texture,
                geom.divider.x,
                geom.divider.y,
                with_opacity(WHITE, divider.opacity),
                DrawTextureParams {
                    dest_size: Some(vec2(geom.divider.w, geom.divider.h)),
                    ..Default::default()
                },
            );
        }
    } else {
        draw_rectangle(
            geom.divider.x,
            geom.divider.y,
            geom.divider.w,
            geom.divider.h,
            Color::from_rgba(60, 90, 150, (255.0 * divider.opacity.clamp(0.0, 1.0)) as u8),
        );
    }
    match collections[tab] {
        ExtraCollection::Jukebox => {
            draw_jukebox_tab(
                screens, &geom, jukebox, durations, unlocked, settings, theme, fonts, layout,
                bundle, textures,
            );
        }
        ExtraCollection::Achievements => {
            let cards = &screens.achievements[start..end];
            for (i, (card_rect, achievement)) in geom.cards.iter().zip(cards).enumerate() {
                draw_achievement_card(
                    to_mq_rect(*card_rect),
                    achievement,
                    unlocked,
                    i == selected.min(card_count.saturating_sub(1)),
                    theme,
                    fonts,
                    layout,
                    bundle,
                    textures,
                );
            }
            if page_count > 1 {
                let style = &theme.extras.tabs.style;
                let prev_rect = to_mq_rect(geom.page_prev);
                let next_rect = to_mq_rect(geom.page_next);
                let state = |rect: Rect, index: usize| {
                    if pressed_in(BTN_EXTRA_PAGES, index) {
                        ButtonState::Pressed
                    } else if mouse_position_opt().is_some_and(|(x, y)| point_in_rect(x, y, rect)) {
                        ButtonState::Hover
                    } else {
                        ButtonState::Normal
                    }
                };
                draw_button(
                    prev_rect,
                    "<",
                    style,
                    state(prev_rect, 0),
                    true,
                    fonts,
                    FontRole::Ui,
                    layout,
                    bundle,
                    textures,
                );
                draw_button(
                    next_rect,
                    ">",
                    style,
                    state(next_rect, 1),
                    true,
                    fonts,
                    FontRole::Ui,
                    layout,
                    bundle,
                    textures,
                );
                let page_text = format!("{}/{}", page + 1, page_count);
                let font = style_font(fonts, theme.menus.hint.font, FontRole::Ui);
                let size = layout.font_size(theme.menus.hint.size);
                let w = measure_text(&page_text, Some(font), size, 1.0).width;
                draw_text_ex(
                    &page_text,
                    geom.page_label.x + (geom.page_label.w - w) * 0.5,
                    geom.page_label.y + geom.page_label.h * 0.5 + size as f32 * 0.3,
                    TextParams {
                        font: Some(font),
                        font_size: size,
                        color: theme_color(&theme.menus.hint.color),
                        ..Default::default()
                    },
                );
            }
        }
        ExtraCollection::Credits => {
            draw_credits_lines(
                &screens.credits,
                credits_scroll,
                theme,
                fonts,
                layout,
                geom.content,
            );
        }
    }
    draw_back_button(geom.back, theme, fonts, layout, bundle, textures);
    draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
}

/// Pre-populate the font atlases with screen text before any world draw is
/// queued this frame (avoids mid-frame atlas texture replacement on web).
pub(super) fn prewarm_menu_text(
    menu: &Menu,
    screens: Option<&Screens>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) {
    let measure = |text: &str, role: FontRole, font_override: Option<FontRole>, size: f64| {
        let font = style_font(fonts, font_override, role);
        let size = layout.font_size(size);
        let _ = measure_text(text, Some(font), size, 1.0);
    };
    let heading = match menu {
        Menu::Splash { .. } => {
            if let Some(entry) = screens.and_then(|screens| screens.splash.first()) {
                let style = &theme.splash.text;
                let font = style_font(fonts, style.font, FontRole::Ui);
                let size = layout.font_size(style.size).min(240);
                let _ = wrap(&entry.text, Some(font), size, layout.area.w * 0.8);
            }
            return;
        }
        Menu::Help { .. } => &theme.strings.menu.help,
        Menu::Credits { .. } => &theme.strings.menu.credits,
        Menu::Extras { .. } => &theme.strings.menu.extras,
        _ => return,
    };
    measure(
        heading,
        FontRole::Ui,
        theme.menus.heading.font,
        theme.menus.heading.size,
    );
    measure(
        &theme.strings.menu.back,
        FontRole::Ui,
        theme.menus.button.text.font,
        theme.menus.button.text.size,
    );
    match menu {
        Menu::Help { tab, .. } => {
            if let Some(screens) = screens {
                if screens.help.is_empty() {
                    return;
                }
                let labels: Vec<String> = help_tab_labels(&screens.help)
                    .into_iter()
                    .map(str::to_string)
                    .collect();
                let style = &theme.help.tabs.style;
                for label in &labels {
                    measure(label, FontRole::Ui, style.text.font, style.text.size);
                }
                let tab = (*tab).min(screens.help.len() - 1);
                for row in &screens.help[tab].rows {
                    measure(
                        &row.keys,
                        FontRole::Ui,
                        theme.help.row.key_style.font,
                        theme.help.row.key_style.size,
                    );
                    measure(
                        &row.action,
                        FontRole::Ui,
                        theme.help.row.action_style.font,
                        theme.help.row.action_style.size,
                    );
                }
            }
        }
        Menu::Credits { .. } => {
            if let Some(screens) = screens {
                let geom = credits_geometry(layout, theme);
                let _ = credit_lines(&screens.credits, theme, fonts, layout, geom.content.w);
            }
        }
        Menu::Extras { tab, page, .. } => {
            if let Some(screens) = screens {
                let collections = extras_collections(screens);
                if collections.is_empty() {
                    return;
                }
                let style = &theme.extras.tabs.style;
                for kind in &collections {
                    measure(
                        &extra_label(*kind, theme),
                        FontRole::Ui,
                        style.text.font,
                        style.text.size,
                    );
                }
                let tab = (*tab).min(collections.len() - 1);
                match collections[tab] {
                    ExtraCollection::Jukebox => {
                        let now_style = &theme.extras.jukebox.now_playing_style;
                        measure(
                            &theme.strings.menu.jukebox_now_playing,
                            FontRole::Ui,
                            now_style.font,
                            now_style.size,
                        );
                        for track in &screens.jukebox.tracks {
                            measure(&track.title, FontRole::Ui, now_style.font, now_style.size);
                        }
                        measure(
                            &theme.extras.achievements.locked_text,
                            FontRole::Ui,
                            now_style.font,
                            now_style.size,
                        );
                        let transport = &theme.extras.jukebox.transport_style;
                        for action in JukeboxTransport::ALL {
                            measure(
                                &jukebox_transport_label(action, theme),
                                FontRole::Ui,
                                transport.text.font,
                                transport.text.size,
                            );
                        }
                        let button = &theme.menus.button.text;
                        measure(
                            &theme.strings.settings.music_volume,
                            FontRole::Ui,
                            button.font,
                            button.size,
                        );
                        measure("100%", FontRole::Ui, button.font, button.size);
                    }
                    ExtraCollection::Achievements => {
                        let grid = &theme.extras.achievements.grid;
                        let columns = grid.columns.clamp(1, 8) as usize;
                        let rows = grid.rows.clamp(1, 8) as usize;
                        let (start, end) = achievements_page_bounds(
                            screens.achievements.len(),
                            *page,
                            columns,
                            rows,
                        );
                        let card = &theme.extras.achievements.card;
                        let mut unlocked = std::collections::BTreeSet::new();
                        for achievement in &screens.achievements[start..end] {
                            let view = achievement_card_view(
                                achievement,
                                &unlocked,
                                &theme.extras.achievements.locked_text,
                            );
                            let (title, desc) = match view {
                                AchievementCardView::Unlocked { title, description } => {
                                    (title, Some(description))
                                }
                                AchievementCardView::Locked { title }
                                | AchievementCardView::LockedHidden { title } => (title, None),
                            };
                            measure(
                                &title,
                                FontRole::Ui,
                                card.title_style.font,
                                card.title_style.size,
                            );
                            if let Some(desc) = desc {
                                measure(
                                    &desc,
                                    FontRole::Ui,
                                    card.preview_style.font,
                                    card.preview_style.size,
                                );
                            }
                        }
                        unlocked.clear();
                    }
                    ExtraCollection::Credits => {
                        let geom = extras_geometry(
                            layout,
                            theme,
                            &[0.0; 0],
                            1,
                            0,
                            &theme.extras.achievements.grid,
                        );
                        let _ =
                            credit_lines(&screens.credits, theme, fonts, layout, geom.content.w);
                    }
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::screens::Screens;
    use vn_core::theme::{Scaling, Theme};

    fn layout(w: f32, h: f32) -> UiLayout {
        let mut theme = Theme::default();
        theme.screen.scaling = Scaling::Stretch;
        UiLayout::new(&theme, w, h)
    }

    fn screens() -> Screens {
        Screens::from_json(
            r##"{
              "screens_version":1,
              "splash":[
                {"id":"one","text":"One","duration_ms":1000},
                {"id":"two","text":"Two","click_to_continue":true}
              ],
              "help":[
                {"id":"keys","title":"Keys","rows":[{"keys":"Enter","action":"Advance"}]},
                {"id":"tips","title":"Tips","rows":[{"keys":"H","action":"Hide"}]}
              ],
              "credits":[{"id":"main","title":"Credits","sections":[{"heading":"Story","body":"Body text"}]}],
              "extras_order":["credits","achievements"],
              "achievements":[
                {"id":"a","title":"Alpha","description":"First","condition":{"all":[]}},
                {"id":"b","title":"Beta","description":"Second","condition":{"all":[]}},
                {"id":"c","title":"??????","description":"Hidden","hidden":true,"condition":{"all":[]}},
                {"id":"d","title":"Delta","description":"Fourth","condition":{"all":[]}},
                {"id":"e","title":"Epsilon","description":"Fifth","condition":{"all":[]}},
                {"id":"f","title":"Zeta","description":"Sixth","condition":{"all":[]}},
                {"id":"g","title":"Eta","description":"Seventh","condition":{"all":[]}}
              ]
            }"##,
        )
        .unwrap()
    }

    #[test]
    fn splash_preview_entry_clamps_and_credit_block_rects_follow_the_lines() {
        let screens = screens();
        assert_eq!(splash_preview_entry(screens.splash.len(), 1), 1);
        assert_eq!(splash_preview_entry(screens.splash.len(), 9), 0);
        assert_eq!(splash_start_at(&screens, 1).unwrap().index, 1);
        assert!(splash_start_at(&screens, 9).unwrap().index == 0);

        let theme = Theme::default();
        let lay = layout(1280.0, 720.0);
        let content = Area {
            x: 100.0,
            y: 100.0,
            w: 500.0,
            h: 200.0,
        };
        let sections: Vec<vn_core::screens::CreditSection> =
            serde_json::from_value(serde_json::json!([
                {"id":"main","title":"Title","sections":[
                    {"heading":"A","body":"a"},{"heading":"B","body":"b"}
                ]},
                {"id":"two","title":"Second","sections":[{"heading":"C","body":"c"}]}
            ]))
            .unwrap();
        let lines = vec![
            CreditLine {
                text: "Title".into(),
                kind: CreditLineKind::SectionTitle,
                height: 20.0,
                section: 0,
                entry: None,
            },
            CreditLine {
                text: "A".into(),
                kind: CreditLineKind::Heading,
                height: 30.0,
                section: 0,
                entry: Some(0),
            },
            CreditLine {
                text: "B".into(),
                kind: CreditLineKind::Heading,
                height: 40.0,
                section: 0,
                entry: Some(1),
            },
            CreditLine {
                text: "C".into(),
                kind: CreditLineKind::Heading,
                height: 50.0,
                section: 1,
                entry: Some(0),
            },
        ];
        let rects = credit_block_rects_from_lines(
            &lines,
            &sections,
            &theme,
            &lay,
            content,
            CreditsScroll::default(),
        );
        assert_eq!(rects.len(), 2);
        assert_eq!(rects[0].len(), 2);
        assert_eq!(
            rects[0][0],
            Area {
                x: 100.0,
                y: 120.0,
                w: 500.0,
                h: 30.0
            }
        );
        assert_eq!(
            rects[0][1],
            Area {
                x: 100.0,
                y: 150.0,
                w: 500.0,
                h: 40.0
            }
        );
        assert_eq!(
            rects[1][0],
            Area {
                x: 100.0,
                y: 190.0,
                w: 500.0,
                h: 50.0
            }
        );
        let mut scrolled = CreditsScroll::default();
        scrolled.line = 2;
        let after =
            credit_block_rects_from_lines(&lines, &sections, &theme, &lay, content, scrolled);
        assert_eq!(
            after[0][0],
            Area {
                x: 100.0,
                y: 100.0,
                w: 500.0,
                h: 0.0
            }
        );
        assert!(after[0][1].y < rects[0][1].y);
        let far = Area {
            x: 100.0,
            y: 0.0,
            w: 500.0,
            h: 10.0,
        };
        let below_rects = credit_block_rects_from_lines(
            &lines,
            &sections,
            &theme,
            &lay,
            far,
            CreditsScroll::default(),
        );
        assert_eq!(
            below_rects[0][0],
            Area {
                x: 100.0,
                y: 10.0,
                w: 500.0,
                h: 0.0
            }
        );
    }

    #[test]
    fn splash_sequencing_click_duration_empty_and_return_to_title() {
        let screens = screens();
        let mut state = splash_start(&screens).expect("splash starts");
        // Duration on the first entry advances after 1000 ms.
        assert_eq!(
            splash_tick(&mut state, 500.0, &screens.splash),
            SplashAdvance::Keep
        );
        assert_eq!(state.index, 0);
        assert_eq!(
            splash_tick(&mut state, 500.0, &screens.splash),
            SplashAdvance::Keep
        );
        assert_eq!(state.index, 1, "1s duration advanced to entry two");
        // Entry two has no duration: wait; click finishes the splash.
        assert_eq!(
            splash_tick(&mut state, 5000.0, &screens.splash),
            SplashAdvance::Keep
        );
        assert_eq!(
            splash_click(&mut state, &screens.splash),
            SplashAdvance::Finished
        );
        // Click on the first entry advances to the second.
        let mut state = splash_start(&screens).unwrap();
        assert_eq!(
            splash_click(&mut state, &screens.splash),
            SplashAdvance::Keep
        );
        assert_eq!(state.index, 1);
        // Empty splash never starts.
        let mut empty = screens.clone();
        empty.splash.clear();
        assert!(splash_start(&empty).is_none());
        // Shown once at launch only; returning to title never shows it.
        assert!(should_show_splash(Some(&screens), false, true));
        assert!(!should_show_splash(Some(&screens), true, true));
        assert!(!should_show_splash(Some(&screens), false, false));
        assert!(!should_show_splash(Some(&empty), false, true));
        assert!(!should_show_splash(None, false, true));
        // Reduce motion disables the fade.
        assert_eq!(splash_alpha(0.0, Some(1000), true), 1.0);
        assert!(splash_alpha(0.0, Some(1000), false) < 0.1);
    }

    #[test]
    fn help_tabs_come_from_content_and_empty_help_is_hidden() {
        let screens = screens();
        assert_eq!(help_tab_labels(&screens.help), vec!["Keys", "Tips"]);
        assert!(help_available(Some(&screens)));
        assert!(!help_available(None));
        let mut empty = screens.clone();
        empty.help.clear();
        assert!(!help_available(Some(&empty)));
        assert_eq!(tab_step(1, 2, true), 0);
        assert_eq!(tab_step(0, 2, false), 1);
        assert_eq!(tab_step(0, 0, true), 0);
    }

    #[test]
    fn extras_tabs_follow_order_hide_empty_and_all_empty_hides_extras() {
        let screens = screens();
        assert_eq!(
            extras_collections(&screens),
            vec![ExtraCollection::Credits, ExtraCollection::Achievements]
        );
        // Omitted non-empty collections append in default order.
        let mut partial = screens.clone();
        partial.extras_order = Some(vec!["credits".into()]);
        assert_eq!(
            extras_collections(&partial),
            vec![ExtraCollection::Credits, ExtraCollection::Achievements]
        );
        // Listed-but-empty is hidden.
        partial.extras_order = Some(vec![
            "jukebox".into(),
            "achievements".into(),
            "credits".into(),
        ]);
        partial.credits.clear();
        assert_eq!(
            extras_collections(&partial),
            vec![ExtraCollection::Achievements]
        );
        // All empty hides Extras.
        let mut empty = screens.clone();
        empty.achievements.clear();
        empty.credits.clear();
        assert!(extras_collections(&empty).is_empty());
        assert!(!extras_available(Some(&empty)));
        assert!(extras_available(Some(&screens)));
    }

    #[test]
    fn achievement_cards_show_unlocked_locked_and_hidden_states_and_page() {
        let screens = screens();
        let mut unlocked = std::collections::BTreeSet::new();
        unlocked.insert("a".to_string());
        assert_eq!(
            achievement_card_view(&screens.achievements[0], &unlocked, "???"),
            AchievementCardView::Unlocked {
                title: "Alpha".into(),
                description: "First".into()
            }
        );
        assert_eq!(
            achievement_card_view(&screens.achievements[1], &unlocked, "???"),
            AchievementCardView::Locked {
                title: "Beta".into()
            }
        );
        assert_eq!(
            achievement_card_view(&screens.achievements[2], &unlocked, "???"),
            AchievementCardView::LockedHidden {
                title: "???".into()
            }
        );
        // 7 achievements in a 2x3 grid => 2 pages, second has one card.
        assert_eq!(achievements_page_count(7, 2, 3), 2);
        assert_eq!(achievements_page_bounds(7, 0, 2, 3), (0, 6));
        assert_eq!(achievements_page_bounds(7, 1, 2, 3), (6, 7));
        assert_eq!(achievements_page_bounds(7, 99, 2, 3), (6, 7));
        assert_eq!(achievements_page_count(0, 2, 3), 1);
    }

    #[test]
    fn extras_tabs_include_jukebox_order_and_hide_empty() {
        let mut screens = screens();
        screens.jukebox = vn_core::screens::Jukebox {
            tracks: vec![vn_core::screens::JukeboxTrack {
                id: "theme".into(),
                title: "Theme".into(),
                asset: "assets/audio/theme.ogg".into(),
                r#loop: true,
                requires_achievement: None,
            }],
        };
        // Default order is jukebox → achievements → credits.
        screens.extras_order = None;
        assert_eq!(
            extras_collections(&screens),
            vec![
                ExtraCollection::Jukebox,
                ExtraCollection::Achievements,
                ExtraCollection::Credits
            ]
        );
        // Listed order controls jukebox; omitted non-empty collections append.
        screens.extras_order = Some(vec!["credits".into(), "jukebox".into()]);
        assert_eq!(
            extras_collections(&screens),
            vec![
                ExtraCollection::Credits,
                ExtraCollection::Jukebox,
                ExtraCollection::Achievements
            ]
        );
        // Listed-but-empty jukebox is hidden; clearing all tracks hides its tab.
        screens.jukebox.tracks.clear();
        assert_eq!(
            extras_collections(&screens),
            vec![ExtraCollection::Credits, ExtraCollection::Achievements]
        );
        screens.credits.clear();
        screens.achievements.clear();
        assert!(extras_collections(&screens).is_empty());
        assert!(!extras_available(Some(&screens)));
        // A jukebox-only project still exposes Extras.
        let only = Screens::from_json(
            r#"{"screens_version":1,"jukebox":{"tracks":[{"id":"t","title":"T","asset":"assets/audio/t.ogg"}]}}"#,
        )
        .unwrap();
        assert_eq!(extras_collections(&only), vec![ExtraCollection::Jukebox]);
        assert!(extras_available(Some(&only)));
        assert_eq!(
            extra_label(ExtraCollection::Jukebox, &Theme::default()),
            "Jukebox"
        );
    }

    fn overlaps_area(a: &Area, b: &Area) -> bool {
        a.x < b.x + b.w - 0.01
            && b.x < a.x + a.w - 0.01
            && a.y < b.y + b.h - 0.01
            && b.y < a.y + a.h - 0.01
    }

    #[test]
    fn jukebox_geometry_stays_inside_extras_content_without_overlap() {
        let theme = Theme::default();
        let lay = layout(1280.0, 720.0);
        let base = extras_geometry(
            &lay,
            &theme,
            &[140.0, 96.0, 96.0],
            1,
            0,
            &GridSpec::default(),
        );
        let jg = jukebox_geometry(&lay, &base, 3, 2);
        assert_eq!(jg.tracks.len(), 3);
        assert_eq!(jg.transport.len(), 5);
        assert_eq!(jg.first_track, 0);
        let content = base.content;
        let mut rects: Vec<Area> = vec![
            jg.now_playing,
            jg.progress,
            jg.volume_label,
            jg.volume,
            jg.volume_value,
        ];
        rects.extend(jg.tracks.iter().copied());
        rects.extend(jg.transport.iter().copied());
        for (i, area) in rects.iter().enumerate() {
            assert!(
                area.x >= content.x - 0.01
                    && area.x + area.w <= content.x + content.w + 0.01
                    && area.y >= content.y - 0.01
                    && area.y + area.h <= content.y + content.h + 0.01,
                "jukebox rect {i} outside content: {area:?}"
            );
            for (j, other) in rects.iter().enumerate().skip(i + 1) {
                assert!(
                    !overlaps_area(area, other),
                    "jukebox overlap {i}/{j}: {area:?} vs {other:?}"
                );
            }
        }
        // Tabs/divider/back do not overlap jukebox controls either.
        let mut chrome: Vec<Area> = base.tabs.clone();
        chrome.push(base.divider);
        chrome.push(base.back);
        for c in &chrome {
            for r in &rects {
                assert!(!overlaps_area(c, r), "chrome {c:?} overlaps {r:?}");
            }
        }
        // More tracks than fit: the list follows the selected row.
        let jg = jukebox_geometry(&lay, &base, 20, 19);
        assert!(jg.tracks.len() < 20);
        assert_eq!(jg.first_track + jg.tracks.len(), 20);
        assert_eq!(jg.first_track, 20 - jg.tracks.len());
    }

    fn overlaps(a: &Area, b: &Area) -> bool {
        a.x < b.x + b.w - 0.01
            && b.x < a.x + a.w - 0.01
            && a.y < b.y + b.h - 0.01
            && b.y < a.y + a.h - 0.01
    }

    #[test]
    fn geometry_draw_equals_hit_test_without_overlap_for_screens() {
        let theme = Theme::default();
        let lay = layout(1280.0, 720.0);
        // Help: 2 tabs, 4 rows.
        let help = help_geometry(&lay, &theme, &[96.0, 80.0], 4);
        assert_eq!(help.tabs.len(), 2);
        for i in 0..help.tabs.len() {
            let c = help.tabs[i];
            assert_eq!(
                help_hit(&help, c.x + c.w * 0.5, c.y + c.h * 0.5),
                Some(ScreenHit::Tab(i))
            );
            for j in i + 1..help.tabs.len() {
                assert!(!overlaps(&help.tabs[i], &help.tabs[j]));
            }
            assert!(!overlaps(&help.tabs[i], &help.back));
            for row in &help.rows {
                assert!(!overlaps(&help.tabs[i], &row.row));
            }
        }
        for i in 0..help.rows.len() {
            assert!(help.rows[i].row.y + help.rows[i].row.h <= lay.area.y + lay.area.h);
            for j in i + 1..help.rows.len() {
                assert!(!overlaps(&help.rows[i].row, &help.rows[j].row));
            }
        }
        assert_eq!(
            help_hit(
                &help,
                help.back.x + help.back.w * 0.5,
                help.back.y + help.back.h * 0.5
            ),
            Some(ScreenHit::Back)
        );
        // Credits: back button hit-tests; content clear of heading/back.
        let credits = credits_geometry(&lay, &theme);
        assert!(!overlaps(&credits.heading, &credits.content));
        assert!(!overlaps(&credits.content, &credits.back));
        assert_eq!(
            credits_hit(
                &credits,
                credits.back.x + credits.back.w * 0.5,
                credits.back.y + credits.back.h * 0.5
            ),
            Some(ScreenHit::Back)
        );
        // Extras: tabs, divider, cards, page arrows, back do not overlap and hit-test.
        let grid = GridSpec {
            columns: 2,
            rows: 2,
            ..Default::default()
        };
        let extras = extras_geometry(&lay, &theme, &[140.0, 96.0], 2, 4, &grid);
        assert_eq!(extras.tabs.len(), 2);
        assert_eq!(extras.cards.len(), 4);
        let mut rects: Vec<Area> = Vec::new();
        rects.extend(extras.tabs.iter().copied());
        rects.extend(extras.cards.iter().copied());
        rects.push(extras.divider);
        rects.push(extras.page_prev);
        rects.push(extras.page_next);
        rects.push(extras.back);
        for i in 0..rects.len() {
            assert!(
                rects[i].x >= lay.area.x - 0.01
                    && rects[i].x + rects[i].w <= lay.area.x + lay.area.w + 0.01
                    && rects[i].y >= lay.area.y - 0.01
                    && rects[i].y + rects[i].h <= lay.area.y + lay.area.h + 0.01,
                "rect {i} outside area: {:?}",
                rects[i]
            );
            for j in i + 1..rects.len() {
                assert!(!overlaps(&rects[i], &rects[j]), "overlap {i}/{j}");
            }
        }
        for (i, tab) in extras.tabs.iter().enumerate() {
            assert_eq!(
                extras_hit(&extras, tab.x + tab.w * 0.5, tab.y + tab.h * 0.5),
                Some(ScreenHit::Tab(i))
            );
        }
        for (i, card) in extras.cards.iter().enumerate() {
            assert_eq!(
                extras_hit(&extras, card.x + card.w * 0.5, card.y + card.h * 0.5),
                Some(ScreenHit::Card(i))
            );
        }
        assert_eq!(
            extras_hit(
                &extras,
                extras.page_prev.x + extras.page_prev.w * 0.5,
                extras.page_prev.y + extras.page_prev.h * 0.5
            ),
            Some(ScreenHit::PrevPage)
        );
        assert_eq!(
            extras_hit(
                &extras,
                extras.page_next.x + extras.page_next.w * 0.5,
                extras.page_next.y + extras.page_next.h * 0.5
            ),
            Some(ScreenHit::NextPage)
        );
        assert_eq!(
            extras_hit(
                &extras,
                extras.back.x + extras.back.w * 0.5,
                extras.back.y + extras.back.h * 0.5
            ),
            Some(ScreenHit::Back)
        );
        // Splash: centred text block stays inside the game frame.
        let splash = splash_text_area(&lay, &theme, 2);
        assert!(splash.x >= lay.area.x && splash.x + splash.w <= lay.area.x + lay.area.w);
        assert!(splash.y >= lay.area.y && splash.y + splash.h <= lay.area.y + lay.area.h);
        assert_eq!(splash.w, lay.area.w * 0.8);
    }
    #[test]
    fn credits_line_height_keeps_default_gap_and_adds_line_spacing() {
        assert_eq!(credit_line_height(40.0, 6.0, 0.0), 56.0);
        assert_eq!(credit_line_height(40.0, 6.0, 10.0), 66.0);
        assert_eq!(credit_line_height(40.0, 6.0, -5.0), 56.0);
    }

    #[test]
    fn preview_opens_the_asked_credits_or_achievements_tab_only_when_present() {
        use ExtraCollection::{Achievements, Credits, Jukebox};
        let all = [Jukebox, Achievements, Credits];
        assert_eq!(preview_extras_tab(&all, false, false), 0);
        assert_eq!(preview_extras_tab(&all, true, false), 2);
        assert_eq!(preview_extras_tab(&all, false, true), 1);
        assert_eq!(preview_extras_tab(&[Jukebox], true, false), 0);
        assert_eq!(preview_extras_tab(&[Jukebox], false, true), 0);
        assert_eq!(preview_extras_tab(&[], true, false), 0);
        assert_eq!(preview_extras_tab(&[], false, true), 0);
        assert_eq!(preview_extras_tab(&[Jukebox, Credits], false, true), 0);
    }
}
