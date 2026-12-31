//! Pure toast queue: achievement unlocks are FIFO and never lost; normal
//! messages replace the current/pending normal toast but wait behind an
//! achievement toast that is on screen.

use std::collections::VecDeque;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToastKind {
    Achievement,
    Normal,
    /// A word about the keys: shorter on the screen, otherwise a normal one.
    Hint,
}

/// How long a [`ToastKind::Hint`] stays.
pub const HINT_SECONDS: f64 = 2.0;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToastItem {
    pub text: String,
    pub icon: Option<String>,
    pub kind: ToastKind,
}

#[derive(Default)]
pub struct ToastQueue {
    achievements: VecDeque<ToastItem>,
    pending_normal: Option<ToastItem>,
    current: Option<ToastItem>,
    deadline: f64,
}

fn on_screen(item: &ToastItem, seconds: f64) -> f64 {
    match item.kind {
        ToastKind::Hint => seconds.min(HINT_SECONDS),
        _ => seconds,
    }
    .max(0.0)
}

impl ToastQueue {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push_achievement(&mut self, text: String, icon: Option<String>) {
        self.achievements.push_back(ToastItem {
            text,
            icon,
            kind: ToastKind::Achievement,
        });
    }

    /// Regular messages replace each other: at most one waits while another
    /// toast is on screen (e.g. an achievement).
    pub fn push_normal(&mut self, text: String, icon: Option<String>) {
        self.pending_normal = Some(ToastItem {
            text,
            icon,
            kind: ToastKind::Normal,
        });
    }

    /// Tell the player about a key. Asked again, it stays as long again.
    pub fn push_hint(&mut self, text: String) {
        self.pending_normal = Some(ToastItem {
            text,
            icon: None,
            kind: ToastKind::Hint,
        });
    }

    /// The hint has done its work: it goes at once.
    pub fn end_hint(&mut self) {
        let is_hint = |item: &ToastItem| item.kind == ToastKind::Hint;
        self.pending_normal.take_if(|item| is_hint(item));
        self.current.take_if(|item| is_hint(item));
    }

    pub fn current(&self) -> Option<&ToastItem> {
        self.current.as_ref()
    }

    pub fn remaining(&self, now: f64) -> f64 {
        (self.deadline - now).max(0.0)
    }

    pub fn is_active(&self) -> bool {
        self.current.is_some()
    }

    /// Advance timers in game time. `shorten` caps an achievement toast's
    /// remaining time to `short` (skip/Ctrl); normal toasts keep full time.
    pub fn tick(&mut self, now: f64, seconds: f64, short: f64, shorten: bool) {
        if self.current.as_ref().is_some_and(|_| now >= self.deadline) {
            self.current = None;
        }
        // New normal replaces the currently shown normal immediately.
        if self
            .current
            .as_ref()
            .is_some_and(|t| t.kind != ToastKind::Achievement)
        {
            if let Some(next) = self.pending_normal.take() {
                self.deadline = now + on_screen(&next, seconds);
                self.current = Some(next);
            }
        }
        if self.current.is_none() {
            if let Some(next) = self.achievements.pop_front() {
                self.deadline = now + on_screen(&next, seconds);
                self.current = Some(next);
            } else if let Some(next) = self.pending_normal.take() {
                self.deadline = now + on_screen(&next, seconds);
                self.current = Some(next);
            }
        }
        if shorten
            && self
                .current
                .as_ref()
                .is_some_and(|t| t.kind == ToastKind::Achievement)
        {
            let remaining = self.deadline - now;
            if remaining > short {
                self.deadline = now + short.max(0.0);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_unlocks_show_two_toasts_in_order() {
        let mut q = ToastQueue::new();
        q.push_achievement("Achievement unlocked: met".into(), None);
        q.push_achievement("Achievement unlocked: five".into(), Some("icon.png".into()));
        q.tick(0.0, 3.0, 1.0, false);
        assert_eq!(
            q.current().map(|t| t.text.as_str()),
            Some("Achievement unlocked: met")
        );
        q.tick(1.0, 3.0, 1.0, false);
        assert_eq!(
            q.current().map(|t| t.text.as_str()),
            Some("Achievement unlocked: met")
        );
        q.tick(3.0, 3.0, 1.0, false);
        assert_eq!(
            q.current().map(|t| t.text.as_str()),
            Some("Achievement unlocked: five")
        );
        assert_eq!(
            q.current().and_then(|t| t.icon.as_deref()),
            Some("icon.png")
        );
        q.tick(5.0, 3.0, 1.0, false);
        assert_eq!(
            q.current().map(|t| t.text.as_str()),
            Some("Achievement unlocked: five")
        );
        q.tick(6.0, 3.0, 1.0, false);
        assert!(q.current().is_none());
    }

    #[test]
    fn skip_or_ctrl_shortens_unlock_but_does_not_suppress() {
        let mut q = ToastQueue::new();
        q.push_achievement("met".into(), None);
        q.push_achievement("five".into(), None);
        q.tick(0.0, 3.0, 1.0, true);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("met"));
        assert!((q.remaining(0.0) - 1.0).abs() < 1e-9, "shortened to 1s");
        q.tick(1.0, 3.0, 1.0, true);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("five"));
        q.tick(2.0, 3.0, 1.0, true);
        assert!(q.current().is_none());
    }

    #[test]
    fn normal_toast_arriving_behind_achievement_is_shown_after_it() {
        let mut q = ToastQueue::new();
        q.push_achievement("Achievement unlocked: first".into(), None);
        q.push_normal("Quick saved".into(), None);
        q.tick(0.0, 3.0, 1.0, false);
        assert_eq!(
            q.current().map(|t| t.text.as_str()),
            Some("Achievement unlocked: first")
        );
        q.tick(3.0, 3.0, 1.0, false);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("Quick saved"));
        assert_eq!(q.current().unwrap().kind, ToastKind::Normal);
        q.tick(6.0, 3.0, 1.0, false);
        assert!(q.current().is_none());
    }

