//! Keeps the title screen's buttons clear of its heading (#d6kzudmv). Pure
//! geometry: `runtime::title_rects` turns the result into rectangles.
use crate::layout::Area;

/// The logo, title and subtitle as drawn, and the divider line.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TitleHeading {
    pub blocks: Vec<Area>,
    pub divider: Option<Area>,
}

/// Buttons of one size under each other. A row of buttons is one tall item.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stack {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub count: usize,
    pub item_h: f32,
    pub gap: f32,
}

impl Stack {
    pub fn height(&self) -> f32 {
        self.count as f32 * self.item_h + self.count.saturating_sub(1) as f32 * self.gap
    }
}

/// Distances for a stack that has to move, and how far it may shrink.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StackLimits {
    pub heading_margin: f32,
    pub screen_margin: f32,
    pub min_gap: f32,
    pub min_item_h: f32,
    /// Squeezed past the minimum, a button is never lower than this: from here
    /// on the stack covers the heading instead.
    pub least_item_h: f32,
}

/// Rounding in the theme's fractions must not count as leaving the screen.
const EPSILON: f32 = 0.01;

/// The stack where the theme puts it when it covers no part of the heading and
/// is on the screen. Otherwise it moves as little as needed, into the room
/// under the heading; when it is too tall for that, first the gaps shrink, then
/// the buttons, and at last both together past their minimum. When even that
/// leaves no room for a label, the smallest stack covers the heading: a button
/// that can't be pressed is worse than a covered text.
///
/// Only what the stack has above or below it counts: buttons beside the heading
/// stay. The divider is as wide as the screen, so it counts only for a stack
/// that is under (or over) a text or the logo as well.
pub fn clear_of_heading(
    stack: Stack,
    heading: &TitleHeading,
    screen: Area,
    limits: StackLimits,
) -> Stack {
    if stack.count == 0 {
        return stack;
    }
    let mut blocks = blocks_in_column(&stack, heading);
    let bottom = stack.y + stack.height();
    let covers = covers(&stack, heading);
    let on_screen = stack.y >= screen.y - EPSILON && bottom <= screen.y + screen.h + EPSILON;
    if !covers && on_screen {
        return stack;
    }
    let (top, room) = pick_band(&mut blocks, stack.height(), screen, limits);
    let fitted = squeeze(stack, room, limits);
    if fitted.item_h + EPSILON < stack.item_h.min(limits.least_item_h) {
        let highest = screen.y + limits.screen_margin;
        let whole = (screen.h - 2.0 * limits.screen_margin).max(1.0);
        let small = squeeze(smallest(stack, limits), whole, limits);
        let lowest = (highest + whole - small.height()).max(highest);
        return Stack {
            y: top.clamp(highest, lowest),
            ..small
        };
    }
    let lowest = (top + room - fitted.height()).max(top);
    Stack {
        y: stack.y.clamp(top, lowest),
        ..fitted
    }
}

/// Whether the stack lies over a part of the heading.
pub fn covers(stack: &Stack, heading: &TitleHeading) -> bool {
    let bottom = stack.y + stack.height();
    blocks_in_column(stack, heading)
        .iter()
        .any(|block| stack.y + EPSILON < block.y + block.h && block.y + EPSILON < bottom)
}

/// The parts of the heading above or below the stack.
fn blocks_in_column(stack: &Stack, heading: &TitleHeading) -> Vec<Area> {
    let in_column = |block: &&Area| block.x < stack.x + stack.w && stack.x < block.x + block.w;
    let mut blocks: Vec<Area> = heading.blocks.iter().filter(in_column).copied().collect();
    if !blocks.is_empty() {
        blocks.extend(heading.divider);
    }
    blocks
}

