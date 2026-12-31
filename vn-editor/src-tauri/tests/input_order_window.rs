//! A click right after typing, in a real WebKitGTK window with a page that is
//! slower than the typing (#njcjg6pz). Without `input_order::keep` the click
//! must overtake the keys here every time, or this test would prove nothing.
//!
//! Needs a display: `xvfb-run -a cargo test -p vn-editor --test input_order_window`.
//! Without one it only says so, unless `VN_WINDOW_TESTS=1` asks for it.

#[cfg(not(target_os = "linux"))]
fn main() {}

#[cfg(target_os = "linux")]
fn main() {
    if gtk::init().is_err() {
        assert!(
            std::env::var_os("VN_WINDOW_TESTS").is_none(),
            "VN_WINDOW_TESTS is set, but there is no display"
        );
        println!("input_order_window: skipped, no display (run it with xvfb-run -a)");
        return;
    }
    for (name, test) in window::TESTS {
        println!("input_order_window: {name}");
        test();
    }
    println!("input_order_window: ok");
}

#[cfg(target_os = "linux")]
mod window {
    use std::cell::RefCell;
    use std::rc::Rc;
    use std::time::{Duration, Instant};

    use gdk::ffi::{GdkEvent, GdkWindow};
    use gdk::EventType;
    use gtk::glib::translate::{IntoGlib, ToGlibPtr, ToGlibPtrMut};
    use gtk::prelude::*;
    use gtk::{gdk, gio, glib};
    use javascriptcore::ValueExt;
    use vn_editor_lib::input_order;
    use webkit2gtk::{WebView, WebViewExt};

    pub const TESTS: &[(&str, fn())] = &[
        ("without the fix the click overtakes", without_the_fix),
        (
            "keys before a click stay in their field",
            keys_before_a_click,
        ),
        ("two clicks with words between", two_clicks),
        ("a click with no keys before it", no_keys_before),
        ("double, right, dragged, wheel", whole_clicks),
        ("a drag the browser itself makes", browser_drag),
        ("only Shift, a held key, a dead key", odd_keys),
        ("a key typed in a frame", key_in_a_frame),
        ("the page is loaded again", loaded_again),
        ("the page's process dies", page_dies),
        ("a page that counts nothing", counts_nothing),
        ("a page that hangs", page_hangs),
        ("closing the window", closing),
    ];

    /// Two fields, a button and a thing to drag under each other, 100 px each.
    const FIELDS: &str = r#"<!doctype html><style>
        * { margin: 0; box-sizing: border-box; }
        textarea, button, div { display: block; width: 400px; height: 100px; }
      </style><textarea id="one"></textarea><textarea id="two"></textarea><button id="go">Go</button><div id="tile" draggable="true">Tile</div>"#;
    /// Every key takes the page `SLOW` ms: many times longer than to press it.
    const LOG: &str = r#"
        const order = [], mouse = [];
        let clicks = 0;
        addEventListener("keydown", (event) => {
          for (const until = performance.now() + SLOW; performance.now() < until;);
          order.push(event.key);
        });
        // The press takes the focus; the click itself comes with the release.
        addEventListener("mousedown", (event) => order.push(`<${event.target.id}>`));
        for (const type of ["mousedown", "mouseup", "dblclick", "contextmenu", "dragstart"])
          addEventListener(type, (event) => {
            mouse.push(`${type}${event.button || ""}`);
            if (type === "contextmenu") event.preventDefault();
          });
        addEventListener("mousemove", (event) => { if (event.buttons && mouse.at(-1) !== "drag") mouse.push("drag"); });
        go.addEventListener("click", () => { clicks += 1; });
        one.focus();"#;

    const WORDS: &str = "one two three four five six.";
    const ONE: f64 = 50.0;
    const TWO: f64 = 150.0;
    const GO: f64 = 250.0;
    const TILE: f64 = 350.0;
    /// Far under `SILENCE`: the click was not waiting for that.
    const SOON: Duration = Duration::from_millis(1500);

