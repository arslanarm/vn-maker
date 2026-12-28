//! History (backlog) geometry: how tall an entry is and which entries are on
//! the screen. Input and drawing both ask here, so they never disagree. No
//! fonts: the caller measures the text.
//!
//! History scrolls by whole entries. An entry taller than the screen scrolls
//! by its lines first, so that its end can be read too.

use std::collections::HashMap;
use std::rc::Rc;

/// Sizes that all entries share, in pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Metrics {
    /// Height History has for its entries.
    pub room: f32,
    /// Name line to the first line of text, for letters of the usual size.
    pub name_gap: f32,
    /// Last line of text to the next name.
    pub tail: f32,
    /// Letter size of History text.
    pub letters: f32,
    /// Added to a line's largest letters to get its step.
    pub spacing: f32,
}

impl Metrics {
    /// `unit` is one theme unit of height. `plain` is the letter size without
    /// the player's text scale and `letters` the size with it: the gaps grow
    /// with the letters and are never less than the fixed ones.
    pub fn new(room: f32, unit: f32, plain: f32, letters: f32, spacing: f32) -> Self {
        let growth = letters / plain.max(1.0);
        Metrics {
            room,
            name_gap: 26.0 * unit * growth.max(1.0),
            tail: 36.0 * unit + (letters - plain).max(0.0),
            letters,
            spacing,
        }
    }

    /// Name line to the first drawn line of text, whose largest letters are `size`.
    fn first(&self, size: f32) -> f32 {
        self.name_gap * (size / self.letters.max(1.0)).max(1.0)
    }

    /// Previous line of text to a line whose largest letters are `size`.
    fn step(&self, size: f32) -> f32 {
        (size + self.spacing).max(1.0)
    }

    /// Baselines of an entry's lines, counted from its name line. `lines` holds
    /// the largest letter size of every line.
    pub fn baselines(&self, lines: &[f32]) -> Vec<f32> {
        let mut y = 0.0;
        lines
            .iter()
            .enumerate()
            .map(|(index, &size)| {
                y += if index == 0 {
                    self.first(size)
                } else {
                    self.step(size)
                };
                y
            })
            .collect()
    }

    /// Height of an entry; an entry without text is as tall as one with one line.
    pub fn height(&self, lines: &[f32]) -> f32 {
        let text = self.baselines(lines).last().copied();
        text.unwrap_or(self.name_gap) + self.tail
    }

    /// The first line an entry can be scrolled to: 0 when it fits as a whole.
    fn last_top_line(&self, lines: &[f32]) -> usize {
        (0..lines.len())
            .find(|&top| self.height(&lines[top..]) <= self.room)
            .unwrap_or(lines.len().saturating_sub(1))
    }

    /// How many lines of an entry fit into `room`.
    fn lines_in(&self, lines: &[f32], room: f32) -> usize {
        self.baselines(lines)
            .iter()
            .take_while(|&&y| y + self.tail <= room)
            .count()
    }
}

/// What is at the top of History: an entry and its first line on the screen.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Position {
    pub entry: usize,
    pub line: usize,
}

impl Position {
    /// The newest entries. Every use brings it back to the real last position.
    pub const END: Position = Position {
        entry: usize::MAX,
        line: usize::MAX,
    };
}

/// An entry on the screen: which of its lines, and how far below the top.
#[derive(Clone, Debug, PartialEq)]
pub struct Shown {
    pub entry: usize,
    pub lines: std::ops::Range<usize>,
    pub y: f32,
}

/// History of `count` entries. `measure` measures one entry (the largest letter
/// size of every line); only entries near the screen are measured.
pub struct Window<F: FnMut(usize) -> Vec<f32>> {
    metrics: Metrics,
    count: usize,
    measure: F,
    /// Entries measured so far: laying text out is the slow part.
    measured: HashMap<usize, Rc<[f32]>>,
}

impl<F: FnMut(usize) -> Vec<f32>> Window<F> {
    pub fn new(metrics: Metrics, count: usize, measure: F) -> Self {
        Window {
            metrics,
            count,
            measure,
            measured: HashMap::new(),
        }
    }

    fn lines(&mut self, entry: usize) -> Rc<[f32]> {
        let measure = &mut self.measure;
        let lines = self.measured.entry(entry);
        lines.or_insert_with(|| measure(entry).into()).clone()
    }

    /// The furthest position: the last entry is on the screen to its end.
    pub fn last(&mut self) -> Position {
        let mut used = 0.0;
        for entry in (0..self.count).rev() {
            let lines = self.lines(entry);
            used += self.metrics.height(&lines);
            if used > self.metrics.room {
                return if entry + 1 == self.count {
                    Position {
                        entry,
                        line: self.metrics.last_top_line(&lines),
                    }
                } else {
                    Position {
                        entry: entry + 1,
                        line: 0,
                    }
                };
            }
        }
        Position::default()
    }

