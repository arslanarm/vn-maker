//! Dialogue-box layout maths, kept free of macroquad so it is unit-testable.

/// Height of the dialogue box in pixels.
pub const BOX_HEIGHT: f32 = 210.0;
/// Height of one text line (and the speaker-name line) in pixels.
pub const LINE_HEIGHT: f32 = 40.0;
/// Padding above the speaker/text in pixels.
pub const TEXT_TOP_PAD: f32 = 20.0;
/// Padding below the last text line in pixels (room for descenders and the
/// "more" marker).
pub const BOX_BOTTOM_PAD: f32 = 20.0;

/// How many text lines fit in the box, given whether a speaker-name line is
/// drawn above the text. The speaker line occupies its own [`LINE_HEIGHT`], so
/// a named line fits one fewer text line than narration.
pub fn text_max_lines(speaker: bool) -> usize {
    let reserved = TEXT_TOP_PAD + BOX_BOTTOM_PAD + if speaker { LINE_HEIGHT } else { 0.0 };
    (((BOX_HEIGHT - reserved) / LINE_HEIGHT).floor()).max(1.0) as usize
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
                last_baseline <= BOX_HEIGHT - BOX_BOTTOM_PAD,
                "speaker={speaker}: last baseline {last_baseline} below the text area"
            );
        }
    }
}
