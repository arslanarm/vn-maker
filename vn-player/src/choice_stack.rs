//! Where a choice's answer buttons are and how big their letters are
//! (#qxb2xerh). Pure rules: the caller says how many rows each answer takes at
//! a letter size, so drawing, input, sounds and the editor's frames agree.
//!
//! A button is as tall as its rows need. A column taller than the screen is
//! brought back in steps, each only when the one before is not enough: the
//! gaps shrink, then the room around the words, then the letters of all
//! answers. Nothing is cut and no answer leaves the screen. Answers that grew
//! or shrank also keep `EDGE` from its top and bottom.
use crate::layout::{Area, UiLayout};
use vn_core::theme::{Choices, LayoutDirection};

/// From one row's baseline to the next, in letter sizes.
pub const ROW_STEP: f32 = 1.25;
/// The least gap between answers and the least room above and below the words
/// of one, in theme pixels (as `MENU_MIN_GAP`).
const LEAST_GAP: f64 = 6.0;
const LEAST_PAD: f64 = 6.0;
/// Room kept above and below the answers, in theme pixels. Not for those that
/// fit the screen as the theme sizes them: they stay where every game has them.
const EDGE: f64 = 24.0;
/// Words this much taller than their button still count as inside it, in theme
/// pixels: two rows of 26 on 58 take 58.5.
const SLACK: f64 = 1.0;
/// Room between the answers and a dialogue box that stays, in theme pixels.
const BESIDE: f64 = 16.0;
/// Rounding must not count as leaving the screen.
const EPSILON: f32 = 0.01;

/// The answer buttons of one choice.
#[derive(Clone, Debug, PartialEq)]
pub struct ChoiceStack {
    pub rects: Vec<Area>,
    /// Letter size of all answers, in theme pixels.
    pub size: f64,
}

/// Height of `rows` rows of letters `size` tall, from the top of the first row
/// to the baseline of the last. An empty answer keeps one row.
pub fn rows_height(rows: usize, size: f32) -> f32 {
    size + rows.saturating_sub(1) as f32 * ROW_STEP * size
}

/// The stack for answers read at `text_scale` (the player's setting).
/// `rows(size, width)` tells how many rows each answer takes on a button
/// `width` window pixels wide with letters of `size` theme pixels.
pub fn fit(
    choices: &Choices,
    layout: &UiLayout,
    text_scale: f64,
    count: usize,
    mut rows: impl FnMut(f64, f32) -> Vec<usize>,
) -> ChoiceStack {
    let theme_size = choices.button.text.size;
    let mut size = theme_size * text_scale.clamp(1.0, 1.5);
    if count == 0 {
        return ChoiceStack {
            rects: Vec::new(),
            size,
        };
    }
    let columns = Columns::new(choices, layout, count);
    // Decided at the size asked for: smaller letters may fit the usual button
    // again, but the answers are no longer as the theme sizes them.
    let mut kept_clear = None;
    loop {
        let rows = rows(size, columns.w);
        let tall = |index: usize| {
            rows_height(
                rows.get(index).copied().unwrap_or(1),
                size as f32 * layout.font_scale,
            )
        };
        let words: Vec<f32> = (0..count).map(tall).collect();
        let last = size <= 1.0;
        let edge = *kept_clear.get_or_insert_with(|| columns.edge(choices, layout, &words));
        if let Some((heights, gap)) = columns.heights(choices, layout, &words, edge, last) {
            return ChoiceStack {
                rects: columns.place(choices, layout, &heights, gap, edge),
                size,
            };
        }
        size = smaller(size, theme_size);
    }
}

/// The stack beside a dialogue box that stays on screen while the player picks
/// (`choices.keep_last_line`): in the largest free room above, below or between
/// `kept` (the box, a name plate that stands out of it, the quick menu), with
/// `position` counted within that room. The gaps shrink and the room around the
/// words, never the letters: their size may be the player's own setting. `None`:
/// the answers don't fit, the box goes and [`fit`] has the whole screen.
pub fn fit_beside(
    choices: &Choices,
    layout: &UiLayout,
    text_scale: f64,
    count: usize,
    kept: &[Area],
    mut rows: impl FnMut(f64, f32) -> Vec<usize>,
) -> Option<ChoiceStack> {
    let size = choices.button.text.size * text_scale.clamp(1.0, 1.5);
    let room = UiLayout {
        area: room_beside(layout, kept)?,
        ..*layout
    };
    if count == 0 {
        return None;
    }
    let columns = Columns::new(choices, &room, count);
    let rows = rows(size, columns.w);
    let words: Vec<f32> = (0..count)
        .map(|index| {
            let rows = rows.get(index).copied().unwrap_or(1);
            rows_height(rows, size as f32 * layout.font_scale)
        })
        .collect();
    let (heights, gap) = columns.heights(choices, &room, &words, 0.0, false)?;
    Some(ChoiceStack {
        rects: columns.place(choices, &room, &heights, gap, 0.0),
        size,
    })
}

