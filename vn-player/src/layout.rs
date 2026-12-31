//! Dialogue-box layout maths, kept free of macroquad so it is unit-testable.

/// Dialogue text size in pixels.
pub const TEXT_SIZE: u16 = 30;
/// Outer margin of the dialogue box in pixels.
pub const BOX_MARGIN: f32 = 24.0;
/// Horizontal padding inside the dialogue box in pixels.
pub const TEXT_LEFT_PAD: f32 = 24.0;
/// Height of the dialogue box in pixels.
pub const BOX_HEIGHT: f32 = 250.0;
/// Height of one text line (and the speaker-name line) in pixels.
pub const LINE_HEIGHT: f32 = 40.0;
/// Padding above the speaker/text in pixels.
pub const TEXT_TOP_PAD: f32 = 20.0;
/// Padding below the last text line in pixels (room for descenders and the
/// "more" marker).
pub const BOX_BOTTOM_PAD: f32 = 20.0;
/// Height of the always-visible quick-menu strip along the bottom of the box.
pub const QUICK_MENU_HEIGHT: f32 = 38.0;

/// Width available for dialogue text in a window `screen_width` px wide.
pub fn dialogue_width(screen_width: f32) -> f32 {
    screen_width - BOX_MARGIN * 2.0 - TEXT_LEFT_PAD * 2.0
}

/// How many text lines fit in the box, given whether a speaker-name line is
/// drawn above the text. The speaker line occupies its own [`LINE_HEIGHT`], so
/// a named line fits one fewer text line than narration.
pub fn text_max_lines(speaker: bool) -> usize {
    let reserved =
        TEXT_TOP_PAD + BOX_BOTTOM_PAD + QUICK_MENU_HEIGHT + if speaker { LINE_HEIGHT } else { 0.0 };
    (((BOX_HEIGHT - reserved) / LINE_HEIGHT).floor()).max(1.0) as usize
}

/// Greedy word wrap: breaks at spaces for Latin/Cyrillic and hard-breaks CJK
/// (which has no spaces). macroquad has no built-in wrapping. `measure` returns
/// the rendered width of a trial string.
pub fn wrap_with(text: &str, max_width: f32, mut measure: impl FnMut(&str) -> f32) -> Vec<String> {
    let mut lines = Vec::new();
    let mut current = String::new();
    for character in text.chars() {
        if character == '\n' {
            lines.push(std::mem::take(&mut current));
            continue;
        }
        let mut trial = current.clone();
        trial.push(character);
        if measure(&trial) <= max_width || current.is_empty() {
            current = trial;
        } else if let Some(position) = current.rfind(' ') {
            lines.push(current[..position].to_string());
            current = current[position + 1..].to_string();
            current.push(character);
        } else {
            lines.push(std::mem::take(&mut current));
            current.push(character);
        }
    }
    if !current.trim().is_empty() {
        lines.push(current);
    }
    if lines.is_empty() {
        lines.push(String::new());
    }
    lines
}

/// Wrap `text` and split it into pages of at most `max_lines` lines, so no text
/// is ever cut off.
pub fn paginate_with(
    text: &str,
    max_width: f32,
    max_lines: usize,
    measure: impl FnMut(&str) -> f32,
) -> Vec<String> {
    let lines = wrap_with(text, max_width, measure);
    lines
        .chunks(max_lines.max(1))
        .map(|chunk| chunk.join("\n"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn narration_fits_four_lines() {
        assert_eq!(text_max_lines(false), 4);
    }

    #[test]
    fn named_speaker_costs_one_line() {
        assert_eq!(text_max_lines(true), 3);
    }

    #[test]
    fn last_line_stays_above_the_bottom_pad() {
        for speaker in [false, true] {
            let lines = text_max_lines(speaker) as f32;
            let first_baseline =
                TEXT_TOP_PAD + LINE_HEIGHT + if speaker { LINE_HEIGHT } else { 0.0 };
            let last_baseline = first_baseline + (lines - 1.0) * LINE_HEIGHT;
            assert!(
                last_baseline <= BOX_HEIGHT - BOX_BOTTOM_PAD - QUICK_MENU_HEIGHT,
                "speaker={speaker}: last baseline {last_baseline} below the text area"
            );
        }
    }
}

// ---------------------------------------------------------------------------
// Theme-aware layout
// ---------------------------------------------------------------------------

use vn_core::theme::{Anchor, DecorationAnchor, QuickMode, Scaling, Side, Theme};

/// A rectangle in screen pixels (macroquad-free).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// Maps theme units to screen pixels for one window size.
///
/// * `native` (default): 1 theme unit = 1 real pixel, full window, like the
///   pre-theme player.
/// * `stretch`: theme units are base-resolution pixels, scaled by the window.
/// * `fit`: like stretch, uniformly, centred with letterbox bars.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct UiLayout {
    pub window_w: f32,
    pub window_h: f32,
    /// The letterboxed content area (`fit`); the whole window otherwise.
    pub area: Area,
    pub scale_x: f32,
    pub scale_y: f32,
    /// Uniform scale for font sizes and other "keep proportions" values.
    pub font_scale: f32,
}

impl UiLayout {
    pub fn new(theme: &Theme, window_w: f32, window_h: f32) -> Self {
        let base_w = theme.screen.base_width.max(1) as f32;
        let base_h = theme.screen.base_height.max(1) as f32;
        let (scale_x, scale_y, area) = match theme.screen.scaling {
            Scaling::Native => (
                1.0,
                1.0,
                Area {
                    x: 0.0,
                    y: 0.0,
                    w: window_w,
                    h: window_h,
                },
            ),
            Scaling::Stretch => (
                window_w / base_w,
                window_h / base_h,
                Area {
                    x: 0.0,
                    y: 0.0,
                    w: window_w,
                    h: window_h,
                },
            ),
            Scaling::Fit => {
                let scale = (window_w / base_w).min(window_h / base_h);
                let w = base_w * scale;
                let h = base_h * scale;
                (
                    scale,
                    scale,
                    Area {
                        x: (window_w - w) * 0.5,
                        y: (window_h - h) * 0.5,
                        w,
                        h,
                    },
                )
            }
        };
        UiLayout {
            window_w,
            window_h,
            area,
            scale_x,
            scale_y,
            font_scale: scale_x.min(scale_y),
        }
    }

    /// Font-only scaling for story text (text_scale); menus keep 1.0.
    pub fn scaled(mut self, factor: f32) -> Self {
        self.font_scale *= factor.clamp(1.0, 1.5);
        self
    }

    /// Horizontal theme units -> px.
    pub fn x(&self, value: f64) -> f32 {
        self.area.x + value as f32 * self.scale_x
    }

    /// Vertical theme units -> px (relative to the top of the content area).
    pub fn y(&self, value: f64) -> f32 {
        self.area.y + value as f32 * self.scale_y
    }

    /// Horizontal length in px.
    pub fn w(&self, value: f64) -> f32 {
        value as f32 * self.scale_x
    }

    /// Vertical length in px.
    pub fn h(&self, value: f64) -> f32 {
        value as f32 * self.scale_y
    }

    /// Font size in px, clamped to a drawable `u16` (never zero).
    pub fn font_size(&self, value: f64) -> u16 {
        (value as f32 * self.font_scale)
            .round()
            .clamp(1.0, u16::MAX as f32) as u16
    }

    /// Line height for a text style: scaled font size plus scaled line spacing.
    pub fn line_height(&self, size: f64, line_spacing: f64) -> f32 {
        self.font_size(size) as f32 + self.h(line_spacing)
    }
}

/// Place a `w × h` pixel rectangle by a v3 `Positioning` anchor + offset.
/// `offset` is in theme units (scaled by `layout.w/h`), the anchor is a point
/// on the content area; the result is clamped so the element stays on screen.
pub fn placed_rect(
    layout: &UiLayout,
    positioning: &vn_core::theme::Positioning,
    w: f32,
    h: f32,
) -> Area {
    let area = layout.area;
    let (fx, fy) = match positioning.anchor {
        DecorationAnchor::TopLeft => (0.0, 0.0),
        DecorationAnchor::TopCenter => (0.5, 0.0),
        DecorationAnchor::TopRight => (1.0, 0.0),
        DecorationAnchor::CenterLeft => (0.0, 0.5),
        DecorationAnchor::Center => (0.5, 0.5),
        DecorationAnchor::CenterRight => (1.0, 0.5),
        DecorationAnchor::BottomLeft => (0.0, 1.0),
        DecorationAnchor::BottomCenter => (0.5, 1.0),
        DecorationAnchor::BottomRight => (1.0, 1.0),
    };
    let px = area.x + area.w * fx + layout.w(positioning.offset.x);
    let py = area.y + area.h * fy + layout.h(positioning.offset.y);
    let mut x = px - w * fx;
    let mut y = py - h * fy;
    x = if w >= area.w {
        area.x
    } else {
        x.clamp(area.x, area.x + area.w - w)
    };
    y = if h >= area.h {
        area.y
    } else {
        y.clamp(area.y, area.y + area.h - h)
    };
    Area { x, y, w, h }
}

/// Geometry of the dialogue box and its text area for the current theme/window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DialogueGeometry {
    pub box_rect: Area,
    pub inner_x: f32,
    pub inner_y: f32,
    pub inner_w: f32,
    pub inner_h: f32,
    pub line_height: f32,
    pub name_line_height: f32,
    pub max_lines: usize,
}

impl DialogueGeometry {
    pub fn new(theme: &Theme, layout: &UiLayout, speaker: bool) -> Self {
        let box_style = &theme.dialogue.r#box;
        let box_layout = &box_style.layout;
        let area = layout.area;
        let (box_x, box_y, box_w, box_h) = if let Some(positioning) = &box_style.positioning {
            // v3 anchored placement: legacy margins/anchor/align/bottom are
            // ignored; width/height stay in box.layout.
            let box_w = box_layout
                .width
                .map(|width| layout.w(width).min(area.w.max(1.0)))
                .unwrap_or(area.w.max(1.0));
            let box_h = layout.h(box_layout.height).min(area.h.max(1.0));
            let rect = placed_rect(layout, positioning, box_w, box_h);
            (rect.x, rect.y, rect.w, rect.h)
        } else {
            let margin_left = layout.w(box_layout.margin_left);
            let margin_right = layout.w(box_layout.margin_right);
            let available_w = (area.w - margin_left - margin_right).max(1.0);
            let box_w = match box_layout.width {
                Some(width) => layout.w(width).min(available_w),
                None => available_w,
            };
            let box_x = match box_layout.align {
                vn_core::theme::Align::Left => area.x + margin_left,
                vn_core::theme::Align::Right => area.x + area.w - margin_right - box_w,
                vn_core::theme::Align::Center => area.x + margin_left + (available_w - box_w) * 0.5,
            };
            let box_h = layout.h(box_layout.height).min(area.h.max(1.0));
            let box_y = match box_layout.anchor {
                Anchor::Bottom => area.y + area.h - layout.h(box_layout.bottom) - box_h,
                Anchor::Center => area.y + (area.h - box_h) * 0.5,
            };
            // Never let a theme place the box outside the visible (letterboxed) area.
            let box_x = box_x.clamp(area.x, (area.x + area.w - box_w).max(area.x));
            let box_y = box_y.clamp(area.y, (area.y + area.h - box_h).max(area.y));
            (box_x, box_y, box_w, box_h)
        };
        let padding = &box_style.padding;
        let inner_x = box_x + layout.w(padding.left);
        let inner_y = box_y + layout.h(padding.top);
        let inner_w = (box_w - layout.w(padding.left + padding.right)).max(1.0);
        // The box-bottom quick menu lives in the bottom padding. Reserve at
        // least its height even for themes with a smaller padding, so text and
        // the strip cannot overlap.
        let quick_reserve = match theme.quick_bar.position {
            vn_core::theme::QuickPosition::BoxBottom
                if theme.quick_bar.enabled && theme.quick_bar.mode == QuickMode::Inline =>
            {
                layout.h(QUICK_MENU_HEIGHT as f64) + layout.h(8.0)
            }
            _ => 0.0,
        };
        let bottom_pad = layout.h(padding.bottom).max(quick_reserve);
        let inner_h = (box_h - layout.h(padding.top) - bottom_pad).max(1.0);

        let line_height = layout
            .line_height(theme.dialogue.text.size, theme.dialogue.text.line_spacing)
            .max(1.0);
        let name_line_height = if speaker {
            // Reserve at least one full dialogue line so a long line never
            // overlaps the name and the default matches the pre-theme box.
            layout
                .line_height(
                    theme.dialogue.name.text.size,
                    theme.dialogue.name.text.line_spacing,
                )
                .max(line_height)
        } else {
            0.0
        };
        let max_lines = (((inner_h - name_line_height) / line_height).floor() as usize).max(1);

        DialogueGeometry {
            box_rect: Area {
                x: box_x,
                y: box_y,
                w: box_w,
                h: box_h,
            },
            inner_x,
            inner_y,
            inner_w,
            inner_h,
            line_height,
            name_line_height,
            max_lines,
        }
    }

