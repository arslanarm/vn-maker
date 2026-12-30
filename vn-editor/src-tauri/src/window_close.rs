//! Closing the editor's window with unsaved edits (#y6enwmh6).
//!
//! Only the page knows about the edits and can ask about them, so the host
//! passes the request on and the page ends the editor with `editor_close`. The
//! window must close without the page's help too: a page that is not there
//! (loading, crashed) is not asked, and one that does not even say it has
//! heard the request is not waited for. The recovery copy stays in both cases.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, State, Window, WindowEvent};

/// How long the page may take to say it has heard the request. The artist's
/// answer has no limit.
const HEARD_WITHIN: Duration = Duration::from_secs(5);
const REQUESTED: &str = "window://close-requested";

#[derive(Debug, Default)]
struct Requests {
    /// The page is there to be asked.
    listening: bool,
    asked: u64,
    heard: u64,
}

impl Requests {
    /// The number of the request to pass on; none: close at once.
    fn requested(&mut self) -> Option<u64> {
        self.listening.then(|| {
            self.asked += 1;
            self.asked
        })
    }

    fn heard(&mut self, request: u64) {
        self.heard = self.heard.max(request);
    }

    fn unheard(&self, request: u64) -> bool {
        self.heard < request
    }

    /// True: the artist was closing the window as the page went.
    fn page_gone(&mut self) -> bool {
        self.listening = false;
        self.unheard(self.asked)
    }
}

#[derive(Default)]
pub struct WindowClose(Mutex<Requests>);

impl WindowClose {
    /// The page is gone or about to be: nobody to ask until the next one says
    /// so. True: it had not heard yet that the window is being closed, so there
    /// is no point in loading it again.
    pub fn page_gone(&self) -> bool {
        self.0.lock().unwrap().page_gone()
    }
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if window.label() != "main" {
        return;
    }
    // Always through `exit`: a "Play from here" window alone would keep the
    // editor running.
    api.prevent_close();
    let app = window.app_handle().clone();
    let request = app.state::<WindowClose>().0.lock().unwrap().requested();
    let Some(request) = request else {
        return app.exit(0);
    };
    if let Err(error) = app.emit_to("main", REQUESTED, request) {
        eprintln!("[vn-editor] cannot ask the page about closing: {error}");
        return app.exit(0);
    }
    std::thread::spawn(move || {
        std::thread::sleep(HEARD_WITHIN);
        let unheard = app
            .state::<WindowClose>()
            .0
            .lock()
            .unwrap()
            .unheard(request);
        if unheard {
            eprintln!("[vn-editor] the page does not answer: closing without it");
            // Unlike `exit`, this ends the process of a frozen page as well.
            for window in app.webview_windows().into_values() {
                let _ = window.destroy();
            }
            std::thread::sleep(Duration::from_secs(1));
            app.exit(0);
        }
    });
}

/// The page can be asked from now on, or not any more. Not async: the calls
/// must keep their order.
#[tauri::command(rename_all = "snake_case")]
pub fn window_close_watch(close: State<'_, WindowClose>, on: bool) {
    close.0.lock().unwrap().listening = on;
}

#[tauri::command(rename_all = "snake_case")]
pub fn window_close_heard(close: State<'_, WindowClose>, request: u64) {
    close.0.lock().unwrap().heard(request);
}

/// The question must be seen: the system can close a minimised window as well.
#[tauri::command(rename_all = "snake_case")]
pub fn window_show(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_that_is_not_there_is_not_asked() {
        let close = WindowClose::default();
        assert_eq!(close.0.lock().unwrap().requested(), None);
        close.0.lock().unwrap().listening = true;
        assert_eq!(close.0.lock().unwrap().requested(), Some(1));
        close.page_gone();
        assert_eq!(close.0.lock().unwrap().requested(), None);
    }

    #[test]
    fn a_page_that_dies_before_it_hears_the_request_is_not_loaded_again() {
        let mut requests = Requests {
            listening: true,
            ..Requests::default()
        };
        assert!(!requests.page_gone());
        requests.listening = true;
        let request = requests.requested().unwrap();
        assert!(requests.page_gone());
        requests.heard(request);
        assert!(!requests.page_gone());
    }

    #[test]
    fn a_request_the_page_has_heard_is_waited_for() {
        let mut requests = Requests {
            listening: true,
            ..Requests::default()
        };
        let first = requests.requested().unwrap();
        assert!(requests.unheard(first));
        requests.heard(first);
        assert!(!requests.unheard(first));
    }

    #[test]
    fn a_page_that_hangs_after_the_first_request_does_not_hold_the_next_one() {
        let mut requests = Requests {
            listening: true,
            ..Requests::default()
        };
        let first = requests.requested().unwrap();
        let second = requests.requested().unwrap();
        requests.heard(first);
        assert!(!requests.unheard(first));
        assert!(requests.unheard(second));
        // An older answer that comes late changes nothing.
        requests.heard(second);
        requests.heard(first);
        assert!(!requests.unheard(second));
    }
}
