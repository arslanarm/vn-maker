//! Scrolling of the credits: by hand, or by themselves when the theme turns
//! `extras.credits.auto_scroll` on.
//!
//! All distances are theme px, so the speed and the place in the credits stay
//! the same in any window size.

/// The credits wait this long after opening and after every wheel, drag or key
/// before they move by themselves (again).
pub const RESUME_AFTER_MS: f64 = 2000.0;

/// A line fades out over this part of its height as it leaves the credits area.
const EDGE_FADE: f32 = 1.0 / 3.0;

/// How far the credits can scroll: the last line stops at the bottom.
pub fn max_offset(content: f64, viewport: f64) -> f64 {
    (content - viewport).max(0.0)
}

/// Scrolled distance after `seconds` of automatic scroll from `start`. Stops at
/// the end and never loops.
pub fn offset(start: f64, seconds: f64, speed: f64, content: f64, viewport: f64) -> f64 {
    (start + speed.max(0.0) * seconds.max(0.0)).clamp(0.0, max_offset(content, viewport))
}

/// Whether the credits move by themselves now.
pub fn should_autoscroll(enabled: bool, reduce_motion: bool, idle_ms: f64, at_end: bool) -> bool {
    enabled && !reduce_motion && !at_end && idle_ms > RESUME_AFTER_MS
}

/// Opacity of a line at `top..top + height` in an area of `viewport` height.
/// Lines inside the area are fully visible; the outside part fades the line.
pub fn edge_opacity(top: f32, height: f32, viewport: f32) -> f32 {
    if height <= 0.0 {
        return 0.0;
    }
    let outside = (-top).max(top + height - viewport).max(0.0);
    (1.0 - outside / (height * EDGE_FADE)).clamp(0.0, 1.0)
}

/// What the player did with the credits in one frame.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ScrollInput {
    /// Distance asked for by the wheel and keys; positive shows later lines.
    pub by: f64,
    /// Vertical pointer position while the button is held on the credits.
    pub held_y: Option<f64>,
    /// A scroll key is held down.
    pub key_held: bool,
}

/// What the credits scroll in: theme settings and measured sizes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScrollArea {
    pub auto_scroll: bool,
    pub reduce_motion: bool,
    pub speed: f64,
    pub content: f64,
    pub viewport: f64,
}

/// Where the credits are. A new value starts from the top.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CreditsScroll {
    /// First shown line. Used while automatic scroll is off in the theme.
    pub line: usize,
    /// Scrolled distance. Used while automatic scroll is on in the theme.
    offset: f64,
    idle_ms: f64,
    last_y: Option<f64>,
    /// Left alone, the credits move by themselves, now or after the wait.
    self_moving: bool,
}

impl CreditsScroll {
    pub fn offset(&self) -> f64 {
        self.offset
    }

    /// Jump to a line/offset (the editor preview opening at an entry).
    pub fn show_at(&mut self, line: usize, offset: f64, max: f64) {
        self.line = line;
        self.offset = offset.clamp(0.0, max.max(0.0));
        self.idle_ms = 0.0;
        self.last_y = None;
    }

    /// Left alone, the credits go on by themselves, now or after the wait.
    pub fn moves_by_itself(&self) -> bool {
        self.self_moving
    }

    /// The pointer held the credits in the last frame.
    pub fn is_dragged(&self) -> bool {
        self.last_y.is_some()
    }