    /// Baseline of the first text line. Shared by drawing and the editor's text
    /// overlay metrics.
    pub fn first_text_baseline(&self, speaker: bool, name_size: f32, text_size: f32) -> f32 {
        self.inner_y
            + if speaker {
                name_size + self.line_height
            } else {
                text_size
            }
    }

    /// Box geometry with theme `text_scale`: only the dialogue text line
    /// height scales; the speaker name line keeps theme sizes, so a large
    /// scale still leaves room for at least two text lines.
    pub fn with_text_scale(
        theme: &Theme,
        layout: &UiLayout,
        speaker: bool,
        text_scale: f64,
    ) -> Self {
        let mut g = DialogueGeometry::new(theme, layout, speaker);
        let scaled = layout.scaled(text_scale as f32);
        g.line_height = scaled
            .line_height(theme.dialogue.text.size, theme.dialogue.text.line_spacing)
            .max(1.0);
        g.name_line_height = if speaker {
            layout
                .line_height(
                    theme.dialogue.name.text.size,
                    theme.dialogue.name.text.line_spacing,
                )
                .max(1.0)
        } else {
            0.0
        };
        g.max_lines = (((g.inner_h - g.name_line_height) / g.line_height).floor() as usize).max(1);
        g
    }
}

/// The buttons the quick menu shows, in their order.
pub(crate) fn quick_buttons(theme: &Theme) -> Vec<&vn_core::theme::QuickButton> {
    use vn_core::theme::QuickAction;
    if !theme.quick_bar.enabled {
        return Vec::new();
    }
    theme
        .quick_bar
        .buttons
        .iter()
        .filter(|b| b.show)
        .filter(|b| !matches!(b.action, QuickAction::ShowHotspots | QuickAction::Hint))
        .collect()
}

/// Quick-menu button rectangles for `count` visible buttons, clamped to the
/// visible area and kept inside the dialogue box when positioned there.
pub fn quick_menu_rects(theme: &Theme, layout: &UiLayout, count: usize) -> Vec<Area> {
    if count == 0 || !theme.quick_bar.enabled || theme.quick_bar.mode != QuickMode::Inline {
        return Vec::new();
    }
    let quick = &theme.quick_bar;
    let area = layout.area;
    let margin = layout.w(quick.margin);
    let gap = layout.w(quick.gap);
    let strip_h = layout.h(QUICK_MENU_HEIGHT as f64);
    let (mut inner_x, mut inner_w, mut y) = if let Some(positioning) = &quick.positioning {
        // v3 anchored placement for the inline strip; legacy position/margin
        // stay ignored for placement, margin still trims the buttons inside.
        let block_w = (area.w - margin * 2.0).max(1.0);
        let rect = placed_rect(layout, positioning, block_w, strip_h);
        (rect.x, rect.w, rect.y)
    } else {
        match quick.position {
            vn_core::theme::QuickPosition::BoxBottom => {
                let box_rect = DialogueGeometry::new(theme, layout, false).box_rect;
                (
                    box_rect.x + margin,
                    (box_rect.w - margin * 2.0).max(1.0),
                    box_rect.y + box_rect.h - strip_h - layout.h(4.0),
                )
            }
            vn_core::theme::QuickPosition::ScreenBottom => (
                area.x + margin,
                (area.w - margin * 2.0).max(1.0),
                area.y + area.h - strip_h - margin,
            ),
        }
    };
    // Keep the strip fully visible even if the theme asks for a box wider than
    // the window or too few pixels remain after the margins.
    let left = inner_x.clamp(area.x, (area.x + area.w).max(area.x));
    let right = (inner_x + inner_w).min(area.x + area.w);
    inner_x = left;
    inner_w = (right - left).max(1.0);
    y = y.clamp(area.y, (area.y + area.h - strip_h).max(area.y));
    let h = (strip_h - layout.h(8.0)).max(1.0);
    let count_f = count as f32;
    let w = ((inner_w - gap * (count_f - 1.0)) / count_f).max(1.0);
    (0..count)
        .map(|index| Area {
            x: inner_x + index as f32 * (w + gap),
            y,
            w,
            h,
        })
        .collect()
}

/// Least space between a word and the edge of its button in a row that had to
/// change (theme units).
const QUICK_WORD_PAD: f64 = 7.0;
/// The words of the quick menu are not made smaller than this (window pixels).
const QUICK_WORD_MIN: u16 = 12;

/// The quick menu's row as it is drawn, clicked and shown in the editor.
#[derive(Clone, Debug, PartialEq)]
pub struct QuickRow {
    pub rects: Vec<Area>,
    pub words: Vec<String>,
    /// Letter size in window pixels.
    pub size: u16,
}

/// Buttons of one width while every word fits its own with
/// `quick_bar.word_margin` to spare (0 in older themes: a row whose words fit is
/// left as the artist saw it). Otherwise a long word
/// gets a wider button and the short ones share the rest; when the row is still
/// too narrow all the words get smaller alike, and at the smallest size the
/// longest are cut with "…". `width` measures a word at a letter size.
pub fn quick_row(
    theme: &Theme,
    layout: &UiLayout,
    words: &[&str],
    width: &dyn Fn(&str, u16) -> f32,
) -> QuickRow {
    let full = layout.font_size(theme.quick_bar.button.text.size);
    let mut row = QuickRow {
        rects: quick_menu_rects(theme, layout, words.len()),
        words: words.iter().map(|word| word.to_string()).collect(),
        size: full,
    };
    let Some(first) = row.rects.first().copied() else {
        return row;
    };
    let asked = theme.quick_bar.word_margin;
    if words
        .iter()
        .all(|word| width(word, full) + layout.w(asked) * 2.0 <= first.w)
    {
        return row;
    }
    let pad = layout.w(asked.max(QUICK_WORD_PAD)) * 2.0;
    let gap = layout.w(theme.quick_bar.gap);
    let room = first.w * words.len() as f32;
    let needs = |size: u16| -> Vec<f32> { words.iter().map(|w| width(w, size) + pad).collect() };
    let fits = |needs: &[f32]| needs.iter().sum::<f32>() <= room;
    let mut need = needs(full);
    let least = QUICK_WORD_MIN.min(full);
    if !fits(&need) {
        // Letters grow about evenly, so start near the answer.
        let pads = pad * words.len() as f32;
        let letters = need.iter().sum::<f32>() - pads;
        let guess = (full as f32 * (room - pads).max(0.0) / letters.max(1.0)).ceil();
        row.size = (guess as u16).clamp(least, full);
        need = needs(row.size);
        while row.size > least && !fits(&need) {
            row.size -= 1;
            need = needs(row.size);
        }
    }
    let widths: Vec<f32> = if fits(&need) {
        let level = level(room, first.w, |level| {
            need.iter().map(|need| need.max(level)).sum()
        });
        need.iter().map(|need| need.max(level)).collect()
    } else {
        let level = level(room, room, |level| {
            need.iter().map(|need| need.min(level)).sum()
        });
        for (word, need) in row.words.iter_mut().zip(&need) {
            if *need > level {
                *word = crate::slot_list::cut_to_width(word, (level - pad).max(0.0), |text| {
                    width(text, row.size)
                });
            }
        }
        need.iter().map(|need| need.min(level)).collect()
    };
    let mut x = first.x;
    for (rect, w) in row.rects.iter_mut().zip(widths) {
        rect.x = x;
        rect.w = w;
        x += w + gap;
    }
    row
}

/// The largest level up to `most` whose sum still fits `room`; `sum` grows with it.
fn level(room: f32, most: f32, sum: impl Fn(f32) -> f32) -> f32 {
    let (mut low, mut high) = (0.0, most);
    for _ in 0..24 {
        let middle = (low + high) * 0.5;
        if sum(middle) <= room {
            low = middle;
        } else {
            high = middle;
        }
    }
    low
}

/// How far letters like "p" hang below their baseline, in parts of the size.
const LETTER_TAIL: f32 = 0.25;

/// Padding inside the ADV bottom gradient band (theme units).
pub const ADV_GRADIENT_PAD: f32 = 14.0;

/// Geometry of an ADV line: bottom gradient band, wrapping width/position,
/// pagination capacity inside the band and the continue indicator rect.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AdvGeometry {
    pub gradient_rect: Area,
    pub inner_x: f32,
    pub inner_w: f32,
    pub anchor_y: f32,
    pub pad: f32,
    pub line_height: f32,
    pub name_line_height: f32,
    pub max_lines: usize,
    pub text_size: u16,
    pub name_size: u16,
    pub indicator_rect: Area,
    /// The quick menu's row where the words could meet it.
    pub quick_row: Option<Area>,
}

/// The strip the quick menu's row stands in, when the theme has one.
fn quick_row_strip(theme: &Theme, layout: &UiLayout) -> Option<Area> {
    let rects = quick_menu_rects(theme, layout, quick_buttons(theme).len());
    let (first, last) = (rects.first()?, rects.last()?);
    Some(Area {
        w: last.x + last.w - first.x,
        ..*first
    })
}

impl AdvGeometry {
    pub fn new(theme: &Theme, layout: &UiLayout, speaker: bool, text_scale: f64) -> Self {
        let adv = &theme.dialogue.adv;
        let area = layout.area;
        let scale = text_scale.clamp(0.5, 2.0);
        let text_size = layout.font_size(adv.text_style.size * scale).max(1);
        let name_size = layout.font_size(adv.name_style.size * scale).max(1);
        let line_height = text_size as f32 + layout.h(adv.text_style.line_spacing * scale);
        let show_name = speaker && adv.show_name;
        let name_line_height = if show_name {
            name_size as f32 + layout.h(adv.name_style.line_spacing * scale) + layout.h(6.0)
        } else {
            0.0
        };
        let gradient_h = layout
            .h(adv.gradient.height.max(0.0))
            .clamp(0.0, area.h.max(0.0));
        let gradient_rect = Area {
            x: area.x,
            y: area.y + area.h - gradient_h,
            w: area.w,
            h: gradient_h,
        };
        let pad = layout.h(ADV_GRADIENT_PAD as f64).max(0.0);
        let max_w = (area.w - pad * 2.0).max(1.0);
        let inner_w = (area.w * adv.text_width.clamp(0.1, 1.0) as f32).clamp(1.0, max_w);
        let center_x = area.x + area.w * adv.position.x as f32;
        let min_x = area.x + pad;
        let max_x = (area.x + area.w - pad - inner_w).max(min_x);
        let inner_x = (center_x - inner_w * 0.5).clamp(min_x, max_x);
        let usable_h = (gradient_rect.h - pad * 2.0).max(line_height);
        let max_lines = (((usable_h - name_line_height) / line_height).floor() as usize).max(1);
        let anchor_y = area.y + area.h * adv.position.y as f32;
        let quick_row = quick_row_strip(theme, layout)
            .filter(|row| row.x < inner_x + inner_w && row.x + row.w > inner_x);
        let mut geometry = AdvGeometry {
            gradient_rect,
            inner_x,
            inner_w,
            anchor_y,
            pad,
            line_height,
            name_line_height,
            max_lines,
            text_size,
            name_size,
            indicator_rect: adv_indicator_rect(theme, layout),
            quick_row,
        };
        // A page has the lines that fit clear of the quick menu. Without room
        // for a single one the words stay where the theme puts them.
        if let Some(lines) = (1..=max_lines)
            .rev()
            .find(|lines| geometry.clear_top(*lines).is_some())
        {
            geometry.max_lines = lines;
        }
        geometry
    }