    /// The same position, or the nearest one that exists.
    pub fn clamp(&mut self, position: Position) -> Position {
        let last = self.last();
        if position >= last {
            return last;
        }
        let lines = self.lines(position.entry);
        Position {
            line: position.line.min(self.metrics.last_top_line(&lines)),
            ..position
        }
    }

    fn next(&mut self, position: Position) -> Position {
        let lines = self.lines(position.entry);
        if position.line < self.metrics.last_top_line(&lines) {
            Position {
                line: position.line + 1,
                ..position
            }
        } else {
            Position {
                entry: position.entry + 1,
                line: 0,
            }
        }
    }

    fn previous(&mut self, position: Position) -> Position {
        if position.line > 0 {
            return Position {
                line: position.line - 1,
                ..position
            };
        }
        let Some(entry) = position.entry.checked_sub(1) else {
            return position;
        };
        let lines = self.lines(entry);
        Position {
            entry,
            line: self.metrics.last_top_line(&lines),
        }
    }

    /// Moves by `steps` positions, down when positive.
    pub fn scroll(&mut self, position: Position, steps: i32) -> Position {
        let last = self.last();
        let mut position = self.clamp(position);
        for _ in 0..steps.unsigned_abs() {
            if steps > 0 && position == last {
                break;
            }
            let next = if steps > 0 {
                self.next(position).min(last)
            } else {
                self.previous(position)
            };
            if next == position {
                break;
            }
            position = next;
        }
        position
    }

    /// The first text below the screen when `position` is at its top.
    fn below(&mut self, position: Position) -> Position {
        let Some(end) = self.shown(position).pop() else {
            return position;
        };
        if end.lines.end < self.lines(end.entry).len() {
            Position {
                entry: end.entry,
                line: end.lines.end,
            }
        } else {
            Position {
                entry: end.entry + 1,
                line: 0,
            }
        }
    }

    /// Moves by a screen, at least one position; nothing is skipped unseen.
    pub fn page(&mut self, position: Position, down: bool) -> Position {
        let start = self.clamp(position);
        let below = self.below(start);
        let mut position = start;
        loop {
            let next = self.scroll(position, if down { 1 } else { -1 });
            let too_far = if down {
                next > below
            } else {
                self.below(next) < start
            };
            if next == position || (too_far && position != start) {
                return position;
            }
            position = next;
        }
    }

    /// Baselines of an entry's lines on the screen, counted from its name line.
    pub fn baselines(&mut self, entry: usize, lines: std::ops::Range<usize>) -> Vec<f32> {
        let sizes = self.lines(entry);
        self.metrics.baselines(&sizes[lines])
    }

