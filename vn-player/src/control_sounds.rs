//! Sounds of tabs and small controls: the menu side tab and close button, the
//! Settings, Extras and Help tabs, the jukebox transport, the save page arrows
//! and the quick-menu drawer handle.
//!
//! They play only when the theme turns `menus.control_sounds` on. Older themes
//! may hold these sounds without ever having heard them, so with the switch off
//! nothing here plays and the runtime keeps its old sounds.
//!
//! Input code reports what the player pointed at and activated in a frame
//! (`note_*`); the runtime reads it once per frame (`take`) and decides with
//! [`sound`].

use std::cell::Cell;

use vn_core::theme::{ButtonSounds, Theme};

/// A tab or small control with sounds of its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Control {
    SideTab,
    CloseButton,
    OptionsTab,
    ExtrasTab,
    HelpTab,
    JukeboxTransport,
    PageArrow,
    /// Its hover sound always played; only its click is new.
    DrawerHandle,
}

impl Control {
    pub const ALL: [Control; 8] = [
        Control::SideTab,
        Control::CloseButton,
        Control::OptionsTab,
        Control::ExtrasTab,
        Control::HelpTab,
        Control::JukeboxTransport,
        Control::PageArrow,
        Control::DrawerHandle,
    ];

    pub fn index(self) -> u8 {
        Control::ALL.iter().position(|c| *c == self).unwrap_or(0) as u8
    }