    /// From the top of the block to the lowest letters of its last line.
    fn words_height(&self, lines: usize) -> f32 {
        self.name_line_height
            + lines.saturating_sub(1) as f32 * self.line_height
            + self.text_size as f32 * (1.0 + LETTER_TAIL)
    }

    /// Where a block of `lines` lines starts by the theme alone.
    fn themed_top(&self, lines: usize) -> f32 {
        let h = self.name_line_height + lines as f32 * self.line_height;
        let min_top = self.gradient_rect.y + self.pad;
        let max_top = (self.gradient_rect.y + self.gradient_rect.h - self.pad - h).max(min_top);
        (self.anchor_y - h * 0.5).clamp(min_top, max_top)
    }

    /// Where a block of `lines` lines starts so that its words are clear of the
    /// quick menu: the theme's place when they don't meet there, else right
    /// above the row, or right below one that stands high in the band. `None`
    /// when they don't fit.
    fn clear_top(&self, lines: usize) -> Option<f32> {
        let top = self.themed_top(lines);
        let Some(row) = self.quick_row else {
            return Some(top);
        };
        let h = self.words_height(lines);
        if top + h <= row.y + 0.01 || top >= row.y + row.h - 0.01 {
            return Some(top);
        }
        let first = self.gradient_rect.y + self.pad;
        let last = self.gradient_rect.y + self.gradient_rect.h - self.pad;
        // All pages of a line go to the same side of the row.
        let (top, room) = if row.y - first >= last - (row.y + row.h) {
            (row.y - h, row.y - first)
        } else {
            (row.y + row.h, last - (row.y + row.h))
        };
        (h <= room + 0.01).then_some(top)
    }

    /// Text block rectangle for a page with `lines` lines, centred on the
    /// theme's position.y, inside the gradient band and clear of the quick menu.
    pub fn block_for_lines(&self, lines: usize) -> Area {
        let lines = lines.clamp(1, self.max_lines.max(1));
        let h = self.name_line_height + lines as f32 * self.line_height;
        Area {
            x: self.inner_x,
            y: self
                .clear_top(lines)
                .unwrap_or_else(|| self.themed_top(lines)),
            w: self.inner_w,
            h,
        }
    }

    /// Baseline of the first text line for a block starting at `block.y`.
    pub fn first_text_baseline(&self, block: Area) -> f32 {
        block.y + self.name_line_height + self.text_size as f32
    }
}

pub(crate) fn anchored_rect(anchor: DecorationAnchor, px: f32, py: f32, w: f32, h: f32) -> Area {
    let (x, y) = match anchor {
        DecorationAnchor::TopLeft => (px, py),
        DecorationAnchor::TopCenter => (px - w * 0.5, py),
        DecorationAnchor::TopRight => (px - w, py),
        DecorationAnchor::CenterLeft => (px, py - h * 0.5),
        DecorationAnchor::Center => (px - w * 0.5, py - h * 0.5),
        DecorationAnchor::CenterRight => (px - w, py - h * 0.5),
        DecorationAnchor::BottomLeft => (px, py - h),
        DecorationAnchor::BottomCenter => (px - w * 0.5, py - h),
        DecorationAnchor::BottomRight => (px - w, py - h),
    };
    Area { x, y, w, h }
}

/// Continue-indicator rect anchored at the theme's fractional position.
pub fn adv_indicator_rect(theme: &Theme, layout: &UiLayout) -> Area {
    let indicator = &theme.dialogue.adv.continue_indicator;
    let size = layout.w(indicator.size.max(1.0));
    let area = layout.area;
    let px = area.x + area.w * indicator.position.x as f32;
    let py = area.y + area.h * indicator.position.y as f32;
    anchored_rect(indicator.anchor, px, py, size, size)
}

/// Continue-indicator rect for the box dialogue. Without `positioning` it is
/// the legacy position at the box's bottom-right corner; with `positioning`
/// the matching anchor sits on the reference area plus offset, clamped on screen.
pub fn dialogue_continue_rect(theme: &Theme, layout: &UiLayout, box_rect: Area) -> Area {
    let indicator = &theme.dialogue.continue_indicator;
    let size = layout.w(indicator.size.max(1.0));
    if let Some(positioning) = &indicator.positioning {
        return placed_rect(layout, positioning, size, size);
    }
    Area {
        x: box_rect.x + box_rect.w - size - layout.w(14.0) - size * 0.5,
        y: box_rect.y + box_rect.h
            - layout.h(QUICK_MENU_HEIGHT as f64)
            - layout.h(12.0)
            - size * 0.5,
        w: size,
        h: size,
    }
}

/// Toast rectangle and content placement in pixel coordinates.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ToastLayout {
    pub rect: Area,
    pub text_x: f32,
    pub text_baseline: f32,
    pub icon: Option<Area>,
    pub font_size: u16,
}

/// Pure toast geometry from the theme style. With the default `toasts` style
/// and no `positioning`, this reproduces the legacy hard-coded toast exactly.
pub fn toast_layout(
    theme: &Theme,
    layout: &UiLayout,
    content_w: f32,
    has_icon: bool,
    reduce_motion: bool,
    remaining: f64,
) -> ToastLayout {
    let toasts = &theme.toasts;
    let area = layout.area;
    let slide = if reduce_motion {
        0.0
    } else {
        ((remaining - (TOAST_SECONDS - 0.2)) / 0.2).clamp(0.0, 1.0) as f32 * -30.0
    };
    // All toast geometry is in UiLayout / theme units, so it scales with
    // native, stretch and fit (and stays readable in a small preview canvas).
    let pad_x = layout.w(toasts.padding.max(0.0));
    let size = layout.font_size(toasts.size.max(1.0)) as f32;
    let icon_w = layout.w(toasts.icon_size.max(0.0));
    let icon_h = layout.h(toasts.icon_size.max(0.0));
    let gap = layout.w(toasts.gap.max(0.0));
    let icon_space = if has_icon { icon_w + gap } else { 0.0 };
    let width = content_w + icon_space + pad_x * 2.0;
    let height = icon_h.max(size) + layout.h(8.0);
    let box_top = area.y + area.h - layout.h(BOX_HEIGHT as f64) - layout.h(BOX_MARGIN as f64);
    let default_baseline = (box_top - layout.h(52.0)).max(area.y + layout.h(56.0)) + slide;
    let (rect, text_baseline) = if let Some(positioning) = &toasts.positioning {
        let rect = placed_rect(layout, positioning, width, height);
        (rect, rect.y + rect.h * 0.5 + size * 0.35)
    } else {
        let x =
            (area.x + (area.w - width) * 0.5).clamp(area.x, (area.x + area.w - width).max(area.x));
        let top = default_baseline - size - layout.h(4.0);
        let y = top.clamp(area.y, (area.y + area.h - height).max(area.y));
        let rect = Area {
            x,
            y,
            w: width,
            h: height,
        };
        (rect, rect.y + size + layout.h(4.0))
    };
    ToastLayout {
        rect,
        text_x: rect.x + pad_x + icon_space,
        text_baseline,
        icon: has_icon.then_some(Area {
            x: rect.x + pad_x,
            y: rect.y + (rect.h - icon_h) * 0.5,
            w: icon_w,
            h: icon_h,
        }),
        font_size: layout.font_size(toasts.size.max(1.0)),
    }
}

const TOAST_SECONDS: f64 = 3.0;

/// How far down (or up, when negative) a message goes so as not to lie on
/// `parts`: under them, else over them, else to the bottom of the screen.
/// A message that touches none of them stays.
pub fn shift_off(message: Area, parts: &[Area], screen: Area, gap: f32) -> f32 {
    let touches = |part: &Area| {
        message.x < part.x + part.w
            && part.x < message.x + message.w
            && message.y < part.y + part.h
            && part.y < message.y + message.h
    };
    if !parts.iter().any(touches) {
        return 0.0;
    }
    let bottom = parts.iter().map(|p| p.y + p.h).fold(f32::MIN, f32::max);
    let top = parts.iter().map(|p| p.y).fold(f32::MAX, f32::min);
    let last = screen.y + screen.h - message.h;
    let under = bottom + gap;
    let over = top - gap - message.h;
    let y = if under <= last {
        under
    } else if over >= screen.y {
        over
    } else {
        last
    };
    y - message.y
}

/// Geometry of the drawer quick menu: handle, panel/frame and item rects all
/// come from this one function (also used for hit-testing and focus mapping).
#[derive(Clone, Debug, PartialEq)]
pub struct DrawerGeometry {
    pub handle: Area,
    pub panel: Area,
    pub frame: Area,
    pub items: Vec<Area>,
}

pub fn quick_drawer_geometry(
    theme: &Theme,
    layout: &UiLayout,
    item_count: usize,
    open_t: f32,
) -> DrawerGeometry {
    let drawer = &theme.quick_bar.drawer;
    let area = layout.area;
    let open_t = open_t.clamp(0.0, 1.0);
    let margin = layout.w(drawer.margin.max(0.0));
    let panel_w = layout.w(drawer.width).clamp(1.0, area.w.max(1.0));
    let panel_h = (area.h * drawer.max_height.clamp(0.1, 1.0) as f32).clamp(1.0, area.h.max(1.0));
    let panel_y = area.y + (area.h - panel_h) * 0.5;
    let handle_w = layout.w(drawer.handle.width).clamp(1.0, area.w.max(1.0));
    let handle_h = layout.h(drawer.handle.height).clamp(1.0, area.h.max(1.0));
    let handle_y = (area.y + area.h * drawer.handle.offset_y as f32)
        .clamp(area.y, (area.y + area.h - handle_h).max(area.y));
    let (panel, handle_x) = if let Some(positioning) = &theme.quick_bar.positioning {
        // Anchored drawer placement: the panel uses the anchor + offset;
        // opening still slides in from its side.
        let base = placed_rect(layout, positioning, panel_w, panel_h);
        let slide = (1.0 - open_t) * (panel_w + margin);
        let x = match drawer.side {
            Side::Right => base.x + slide,
            Side::Left => base.x - slide,
        };
        let handle_x = match drawer.side {
            Side::Right => {
                (base.x - handle_w).clamp(area.x, (area.x + area.w - handle_w).max(area.x))
            }
            Side::Left => {
                (base.x + panel_w).clamp(area.x, (area.x + area.w - handle_w).max(area.x))
            }
        };
        (
            Area {
                x,
                y: base.y,
                w: panel_w,
                h: panel_h,
            },
            handle_x,
        )
    } else {
        let (panel_x, handle_x) = match drawer.side {
            Side::Right => {
                let open_x = area.x + area.w - margin - panel_w;
                let x = open_x + (1.0 - open_t) * (panel_w + margin);
                (
                    x,
                    (x - handle_w).clamp(area.x, (area.x + area.w - handle_w).max(area.x)),
                )
            }
            Side::Left => {
                let open_x = area.x + margin;
                let x = open_x - (1.0 - open_t) * (panel_w + margin);
                (
                    x,
                    (x + panel_w).clamp(area.x, (area.x + area.w - handle_w).max(area.x)),
                )
            }
        };
        (
            Area {
                x: panel_x,
                y: panel_y,
                w: panel_w,
                h: panel_h,
            },
            handle_x,
        )
    };
    let panel_y = panel.y;
    let panel_x = panel.x;
    let pad = layout.w(drawer.frame.padding.max(0.0));
    let content_h = (panel_h - pad * 2.0).max(1.0);
    let gap = layout.h(drawer.item.gap.max(0.0));
    let count = item_count.max(1) as f32;
    let row_h = ((content_h - gap * (item_count.saturating_sub(1) as f32)) / count)
        .min(layout.h(44.0))
        .max(1.0);
    let items_h = item_count as f32 * row_h + item_count.saturating_sub(1) as f32 * gap;
    let top = panel_y + pad + ((content_h - items_h) * 0.5).max(0.0);
    let items = (0..item_count)
        .map(|index| Area {
            x: panel_x + pad,
            y: top + index as f32 * (row_h + gap),
            w: (panel_w - pad * 2.0).max(1.0),
            h: row_h,
        })
        .collect();
    DrawerGeometry {
        handle: Area {
            x: handle_x,
            y: handle_y,
            w: handle_w,
            h: handle_h,
        },
        panel,
        frame: panel,
        items,
    }
}