    fn html(slow: u32, counted: bool) -> String {
        let count = if counted {
            input_order::COUNT_INPUT
        } else {
            ""
        };
        let log = LOG.replace("SLOW", &slow.to_string());
        format!("{FIELDS}<script>{count}{log}</script>")
    }

    struct Page {
        window: gtk::Window,
        view: WebView,
        time: u32,
        /// Through the system's queue, where WebKit looks ahead for a double click.
        queued: bool,
        /// When a press went on to WebKit.
        pressed: Rc<RefCell<Vec<Instant>>>,
    }

    impl Page {
        fn open(html: &str, keep: impl FnOnce(&WebView)) -> Self {
            let window = gtk::Window::new(gtk::WindowType::Toplevel);
            window.set_default_size(400, 400);
            let view = WebView::new();
            keep(&view);
            let pressed = Rc::new(RefCell::new(Vec::new()));
            let into = pressed.clone();
            view.connect_button_press_event(move |_, _| {
                into.borrow_mut().push(Instant::now());
                glib::Propagation::Proceed
            });
            window.add(&view);
            window.show_all();
            view.grab_focus();
            view.load_html(html, None);
            let page = Self {
                window,
                view,
                time: 1000,
                queued: false,
                pressed,
            };
            page.wait_for("document.activeElement?.id === 'one'");
            page
        }

        fn in_order() -> Self {
            Self::open(&html(25, true), input_order::keep)
        }

        fn eval(&self, script: &str) -> String {
            let answer = Rc::new(RefCell::new(None));
            let into = answer.clone();
            self.view.evaluate_javascript(
                script,
                None,
                None,
                gio::Cancellable::NONE,
                move |result| {
                    let text = result
                        .ok()
                        .map_or_else(String::new, |value| value.to_str().to_string());
                    *into.borrow_mut() = Some(text);
                },
            );
            while answer.borrow().is_none() {
                glib::MainContext::default().iteration(true);
            }
            answer.take().unwrap()
        }

        fn wait_for(&self, condition: &str) {
            let started = Instant::now();
            while self.eval(condition) != "true" {
                assert!(
                    started.elapsed() < Duration::from_secs(20),
                    "never came true: {condition}; the page had {} and {}",
                    self.eval("order.join('')"),
                    self.eval("mouse.join(' ')")
                );
            }
        }

        /// Click, and how long the press was held back.
        fn held(&mut self, y: f64) -> Duration {
            let before = self.pressed.borrow().len();
            let sent = Instant::now();
            self.click(y);
            while self.pressed.borrow().len() == before {
                assert!(sent.elapsed() < Duration::from_secs(20), "never let go");
                // Wakes by itself: a page that is gone brings no events.
                glib::timeout_add_local_once(Duration::from_millis(5), || {});
                glib::MainContext::default().iteration(true);
            }
            self.pressed.borrow()[before] - sent
        }

        fn send(&mut self, kind: EventType, set: impl FnOnce(*mut GdkEvent, u32)) {
            self.time += 1;
            let mut event = gdk::Event::new(kind);
            set(event.to_glib_none_mut().0, self.time);
            if self.queued {
                event.put();
            } else {
                gtk::main_do_event(&mut event);
            }
        }

        fn key(&mut self, kind: EventType, keyval: u32, code: u32) {
            let window: *mut GdkWindow = self.window.window().unwrap().to_glib_full();
            let keyboard = self.window.display().default_seat().unwrap().keyboard();
            // SAFETY: a fresh key event, its fields plain values; the event
            // owns the reference to its window.
            self.send(kind, |event, time| unsafe {
                (*event).key.window = window;
                (*event).key.time = time;
                (*event).key.keyval = keyval;
                (*event).key.hardware_keycode = code as u16;
                gdk::ffi::gdk_event_set_device(event, keyboard.to_glib_none().0);
            });
        }

        /// The real key: the page reads its place on the keyboard too.
        fn code(&self, letter: char) -> u32 {
            let keymap = gdk::Keymap::for_display(&self.window.display()).unwrap();
            keymap.entries_for_keyval(letter as u32)[0].keycode()
        }

