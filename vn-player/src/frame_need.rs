//! Whether the editor's preview has to draw one more frame.
//!
//! Drawing a picture that stands still costs several CPU cores on a machine
//! without a graphics card, so the preview page (`web/vn_preview.js`) asks
//! after every frame. The answer comes from two things: whether the last frames
//! drew the same picture, and whether something is timed that the picture does
//! not show yet. When in doubt, draw: an extra frame is better than a frozen
//! picture. Exported games never ask and draw every frame.

/// A picture is still once it has not changed for this long. Long enough for
/// work spread over several frames (fonts, thumbnails, pictures to decode).
pub const STILL_AFTER_MS: f64 = 300.0;

/// What runs on a clock and may change the picture later, although it looks the
/// same now.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Timed {
    /// The preview is a still: the story, menus and toasts wait for the editor.
    pub still: bool,
    /// Nobody sees the preview: only what the editor asks for is drawn, and
    /// what moves waits.
    pub resting: bool,
    /// The editor holds an effect part-way: its clock stands.
    pub scrubbed: bool,
    /// Text is being typed (or pauses), or the story is between two lines.
    pub typing: bool,
    /// Auto or skip goes on to the next line by itself.
    pub auto: bool,
    /// A toast goes away by itself.
    pub toast: bool,
    /// The splash pages turn by themselves.
    pub splash: bool,
    /// The jukebox plays: its clock ends the track.
    pub jukebox: bool,
    /// A transition, a camera move, a shake or an effect.
    pub moving: bool,
    /// Credits that scroll by themselves and are not at the end yet.
    pub credits: bool,
    /// A hotspot hint, or the wait before the next one.
    pub hint: bool,
    /// An animated picture with frames to come.
    pub frames: bool,
    /// Work left for the next frames: a capture, pictures to decode.
    pub work: bool,
}

pub fn frame_needed(unchanged_ms: f64, timed: &Timed) -> bool {
    if timed.resting {
        return timed.work;
    }
    let game = !timed.still
        && (timed.typing || timed.auto || timed.toast || timed.splash || timed.jukebox);
    let stage = !timed.scrubbed && timed.moving;
    // Not `unchanged_ms < STILL_AFTER_MS`: a clock gone wrong draws too.
    let unchanged = unchanged_ms >= STILL_AFTER_MS;
    !unchanged || game || stage || timed.credits || timed.hint || timed.frames || timed.work
}

/// Since when the picture has been the same.
#[derive(Clone, Copy, Debug, Default)]
pub struct PictureWatch {
    seen: Option<(u64, f64)>,
}

impl PictureWatch {
    /// The last frame drew the picture `print` (`None`: not known) at `now_ms`.
    /// Returns for how long it has been the same.
    pub fn unchanged_ms(&mut self, print: Option<u64>, now_ms: f64) -> f64 {
        match (self.seen, print) {
            (Some((seen, since)), Some(print)) if seen == print => now_ms - since,
            _ => {
                self.seen = print.map(|print| (print, now_ms));
                0.0
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LONG: f64 = 60_000.0;

    #[test]
    fn a_changing_picture_is_drawn_and_a_still_one_is_not() {
        let timed = Timed::default();
        assert!(frame_needed(0.0, &timed));
        assert!(frame_needed(STILL_AFTER_MS - 1.0, &timed));
        assert!(!frame_needed(STILL_AFTER_MS, &timed));
        assert!(!frame_needed(LONG, &timed));
        assert!(frame_needed(f64::NAN, &timed));
        assert!(frame_needed(-LONG, &timed));
    }

    #[test]
    fn what_is_timed_keeps_the_game_drawing_under_a_still_picture() {
        type Set = fn(&mut Timed);
        let everywhere: [(&str, Set); 5] = [
            ("moving", |timed| timed.moving = true),
            ("credits", |timed| timed.credits = true),
            ("hint", |timed| timed.hint = true),
            ("frames", |timed| timed.frames = true),
            ("work", |timed| timed.work = true),
        ];
        let game_only: [(&str, Set); 5] = [
            ("typing", |timed| timed.typing = true),
            ("auto", |timed| timed.auto = true),
            ("toast", |timed| timed.toast = true),
            ("splash", |timed| timed.splash = true),
            ("jukebox", |timed| timed.jukebox = true),
        ];
        for still in [false, true] {
            for (name, set) in everywhere {
                let mut timed = Timed {
                    still,
                    ..Default::default()
                };
                set(&mut timed);
                assert!(frame_needed(LONG, &timed), "{name}, still: {still}");
            }
            for (name, set) in game_only {
                let mut timed = Timed {
                    still,
                    ..Default::default()
                };
                set(&mut timed);
                assert_eq!(frame_needed(LONG, &timed), !still, "{name}, still: {still}");
            }
        }
    }

    #[test]
    fn a_resting_preview_only_finishes_its_work() {
        let everything = Timed {
            resting: true,
            typing: true,
            auto: true,
            toast: true,
            splash: true,
            jukebox: true,
            moving: true,
            credits: true,
            hint: true,
            frames: true,
            ..Default::default()
        };
        for unchanged in [0.0, LONG] {
            assert!(!frame_needed(unchanged, &everything));
            let work = Timed {
                work: true,
                ..everything
            };
            assert!(frame_needed(unchanged, &work));
        }
    }

    #[test]
    fn an_effect_held_part_way_is_a_still_picture() {
        let timed = Timed {
            still: true,
            scrubbed: true,
            moving: true,
            ..Default::default()
        };
        assert!(!frame_needed(LONG, &timed));
        assert!(frame_needed(0.0, &timed));
    }

    #[test]
    fn the_watch_counts_from_the_last_change() {
        let mut watch = PictureWatch::default();
        assert_eq!(watch.unchanged_ms(Some(1), 100.0), 0.0);
        assert_eq!(watch.unchanged_ms(Some(1), 150.0), 50.0);
        assert_eq!(watch.unchanged_ms(Some(2), 200.0), 0.0);
        assert_eq!(watch.unchanged_ms(Some(2), 900.0), 700.0);
        // Not known: never still.
        assert_eq!(watch.unchanged_ms(None, 2000.0), 0.0);
        assert_eq!(watch.unchanged_ms(None, 9000.0), 0.0);
        assert_eq!(watch.unchanged_ms(Some(2), 9500.0), 0.0);
    }
}
