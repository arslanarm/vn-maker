//! Pure geometry and state helpers for the shared player UI blocks (theme v3).
//! Drawing and input both call these functions so hit/focus rects never drift
//! from what is painted.

use crate::layout::{Area, UiLayout};
use vn_core::theme::{
    Align, ButtonStyle, CardStyle, CheckboxStyle, CloseButton, Decoration, GridSpec,
    LogoReflection, Side, SideTab, SliderStyle, TabBarSpec, TabOrientation, TextSpec, Watermark,
};

pub fn to_rect(area: Area) -> macroquad::prelude::Rect {
    macroquad::prelude::Rect::new(area.x, area.y, area.w, area.h)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ButtonVisualState {
    Normal,
    Hover,
    Pressed,
    Disabled,
}

/// Disabled wins over hover/press; disabled buttons ignore focus/input.
pub fn button_visual_state(enabled: bool, focused: bool, pressed: bool) -> ButtonVisualState {
    if !enabled {
        ButtonVisualState::Disabled
    } else if pressed {
        ButtonVisualState::Pressed
    } else if focused {
        ButtonVisualState::Hover
    } else {
        ButtonVisualState::Normal
    }
}

pub fn button_state_style(
    style: &ButtonStyle,
    state: ButtonVisualState,
) -> &vn_core::theme::StateStyle {
    match state {
        ButtonVisualState::Normal => &style.normal,
        ButtonVisualState::Hover => &style.hover,
        ButtonVisualState::Pressed => &style.pressed,
        ButtonVisualState::Disabled => &style.disabled,
    }
}

/// Colour of the words drawn over a button in this state: the one the theme
/// gives that state, or the `usual` one. A disabled button dims either with
/// `disabled.opacity`.
pub fn state_text_color<'a>(
    button: &'a ButtonStyle,
    state: ButtonVisualState,
    usual: &'a str,
) -> &'a str {
    let colors = &button.text_colors;
    match state {
        ButtonVisualState::Normal => None,
        ButtonVisualState::Hover => colors.hover.as_deref(),
        ButtonVisualState::Pressed => colors.pressed.as_deref(),
        ButtonVisualState::Disabled => colors.disabled.as_deref(),
    }
    .unwrap_or(usual)
}

/// Colour of the button's own label.
pub fn button_text_color(button: &ButtonStyle, state: ButtonVisualState) -> &str {
    state_text_color(button, state, &button.text.color)
}

/// Colour of a value on the Settings screen, on a row in this state.
pub fn setting_value_color(theme: &vn_core::theme::Theme, state: ButtonVisualState) -> &str {
    let usual = theme.menus.slider.value_color.as_deref();
    let usual = usual.unwrap_or(vn_core::theme::SETTING_VALUE_COLOR);
    state_text_color(&theme.menus.button, state, usual)
}

/// Standard pointer-button activation: the press must start on the button and
/// the release must land on the same enabled button; leaving cancels.
pub fn button_release_activates(pressed_here: bool, released_here: bool, enabled: bool) -> bool {
    enabled && pressed_here && released_here
}