    /// Advance one frame: the player's input wins at once, otherwise the
    /// credits move by themselves after [`RESUME_AFTER_MS`].
    pub fn step(&mut self, input: ScrollInput, area: ScrollArea, dt_ms: f64) {
        let max = max_offset(area.content, area.viewport);
        let dragged = match (self.last_y, input.held_y) {
            (Some(before), Some(now)) => before - now,
            _ => 0.0,
        };
        self.last_y = input.held_y;
        self.offset = (self.offset + input.by + dragged).clamp(0.0, max);
        self.self_moving = should_autoscroll(
            area.auto_scroll,
            area.reduce_motion,
            f64::INFINITY,
            self.offset >= max,
        );
        if input.by != 0.0 || input.held_y.is_some() || input.key_held {
            self.idle_ms = 0.0;
            return;
        }
        self.idle_ms += dt_ms.max(0.0);
        if should_autoscroll(
            area.auto_scroll,
            area.reduce_motion,
            self.idle_ms,
            self.offset >= max,
        ) {
            // Only the part of the frame after the wait moves the credits.
            let moving_ms = (self.idle_ms - RESUME_AFTER_MS).min(dt_ms);
            self.offset = offset(
                self.offset,
                moving_ms / 1000.0,
                area.speed,
                area.content,
                area.viewport,
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: ScrollArea = ScrollArea {
        auto_scroll: true,
        reduce_motion: false,
        speed: 40.0,
        content: 900.0,
        viewport: 500.0,
    };

    fn run(scroll: &mut CreditsScroll, area: ScrollArea, ms: f64, frame_ms: f64) {
        for _ in 0..(ms / frame_ms).round() as usize {
            scroll.step(ScrollInput::default(), area, frame_ms);
        }
    }

    #[test]
    fn offset_is_speed_times_time_and_stops_at_the_end() {
        assert_eq!(offset(0.0, 0.0, 40.0, 900.0, 500.0), 0.0);
        assert_eq!(offset(0.0, 2.5, 40.0, 900.0, 500.0), 100.0);
        assert_eq!(offset(60.0, 1.0, 40.0, 900.0, 500.0), 100.0);
        assert_eq!(offset(0.0, 10.0, 40.0, 900.0, 500.0), 400.0);
        assert_eq!(offset(0.0, 1000.0, 40.0, 900.0, 500.0), 400.0);
        // Short credits have nowhere to go.
        assert_eq!(offset(0.0, 10.0, 40.0, 300.0, 500.0), 0.0);
    }

    #[test]
    fn autoscroll_needs_the_toggle_motion_idle_time_and_room() {
        let idle = RESUME_AFTER_MS + 1.0;
        assert!(should_autoscroll(true, false, idle, false));
        assert!(!should_autoscroll(false, false, idle, false));
        assert!(!should_autoscroll(true, true, idle, false));
        assert!(!should_autoscroll(true, false, RESUME_AFTER_MS, false));
        assert!(!should_autoscroll(true, false, idle, true));
    }

    #[test]
    fn credits_move_by_themselves_from_the_first_frame_to_the_end() {
        let mut scroll = CreditsScroll::default();
        // Still waiting: the picture stands, the clock runs.
        run(&mut scroll, AREA, 100.0, 100.0);
        assert_eq!(scroll.offset(), 0.0);
        assert!(scroll.moves_by_itself());
        run(&mut scroll, AREA, 60_000.0, 100.0);
        assert!(!scroll.moves_by_itself());
        for still in [
            ScrollArea {
                auto_scroll: false,
                ..AREA
            },
            ScrollArea {
                reduce_motion: true,
                ..AREA
            },
            ScrollArea {
                content: 300.0,
                ..AREA
            },
        ] {
            let mut scroll = CreditsScroll::default();
            run(&mut scroll, still, 100.0, 100.0);
            assert!(!scroll.moves_by_itself());
        }
    }

    #[test]
    fn credits_wait_then_move_the_same_at_any_frame_rate() {
        for frame_ms in [4.0, 16.0, 100.0] {
            let mut scroll = CreditsScroll::default();
            run(&mut scroll, AREA, 2000.0, frame_ms);
            assert_eq!(scroll.offset(), 0.0, "{frame_ms}");
            run(&mut scroll, AREA, 4000.0, frame_ms);
            assert!((scroll.offset() - 160.0).abs() < 1e-6, "{frame_ms}");
            run(&mut scroll, AREA, 20000.0, frame_ms);
            assert_eq!(scroll.offset(), 400.0, "{frame_ms}");
        }
    }

    #[test]
    fn the_toggle_off_and_reduce_motion_never_move_the_credits() {
        for area in [
            ScrollArea {
                auto_scroll: false,
                ..AREA
            },
            ScrollArea {
                reduce_motion: true,
                ..AREA
            },
        ] {
            let mut scroll = CreditsScroll::default();
            run(&mut scroll, area, 60000.0, 16.0);
            assert_eq!(scroll.offset(), 0.0);
            // Scrolling by hand still works.
            scroll.step(
                ScrollInput {
                    by: 30.0,
                    ..ScrollInput::default()
                },
                area,
                16.0,
            );
            assert_eq!(scroll.offset(), 30.0);
        }
    }

    #[test]
    fn wheel_key_and_drag_take_over_at_once_and_wait_the_same_time() {
        let inputs = [
            ScrollInput {
                by: -20.0,
                ..ScrollInput::default()
            },
            ScrollInput {
                key_held: true,
                ..ScrollInput::default()
            },
            ScrollInput {
                held_y: Some(300.0),
                ..ScrollInput::default()
            },
        ];
        for input in inputs {
            let mut scroll = CreditsScroll::default();
            run(&mut scroll, AREA, 4000.0, 10.0);
            let before = scroll.offset();
            scroll.step(input, AREA, 10.0);
            assert_eq!(scroll.offset(), before + input.by);
            let taken = scroll.offset();
            run(&mut scroll, AREA, RESUME_AFTER_MS, 10.0);
            assert_eq!(scroll.offset(), taken, "{input:?}");
            run(&mut scroll, AREA, 1000.0, 10.0);
            assert!((scroll.offset() - taken - 40.0).abs() < 1e-6, "{input:?}");
        }
    }

    #[test]
    fn drag_moves_with_the_pointer_and_holding_still_keeps_the_credits() {
        let held = |y: f64| ScrollInput {
            held_y: Some(y),
            ..ScrollInput::default()
        };
        let mut scroll = CreditsScroll::default();
        scroll.step(held(400.0), AREA, 16.0);
        assert_eq!(scroll.offset(), 0.0);
        scroll.step(held(340.0), AREA, 16.0);
        assert_eq!(scroll.offset(), 60.0);
        for _ in 0..1000 {
            scroll.step(held(340.0), AREA, 16.0);
        }
        assert_eq!(scroll.offset(), 60.0);
        // A new press elsewhere does not jump.
        scroll.step(ScrollInput::default(), AREA, 16.0);
        scroll.step(held(100.0), AREA, 16.0);
        assert_eq!(scroll.offset(), 60.0);
        scroll.step(held(900.0), AREA, 16.0);
        assert_eq!(scroll.offset(), 0.0);
    }

    #[test]
    fn scrolling_back_from_the_end_continues_later() {
        let mut scroll = CreditsScroll::default();
        run(&mut scroll, AREA, 60000.0, 16.0);
        assert_eq!(scroll.offset(), 400.0);
        let back = ScrollInput {
            by: -100.0,
            ..ScrollInput::default()
        };
        scroll.step(back, AREA, 16.0);
        run(&mut scroll, AREA, 60000.0, 16.0);
        assert_eq!(scroll.offset(), 400.0);
    }

    #[test]
    fn lines_fade_only_outside_the_credits_area() {
        assert_eq!(edge_opacity(0.0, 30.0, 500.0), 1.0);
        assert_eq!(edge_opacity(470.0, 30.0, 500.0), 1.0);
        assert!((edge_opacity(-5.0, 30.0, 500.0) - 0.5).abs() < 1e-6);
        assert!((edge_opacity(475.0, 30.0, 500.0) - 0.5).abs() < 1e-6);
        assert_eq!(edge_opacity(-10.0, 30.0, 500.0), 0.0);
        assert_eq!(edge_opacity(490.0, 30.0, 500.0), 0.0);
    }
}
