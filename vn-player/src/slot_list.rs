//! The save and load screens' slots: how many fit under the heading, where they
//! are and how they scroll (#rrfjbpt9). Pure rules: `runtime::slot_rects` turns
//! the list into rectangles for drawing and input.
use crate::layout::Area;
use crate::title_stack::{clear_of_heading, covers, Stack, StackLimits, TitleHeading};

/// Rounding must not count as leaving the room.
const EPSILON: f32 = 0.01;

/// What a menu's buttons must keep clear of: the heading, and for a list the
/// lowest line it may reach (above the hint).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MenuRoom {
    pub heading: TitleHeading,
    pub bottom: f32,
    /// Something stands at the bottom (the Back button): the list never reaches
    /// below `bottom`. Without it a list that covers no heading keeps its place.
    pub closed: bool,
}

/// The list as it is when it covers no part of the heading (and, in a closed
/// room, stays above its bottom). Otherwise it moves
/// down under it; when it is too tall for that, first the gaps shrink, then
/// fewer slots are shown (the rest scroll). A slot keeps its height. When not
/// even one fits, that one covers the heading: saving nowhere is worse.
pub fn fit_list(list: Stack, room: &MenuRoom, screen: Area, limits: StackLimits) -> Stack {
    let reaches_below = room.closed && list.y + list.height() > room.bottom + EPSILON;
    if list.count == 0 || !(covers(&list, &room.heading) || reaches_below) {
        return list;
    }
    let limits = StackLimits {
        min_item_h: list.item_h,
        least_item_h: list.item_h,
        ..limits
    };
    let band = Area {
        h: room.bottom + limits.screen_margin - screen.y,
        ..screen
    };
    let centre = list.y + list.height() * 0.5;
    for count in (1..=list.count).rev() {
        let mut fewer = Stack { count, ..list };
        fewer.y = centre - fewer.height() * 0.5;
        let fitted = clear_of_heading(fewer, &room.heading, band, limits);
        let whole = fitted.item_h + EPSILON >= list.item_h
            && fitted.y + fitted.height() <= room.bottom + EPSILON;
        if whole && !covers(&fitted, &room.heading) {
            return fitted;
        }
    }
    let lowest = room.bottom.min(screen.y + screen.h) - list.item_h;
    Stack {
        y: lowest.max(screen.y),
        count: 1,
        ..list
    }
}

/// The selected slot and the first one shown.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Position {
    pub selected: usize,
    pub scroll: usize,
}

/// One frame of input over the slots.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SlotInput {
    /// The slot a navigation key moves to.
    pub focus: Option<usize>,
    /// Slots to scroll by; negative is up.
    pub wheel: i32,
    /// The place under a pointer that leads (not one resting while keys are used).
    pub hovered: Option<usize>,
}

/// Keys bring their slot into view. The wheel moves the slots, never the other
/// way round: a selection that leaves the view goes to the nearest enabled slot
/// in it, or stays behind when there is none. The pointer has the last word.
pub fn step(at: Position, input: SlotInput, visible: usize, enabled: &[bool]) -> Position {
    let count = enabled.len();
    let visible = visible.clamp(1, count.max(1));
    let max_scroll = count.saturating_sub(visible);
    let mut selected = at.selected.min(count.saturating_sub(1));
    let mut scroll = at.scroll.min(max_scroll);
    if let Some(focus) = input.focus {
        selected = focus;
        scroll = into_view(focus, scroll, visible).min(max_scroll);
    }
    if input.wheel != 0 {
        scroll = scroll
            .saturating_add_signed(input.wheel as isize)
            .min(max_scroll);
        if !in_view(selected, scroll, visible) {
            selected = (scroll..scroll + visible)
                .filter(|index| enabled.get(*index).copied().unwrap_or(false))
                .min_by_key(|index| index.abs_diff(selected))
                .unwrap_or(selected);
        }
    }
    if let Some(local) = input.hovered.filter(|local| *local < visible) {
        selected = scroll + local;
    }
    Position { selected, scroll }
}

/// `selected` when the Back button under the slots has the highlight.
pub const BACK: usize = usize::MAX;