    /// What to draw. Entries are shown whole; only one taller than the screen
    /// is shown in part.
    pub fn shown(&mut self, position: Position) -> Vec<Shown> {
        let top = self.clamp(position);
        let mut out = Vec::new();
        let mut y = 0.0;
        for entry in top.entry..self.count {
            let lines = self.lines(entry);
            let from = if entry == top.entry { top.line } else { 0 };
            let rest = &lines[from.min(lines.len())..];
            let height = self.metrics.height(rest);
            let left = self.metrics.room - y;
            if height <= left {
                out.push(Shown {
                    entry,
                    lines: from..lines.len(),
                    y,
                });
                y += height;
                continue;
            }
            let taller = self.metrics.height(&lines) > self.metrics.room;
            let mut fit = self.metrics.lines_in(rest, left);
            if out.is_empty() {
                fit = fit.max(1);
            }
            if fit > 0 && (taller || out.is_empty()) {
                out.push(Shown {
                    entry,
                    lines: from..(from + fit).min(lines.len()),
                    y,
                });
            }
            break;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 1280×720 at text scale `scale`: letters 22, spacing 10.
    fn metrics(scale: f32) -> Metrics {
        Metrics::new(720.0 * 0.72, 1.0, 22.0, (22.0 * scale).round(), 10.0)
    }

    fn window(metrics: Metrics, entries: &[usize]) -> Window<impl FnMut(usize) -> Vec<f32> + '_> {
        Window::new(metrics, entries.len(), move |entry| {
            vec![metrics.letters; entries[entry]]
        })
    }

    fn at(entry: usize, line: usize) -> Position {
        Position { entry, line }
    }

    /// The count before entries had heights of their own.
    fn visible_before(height: f32, unit: f32) -> usize {
        ((height * 0.72) / (62.0 * unit)).floor() as usize
    }

    #[test]
    fn nothing_changes_for_entries_of_one_line() {
        for (height, unit) in [(720.0, 1.0), (1080.0, 1.5)] {
            let size = (22.0f32 * unit).round();
            let m = Metrics::new(height * 0.72, unit, size, size, 10.0 * unit);
            let visible = visible_before(height, unit);
            for count in [0, 1, visible, visible + 1, 40] {
                let mut w = Window::new(m, count, |_| vec![size]);
                let last = count.saturating_sub(visible);
                assert_eq!(w.last(), at(last, 0), "{height} {count}");
                assert_eq!(w.clamp(Position::END), at(last, 0));
                for start in 0..=last {
                    let shown = w.shown(at(start, 0));
                    assert_eq!(shown.len(), count.min(visible));
                    for (index, item) in shown.iter().enumerate() {
                        assert_eq!(item.entry, start + index);
                        assert_eq!(item.lines, 0..1);
                        assert!((item.y - index as f32 * 62.0 * unit).abs() < 0.01);
                    }
                    assert_eq!(
                        w.page(at(start, 0), true).entry,
                        (start + visible).min(last)
                    );
                    assert_eq!(
                        w.page(at(start, 0), false).entry,
                        start.saturating_sub(visible)
                    );
                }
            }
            assert!((m.baselines(&[size])[0] - 26.0 * unit).abs() < 0.01);
        }
    }

    #[test]
    fn a_wrapped_entry_takes_room_and_the_last_one_is_whole() {
        let entries = [1, 1, 1, 1, 1, 1, 1, 3];
        let mut w = window(metrics(1.0), &entries);
        // 7 × 62 + 62 + 2 × 32 = 560 > 518: the first entry is out.
        assert_eq!(w.last(), at(1, 0));
        let shown = w.shown(Position::END);
        assert_eq!(shown.len(), 7);
        assert_eq!(shown[6].lines, 0..3);
        // From the top, an entry that does not fit whole is not drawn in part.
        assert_eq!(w.shown(at(0, 0)).len(), 7);
    }

    #[test]
    fn an_entry_taller_than_the_screen_is_read_to_its_end() {
        for entries in [vec![40], vec![1, 40, 1], vec![1, 1, 40], vec![40, 40]] {
            for scale in [1.0, 1.5] {
                let mut w = window(metrics(scale), &entries);
                for page in [false, true] {
                    for down in [true, false] {
                        let end = w.last();
                        let (mut position, goal) = if down {
                            (at(0, 0), end)
                        } else {
                            (end, at(0, 0))
                        };
                        let mut seen: Vec<Vec<bool>> =
                            entries.iter().map(|&lines| vec![false; lines]).collect();
                        for _ in 0..200 {
                            for item in w.shown(position) {
                                for line in item.lines {
                                    seen[item.entry][line] = true;
                                }
                            }
                            if position == goal {
                                break;
                            }
                            let next = if page {
                                w.page(position, down)
                            } else {
                                w.scroll(position, if down { 1 } else { -1 })
                            };
                            assert_ne!(next, position, "stuck: {entries:?} {position:?}");
                            position = next;
                        }
                        assert_eq!(position, goal);
                        assert!(
                            seen.iter().flatten().all(|&line| line),
                            "lost a line: {entries:?} scale {scale} page {page} down {down}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn everything_drawn_stays_inside_the_room() {
        let entries = [1, 40, 2, 1, 9, 3, 1, 1, 12, 1];
        for scale in [1.0, 1.25, 1.5] {
            let m = metrics(scale);
            let mut w = window(m, &entries);
            let mut position = at(0, 0);
            loop {
                let shown = w.shown(position);
                assert!(!shown.is_empty());
                for item in &shown {
                    let height = m.height(&vec![m.letters; item.lines.len()]);
                    assert!(item.y + height <= m.room + 0.01, "{position:?} {item:?}");
                }
                let next = w.scroll(position, 1);
                if next == position {
                    break;
                }
                position = next;
            }
            let shown = w.shown(position);
            let end = shown.last().unwrap();
            assert_eq!((end.entry, end.lines.end), (9, 1));
        }
    }

    #[test]
    fn larger_letters_move_the_text_away_from_the_name() {
        let plain = metrics(1.0);
        let large = metrics(1.5);
        assert_eq!(plain.baselines(&[22.0]), vec![26.0]);
        assert_eq!(large.baselines(&[33.0]), vec![39.0]);
        assert_eq!(plain.height(&[22.0]), 62.0);
        assert_eq!(large.height(&[33.0]), 39.0 + 36.0 + 11.0);
        // The largest letters of a line decide its step; small ones never
        // pull a line up to the name.
        assert_eq!(
            plain.baselines(&[44.0, 22.0, 44.0]),
            vec![52.0, 84.0, 138.0]
        );
        assert_eq!(plain.baselines(&[11.0]), vec![26.0]);
    }

    #[test]
    fn a_position_from_another_window_size_is_brought_back() {
        let entries = [1, 40, 1];
        let mut w = window(metrics(1.0), &entries);
        assert_eq!(w.clamp(at(0, 7)), at(0, 0));
        let last_line = w.clamp(at(1, 1000));
        assert!(last_line.line < 40 && last_line.line > 0);
        let mut empty = window(metrics(1.0), &[]);
        assert_eq!(empty.clamp(Position::END), at(0, 0));
        assert_eq!(empty.scroll(at(3, 0), 1), at(0, 0));
        assert!(empty.shown(Position::END).is_empty());
    }
}