        fn type_text(&mut self, text: &str) {
            for letter in text.chars() {
                let code = self.code(letter);
                self.key(EventType::KeyPress, letter as u32, code);
                self.key(EventType::KeyRelease, letter as u32, code);
            }
        }

        fn button(&mut self, kind: EventType, button: u32, y: f64) {
            let window: *mut GdkWindow = self.view.window().unwrap().to_glib_full();
            let pointer = self.window.display().default_seat().unwrap().pointer();
            let down = match (kind, button) {
                (EventType::ButtonRelease, 1) => gdk::ModifierType::BUTTON1_MASK,
                (EventType::ButtonRelease, _) => gdk::ModifierType::BUTTON3_MASK,
                _ => gdk::ModifierType::empty(),
            };
            // SAFETY: as in `key`.
            self.send(kind, |event, time| unsafe {
                (*event).button.window = window;
                (*event).button.time = time;
                (*event).button.x = 200.0;
                (*event).button.y = y;
                (*event).button.x_root = 200.0;
                (*event).button.y_root = y;
                (*event).button.button = button;
                (*event).button.state = down.into_glib();
                gdk::ffi::gdk_event_set_device(event, pointer.to_glib_none().0);
            });
        }

        fn click(&mut self, y: f64) {
            self.button(EventType::ButtonPress, 1, y);
            self.button(EventType::ButtonRelease, 1, y);
        }

        fn drag_to(&mut self, y: f64) {
            let window: *mut GdkWindow = self.view.window().unwrap().to_glib_full();
            let pointer = self.window.display().default_seat().unwrap().pointer();
            // SAFETY: as in `key`.
            self.send(EventType::MotionNotify, |event, time| unsafe {
                (*event).motion.window = window;
                (*event).motion.time = time;
                (*event).motion.x = 200.0;
                (*event).motion.y = y;
                (*event).motion.x_root = 200.0;
                (*event).motion.y_root = y;
                (*event).motion.state = gdk::ModifierType::BUTTON1_MASK.into_glib();
                gdk::ffi::gdk_event_set_device(event, pointer.to_glib_none().0);
            });
        }

        fn wheel(&mut self) {
            let window: *mut GdkWindow = self.view.window().unwrap().to_glib_full();
            let pointer = self.window.display().default_seat().unwrap().pointer();
            // SAFETY: as in `key`.
            self.send(EventType::Scroll, |event, time| unsafe {
                (*event).scroll.window = window;
                (*event).scroll.time = time;
                (*event).scroll.x = 200.0;
                (*event).scroll.y = GO;
                (*event).scroll.x_root = 200.0;
                (*event).scroll.y_root = GO;
                (*event).scroll.direction = gdk::ffi::GDK_SCROLL_SMOOTH;
                (*event).scroll.delta_y = 1.0;
                gdk::ffi::gdk_event_set_device(event, pointer.to_glib_none().0);
            });
        }

        fn close(self) {
            // SAFETY: the test's own window, not used after this.
            unsafe { self.window.destroy() };
        }
    }

    /// The page has had this many letters, and a click among them.
    fn had(letters: usize) -> String {
        format!("order.filter((item) => item.length === 1).length === {letters} && order.some((item) => item[0] === '<')")
    }

    fn without_the_fix() {
        let mut page = Page::open(&html(25, true), |_| {});
        page.type_text(WORDS);
        page.click(GO);
        page.wait_for(&had(WORDS.len()));
        let kept = page.eval("one.value");
        assert_ne!(kept, WORDS, "the page is not slow enough");
        // The spaces that came too late pressed the button again.
        page.wait_for("clicks > 1");
        page.close();
    }

    fn keys_before_a_click() {
        for _ in 0..5 {
            let mut page = Page::in_order();
            page.type_text(WORDS);
            page.click(GO);
            page.type_text("x");
            page.wait_for(&had(WORDS.len() + 1));
            page.wait_for("clicks > 0");
            assert_eq!(page.eval("order.join('')"), format!("{WORDS}<go>x"));
            assert_eq!(page.eval("one.value"), WORDS);
            assert_eq!(page.eval("clicks"), "1");
            page.close();
        }
    }

