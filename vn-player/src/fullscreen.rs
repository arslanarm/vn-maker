//! Pure fullscreen key routing (F11 / Alt+Enter) and windowed-size restore
//! rules. No macroquad dependency so tests exercise every platform/screen.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FullscreenPlatform {
    Native,
    Web,
}

/// Screen context for the global fullscreen hotkeys. The keys work on every
/// screen; the enum makes routing tests cover splash/title/story/menu/extras/
/// hotspots explicitly.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FullscreenScreen {
    Splash,
    Title,
    Story,
    Menu,
    Extras,
    Hotspots,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FullscreenKeyIntent {
    /// Toggle the saved `settings.fullscreen` and apply it to the window.
    pub toggle: bool,
    /// Consume the Enter/confirm/activation for this key press (Alt+Enter must
    /// never advance the story or activate a focused button).
    pub swallow_confirm: bool,
}

/// F11 and Alt+Enter toggle fullscreen natively on every screen. On web F11 is
/// the browser's own key (we leave it alone and do not preventDefault) and
/// Alt+Enter is ignored completely (no toggle, no confirm, no toast).
pub fn fullscreen_key_intent(
    platform: FullscreenPlatform,
    screen: FullscreenScreen,
    f11: bool,
    alt_pressed: bool,
    alt_held: bool,
    alt_released: bool,
    enter: bool,
) -> FullscreenKeyIntent {
    let _ = screen;
    let alt = alt_pressed || alt_held || alt_released;
    match platform {
        FullscreenPlatform::Native => {
            if f11 {
                FullscreenKeyIntent {
                    toggle: true,
                    swallow_confirm: false,
                }
            } else if alt && enter {
                FullscreenKeyIntent {
                    toggle: true,
                    swallow_confirm: true,
                }
            } else {
                FullscreenKeyIntent::default()
            }
        }
        FullscreenPlatform::Web => {
            if alt && enter {
                FullscreenKeyIntent {
                    toggle: false,
                    swallow_confirm: true,
                }
            } else {
                FullscreenKeyIntent::default()
            }
        }
    }
}

pub const MIN_WINDOW_WIDTH: f32 = 320.0;
pub const MIN_WINDOW_HEIGHT: f32 = 240.0;
pub const DEFAULT_WINDOW_SIZE: (f32, f32) = (1280.0, 720.0);

pub fn usable_window_size(width: f32, height: f32) -> bool {
    width.is_finite()
        && height.is_finite()
        && width >= MIN_WINDOW_WIDTH
        && height >= MIN_WINDOW_HEIGHT
}

