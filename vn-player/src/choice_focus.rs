//! Which answer of a choice is highlighted, and so taken by Space and Enter.
//!
//! None is until the player points at one: a reader who presses Space through
//! the lines must not take the first answer the moment the choice appears.

/// The highlighted answer, and where the mouse was last seen.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ChoiceFocus {
    selected: Option<usize>,
    /// `None` until the choice has seen the mouse, and after a menu covered it:
    /// the first place counts as standing still.
    mouse: Option<(f32, f32)>,
}

/// What the player did this frame.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ChoiceKeys {
    pub up: bool,
    pub down: bool,
    pub confirm: bool,
}

impl ChoiceFocus {
    pub fn selected(&self) -> Option<usize> {
        self.selected
    }

    /// The mouse may move while a menu is over the choice. That is not pointing
    /// at an answer.
    pub fn covered(&mut self) {
        self.mouse = None;
    }

    /// One frame: arrows move the highlight, a mouse that *moved* onto an answer
    /// takes it. Returns the answer Space or Enter takes, if one is highlighted.
    /// `under_mouse` is the answer at `mouse`.
    pub fn step(
        &mut self,
        count: usize,
        keys: ChoiceKeys,
        mouse: Option<(f32, f32)>,
        under_mouse: Option<usize>,
    ) -> Option<usize> {
        if count == 0 {
            self.selected = None;
            return None;
        }
        self.selected = self.selected.filter(|index| *index < count);
        if keys.down {
            self.selected = Some(self.selected.map_or(0, |index| (index + 1) % count));
        }
        if keys.up {
            self.selected = Some(
                self.selected
                    .map_or(count - 1, |index| (index + count - 1) % count),
            );
        }
        let moved = matches!((self.mouse, mouse), (Some(was), Some(now)) if was != now);
        if mouse.is_some() {
            self.mouse = mouse;
        }
        if let Some(index) = under_mouse.filter(|index| moved && *index < count) {
            self.selected = Some(index);
        }
        self.selected.filter(|_| keys.confirm)
    }

    /// After `step`: Space or Enter was pressed with no answer highlighted. It
    /// takes nothing, so the game says which keys choose.
    pub fn asks_for_hint(&self, count: usize, keys: ChoiceKeys) -> bool {
        count > 0 && keys.confirm && self.selected.is_none()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NONE: ChoiceKeys = ChoiceKeys {
        up: false,
        down: false,
        confirm: false,
    };
    const UP: ChoiceKeys = ChoiceKeys { up: true, ..NONE };
    const DOWN: ChoiceKeys = ChoiceKeys { down: true, ..NONE };
    const SPACE: ChoiceKeys = ChoiceKeys {
        confirm: true,
        ..NONE
    };

    #[test]
    fn space_takes_nothing_until_an_answer_is_highlighted() {
        let mut focus = ChoiceFocus::default();
        assert_eq!(focus.step(3, SPACE, None, None), None);
        assert_eq!(focus.step(3, SPACE, None, None), None);
        assert_eq!(focus.selected(), None);
        focus.step(3, DOWN, None, None);
        assert_eq!(focus.step(3, SPACE, None, None), Some(0));
    }

    #[test]
    fn only_a_confirm_that_takes_nothing_asks_for_the_hint() {
        let mut focus = ChoiceFocus::default();
        for keys in [NONE, UP, DOWN, SPACE] {
            let mut focus = ChoiceFocus::default();
            focus.step(2, keys, None, None);
            assert_eq!(focus.asks_for_hint(2, keys), keys == SPACE);
        }
        focus.step(2, DOWN, None, None);
        assert_eq!(focus.step(2, SPACE, None, None), Some(0));
        assert!(!focus.asks_for_hint(2, SPACE));
        assert!(!ChoiceFocus::default().asks_for_hint(0, SPACE));
    }

    #[test]
    fn down_starts_at_the_first_answer_and_up_at_the_last() {
        let mut focus = ChoiceFocus::default();
        focus.step(3, DOWN, None, None);
        assert_eq!(focus.selected(), Some(0));
        focus.step(3, UP, None, None);
        assert_eq!(focus.selected(), Some(2));
        focus.step(3, DOWN, None, None);
        assert_eq!(focus.selected(), Some(0));
        let mut focus = ChoiceFocus::default();
        focus.step(3, UP, None, None);
        assert_eq!(focus.selected(), Some(2));
    }

    #[test]
    fn a_mouse_that_only_lies_on_an_answer_does_not_highlight_it() {
        let mut focus = ChoiceFocus::default();
        let at = Some((400.0, 300.0));
        for _ in 0..3 {
            assert_eq!(focus.step(3, SPACE, at, Some(1)), None);
        }
        assert_eq!(focus.selected(), None);
        focus.step(3, NONE, Some((401.0, 300.0)), Some(1));
        assert_eq!(focus.selected(), Some(1));
        assert_eq!(focus.step(3, SPACE, Some((401.0, 300.0)), Some(1)), Some(1));
    }

    #[test]
    fn arrows_work_while_the_mouse_lies_on_an_answer() {
        let mut focus = ChoiceFocus::default();
        focus.step(3, NONE, Some((0.0, 0.0)), None);
        focus.step(3, NONE, Some((400.0, 300.0)), Some(1));
        focus.step(3, DOWN, Some((400.0, 300.0)), Some(1));
        assert_eq!(focus.selected(), Some(2));
    }

    #[test]
    fn a_mouse_moved_in_a_menu_over_the_choice_highlights_nothing() {
        let mut focus = ChoiceFocus::default();
        focus.step(3, NONE, Some((0.0, 0.0)), None);
        focus.covered();
        assert_eq!(focus.step(3, SPACE, Some((400.0, 300.0)), Some(1)), None);
        assert_eq!(focus.selected(), None);
    }

    #[test]
    fn a_choice_with_no_answers_is_harmless() {
        let mut focus = ChoiceFocus::default();
        focus.step(2, DOWN, None, None);
        assert_eq!(focus.step(0, SPACE, None, None), None);
        assert_eq!(focus.selected(), None);
    }
}