    pub fn from_index(index: u8) -> Option<Control> {
        Control::ALL.get(index as usize).copied()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Event {
    Hover,
    Click,
}

/// The sounds the theme gives `control`.
pub fn own_sounds(theme: &Theme, control: Control) -> Option<&ButtonSounds> {
    Some(match control {
        Control::SideTab => &theme.menus.chrome.side_tab.as_ref()?.style.sounds,
        Control::CloseButton => &theme.menus.chrome.close_button.as_ref()?.style.sounds,
        Control::OptionsTab => &theme.options.as_ref()?.tabs.base.style.sounds,
        Control::ExtrasTab => &theme.extras.tabs.style.sounds,
        Control::HelpTab => &theme.help.tabs.style.sounds,
        Control::JukeboxTransport => &theme.extras.jukebox.transport_style.sounds,
        Control::PageArrow => &theme.save_slots.pages.page_arrows.sounds,
        Control::DrawerHandle => &theme.quick_bar.drawer.handle.style.sounds,
    })
}

/// The sound for `event` on `control`, or none.
///
/// Switch off: none, whatever the theme holds. Switch on: the control's own
/// sound. The close button and the jukebox transport always clicked with the
/// menu buttons' sound, so without one of their own they keep it.
pub fn sound(theme: &Theme, control: Control, event: Event) -> Option<&str> {
    if !theme.menus.control_sounds {
        return None;
    }
    let own = own_sounds(theme, control);
    match event {
        // The handle's hover sound plays through the quick menu, switch or not.
        Event::Hover if control == Control::DrawerHandle => None,
        Event::Hover => own?.hover.as_deref(),
        Event::Click => own
            .and_then(|sounds| sounds.click.as_deref())
            .or(match control {
                Control::CloseButton | Control::JukeboxTransport => {
                    theme.menus.button.sounds.click.as_deref()
                }
                _ => None,
            }),
    }
}

/// What the input code saw in one frame.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Frame {
    /// A control was activated: released over by the pointer, or by its key.
    pub click: Option<Control>,
    /// The pointer is over a pressable target: input section and index.
    pub hover: Option<(u8, usize)>,
}

thread_local! {
    static FRAME: Cell<Frame> = Cell::new(Frame::default());
}

/// Starts a frame: forget the last one.
pub fn begin_frame() {
    FRAME.with(|frame| frame.set(Frame::default()));
}

/// `control` was activated in this frame. The first one wins.
pub fn note_click(control: Control) {
    FRAME.with(|frame| {
        let mut now = frame.get();
        now.click.get_or_insert(control);
        frame.set(now);
    });
}

/// The pointer is over `index` of the input section `section`.
pub fn note_hover(section: u8, index: usize) {
    FRAME.with(|frame| {
        let mut now = frame.get();
        now.hover.get_or_insert((section, index));
        frame.set(now);
    });
}

/// What this frame saw; the next frame starts empty.
pub fn take() -> Frame {
    FRAME.with(|frame| frame.replace(Frame::default()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::theme::{CloseButton, OptionsLayout, SideTab};

    fn noisy() -> Theme {
        let mut theme = Theme::default();
        theme.menus.button.sounds.click = Some("menu-click".into());
        theme.menus.chrome.side_tab = Some(SideTab::default());
        theme.menus.chrome.close_button = Some(CloseButton::default());
        theme.options = Some(OptionsLayout::default());
        for control in Control::ALL {
            let sounds = match control {
                Control::SideTab => &mut theme.menus.chrome.side_tab.as_mut().unwrap().style.sounds,
                Control::CloseButton => {
                    &mut theme
                        .menus
                        .chrome
                        .close_button
                        .as_mut()
                        .unwrap()
                        .style
                        .sounds
                }
                Control::OptionsTab => &mut theme.options.as_mut().unwrap().tabs.base.style.sounds,
                Control::ExtrasTab => &mut theme.extras.tabs.style.sounds,
                Control::HelpTab => &mut theme.help.tabs.style.sounds,
                Control::JukeboxTransport => &mut theme.extras.jukebox.transport_style.sounds,
                Control::PageArrow => &mut theme.save_slots.pages.page_arrows.sounds,
                Control::DrawerHandle => &mut theme.quick_bar.drawer.handle.style.sounds,
            };
            sounds.hover = Some(format!("{control:?}-hover"));
            sounds.click = Some(format!("{control:?}-click"));
        }
        theme
    }

    #[test]
    fn switch_off_keeps_every_control_silent() {
        let theme = noisy();
        assert!(!theme.menus.control_sounds);
        for control in Control::ALL {
            assert_eq!(sound(&theme, control, Event::Hover), None, "{control:?}");
            assert_eq!(sound(&theme, control, Event::Click), None, "{control:?}");
        }
    }

    #[test]
    fn switch_on_plays_each_control_its_own_sounds() {
        let mut theme = noisy();
        theme.menus.control_sounds = true;
        for control in Control::ALL {
            let click = format!("{control:?}-click");
            assert_eq!(sound(&theme, control, Event::Click), Some(click.as_str()));
            let hover = format!("{control:?}-hover");
            let expected = (control != Control::DrawerHandle).then_some(hover.as_str());
            assert_eq!(
                sound(&theme, control, Event::Hover),
                expected,
                "{control:?}"
            );
        }
    }

    #[test]
    fn without_a_click_of_their_own_close_and_transport_keep_the_menu_click() {
        let mut theme = noisy();
        theme.menus.control_sounds = true;
        theme
            .menus
            .chrome
            .close_button
            .as_mut()
            .unwrap()
            .style
            .sounds
            .click = None;
        theme.extras.jukebox.transport_style.sounds.click = None;
        theme.extras.tabs.style.sounds.click = None;
        assert_eq!(
            sound(&theme, Control::CloseButton, Event::Click),
            Some("menu-click")
        );
        assert_eq!(
            sound(&theme, Control::JukeboxTransport, Event::Click),
            Some("menu-click")
        );
        assert_eq!(sound(&theme, Control::ExtrasTab, Event::Click), None);
    }

    #[test]
    fn controls_the_theme_does_not_draw_have_no_sounds() {
        let mut theme = Theme::default();
        theme.menus.control_sounds = true;
        theme.menus.button.sounds.click = Some("menu-click".into());
        assert_eq!(own_sounds(&theme, Control::SideTab), None);
        assert_eq!(sound(&theme, Control::SideTab, Event::Click), None);
        // The close button is not drawn either, but its click fell back before.
        assert_eq!(
            sound(&theme, Control::CloseButton, Event::Click),
            Some("menu-click")
        );
    }

    #[test]
    fn a_frame_keeps_its_first_click_and_hover_and_starts_empty() {
        begin_frame();
        assert_eq!(take(), Frame::default());
        note_hover(3, 1);
        note_hover(4, 0);
        note_click(Control::PageArrow);
        note_click(Control::CloseButton);
        assert_eq!(
            take(),
            Frame {
                click: Some(Control::PageArrow),
                hover: Some((3, 1)),
            }
        );
        assert_eq!(take(), Frame::default());
    }

    #[test]
    fn controls_round_trip_through_their_index() {
        for control in Control::ALL {
            assert_eq!(Control::from_index(control.index()), Some(control));
        }
        assert_eq!(Control::from_index(8), None);
    }
}