fn point_in_area(area: &Area, x: f32, y: f32) -> bool {
    x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h
}

pub fn drawer_handle_hit(geometry: &DrawerGeometry, x: f32, y: f32) -> bool {
    point_in_area(&geometry.handle, x, y)
}

pub fn drawer_item_hit(geometry: &DrawerGeometry, x: f32, y: f32) -> Option<usize> {
    geometry
        .items
        .iter()
        .position(|area| point_in_area(area, x, y))
}

/// Opaque pixel bounding box of a sprite image/animation, normalized to the
/// logical frame (`x/y/w/h` in 0..1).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OpaqueBounds {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// Map a sprite's opaque bounds onto its final screen rect (same geometry as
/// the full rect drawn by the player/query).
pub fn sprite_visible_rect(full: Area, bounds: OpaqueBounds) -> Area {
    Area {
        x: full.x + bounds.x * full.w,
        y: full.y + bounds.y * full.h,
        w: bounds.w * full.w,
        h: bounds.h * full.h,
    }
}

/// Resolved, defensively clamped character placement: `(x, y, scale)` in
/// stage fractions / uniform scale.
pub fn character_placement(position: &vn_core::model::Position, scale: f64) -> (f32, f32, f32) {
    use vn_core::model::{
        DEFAULT_SPRITE_SCALE, DEFAULT_SPRITE_Y, SPRITE_SCALE_MAX, SPRITE_SCALE_MIN, SPRITE_X_MAX,
        SPRITE_X_MIN, SPRITE_Y_MAX, SPRITE_Y_MIN,
    };
    let (x, y) = position.point();
    let x = if x.is_finite() {
        x.clamp(SPRITE_X_MIN, SPRITE_X_MAX)
    } else {
        0.5
    };
    let y = if y.is_finite() {
        y.clamp(SPRITE_Y_MIN, SPRITE_Y_MAX)
    } else {
        DEFAULT_SPRITE_Y
    };
    let scale = if scale.is_finite() {
        scale.clamp(SPRITE_SCALE_MIN, SPRITE_SCALE_MAX)
    } else {
        DEFAULT_SPRITE_SCALE
    };
    (x as f32, y as f32, scale as f32)
}

/// Screen rectangle of the whole background picture (`world_w x world_h`, cover
/// scaled) for a clamped camera. Shared by drawing and `visual_query`.
pub fn background_rect(
    stage_w: f32,
    stage_h: f32,
    world_w: f32,
    world_h: f32,
    camera: vn_core::story::CameraState,
) -> Area {
    let zoom = camera.zoom as f32;
    Area {
        x: stage_w * 0.5 - camera.x as f32 * world_w * zoom,
        y: stage_h * 0.5 - camera.y as f32 * world_h * zoom,
        w: world_w * zoom,
        h: world_h * zoom,
    }
}

/// The part of the background picture a clamped camera shows, as fractions of
/// that picture (the camera frame of the editor).
pub fn camera_frame(
    stage_w: f32,
    stage_h: f32,
    world_w: f32,
    world_h: f32,
    camera: vn_core::story::CameraState,
) -> Area {
    let picture = background_rect(stage_w, stage_h, world_w, world_h, camera);
    let (w, h) = (picture.w.max(1.0), picture.h.max(1.0));
    Area {
        x: -picture.x / w,
        y: -picture.y / h,
        w: stage_w / w,
        h: stage_h / h,
    }
}

/// Stage-space sprite rectangle: bottom-centre (feet) anchor at
/// `(x * stage_w, y * stage_h)`, height `0.8 * stage_h * scale`, width from the
/// image (or animation logical) aspect ratio. Shared by drawing, hotspot
/// sprite targets and `visual_query`.
pub fn sprite_stage_rect(
    stage_w: f32,
    stage_h: f32,
    aspect: f32,
    position: &vn_core::model::Position,
    scale: f64,
) -> Area {
    let (x, y, scale) = character_placement(position, scale);
    let h = stage_h * 0.8 * scale;
    let aspect = if aspect.is_finite() && aspect > 0.0 {
        aspect
    } else {
        0.5
    };
    let w = h * aspect;
    Area {
        x: x * stage_w - w * 0.5,
        y: y * stage_h - h,
        w,
        h,
    }
}

/// Apply an element transition frame to a stage-space sprite rect: offsets are
/// fractions of the stage, `frame_scale` multiplies around the current centre
/// (matching the pre-v8 runtime transition geometry).
pub fn sprite_frame_rect(
    base: Area,
    frame_x: f32,
    frame_y: f32,
    frame_scale: f32,
    stage_w: f32,
    stage_h: f32,
) -> Area {
    let cx = base.x + base.w * 0.5 + frame_x * stage_w;
    let cy = base.y + base.h * 0.5 + frame_y * stage_h;
    let scale = if frame_scale.is_finite() {
        frame_scale.max(0.01)
    } else {
        1.0
    };
    let w = base.w * scale;
    let h = base.h * scale;
    Area {
        x: cx - w * 0.5,
        y: cy - h * 0.5,
        w,
        h,
    }
}

/// Camera transform for a stage-space sprite rect: move into the cover-scaled
/// background world, zoom around the requested camera focus, and keep the
/// rect centre fixed while scaling (the same transform as background/sprites).
pub fn sprite_camera_rect(
    rect: Area,
    stage_w: f32,
    stage_h: f32,
    world_w: f32,
    world_h: f32,
    camera: vn_core::story::CameraState,
) -> Area {
    let cx = rect.x + rect.w * 0.5;
    let cy = rect.y + rect.h * 0.5;
    let wx = cx as f64 + (world_w - stage_w) as f64 * 0.5;
    let wy = cy as f64 + (world_h - stage_h) as f64 * 0.5;
    let zoom = camera.zoom;
    let sx = stage_w as f64 * 0.5 + (wx - camera.x * world_w as f64) * zoom;
    let sy = stage_h as f64 * 0.5 + (wy - camera.y * world_h as f64) * zoom;
    let w = rect.w * zoom as f32;
    let h = rect.h * zoom as f32;
    Area {
        x: sx as f32 - w * 0.5,
        y: sy as f32 - h * 0.5,
        w,
        h,
    }
}

/// Measured metrics of the speaker name in screen pixels: the advance width
/// used for layout, and the font's ascent/descent around the draw baseline.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NameMetrics {
    pub width: f32,
    pub ascent: f32,
    pub descent: f32,
}

/// Shared geometry for the dialogue speaker name plate: the drawn plate, text
/// origin/baseline and the available text width. `draw_dialogue`, hit-testing
/// and `visual_query` all use this one function.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DialogueNameGeometry {
    pub plate: Area,
    pub text_x: f32,
    pub text_baseline_y: f32,
    pub text_w: f32,
    pub max_text_w: f32,
}

/// Horizontal/vertical inset between the plate edge and the text box: theme
/// padding plus the border thickness (macroquad draws the border inside the
/// plate rectangle).
fn name_plate_insets(theme: &Theme, layout: &UiLayout) -> (f32, f32) {
    let plate = &theme.dialogue.name.plate;
    let border = if plate.border.width > 0.0 && plate.border.color.is_some() {
        layout.h(plate.border.width).max(1.0)
    } else {
        0.0
    };
    (
        layout.w(plate.padding.x) + border,
        layout.h(plate.padding.y) + border,
    )
}

fn name_plate_x(theme: &Theme, layout: &UiLayout, box_rect: Area) -> f32 {
    box_rect.x + layout.w(theme.dialogue.name.offset.x)
}

/// Maximum width of the name plate so it stays inside the dialogue box and the
/// visible (letterboxed) area.
pub fn dialogue_name_max_plate_w(theme: &Theme, layout: &UiLayout, box_rect: Area) -> f32 {
    let plate_x = name_plate_x(theme, layout, box_rect);
    let max_right = (box_rect.x + box_rect.w).min(layout.area.x + layout.area.w);
    (max_right - plate_x).max(1.0)
}

/// Maximum usable text width inside the name plate.
pub fn dialogue_name_max_text_w(theme: &Theme, layout: &UiLayout, box_rect: Area) -> f32 {
    let max_plate_w = dialogue_name_max_plate_w(theme, layout, box_rect);
    let (inset_x, _) = name_plate_insets(theme, layout);
    // A theme may set padding larger than a tiny box: keep at least 1 px for
    // the name instead of letting the text start outside the plate.
    let inset_x = inset_x.min(((max_plate_w - 1.0) * 0.5).max(0.0));
    (max_plate_w - inset_x * 2.0).max(1.0)
}

/// Fit a speaker name into `max_width` by ending it with an ellipsis. The
/// measure callback is the same one used for drawing (advance width).
pub fn fit_dialogue_name(
    text: &str,
    max_width: f32,
    mut measure: impl FnMut(&str) -> f32,
) -> String {
    if text.is_empty() || measure(text) <= max_width {
        return text.to_string();
    }
    let ellipsis = "…";
    if measure(ellipsis) > max_width {
        return String::new();
    }
    let mut out = String::new();
    for character in text.chars() {
        let mut trial = out.clone();
        trial.push(character);
        trial.push_str(ellipsis);
        if measure(&trial) > max_width {
            break;
        }
        out.push(character);
    }
    out.push_str(ellipsis);
    out
}

/// Pure name-plate geometry: the plate grows with the measured text plus theme
/// padding and border, is capped at the dialogue box/visible area, and places
/// the baseline using the font's ascent/descent so descenders stay inside.
/// Name text is not affected by `text_scale` (see docs/authoring-screens.md).
pub fn dialogue_name_geometry(
    theme: &Theme,
    layout: &UiLayout,
    box_rect: Area,
    metrics: NameMetrics,
) -> DialogueNameGeometry {
    let max_plate_w = dialogue_name_max_plate_w(theme, layout, box_rect);
    let (inset_x, inset_y) = name_plate_insets(theme, layout);
    let inset_x = inset_x.min(((max_plate_w - 1.0) * 0.5).max(0.0));
    let max_text_w = (max_plate_w - inset_x * 2.0).max(1.0);
    let text_w = metrics.width.clamp(0.0, max_text_w);
    let plate_w = (text_w + inset_x * 2.0).min(max_plate_w).max(1.0);
    let ascent = metrics.ascent.max(0.0);
    let descent = metrics.descent.max(0.0);
    let plate_h = (ascent + descent) + inset_y * 2.0;
    let plate_x = name_plate_x(theme, layout, box_rect);
    let plate_y = box_rect.y + layout.h(theme.dialogue.name.offset.y);
    DialogueNameGeometry {
        plate: Area {
            x: plate_x,
            y: plate_y,
            w: plate_w,
            h: plate_h.max(1.0),
        },
        text_x: plate_x + inset_x,
        text_baseline_y: plate_y + inset_y + ascent,
        text_w,
        max_text_w,
    }
}

#[cfg(test)]
mod theme_layout_tests {
    use super::*;

    fn theme_with(scaling: Scaling) -> Theme {
        let mut theme = Theme::default();
        theme.screen.scaling = scaling;
        theme
    }