/// Top and height of the free band for a stack `wanted` px tall: the lowest
/// one (under the heading) that holds it whole, else the tallest.
fn pick_band(blocks: &mut [Area], wanted: f32, screen: Area, limits: StackLimits) -> (f32, f32) {
    blocks.sort_by(|a, b| a.y.total_cmp(&b.y));
    let mut bands = Vec::with_capacity(blocks.len() + 1);
    let mut top = screen.y + limits.screen_margin;
    for block in blocks.iter() {
        bands.push((top, block.y - limits.heading_margin - top));
        top = top.max(block.y + block.h + limits.heading_margin);
    }
    bands.push((top, screen.y + screen.h - limits.screen_margin - top));
    bands
        .iter()
        .rev()
        .find(|(_, room)| *room + EPSILON >= wanted)
        .or_else(|| bands.iter().max_by(|a, b| a.1.total_cmp(&b.1)))
        .map(|(top, room)| (*top, room.max(1.0)))
        .unwrap_or((screen.y, screen.h.max(1.0)))
}

/// The stack with its gaps and buttons at their minimum.
fn smallest(stack: Stack, limits: StackLimits) -> Stack {
    Stack {
        gap: stack.gap.min(limits.min_gap),
        item_h: stack.item_h.min(limits.min_item_h),
        ..stack
    }
}

fn squeeze(stack: Stack, room: f32, limits: StackLimits) -> Stack {
    if stack.height() <= room + EPSILON {
        return stack;
    }
    let count = stack.count as f32;
    let gaps = count - 1.0;
    let least = smallest(stack, limits);
    let (min_gap, min_h) = (least.gap, least.item_h);
    if gaps > 0.0 {
        let gap = (room - count * stack.item_h) / gaps;
        if gap >= min_gap {
            return Stack { gap, ..stack };
        }
    }
    let item_h = (room - gaps * min_gap) / count;
    if item_h >= min_h {
        return Stack {
            gap: min_gap,
            item_h,
            ..stack
        };
    }
    let scale = room / least.height().max(1.0);
    Stack {
        gap: min_gap * scale,
        item_h: min_h * scale,
        ..stack
    }
}