    fn two_clicks() {
        let mut page = Page::in_order();
        page.type_text("first");
        page.click(TWO);
        page.type_text("second");
        page.click(GO);
        page.wait_for(&format!("{} && order.includes('<go>')", had(11)));
        assert_eq!(page.eval("order.join('')"), "first<two>second<go>");
        assert_eq!(page.eval("one.value"), "first");
        assert_eq!(page.eval("two.value"), "second");
        page.close();
    }

    fn no_keys_before() {
        let mut page = Page::in_order();
        // Gone on before `click` came back: nothing was asked.
        page.click(GO);
        assert_eq!(page.pressed.borrow().len(), 1);
        page.wait_for("clicks === 1");
        // The same once the keys before a click are known to be there.
        page.type_text("ab");
        page.click(GO);
        page.wait_for("clicks === 2");
        page.click(GO);
        assert_eq!(page.pressed.borrow().len(), 3);
        page.close();
    }

    fn whole_clicks() {
        let expected = "mousedown mouseup mousedown mouseup dblclick mousedown2 contextmenu2 mouseup2 mousedown drag mouseup";
        for held in [false, true] {
            let mut page = Page::in_order();
            page.queued = true;
            if held {
                page.type_text(WORDS);
            }
            page.click(GO);
            page.button(EventType::ButtonPress, 1, GO);
            page.button(EventType::DoubleButtonPress, 1, GO);
            page.button(EventType::ButtonRelease, 1, GO);
            page.button(EventType::ButtonPress, 3, GO);
            page.button(EventType::ButtonRelease, 3, GO);
            // Another place and a moment later: not a third click.
            page.time += 2000;
            page.button(EventType::ButtonPress, 1, TWO);
            page.drag_to(TWO + 10.0);
            page.drag_to(TWO + 20.0);
            page.button(EventType::ButtonRelease, 1, TWO + 20.0);
            // WebKit makes nothing of a wheel that is not the system's: what
            // it is given is looked at instead.
            let given = Rc::new(RefCell::new(String::new()));
            let into = given.clone();
            page.view.connect_button_release_event(move |_, _| {
                into.borrow_mut().push('r');
                glib::Propagation::Proceed
            });
            let into = given.clone();
            page.view.connect_scroll_event(move |_, _| {
                into.borrow_mut().push('w');
                glib::Propagation::Proceed
            });
            page.wheel();
            page.wait_for("mouse.at(-1) === 'mouseup' && mouse.includes('drag')");
            // Twice when the page made no use of it, as with a key.
            assert_eq!(given.borrow().trim_end_matches('w'), "rrrr");
            assert!(given.borrow().ends_with('w'));
            assert_eq!(page.eval("mouse.join(' ')"), expected, "held: {held}");
            let words = if held { WORDS } else { "" };
            assert_eq!(page.eval("one.value"), words);
            page.close();
        }
    }

    /// Let go before the page had even the press: the next click must work.
    fn browser_drag() {
        let mut page = Page::in_order();
        page.type_text(WORDS);
        page.button(EventType::ButtonPress, 1, TILE);
        for y in [TILE - 10.0, TILE - 30.0, TILE - 60.0] {
            page.drag_to(y);
        }
        page.button(EventType::ButtonRelease, 1, TILE - 60.0);
        page.wait_for("order.includes('<tile>')");
        page.time += 2000;
        page.click(GO);
        page.wait_for("clicks === 1");
        assert_eq!(page.eval("one.value"), WORDS);
        page.close();
    }