/// Where Up and Down lead when they reach or leave the Back button; `None` when
/// they stay among the slots. In a list Up and Down go round, as they did
/// without the button; cards have their edges. `columns` in a grid.
pub fn back_step(
    selected: usize,
    enabled: &[bool],
    columns: Option<usize>,
    down: bool,
    up: bool,
) -> Option<usize> {
    if down == up {
        return None;
    }
    let first = enabled.iter().position(|on| *on);
    let last = enabled.iter().rposition(|on| *on);
    match columns {
        None if selected == BACK => Some(if down { first } else { last }.unwrap_or(BACK)),
        None => {
            let edge = if down { last } else { first };
            let past = edge.is_none_or(|edge| {
                if down {
                    selected >= edge
                } else {
                    selected <= edge
                }
            });
            past.then_some(BACK)
        }
        Some(_) if selected == BACK => Some(match enabled.len().checked_sub(1) {
            Some(end) if up => end,
            _ => BACK,
        }),
        Some(columns) => {
            let rows = enabled.len().div_ceil(columns.max(1));
            (down && selected / columns.max(1) + 1 >= rows).then_some(BACK)
        }
    }
}

pub fn in_view(index: usize, scroll: usize, visible: usize) -> bool {
    (scroll..scroll + visible).contains(&index)
}

/// The scroll nearest to `scroll` that shows the slot.
pub fn into_view(index: usize, scroll: usize, visible: usize) -> usize {
    scroll.clamp((index + 1).saturating_sub(visible), index)
}

/// Spaces inside a row of the save list, in pixels of the screen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RowSpace {
    /// Row's left edge to the words when the list has no pictures.
    pub plain: f32,
    /// Row's left edge to the picture, and the row's top and bottom to it.
    pub picture_x: f32,
    pub picture_y: f32,
    /// Picture to the words.
    pub after_picture: f32,
}

/// The place for a scene picture at the left of a row, the same in every row
/// of a list with one left edge (`save_slots.empty_align: left`). `aspect` is
/// the game's own width / height, not that of a picture.
pub fn picture_place(row: Area, aspect: f32, space: RowSpace) -> Area {
    let h = (row.h - space.picture_y * 2.0).max(0.0);
    Area {
        x: row.x + space.picture_x,
        y: row.y + space.picture_y,
        w: h * aspect,
        h,
    }
}

/// The whole picture in the middle of its place: not stretched, not cut.
pub fn picture_in(place: Area, width: f32, height: f32) -> Area {
    let (x, y, w, h) = crate::inserts::contain_rect(place.w, place.h, width, height);
    Area {
        x: place.x + x,
        y: place.y + y,
        w,
        h,
    }
}

/// Where the words start in every row of a list with one left edge, from the
/// row's own edge. `pictures` is the game's aspect when the list shows them.
pub fn words_indent(row: Area, pictures: Option<f32>, space: RowSpace) -> f32 {
    match pictures {
        Some(aspect) => space.picture_x + picture_place(row, aspect, space).w + space.after_picture,
        None => space.plain,
    }
}

/// The x of a label `width` wide: `indent` from the row's left edge, or in the
/// middle of the row.
pub fn label_x(row: Area, width: f32, indent: Option<f32>) -> f32 {
    match indent {
        Some(indent) => row.x + indent,
        None => row.x + (row.w - width) / 2.0,
    }
}

/// `text` when it is at most `max` wide, else as much of it as fits before an
/// "…". `width` measures a text in the font it is drawn with.
pub fn cut_to_width(text: &str, max: f32, width: impl Fn(&str) -> f32) -> String {
    if text.is_empty() || width(text) <= max {
        return text.to_string();
    }
    let mut out = String::new();
    for character in text.chars() {
        let mut trial = out.clone();
        trial.push(character);
        trial.push('…');
        if width(&trial) > max {
            break;
        }
        out.push(character);
    }
    out.push('…');
    out
}

/// The one rule for a cut text in a slot, given it as `cut` from `whole`: no
/// space, comma or dash hangs before the "…" (agreed with @designer). A hyphen
/// inside a word stays. A text that was not cut is left alone.
pub fn tidy_cut(cut: String, whole: &str) -> String {
    if cut == whole {
        return cut;
    }
    let Some(mut kept) = cut.strip_suffix('…') else {
        return cut;
    };
    loop {
        let shorter = kept
            .trim_end()
            .trim_end_matches([',', '，', '、', '—', '–']);
        let shorter = match shorter.strip_suffix('-') {
            Some(before) if before.is_empty() || before.ends_with(char::is_whitespace) => before,
            _ => shorter,
        };
        if shorter.len() == kept.len() {
            return format!("{kept}…");
        }
        kept = shorter;
    }
}