/// Size to request when leaving fullscreen: the saved windowed size if it is
/// usable, else the theme base size (if usable), else 1280×720. Never returns
/// a 0-sized or NaN window.
pub fn windowed_restore_size(saved: Option<(f32, f32)>, fallback: (f32, f32)) -> (f32, f32) {
    let pick = |size: (f32, f32)| usable_window_size(size.0, size.1).then_some(size);
    saved
        .and_then(pick)
        .or_else(|| pick(fallback))
        .unwrap_or(DEFAULT_WINDOW_SIZE)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREENS: [FullscreenScreen; 6] = [
        FullscreenScreen::Splash,
        FullscreenScreen::Title,
        FullscreenScreen::Story,
        FullscreenScreen::Menu,
        FullscreenScreen::Extras,
        FullscreenScreen::Hotspots,
    ];

    #[test]
    fn native_f11_toggles_on_every_screen_without_swallowing_confirm() {
        for screen in SCREENS {
            let intent = fullscreen_key_intent(
                FullscreenPlatform::Native,
                screen,
                true,
                false,
                false,
                false,
                false,
            );
            assert_eq!(
                intent,
                FullscreenKeyIntent {
                    toggle: true,
                    swallow_confirm: false
                },
                "F11 on {screen:?}"
            );
        }
    }

    #[test]
    fn native_alt_enter_toggles_and_swallows_confirm_on_every_screen() {
        for screen in SCREENS {
            let intent = fullscreen_key_intent(
                FullscreenPlatform::Native,
                screen,
                false,
                false,
                true,
                false,
                true,
            );
            assert_eq!(
                intent,
                FullscreenKeyIntent {
                    toggle: true,
                    swallow_confirm: true
                },
                "Alt+Enter on {screen:?}"
            );
        }
    }

    #[test]
    fn plain_enter_still_confirms_and_alt_alone_does_not_toggle() {
        for screen in SCREENS {
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Native,
                    screen,
                    false,
                    false,
                    false,
                    false,
                    true
                ),
                FullscreenKeyIntent::default(),
                "plain Enter on {screen:?}"
            );
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Native,
                    screen,
                    false,
                    false,
                    true,
                    false,
                    false
                ),
                FullscreenKeyIntent::default(),
                "Alt alone on {screen:?}"
            );
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Native,
                    screen,
                    false,
                    false,
                    false,
                    false,
                    false
                ),
                FullscreenKeyIntent::default()
            );
        }
    }

    #[test]
    fn web_ignores_fullscreen_keys_and_alt_enter_without_swallowing_plain_enter() {
        for screen in SCREENS {
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Web,
                    screen,
                    true,
                    false,
                    false,
                    false,
                    false
                ),
                FullscreenKeyIntent::default(),
                "web F11 stays browser-owned on {screen:?}"
            );
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Web,
                    screen,
                    false,
                    false,
                    true,
                    false,
                    true
                ),
                FullscreenKeyIntent {
                    toggle: false,
                    swallow_confirm: true
                },
                "web Alt+Enter is ignored (no toggle, no confirm) on {screen:?}"
            );
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Web,
                    screen,
                    false,
                    false,
                    false,
                    false,
                    true
                ),
                FullscreenKeyIntent::default(),
                "web plain Enter still confirms on {screen:?}"
            );
        }
    }

    #[test]
    fn native_fast_alt_enter_tap_toggles_and_swallows_confirm_on_every_screen() {
        for screen in SCREENS {
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Native,
                    screen,
                    false,
                    true,
                    false,
                    false,
                    true
                ),
                FullscreenKeyIntent {
                    toggle: true,
                    swallow_confirm: true
                },
                "fast Alt+Enter on {screen:?}"
            );
        }
    }

    #[test]
    fn web_fast_alt_enter_tap_swallows_confirm_without_toggling() {
        for screen in SCREENS {
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Web,
                    screen,
                    false,
                    true,
                    false,
                    false,
                    true
                ),
                FullscreenKeyIntent {
                    toggle: false,
                    swallow_confirm: true
                },
                "web fast Alt+Enter on {screen:?}"
            );
        }
    }

    #[test]
    fn alt_pressed_previous_frame_and_released_with_enter_still_counts() {
        for screen in SCREENS {
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Native,
                    screen,
                    false,
                    false,
                    false,
                    true,
                    true
                ),
                FullscreenKeyIntent {
                    toggle: true,
                    swallow_confirm: true
                },
                "split-frame Alt+Enter on {screen:?}"
            );
            assert_eq!(
                fullscreen_key_intent(
                    FullscreenPlatform::Web,
                    screen,
                    false,
                    false,
                    false,
                    true,
                    true
                ),
                FullscreenKeyIntent {
                    toggle: false,
                    swallow_confirm: true
                },
                "web split-frame Alt+Enter on {screen:?}"
            );
        }
    }

    #[test]
    fn alt_pressed_without_enter_does_not_toggle_or_swallow() {
        for screen in SCREENS {
            for held in [false, true] {
                assert_eq!(
                    fullscreen_key_intent(
                        FullscreenPlatform::Native,
                        screen,
                        false,
                        true,
                        held,
                        false,
                        false
                    ),
                    FullscreenKeyIntent::default(),
                    "Alt alone pressed=true held={held} on {screen:?}"
                );
            }
        }
    }

    #[test]
    fn windowed_restore_size_never_uses_zero_or_invalid_sizes() {
        assert_eq!(
            windowed_restore_size(Some((1024.0, 576.0)), (1280.0, 720.0)),
            (1024.0, 576.0)
        );
        assert_eq!(
            windowed_restore_size(Some((0.0, 576.0)), (1280.0, 720.0)),
            (1280.0, 720.0)
        );
        assert_eq!(
            windowed_restore_size(Some((f32::NAN, 720.0)), (800.0, 600.0)),
            (800.0, 600.0)
        );
        assert_eq!(
            windowed_restore_size(Some((100.0, 100.0)), (0.0, 0.0)),
            DEFAULT_WINDOW_SIZE
        );
        assert_eq!(
            windowed_restore_size(None, (1366.0, 768.0)),
            (1366.0, 768.0)
        );
        assert_eq!(
            windowed_restore_size(None, (f32::INFINITY, 720.0)),
            DEFAULT_WINDOW_SIZE
        );
    }
}