/// Pointer visual state for a normal button: pressed only while down inside,
/// hover otherwise when the pointer is over it, disabled always wins.
pub fn pointer_button_state(enabled: bool, hovered: bool, down_inside: bool) -> ButtonVisualState {
    if !enabled {
        ButtonVisualState::Disabled
    } else if hovered && down_inside {
        ButtonVisualState::Pressed
    } else if hovered {
        ButtonVisualState::Hover
    } else {
        ButtonVisualState::Normal
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ButtonPointerStep {
    pub visual: ButtonVisualState,
    pub armed: bool,
    pub activate: bool,
}

/// Whether the keys lead a menu's selection: from an arrow press until the
/// pointer does something. While they lead, a pointer that only rests on a
/// button does not take the selection back.
pub fn keys_lead(was: bool, key: bool, pointer: bool) -> bool {
    (was || key) && !pointer
}

/// One frame of the shared pointer-button state machine: press inside arms and
/// shows Pressed while held over the button; moving off cancels; release only
/// activates when still armed and inside. Disabled never arms/activates.
pub fn step_button_pointer(
    enabled: bool,
    hovered: bool,
    down: bool,
    pressed: bool,
    released: bool,
    armed_before: bool,
) -> ButtonPointerStep {
    if !enabled {
        return ButtonPointerStep {
            visual: ButtonVisualState::Disabled,
            armed: false,
            activate: false,
        };
    }
    let mut armed = armed_before;
    if pressed && hovered {
        armed = true;
    }
    if down && armed && !hovered {
        armed = false;
    }
    let activate = released && armed && hovered;
    if released {
        armed = false;
    }
    let visual = pointer_button_state(enabled, hovered, armed && down);
    ButtonPointerStep {
        visual,
        armed,
        activate,
    }
}
/// Next enabled index in a focus ring. Disabled entries are skipped; `None`
/// means no entry is focusable.
pub fn focus_next(enabled: &[bool], current: usize, forward: bool) -> Option<usize> {
    let count = enabled.len();
    if count == 0 || !enabled.iter().any(|v| *v) {
        return None;
    }
    let step = if forward { 1isize } else { -1 };
    let mut index = current as isize;
    for _ in 0..count {
        index = (index + step).rem_euclid(count as isize);
        if enabled[index as usize] {
            return Some(index as usize);
        }
    }
    None
}

/// Tab focus follows the same ring, in tab order (left→right or top→bottom).
pub fn tab_focus_next(enabled: &[bool], current: usize, forward: bool) -> Option<usize> {
    focus_next(enabled, current, forward)
}

/// Geometry for a standalone label: `position` is a fraction of the content
/// area, `width` is theme units (0 = single-line intrinsic width handled by
/// the caller), align picks which side of the anchor the width extends to.
pub fn text_spec_rect(layout: &UiLayout, spec: &TextSpec) -> Area {
    let area = layout.area;
    let w = if spec.width > 0.0 {
        layout.w(spec.width)
    } else {
        layout.font_size(spec.size) as f32 * 4.0
    };
    let h = layout.font_size(spec.size) as f32 * 1.35;
    let anchor_x = area.x + area.w * spec.position.x as f32;
    let x = match spec.align {
        Align::Left => anchor_x,
        Align::Center => anchor_x - w * 0.5,
        Align::Right => anchor_x - w,
    };
    let y = area.y + area.h * spec.position.y as f32;
    Area { x, y, w, h }
}

/// Anchored decoration rectangle. `position` is the fraction of the content
/// area where the decoration's matching anchor point sits (0 = left/top,
/// 1 = right/bottom), the same anchor semantics as theme `positioning`; width
/// and height are theme units.
pub fn decoration_rect(layout: &UiLayout, decoration: &Decoration) -> Area {
    let area = layout.area;
    let w = layout.w(decoration.width);
    let h = layout.h(decoration.height);
    let px = area.x + area.w * decoration.position.x as f32;
    let py = area.y + area.h * decoration.position.y as f32;
    crate::layout::anchored_rect(decoration.anchor, px, py, w, h)
}

pub fn watermark_rect(layout: &UiLayout, watermark: &Watermark, aspect: f32) -> Area {
    let area = layout.area;
    let w = layout.w(watermark.width);
    let h = if aspect > 0.0 { w / aspect } else { w };
    Area {
        x: area.x + area.w * watermark.position.x as f32 - w * 0.5,
        y: area.y + area.h * watermark.position.y as f32 - h * 0.5,
        w,
        h,
    }
}

/// Vertical side tab centered on the left or right content edge.
pub fn side_tab_rect(layout: &UiLayout, tab: &SideTab, height: f32) -> Area {
    let area = layout.area;
    let w = layout.w(tab.width).max(1.0);
    let h = height.max(1.0);
    let x = match tab.side {
        Side::Left => area.x,
        Side::Right => area.x + area.w - w,
    };
    Area {
        x,
        y: area.y + (area.h - h) * 0.5,
        w,
        h,
    }
}

/// Close control around its anchor point; size comes from label/icon metrics.
pub fn close_button_rect(layout: &UiLayout, close: &CloseButton, width: f32) -> Area {
    let area = layout.area;
    let w = width.max(1.0);
    let h = layout.h(close.style.text.size).max(layout.h(28.0)) + layout.h(12.0);
    let cx = area.x + area.w * close.position.x as f32;
    let cy = area.y + area.h * close.position.y as f32;
    Area {
        x: cx - w * 0.5,
        y: cy - h * 0.5,
        w,
        h,
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RowLabelGeometry {
    pub baseline: f32,
    pub label_size: u16,
    pub value_size: u16,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SettingsGeometry {
    pub heading: Area,
    pub rows: Vec<Area>,
    pub labels: Vec<RowLabelGeometry>,
    pub hint: Area,
}

/// Geometry for a flat settings screen: heading at the top, hint at the bottom,
/// rows fitted between them with gaps. Rows shrink to fit so heading, rows and
/// hint never overlap at any aspect/scale.
#[allow(clippy::too_many_arguments)]
pub fn settings_geometry(
    area: Area,
    heading_size: f32,
    row_height: f32,
    row_gap: f32,
    count: usize,
    hint_size: f32,
    top_inset: f32,
    layout: &UiLayout,
) -> SettingsGeometry {
    let heading_h = layout.font_size(heading_size as f64) as f32 * 1.35;
    let hint_h = layout.font_size(hint_size as f64) as f32 * 1.35;
    let heading = Area {
        x: area.x,
        y: area.y + area.h * 0.045,
        w: area.w,
        h: heading_h,
    };
    let hint = Area {
        x: area.x,
        y: area.y + area.h - layout.h(10.0) - hint_h,
        w: area.w,
        h: hint_h,
    };
    let top = (heading.y + heading.h + layout.h(10.0)).max(heading.y + top_inset + layout.h(10.0));
    let bottom = (hint.y - layout.h(10.0)).max(top);
    let available = (bottom - top).max(1.0);
    let mut h = layout.h(row_height as f64);
    let mut gap = layout.h(row_gap as f64);
    let mut total = count as f32 * h + count.saturating_sub(1) as f32 * gap;
    if total > available {
        let k = (available / total).max(0.25);
        h *= k;
        gap *= k;
        total = count as f32 * h + count.saturating_sub(1) as f32 * gap;
    }
    let w = (area.w * 0.72).min(layout.w(820.0));
    let x = area.x + (area.w - w) * 0.5;
    let mut y = top + (available - total) * 0.5;
    let mut rows = Vec::with_capacity(count);
    for _ in 0..count {
        rows.push(Area { x, y, w, h });
        y += h + gap;
    }
    let labels = rows
        .iter()
        .map(|row| {
            let compact = row.h < layout.h(56.0);
            let label_size = if compact {
                layout.font_size(22.0).min((row.h * 0.40).max(10.0) as u16)
            } else {
                layout.font_size(22.0)
            };
            let value_size = if compact {
                layout.font_size(20.0).min((row.h * 0.34).max(9.0) as u16)
            } else {
                layout.font_size(20.0)
            };
            let pad_top = if compact {
                (row.h * 0.12).max(2.0)
            } else {
                layout.h(6.0)
            };
            RowLabelGeometry {
                baseline: row.y + pad_top + label_size as f32 * 0.8,
                label_size,
                value_size,
            }
        })
        .collect();
    SettingsGeometry {
        heading,
        rows,
        labels,
        hint,
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SliderGeometry {
    pub track: Area,
    pub fill: Area,
    pub knob: Area,
    pub knob_center: (f32, f32),
}

/// Knob picture for a slider state: drag uses the active picture, then hover,
/// then the usual knob; hover/focus uses the hover picture before the usual
/// knob. With `state_art` off (old Settings sliders) only the usual knob
/// picture is used, matching the pre-v4 Settings screen.
pub fn slider_knob_image(
    style: &SliderStyle,
    state_art: bool,
    active: bool,
    focused: bool,
) -> Option<&str> {
    if !state_art {
        return style.knob_image.as_deref();
    }
    if active {
        style
            .knob_active_image
            .as_deref()
            .or(style.knob_hover_image.as_deref())
            .or(style.knob_image.as_deref())
    } else if focused {
        style
            .knob_hover_image
            .as_deref()
            .or(style.knob_image.as_deref())
    } else {
        style.knob_image.as_deref()
    }
}

/// Fill picture for a slider: the Settings sliders only use it when
/// `state_art` is on; the Music tab and Jukebox always pass `true`.
pub fn slider_fill_image(style: &SliderStyle, state_art: bool) -> Option<&str> {
    state_art.then_some(style.fill_image.as_deref()).flatten()
}

pub fn slider_geometry(
    row: Area,
    style: &SliderStyle,
    fraction: f64,
    layout: &UiLayout,
) -> SliderGeometry {
    let f = fraction.clamp(0.0, 1.0) as f32;
    let pad = layout.w(18.0 + style.padding);
    let compact = row.h < layout.h(56.0);
    let track_h = if compact {
        layout.h(style.track_height).min((row.h * 0.10).max(2.0))
    } else {
        layout.h(style.track_height).max(1.0)
    };
    let bottom = if compact {
        row.h * 0.10
    } else {
        layout.h(20.0 + style.padding)
    };
    let track = Area {
        x: row.x + pad,
        y: row.y + row.h - bottom - track_h,
        w: (row.w - pad * 2.0).max(1.0),
        h: track_h,
    };
    let fill = Area {
        x: track.x,
        y: track.y,
        w: track.w * f,
        h: track.h,
    };
    let mut knob_size = layout.w((style.knob_size + style.padding * 2.0).max(1.0));
    if compact {
        knob_size = knob_size.min((row.h * 0.28).max(4.0));
    }
    let knob_center = (track.x + track.w * f, track.y + track.h * 0.5);
    let knob = Area {
        x: knob_center.0 - knob_size * 0.5,
        y: knob_center.1 - knob_size * 0.5,
        w: knob_size,
        h: knob_size,
    };
    SliderGeometry {
        track,
        fill,
        knob,
        knob_center,
    }
}

pub fn checkbox_switch_rect(row: Area, style: &CheckboxStyle, layout: &UiLayout) -> Area {
    Area {
        x: row.x + row.w - layout.w(18.0) - layout.w(style.width),
        y: row.y + (row.h - layout.h(style.height)) * 0.5,
        w: layout.w(style.width),
        h: layout.h(style.height),
    }
}

/// Tab rectangles in tab order. `widths` are measured label widths in pixels;
/// horizontal tabs flow left→right, vertical top→bottom, with `gap` theme units.
pub fn tab_bar_rects(
    area: Area,
    spec: &TabBarSpec,
    widths: &[f32],
    layout: &UiLayout,
) -> Vec<Area> {
    let pos = spec
        .position
        .unwrap_or(vn_core::theme::Point { x: 0.0, y: 0.0 });
    let start_x = area.x + area.w * pos.x as f32;
    let start_y = area.y + area.h * pos.y as f32;
    let pad = layout.w(16.0);
    let mut out = Vec::with_capacity(widths.len());
    match spec.orientation {
        TabOrientation::Horizontal => {
            let h = layout.h(spec.style.text.size * 1.8).max(layout.h(32.0));
            let gap = layout.w(spec.gap);
            let mut x = start_x;
            for w in widths {
                out.push(Area {
                    x,
                    y: start_y,
                    w: w + pad * 2.0,
                    h,
                });
                x += w + pad * 2.0 + gap;
            }
        }
        TabOrientation::Vertical => {
            let w = widths.iter().copied().fold(0.0_f32, f32::max) + pad * 2.0;
            let h = layout.h(spec.style.text.size * 1.6).max(layout.h(30.0));
            let gap = layout.h(spec.gap);
            let mut y = start_y;
            for _ in widths {
                out.push(Area {
                    x: start_x,
                    y,
                    w,
                    h,
                });
                y += h + gap;
            }
        }
    }
    out
}

/// Layout of a card's inner blocks: thumbnail, title, preview, time.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CardLayout {
    pub content: Area,
    pub thumb: Area,
    pub title: Area,
    pub preview: Area,
    pub time: Area,
}

pub fn card_layout(rect: Area, style: &CardStyle, layout: &UiLayout) -> CardLayout {
    let pad = layout.w(style.padding);
    let content = Area {
        x: rect.x + pad,
        y: rect.y + pad,
        w: (rect.w - pad * 2.0).max(1.0),
        h: (rect.h - pad * 2.0).max(1.0),
    };
    let thumb_w = layout.w(style.thumb.width).min(content.w);
    let thumb_h = layout.h(style.thumb.height).min(content.h);
    let title_h = layout.font_size(style.title_style.size) as f32 * 1.35;
    let preview_h = layout.font_size(style.preview_style.size) as f32 * 1.35;
    let time_h = layout.font_size(style.time_style.size) as f32 * 1.35;
    let thumb = Area {
        x: content.x,
        y: content.y,
        w: thumb_w,
        h: thumb_h,
    };
    let text_x = content.x
        + (if thumb_w + layout.w(8.0) < content.w {
            thumb_w + layout.w(8.0)
        } else {
            0.0
        });
    let text_w = (content.x + content.w - text_x).max(1.0);
    let title = Area {
        x: text_x,
        y: content.y,
        w: text_w,
        h: title_h.min(content.h),
    };
    let preview = Area {
        x: text_x,
        y: (title.y + title.h).min(content.y + content.h),
        w: text_w,
        h: preview_h.min(content.h),
    };
    let time = Area {
        x: text_x,
        y: (content.y + content.h - time_h).max(content.y),
        w: text_w,
        h: time_h.min(content.h),
    };
    CardLayout {
        content,
        thumb,
        title,
        preview,
        time,
    }
}

/// Source rectangle (in texture pixels) that fills `area` with "cover" fit.
/// Used to clip framed achievement icons to their thumbnail without changing
/// the unframed drawing of old projects.
pub fn cover_crop_source(
    tex_w: f32,
    tex_h: f32,
    area_w: f32,
    area_h: f32,
) -> Option<(f32, f32, f32, f32)> {
    if tex_w <= 0.0 || tex_h <= 0.0 || area_w <= 0.0 || area_h <= 0.0 {
        return None;
    }
    let fit = (area_w / tex_w).max(area_h / tex_h);
    let w = tex_w * fit;
    let h = tex_h * fit;
    let src_w = (tex_w * (area_w / w).min(1.0)).max(1.0);
    let src_h = (tex_h * (area_h / h).min(1.0)).max(1.0);
    Some(((tex_w - src_w) * 0.5, (tex_h - src_h) * 0.5, src_w, src_h))
}

/// Grid cell rects in row-major order inside `area`; gaps are theme units.
pub fn grid_rects(area: Area, grid: &GridSpec, count: usize, layout: &UiLayout) -> Vec<Area> {
    let cols = grid.columns.max(1) as usize;
    let rows = grid.rows.max(1) as usize;
    let gx = layout.w(grid.gap_x);
    let gy = layout.h(grid.gap_y);
    let cell_w = ((area.w - gx * (cols.saturating_sub(1) as f32)) / cols as f32).max(1.0);
    let cell_h = ((area.h - gy * (rows.saturating_sub(1) as f32)) / rows as f32).max(1.0);
    let grid_h = rows as f32 * cell_h + gy * (rows.saturating_sub(1) as f32);
    let start_x = area.x;
    let start_y = area.y + (area.h - grid_h) * 0.5;
    let mut out = Vec::with_capacity(count.min(cols * rows));
    for i in 0..count.min(cols * rows) {
        let col = i % cols;
        let row = i / cols;
        out.push(Area {
            x: start_x + col as f32 * (cell_w + gx),
            y: start_y + row as f32 * (cell_h + gy),
            w: cell_w,
            h: cell_h,
        });
    }
    out
}

/// Reflection band under a logo rect: capped height inside the band, full
/// logo width scaled proportionally when the requested height is smaller.
pub fn reflection_rect(logo: Area, reflection: &LogoReflection, layout: &UiLayout) -> Area {
    let wanted_h = layout.h(reflection.height).min(logo.h * 0.8);
    let gap = layout.h(reflection.gap);
    let aspect = if logo.h > 0.0 { logo.w / logo.h } else { 1.0 };
    let h = wanted_h.max(1.0);
    let w = (h * aspect).min(logo.w);
    Area {
        x: logo.x + (logo.w - w) * 0.5,
        y: logo.y + logo.h + gap,
        w,
        h,
    }
}

/// Holds values (e.g. old thumbnail textures or menus) retired during the
/// current frame and releases them only after the next frame is presented.
/// Motivated by the web GL `glBindTexture ... deleted texture` warning when a
/// texture still referenced by a queued draw call was dropped immediately.
#[derive(Debug, Default)]
pub struct DeferredDrop<T> {
    pending: Vec<T>,
}

impl<T> DeferredDrop<T> {
    pub fn new() -> Self {
        DeferredDrop {
            pending: Vec::new(),
        }
    }

    /// Queue a value to be dropped at the start of the next frame.
    pub fn retire(&mut self, value: T) {
        self.pending.push(value);
    }

    /// Queue several values to be dropped at the start of the next frame.
    pub fn retire_all(&mut self, values: impl IntoIterator<Item = T>) {
        self.pending.extend(values);
    }

    pub fn len(&self) -> usize {
        self.pending.len()
    }

    pub fn is_empty(&self) -> bool {
        self.pending.is_empty()
    }

    /// Start of a new frame: hand back everything retired last frame so the
    /// caller can drop it now that the previous draw batch has been presented.
    pub fn flush_next_frame(&mut self) -> Vec<T> {
        std::mem::take(&mut self.pending)
    }
}

/// Which save/load page element a point hits.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SavePageHit {
    PrevArrow,
    NextArrow,
    Tab(usize),
    Card(usize),
}

/// One geometry for the paged save/load screen: cards, page tabs and arrows.
/// Drawing, mouse hit-testing and keyboard focus all use these same rects.
#[derive(Clone, Debug, PartialEq)]
pub struct SavePagesGeometry {
    pub grid_area: Area,
    pub cards: Vec<Area>,
    pub prev_arrow: Area,
    pub next_arrow: Area,
    pub tabs: Vec<Area>,
}

fn area_contains(area: &Area, x: f32, y: f32) -> bool {
    x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h
}

pub fn save_pages_geometry(
    area: Area,
    layout: &UiLayout,
    columns: u32,
    rows: u32,
    grid: &GridSpec,
    page_count: usize,
    slots_on_page: usize,
) -> SavePagesGeometry {
    save_pages_geometry_with_positioning(
        area,
        layout,
        columns,
        rows,
        grid,
        page_count,
        slots_on_page,
        None,
        None,
    )
}

/// Paged save/load geometry with optional v3 anchored grid placement. The grid
/// block moves with `grid_positioning`; page arrows/tabs stay anchored, or end
/// at `above` when something stands under them.
#[allow(clippy::too_many_arguments)]
pub fn save_pages_geometry_with_positioning(
    area: Area,
    layout: &UiLayout,
    columns: u32,
    rows: u32,
    grid: &GridSpec,
    page_count: usize,
    slots_on_page: usize,
    positioning: Option<&vn_core::theme::Positioning>,
    above: Option<f32>,
) -> SavePagesGeometry {
    let grid_top = area.y + area.h * 0.16;
    let arrow_h = layout.h(40.0);
    let tabs_y = area.y + area.h - layout.h(96.0);
    let tabs_y = above.map_or(tabs_y, |above| tabs_y.min(above - arrow_h));
    let grid_bottom = (tabs_y - layout.h(12.0)).max(grid_top + 1.0);
    let grid_w = (area.w * 0.78).min(layout.w(920.0)).max(1.0);
    let grid_x = area.x + (area.w - grid_w) * 0.5;
    let grid_h = (grid_bottom - grid_top).max(1.0);
    let grid_area = if let Some(positioning) = positioning {
        crate::layout::placed_rect(layout, positioning, grid_w, grid_h)
    } else {
        Area {
            x: grid_x,
            y: grid_top,
            w: grid_w,
            h: grid_h,
        }
    };
    let cols = columns.max(1);
    let row_count = rows.max(1);
    let spec = GridSpec {
        columns: cols,
        rows: row_count,
        ..grid.clone()
    };
    let cell_count = (cols * row_count) as usize;
    let cells = grid_rects(grid_area, &spec, cell_count, layout);
    let cards = if slots_on_page <= 1 && !cells.is_empty() {
        let cell = cells[0];
        vec![Area {
            x: grid_area.x + (grid_area.w - cell.w) * 0.5,
            y: grid_area.y + (grid_area.h - cell.h) * 0.5,
            w: cell.w,
            h: cell.h,
        }]
    } else {
        grid_rects(grid_area, &spec, slots_on_page.min(cell_count), layout)
    };
    let arrow_w = layout.w(56.0);
    let gap = layout.w(8.0);
    let prev_arrow = Area {
        x: grid_x,
        y: tabs_y,
        w: arrow_w,
        h: arrow_h,
    };
    let next_arrow = Area {
        x: grid_x + grid_w - arrow_w,
        y: tabs_y,
        w: arrow_w,
        h: arrow_h,
    };
    let mut tabs = Vec::with_capacity(page_count);
    if page_count > 0 {
        let tab_x0 = prev_arrow.x + prev_arrow.w + gap;
        let tab_x1 = next_arrow.x - gap;
        let avail = (tab_x1 - tab_x0).max(1.0);
        let tgap = layout.w(6.0);
        let tab_w =
            ((avail - tgap * page_count.saturating_sub(1) as f32) / page_count as f32).max(1.0);
        for i in 0..page_count {
            tabs.push(Area {
                x: tab_x0 + i as f32 * (tab_w + tgap),
                y: tabs_y,
                w: tab_w,
                h: arrow_h,
            });
        }
    }
    SavePagesGeometry {
        grid_area,
        cards,
        prev_arrow,
        next_arrow,
        tabs,
    }
}

/// Hit-test a point against the paged save/load geometry. Sharing this with
/// the draw path guarantees what is painted is what reacts to the mouse.
pub fn save_pages_hit(geom: &SavePagesGeometry, x: f32, y: f32) -> Option<SavePageHit> {
    if area_contains(&geom.prev_arrow, x, y) {
        return Some(SavePageHit::PrevArrow);
    }
    if area_contains(&geom.next_arrow, x, y) {
        return Some(SavePageHit::NextArrow);
    }
    for (i, tab) in geom.tabs.iter().enumerate() {
        if area_contains(tab, x, y) {
            return Some(SavePageHit::Tab(i));
        }
    }
    for (i, card) in geom.cards.iter().enumerate() {
        if area_contains(card, x, y) {
            return Some(SavePageHit::Card(i));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::theme::{DecorationAnchor, Point, Scaling, Theme};

    fn layout(w: f32, h: f32, scaling: Scaling) -> UiLayout {
        let mut theme = Theme::default();
        theme.screen.scaling = scaling;
        UiLayout::new(&theme, w, h)
    }

    #[test]
    fn words_take_the_colour_of_their_state_then_the_usual_one() {
        use ButtonVisualState::{Disabled, Hover, Normal, Pressed};
        let mut theme = vn_core::theme::Theme::default();
        theme.menus.button.text.color = "#111111".into();
        for state in [Normal, Hover, Pressed, Disabled] {
            let button = &theme.menus.button;
            assert_eq!(button_text_color(button, state), "#111111");
            // The colour the values always had, whatever the button's words.
            assert_eq!(setting_value_color(&theme, state), "#b4cdfa");
            assert_eq!(state_text_color(button, state, "#222222"), "#222222");
        }
        theme.menus.slider.value_color = Some("#333333".into());
        theme.menus.button.text_colors.pressed = Some("#000000".into());
        theme.menus.button.text_colors.disabled = Some("#444444".into());
        let button = &theme.menus.button;
        assert_eq!(button_text_color(button, Hover), "#111111");
        assert_eq!(button_text_color(button, Pressed), "#000000");
        assert_eq!(button_text_color(button, Disabled), "#444444");
        assert_eq!(setting_value_color(&theme, Hover), "#333333");
        assert_eq!(setting_value_color(&theme, Pressed), "#000000");
        assert_eq!(state_text_color(button, Normal, "#222222"), "#222222");
        assert_eq!(state_text_color(button, Pressed, "#222222"), "#000000");
    }

    #[test]
    fn label_decoration_and_chrome_rects_at_16_9_and_4_3() {
        for (w, h) in [(1280.0, 720.0), (1024.0, 768.0)] {
            let lay = layout(w, h, Scaling::Stretch);
            let spec = TextSpec {
                align: Align::Right,
                width: 200.0,
                position: Point { x: 0.97, y: 0.97 },
                ..Default::default()
            };
            let text = text_spec_rect(&lay, &spec);
            assert!((text.x + text.w - w * 0.97).abs() < 1e-3);
            assert!((text.y - h * 0.97).abs() < 1e-3);
            assert!((text.w - 200.0 * (w / 1280.0)).abs() < 1e-3);

            let dec = Decoration {
                anchor: DecorationAnchor::BottomRight,
                position: Point { x: 1.0, y: 1.0 },
                width: 120.0,
                height: 80.0,
                ..Default::default()
            };
            let r = decoration_rect(&lay, &dec);
            assert!((r.x + r.w - w).abs() < 1e-3);
            assert!((r.y + r.h - h).abs() < 1e-3);

            let wm = Watermark {
                width: 320.0,
                position: Point { x: 0.5, y: 0.5 },
                ..Default::default()
            };
            let wr = watermark_rect(&lay, &wm, 2.0);
            assert!((wr.x + wr.w * 0.5 - w * 0.5).abs() < 1e-3);
            assert!((wr.y + wr.h * 0.5 - h * 0.5).abs() < 1e-3);
            assert!((wr.h - wr.w * 0.5).abs() < 1e-3);
        }
    }

    #[test]
    fn decoration_rect_anchors_the_rect_at_the_position_fraction() {
        for scaling in [Scaling::Native, Scaling::Stretch, Scaling::Fit] {
            for (w, h) in [(1280.0, 720.0), (1024.0, 768.0)] {
                let lay = layout(w, h, scaling);
                let area = lay.area;
                let anchors = [
                    (
                        DecorationAnchor::TopLeft,
                        Point { x: 0.0, y: 0.0 },
                        (0.0, 0.0),
                    ),
                    (
                        DecorationAnchor::TopCenter,
                        Point { x: 0.5, y: 0.0 },
                        (0.5, 0.0),
                    ),
                    (
                        DecorationAnchor::TopRight,
                        Point { x: 1.0, y: 0.0 },
                        (1.0, 0.0),
                    ),
                    (
                        DecorationAnchor::CenterLeft,
                        Point { x: 0.0, y: 0.5 },
                        (0.0, 0.5),
                    ),
                    (
                        DecorationAnchor::Center,
                        Point { x: 0.5, y: 0.5 },
                        (0.5, 0.5),
                    ),
                    (
                        DecorationAnchor::CenterRight,
                        Point { x: 1.0, y: 0.5 },
                        (1.0, 0.5),
                    ),
                    (
                        DecorationAnchor::BottomLeft,
                        Point { x: 0.0, y: 1.0 },
                        (0.0, 1.0),
                    ),
                    (
                        DecorationAnchor::BottomCenter,
                        Point { x: 0.5, y: 1.0 },
                        (0.5, 1.0),
                    ),
                    (
                        DecorationAnchor::BottomRight,
                        Point { x: 1.0, y: 1.0 },
                        (1.0, 1.0),
                    ),
                ];
                for (anchor, position, (fx, fy)) in anchors {
                    for (dw, dh) in [(100.0, 60.0), (240.0, 120.0)] {
                        let dec = Decoration {
                            anchor,
                            position,
                            width: dw,
                            height: dh,
                            ..Default::default()
                        };
                        let r = decoration_rect(&lay, &dec);
                        let pw = lay.w(dw);
                        let ph = lay.h(dh);
                        let px = area.x + area.w * position.x as f32;
                        let py = area.y + area.h * position.y as f32;
                        let expected = Area {
                            x: px - pw * fx,
                            y: py - ph * fy,
                            w: pw,
                            h: ph,
                        };
                        assert!(
                            (r.x - expected.x).abs() < 0.01
                                && (r.y - expected.y).abs() < 0.01
                                && (r.w - expected.w).abs() < 0.01
                                && (r.h - expected.h).abs() < 0.01,
                            "anchor {anchor:?} pos {:?} {dw}x{dh} {scaling:?} {w}x{h}: got {r:?}, expected {expected:?}",
                            position
                        );
                        assert!(r.x >= area.x - 0.01 && r.y >= area.y - 0.01);
                        assert!(r.x + r.w <= area.x + area.w + 0.01);
                        assert!(r.y + r.h <= area.y + area.h + 0.01);
                    }
                }
                // Interior fractions move the rect across the whole screen, not by pixels.
                for anchor in [
                    DecorationAnchor::TopLeft,
                    DecorationAnchor::TopCenter,
                    DecorationAnchor::TopRight,
                    DecorationAnchor::CenterLeft,
                    DecorationAnchor::Center,
                    DecorationAnchor::CenterRight,
                    DecorationAnchor::BottomLeft,
                    DecorationAnchor::BottomCenter,
                    DecorationAnchor::BottomRight,
                ] {
                    for (px, py) in [(0.25, 0.25), (0.5, 0.5), (0.75, 0.75)] {
                        let dec = Decoration {
                            anchor,
                            position: Point { x: px, y: py },
                            width: 100.0,
                            height: 60.0,
                            ..Default::default()
                        };
                        let r = decoration_rect(&lay, &dec);
                        assert!(
                            r.x >= area.x - 0.01
                                && r.y >= area.y - 0.01
                                && r.x + r.w <= area.x + area.w + 0.01
                                && r.y + r.h <= area.y + area.h + 0.01,
                            "anchor {anchor:?} pos {px},{py} left the screen: {r:?} in {area:?}"
                        );
                        let center_anchor = Decoration {
                            anchor: DecorationAnchor::Center,
                            ..dec
                        };
                        let c = decoration_rect(&lay, &center_anchor);
                        assert!((c.x + c.w * 0.5 - (area.x + area.w * px as f32)).abs() < 0.01);
                        assert!((c.y + c.h * 0.5 - (area.y + area.h * py as f32)).abs() < 0.01);
                    }
                }
            }
        }
    }

    #[test]
    fn decoration_without_position_defaults_to_centre_anchor() {
        let decoration: Decoration =
            serde_json::from_str(r##"{"color":"#ffffff","width":100,"height":60}"##).unwrap();
        assert_eq!(decoration.anchor, DecorationAnchor::Center);
        assert_eq!(decoration.position, Point { x: 0.5, y: 0.5 });
        for scaling in [Scaling::Native, Scaling::Stretch, Scaling::Fit] {
            let lay = layout(1024.0, 768.0, scaling);
            let r = decoration_rect(&lay, &decoration);
            assert!((r.x + r.w * 0.5 - (lay.area.x + lay.area.w * 0.5)).abs() < 0.01);
            assert!((r.y + r.h * 0.5 - (lay.area.y + lay.area.h * 0.5)).abs() < 0.01);
            assert!(r.x >= lay.area.x && r.x + r.w <= lay.area.x + lay.area.w);
            assert!(r.y >= lay.area.y && r.y + r.h <= lay.area.y + lay.area.h);
        }
    }

    #[test]
    fn disabled_buttons_are_never_focused_and_tab_order_skips_them() {
        let enabled = [true, false, true, false, true];
        assert_eq!(focus_next(&enabled, 0, true), Some(2));
        assert_eq!(focus_next(&enabled, 2, true), Some(4));
        assert_eq!(focus_next(&enabled, 4, true), Some(0));
        assert_eq!(focus_next(&enabled, 0, false), Some(4));
        assert_eq!(focus_next(&enabled, 2, false), Some(0));
        assert_eq!(focus_next(&[false, false], 0, true), None);
        // Tabs follow the same forward/backward order, horizontal or vertical.
        assert_eq!(tab_focus_next(&enabled, 0, true), Some(2));
        assert_eq!(tab_focus_next(&enabled, 4, false), Some(2));
        assert_eq!(
            button_visual_state(false, true, true),
            ButtonVisualState::Disabled
        );
        assert_eq!(
            button_visual_state(true, true, false),
            ButtonVisualState::Hover
        );
    }

    #[test]
    fn slider_checkbox_grid_and_card_geometry_is_shared_and_scales() {
        for (w, h) in [(1280.0, 720.0), (1024.0, 768.0)] {
            let lay = layout(w, h, Scaling::Stretch);
            let row = Area {
                x: 0.0,
                y: 0.0,
                w,
                h: 52.0,
            };
            let slider = SliderStyle::default();
            let g = slider_geometry(row, &slider, 0.25, &lay);
            assert!((g.knob_center.0 - (g.track.x + g.track.w * 0.25)).abs() < 1e-3);
            assert!((g.fill.w - g.track.w * 0.25).abs() < 1e-3);
            let cb = CheckboxStyle::default();
            let sw = checkbox_switch_rect(row, &cb, &lay);
            assert!((sw.x + sw.w - (w - 18.0 * (w / 1280.0))).abs() < 1e-3);

            let grid = GridSpec {
                columns: 2,
                rows: 3,
                gap_x: 12.0,
                gap_y: 12.0,
            };
            let cells = grid_rects(
                Area {
                    x: 0.0,
                    y: 0.0,
                    w,
                    h,
                },
                &grid,
                6,
                &lay,
            );
            assert_eq!(cells.len(), 6);
            assert!((cells[1].x - (cells[0].x + cells[0].w + 12.0 * (w / 1280.0))).abs() < 1e-3);
            assert!((cells[2].y - (cells[0].y + cells[0].h + 12.0 * (h / 720.0))).abs() < 1e-3);
            let card = CardStyle::default();
            let c = card_layout(cells[0], &card, &lay);
            assert!(c.thumb.x >= c.content.x && c.thumb.y >= c.content.y);
            assert!(c.title.x >= c.content.x);
        }
    }
    #[test]
    fn tab_bar_geometry_is_horizontal_and_vertical_and_focus_skips_disabled() {
        use vn_core::theme::ButtonStyle;
        for (w, h) in [(1280.0, 720.0), (1024.0, 768.0)] {
            let lay = layout(w, h, Scaling::Stretch);
            let area = Area {
                x: 0.0,
                y: 0.0,
                w,
                h,
            };
            let mut spec = TabBarSpec {
                style: ButtonStyle {
                    variant: vn_core::theme::ButtonVariant::Text,
                    ..ButtonStyle::default()
                },
                gap: 10.0,
                ..TabBarSpec::default()
            };
            let hrects = tab_bar_rects(area, &spec, &[80.0, 60.0], &lay);
            assert_eq!(hrects.len(), 2);
            assert!(hrects[1].x >= hrects[0].x + hrects[0].w);
            assert!((hrects[1].y - hrects[0].y).abs() < 1e-4);
            spec.orientation = TabOrientation::Vertical;
            let vrects = tab_bar_rects(area, &spec, &[80.0, 60.0], &lay);
            assert!(vrects[1].y >= vrects[0].y + vrects[0].h);
            assert!((vrects[1].x - vrects[0].x).abs() < 1e-4);
        }
        let enabled = [true, false, true];
        assert_eq!(tab_focus_next(&enabled, 0, true), Some(2));
        assert_eq!(tab_focus_next(&enabled, 2, true), Some(0));
        assert_eq!(tab_focus_next(&enabled, 2, false), Some(0));
    }
    #[test]
    fn settings_heading_rows_and_hint_never_overlap_at_16_9_and_4_3() {
        for (w, h) in [(1280.0, 720.0), (1024.0, 768.0)] {
            for scale in [1.0_f64, 1.25, 1.5] {
                let lay = layout(w, h, Scaling::Stretch);
                let g = settings_geometry(
                    Area {
                        x: 0.0,
                        y: 0.0,
                        w,
                        h,
                    },
                    (34.0 * scale) as f32,
                    52.0,
                    10.0,
                    8,
                    (18.0 * scale) as f32,
                    0.0,
                    &lay,
                );
                assert_eq!(g.rows.len(), 8);
                // Menus keep theme sizes; scaling heading/hint emulates larger
                // theme font sizes (text_scale itself only affects story text).
                let heading_size = (34.0 * scale) as f32;
                let hint_size = (18.0 * scale) as f32;
                let heading_baseline = g.heading.y + heading_size;
                let hint_baseline = g.hint.y + hint_size;
                assert!(heading_baseline - heading_size * 0.8 >= g.heading.y);
                assert!(heading_baseline <= g.heading.y + g.heading.h);
                assert!(hint_baseline - hint_size * 0.8 >= g.hint.y);
                assert!(hint_baseline <= g.hint.y + g.hint.h);
                for (i, row) in g.rows.iter().enumerate() {
                    assert!(
                        row.y >= g.heading.y + g.heading.h
                            || row.x + row.w <= g.heading.x
                            || row.x >= g.heading.x + g.heading.w,
                        "row {i} overlaps heading at {w}x{h} scale {scale}"
                    );
                    assert!(
                        row.y + row.h <= g.hint.y + 1e-3,
                        "row {i} overlaps hint at {w}x{h} scale {scale}"
                    );
                    if i > 0 {
                        assert!(row.y >= g.rows[i - 1].y + g.rows[i - 1].h, "rows overlap");
                    }
                    assert!(row.y >= 0.0 && row.y + row.h <= h);
                }
            }
        }
    }
    #[test]
    fn button_pointer_state_machine_covers_hover_press_release_cancel() {
        // hover only
        let s = step_button_pointer(true, true, false, false, false, false);
        assert_eq!(s.visual, ButtonVisualState::Hover);
        assert!(!s.activate && !s.armed);
        // press inside -> pressed while held
        let s = step_button_pointer(true, true, true, true, false, false);
        assert_eq!(s.visual, ButtonVisualState::Pressed);
        assert!(s.armed && !s.activate);
        let s = step_button_pointer(true, true, true, false, false, true);
        assert_eq!(s.visual, ButtonVisualState::Pressed);
        assert!(s.armed);
        // release inside -> activate
        let s = step_button_pointer(true, true, false, false, true, true);
        assert!(s.activate && !s.armed);
        assert_eq!(s.visual, ButtonVisualState::Hover);
        // release outside -> cancel
        let s = step_button_pointer(true, false, false, false, true, true);
        assert!(!s.activate && !s.armed);
        // move off while held cancels
        let s = step_button_pointer(true, false, true, false, false, true);
        assert!(!s.armed);
        assert_eq!(s.visual, ButtonVisualState::Normal);
        // re-entering while still held does not re-arm
        let s = step_button_pointer(true, true, true, false, false, false);
        assert!(!s.armed && !s.activate);
        assert_eq!(s.visual, ButtonVisualState::Hover);
        // disabled ignores press/release
        let s = step_button_pointer(false, true, true, true, false, false);
        assert_eq!(s.visual, ButtonVisualState::Disabled);
        assert!(!s.armed && !s.activate);
    }

    #[test]
    fn settings_labels_tracks_knobs_and_rows_never_overlap() {
        use vn_core::theme::SliderStyle;
        let lay = layout(1280.0, 720.0, Scaling::Stretch);
        let g = settings_geometry(
            Area {
                x: 0.0,
                y: 0.0,
                w: 1280.0,
                h: 720.0,
            },
            34.0,
            64.0,
            10.0,
            12,
            18.0,
            112.0,
            &lay,
        );
        assert_eq!(g.rows.len(), 12);
        let style = SliderStyle::default();
        for (i, (row, label)) in g.rows.iter().zip(&g.labels).enumerate() {
            let top = label.baseline - label.label_size as f32 * 0.8;
            let bottom = label.baseline + label.label_size as f32 * 0.2;
            assert!(top >= row.y, "label {i} above row: {top} < {}", row.y);
            let sl = slider_geometry(*row, &style, 0.0, &lay);
            assert!(
                bottom <= sl.track.y,
                "label {i} overlaps track: {bottom} > {}",
                sl.track.y
            );
            assert!(
                sl.knob.y >= bottom,
                "label {i} overlaps knob: {} < {bottom}",
                sl.knob.y
            );
            assert!(
                sl.track.y + sl.track.h <= row.y + row.h + 1e-3,
                "track {i} outside row"
            );
            assert!(
                sl.knob.y + sl.knob.h <= row.y + row.h + 1e-3,
                "knob {i} outside row"
            );
        }
    }
    #[test]
    fn save_pages_geometry_has_no_overlaps_and_draw_equals_hit_test() {
        let lay = layout(1280.0, 720.0, Scaling::Stretch);
        let grid = GridSpec::default();
        let area = lay.area;
        let geom = save_pages_geometry(area, &lay, 2, 3, &grid, 12, 6);
        assert_eq!(geom.cards.len(), 6);
        assert_eq!(geom.tabs.len(), 12);
        let overlaps = |a: &Area, b: &Area| {
            a.x < b.x + b.w - 1e-3
                && b.x < a.x + a.w - 1e-3
                && a.y < b.y + b.h - 1e-3
                && b.y < a.y + a.h - 1e-3
        };
        // Cards never overlap each other.
        for i in 0..geom.cards.len() {
            for j in i + 1..geom.cards.len() {
                assert!(!overlaps(&geom.cards[i], &geom.cards[j]), "cards {i},{j}");
            }
        }
        // Tabs never overlap each other or the arrows.
        for i in 0..geom.tabs.len() {
            assert!(!overlaps(&geom.tabs[i], &geom.prev_arrow), "tab {i}/prev");
            assert!(!overlaps(&geom.tabs[i], &geom.next_arrow), "tab {i}/next");
            for j in i + 1..geom.tabs.len() {
                assert!(!overlaps(&geom.tabs[i], &geom.tabs[j]), "tabs {i},{j}");
            }
        }
        assert!(!overlaps(&geom.prev_arrow, &geom.next_arrow));
        // Every drawn rect's center hit-tests to itself (draw == hit-test).
        for (i, card) in geom.cards.iter().enumerate() {
            let hit = save_pages_hit(&geom, card.x + card.w * 0.5, card.y + card.h * 0.5);
            assert_eq!(hit, Some(SavePageHit::Card(i)));
            assert!(card.x >= area.x && card.x + card.w <= area.x + area.w + 1e-3);
            assert!(card.y >= area.y && card.y + card.h <= area.y + area.h + 1e-3);
        }
        for (i, tab) in geom.tabs.iter().enumerate() {
            assert_eq!(
                save_pages_hit(&geom, tab.x + tab.w * 0.5, tab.y + tab.h * 0.5),
                Some(SavePageHit::Tab(i))
            );
        }
        for arrow in [&geom.prev_arrow, &geom.next_arrow] {
            assert!(
                save_pages_hit(&geom, arrow.x + arrow.w * 0.5, arrow.y + arrow.h * 0.5).is_some()
            );
        }
        // A/Q single-card page stays centered, inside the same grid area, and hit-tests.
        let single = save_pages_geometry(area, &lay, 2, 3, &grid, 12, 1);
        assert_eq!(single.cards.len(), 1);
        let card = single.cards[0];
        let center_x = card.x + card.w * 0.5;
        let center_y = card.y + card.h * 0.5;
        assert!((center_x - (single.grid_area.x + single.grid_area.w * 0.5)).abs() < 1e-3);
        assert!((center_y - (single.grid_area.y + single.grid_area.h * 0.5)).abs() < 1e-3);
        assert_eq!(
            save_pages_hit(&single, center_x, center_y),
            Some(SavePageHit::Card(0))
        );
        // Off-geometry point hits nothing.
        assert_eq!(save_pages_hit(&geom, -10.0, -10.0), None);
    }
    #[test]
    fn deferred_drop_keeps_values_until_the_next_frame() {
        let mut retired: DeferredDrop<&'static str> = DeferredDrop::new();
        assert!(retired.is_empty());
        retired.retire("texture-a");
        retired.retire_all(["texture-b", "texture-c"]);
        // During the same frame the retired values are still held.
        assert_eq!(retired.len(), 3);
        // The next frame flushes exactly those values for dropping.
        assert_eq!(
            retired.flush_next_frame(),
            vec!["texture-a", "texture-b", "texture-c"]
        );
        assert!(retired.is_empty());
        // Flushing again is empty; new retirements stay until the next flush.
        assert!(retired.flush_next_frame().is_empty());
        retired.retire("texture-d");
        assert_eq!(retired.len(), 1);
        assert_eq!(retired.flush_next_frame(), vec!["texture-d"]);
    }
    #[test]
    fn slider_knob_image_prefers_active_then_hover_then_usual() {
        let mut style = SliderStyle::default();
        assert_eq!(slider_fill_image(&style, true), None);
        style.fill_image = Some("fill".into());
        assert_eq!(slider_fill_image(&style, true), Some("fill"));
        assert_eq!(slider_fill_image(&style, false), None);
        assert_eq!(slider_knob_image(&style, true, false, false), None);
        style.knob_image = Some("usual".into());
        assert_eq!(slider_knob_image(&style, true, false, false), Some("usual"));
        assert_eq!(slider_knob_image(&style, false, true, true), Some("usual"));
        style.knob_hover_image = Some("hover".into());
        assert_eq!(slider_knob_image(&style, true, false, true), Some("hover"));
        assert_eq!(slider_knob_image(&style, true, true, false), Some("hover"));
        assert_eq!(slider_knob_image(&style, false, false, true), Some("usual"));
        style.knob_active_image = Some("active".into());
        assert_eq!(slider_knob_image(&style, true, true, false), Some("active"));
        assert_eq!(slider_knob_image(&style, true, false, true), Some("hover"));
        style.knob_hover_image = None;
        style.knob_image = None;
        assert_eq!(slider_knob_image(&style, true, true, false), Some("active"));
        assert_eq!(slider_knob_image(&style, true, false, true), None);
        assert_eq!(slider_knob_image(&style, false, true, false), None);
    }
    #[test]
    fn cover_crop_source_crops_a_square_icon_to_a_wide_thumbnail() {
        let (x, y, w, h) = cover_crop_source(256.0, 256.0, 160.0, 90.0).unwrap();
        assert!((w - 256.0).abs() < 0.001);
        assert!((h - 144.0).abs() < 0.001);
        assert!((x).abs() < 0.001);
        assert!((y - 56.0).abs() < 0.001);
        // An already matching aspect ratio uses the whole source.
        let (_, _, w, h) = cover_crop_source(160.0, 90.0, 160.0, 90.0).unwrap();
        assert!((w - 160.0).abs() < 0.001 && (h - 90.0).abs() < 0.001);
        assert!(cover_crop_source(0.0, 10.0, 100.0, 100.0).is_none());
    }

    #[test]
    fn a_resting_pointer_leaves_the_selection_to_the_keys() {
        // Lies on a button before any key: it selects.
        assert!(!keys_lead(false, false, false));
        // An arrow takes over, and keeps it while the mouse lies still.
        assert!(keys_lead(false, true, false));
        assert!(keys_lead(true, false, false));
        // The mouse moves, clicks or scrolls: it leads again.
        assert!(!keys_lead(true, false, true));
        assert!(!keys_lead(false, true, true));
    }
}