/// The tallest strip of the screen clear of `kept` and of the screen's edge.
/// `None` when nothing is left.
pub fn room_beside(layout: &UiLayout, kept: &[Area]) -> Option<Area> {
    let area = layout.area;
    let (edge, beside) = (layout.h(EDGE), layout.h(BESIDE));
    let mut taken: Vec<(f32, f32)> = kept
        .iter()
        .map(|rect| (rect.y - beside, rect.y + rect.h + beside))
        .collect();
    taken.sort_by(|a, b| a.0.total_cmp(&b.0));
    let bottom = area.y + area.h - edge;
    taken.push((bottom, bottom));
    let mut from = area.y + edge;
    let mut best: Option<(f32, f32)> = None;
    for (top, end) in taken {
        let h = top.min(bottom) - from;
        if h > best.map_or(0.0, |(_, h)| h) {
            best = Some((from, h));
        }
        from = from.max(end);
    }
    best.map(|(y, h)| Area { y, h, ..area })
}

/// Whether the letters had to become smaller than the theme's: the author has
/// written more than the screen holds. Ask at text scale 1.0, the player's own
/// setting is not the author's fault.
pub fn is_crowded(choices: &Choices, stack: &ChoiceStack) -> bool {
    stack.size + 1e-6 < choices.button.text.size
}

/// The next letter size to try: whole theme pixels, so two windows never settle
/// on different ones, and the theme's own size on the way.
fn smaller(size: f64, theme_size: f64) -> f64 {
    let next = (size.ceil() - 1.0).max(1.0);
    if size > theme_size && next < theme_size {
        theme_size
    } else {
        next
    }
}

/// What does not depend on the words: every button's width and its left edge.
struct Columns {
    vertical: bool,
    w: f32,
    x: Vec<f32>,
}

impl Columns {
    fn new(choices: &Choices, layout: &UiLayout, count: usize) -> Self {
        let area = layout.area;
        let block_w = (area.w * choices.width as f32).min(layout.w(choices.max_width));
        let centre = area.x + area.w * choices.position.x as f32;
        let left = |total: f32| {
            (centre - total / 2.0).clamp(area.x, (area.x + area.w - total).max(area.x))
        };
        if matches!(choices.layout, LayoutDirection::Vertical) {
            return Columns {
                vertical: true,
                w: block_w,
                x: vec![left(block_w); count],
            };
        }
        let gap = layout.h(choices.gap);
        let gap_total = (count - 1) as f32 * gap;
        let mut w = block_w;
        if w * count as f32 + gap_total > area.w * 0.92 {
            w = ((area.w * 0.92 - gap_total) / count as f32).max(1.0);
        }
        let x0 = left(w * count as f32 + gap_total);
        Columns {
            vertical: false,
            w,
            x: (0..count).map(|i| x0 + i as f32 * (w + gap)).collect(),
        }
    }

    /// Room to keep above and below the answers, in window pixels.
    fn edge(&self, choices: &Choices, layout: &UiLayout, words: &[f32]) -> f32 {
        let height = layout.h(choices.height);
        let gaps = (words.len() as f32 - 1.0) * layout.h(choices.gap);
        let total = if self.vertical {
            words.len() as f32 * height + gaps
        } else {
            height
        };
        let grown = words.iter().any(|words| *words > height + layout.h(SLACK));
        if !grown && total <= layout.area.h + EPSILON {
            0.0
        } else {
            layout.h(EDGE).min(layout.area.h / 4.0)
        }
    }