/// [`cut_to_width`] for the words of a slot.
pub fn cut_words(text: &str, max: f32, width: impl Fn(&str) -> f32) -> String {
    tidy_cut(cut_to_width(text, max, width), text)
}

/// What a used row of the save list says, in the order it is drawn.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RowWords {
    /// Number, title and the dash before the line.
    pub head: String,
    pub line: String,
    pub time: String,
}

/// What a used row has to say, before it is cut.
#[derive(Clone, Copy, Debug)]
pub struct RowText<'a> {
    pub number: usize,
    pub title: &'a str,
    pub line: &'a str,
    pub time: &'a str,
}

/// The fewest letters of a cut line worth showing before its "…" (agreed with
/// @designer).
const LEAST_LINE: usize = 3;

/// Shares `room` between the words of a used row (#jdas5hwp). The number and
/// the time always stay. A title that fits beside them is whole and the line
/// gets the rest. A line cut to less than [`LEAST_LINE`] letters says nothing:
/// it goes, dash and all; a title that is still too wide is cut. `ui` measures the head and the
/// time, `story` the line.
pub fn row_words(
    text: RowText,
    room: f32,
    ui: impl Fn(&str) -> f32,
    story: impl Fn(&str) -> f32,
) -> RowWords {
    let time = format!(" ({})", text.time);
    let room = (room - ui(&time)).max(0.0);
    let head = format!("{}. {} — ", text.number, text.title);
    let left = room - ui(&head);
    let line = cut_words(text.line, left, &story);
    let says = line == text.line || line.chars().count() > LEAST_LINE;
    if says && left >= 0.0 && story(&line) <= left {
        return RowWords { head, line, time };
    }
    let number = format!("{}. ", text.number);
    let title = cut_words(text.title, room - ui(&number), &ui);
    let whole = format!("{number}{title}");
    // Without room for even the title's "…" only the number and time are left.
    let head = if ui(&whole) > room {
        number.trim_end().to_string()
    } else {
        whole
    };
    RowWords {
        head,
        line: String::new(),
        time,
    }
}

/// Sizes of the bar beside a list (agreed with @designer).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BarSize {
    pub gap: f32,
    pub width: f32,
    pub min_thumb: f32,
}

