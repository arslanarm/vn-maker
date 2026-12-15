//! Pure toast queue: achievement unlocks are FIFO and never lost; normal
//! messages replace the current/pending normal toast but wait behind an
//! achievement toast that is on screen.

use std::collections::VecDeque;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToastKind {
    Achievement,
    Normal,
}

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
        if self.current.as_ref().is_some_and(|t| now >= self.deadline) {
            self.current = None;
        }
        // New normal replaces the currently shown normal immediately.
        if self
            .current
            .as_ref()
            .is_some_and(|t| t.kind == ToastKind::Normal)
        {
            if let Some(next) = self.pending_normal.take() {
                self.current = Some(next);
                self.deadline = now + seconds.max(0.0);
            }
        }
        if self.current.is_none() {
            if let Some(next) = self.achievements.pop_front() {
                self.current = Some(next);
                self.deadline = now + seconds.max(0.0);
            } else if let Some(next) = self.pending_normal.take() {
                self.current = Some(next);
                self.deadline = now + seconds.max(0.0);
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
}
