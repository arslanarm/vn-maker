//! Pure queue for achievement unlock toasts: one at a time, fixed order,
//! independent from regular `ui.toast` messages.

use std::collections::VecDeque;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToastItem {
    pub text: String,
    pub icon: Option<String>,
    pub shortenable: bool,
}

#[derive(Default)]
pub struct ToastQueue {
    pending: VecDeque<ToastItem>,
    current: Option<ToastItem>,
    deadline: f64,
}

impl ToastQueue {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, text: String, icon: Option<String>, shortenable: bool) {
        self.pending.push_back(ToastItem {
            text,
            icon,
            shortenable,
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

    pub fn clear(&mut self) {
        self.pending.clear();
        self.current = None;
        self.deadline = 0.0;
    }

    /// Advance timers in game time. `seconds` is the normal duration; when
    /// `shorten` is true (skip/Ctrl), remaining time is capped to `short`.
    pub fn tick(&mut self, now: f64, seconds: f64, short: f64, shorten: bool) {
        if let Some(_) = &self.current {
            if now >= self.deadline {
                self.current = None;
            }
        }
        if self.current.is_none() {
            if let Some(next) = self.pending.pop_front() {
                self.current = Some(next);
                self.deadline = now + seconds.max(0.0);
            }
        }
        if shorten && self.current.as_ref().is_some_and(|item| item.shortenable) {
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
        q.push("Achievement unlocked: met".into(), None, true);
        q.push(
            "Achievement unlocked: five".into(),
            Some("icon.png".into()),
            true,
        );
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
        q.push("met".into(), None, true);
        q.push("five".into(), None, true);
        q.tick(0.0, 3.0, 1.0, true);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("met"));
        assert!((q.remaining(0.0) - 1.0).abs() < 1e-9, "shortened to 1s");
        q.tick(1.0, 3.0, 1.0, true);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("five"));
        q.tick(2.0, 3.0, 1.0, true);
        assert!(q.current().is_none());
    }

    #[test]
    fn normal_toast_arriving_behind_achievement_is_shown_after_queue() {
        let mut q = ToastQueue::new();
        q.push("Achievement unlocked: first".into(), None, true);
        // Quick saved arrives while the achievement toast is showing.
        q.push("Quick saved".into(), None, false);
        q.tick(0.0, 3.0, 1.0, false);
        assert_eq!(
            q.current().map(|t| t.text.as_str()),
            Some("Achievement unlocked: first")
        );
        q.tick(3.0, 3.0, 1.0, false);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("Quick saved"));
        assert!(!q.current().unwrap().shortenable);
        q.tick(5.0, 3.0, 1.0, false);
        assert_eq!(q.current().map(|t| t.text.as_str()), Some("Quick saved"));
        q.tick(6.0, 3.0, 1.0, false);
        assert!(q.current().is_none());
    }
}
