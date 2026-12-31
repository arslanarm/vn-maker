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
//! was none. So it does not matter which keys the page hears of: one that the
//! system or an input method took for itself, or one typed in a frame, only
//! leaves the count as it is, and the click goes on after two answers.
//!
//! A page that answers is waited for as long as it still gets keys: there are
//! only so many, those pressed after the click are held too. One that does not
//! answer at all for `SILENCE` is not waited for: the click goes on. Closing
//! and moving the window are not the page's events and never wait.

use std::collections::VecDeque;
use std::time::Duration;

/// How long the page may take over one answer. Between two answers it has one
/// key to deal with, under a second on the slowest computer measured.
pub const SILENCE: Duration = Duration::from_secs(10);

/// Counts the keys the page has had, and the presses and moves of the pointer
/// (see `moved`). First on the page, so that nothing there can stop one before
/// it is counted.
pub const COUNT_INPUT: &str = r#"(() => {
  let had = 0;
  const count = () => { had += 1; };
  for (const type of ["keydown", "keyup", "mousedown", "mousemove"]) window.addEventListener(type, count, true);
  Object.defineProperty(window, "__vnInputHad", { get: () => had });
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
    /// The system's word that the press just before was the second or the third.
    PressAgain,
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

/// Keys remembered to know them the second time.
const REMEMBERED: usize = 512;

pub struct Order<E> {
    /// The page may not have had all the keys given to WebKit.
    waiting: bool,
    /// A held move of the pointer has gone on, and the page may not have had it.
    /// It can begin a drag of the browser's own, which only a release that comes
    /// after its beginning ends: a sooner one leaves the pointer dragging.
    moved: bool,
    /// The last keys given to WebKit.
    given: VecDeque<KeyId>,
    held: VecDeque<(Kind, E)>,
}

impl<E> Default for Order<E> {
    fn default() -> Self {
        Self {
            waiting: false,
            moved: false,
            given: VecDeque::new(),
            held: VecDeque::new(),
        }
    }
}

impl<E> Order<E> {
    fn note(&mut self, key: KeyId) {
        if self.given.len() == REMEMBERED {
            self.given.pop_front();
        }
        self.given.push_back(key);
        self.waiting = true;
    }

    pub fn arrived(&mut self, kind: Kind, event: impl FnOnce() -> E) -> Arrived {
        if let Kind::Key(key) = kind {
            if self.given.contains(&key) {
                return Arrived::Pass;
            }
        }
        if !self.held.is_empty() {
            let replaced = match kind {
                // Only where the pointer ends up matters, and there may be thousands.
                Kind::Motion => Some(Kind::Motion),
                // WebKit leaves out a press when the next event in the system's
                // queue says this. A held one is not in that queue: with both, a
                // double click would be a triple one.
                Kind::PressAgain => Some(Kind::Press),
                _ => None,
            };
            if replaced.is_some() && self.held.back().map(|(kind, _)| *kind) == replaced {
                self.held.pop_back();
            }
            self.held.push_back((kind, event()));
            return Arrived::Held;
        }
        match kind {
            Kind::Key(key) => self.note(key),
            Kind::Press | Kind::PressAgain if self.waiting => {
                self.held.push_back((kind, event()));
                return Arrived::Ask;
            }
            _ => {}
        }
        Arrived::Pass
    }

    /// The page has had all it was given: what was held may go on.
    pub fn caught_up(&mut self) {
        self.waiting = false;
        self.moved = false;
    }

    /// The page does not answer: all that was held, not to be held again.
    pub fn let_go(&mut self) -> Vec<E> {
        self.caught_up();
        let held = std::mem::take(&mut self.held);
        held.into_iter()
            .map(|(kind, event)| {
                if let Kind::Key(key) = kind {
                    self.note(key);
                }
                event
            })
            .collect()
    }

    /// The next held event to go on; none: nothing is held, or the next is a
    /// click after keys, or a release after a move, that have only just gone on
    /// (see `holding`).
    pub fn take_next(&mut self) -> Option<E> {
        let (kind, _) = self.held.front()?;
        match *kind {
            Kind::Press | Kind::PressAgain if self.waiting => return None,
            Kind::Pointer if self.moved => return None,
            Kind::Key(key) => self.note(key),
            Kind::Motion => self.moved = true,
            _ => {}
        }
        self.held.pop_front().map(|(_, event)| event)
    }

    pub fn holding(&self) -> bool {
        !self.held.is_empty()
    }
}

#[cfg(target_os = "linux")]
pub use platform::{keep, keep_for};

#[cfg(target_os = "linux")]
mod platform {
    use std::cell::{Cell, RefCell};
    use std::rc::Rc;
    use std::time::Duration;

