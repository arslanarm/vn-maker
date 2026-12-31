//! Whether the "Play from here" window is the one in use.
//!
//! It opens over the editor, and the editor's preview goes on drawing under it:
//! the system does not tell a page that another window covers it (#tf3x9mm5).
//! The page is told when the game has the focus, and lets its preview rest.

use tauri::{Emitter, Manager, Window, WindowEvent};

pub const IN_USE: &str = "preview://in-use";

/// What an event of a window says about it. When in doubt the game is not in
/// use: a preview drawn for nobody is better than a frozen one.
fn in_use(label: &str, event: &WindowEvent) -> Option<bool> {
    match (label, event) {
        ("preview", WindowEvent::Focused(focused)) => Some(*focused),
        ("preview", WindowEvent::Destroyed) | ("main", WindowEvent::Focused(true)) => Some(false),
        _ => None,
    }
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if let Some(in_use) = in_use(window.label(), event) {
        let _ = window.app_handle().emit_to("main", IN_USE, in_use);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_game_is_in_use_only_while_it_has_the_focus() {
        let (on, off) = (WindowEvent::Focused(true), WindowEvent::Focused(false));
        assert_eq!(in_use("preview", &on), Some(true));
        assert_eq!(in_use("preview", &off), Some(false));
        assert_eq!(in_use("preview", &WindowEvent::Destroyed), Some(false));
        assert_eq!(in_use("main", &on), Some(false));
        // The game may not have it yet, or another program took it.
        assert_eq!(in_use("main", &off), None);
        assert_eq!(in_use("main", &WindowEvent::Destroyed), None);
    }
}