    /// Button heights and the gap between them for words `words` tall, or
    /// `None` when they don't fit the screen less `edge` at the top and the
    /// bottom, and the letters must be smaller.
    /// `last`: they can't be, so everything shrinks alike.
    fn heights(
        &self,
        choices: &Choices,
        layout: &UiLayout,
        words: &[f32],
        edge: f32,
        last: bool,
    ) -> Option<(Vec<f32>, f32)> {
        let height = layout.h(choices.height);
        let least_pad = layout.h(LEAST_PAD);
        let letters = choices.button.text.size as f32 * layout.font_scale;
        let pad = ((height - letters) / 2.0).max(least_pad);
        let wanted = |words: &f32| {
            if *words <= height + layout.h(SLACK) {
                height
            } else {
                words + pad * 2.0
            }
        };
        let least = |words: &f32| wanted(words).min(words + least_pad * 2.0);
        let mut full: Vec<f32> = words.iter().map(wanted).collect();
        let mut tight: Vec<f32> = words.iter().map(least).collect();
        let (mut gap, mut gaps) = (layout.h(choices.gap), words.len() as f32 - 1.0);
        if !self.vertical {
            // A row stays even: every button is as tall as the tallest one.
            full = vec![full.iter().copied().fold(0.0, f32::max)];
            tight = vec![tight.iter().copied().fold(0.0, f32::max)];
            gaps = 0.0;
        }
        let (all, least): (f32, f32) = (full.iter().sum(), tight.iter().sum());
        let room = layout.area.h - edge * 2.0;
        let least_gap = gap.min(layout.h(LEAST_GAP));
        let mut heights = full.clone();
        if all + gaps * gap > room + EPSILON {
            if all + gaps * least_gap <= room + EPSILON {
                gap = (room - all).max(0.0) / gaps.max(1.0);
            } else if least + gaps * least_gap <= room + EPSILON {
                gap = least_gap;
                let kept = (room - gaps * gap - least) / (all - least).max(EPSILON);
                for (height, tight) in heights.iter_mut().zip(&tight) {
                    *height = tight + (*height - tight) * kept.clamp(0.0, 1.0);
                }
            } else if last {
                let shrink = room / (least + gaps * least_gap);
                gap = least_gap * shrink;
                heights = tight.iter().map(|height| height * shrink).collect();
            } else {
                return None;
            }
        }
        if !self.vertical {
            heights = vec![heights[0]; words.len()];
        }
        Some((heights, gap))
    }

