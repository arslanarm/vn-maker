//! Keys and clicks reach the page in the order they were pressed (#njcjg6pz).
//!
//! WebKitGTK gives the page one key at a time and waits for its answer, but a
//! click goes past the waiting keys. With a page that lags behind the keyboard,
//! a click right after typing took the focus first: the end of the line was
//! typed into nothing, or pressed the button that was clicked.
//!
//! So a click that follows keys is held here, with everything after it, until
//! the page has had those keys. It is the system's own event that goes on then,
//! not an imitation. A click with no keys before it is never held.
//!
//! How the end of the waiting keys is known: WebKit sends the next key the
//! moment the page has answered the one before, and it sends our scripts on the
//! same way. A script that counts the keys the page has had, run again after
//! its own answer, comes after that next key; the same count twice means there
//! was none.

use std::collections::VecDeque;

/// Counts the keys the page has had. First on the page, so that nothing there
/// can stop a key before it is counted.
pub const COUNT_KEYS: &str = r#"(() => {
  let keys = 0;
  const count = () => { keys += 1; };
  window.addEventListener("keydown", count, true);
  window.addEventListener("keyup", count, true);
  Object.defineProperty(window, "__vnKeysHad", { get: () => keys });
})();"#;

/// The same key event is seen twice when the page made no use of it: WebKit
/// offers it to the window again.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KeyId {
    pub down: bool,
    pub code: u16,
    pub time: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Key(KeyId),
    Press,
    Motion,
    /// A button let go, the wheel.
    Pointer,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Arrived {
    /// Goes to the page now.
    Pass,
    Held,
    /// Held, and the first one: ask the page about the keys.
    Ask,
}

/// Keys remembered to know them the second time; more never wait at once.
const REMEMBERED: usize = 512;

pub struct Order<E> {
    /// Keys given to WebKit that the page may not have had yet.
    waiting: VecDeque<KeyId>,
    held: VecDeque<(Kind, E)>,
}

impl<E> Default for Order<E> {
    fn default() -> Self {
        Self {
            waiting: VecDeque::new(),
            held: VecDeque::new(),
        }
    }
}

impl<E> Order<E> {
    fn note(&mut self, key: KeyId) {
        if self.waiting.len() == REMEMBERED {
            self.waiting.pop_front();
        }
        self.waiting.push_back(key);
    }

    pub fn arrived(&mut self, kind: Kind, event: impl FnOnce() -> E) -> Arrived {
        if let Kind::Key(key) = kind {
            if self.waiting.contains(&key) {
                return Arrived::Pass;
            }
        }
        if !self.held.is_empty() {
            // Only where the pointer ends up matters, and there may be thousands.
            if kind == Kind::Motion && matches!(self.held.back(), Some((Kind::Motion, _))) {
                self.held.pop_back();
            }
            self.held.push_back((kind, event()));
            return Arrived::Held;
        }
        match kind {
            Kind::Key(key) => self.note(key),
            Kind::Press if !self.waiting.is_empty() => {
                self.held.push_back((kind, event()));
                return Arrived::Ask;
            }
            _ => {}
        }
        Arrived::Pass
    }

    /// The page has had every key: what was held may go on.
    pub fn caught_up(&mut self) {
        self.waiting.clear();
    }

    /// The next held event to go on; none: nothing is held, or the next is a
    /// click after keys that have only just gone on (see `holding`).
    pub fn take_next(&mut self) -> Option<E> {
        let (kind, _) = self.held.front()?;
        match *kind {
            Kind::Press if !self.waiting.is_empty() => return None,
            Kind::Key(key) => self.note(key),
            _ => {}
        }
        self.held.pop_front().map(|(_, event)| event)
    }

    pub fn holding(&self) -> bool {
        !self.held.is_empty()
    }
}

#[cfg(target_os = "linux")]
pub use platform::keep;

#[cfg(target_os = "linux")]
mod platform {
    use std::cell::{Cell, RefCell};
    use std::rc::Rc;

    use gtk::prelude::*;
    use gtk::{gdk, gio, glib};
    use javascriptcore::ValueExt;
    use webkit2gtk::{WebView, WebViewExt};

    use super::{Arrived, KeyId, Kind, Order};

    #[derive(Default)]
    struct Input {
        order: RefCell<Order<gdk::Event>>,
        /// A held event is going on: it is not to be held again.
        going_on: Cell<bool>,
    }

    /// Keep the input of this page in order. `COUNT_KEYS` must run on it.
    pub fn keep(webview: &WebView) {
        let input = Rc::new(Input::default());
        webview.connect_event(move |webview, event| {
            let Some(kind) = kind(event).filter(|_| !input.going_on.get()) else {
                return glib::Propagation::Proceed;
            };
            let arrived = input.order.borrow_mut().arrived(kind, || event.clone());
            match arrived {
                Arrived::Pass => return glib::Propagation::Proceed,
                Arrived::Held => {}
                Arrived::Ask => ask(webview, input.clone(), None),
            }
            glib::Propagation::Stop
        });
    }