/// The bar beside a list that shows only some of its slots: track and thumb.
/// `None` when all are on the screen. It only shows the place. Without room to
/// the right of the list it goes inside the list's edge.
pub fn scroll_bar(
    list: Area,
    screen: Area,
    scroll: usize,
    visible: usize,
    count: usize,
    size: BarSize,
) -> Option<(Area, Area)> {
    if visible == 0 || visible >= count {
        return None;
    }
    let right = list.x + list.w;
    let beside = right + size.gap;
    let track = Area {
        x: if beside + size.width <= screen.x + screen.w {
            beside
        } else {
            right.min(screen.x + screen.w) - size.width
        },
        y: list.y,
        w: size.width,
        h: list.h,
    };
    let hidden = count - visible;
    let h = (track.h * visible as f32 / count as f32)
        .max(size.min_thumb)
        .min(track.h);
    let thumb = Area {
        y: track.y + (track.h - h) * scroll.min(hidden) as f32 / hidden as f32,
        h,
        ..track
    };
    Some((track, thumb))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Area = Area {
        x: 0.0,
        y: 0.0,
        w: 1280.0,
        h: 720.0,
    };
    const LIMITS: StackLimits = StackLimits {
        heading_margin: 8.0,
        screen_margin: 12.0,
        min_gap: 6.0,
        min_item_h: 52.0,
        least_item_h: 52.0,
    };

    /// A heading whose line ends at `line`, and a hint that leaves `bottom`.
    fn room(line: f32, bottom: f32) -> MenuRoom {
        let area = |y: f32, w: f32, h: f32| Area {
            x: (1280.0 - w) / 2.0,
            y,
            w,
            h,
        };
        MenuRoom {
            heading: TitleHeading {
                blocks: vec![area(0.0, 300.0, line - 10.0), area(line - 1.0, 1280.0, 1.0)],
                divider: None,
            },
            bottom,
            closed: false,
        }
    }

    fn list(count: usize) -> Stack {
        let mut made = Stack {
            x: 230.0,
            y: 0.0,
            w: 820.0,
            count,
            item_h: 52.0,
            gap: 12.0,
        };
        made.y = 360.0 - made.height() / 2.0;
        made
    }

    #[test]
    fn a_list_clear_of_the_heading_keeps_its_place_even_over_the_hint() {
        assert_eq!(
            fit_list(list(8), &room(87.0, 670.0), SCREEN, LIMITS),
            list(8)
        );
        assert_eq!(
            fit_list(list(8), &room(87.0, 400.0), SCREEN, LIMITS),
            list(8)
        );
    }

    #[test]
    fn a_closed_room_is_never_left_at_the_bottom() {
        let closed = |line, bottom| MenuRoom {
            closed: true,
            ..room(line, bottom)
        };
        assert_eq!(
            fit_list(list(8), &closed(87.0, 670.0), SCREEN, LIMITS),
            list(8)
        );
        for bottom in [614.0, 500.0, 300.0] {
            let fitted = fit_list(list(9), &closed(87.0, bottom), SCREEN, LIMITS);
            assert!(fitted.y >= 95.0 - 0.01, "{fitted:?}");
            assert!(fitted.y + fitted.height() <= bottom + 0.01, "{fitted:?}");
            assert!(fitted.count >= 3 && fitted.item_h == 52.0);
        }
    }

    #[test]
    fn up_and_down_pass_the_back_button_on_their_way_round_a_list() {
        let some = [false, true, false, true, false];
        let step = |at, down| back_step(at, &some, None, down, !down);
        assert_eq!(step(1, true), None);
        assert_eq!(step(3, true), Some(BACK));
        assert_eq!(step(BACK, true), Some(1));
        assert_eq!(step(BACK, false), Some(3));
        assert_eq!(step(3, false), None);
        assert_eq!(step(1, false), Some(BACK));
        // Nothing to load: the button is all there is.
        let none = [false; 4];
        assert_eq!(back_step(0, &none, None, true, false), Some(BACK));
        assert_eq!(back_step(BACK, &none, None, true, false), Some(BACK));
        assert_eq!(back_step(BACK, &none, None, false, true), Some(BACK));
        // No key, or both: nothing moves.
        assert_eq!(back_step(3, &some, None, false, false), None);
        assert_eq!(back_step(3, &some, None, true, true), None);
    }

    #[test]
    fn under_cards_the_back_button_is_below_the_last_row() {
        let step = |at, down| back_step(at, &[true; 7], Some(3), down, !down);
        assert_eq!(step(5, true), None);
        assert_eq!(step(6, true), Some(BACK));
        assert_eq!(step(BACK, false), Some(6));
        assert_eq!(step(BACK, true), Some(BACK));
        assert_eq!(step(1, false), None);
    }

    #[test]
    fn it_moves_then_closes_the_gaps_then_shows_fewer() {
        let moved = fit_list(list(9), &room(87.0, 670.0), SCREEN, LIMITS);
        assert_eq!((moved.y, moved.gap, moved.count), (95.0, 12.0, 9));

        let closer = fit_list(list(9), &room(130.0, 670.0), SCREEN, LIMITS);
        assert_eq!((closer.y, closer.count, closer.item_h), (138.0, 9, 52.0));
        assert!((6.0..12.0).contains(&closer.gap), "{closer:?}");
        assert!((closer.y + closer.height() - 670.0).abs() < 0.01);

        let fewer = fit_list(list(9), &room(170.0, 670.0), SCREEN, LIMITS);
        assert_eq!((fewer.y, fewer.count, fewer.item_h), (178.0, 8, 52.0));
        assert!((6.0..12.0).contains(&fewer.gap), "{fewer:?}");
    }

    #[test]
    fn one_slot_is_always_whole_and_on_the_screen() {
        let one = fit_list(list(9), &room(640.0, 670.0), SCREEN, LIMITS);
        assert_eq!((one.y, one.count, one.item_h), (618.0, 1, 52.0));
        // Not even the hint leaves room.
        let one = fit_list(list(9), &room(700.0, 20.0), SCREEN, LIMITS);
        assert_eq!((one.y, one.count), (0.0, 1));
    }

    fn at(selected: usize, scroll: usize) -> Position {
        Position { selected, scroll }
    }

    fn wheel(by: i32) -> SlotInput {
        SlotInput {
            wheel: by,
            ..Default::default()
        }
    }

    /// The input rule before #rrfjbpt9: the view followed the selection back.
    fn old_wheel(at: Position, by: i32, visible: usize, count: usize) -> Position {
        let max = count - visible;
        let scroll = at.scroll.saturating_add_signed(by as isize).min(max);
        Position {
            scroll: into_view(at.selected, scroll, visible).min(max),
            ..at
        }
    }

    #[test]
    fn the_wheel_reaches_the_last_slot_and_comes_back() {
        assert_eq!(old_wheel(at(0, 0), 1, 6, 9), at(0, 0), "the old bug");
        for (visible, by) in [(6, 1), (1, 1), (4, 2)] {
            let all = [true; 9];
            let mut now = at(0, 0);
            for _ in 0..9 {
                now = step(now, wheel(by), visible, &all);
                assert!(in_view(now.selected, now.scroll, visible));
            }
            assert_eq!(now.scroll, 9 - visible);
            for _ in 0..9 {
                now = step(now, wheel(-by), visible, &all);
                assert!(in_view(now.selected, now.scroll, visible));
            }
            assert_eq!(now.scroll, 0);
        }
    }

    #[test]
    fn a_selection_left_behind_goes_to_the_nearest_filled_slot() {
        let some = [true, false, false, true, true, false, false, false, false];
        assert_eq!(step(at(0, 0), wheel(1), 4, &some), at(3, 1));
        // None in view: the list scrolls all the same and nothing pulls it back.
        let first = [true, false, false, false, false, false];
        let gone = step(at(0, 0), wheel(1), 3, &first);
        assert_eq!(gone, at(0, 1));
        assert_eq!(step(gone, SlotInput::default(), 3, &first), gone);
        assert_eq!(step(gone, wheel(1), 3, &first), at(0, 2));
        let empty = [false; 9];
        let mut now = at(0, 0);
        for _ in 0..9 {
            now = step(now, wheel(1), 6, &empty);
        }
        assert_eq!(now.scroll, 3);
    }

    #[test]
    fn a_resting_pointer_gets_the_slot_that_scrolls_under_it() {
        let over = SlotInput {
            wheel: 1,
            hovered: Some(0),
            ..Default::default()
        };
        let mut now = at(0, 0);
        for turn in 1..=3 {
            now = step(now, over, 6, &[true; 9]);
            assert_eq!(now, at(turn, turn));
            let still = SlotInput { wheel: 0, ..over };
            assert_eq!(step(now, still, 6, &[true; 9]), now, "no flicker");
        }
    }

    #[test]
    fn keys_bring_their_slot_into_view() {
        let to = |index| SlotInput {
            focus: Some(index),
            ..Default::default()
        };
        let mut now = at(0, 0);
        for index in 1..9 {
            now = step(now, to(index), 6, &[true; 9]);
            assert_eq!(now.selected, index);
            assert!(in_view(index, now.scroll, 6));
        }
        assert_eq!(now, at(8, 3));
        assert_eq!(step(now, to(0), 6, &[true; 9]), at(0, 0));
    }

    const ROW: Area = Area {
        x: 230.0,
        y: 100.0,
        w: 820.0,
        h: 52.0,
    };
    const SPACE: RowSpace = RowSpace {
        plain: 12.0,
        picture_x: 8.0,
        picture_y: 4.0,
        after_picture: 10.0,
    };

    #[test]
    fn a_label_without_an_indent_is_centred_as_before() {
        for width in [0.0, 97.0, 133.5, 900.0] {
            assert_eq!(
                label_x(ROW, width, None),
                ROW.x + (ROW.w - width) / 2.0,
                "{width}"
            );
        }
        assert_eq!(label_x(ROW, 120.0, None), 580.0);
        for width in [0.0, 97.0, 900.0] {
            assert_eq!(label_x(ROW, width, Some(12.0)), 242.0);
        }
    }

    #[test]
    fn the_words_of_all_rows_start_at_one_edge() {
        assert_eq!(words_indent(ROW, None, SPACE), 12.0);
        let wide = words_indent(ROW, Some(16.0 / 9.0), SPACE);
        assert!((wide - (8.0 + 44.0 * 16.0 / 9.0 + 10.0)).abs() < 0.01);
        // The same for a row anywhere in the list.
        let other = Area { y: 420.0, ..ROW };
        assert_eq!(words_indent(other, Some(16.0 / 9.0), SPACE), wide);
        // The game's shape sets the place, also for a tall game.
        assert!((words_indent(ROW, Some(0.5), SPACE) - 40.0).abs() < 0.01);
    }

    /// A player who stretched the window saved pictures of another shape.
    #[test]
    fn a_picture_of_any_shape_stays_whole_and_off_the_words() {
        let place = picture_place(ROW, 16.0 / 9.0, SPACE);
        let words = ROW.x + words_indent(ROW, Some(16.0 / 9.0), SPACE);
        for (width, height) in [
            (320.0, 180.0),
            (320.0, 100.0),
            (320.0, 240.0),
            (90.0, 320.0),
        ] {
            let drawn = picture_in(place, width, height);
            assert!(
                (drawn.w / drawn.h - width / height).abs() < 0.01,
                "{width}x{height}: {drawn:?}"
            );
            assert!(drawn.x >= place.x - 0.01 && drawn.y >= place.y - 0.01);
            assert!(drawn.x + drawn.w <= place.x + place.w + 0.01);
            assert!(drawn.y + drawn.h <= place.y + place.h + 0.01);
            assert!((words - (place.x + place.w) - SPACE.after_picture).abs() < 0.01);
            // In the middle of the place, touching it on one pair of sides.
            let (left, top) = (drawn.x - place.x, drawn.y - place.y);
            assert!((place.w - drawn.w - 2.0 * left).abs() < 0.01);
            assert!((place.h - drawn.h - 2.0 * top).abs() < 0.01);
            assert!(left.min(top) < 0.01);
        }
        let same = picture_in(place, 1600.0, 900.0);
        assert!((same.w - place.w).abs() < 0.01 && (same.h - place.h).abs() < 0.01);
    }

    #[test]
    fn the_bar_shows_only_when_slots_are_hidden() {
        let area = Area {
            x: 230.0,
            y: 100.0,
            w: 820.0,
            h: 540.0,
        };
        let size = BarSize {
            gap: 8.0,
            width: 4.0,
            min_thumb: 24.0,
        };
        let bar = |list: Area, scroll, visible, count| {
            scroll_bar(list, SCREEN, scroll, visible, count, size)
        };
        assert_eq!(bar(area, 0, 9, 9), None);
        let (track, top) = bar(area, 0, 6, 9).unwrap();
        assert_eq!(
            (track.x, track.y, track.w, track.h),
            (1058.0, 100.0, 4.0, 540.0)
        );
        assert_eq!((top.y, top.h), (100.0, 360.0));
        let (_, end) = bar(area, 3, 6, 9).unwrap();
        assert!((end.y + end.h - 640.0).abs() < 0.01);

        // One slot of many: the thumb stays big enough and inside the track.
        let one = Area { h: 52.0, ..area };
        let (track, first) = bar(one, 0, 1, 9).unwrap();
        let (_, last) = bar(one, 8, 1, 9).unwrap();
        assert_eq!((first.y, first.h, last.h), (track.y, 24.0, 24.0));
        assert!((last.y + last.h - track.y - track.h).abs() < 0.01);

        // No room beside the list: inside its edge, never off the screen.
        let wide = Area {
            x: 10.0,
            w: 1265.0,
            ..area
        };
        let (track, _) = bar(wide, 0, 6, 9).unwrap();
        assert_eq!(track.x + track.w, 1275.0);
    }

    /// Ten per letter, twenty for a wide one.
    fn ten(text: &str) -> f32 {
        let wide = |c: char| ('\u{4e00}'..='\u{9fff}').contains(&c);
        text.chars()
            .map(|c| if wide(c) { 20.0 } else { 10.0 })
            .sum()
    }

    fn row(title: &str, line: &str, room: f32) -> (String, String, String) {
        let text = RowText {
            number: 3,
            title,
            line,
            time: "12:00",
        };
        let words = row_words(text, room, ten, ten);
        let all = ten(&words.head) + ten(&words.line) + ten(&words.time);
        assert!(all <= room, "{words:?} is {all} wide in {room}");
        (words.head, words.line, words.time)
    }

    fn said(head: &str, line: &str) -> (String, String, String) {
        (head.into(), line.into(), " (12:00)".into())
    }

    #[test]
    fn a_title_that_fits_is_whole_and_the_line_gets_the_rest() {
        assert_eq!(row("Roof", "Hello", 230.0), said("3. Roof — ", "Hello"));
        assert_eq!(row("Roof", "Hello", 220.0), said("3. Roof — ", "Hel…"));
        // A short line that is whole stays.
        assert_eq!(row("Roof", "Ah", 200.0), said("3. Roof — ", "Ah"));
        // A save without a line keeps its dash, as before.
        assert_eq!(row("Roof", "", 180.0), said("3. Roof — ", ""));
    }

    #[test]
    fn without_room_for_the_line_it_goes_with_its_dash() {
        assert_eq!(row("Roof", "Hello", 219.0), said("3. Roof", ""));
        assert_eq!(row("Roof", "Hello", 189.0), said("3. Roof", ""));
        assert_eq!(row("Roof", "Hello", 150.0), said("3. Roof", ""));
    }

    #[test]
    fn a_long_title_is_cut_and_the_time_stays_in_the_row() {
        assert_eq!(
            row("Rooftop at night", "Hello", 180.0),
            said("3. Roofto…", "")
        );
    }

    #[test]
    fn wide_letters_are_cut_by_their_width() {
        assert_eq!(row("第一章漫长的", "Hello", 180.0), said("3. 第一章…", ""));
    }

    #[test]
    fn a_very_narrow_row_keeps_the_number_and_the_time() {
        assert_eq!(row("Roof", "Hello", 120.0), said("3. …", ""));
        assert_eq!(row("Roof", "Hello", 119.0), said("3.", ""));
        assert_eq!(row("Roof", "Hello", 100.0), said("3.", ""));
    }

    #[test]
    fn a_text_is_cut_only_when_it_is_too_wide() {
        assert_eq!(cut_to_width("Rooftop", 70.0, ten), "Rooftop");
        assert_eq!(cut_to_width("Rooftop", 69.0, ten), "Rooft…");
        assert_eq!(cut_to_width("第一章", 50.0, ten), "第一…");
        assert_eq!(cut_to_width("", 0.0, ten), "");
        assert_eq!(cut_to_width("Rooftop", 1.0, ten), "…");
    }

    #[test]
    fn nothing_hangs_before_the_ellipsis() {
        let cut = |text, max| cut_words(text, max, ten);
        assert_eq!(cut("Долгая дорога домой", 150.0), "Долгая дорога…");
        assert_eq!(cut("Дом, сад и парк", 60.0), "Дом…");
        assert_eq!(cut("Дом — это там", 70.0), "Дом…");
        assert_eq!(cut("Дом - это там", 60.0), "Дом…");
        assert_eq!(cut("Кто-то пришёл", 50.0), "Кто-…");
        assert_eq!(cut("— Привет", 30.0), "…");
        // Not cut: its own ending stays.
        assert_eq!(cut("Дом, …", 60.0), "Дом, …");
        assert_eq!(tidy_cut("Дом, …".into(), "Дом, сад"), "Дом…");
    }

    #[test]
    fn the_row_cuts_its_title_and_line_by_the_same_rule() {
        assert_eq!(row("Roof at night", "Hello", 170.0), said("3. Roof…", ""));
        assert_eq!(
            row("Roof", "Hello, you", 240.0),
            said("3. Roof — ", "Hello…")
        );
        // The letters left after that must still be worth showing.
        assert_eq!(row("Roof", "Ah, you came", 220.0), said("3. Roof", ""));
    }
}