    fn place(
        &self,
        choices: &Choices,
        layout: &UiLayout,
        heights: &[f32],
        gap: f32,
        edge: f32,
    ) -> Vec<Area> {
        let area = layout.area;
        let total = if self.vertical {
            heights.iter().sum::<f32>() + (heights.len() - 1) as f32 * gap
        } else {
            heights[0]
        };
        let wanted = area.y + area.h * choices.position.y as f32 - total / 2.0;
        let top = area.y + edge;
        let mut y = wanted.clamp(top, (area.y + area.h - edge - total).max(top));
        let mut rects = Vec::with_capacity(heights.len());
        for (x, h) in self.x.iter().zip(heights) {
            rects.push(Area {
                x: *x,
                y,
                w: self.w,
                h: *h,
            });
            if self.vertical {
                y += h + gap;
            }
        }
        rects
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::theme::{Scaling, Theme};

    fn window(w: f32, h: f32) -> UiLayout {
        UiLayout::new(&Theme::default(), w, h)
    }

    /// The buttons as every game had them before they could grow.
    fn before(choices: &Choices, layout: &UiLayout, count: usize) -> Vec<Area> {
        let area = layout.area;
        let h = layout.h(choices.height);
        let gap = layout.h(choices.gap);
        let block_w = (area.w * choices.width as f32).min(layout.w(choices.max_width));
        let n = count as f32;
        if matches!(choices.layout, LayoutDirection::Vertical) {
            let total = n * h + (n - 1.0) * gap;
            let x = (area.x + area.w * choices.position.x as f32 - block_w / 2.0)
                .clamp(area.x, (area.x + area.w - block_w).max(area.x));
            let y = (area.y + area.h * choices.position.y as f32 - total / 2.0)
                .clamp(area.y, (area.y + area.h - total).max(area.y));
            return (0..count)
                .map(|i| Area {
                    x,
                    y: y + i as f32 * (h + gap),
                    w: block_w,
                    h,
                })
                .collect();
        }
        let gaps = (n - 1.0) * gap;
        let mut w = block_w;
        if w * n + gaps > area.w * 0.92 {
            w = ((area.w * 0.92 - gaps) / n).max(1.0);
        }
        let total = w * n + gaps;
        let x0 = (area.x + area.w * choices.position.x as f32 - total / 2.0)
            .clamp(area.x, (area.x + area.w - total).max(area.x));
        (0..count)
            .map(|i| Area {
                x: x0 + i as f32 * (w + gap),
                y: area.y + area.h * choices.position.y as f32 - h / 2.0,
                w,
                h,
            })
            .collect()
    }

    fn close(a: &[Area], b: &[Area]) {
        assert_eq!(a.len(), b.len());
        for (a, b) in a.iter().zip(b) {
            for (a, b) in [(a.x, b.x), (a.y, b.y), (a.w, b.w), (a.h, b.h)] {
                assert!((a - b).abs() < 0.01, "{a} is not {b}");
            }
        }
    }

    fn inside(stack: &ChoiceStack, layout: &UiLayout) {
        let area = layout.area;
        for rect in &stack.rects {
            assert!(rect.y >= area.y - 0.02, "{rect:?}");
            assert!(rect.y + rect.h <= area.y + area.h + 0.02, "{rect:?}");
        }
        for pair in stack.rects.windows(2) {
            let below = pair[1].y + 0.01 >= pair[0].y + pair[0].h;
            let beside = pair[1].x + 0.01 >= pair[0].x + pair[0].w;
            assert!(below || beside, "{pair:?}");
        }
    }

    fn clear_of_the_edges(stack: &ChoiceStack, layout: &UiLayout) {
        inside(stack, layout);
        let (first, last) = (stack.rects[0], stack.rects[stack.rects.len() - 1]);
        let edge = layout.h(24.0) - 0.02;
        assert!(first.y >= layout.area.y + edge, "{first:?}");
        assert!(
            last.y + last.h <= layout.area.y + layout.area.h - edge,
            "{last:?}"
        );
    }

    #[test]
    fn answers_that_fit_stay_exactly_where_they_were() {
        for scaling in [Scaling::Native, Scaling::Fit, Scaling::Stretch] {
            for direction in [LayoutDirection::Vertical, LayoutDirection::Horizontal] {
                for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0), (1600.0, 1200.0)] {
                    let mut theme = Theme::default();
                    theme.screen.scaling = scaling;
                    theme.choices.layout = direction;
                    let layout = UiLayout::new(&theme, w, h);
                    for count in 1..=6 {
                        for rows in 1..=2 {
                            let stack = fit(&theme.choices, &layout, 1.0, count, |_, _| {
                                vec![rows; count]
                            });
                            close(&stack.rects, &before(&theme.choices, &layout, count));
                            assert_eq!(stack.size, 26.0);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn two_rows_of_the_default_letters_keep_the_default_button() {
        let stack = fit(
            &Choices::default(),
            &window(1280.0, 720.0),
            1.0,
            1,
            |_, _| vec![2],
        );
        assert_eq!(rows_height(2, 26.0), 58.5);
        assert_eq!(stack.rects[0].h, 58.0);
    }

    #[test]
    fn a_button_grows_to_its_rows_and_keeps_the_room_around_them() {
        let layout = window(1280.0, 720.0);
        let stack = fit(&Choices::default(), &layout, 1.0, 3, |_, _| vec![1, 3, 2]);
        let heights: Vec<f32> = stack.rects.iter().map(|rect| rect.h).collect();
        // Three rows are 91 tall; 16 above and below as one row has.
        assert_eq!(heights, [58.0, 123.0, 58.0]);
        assert_eq!(stack.rects[1].y - (stack.rects[0].y + 58.0), 14.0);
        let middle = (stack.rects[0].y + stack.rects[2].y + 58.0) / 2.0;
        assert!((middle - 360.0).abs() < 0.01);
        inside(&stack, &layout);
    }

    #[test]
    fn larger_text_gets_the_room_it_needs() {
        let layout = window(1280.0, 720.0);
        for (scale, rows, height) in [
            (1.25, 1, 58.0),
            (1.25, 2, 73.125 + 32.0),
            (1.5, 1, 58.0),
            (1.5, 2, 87.75 + 32.0),
            (1.5, 3, 136.5 + 32.0),
        ] {
            let stack = fit(&Choices::default(), &layout, scale, 3, |_, _| vec![rows; 3]);
            assert_eq!(stack.size, 26.0 * scale);
            assert!(
                (stack.rects[0].h - height).abs() < 0.01,
                "{:?}",
                stack.rects
            );
            inside(&stack, &layout);
        }
    }

    #[test]
    fn one_window_size_decides_like_another() {
        for scaling in [Scaling::Fit, Scaling::Stretch] {
            let mut theme = Theme::default();
            theme.screen.scaling = scaling;
            for step in 5..=40 {
                let scale = step as f32 / 10.0;
                let layout = UiLayout::new(&theme, 1280.0 * scale, 720.0 * scale);
                let stack = fit(&theme.choices, &layout, 1.0, 2, |_, _| vec![2, 3]);
                assert!((stack.rects[0].h - 58.0 * scale).abs() < 0.02);
                assert!((stack.rects[1].h - 123.0 * scale).abs() < 0.02);
            }
        }
    }

    #[test]
    fn a_row_of_answers_is_as_tall_as_its_tallest() {
        let choices = Choices {
            layout: LayoutDirection::Horizontal,
            ..Default::default()
        };
        let layout = window(1280.0, 720.0);
        let stack = fit(&choices, &layout, 1.0, 3, |_, _| vec![1, 4, 2]);
        for rect in &stack.rects {
            assert_eq!((rect.y, rect.h), (stack.rects[0].y, 123.5 + 32.0));
        }
        inside(&stack, &layout);
        // Near the edge it stays on the screen.
        let low = Choices {
            position: vn_core::theme::Point { x: 0.5, y: 0.95 },
            ..choices
        };
        let low = fit(&low, &layout, 1.5, 3, |_, _| vec![4; 3]);
        clear_of_the_edges(&low, &layout);
    }

    #[test]
    fn a_tall_column_first_closes_its_gaps() {
        let layout = window(1280.0, 720.0);
        // Eight buttons of 58 and one of 123 with gaps of 14 are 699 tall.
        let rows = vec![3, 1, 1, 1, 1, 1, 1, 1, 1];
        let stack = fit(&Choices::default(), &layout, 1.0, 9, |_, _| rows.clone());
        assert_eq!(stack.rects[0].h, 123.0);
        assert!(stack.rects[1..].iter().all(|rect| rect.h == 58.0));
        let gap = stack.rects[1].y - stack.rects[0].y - 123.0;
        assert!((6.0..14.0).contains(&gap), "{gap}");
        assert!(!is_crowded(&Choices::default(), &stack));
        clear_of_the_edges(&stack, &layout);
        assert!(
            (stack.rects[0].y - 24.0).abs() < 0.02,
            "no more than needed"
        );
    }

    #[test]
    fn a_column_that_fits_as_the_theme_sizes_it_may_reach_the_edges() {
        let layout = window(1280.0, 720.0);
        let choices = Choices::default();
        // Ten buttons are 706 tall: every game shows them so, at any text scale.
        for scale in [1.0, 1.25, 1.5] {
            let stack = fit(&choices, &layout, scale, 10, |_, _| vec![1; 10]);
            close(&stack.rects, &before(&choices, &layout, 10));
        }
        let eleven = fit(&choices, &layout, 1.0, 11, |_, _| vec![1; 11]);
        clear_of_the_edges(&eleven, &layout);
    }

    #[test]
    fn then_the_room_around_the_words() {
        let layout = window(1280.0, 720.0);
        let stack = fit(&Choices::default(), &layout, 1.5, 6, |_, _| vec![2; 6]);
        assert_eq!(stack.size, 39.0, "the letters stay as the player set them");
        let height = stack.rects[0].h;
        assert!((99.75..119.75).contains(&height), "{height}");
        assert!((stack.rects[1].y - stack.rects[0].y - height - 6.0).abs() < 0.01);
        clear_of_the_edges(&stack, &layout);
        // Buttons that never grew give way as well.
        let many = fit(&Choices::default(), &layout, 1.0, 14, |_, _| vec![1; 14]);
        assert_eq!(many.size, 26.0);
        assert!((38.0..58.0).contains(&many.rects[0].h));
        clear_of_the_edges(&many, &layout);
    }

    /// Rows of an answer `length` letters long, each half its size wide.
    fn wrap(length: f64) -> impl Fn(f64, f32) -> usize {
        move |size, width| ((length * size * 0.5) / (width as f64 - 40.0)).ceil() as usize
    }

    #[test]
    fn then_the_letters_and_only_below_the_themes_size_is_it_crowded() {
        let layout = window(1280.0, 720.0);
        let choices = Choices::default();
        let at = |scale: f64, count: usize, length: f64| {
            let stack = fit(&choices, &layout, scale, count, |size, width| {
                vec![wrap(length)(size, width); count]
            });
            clear_of_the_edges(&stack, &layout);
            stack
        };
        // Larger text goes back towards the theme's size, no further.
        let read_large = at(1.5, 8, 100.0);
        assert!(
            (26.0..39.0).contains(&read_large.size),
            "{}",
            read_large.size
        );
        assert!(!is_crowded(&choices, &at(1.0, 8, 100.0)));
        // Ten answers of three rows don't fit at all.
        let long = at(1.0, 10, 150.0);
        assert!(long.size < 26.0 && is_crowded(&choices, &long));
        // The largest size that fits: one more would not.
        let more = long.size + 1.0;
        let rows = wrap(150.0)(more, long.rects[0].w);
        assert!(10.0 * (rows_height(rows, more as f32) + 12.0) + 54.0 > 672.0);
        // No end to it, and still nothing leaves the screen.
        inside(&at(1.0, 60, 400.0), &layout);
        inside(&at(1.0, 200, 10.0), &layout);
    }

    #[test]
    fn letters_shrink_by_whole_theme_pixels_through_the_themes_size() {
        assert_eq!(smaller(39.0, 26.0), 38.0);
        assert_eq!(smaller(32.5, 26.0), 32.0);
        assert_eq!(smaller(26.7, 26.5), 26.5);
        assert_eq!(smaller(26.5, 26.5), 26.0);
        assert_eq!(smaller(1.4, 26.0), 1.0);
    }

    #[test]
    fn a_theme_without_room_around_its_letters_still_gives_grown_buttons_some() {
        let choices = Choices {
            height: 28.0,
            ..Default::default()
        };
        let layout = window(1280.0, 720.0);
        let stack = fit(&choices, &layout, 1.0, 2, |_, _| vec![1, 2]);
        assert_eq!(stack.rects[0].h, 28.0);
        assert_eq!(stack.rects[1].h, 58.5 + 12.0);
    }

    #[test]
    fn no_answers_have_no_buttons() {
        let stack = fit(
            &Choices::default(),
            &window(1280.0, 720.0),
            1.0,
            0,
            |_, _| Vec::new(),
        );
        assert!(stack.rects.is_empty());
    }

    /// The default box: 250 tall, 24 off the bottom.
    fn low_box(layout: &UiLayout) -> Area {
        Area {
            x: layout.area.x + layout.w(24.0),
            y: layout.area.y + layout.area.h - layout.h(274.0),
            w: layout.area.w - layout.w(48.0),
            h: layout.h(250.0),
        }
    }

    fn off_the_box(stack: &ChoiceStack, layout: &UiLayout, kept: Area) {
        clear_of_the_edges(stack, layout);
        let beside = layout.h(16.0) - 0.02;
        for rect in &stack.rects {
            let above = rect.y + rect.h <= kept.y - beside;
            assert!(above || rect.y >= kept.y + kept.h + beside, "{rect:?}");
        }
    }

    /// The answers of a new project: buttons of 66.
    fn new_project() -> Choices {
        Choices {
            height: 66.0,
            ..Default::default()
        }
    }

    #[test]
    fn beside_a_box_answers_stand_in_the_middle_of_the_free_room() {
        for scaling in [Scaling::Native, Scaling::Fit, Scaling::Stretch] {
            let mut theme = Theme::default();
            theme.screen.scaling = scaling;
            for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0), (1600.0, 1200.0)] {
                let layout = UiLayout::new(&theme, w, h);
                let low = low_box(&layout);
                let high = Area {
                    y: layout.area.y + layout.h(24.0),
                    ..low
                };
                for kept in [low, high] {
                    for count in 1..=5 {
                        let stack =
                            fit_beside(&theme.choices, &layout, 1.0, count, &[kept], |_, _| {
                                vec![1; count]
                            })
                            .unwrap();
                        off_the_box(&stack, &layout, kept);
                        let last = stack.rects[count - 1];
                        let middle = (stack.rects[0].y + last.y + last.h) / 2.0;
                        let (from, to) = if kept == low {
                            (layout.area.y + layout.h(24.0), kept.y - layout.h(16.0))
                        } else {
                            let end = layout.area.y + layout.area.h - layout.h(24.0);
                            (kept.y + kept.h + layout.h(16.0), end)
                        };
                        assert!((middle - (from + to) / 2.0).abs() < 0.02);
                    }
                }
            }
        }
    }

    #[test]
    fn beside_a_box_the_gaps_shrink_and_the_room_around_words_but_no_letters() {
        let layout = window(1280.0, 720.0);
        let kept = low_box(&layout);
        let at = |choices: &Choices, scale: f64, rows: usize, count: usize| {
            let stack = fit_beside(choices, &layout, scale, count, &[kept], |_, _| {
                vec![rows; count]
            });
            if let Some(stack) = &stack {
                off_the_box(stack, &layout, kept);
                assert_eq!(stack.size, 26.0 * scale, "the letters stay");
            }
            stack.is_some()
        };
        // What the plan promises (#6urume4n): how many answers fit, one more
        // does not.
        for (choices, scale, rows, fits) in [
            (Choices::default(), 1.0, 2, 6),
            (new_project(), 1.0, 2, 5),
            (new_project(), 1.0, 3, 3),
            (new_project(), 1.5, 1, 7),
            (new_project(), 1.5, 2, 3),
        ] {
            assert!(
                at(&choices, scale, rows, fits),
                "{fits} of {rows} at {scale}"
            );
            assert!(
                !at(&choices, scale, rows, fits + 1),
                "{} of {rows} at {scale}",
                fits + 1
            );
        }
        assert!(at(&new_project(), 1.0, 1, 6), "six short answers");
    }

    #[test]
    fn a_small_window_still_has_room_beside_the_box() {
        let layout = window(800.0, 600.0);
        let kept = low_box(&layout);
        for (scale, fits) in [(1.0, 6), (1.5, 5)] {
            for count in [fits, 6] {
                let stack = fit_beside(&new_project(), &layout, scale, count, &[kept], |_, _| {
                    vec![1; count]
                });
                assert_eq!(stack.is_some(), count <= fits, "{count} at {scale}");
                if let Some(stack) = stack {
                    off_the_box(&stack, &layout, kept);
                }
            }
        }
    }

    #[test]
    fn the_authors_place_counts_within_the_free_room_and_a_row_works_too() {
        let layout = window(1280.0, 720.0);
        let kept = low_box(&layout);
        for direction in [LayoutDirection::Vertical, LayoutDirection::Horizontal] {
            let at = |y: f64| {
                let choices = Choices {
                    layout: direction,
                    position: vn_core::theme::Point { x: 0.5, y },
                    ..Default::default()
                };
                let stack =
                    fit_beside(&choices, &layout, 1.0, 3, &[kept], |_, _| vec![1, 2, 1]).unwrap();
                off_the_box(&stack, &layout, kept);
                stack.rects[0].y
            };
            assert!((at(0.0) - 24.0).abs() < 0.01, "at the top of the room");
            assert!(at(0.0) < at(0.5) && at(0.5) < at(1.0));
        }
    }

    #[test]
    fn a_box_over_the_whole_screen_leaves_no_room() {
        let layout = window(1280.0, 720.0);
        for kept in [
            layout.area,
            Area {
                y: 30.0,
                h: 660.0,
                ..layout.area
            },
        ] {
            assert!(
                fit_beside(&Choices::default(), &layout, 1.0, 2, &[kept], |_, _| vec![
                    1;
                    2
                ])
                .is_none()
            );
        }
        // A box in the middle: the larger side takes the answers.
        let middle = Area {
            y: 300.0,
            h: 150.0,
            ..layout.area
        };
        let stack = fit_beside(&Choices::default(), &layout, 1.0, 2, &[middle], |_, _| {
            vec![1; 2]
        })
        .unwrap();
        assert!(stack.rects[1].y + 58.0 <= 284.0);
    }
}