    fn odd_keys() {
        const SHIFT: u32 = 0xffe1;
        const DEAD_ACUTE: u32 = 0xfe51;
        let mut page = Page::in_order();
        page.key(EventType::KeyPress, SHIFT, 50);
        page.key(EventType::KeyRelease, SHIFT, 50);
        let shift = page.held(ONE);
        assert!(shift < SOON, "only Shift: {shift:?}");

        // Held down: many presses, no release before the click.
        let code = page.code('a');
        for _ in 0..20 {
            page.key(EventType::KeyPress, 'a' as u32, code);
        }
        let repeated = page.held(TWO);
        page.key(EventType::KeyRelease, 'a' as u32, code);
        assert!(repeated < SOON, "a held key: {repeated:?}");
        page.wait_for("document.activeElement.id === 'two'");
        assert_eq!(page.eval("one.value"), "a".repeat(20));

        // The input method keeps the first key and makes one letter of two.
        page.key(EventType::KeyPress, DEAD_ACUTE, 48);
        page.key(EventType::KeyRelease, DEAD_ACUTE, 48);
        let dead = page.held(TWO);
        assert!(dead < SOON, "a dead key: {dead:?}");
        page.key(EventType::KeyPress, DEAD_ACUTE, 48);
        page.type_text("e");
        let composed = page.held(ONE);
        assert!(composed < SOON, "a composed letter: {composed:?}");
        page.wait_for("document.activeElement.id === 'one'");
        assert!(page.eval("two.value").ends_with('é'));
        page.close();
    }

    /// The page does not hear of keys in a frame (the game in the preview), so
    /// the click does not wait for them: as it was without the fix.
    fn key_in_a_frame() {
        let html = html(25, true).replace(
            "</style>",
            "</style><iframe id=\"game\" style=\"position:fixed;left:0;top:300px;width:400px;height:100px\" srcdoc=\"<input autofocus>\"></iframe>",
        );
        let mut page = Page::open(&html, input_order::keep);
        page.wait_for("game.contentDocument?.querySelector('input') != null");
        page.eval("game.contentDocument.querySelector('input').focus()");
        page.type_text("in a frame");
        let held = page.held(GO);
        assert!(held < SOON, "{held:?}");
        page.wait_for("clicks > 0");
        page.close();
    }

    fn loaded_again() {
        let mut page = Page::in_order();
        page.type_text(WORDS);
        page.view.load_html(&html(25, true), None);
        let held = page.held(GO);
        assert!(held < SOON, "{held:?}");
        page.close();
    }

    fn page_dies() {
        let mut page = Page::in_order();
        page.type_text(WORDS);
        page.view.terminate_web_process();
        let held = page.held(GO);
        assert!(held < SOON, "{held:?}");
        page.close();
    }

    fn counts_nothing() {
        let mut page = Page::open(&html(0, false), input_order::keep);
        page.type_text("ab");
        let held = page.held(GO);
        assert!(held < SOON, "{held:?}");
        page.wait_for("clicks === 1");
        page.close();
    }

    fn page_hangs() {
        const SILENCE: Duration = Duration::from_millis(500);
        let mut page = Page::open(&html(1500, true), |view| {
            input_order::keep_for(view, SILENCE);
        });
        page.type_text("a");
        let held = page.held(ONE);
        assert!(
            held >= SILENCE && held < Duration::from_millis(1300),
            "{held:?}"
        );
        page.type_text("b");
        page.wait_for(&had(2));
        // Late answers let nothing go a second time.
        assert_eq!(page.eval("one.value").len(), 2);
        assert_eq!(page.eval("mouse.join(' ')"), "mousedown mouseup");
        page.close();
    }

    fn closing() {
        let mut page = Page::in_order();
        let asked = Rc::new(RefCell::new(false));
        let into = asked.clone();
        page.window.connect_delete_event(move |_, _| {
            *into.borrow_mut() = true;
            glib::Propagation::Stop
        });
        page.type_text(WORDS);
        page.click(GO);
        assert!(page.pressed.borrow().is_empty(), "the click is not held");
        let window: *mut GdkWindow = page.window.window().unwrap().to_glib_full();
        // SAFETY: as in `key`.
        page.send(EventType::Delete, |event, _| unsafe {
            (*event).any.window = window;
        });
        assert!(*asked.borrow(), "closing the window waits");
        page.wait_for("clicks === 1");
        page.close();
    }
}
