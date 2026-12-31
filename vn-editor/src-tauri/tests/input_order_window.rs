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
    window::a_click_overtakes_the_keys_without_the_fix();
    window::every_key_before_a_click_stays_in_its_field();
    window::two_clicks_with_words_between_keep_their_places();
    println!("input_order_window: ok");
}

#[cfg(target_os = "linux")]
mod window {
    use std::cell::RefCell;
    use std::rc::Rc;
    use std::time::{Duration, Instant};

    use gtk::glib::translate::{IntoGlib, ToGlibPtr, ToGlibPtrMut};
    use gtk::prelude::*;
    use gtk::{gdk, gio, glib};
    use javascriptcore::ValueExt;
    use vn_editor_lib::input_order;
    use webkit2gtk::{WebView, WebViewExt};

    /// Two fields and a button under each other, 100 px each. Every key takes
    /// the page 25 ms, many times longer than the test takes to press it.
    const PAGE: &str = r#"<!doctype html><style>
        * { margin: 0; box-sizing: border-box; }
        textarea, button { display: block; width: 400px; height: 100px; }
      </style><textarea id="one"></textarea><textarea id="two"></textarea><button id="go">Go</button>
      <script>
        const order = [];
        addEventListener("keydown", (event) => {
          for (const until = performance.now() + 25; performance.now() < until;);
          order.push(event.key);
        });
        // The press takes the focus; the click itself comes with the release.
        addEventListener("mousedown", (event) => order.push(`<${event.target.id}>`));
        one.focus();
      </script>"#;

    const WORDS: &str = "one two three four five six.";

    struct Page {
        window: gtk::Window,
        view: WebView,
        time: u32,
    }

    impl Page {
        fn open(in_order: bool) -> Self {
            let window = gtk::Window::new(gtk::WindowType::Toplevel);
            window.set_default_size(400, 300);
            let view = WebView::new();
            if in_order {
                input_order::keep(&view);
            }
            window.add(&view);
            window.show_all();
            view.grab_focus();
            let html = format!("<script>{}</script>{PAGE}", input_order::COUNT_KEYS);
            view.load_html(&html, None);
            let page = Self {
                window,
                view,
                time: 1000,
            };
            page.wait_for("document.activeElement?.id === 'one'");
            page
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
            let context = glib::MainContext::default();
            while answer.borrow().is_none() {
                context.iteration(true);
            }
            answer.take().unwrap()
        }

        fn wait_for(&self, condition: &str) {
            let started = Instant::now();
            while self.eval(condition) != "true" {
                assert!(
                    started.elapsed() < Duration::from_secs(20),
                    "never came true: {condition}; the page had {}",
                    self.order()
                );
            }
        }

        fn order(&self) -> String {
            self.eval("order.join('')")
        }

        fn value(&self, id: &str) -> String {
            self.eval(&format!("{id}.value"))
        }

        fn send(&mut self, kind: gdk::EventType, set: impl FnOnce(*mut gdk::ffi::GdkEvent, u32)) {
            self.time += 1;
            let mut event = gdk::Event::new(kind);
            let raw: *mut gdk::ffi::GdkEvent = event.to_glib_none_mut().0;
            set(raw, self.time);
            gtk::main_do_event(&mut event);
        }

        fn type_text(&mut self, text: &str) {
            let keymap = gdk::Keymap::for_display(&self.window.display()).unwrap();
            for letter in text.chars() {
                // The real key: the page reads its place on the keyboard too.
                let code = keymap.entries_for_keyval(letter as u32)[0].keycode();
                for kind in [gdk::EventType::KeyPress, gdk::EventType::KeyRelease] {
                    let window: *mut gdk::ffi::GdkWindow =
                        self.window.window().unwrap().to_glib_full();
                    let keyboard = self.window.display().default_seat().unwrap().keyboard();
                    // SAFETY: a fresh key event, its fields plain values; the
                    // event owns the reference to its window.
                    self.send(kind, |event, time| unsafe {
                        (*event).key.window = window;
                        (*event).key.time = time;
                        (*event).key.keyval = letter as u32;
                        (*event).key.hardware_keycode = code as u16;
                        let device = keyboard.to_glib_none().0;
                        gdk::ffi::gdk_event_set_device(event, device);
                    });
                }
            }
        }

        fn click(&mut self, y: f64) {
            for kind in [gdk::EventType::ButtonPress, gdk::EventType::ButtonRelease] {
                let window: *mut gdk::ffi::GdkWindow = self.view.window().unwrap().to_glib_full();
                let pointer = self.window.display().default_seat().unwrap().pointer();
                let held = if kind == gdk::EventType::ButtonRelease {
                    gdk::ModifierType::BUTTON1_MASK
                } else {
                    gdk::ModifierType::empty()
                };
                // SAFETY: as in `type_text`.
                self.send(kind, |event, time| unsafe {
                    (*event).button.window = window;
                    (*event).button.time = time;
                    (*event).button.x = 200.0;
                    (*event).button.y = y;
                    (*event).button.x_root = 200.0;
                    (*event).button.y_root = y;
                    (*event).button.button = 1;
                    (*event).button.state = held.into_glib();
                    let device = pointer.to_glib_none().0;
                    gdk::ffi::gdk_event_set_device(event, device);
                });
            }
        }

        fn close(self) {
            // SAFETY: the test's own window, not used after this.
            unsafe { self.window.destroy() };
        }
    }

    fn had(keys: usize) -> String {
        format!("order.filter((item) => item.length === 1).length === {keys} && order.some((item) => item.length > 1)")
    }

    pub fn a_click_overtakes_the_keys_without_the_fix() {
        let mut page = Page::open(false);
        page.type_text(WORDS);
        page.click(250.0);
        page.wait_for(&had(WORDS.len()));
        assert_ne!(page.value("one"), WORDS, "the page is not slow enough");
        page.close();
    }

    pub fn every_key_before_a_click_stays_in_its_field() {
        for _ in 0..5 {
            let mut page = Page::open(true);
            page.type_text(WORDS);
            page.click(250.0);
            page.type_text("x");
            page.wait_for(&had(WORDS.len() + 1));
            assert_eq!(page.order(), format!("{WORDS}<go>x"));
            assert_eq!(page.value("one"), WORDS);
            page.close();
        }
    }

    pub fn two_clicks_with_words_between_keep_their_places() {
        let mut page = Page::open(true);
        page.type_text("first");
        page.click(150.0);
        page.type_text("second");
        page.click(250.0);
        page.wait_for(&format!("{} && order.includes('<go>')", had(11)));
        assert_eq!(page.order(), "first<two>second<go>");
        assert_eq!(page.value("one"), "first");
        assert_eq!(page.value("two"), "second");
        page.close();
    }
}
