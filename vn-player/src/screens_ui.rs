//! Splash, Help, Credits and Extras (achievements gallery) screens driven by
//! `screens.json` content and theme v3 styles (`spec/screens`).
//!
//! Pure sequencing/state/geometry helpers live here so they can be unit-tested
//! without a window; the draw/input glue uses the same geometry rectangles.

use super::*;
use crate::layout::{Area, UiLayout};
use crate::ui_blocks::{card_layout, grid_rects, tab_bar_rects};
use vn_core::screens::{Achievement, CreditSection, HelpSection, Screens, SplashEntry};
use vn_core::theme::{FontRole, GridSpec, TabOrientation, TextStyle};

const BTN_SCREEN_TABS: u8 = 10;
const BTN_SCREEN_BACK: u8 = 11;
const BTN_EXTRA_CARDS: u8 = 12;
const BTN_EXTRA_PAGES: u8 = 13;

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

pub(super) fn splash_start(screens: &Screens) -> Option<SplashState> {
    (!screens.splash.is_empty()).then_some(SplashState {
        index: 0,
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
pub(super) fn splash_text_area(layout: &UiLayout, theme: &Theme, line_count: usize) -> Area {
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

pub(super) fn help_available(screens: Option<&Screens>) -> bool {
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
pub(super) enum ExtraCollection {
    Achievements,
    Credits,
}

/// Visible Extras tabs in `extras_order` order; empty collections are hidden,
/// omitted non-empty collections are appended in default order. Jukebox is a
/// separate task and is ignored here.
pub(super) fn extras_collections(screens: &Screens) -> Vec<ExtraCollection> {
    let mut out = Vec::new();
    let add = |out: &mut Vec<ExtraCollection>, kind: ExtraCollection| {
        if !out.contains(&kind) {
            out.push(kind);
        }
    };
    if let Some(order) = &screens.extras_order {
        for item in order {
            match item.as_str() {
                "achievements" if !screens.achievements.is_empty() => {
                    add(&mut out, ExtraCollection::Achievements)
                }
                "credits" if !screens.credits.is_empty() => add(&mut out, ExtraCollection::Credits),
                _ => {}
            }
        }
    }
    for default in [ExtraCollection::Achievements, ExtraCollection::Credits] {
        let present = match default {
            ExtraCollection::Achievements => !screens.achievements.is_empty(),
            ExtraCollection::Credits => !screens.credits.is_empty(),
        };
        if present {
            add(&mut out, default);
        }
    }
    out
}

pub(super) fn extras_available(screens: Option<&Screens>) -> bool {
    screens.is_some_and(|s| !extras_collections(s).is_empty())
}

pub(super) fn extra_label(kind: ExtraCollection, theme: &Theme) -> String {
    match kind {
        ExtraCollection::Achievements => theme.strings.menu.achievements.clone(),
        ExtraCollection::Credits => theme.strings.menu.credits.clone(),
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

pub(super) fn achievements_page_count(total: usize, columns: usize, rows: usize) -> usize {
    let per_page = columns.max(1) * rows.max(1);
    total.div_ceil(per_page).max(1)
}

pub(super) fn achievements_page_bounds(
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
pub(super) struct HelpRowGeometry {
    pub row: Area,
    pub key: Area,
    pub action: Area,
    pub rule: Area,
}

#[derive(Clone, Debug, PartialEq)]
pub(super) struct HelpGeometry {
    pub heading: Area,
    pub tabs: Vec<Area>,
    pub rows: Vec<HelpRowGeometry>,
    pub back: Area,
}

pub(super) fn help_geometry(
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
    let font_h = layout.font_size(row_style.key_style.size.max(row_style.action_style.size) as f64)
        as f32
        * 1.35;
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
pub(super) enum ScreenHit {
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
pub(super) struct CreditsGeometry {
    pub heading: Area,
    pub content: Area,
    pub back: Area,
}

pub(super) fn credits_geometry(layout: &UiLayout, _theme: &Theme) -> CreditsGeometry {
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
pub(super) struct ExtrasGeometry {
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

pub(super) fn extras_geometry(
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
pub(super) fn extras_hit(geom: &ExtrasGeometry, x: f32, y: f32) -> Option<ScreenHit> {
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
}

fn credits_text_style<'a>(kind: CreditLineKind, theme: &'a Theme) -> &'a TextStyle {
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
            });
        }
        for (text, kind) in std::iter::once((section.title.as_str(), CreditLineKind::SectionTitle))
            .chain(section.sections.iter().flat_map(|block| {
                [
                    (block.heading.as_str(), CreditLineKind::Heading),
                    (block.body.as_str(), CreditLineKind::Body),
                ]
            }))
        {
            if text.trim().is_empty() {
                continue;
            }
            let style = credits_text_style(kind, theme);
            let font = style_font(fonts, style.font, FontRole::Ui);
            let size = layout.font_size(style.size).min(120);
            let line_h = size as f32 * 1.25 + layout.h(6.0);
            for line in wrap(text, Some(font), size, max_width) {
                out.push(CreditLine {
                    text: line,
                    kind,
                    height: line_h,
                });
            }
        }
    }
    out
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

fn draw_credits_lines(
    sections: &[CreditSection],
    scroll: usize,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    content: Area,
) {
    let lines = credit_lines(sections, theme, fonts, layout, content.w);
    let skipped: f32 = lines.iter().take(scroll).map(|line| line.height).sum();
    let x = content.x;
    let mut y = content.y - skipped;
    let bottom = content.y + content.h;
    for (i, line) in lines.iter().enumerate() {
        let line_bottom = y + line.height;
        if line_bottom > content.y - 0.5 && y < bottom + 0.5 && i >= scroll && !line.text.is_empty()
        {
            let style = credits_text_style(line.kind, theme);
            let font = style_font(fonts, style.font, FontRole::Ui);
            let size = layout.font_size(style.size).min(120);
            let color = if line.kind == CreditLineKind::Body {
                with_opacity(theme_color(&style.color), 0.92)
            } else {
                theme_color(&style.color)
            };
            let baseline = (y + line.height - layout.h(8.0)).min(y + size as f32);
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

fn tab_widths(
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
    if prev {
        *tab = tab_step(*tab, screens.help.len(), false);
    } else if next {
        *tab = tab_step(*tab, screens.help.len(), true);
    } else if is_key_pressed(KeyCode::Tab) {
        let back = is_key_down(KeyCode::LeftShift) || is_key_down(KeyCode::RightShift);
        *tab = tab_step(*tab, screens.help.len(), !back);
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
    scroll: &mut usize,
    screens: Option<&Screens>,
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
) -> Intent {
    let Some(screens) = screens else {
        return Intent::CloseMenu;
    };
    let geom = credits_geometry(layout, theme);
    if clicked_section(&[to_mq_rect(geom.back)], BTN_SCREEN_BACK).is_some() {
        return Intent::CloseMenu;
    }
    let (_, wheel) = mouse_wheel();
    let mut delta = 0;
    if is_key_pressed(KeyCode::Down) {
        delta += 1;
    }
    if is_key_pressed(KeyCode::Up) {
        delta -= 1;
    }
    if is_key_pressed(KeyCode::PageDown) {
        delta += 8;
    }
    if is_key_pressed(KeyCode::PageUp) {
        delta -= 8;
    }
    if wheel.abs() > 0.0 {
        delta -= wheel.signum() as i32;
    }
    adjust_credits_scroll(
        scroll,
        delta,
        &screens.credits,
        theme,
        fonts,
        layout,
        geom.content,
    );
    Intent::None
}

#[allow(clippy::too_many_arguments)]
pub(super) fn draw_credits(
    screens: Option<&Screens>,
    scroll: usize,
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

#[allow(clippy::too_many_arguments)]
pub(super) fn extras_input(
    tab: &mut usize,
    page: &mut usize,
    selected: &mut usize,
    credits_scroll: &mut usize,
    screens: Option<&Screens>,
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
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
        ExtraCollection::Credits => 0,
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
    let tab_rects: Vec<Rect> = geom.tabs.iter().map(|a| to_mq_rect(*a)).collect();
    if let Some(i) = clicked_section(&tab_rects, BTN_SCREEN_TABS) {
        if i != *tab {
            *tab = i.min(collections.len() - 1);
            *page = 0;
            *selected = 0;
            *credits_scroll = 0;
        }
        return Intent::None;
    }
    if is_key_pressed(KeyCode::Tab) {
        let back = is_key_down(KeyCode::LeftShift) || is_key_down(KeyCode::RightShift);
        *tab = tab_step(*tab, collections.len(), !back);
        *page = 0;
        *selected = 0;
        *credits_scroll = 0;
        return Intent::None;
    }
    match collections[*tab] {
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
                if is_key_pressed(KeyCode::Left) && current % columns > 0 {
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
        ExtraCollection::Credits => {
            let (_, wheel) = mouse_wheel();
            let mut delta = 0;
            if is_key_pressed(KeyCode::Down) {
                delta += 1;
            }
            if is_key_pressed(KeyCode::Up) {
                delta -= 1;
            }
            if is_key_pressed(KeyCode::PageDown) {
                delta += 8;
            }
            if is_key_pressed(KeyCode::PageUp) {
                delta -= 8;
            }
            if wheel.abs() > 0.0 {
                delta -= wheel.signum() as i32;
            }
            adjust_credits_scroll(
                credits_scroll,
                delta,
                &screens.credits,
                theme,
                fonts,
                layout,
                geom.content,
            );
        }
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
            .unwrap_or_else(|| theme_color(&style.border.color.as_deref().unwrap_or("#ffffff")));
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
pub(super) fn draw_extras(
    screens: Option<&Screens>,
    tab: usize,
    page: usize,
    selected: usize,
    credits_scroll: usize,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    unlocked: &std::collections::BTreeSet<String>,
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
        ExtraCollection::Credits => 0,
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
}