    #[test]
    fn three_normal_pushes_show_only_the_last() {
        let mut q = ToastQueue::new();
        q.push_normal("Quick saved 1".into(), None);
        q.tick(0.0, 3.0, 1.0, false);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("Quick saved 1"));
        q.push_normal("Quick saved 2".into(), None);
        q.push_normal("Quick saved 3".into(), None);
        q.tick(0.1, 3.0, 1.0, false);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("Quick saved 3"));
        assert!(q.achievements.is_empty());
        q.tick(3.2, 3.0, 1.0, false);
        assert!(q.current().is_none());
    }

    #[test]
    fn normal_during_normal_replaces_immediately() {
        let mut q = ToastQueue::new();
        q.push_normal("Saved".into(), None);
        q.tick(0.0, 3.0, 1.0, false);
        q.push_normal("Quick saved".into(), None);
        q.tick(1.0, 3.0, 1.0, false);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("Quick saved"));
        assert!(
            (q.remaining(1.0) - 3.0).abs() < 1e-9,
            "timer restarts on replace"
        );
    }

    #[test]
    fn normal_pushes_during_achievement_collapse_to_last() {
        let mut q = ToastQueue::new();
        q.push_achievement("Achievement unlocked: met".into(), None);
        q.tick(0.0, 3.0, 1.0, false);
        q.push_normal("Saved 1".into(), None);
        q.push_normal("Quick saved".into(), None);
        q.tick(0.5, 3.0, 1.0, false);
        assert_eq!(
            q.current().map(|t| t.text.as_str()),
            Some("Achievement unlocked: met")
        );
        q.tick(3.0, 3.0, 1.0, false);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("Quick saved"));
        q.tick(6.0, 3.0, 1.0, false);
        assert!(q.current().is_none());
    }

    #[test]
    fn a_hint_is_short_comes_back_and_goes_when_it_did_its_work() {
        let mut queue = ToastQueue::new();
        queue.push_hint("keys".into());
        queue.tick(0.0, 3.0, 1.0, false);
        assert_eq!(queue.current().unwrap().text, "keys");
        // Pressed again: as long again, and still one.
        queue.push_hint("keys".into());
        queue.tick(1.5, 3.0, 1.0, false);
        assert_eq!(queue.remaining(1.5), HINT_SECONDS);
        queue.tick(3.4, 3.0, 1.0, false);
        assert!(queue.is_active());
        queue.tick(3.5, 3.0, 1.0, false);
        assert!(!queue.is_active());

        queue.push_hint("keys".into());
        queue.tick(4.0, 3.0, 1.0, false);
        queue.end_hint();
        assert!(!queue.is_active());
        // Only the hint: a message stays.
        queue.push_normal("saved".into(), None);
        queue.tick(5.0, 3.0, 1.0, false);
        queue.end_hint();
        assert_eq!(queue.remaining(5.0), 3.0);
    }
}