    use gtk::prelude::*;
    use gtk::{gdk, gio, glib};
    use javascriptcore::ValueExt;
    use webkit2gtk::{WebView, WebViewExt};

    use super::{Arrived, KeyId, Kind, Order, SILENCE};

    struct Input {
        silence: Duration,
        order: RefCell<Order<gdk::Event>>,
        /// A held event is going on: it is not to be held again.
        going_on: Cell<bool>,
        /// Lets the click go when the page does not answer the question asked
        /// now. An answer that comes after it is too late.
        timer: RefCell<Option<glib::SourceId>>,
        question: Cell<u64>,
    }

    /// Keep the input of this page in order. `COUNT_INPUT` must run on it.
    pub fn keep(webview: &WebView) {
        keep_for(webview, SILENCE);
    }

    /// `keep` with another limit on the page's silence.
    pub fn keep_for(webview: &WebView, silence: Duration) {
        let input = Rc::new(Input {
            silence,
            order: RefCell::default(),
            going_on: Cell::default(),
            timer: RefCell::default(),
            question: Cell::default(),
        });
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
            ButtonPress | TouchBegin => Kind::Press,
            DoubleButtonPress | TripleButtonPress => Kind::PressAgain,
            MotionNotify | TouchUpdate => Kind::Motion,
            ButtonRelease | TouchEnd | TouchCancel | Scroll => Kind::Pointer,
            _ => return None,
        })
    }

    /// Ask until the page gives the same count twice. A page that is gone has
    /// no keys to wait for.
    fn ask(webview: &WebView, input: Rc<Input>, before: Option<i32>) {
        let question = input.question.get() + 1;
        input.question.set(question);
        let silent = input.clone();
        let timer = glib::timeout_add_local_once(input.silence, move || {
            silent.timer.take();
            silent.question.set(question + 1);
            let held = silent.order.borrow_mut().let_go();
            held.into_iter().for_each(|event| pass(&silent, event));
        });
        input.timer.replace(Some(timer));
        let page = webview.clone();
        webview.evaluate_javascript(
            "window.__vnInputHad",
            None,
            None,
            gio::Cancellable::NONE,
            move |answer| {
                if input.question.get() != question {
                    return;
                }
                if let Some(timer) = input.timer.take() {
                    timer.remove();
                }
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
            let Some(event) = next else { break };
            pass(&input, event);
        }
        if input.order.borrow().holding() {
            ask(webview, input, None);
        }
    }

    /// The system's own event, with its own time: a double click is still one.
    fn pass(input: &Input, mut event: gdk::Event) {
        input.going_on.set(true);
        gtk::main_do_event(&mut event);
        input.going_on.set(false);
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
        assert_eq!(drain(&mut order), ["press", "move 2"]);
        // The page may begin a drag of its own: let go only after that.
        assert!(order.holding());
        order.caught_up();
        assert_eq!(drain(&mut order), ["release", "b"]);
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
        // Nor when it comes back late, with something else held by then.
        order.arrived(key(2), || "b");
        order.arrived(Kind::Press, || "press 2");
        assert_eq!(order.arrived(key(1), || "a again"), Arrived::Pass);
    }

    #[test]
    fn a_silent_page_gets_all_that_was_held_at_once() {
        let mut order = Order::default();
        order.arrived(key(1), || "a");
        order.arrived(Kind::Press, || "press 1");
        order.arrived(key(2), || "b");
        order.arrived(Kind::Press, || "press 2");
        order.arrived(Kind::Pointer, || "release");
        assert_eq!(order.let_go(), ["press 1", "b", "press 2", "release"]);
        assert!(!order.holding());
        // A held key is known when the page makes no use of it, too.
        assert_eq!(order.arrived(key(2), || "b again"), Arrived::Pass);
    }

    #[test]
    fn a_held_double_click_stays_whole() {
        let mut order = Order::default();
        order.arrived(key(1), || "a");
        let double = [
            (Kind::Press, "press"),
            (Kind::Pointer, "release"),
            (Kind::Press, "press again"),
            (Kind::PressAgain, "double"),
            (Kind::Pointer, "release again"),
        ];
        for (kind, name) in double {
            assert_ne!(order.arrived(kind, || name), Arrived::Pass);
        }
        order.caught_up();
        // As WebKit gets it from the system: the second press once, as a double.
        assert_eq!(
            drain(&mut order),
            ["press", "release", "double", "release again"]
        );
    }

    #[test]
    fn typing_without_clicks_does_not_pile_up() {
        let mut order: Order<&str> = Order::default();
        for code in 0..2000 {
            order.arrived(key(code), || "key");
        }
        assert_eq!(order.given.len(), REMEMBERED);
    }
}