    #[test]
    fn native_is_one_theme_unit_per_pixel_at_any_window_size() {
        let layout = UiLayout::new(&theme_with(Scaling::Native), 1920.0, 1080.0);
        assert_eq!(layout.area.w, 1920.0);
        assert_eq!(layout.scale_x, 1.0);
        assert_eq!(layout.x(24.0), 24.0);
        assert_eq!(layout.w(1232.0), 1232.0);
    }

    #[test]
    fn default_native_box_matches_the_pre_theme_player() {
        let theme = Theme::default();
        for (sw, sh) in [(1280.0, 720.0), (1920.0, 1080.0), (1024.0, 768.0)] {
            let layout = UiLayout::new(&theme, sw, sh);
            let geometry = DialogueGeometry::new(&theme, &layout, true);
            assert_eq!(geometry.box_rect.x, 24.0);
            assert_eq!(geometry.box_rect.y, sh - 250.0 - 24.0);
            assert_eq!(geometry.box_rect.w, sw - 48.0);
            assert_eq!(geometry.box_rect.h, 250.0);
            assert_eq!(geometry.max_lines, 3);
            assert_eq!(DialogueGeometry::new(&theme, &layout, false).max_lines, 4);
        }
    }

    #[test]
    fn stretch_scales_each_axis_from_the_base_resolution() {
        let layout = UiLayout::new(&theme_with(Scaling::Stretch), 1920.0, 720.0);
        assert_eq!(layout.area.w, 1920.0);
        assert!((layout.scale_x - 1.5).abs() < 1e-6);
        assert!((layout.scale_y - 1.0).abs() < 1e-6);
        assert!((layout.x(24.0) - 36.0).abs() < 1e-6);
        assert!((layout.w(1232.0) - 1848.0).abs() < 1e-4);
        assert_eq!(layout.font_size(30.0), 30);
    }

    #[test]
    fn fit_letterboxes_and_centres_a_uniform_canvas() {
        let theme = theme_with(Scaling::Fit);
        let layout = UiLayout::new(&theme, 1024.0, 768.0);
        // Base 1280x720 scaled by 0.8 => 1024x576, centred vertically.
        assert!((layout.area.w - 1024.0).abs() < 1e-4);
        assert!((layout.area.h - 576.0).abs() < 1e-4);
        assert!((layout.area.y - 96.0).abs() < 1e-4);
        assert!((layout.x(24.0) - 19.2).abs() < 1e-4);
        assert!((layout.w(1232.0) - 985.6).abs() < 1e-3);
        assert_eq!(layout.font_size(30.0), 24);
    }