    fn kind(event: &gdk::Event) -> Option<Kind> {
        use gdk::EventType::*;
        Some(match event.event_type() {
            down @ (KeyPress | KeyRelease) => Kind::Key(KeyId {
                down: down == KeyPress,
                code: event.downcast_ref::<gdk::EventKey>()?.hardware_keycode(),
                time: event.time(),
            }),
            ButtonPress | DoubleButtonPress | TripleButtonPress | TouchBegin => Kind::Press,
            MotionNotify | TouchUpdate => Kind::Motion,
            ButtonRelease | TouchEnd | TouchCancel | Scroll => Kind::Pointer,
            _ => return None,
        })
    }

    /// Ask until the page gives the same count twice. A page that is gone has
    /// no keys to wait for.
    fn ask(webview: &WebView, input: Rc<Input>, before: Option<i32>) {
        let page = webview.clone();
        webview.evaluate_javascript(
            "window.__vnKeysHad",
            None,
            None,
            gio::Cancellable::NONE,
            move |answer| {
                let had = answer
                    .ok()
                    .filter(|value| value.is_number())
                    .map(|value| value.to_int32());
                if had.is_some() && had != before {
                    return ask(&page, input, had);
                }
                go_on(&page, input);
            },
        );
    }

    fn go_on(webview: &WebView, input: Rc<Input>) {
        input.order.borrow_mut().caught_up();
        loop {
            // Not borrowed while the event goes on: it may bring others here.
            let next = input.order.borrow_mut().take_next();
            let Some(mut event) = next else { break };
            input.going_on.set(true);
            gtk::main_do_event(&mut event);
            input.going_on.set(false);
        }
        if input.order.borrow().holding() {
            ask(webview, input, None);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(code: u16) -> Kind {
        Kind::Key(KeyId {
            down: true,
            code,
            time: u32::from(code),
        })
    }

    fn drain(order: &mut Order<&'static str>) -> Vec<&'static str> {
        std::iter::from_fn(|| order.take_next()).collect()
    }

    #[test]
    fn a_click_without_keys_before_it_is_not_held() {
        let mut order = Order::default();
        assert_eq!(order.arrived(Kind::Motion, || "move"), Arrived::Pass);
        assert_eq!(order.arrived(Kind::Press, || "press"), Arrived::Pass);
        assert_eq!(order.arrived(Kind::Pointer, || "release"), Arrived::Pass);
        assert!(!order.holding());
    }

    #[test]
    fn a_click_after_keys_waits_with_all_that_follows() {
        let mut order = Order::default();
        assert_eq!(order.arrived(key(1), || "a"), Arrived::Pass);
        assert_eq!(order.arrived(Kind::Press, || "press"), Arrived::Ask);
        assert_eq!(order.arrived(Kind::Motion, || "move 1"), Arrived::Held);
        assert_eq!(order.arrived(Kind::Motion, || "move 2"), Arrived::Held);
        assert_eq!(order.arrived(Kind::Pointer, || "release"), Arrived::Held);
        assert_eq!(order.arrived(key(2), || "b"), Arrived::Held);
        assert_eq!(drain(&mut order), Vec::<&str>::new());
        order.caught_up();
        assert_eq!(drain(&mut order), ["press", "move 2", "release", "b"]);
        assert!(!order.holding());
    }

    #[test]
    fn a_second_click_waits_for_the_keys_between() {
        let mut order = Order::default();
        order.arrived(key(1), || "a");
        order.arrived(Kind::Press, || "press 1");
        order.arrived(key(2), || "b");
        order.arrived(Kind::Press, || "press 2");
        order.caught_up();
        assert_eq!(drain(&mut order), ["press 1", "b"]);
        assert!(order.holding());
        order.caught_up();
        assert_eq!(drain(&mut order), ["press 2"]);
    }

    #[test]
    fn a_key_the_page_did_not_use_is_not_held_the_second_time() {
        let mut order = Order::default();
        order.arrived(key(1), || "a");
        order.arrived(Kind::Press, || "press");
        assert_eq!(order.arrived(key(1), || "a again"), Arrived::Pass);
        order.caught_up();
        assert_eq!(drain(&mut order), ["press"]);
    }

    #[test]
    fn typing_without_clicks_does_not_pile_up() {
        let mut order: Order<&str> = Order::default();
        for code in 0..2000 {
            order.arrived(key(code), || "key");
        }
        assert_eq!(order.waiting.len(), REMEMBERED);
    }
}