/// Text size on a button squeezed from `full_h` to `item_h`: smaller with the
/// button, but not under `min_size` (or the theme's own size, if smaller).
pub fn squeezed_text_size(size: f64, item_h: f32, full_h: f32, min_size: f64) -> f64 {
    if item_h + EPSILON >= full_h {
        return size;
    }
    (size * f64::from(item_h / full_h)).max(min_size.min(size))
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
        min_item_h: 36.0,
        least_item_h: 24.0,
    };

    fn area(x: f32, y: f32, w: f32, h: f32) -> Area {
        Area { x, y, w, h }
    }

    /// A title, a subtitle and the line under them, ending at 204.
    fn heading() -> TitleHeading {
        TitleHeading {
            blocks: vec![
                area(440.0, 72.0, 400.0, 80.0),
                area(540.0, 156.0, 200.0, 32.0),
            ],
            divider: Some(area(0.0, 202.0, 1280.0, 2.0)),
        }
    }

    /// `count` buttons 52 px tall, 16 px apart, centred at `centre`.
    fn stack(count: usize, centre: f32) -> Stack {
        let mut made = Stack {
            x: 260.0,
            y: 0.0,
            w: 760.0,
            count,
            item_h: 52.0,
            gap: 16.0,
        };
        made.y = centre - made.height() / 2.0;
        made
    }

    fn fit(stack: Stack, heading: &TitleHeading) -> Stack {
        clear_of_heading(stack, heading, SCREEN, LIMITS)
    }

    #[test]
    fn a_stack_that_covers_nothing_stays_even_close_to_the_line() {
        for (count, centre) in [(6, 446.0), (7, 446.0), (1, 231.0)] {
            assert_eq!(fit(stack(count, centre), &heading()), stack(count, centre));
        }
    }

    #[test]
    fn it_moves_only_as_far_as_needed_before_anything_shrinks() {
        let up = fit(stack(5, 330.0), &heading());
        assert_eq!((up.y, up.item_h, up.gap), (212.0, 52.0, 16.0));
        let down = fit(stack(3, 680.0), &heading());
        assert_eq!((down.y + down.height(), down.gap), (708.0, 16.0));
    }

    #[test]
    fn gaps_shrink_before_the_buttons_do() {
        let eight = fit(stack(8, 446.0), &heading());
        assert_eq!((eight.y, eight.item_h), (212.0, 52.0));
        assert!(eight.gap > 6.0 && eight.gap < 16.0, "{eight:?}");
        assert!((eight.y + eight.height() - 708.0).abs() < 0.01);

        let nine = fit(stack(9, 446.0), &heading());
        assert_eq!(nine.gap, 6.0);
        assert!(nine.item_h >= 36.0 && nine.item_h < 52.0, "{nine:?}");
        assert!((nine.y + nine.height() - 708.0).abs() < 0.01);
    }

    #[test]
    fn a_very_tall_logo_squeezes_past_the_minimum_but_is_not_covered() {
        let logo = TitleHeading {
            blocks: vec![area(400.0, 40.0, 480.0, 430.0)],
            divider: None,
        };
        let eight = fit(stack(8, 446.0), &logo);
        assert_eq!(eight.y, 478.0);
        assert!(eight.item_h < 36.0 && eight.gap < 6.0);
        assert!((eight.item_h / eight.gap - 6.0).abs() < 0.01);
        assert!((eight.y + eight.height() - 708.0).abs() < 0.01);
    }

    #[test]
    fn with_no_room_left_the_buttons_cover_the_heading_but_stay_on_the_screen() {
        // Room for buttons only 13 px tall under this one.
        let huge = TitleHeading {
            blocks: vec![area(400.0, 40.0, 480.0, 540.0)],
            divider: None,
        };
        let eight = fit(stack(8, 446.0), &huge);
        assert_eq!((eight.item_h, eight.gap), (36.0, 6.0));
        assert_eq!(eight.y + eight.height(), 708.0);
        // The whole screen is heading.
        let all = TitleHeading {
            blocks: vec![SCREEN],
            divider: None,
        };
        let eight = fit(stack(8, 446.0), &all);
        assert_eq!((eight.item_h, eight.gap), (36.0, 6.0));
        assert!(eight.y >= 12.0 && eight.y + eight.height() <= 708.0);
        // A screen lower than the smallest stack: still all on it.
        let low = area(0.0, 0.0, 1280.0, 200.0);
        let eight = clear_of_heading(stack(8, 100.0), &all, low, LIMITS);
        assert!(eight.y >= 12.0 && eight.y + eight.height() <= 188.01);
    }

    #[test]
    fn a_side_column_stays_across_the_line() {
        let side = Stack {
            x: 40.0,
            w: 300.0,
            ..stack(8, 360.0)
        };
        assert_eq!(fit(side, &heading()), side);
    }

    #[test]
    fn hidden_parts_do_not_count() {
        let mut bare = heading();
        bare.divider = None;
        let close = stack(7, 422.0);
        assert_eq!(close.y, 192.0);
        assert_eq!(fit(close, &bare), close);
        assert_eq!(fit(close, &heading()).y, 212.0);
        bare.blocks.pop();
        let closer = stack(7, 385.0);
        assert_eq!(fit(closer, &bare), closer);
        // Nothing but the line: it alone moves nothing.
        bare.blocks.clear();
        bare.divider = heading().divider;
        assert_eq!(fit(closer, &bare), closer);
    }

    #[test]
    fn a_heading_at_the_bottom_leaves_the_buttons_above_it() {
        let low = TitleHeading {
            blocks: vec![area(440.0, 560.0, 400.0, 100.0)],
            divider: None,
        };
        let fitted = fit(stack(4, 480.0), &low);
        assert_eq!(fitted.y + fitted.height(), 552.0);
        assert_eq!((fitted.item_h, fitted.gap), (52.0, 16.0));
    }

    #[test]
    fn text_shrinks_with_the_button_down_to_the_minimum() {
        assert_eq!(squeezed_text_size(22.0, 52.0, 52.0, 14.0), 22.0);
        assert_eq!(squeezed_text_size(26.0, 39.0, 52.0, 14.0), 19.5);
        assert_eq!(squeezed_text_size(18.0, 26.0, 52.0, 14.0), 14.0);
        assert_eq!(squeezed_text_size(12.0, 26.0, 52.0, 14.0), 12.0);
    }

    #[test]
    fn no_buttons_is_fine() {
        assert_eq!(fit(stack(0, 100.0), &heading()).count, 0);
    }
}
