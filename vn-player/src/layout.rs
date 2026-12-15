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

use vn_core::theme::{Anchor, Scaling, Theme};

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
        let padding = &box_style.padding;
        let inner_x = box_x + layout.w(padding.left);
        let inner_y = box_y + layout.h(padding.top);
        let inner_w = (box_w - layout.w(padding.left + padding.right)).max(1.0);
        // The box-bottom quick menu lives in the bottom padding. Reserve at
        // least its height even for themes with a smaller padding, so text and
        // the strip cannot overlap.
        let quick_reserve = match theme.quick_bar.position {
            vn_core::theme::QuickPosition::BoxBottom if theme.quick_bar.enabled => {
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
}

/// Quick-menu button rectangles for `count` visible buttons, clamped to the
/// visible area and kept inside the dialogue box when positioned there.
pub fn quick_menu_rects(theme: &Theme, layout: &UiLayout, count: usize) -> Vec<Area> {
    if count == 0 || !theme.quick_bar.enabled {
        return Vec::new();
    }
    let quick = &theme.quick_bar;
    let area = layout.area;
    let margin = layout.w(quick.margin);
    let gap = layout.w(quick.gap);
    let strip_h = layout.h(QUICK_MENU_HEIGHT as f64);
    let (mut inner_x, mut inner_w, mut y) = match quick.position {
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
}
