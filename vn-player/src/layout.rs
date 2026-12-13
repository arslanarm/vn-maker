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
        let box_h = layout.h(box_layout.height);
        let box_y = match box_layout.anchor {
            Anchor::Bottom => area.y + area.h - layout.h(box_layout.bottom) - box_h,
            Anchor::Center => area.y + (area.h - box_h) * 0.5,
        };
        let padding = &box_style.padding;
        let inner_x = box_x + layout.w(padding.left);
        let inner_y = box_y + layout.h(padding.top);
        let inner_w = (box_w - layout.w(padding.left + padding.right)).max(1.0);
        let inner_h = (box_h - layout.h(padding.top + padding.bottom)).max(1.0);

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
}