    #[test]
    fn box_and_text_stay_inside_visible_area_for_sizes_and_scaling_modes() {
        for scaling in [Scaling::Native, Scaling::Stretch, Scaling::Fit] {
            let theme = theme_with(scaling);
            for (sw, sh) in [
                (760.0, 360.0),
                (1024.0, 316.0),
                (1280.0, 720.0),
                (1920.0, 1080.0),
                (2560.0, 1440.0),
            ] {
                let layout = UiLayout::new(&theme, sw, sh);
                let area = layout.area;
                for speaker in [false, true] {
                    let geometry = DialogueGeometry::new(&theme, &layout, speaker);
                    let rect = geometry.box_rect;
                    assert!(
                        rect.x >= area.x - 0.01
                            && rect.y >= area.y - 0.01
                            && rect.x + rect.w <= area.x + area.w + 0.01
                            && rect.y + rect.h <= area.y + area.h + 0.01,
                        "{scaling:?} {sw}x{sh} speaker={speaker}: box {rect:?} outside {area:?}"
                    );
                    assert!(
                        geometry.inner_x
                            >= rect.x + layout.w(theme.dialogue.r#box.padding.left) - 0.01
                    );
                    assert!(geometry.inner_x + geometry.inner_w <= rect.x + rect.w + 0.01);
                    let first_baseline = geometry.inner_y + geometry.line_height;
                    let last_baseline = first_baseline
                        + (geometry.max_lines.saturating_sub(1)) as f32 * geometry.line_height;
                    assert!(
                        last_baseline
                            <= rect.y + rect.h - layout.h(theme.dialogue.r#box.padding.bottom)
                                + 0.01,
                        "{scaling:?} {sw}x{sh}: text baseline {last_baseline} below padding"
                    );
                }
            }
        }
    }

    #[test]
    fn quick_menu_stays_inside_the_box_and_screen() {
        for scaling in [Scaling::Native, Scaling::Stretch, Scaling::Fit] {
            let theme = theme_with(scaling);
            for (sw, sh) in [
                (760.0, 360.0),
                (1024.0, 316.0),
                (1920.0, 1080.0),
                (2560.0, 1440.0),
            ] {
                let layout = UiLayout::new(&theme, sw, sh);
                let area = layout.area;
                let geometry = DialogueGeometry::new(&theme, &layout, false);
                let rects = quick_menu_rects(&theme, &layout, 8);
                assert_eq!(rects.len(), 8);
                for rect in rects {
                    assert!(rect.x >= geometry.box_rect.x - 0.01);
                    assert!(rect.x + rect.w <= geometry.box_rect.x + geometry.box_rect.w + 0.01);
                    assert!(rect.y >= geometry.box_rect.y);
                    assert!(
                        rect.y + rect.h
                            <= geometry.box_rect.y + geometry.box_rect.h - layout.h(2.0),
                        "{scaling:?} {sw}x{sh}: quick strip overlaps the border: {rect:?}"
                    );
                    assert!(rect.x >= area.x && rect.x + rect.w <= area.x + area.w + 0.01);
                }
            }
        }
    }

    #[test]
    fn adv_layout_stays_inside_gradient_at_all_text_scales_and_paginates() {
        let mut theme = Theme::default();
        theme.screen.scaling = Scaling::Stretch;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let long = (0..80)
            .map(|i| format!("word{i}"))
            .collect::<Vec<_>>()
            .join(" ");
        let mut previous_lines = usize::MAX;
        let mut previous_size = 0u16;
        for scale in [1.0, 1.25, 1.5] {
            let geom = AdvGeometry::new(&theme, &layout, true, scale);
            assert!(geom.text_size > previous_size, "text grows with text_scale");
            previous_size = geom.text_size;
            assert!(geom.max_lines <= previous_lines);
            previous_lines = geom.max_lines;
            let pad = geom.pad;
            let gradient = geom.gradient_rect;
            assert!(gradient.y >= layout.area.y - 0.01);
            assert!(gradient.y + gradient.h <= layout.area.y + layout.area.h + 0.01);
            // Approximate glyph width so the test is macroquad-free.
            let lines = wrap_with(&long, geom.inner_w, |trial| {
                trial.chars().count() as f32 * geom.text_size as f32 * 0.55
            });
            let pages: Vec<Vec<String>> = lines
                .chunks(geom.max_lines.max(1))
                .map(|chunk| chunk.to_vec())
                .collect();
            assert!(pages.len() > 1, "long line paginates at scale {scale}");
            for page in &pages {
                assert!(page.len() <= geom.max_lines);
                let block = geom.block_for_lines(page.len());
                assert!(block.x >= layout.area.x - 0.01);
                assert!(block.x + block.w <= layout.area.x + layout.area.w + 0.01);
                assert!(block.y >= gradient.y + pad - 0.01);
                assert!(block.y + block.h <= gradient.y + gradient.h - pad + 0.01);
                let last_baseline =
                    geom.first_text_baseline(block) + (page.len() - 1) as f32 * geom.line_height;
                assert!(
                    last_baseline <= block.y + block.h + 0.01,
                    "scale {scale}: baseline {last_baseline} outside block"
                );
            }
            // Narration has no name line and fits at least as many text lines.
            let narration = AdvGeometry::new(&theme, &layout, false, scale);
            assert!(narration.max_lines >= geom.max_lines);
            assert_eq!(narration.name_line_height, 0.0);
        }
        // Indicator sits at its anchored position inside the content area.
        let geom = AdvGeometry::new(&theme, &layout, false, 1.0);
        let ind = geom.indicator_rect;
        assert!(ind.x >= layout.area.x && ind.y >= layout.area.y);
        assert!(ind.x + ind.w <= layout.area.x + layout.area.w + 0.01);
        assert!(ind.y + ind.h <= layout.area.y + layout.area.h + 0.01);
    }

    /// The words of an ADV page (top, lowest letters) for every page length.
    fn adv_words(geometry: &AdvGeometry) -> Vec<(f32, f32)> {
        (1..=geometry.max_lines)
            .map(|lines| {
                let block = geometry.block_for_lines(lines);
                let last =
                    geometry.first_text_baseline(block) + (lines - 1) as f32 * geometry.line_height;
                (block.y, last + geometry.text_size as f32 * LETTER_TAIL)
            })
            .collect()
    }

    fn adv_theme() -> Theme {
        let mut theme = Theme::default();
        theme.dialogue.mode = vn_core::theme::DialogueMode::Adv;
        theme
    }

    #[test]
    fn adv_words_stand_clear_of_the_quick_menu() {
        use vn_core::theme::QuickPosition;
        for position in [QuickPosition::BoxBottom, QuickPosition::ScreenBottom] {
            let mut theme = adv_theme();
            theme.quick_bar.position = position;
            for (w, h) in [
                (1280.0, 720.0),
                (800.0, 600.0),
                (1920.0, 1080.0),
                (600.0, 900.0),
            ] {
                let layout = UiLayout::new(&theme, w, h);
                let row = quick_row_strip(&theme, &layout).unwrap();
                for scale in [1.0, 1.25, 1.5, 2.0] {
                    for speaker in [true, false] {
                        let geometry = AdvGeometry::new(&theme, &layout, speaker, scale);
                        for (top, bottom) in adv_words(&geometry) {
                            assert!(top >= geometry.gradient_rect.y + geometry.pad - 0.02);
                            assert!(
                                bottom <= row.y + 0.02,
                                "{position:?} {w}x{h} x{scale}: {bottom} meets {}",
                                row.y
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn adv_words_that_meet_no_quick_menu_stay_where_they_were() {
        let mut theme = adv_theme();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let with_row = AdvGeometry::new(&theme, &layout, true, 1.0);
        let short = AdvGeometry::new(&theme, &layout, false, 1.0);
        theme.quick_bar.mode = QuickMode::Drawer;
        let free = AdvGeometry::new(&theme, &layout, true, 1.0);
        let free_short = AdvGeometry::new(&theme, &layout, false, 1.0);
        assert!(free.quick_row.is_none());
        // As many lines as the band holds, each page centred on the theme's place.
        assert_eq!((free.max_lines, with_row.max_lines), (6, 4));
        let block = free.block_for_lines(3);
        assert!((block.y + block.h * 0.5 - free.anchor_y).abs() < 0.01);
        // A line that reaches no button has not moved.
        assert_eq!(short.block_for_lines(1), free_short.block_for_lines(1));
        // One that does has only gone up.
        let (was, now) = (free.block_for_lines(3), with_row.block_for_lines(3));
        assert!(now.y < was.y);
        assert_eq!((now.x, now.w, now.h), (was.x, was.w, was.h));

        theme.quick_bar.mode = QuickMode::Inline;
        for button in &mut theme.quick_bar.buttons {
            button.show = false;
        }
        assert_eq!(AdvGeometry::new(&theme, &layout, true, 1.0), free);
    }

    #[test]
    fn adv_words_go_below_a_quick_menu_at_the_top_of_the_band_and_stay_without_room() {
        use vn_core::theme::Positioning;
        let mut theme = adv_theme();
        theme.dialogue.adv.position.y = 0.72;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        theme.quick_bar.positioning = Some(Positioning {
            anchor: DecorationAnchor::TopCenter,
            offset: vn_core::theme::Point { x: 0.0, y: 490.0 },
        });
        let row = quick_row_strip(&theme, &layout).unwrap();
        let geometry = AdvGeometry::new(&theme, &layout, true, 1.0);
        assert!(geometry.gradient_rect.y < row.y);
        for (top, _) in adv_words(&geometry) {
            assert!(top >= row.y + row.h - 0.02, "{top} meets {row:?}");
        }

        // A band no higher than the row: nothing fits, nothing moves.
        theme.quick_bar.positioning = None;
        theme.dialogue.adv.gradient.height = 100.0;
        let crowded = AdvGeometry::new(&theme, &layout, true, 1.0);
        theme.quick_bar.mode = QuickMode::Drawer;
        let free = AdvGeometry::new(&theme, &layout, true, 1.0);
        assert_eq!(crowded.max_lines, free.max_lines);
        assert_eq!(crowded.block_for_lines(1), free.block_for_lines(1));
    }

    #[test]
    fn drawer_geometry_one_source_for_draw_hit_and_focus() {
        use crate::ingame::{focus_next_enabled, DrawerState};
        let mut theme = Theme::default();
        theme.screen.scaling = Scaling::Stretch;
        theme.quick_bar.mode = QuickMode::Drawer;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let area = layout.area;
        let open = quick_drawer_geometry(&theme, &layout, 8, 1.0);
        assert_eq!(open.panel, open.frame);
        assert_eq!(open.items.len(), 8);
        // Panel/frame, handle and items stay on screen and never overlap.
        let mut rects = vec![open.handle, open.panel, open.frame];
        rects.extend(open.items.iter().copied());
        for (i, r) in rects.iter().enumerate() {
            assert!(
                r.x >= area.x - 0.01
                    && r.x + r.w <= area.x + area.w + 0.01
                    && r.y >= area.y - 0.01
                    && r.y + r.h <= area.y + area.h + 0.01,
                "drawer rect {i} outside area: {r:?}"
            );
        }
        let overlaps = |a: &Area, b: &Area| {
            a.x < b.x + b.w - 0.01
                && b.x < a.x + a.w - 0.01
                && a.y < b.y + b.h - 0.01
                && b.y < a.y + a.h - 0.01
        };
        assert!(!overlaps(&open.handle, &open.panel));
        for (i, item) in open.items.iter().enumerate() {
            assert!(
                item.x >= open.panel.x + open.frame.x * 0.0
                    && item.x + item.w <= open.panel.x + open.panel.w + 0.01
                    && item.y >= open.panel.y - 0.01
                    && item.y + item.h <= open.panel.y + open.panel.h + 0.01,
                "item {i} outside panel: {item:?} panel {:?}",
                open.panel
            );
            for other in open.items.iter().skip(i + 1) {
                assert!(!overlaps(item, other), "items overlap");
            }
        }
        // Draw/hit/focus use the same item rects and indices.
        for (i, item) in open.items.iter().enumerate() {
            let cx = item.x + item.w * 0.5;
            let cy = item.y + item.h * 0.5;
            assert_eq!(drawer_item_hit(&open, cx, cy), Some(i));
        }
        let hc = (
            open.handle.x + open.handle.w * 0.5,
            open.handle.y + open.handle.h * 0.5,
        );
        assert!(drawer_handle_hit(&open, hc.0, hc.1));
        let enabled = [false, true, false, true, true, false, true, true];
        assert_eq!(focus_next_enabled(&enabled, None, true), Some(1));
        // The focused index draws/hits the item rect at that same index.
        let focused = 3usize;
        let rect = open.items[focused];
        assert_eq!(
            drawer_item_hit(&open, rect.x + 2.0, rect.y + 2.0),
            Some(focused)
        );
        let mut state = DrawerState::new();
        state.toggle(&enabled);
        assert_eq!(state.focus, Some(1));
        state.move_focus(&enabled, true);
        assert_eq!(state.focus, Some(3));

        // Closed drawer keeps only the handle on screen; the panel is off-screen.
        let closed = quick_drawer_geometry(&theme, &layout, 8, 0.0);
        assert!(drawer_handle_hit(
            &closed,
            closed.handle.x + 1.0,
            closed.handle.y + 1.0
        ));
        assert!(closed.panel.x >= area.x + area.w - 0.01);
        assert_eq!(
            drawer_item_hit(&closed, closed.panel.x + 10.0, closed.panel.y + 10.0),
            None
        );
        // Mid-animation the panel moves between closed and open.
        let mid = quick_drawer_geometry(&theme, &layout, 8, 0.5);
        assert!(mid.panel.x < closed.panel.x && mid.panel.x > open.panel.x);
    }

    #[test]
    fn box_keeps_at_least_two_lines_at_every_text_scale() {
        let demo = Theme::from_json(
            &std::fs::read_to_string(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../examples/demo/theme.json"
            ))
            .unwrap(),
        )
        .unwrap();
        for (name, theme) in [("demo", demo), ("default", Theme::default())] {
            for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0)] {
                let layout = UiLayout::new(&theme, w, h);
                for scale in [1.0_f64, 1.25, 1.5] {
                    for speaker in [false, true] {
                        let g = DialogueGeometry::with_text_scale(&theme, &layout, speaker, scale);
                        assert!(
                            g.max_lines >= 2,
                            "{name} {w}x{h} scale {scale} speaker {speaker}: max_lines={} inner_h={} line_h={} name_h={}",
                            g.max_lines,
                            g.inner_h,
                            g.line_height,
                            g.name_line_height
                        );
                    }
                }
            }
        }
    }
    #[test]
    fn placed_rect_handles_each_anchor_offset_clamp_and_scaling() {
        let mut theme = Theme::default();
        theme.screen.base_width = 1000;
        theme.screen.base_height = 500;
        // Native: anchor points on the full window with a zero offset.
        theme.screen.scaling = Scaling::Native;
        let layout = UiLayout::new(&theme, 1000.0, 800.0);
        let p = |anchor: DecorationAnchor, x: f64, y: f64| vn_core::theme::Positioning {
            anchor,
            offset: vn_core::theme::Point { x, y },
        };
        let cases = [
            (DecorationAnchor::TopLeft, 0.0, 0.0),
            (DecorationAnchor::TopCenter, 450.0, 0.0),
            (DecorationAnchor::TopRight, 900.0, 0.0),
            (DecorationAnchor::CenterLeft, 0.0, 375.0),
            (DecorationAnchor::Center, 450.0, 375.0),
            (DecorationAnchor::CenterRight, 900.0, 375.0),
            (DecorationAnchor::BottomLeft, 0.0, 750.0),
            (DecorationAnchor::BottomCenter, 450.0, 750.0),
            (DecorationAnchor::BottomRight, 900.0, 750.0),
        ];
        for (anchor, x, y) in cases {
            let rect = placed_rect(&layout, &p(anchor, 0.0, 0.0), 100.0, 50.0);
            assert_eq!(
                (rect.x, rect.y, rect.w, rect.h),
                (x, y, 100.0, 50.0),
                "{anchor:?}"
            );
        }
        // Offset in theme units and clamping to the visible area.
        let rect = placed_rect(
            &layout,
            &p(DecorationAnchor::BottomCenter, 30.0, -40.0),
            100.0,
            50.0,
        );
        assert_eq!((rect.x, rect.y), (480.0, 710.0));
        let clamped = placed_rect(
            &layout,
            &p(DecorationAnchor::BottomRight, 5000.0, 5000.0),
            100.0,
            50.0,
        );
        assert_eq!((clamped.x, clamped.y), (900.0, 750.0));
        let clamped = placed_rect(
            &layout,
            &p(DecorationAnchor::TopLeft, -5000.0, -5000.0),
            100.0,
            50.0,
        );
        assert_eq!((clamped.x, clamped.y), (0.0, 0.0));
        // Stretch scales offset and element size in theme units.
        theme.screen.scaling = Scaling::Stretch;
        let layout = UiLayout::new(&theme, 2000.0, 1000.0);
        let rect = placed_rect(
            &layout,
            &p(DecorationAnchor::BottomCenter, 10.0, -20.0),
            layout.w(100.0),
            layout.h(50.0),
        );
        assert_eq!(
            (rect.x, rect.y, rect.w, rect.h),
            (920.0, 860.0, 200.0, 100.0)
        );
        // Fit anchors inside the letterboxed content area (y starts at 500).
        theme.screen.scaling = Scaling::Fit;
        let layout = UiLayout::new(&theme, 2000.0, 2000.0);
        assert_eq!(
            layout.area,
            Area {
                x: 0.0,
                y: 500.0,
                w: 2000.0,
                h: 1000.0
            }
        );
        let rect = placed_rect(
            &layout,
            &p(DecorationAnchor::BottomCenter, 10.0, -20.0),
            layout.w(100.0),
            layout.h(50.0),
        );
        assert_eq!(
            (rect.x, rect.y, rect.w, rect.h),
            (920.0, 1360.0, 200.0, 100.0)
        );
    }

    #[test]
    fn dialogue_box_default_is_unchanged_and_positioning_moves_it() {
        let mut theme = Theme::default();
        let layout = UiLayout::new(&theme, 1000.0, 800.0);
        let default = DialogueGeometry::new(&theme, &layout, false);
        // Legacy geometry: 24 px side margins, bottom margin 24, height 250.
        assert_eq!(
            default.box_rect,
            Area {
                x: 24.0,
                y: 800.0 - 24.0 - 250.0,
                w: 952.0,
                h: 250.0
            }
        );
        theme.dialogue.r#box.positioning = Some(vn_core::theme::Positioning {
            anchor: DecorationAnchor::BottomCenter,
            offset: vn_core::theme::Point { x: 0.0, y: -20.0 },
        });
        // Width None with positioning uses the full area width (margins ignored).
        let moved = DialogueGeometry::new(&theme, &layout, false);
        assert_eq!(
            moved.box_rect,
            Area {
                x: 0.0,
                y: 800.0 - 250.0 - 20.0,
                w: 1000.0,
                h: 250.0
            }
        );
        theme.dialogue.r#box.layout.width = Some(600.0);
        let moved = DialogueGeometry::new(&theme, &layout, false);
        assert_eq!(
            (moved.box_rect.x, moved.box_rect.y, moved.box_rect.w),
            (200.0, 530.0, 600.0)
        );
    }

    #[test]
    fn dialogue_continue_indicator_default_and_positioning() {
        let mut theme = Theme::default();
        let layout = UiLayout::new(&theme, 1000.0, 800.0);
        let box_rect = DialogueGeometry::new(&theme, &layout, false).box_rect;
        let legacy = dialogue_continue_rect(&theme, &layout, box_rect);
        let size = layout.w(theme.dialogue.continue_indicator.size);
        assert_eq!(
            legacy,
            Area {
                x: box_rect.x + box_rect.w - size - layout.w(14.0) - size * 0.5,
                y: box_rect.y + box_rect.h
                    - layout.h(QUICK_MENU_HEIGHT as f64)
                    - layout.h(12.0)
                    - size * 0.5,
                w: size,
                h: size,
            }
        );
        theme.dialogue.continue_indicator.positioning = Some(vn_core::theme::Positioning {
            anchor: DecorationAnchor::TopRight,
            offset: vn_core::theme::Point { x: -10.0, y: 20.0 },
        });
        let placed = dialogue_continue_rect(&theme, &layout, box_rect);
        assert_eq!((placed.x, placed.y), (1000.0 - size - 10.0, 20.0));
    }

    #[test]
    fn toast_legacy_geometry_is_pixel_identical_and_positioning_scales() {
        let mut theme = Theme::default();
        theme.screen.base_width = 1280;
        theme.screen.base_height = 720;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let legacy = toast_layout(&theme, &layout, 100.0, true, true, 3.0);
        // Old hard-coded toast: centered, 18 pad, 32 icon + 10 gap, 40 high.
        assert_eq!(
            legacy.rect,
            Area {
                x: 551.0,
                y: 368.0,
                w: 178.0,
                h: 40.0
            }
        );
        assert_eq!((legacy.text_x, legacy.text_baseline), (611.0, 394.0));
        assert_eq!(
            legacy.icon,
            Some(Area {
                x: 569.0,
                y: 372.0,
                w: 32.0,
                h: 32.0
            })
        );
        assert_eq!(legacy.font_size, 22);

        theme.toasts.padding = 10.0;
        theme.toasts.size = 20.0;
        theme.toasts.icon_size = 24.0;
        theme.toasts.gap = 6.0;
        theme.toasts.positioning = Some(vn_core::theme::Positioning {
            anchor: DecorationAnchor::TopCenter,
            offset: vn_core::theme::Point { x: 0.0, y: 16.0 },
        });
        let styled = toast_layout(&theme, &layout, 100.0, true, true, 3.0);
        // width = 100 + (24 + 6) + 20 = 150; height = max(24, 20) + 8 = 32.
        assert_eq!(
            styled.rect,
            Area {
                x: 565.0,
                y: 16.0,
                w: 150.0,
                h: 32.0
            }
        );
        // Stretch scaling doubles theme-unit offsets and sizes.
        theme.screen.scaling = Scaling::Stretch;
        let stretched = UiLayout::new(&theme, 2560.0, 1440.0);
        let styled = toast_layout(&theme, &stretched, 200.0, true, true, 3.0);
        assert_eq!(
            styled.rect,
            Area {
                x: 1130.0,
                y: 32.0,
                w: 300.0,
                h: 64.0
            }
        );

        // Non-uniform stretch: horizontal measures use layout.w, vertical use layout.h.
        theme.screen.scaling = Scaling::Stretch;
        let wide = UiLayout::new(&theme, 2560.0, 720.0);
        let non_uniform = toast_layout(&theme, &wide, 200.0, true, true, 3.0);
        assert_eq!(
            non_uniform.rect,
            Area {
                x: 1130.0,
                y: 16.0,
                w: 200.0 + (2.0 * 24.0 + 2.0 * 6.0) + 2.0 * (2.0 * 10.0),
                h: 32.0
            }
        );
        assert_eq!(
            non_uniform.icon,
            Some(Area {
                x: 1130.0 + 20.0,
                y: 20.0,
                w: 48.0,
                h: 24.0
            })
        );
        assert_eq!(non_uniform.text_x, 1130.0 + 20.0 + 48.0 + 12.0);
        assert_eq!(non_uniform.font_size, 20);

        // Small native canvas (Tauri preview): theme units stay 1:1, the toast
        // is clamped on screen instead of rendering at raw window coordinates.
        theme.toasts = vn_core::theme::ToastsStyle::default();
        theme.screen.scaling = Scaling::Native;
        let small = UiLayout::new(&theme, 320.0, 180.0);
        let tiny = toast_layout(&theme, &small, 100.0, true, true, 3.0);
        assert_eq!(
            tiny.rect,
            Area {
                x: 71.0,
                y: 30.0,
                w: 178.0,
                h: 40.0
            }
        );
        assert_eq!(tiny.text_baseline, 56.0);
        assert_eq!(
            tiny.icon,
            Some(Area {
                x: 89.0,
                y: 34.0,
                w: 32.0,
                h: 32.0
            })
        );

        // Fit scaling halves the default toast with the canvas (640×360).
        theme.toasts = vn_core::theme::ToastsStyle::default();
        theme.screen.scaling = Scaling::Fit;
        let fit = UiLayout::new(&theme, 640.0, 360.0);
        let fitted = toast_layout(&theme, &fit, 50.0, true, true, 3.0);
        assert_eq!(
            fitted.rect,
            Area {
                x: 275.5,
                y: 184.0,
                w: 89.0,
                h: 20.0
            }
        );
        assert_eq!(fitted.font_size, 11);
        assert_eq!(
            fitted.icon,
            Some(Area {
                x: 284.5,
                y: 186.0,
                w: 16.0,
                h: 16.0
            })
        );
    }
    #[test]
    fn quick_bar_positioning_moves_inline_and_drawer_in_layout_units() {
        let mut theme = Theme::default();
        let layout = UiLayout::new(&theme, 1000.0, 800.0);
        let default_rects = quick_menu_rects(&theme, &layout, 2);
        let default_drawer = quick_drawer_geometry(&theme, &layout, 2, 1.0);
        assert!(!default_rects.is_empty());

        theme.quick_bar.positioning = Some(vn_core::theme::Positioning {
            anchor: DecorationAnchor::TopRight,
            offset: vn_core::theme::Point { x: -30.0, y: 40.0 },
        });
        let moved = quick_menu_rects(&theme, &layout, 2);
        let strip_h = layout.h(QUICK_MENU_HEIGHT as f64);
        let block_w = layout.area.w - layout.w(theme.quick_bar.margin) * 2.0;
        let expected = placed_rect(
            &layout,
            theme.quick_bar.positioning.as_ref().unwrap(),
            block_w,
            strip_h,
        );
        assert_eq!(moved[0].x, expected.x);
        assert_eq!(moved[0].y, expected.y);
        assert_ne!(moved[0].y, default_rects[0].y);
        assert!(
            moved[0].x >= layout.area.x
                && moved[0].x + block_w <= layout.area.x + layout.area.w + 0.01
        );
        assert!(moved[0].y >= layout.area.y);

        let moved_drawer = quick_drawer_geometry(&theme, &layout, 2, 1.0);
        assert_ne!(moved_drawer.panel.y, default_drawer.panel.y);
        assert_eq!(moved_drawer.panel.y, expected.y);
        assert!(moved_drawer.panel.x >= layout.area.x);
        // Stretch scales the offset: 2× theme units on a 2000×1600 canvas.
        theme.screen.scaling = Scaling::Stretch;
        let stretched = UiLayout::new(&theme, 2000.0, 1600.0);
        let stretched_drawer = quick_drawer_geometry(&theme, &stretched, 2, 1.0);
        assert_eq!(stretched_drawer.panel.y, stretched.h(40.0));
    }
    #[test]
    fn dialogue_name_plate_grows_with_text_padding_and_border() {
        let mut theme = Theme::default();
        theme.dialogue.name.plate.color = Some("#3a1e2a".into());
        theme.dialogue.name.plate.border.color = Some("#e0a060".into());
        theme.dialogue.name.plate.border.width = 2.0;
        theme.dialogue.name.plate.padding.x = 10.0;
        theme.dialogue.name.plate.padding.y = 4.0;
        theme.dialogue.name.offset.x = 30.0;
        theme.dialogue.name.offset.y = 22.0;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let box_rect = DialogueGeometry::new(&theme, &layout, true).box_rect;
        let metrics = NameMetrics {
            width: 68.0,
            ascent: 20.0,
            descent: 7.0,
        };
        let geom = dialogue_name_geometry(&theme, &layout, box_rect, metrics);
        // Border is drawn inside the plate, so it is part of the inset too.
        assert_eq!(geom.plate.x, box_rect.x + 30.0);
        assert_eq!(geom.plate.y, box_rect.y + 22.0);
        assert_eq!(geom.plate.w, 68.0 + (10.0 + 2.0) * 2.0);
        assert_eq!(geom.plate.h, 20.0 + 7.0 + (4.0 + 2.0) * 2.0);
        assert_eq!(geom.text_x, geom.plate.x + 12.0);
        assert_eq!(geom.text_baseline_y, geom.plate.y + 6.0 + 20.0);
        assert!(geom.text_x >= geom.plate.x);
        assert!(geom.text_x + geom.text_w <= geom.plate.x + geom.plate.w + 0.001);
        assert!(geom.text_baseline_y - metrics.ascent >= geom.plate.y);
        assert!(geom.text_baseline_y + metrics.descent <= geom.plate.y + geom.plate.h + 0.001);
    }

    #[test]
    fn dialogue_name_plate_fits_zero_padding_theme_with_border() {
        // Classic Night over last-sunbeam: plate color/border with default 0 padding.
        let mut theme = Theme::default();
        theme.dialogue.name.plate.color = Some("#1c2438".into());
        theme.dialogue.name.plate.border.color = Some("#7896d2".into());
        theme.dialogue.name.plate.border.width = 2.0;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let box_rect = DialogueGeometry::new(&theme, &layout, true).box_rect;
        for text_w in [56.0, 512.0] {
            let metrics = NameMetrics {
                width: text_w,
                ascent: 20.0,
                descent: 7.0,
            };
            let geom = dialogue_name_geometry(&theme, &layout, box_rect, metrics);
            assert!(geom.text_x >= geom.plate.x + 2.0);
            assert!(geom.text_x + geom.text_w <= geom.plate.x + geom.plate.w - 2.0 + 0.001);
            assert!(geom.text_baseline_y - metrics.ascent >= geom.plate.y + 2.0);
            assert!(
                geom.text_baseline_y + metrics.descent <= geom.plate.y + geom.plate.h - 2.0 + 0.001
            );
        }
    }

    #[test]
    fn long_cyrillic_name_plate_is_clamped_and_ellipsized() {
        let mut theme = Theme::default();
        theme.dialogue.name.plate.color = Some("#3a1e2a".into());
        theme.dialogue.name.plate.border.color = Some("#e0a060".into());
        theme.dialogue.name.plate.border.width = 2.0;
        theme.dialogue.name.plate.padding.x = 10.0;
        theme.dialogue.name.plate.padding.y = 4.0;
        theme.dialogue.name.offset.x = 30.0;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let box_rect = DialogueGeometry::new(&theme, &layout, true).box_rect;
        let long_name = "Александра-Мария Воронцова-Дмитриева Александра-Мария Воронцова";
        let measure = |text: &str| -> f32 { text.chars().count() as f32 * 30.0 };
        let max_w = dialogue_name_max_text_w(&theme, &layout, box_rect);
        let fitted = fit_dialogue_name(long_name, max_w, measure);
        assert!(fitted.ends_with('…'));
        assert!(measure(&fitted) <= max_w);
        assert!(fitted.chars().count() < long_name.chars().count());
        let metrics = NameMetrics {
            width: measure(long_name),
            ascent: 20.0,
            descent: 7.0,
        };
        let geom = dialogue_name_geometry(&theme, &layout, box_rect, metrics);
        assert!(geom.plate.x + geom.plate.w <= box_rect.x + box_rect.w + 0.001);
        assert!(geom.plate.x + geom.plate.w <= layout.area.x + layout.area.w + 0.001);
        assert_eq!(geom.text_w, geom.max_text_w);
        assert!(geom.max_text_w < measure(long_name));
        // A tiny budget yields just an ellipsis (or empty) and never overflows.
        assert!(measure(&fit_dialogue_name(long_name, 1.0, measure)) <= 1.0);
    }

    #[test]
    fn dialogue_name_geometry_is_inside_plate_for_every_text_scale_and_scaling() {
        let mut theme = Theme::default();
        theme.dialogue.name.plate.color = Some("#3a1e2a".into());
        theme.dialogue.name.plate.border.color = Some("#e0a060".into());
        theme.dialogue.name.plate.border.width = 2.0;
        theme.dialogue.name.plate.padding.x = 10.0;
        theme.dialogue.name.plate.padding.y = 4.0;
        for scaling in [Scaling::Native, Scaling::Stretch, Scaling::Fit] {
            theme.screen.scaling = scaling;
            for viewport in [(1280.0, 720.0), (1024.0, 768.0), (1920.0, 1080.0)] {
                let layout = UiLayout::new(&theme, viewport.0, viewport.1);
                let mut first: Option<DialogueNameGeometry> = None;
                for text_scale in [0.5, 1.0, 1.25, 1.5, 2.0] {
                    let box_rect =
                        DialogueGeometry::with_text_scale(&theme, &layout, true, text_scale)
                            .box_rect;
                    let name_size = layout.font_size(theme.dialogue.name.text.size) as f32;
                    let metrics = NameMetrics {
                        width: 74.0 * layout.font_size(theme.dialogue.name.text.size) as f32 / 28.0,
                        ascent: name_size * 0.72,
                        descent: name_size * 0.26,
                    };
                    let geom = dialogue_name_geometry(&theme, &layout, box_rect, metrics);
                    assert!(geom.text_x >= geom.plate.x - 0.001);
                    assert!(
                        geom.text_x + geom.text_w <= geom.plate.x + geom.plate.w + 0.001,
                        "horizontal overflow scaling={scaling:?} viewport={viewport:?} scale={text_scale}"
                    );
                    assert!(geom.text_baseline_y - metrics.ascent >= geom.plate.y - 0.001);
                    assert!(
                        geom.text_baseline_y + metrics.descent
                            <= geom.plate.y + geom.plate.h + 0.001,
                        "vertical overflow scaling={scaling:?} viewport={viewport:?} scale={text_scale}"
                    );
                    assert!(geom.plate.x + geom.plate.w <= layout.area.x + layout.area.w + 0.001);
                    if let Some(prev) = first {
                        // Box-mode text_scale changes only dialogue text, not the name plate.
                        assert_eq!(geom, prev);
                    } else {
                        first = Some(geom);
                    }
                }
            }
        }
    }
    #[test]
    fn character_sprite_geometry_matches_legacy_slots_and_supports_close_ups() {
        use vn_core::{Position, PositionPreset};
        let (sw, sh) = (1280.0_f32, 720.0_f32);
        let aspect = 0.5_f32;
        let center = sprite_stage_rect(
            sw,
            sh,
            aspect,
            &Position::Preset(PositionPreset::Center),
            1.0,
        );
        // Pixel-identical to the pre-v8 center slot: height 0.8*h, feet at 0.92*h.
        assert!((center.h - 576.0).abs() < 0.001);
        assert!((center.w - 288.0).abs() < 0.001);
        assert!((center.y - 86.4).abs() < 0.001);
        assert!((center.x - 496.0).abs() < 0.001);
        let left = sprite_stage_rect(sw, sh, aspect, &Position::Preset(PositionPreset::Left), 1.0);
        let right = sprite_stage_rect(
            sw,
            sh,
            aspect,
            &Position::Preset(PositionPreset::Right),
            1.0,
        );
        assert!((left.x - (1280.0 * 0.18 - 144.0)).abs() < 0.001);
        assert!((right.x - (1280.0 * 0.82 - 144.0)).abs() < 0.001);
        let free_x = sprite_stage_rect(sw, sh, aspect, &Position::Free { x: 0.3 }, 1.0);
        assert!((free_x.x - (1280.0 * 0.3 - 144.0)).abs() < 0.001);
        assert!((free_x.y - 86.4).abs() < 0.001);

        // Free x/y and scale: bottom-centre anchor and uniform scaling.
        let moved = sprite_stage_rect(sw, sh, aspect, &Position::Point { x: 0.35, y: 0.55 }, 1.5);
        assert!((moved.h - 720.0 * 0.8 * 1.5).abs() < 0.001);
        assert!((moved.w - moved.h * aspect).abs() < 0.001);
        assert!((moved.x + moved.w * 0.5 - 1280.0 * 0.35).abs() < 0.001);
        assert!((moved.y + moved.h - 720.0 * 0.55).abs() < 0.001);

        // Close-up: feet dropped below the frame (y=2.2, scale=2.5) keeps the
        // upper part of the character visible on stage.
        let close_up = sprite_stage_rect(sw, sh, aspect, &Position::Point { x: 0.5, y: 2.2 }, 2.5);
        assert!((close_up.h - 1440.0).abs() < 0.001);
        assert!((close_up.y - 144.0).abs() < 0.001);
        assert!(
            close_up.y >= 0.0 && close_up.y < sh,
            "upper part must be visible"
        );
        assert!(close_up.y + close_up.h > sh, "feet are below the stage");
        let visible_top = close_up.y.max(0.0);
        let visible_bottom = (close_up.y + close_up.h).min(sh);
        assert!(visible_bottom - visible_top > 400.0);

        // x past the edges and defensive runtime clamping of invalid values.
        let off_left =
            sprite_stage_rect(sw, sh, aspect, &Position::Point { x: -0.5, y: 0.92 }, 1.0);
        assert!((off_left.x + off_left.w * 0.5 - (-640.0)).abs() < 0.001);
        let clamped = character_placement(&Position::Point { x: 9.0, y: 9.0 }, 99.0);
        assert_eq!(clamped, (1.5, 3.0, 4.0));
        let clamped_low = character_placement(&Position::Point { x: -9.0, y: -9.0 }, 0.0);
        assert_eq!(clamped_low, (-0.5, 0.0, 0.1));

        // Transition frame and camera transform stay centered and zoom together.
        let staged = sprite_frame_rect(center, -0.1, 0.05, 1.25, sw, sh);
        assert!((staged.w - center.w * 1.25).abs() < 0.001);
        assert!((staged.y + staged.h * 0.5 - (center.y + center.h * 0.5 + 36.0)).abs() < 0.001);
        let camera = vn_core::story::CameraState {
            zoom: 1.5,
            x: 0.5,
            y: 0.5,
        };
        let zoomed = sprite_camera_rect(center, sw, sh, sw, sh, camera);
        assert!((zoomed.w - center.w * 1.5).abs() < 0.001);
        assert!((zoomed.x + zoomed.w * 0.5 - (center.x + center.w * 0.5)).abs() < 0.001);
        // The visible (opaque) sub-rect uses the same final full rect.
        let bounds = OpaqueBounds {
            x: 0.2,
            y: 0.1,
            w: 0.5,
            h: 0.6,
        };
        let visible = sprite_visible_rect(moved, bounds);
        assert!((visible.x - (moved.x + moved.w * 0.2)).abs() < 0.001);
        assert!((visible.y - (moved.y + moved.h * 0.1)).abs() < 0.001);
        assert!((visible.w - moved.w * 0.5).abs() < 0.001);
        assert!((visible.h - moved.h * 0.6).abs() < 0.001);
    }

    #[test]
    fn a_hint_goes_under_the_answers_or_over_them() {
        let area = |x: f32, y: f32, w: f32, h: f32| Area { x, y, w, h };
        let screen = area(0.0, 0.0, 1280.0, 720.0);
        let hint = area(400.0, 380.0, 480.0, 40.0);
        let answers = |from: f32, count: usize| -> Vec<Area> {
            (0..count)
                .map(|i| area(260.0, from + i as f32 * 80.0, 760.0, 64.0))
                .collect()
        };
        let shift = |parts: &[Area]| shift_off(hint, parts, screen, 16.0);
        assert_eq!(shift(&[]), 0.0);
        assert_eq!(shift(&answers(500.0, 2)), 0.0);
        // Three in the middle: under the last (244 + 160 + 64 + 16).
        assert_eq!(hint.y + shift(&answers(244.0, 3)), 484.0);
        // Down to the bottom edge: over the first.
        assert_eq!(hint.y + shift(&answers(300.0, 5)), 244.0);
        // No room at all: the last line of the screen.
        assert_eq!(hint.y + shift(&answers(20.0, 9)), 680.0);
    }

    /// Letters as wide as in the game's own font, about.
    fn word_width(text: &str, size: u16) -> f32 {
        text.chars().count() as f32 * size as f32 * 0.56
    }

    const RU: [&str; 8] = [
        "История",
        "Пропуск",
        "Авто",
        "Сохранить",
        "Загрузить",
        "Быстро сохранить",
        "Быстро загрузить",
        "Настройки",
    ];

    fn check_row(theme: &Theme, layout: &UiLayout, words: &[&str]) -> QuickRow {
        let row = quick_row(theme, layout, words, &word_width);
        let equal = quick_menu_rects(theme, layout, words.len());
        let (first, last) = (equal[0], equal[equal.len() - 1]);
        assert!((row.rects[0].x - first.x).abs() < 0.01);
        let end = row.rects.last().unwrap();
        assert!(end.x + end.w <= last.x + last.w + 0.5);
        for pair in row.rects.windows(2) {
            let gap = pair[1].x - pair[0].x - pair[0].w;
            assert!((gap - layout.w(theme.quick_bar.gap)).abs() < 0.01);
        }
        for (rect, word) in row.rects.iter().zip(&row.words) {
            let free = rect.w - word_width(word, row.size);
            assert!(free >= layout.w(14.0) - 0.5, "{word}: {free}");
            assert_eq!((rect.y, rect.h), (first.y, first.h));
        }
        row
    }

    #[test]
    fn quick_words_that_fit_keep_buttons_of_one_width() {
        let theme = Theme::default();
        for (w, h) in [(1280.0, 720.0), (800.0, 450.0), (1920.0, 1080.0)] {
            let layout = UiLayout::new(&theme, w, h);
            let words = [
                "Backlog", "Skip", "Auto", "Save", "Load", "Q.Save", "Q.Load",
            ];
            let row = quick_row(&theme, &layout, &words, &word_width);
            assert_eq!(row.rects, quick_menu_rects(&theme, &layout, 7));
            assert_eq!(row.words, words);
            assert_eq!(row.size, layout.font_size(16.0));
        }
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        assert!(quick_row(&theme, &layout, &[], &word_width)
            .rects
            .is_empty());
    }

    /// An older theme's row moves only when a word doesn't fit; a new project
    /// also keeps the words 7 off the edges (@lead).
    #[test]
    fn a_word_close_to_the_edge_moves_the_row_only_in_a_new_theme() {
        let (old, mut new) = (Theme::default(), Theme::default());
        new.quick_bar.word_margin = 7.0;
        for (w, h) in [(1280.0, 720.0), (800.0, 450.0), (1920.0, 1080.0)] {
            let layout = UiLayout::new(&old, w, h);
            let equal = quick_menu_rects(&old, &layout, 8);
            let words = ["a", "b", "c", "d", "e", "long", "f", "g"];
            let row = |theme: &Theme, left: f32| {
                let width = |word: &str, size: u16| {
                    let whole = if word == "long" {
                        equal[0].w - layout.w(left as f64)
                    } else {
                        layout.w(40.0)
                    };
                    whole * size as f32 / layout.font_size(16.0) as f32
                };
                quick_row(theme, &layout, &words, &width)
            };
            // In all, on both sides of the word.
            for left in [0.0, 1.0, 3.0, 6.0, 12.0, 13.9] {
                assert_eq!(row(&old, left).rects, equal, "{w}: {left}");
                let moved = row(&new, left);
                assert!(moved.rects[5].w > equal[5].w, "{w}: {left}");
                assert_eq!(moved.size, layout.font_size(16.0));
            }
            assert_eq!(row(&new, 14.1).rects, equal);
            assert!(row(&old, -1.0).rects[5].w > equal[5].w);
        }
    }

    #[test]
    fn a_long_quick_word_gets_a_wider_button() {
        let mut theme = Theme::default();
        theme.quick_bar.button.text.size = 22.0;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let row = check_row(&theme, &layout, &RU);
        let equal = quick_menu_rects(&theme, &layout, 8)[0].w;
        assert_eq!((row.size, row.words[5].as_str()), (22, RU[5]));
        assert!(row.rects[5].w > equal && row.rects[2].w < equal);
        // The row still reaches the other end.
        let end = row.rects[7];
        assert!(
            (end.x + end.w - row.rects[0].x - 8.0 * equal - 7.0 * layout.w(theme.quick_bar.gap))
                .abs()
                < 0.5
        );
    }

    #[test]
    fn a_crowded_quick_row_gets_smaller_letters_and_then_cuts_the_longest() {
        let mut theme = Theme::default();
        theme.quick_bar.button.text.size = 40.0;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let row = check_row(&theme, &layout, &RU);
        assert!(row.size < 40 && row.size >= 12);
        assert_eq!(row.words, RU);

        let words = [
            "Авто",
            "Настройки",
            &"очень длинное слово ".repeat(12),
            &"w".repeat(150),
        ];
        let row = check_row(&theme, &layout, &words);
        assert_eq!(row.size, 12);
        assert_eq!(row.words[..2], words[..2]);
        assert!(row.words[2..].iter().all(|word| word.ends_with('…')));
        // Letters that are small already stay as they are.
        theme.quick_bar.button.text.size = 10.0;
        assert_eq!(check_row(&theme, &layout, &words).size, 10);
    }
}
