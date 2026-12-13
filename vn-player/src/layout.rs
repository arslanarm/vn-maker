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
