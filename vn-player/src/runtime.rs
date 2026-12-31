//! The macroquad player: menus, saves, settings, and the story presentation.
//!
//! Story events come from [`vn_core::Story`]; the player never interprets the
//! project format. Storage (save slots, settings, seen lines) is in
//! [`crate::storage`]. This module is behind the `runtime` cargo feature.

use std::cell::RefCell;
use std::collections::HashMap;

#[path = "rollback.rs"]
mod rollback;

#[path = "hotspots_ui.rs"]
pub(crate) mod hotspots_ui;
#[path = "screens_ui.rs"]
pub(crate) mod screens_ui;

use macroquad::audio::{
    load_sound_from_bytes, play_sound, set_sound_volume, stop_sound, PlaySoundParams, Sound,
};
use macroquad::prelude::*;
use vn_core::bundle::{Bundle, FONT_PATH, SECOND_FONT_PATH};
use vn_core::save::{Persistent, SaveSlot, Settings};
use vn_core::story::{BacklogLine, ChoiceView, Event, Story};
use vn_core::theme::{
    DialogueMode, EmptySlotAlign, LayoutDirection, QuickAction, QuickButton, QuickMode, SaveLayout,
    Theme, Thumbnail, TitleAction,
};

use crate::animation::{
    parse_manifest, AdvanceTracker, AnimationExt, AnimationsManifest, AtlasQueue, InstantPhase,
    LruIndex, Playback, ATLAS_BUDGET_BYTES,
};
use crate::audio::is_supported;
use crate::camera::{clamp_to_view, ease, interpolate, shake_offset};
use crate::fullscreen::{self, FullscreenPlatform, FullscreenScreen};
use crate::ingame::{self, DrawerState, QuickContext, StoryMode};
use crate::jukebox::{self, JukeboxMusicSession, JukeboxState, MusicSnapshot};
use crate::layout::{
    dialogue_name_geometry, dialogue_name_max_text_w, fit_dialogue_name, quick_buttons,
    AdvGeometry, Area, DialogueGeometry, NameMetrics, UiLayout, BOX_MARGIN,
};
use crate::screenshot::{self, ScreenshotFlow};
use crate::slot_list::{fit_list, MenuRoom, SlotInput};
use crate::storage::{self, Store, SLOT_COUNT};
use crate::title_stack::{clear_of_heading, squeezed_text_size, Stack, StackLimits, TitleHeading};
use vn_core::model::Easing;
use vn_core::story::CameraState;

/// Bundled default font: Noto Sans CJK SC (SIL OFL 1.1) subset. Used when the
/// bundle does not carry its own subset (`FONT_PATH`).
const FONT_BYTES: &[u8] = include_bytes!("../assets/font/NotoSansCJKsc-subset.otf");

const MENU_ITEM_H: f32 = 52.0;
const MENU_GAP: f32 = 12.0;
/// Space between the menu heading and the first pause button.
const MENU_HEADING_GAP: f32 = 16.0;
const TOAST_SECONDS: f64 = 3.0;

/// Height of one settings row (label + value + slider track).
const SETTINGS_ROW_H: f32 = 64.0;
const SETTINGS_GAP: f32 = 10.0;
/// Number of settings rows, including the "Back" button.
const SETTINGS_COUNT: usize = crate::options::SETTINGS_COUNT;

/// Load a bundle from bytes and run the game until the window closes.
pub async fn run_native(bundle_bytes: std::sync::Arc<Vec<u8>>, start_scene: Option<String>) {
    run_loaded(bundle_bytes, start_scene, None).await;
}

/// Take the bundle bytes downloaded by `vn_bundle.js` into wasm memory.
/// The JS side drops its reference after this copy.
#[cfg(target_arch = "wasm32")]
fn take_web_bundle() -> Result<Vec<u8>, String> {
    extern "C" {
        fn vn_bundle_len() -> i32;
        fn vn_bundle_read(out_ptr: *mut u8, out_cap: u32) -> i32;
    }
    let len = unsafe { vn_bundle_len() };
    if len <= 0 {
        return Err("game.vnb was not downloaded".to_string());
    }
    let mut bytes = vec![0u8; len as usize];
    let written = unsafe { vn_bundle_read(bytes.as_mut_ptr(), bytes.len() as u32) };
    if written != len {
        return Err("could not copy game.vnb into the player".to_string());
    }
    Ok(bytes)
}

#[cfg(target_arch = "wasm32")]
extern "C" {
    fn vn_loader_ready();
    fn vn_loader_error(message_ptr: *const u8, message_len: u32);
}

/// Load `game.vnb` (downloaded by `vn_bundle.js`) and run the game (web build).
#[cfg(target_arch = "wasm32")]
pub async fn run_web(start_scene: Option<String>) {
    if let Some(crate::preview::ScreenIntent::Error(message)) =
        crate::preview::requested_screen_intent()
    {
        crate::preview::report_error(&message);
        error_screen(&message).await;
        return;
    }
    let (start_scene, start_step) =
        crate::preview::merge_start(start_scene, crate::preview::requested());
    match take_web_bundle() {
        Ok(bytes) => run_loaded(std::sync::Arc::new(bytes), start_scene, start_step).await,
        Err(error) => {
            eprintln!("could not load game.vnb: {error}");
            error_screen(crate::player_text::GAME_FILES_DAMAGED).await;
        }
    }
}

/// Start at a scene (and optionally a stable step id from `?step=`).
/// `lead_in`: the scenes leading into `scene`, oldest first (the chain its
/// still gets); empty starts on a clean stage.
fn start_story_at<'a>(
    project: &'a vn_core::Project,
    scene: &str,
    step_id: Option<&str>,
    lead_in: &[String],
    theme: &Theme,
) -> Result<Story<'a>, String> {
    let story = Story::start_at(project, scene)
        .map_err(|error| format!("cannot start at scene `{scene}`: {error}"))?
        .with_transition_defaults(&theme.transitions);
    if step_id.is_none() && lead_in.is_empty() {
        return Ok(story);
    }
    let scene_ref = project
        .scene(scene)
        .ok_or_else(|| format!("unknown scene `{scene}`"))?;
    let index = match step_id {
        Some(step_id) => scene_ref
            .steps
            .iter()
            .position(|step| step.id() == step_id)
            .ok_or_else(|| format!("unknown step `{step_id}` in scene `{scene}`"))?,
        None => 0,
    };
    // "Play from here" (#nxnj7eyy F2, #f7na4bzp): stand on the stage the
    // scenes leading in and the earlier steps built, as the still does.
    let chain: Vec<&str> = lead_in.iter().map(String::as_str).collect();
    let state = vn_core::story::play_start_state(project, scene, index, &chain)
        .map_err(|error| error.to_string())?;
    Story::from_state(project, state)
        .map_err(|error| error.to_string())
        .map(|story| story.with_transition_defaults(&theme.transitions))
}

async fn run_loaded(
    bundle_bytes: std::sync::Arc<Vec<u8>>,
    start_scene: Option<String>,
    start_step: Option<String>,
) {
    let bundle = match Bundle::open_shared(bundle_bytes) {
        Ok(bundle) => bundle,
        Err(error) => {
            eprintln!("could not open game bundle: {error}");
            error_screen(crate::player_text::GAME_FILES_DAMAGED).await;
            return;
        }
    };

    let bundle: &'static Bundle = Box::leak(Box::new(bundle));
    crate::visual_query::reset_text_hidden();
    let mut fonts = match load_font_roles(bundle, bundle.theme()) {
        Ok(fonts) => fonts,
        Err(error) => {
            eprintln!("{error}");
            error_screen(crate::player_text::GAME_CANNOT_START_FONTS).await;
            return;
        }
    };

    let mut project: &'static vn_core::Project = Box::leak(Box::new(bundle.project().clone()));
    let preview_screen = match crate::preview::requested_screen_intent() {
        Some(crate::preview::ScreenIntent::Show { screen, state, .. }) => Some((screen, state)),
        _ => None,
    };
    let store = if preview_screen.is_some() {
        Store::preview()
    } else {
        Store::for_project(
            bundle
                .manifest()
                .game_id
                .as_deref()
                .or(project.meta.game_id.as_deref()),
            &project.meta.title,
        )
    };
    let mut persistent = store.load_persistent();
    persistent.settings.text_speed = normalize_loaded_text_speed(persistent.settings.text_speed);
    persistent.reconcile(project);
    fonts.apply_choice(persistent.settings.player_font.as_deref());
    if crate::options::fullscreen_enabled() && persistent.settings.fullscreen {
        macroquad::window::set_fullscreen(true);
    }
    let mut last_player_font = persistent.settings.player_font.clone();

    let sounds = load_audio(bundle).await;
    let mut audio = Audio::new(sounds);
    let mut theme = bundle.theme().cloned().unwrap_or_default();

    let game_preview_setup = match game_setup(project, preview_screen) {
        Ok(setup) => setup,
        Err(message) => {
            error_screen(&message).await;
            return;
        }
    };
    if let Some(setup) = &game_preview_setup {
        persistent.settings.skip_unread = setup.skip_unread;
    }

    let start_scene = match preview_screen {
        Some((crate::preview::PreviewScreen::Game, _)) => {
            start_scene.or_else(|| Some(project.meta.start_scene.clone()))
        }
        Some((
            crate::preview::PreviewScreen::Pause | crate::preview::PreviewScreen::Backlog,
            _,
        )) => Some(project.meta.start_scene.clone()),
        Some(_) => None,
        None => start_scene,
    };
    let start_step = match preview_screen {
        Some((
            crate::preview::PreviewScreen::Game
            | crate::preview::PreviewScreen::Pause
            | crate::preview::PreviewScreen::Backlog,
            _,
        )) if start_step.is_none() => start_scene
            .as_deref()
            .and_then(|scene| crate::preview::first_narrative_step_id(project, scene)),
        _ => start_step,
    };
    // The page's own `?lead_in=` for this scene: "Play from here" stands on
    // the stage the scenes leading in left, as its still does (#f7na4bzp).
    let start_lead_in = crate::preview::requested()
        .filter(|asked| Some(&asked.scene) == start_scene.as_ref())
        .map(|asked| asked.lead_in)
        .unwrap_or_default();
    let started = match &start_scene {
        Some(scene) => start_story_at(
            project,
            scene,
            start_step.as_deref(),
            &start_lead_in,
            &theme,
        ),
        None => Story::new(project)
            .map_err(|error| error.to_string())
            .map(|story| story.with_transition_defaults(&theme.transitions)),
    };
    let mut story = match started {
        Ok(story) => story,
        Err(error) => {
            eprintln!("could not start the story: {error}");
            let message = if crate::preview::preview_active() {
                format!("Could not start the story: {error}")
            } else {
                crate::player_text::start_failure(&error).to_string()
            };
            error_screen(&message).await;
            return;
        }
    };

    let mut layout = UiLayout::new(&theme, screen_width(), screen_height());
    let mut ui = Ui::new(screen_width());
    ui.has_quick_save = match preview_screen {
        Some((crate::preview::PreviewScreen::Game, _)) => game_preview_setup
            .as_ref()
            .map(|setup| setup.quick_save_exists)
            .unwrap_or(true),
        _ => store.load_quick().is_some(),
    };
    ui.has_any_save = matches!(
        preview_screen,
        Some((crate::preview::PreviewScreen::Game, _))
    ) || store.latest_slot().is_some();
    anim_reset(if crate::preview::still() {
        AnimPhase::Still
    } else {
        AnimPhase::Running
    });
    if let Some(setup) = game_preview_setup.as_ref() {
        match story_from_preview_setup(project, setup, &fonts, &theme, &layout) {
            Ok((next, screen)) => {
                story = next;
                ui.story_screen = screen;
                if setup.toast {
                    preview_toast(&mut ui, &theme);
                }
            }
            Err(error) => {
                error_screen(&error).await;
                return;
            }
        }
        camera_snap(story.visual().camera);
    } else if start_scene.is_some() && crate::preview::still() {
        // The page's own `?lead_in=` and `?all_answers=`, when it asked for
        // this scene.
        let asked =
            crate::preview::requested().filter(|asked| Some(&asked.scene) == start_scene.as_ref());
        match still_story_at(
            project,
            start_scene.as_deref().unwrap_or_default(),
            start_step.as_deref(),
            asked.as_ref().map(StillView::asked).unwrap_or_default(),
            &fonts,
            &theme,
            &layout,
        ) {
            Ok(moment) => {
                story = moment.story;
                ui.story_screen = moment.screen;
                ui.still_choice = moment.choice;
                ui.still_play = crate::preview::requested().is_some_and(|asked| asked.play);
                still_play_hotspots(&mut story, ui.still_play);
            }
            Err(error) => {
                eprintln!("could not build still frame: {error}");
                crate::preview::report_error(&error);
            }
        }
        camera_snap(story.visual().camera);
        inserts_reset(story.visual());
    } else if start_scene.is_some() {
        // "Play from here" starts on the stage the earlier steps built
        // (#nxnj7eyy F2): draw it and play its music before the first step.
        stage_restore(story.visual(), &mut audio, &persistent.settings);
        pump(
            &mut story,
            bundle,
            &mut ui.story_screen,
            &mut audio,
            &store,
            &mut persistent,
            &mut ui.dirty_persistent,
            &fonts,
            &theme,
            &layout,
        );
    } else {
        start_title_music(&theme, &mut audio, music_gain(&persistent.settings));
        if matches!(
            preview_screen,
            Some((crate::preview::PreviewScreen::Settings, _))
        ) {
            SETTINGS_TAB.with(|cell| cell.set(crate::preview::options_tab()));
        }
        let initial = match preview_screen {
            Some((screen, _)) => preview_menu(
                screen,
                bundle,
                &theme,
                &story,
                crate::preview::credits_tab(),
                crate::preview::achievements_tab(),
                crate::preview::help_tab(),
                crate::preview::splash_entry(),
            )
            .unwrap_or_else(|| open_title(&store)),
            None => bundle
                .screens()
                .and_then(|screens| {
                    screens_ui::should_show_splash(Some(screens), false, true)
                        .then(|| screens_ui::splash_start(screens))
                        .flatten()
                })
                .map(|state| Menu::Splash {
                    index: state.index,
                    elapsed_ms: state.elapsed_ms,
                })
                .unwrap_or_else(|| open_title(&store)),
        };
        ui.menu = Some(initial);
        if let (Some(entry), Some(menu)) = (crate::preview::credits_entry(), ui.menu.as_mut()) {
            preview_scroll_to_credits_entry(menu, bundle, &theme, &fonts, &layout, entry);
        }
    }

    if let Some((
        screen @ (crate::preview::PreviewScreen::Pause | crate::preview::PreviewScreen::Backlog),
        _,
    )) = preview_screen
    {
        ui.menu = preview_menu(screen, bundle, &theme, &story, false, false, 0, 0);
    }

    preload_scene_animations(bundle, project, story.current_scene(), &mut ui.textures);
    let mut swap_count = 0usize;
    let mut preview_ready_sent = false;
    #[cfg(target_arch = "wasm32")]
    let mut visual_logo_cache: Option<(String, Option<(f32, f32)>)> = None;
    #[cfg(target_arch = "wasm32")]
    let visual_asset_dims_cache: RefCell<HashMap<String, Option<(f32, f32)>>> =
        RefCell::new(HashMap::new());
    #[cfg(target_arch = "wasm32")]
    let mut live_acks: Vec<(u64, f64)> = Vec::new();
    #[cfg(target_arch = "wasm32")]
    let mut still_cache = crate::stage::StillCache::default();
    #[cfg(target_arch = "wasm32")]
    let mut still_fonts: Option<(vn_core::theme::Fonts, FontRoles)> = None;
    let mut preview_drawer_opened = false;
    let mut last_text_scale = persistent.settings.text_scale;
    let mut last_scene = story.current_scene().to_string();
    let mut last_bg = story.visual().background.clone();
    #[cfg(target_arch = "wasm32")]
    let mut extras_tab_widths_cache: Option<ExtrasTabWidthsCache> = None;
    let mut backdrop_state = crate::blur::BackdropState::default();
    let debug_enabled = crate::preview::debug_enabled();
    let mut debug_last = String::new();
    let mut loader_ready_sent = false;
    loop {
        #[cfg(target_arch = "wasm32")]
        if PREVIEW_STOPPED.with(|cell| cell.take()) {
            macroquad::time::skip_stop(1.0 / 30.0);
        }
        drop(ui.retired_menus.flush_next_frame());
        drop(ui.retired_textures.flush_next_frame());
        macroquad::text::flush_pending_texture_deletes();
        CAPTURE_RETIRED.with(|retired| drop(retired.borrow_mut().flush_next_frame()));
        CAPTION_RETIRED.with(|retired| drop(retired.borrow_mut().flush_next_frame()));
        let dt = get_frame_time();
        SKIP_ACTIVE.with(|c| {
            c.set(
                ui.skip_mode
                    || is_key_down(KeyCode::LeftControl)
                    || is_key_down(KeyCode::RightControl),
            )
        });
        let sw = screen_width();
        let sh = screen_height();
        // A scrub is an explicit editor request: its effect stays part-way,
        // whatever reduce motion says.
        let fx_instant = scrub_at().is_none()
            && crate::effects::instant_for(
                crate::preview::still(),
                persistent.settings.reduce_motion,
                is_key_down(KeyCode::LeftControl) || is_key_down(KeyCode::RightControl),
                ui.skip_mode,
            );
        effects_set_instant(fx_instant);
        if fx_instant {
            effects_finish_if_active();
        }

        if (sw - ui.last_width).abs() > 1.0 || (sh - ui.last_height).abs() > 1.0 {
            ui.last_width = sw;
            ui.last_height = sh;
            crate::italic::clear_italic_cache();
            clear_caption_cache();
            layout = UiLayout::new(&theme, sw, sh);
            relayout_dialogue_line(
                &mut ui.story_screen,
                &fonts,
                &theme,
                &layout,
                persistent.settings.text_scale as f64,
            );
        }

        // Reveal text and click the typewriter sound (the input layer only
        // decides whether to advance).
        if ui.menu.is_none()
            && !crate::player_transitions::transition_hides_story_ui(
                scene_transition_active(),
                bg_transition_active(),
            )
        {
            if let StoryScreen::Line(dialogue) = &mut ui.story_screen {
                let new_chars = dialogue.tick(
                    dt,
                    persistent.settings.text_speed,
                    text_speed_is_instant(&persistent.settings),
                );
                if let Some(sound) = &theme.dialogue.typewriter_sound {
                    let volume = (voice_gain(&persistent.settings) as f64 * sound.volume) as f32;
                    if dialogue.wants_typewriter_click(
                        new_chars,
                        sound.every_chars,
                        sound.min_interval_ms,
                        get_time(),
                    ) {
                        audio.play_effect(&sound.path, volume);
                    }
                }
            }
        }

        if (persistent.settings.text_scale - last_text_scale).abs() > f32::EPSILON {
            last_text_scale = persistent.settings.text_scale;
            crate::italic::clear_italic_cache();
            clear_caption_cache();
            relayout_dialogue_line(
                &mut ui.story_screen,
                &fonts,
                &theme,
                &layout,
                persistent.settings.text_scale as f64,
            );
        }
        #[cfg(target_arch = "wasm32")]
        if crate::preview::visual_edit_enabled() {
            apply_live_patches(
                bundle,
                &mut theme,
                &mut layout,
                &mut story,
                &mut ui.story_screen,
                &fonts,
                persistent.settings.text_scale as f64,
                &mut live_acks,
            );
        }
        if crate::preview::still() {
            if apply_swap_request(
                bundle,
                &mut project,
                &mut theme,
                &mut story,
                &mut layout,
                &mut ui,
                preview_screen,
                &mut fonts,
                persistent.settings.player_font.as_deref(),
                &mut swap_count,
            ) {
                // The look may have a drawer now: open it as a fresh page does.
                preview_drawer_opened = false;
            }
            apply_still_request(project, &mut story, &mut ui, &fonts, &theme, &layout);
            #[cfg(target_arch = "wasm32")]
            if crate::preview::visual_edit_enabled() {
                apply_scrub_request(project, &mut story, &mut ui, &theme);
            }
        }
        let fullscreen_platform = if crate::options::fullscreen_enabled() {
            FullscreenPlatform::Native
        } else {
            FullscreenPlatform::Web
        };
        let fullscreen_screen =
            fullscreen_screen_kind(&ui, crate::hotspots::hotspots_active(&story));
        let alt_pressed = is_key_pressed(KeyCode::LeftAlt) || is_key_pressed(KeyCode::RightAlt);
        let alt_held = is_key_down(KeyCode::LeftAlt) || is_key_down(KeyCode::RightAlt);
        let alt_released = is_key_released(KeyCode::LeftAlt) || is_key_released(KeyCode::RightAlt);
        let enter_pressed = is_key_pressed(KeyCode::Enter) || is_key_pressed(KeyCode::KpEnter);
        let fullscreen_intent = fullscreen::fullscreen_key_intent(
            fullscreen_platform,
            fullscreen_screen,
            is_key_pressed(KeyCode::F11),
            alt_pressed,
            alt_held,
            alt_released,
            enter_pressed,
        );
        let swallow_confirm = fullscreen_intent.swallow_confirm;

        let mut consume_advance = false;
        if !swallow_confirm && camera_waiting() {
            let skip = ui.skip_mode || is_key_down(KeyCode::LeftControl);
            let advance = is_mouse_button_pressed(MouseButton::Left)
                || is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter);
            let pause =
                is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right);
            if skip || advance || pause {
                camera_finish();
                // A click/key during a blocking camera move only finishes the
                // move; it must not also advance the story.
                consume_advance = advance && !skip && !pause;
            }
        }
        if pump_stalled()
            && !camera_waiting()
            && !scene_transition_active()
            && !bg_transition_active()
            && !element_blocking()
        {
            set_pump_stalled(false);
            pump(
                &mut story,
                bundle,
                &mut ui.story_screen,
                &mut audio,
                &store,
                &mut persistent,
                &mut ui.dirty_persistent,
                &fonts,
                &theme,
                &layout,
            );
        }
        let hotspots_active = crate::hotspots::hotspots_active(&story);
        let mut quick_ctx = quick_context(
            &ui.story_screen,
            &persistent.settings,
            story.backlog().len(),
            ui.has_quick_save,
            ui.has_any_save,
        );
        if hotspots_active && matches!(ui.story_screen, StoryScreen::Blank) {
            // A pending hotspot investigation is a resumable in-game screen:
            // save/load work, auto/skip stay disabled (Choice rules).
            quick_ctx.mode = StoryMode::Choice;
        }
        let quick_enabled = quick_button_enabled(&theme, quick_ctx);
        if !preview_drawer_opened
            && matches!(
                preview_screen,
                Some((crate::preview::PreviewScreen::Game, _))
            )
        {
            preview_drawer_opened = true;
            if theme.quick_bar.mode == QuickMode::Drawer && ui.menu.is_none() {
                if let Some(first) = quick_enabled.iter().position(|enabled| *enabled) {
                    ui.drawer.open = true;
                    ui.drawer.anim = 1.0;
                    ui.drawer.focus = Some(first);
                }
            }
        }
        if ui.menu.is_some() {
            ui.ui_hidden = false;
        }
        let any_input = get_last_key_pressed().is_some()
            || is_mouse_button_pressed(MouseButton::Left)
            || is_mouse_button_pressed(MouseButton::Right);
        let hide_step = ingame::hide_ui_step(
            ui.ui_hidden,
            ui.menu.is_none(),
            is_key_pressed(KeyCode::H),
            is_key_pressed(KeyCode::S),
            any_input,
        );
        if hide_step.screenshot {
            ui.screenshot_flow.request();
        }
        if hide_step.hidden != ui.ui_hidden {
            ui.ui_hidden = hide_step.hidden;
            if ui.ui_hidden {
                ui.drawer.reset();
            }
        }
        let quick_shown = !ui.ui_hidden
            && quick_bar_shown(
                &theme,
                &ui.story_screen,
                hotspots_active,
                question_shown(
                    &ui.story_screen,
                    &fonts,
                    &theme,
                    &layout,
                    persistent.settings.text_scale as f64,
                ),
            );
        let drawer_active = theme.quick_bar.mode == QuickMode::Drawer
            && ui.menu.is_none()
            && quick_shown
            && (!crate::preview::still()
                || crate::preview::game_preview_drawer_open(
                    theme.quick_bar.mode,
                    preview_screen.map(|(screen, _)| screen),
                ));
        if drawer_active {
            ui.drawer.tick(
                dt as f64 * 1000.0,
                theme.quick_bar.drawer.open_ms,
                persistent.settings.reduce_motion,
            );
            ui.drawer.reconcile_focus(&quick_enabled);
        } else if ui.drawer.open || ui.drawer.anim > 0.0 || ui.drawer.focus.is_some() {
            ui.drawer.reset();
        }

        if crate::preview::still() {
            if let Some(menu) = &mut ui.menu {
                screens_ui::preview_credits_scroll(
                    menu,
                    bundle.screens(),
                    &theme,
                    &fonts,
                    &layout,
                    persistent.settings.reduce_motion,
                    dt as f64 * 1000.0,
                );
            }
        }

        // The title's buttons and the save slots keep clear of the heading:
        // input needs it too.
        let menu_room = match &ui.menu {
            Some(Menu::Title { .. }) => MenuRoom {
                heading: drawn_title_heading(
                    &story.project().meta.title,
                    &fonts,
                    &theme,
                    &layout,
                    bundle,
                    &mut ui.textures,
                ),
                ..Default::default()
            },
            Some(Menu::Save { .. }) => drawn_slots_room(false, &fonts, &theme, &layout),
            Some(Menu::Load { .. }) => drawn_slots_room(true, &fonts, &theme, &layout),
            _ => MenuRoom::default(),
        };
        let hidden_consume = hide_step.consume || ui.ui_hidden;
        crate::control_sounds::begin_frame();
        if let StoryScreen::Choice { focus, .. } = &mut ui.story_screen {
            if ui.menu.is_some() || ui.drawer.open || hidden_consume {
                focus.covered();
            }
        }
        let intent = if fullscreen_intent.toggle && crate::options::fullscreen_enabled() {
            Intent::ToggleFullscreen
        } else if swallow_confirm {
            Intent::None
        } else if crate::preview::still() {
            match crate::preview::still_input(ui.still_play, hotspots_active, ui.menu.is_some()) {
                crate::preview::StillInput::Hotspots => still_play_intent(hotspots_ui::input(
                    &mut story,
                    &fonts,
                    &theme,
                    &layout,
                    bundle,
                    &mut ui.textures,
                )),
                crate::preview::StillInput::Ignore => Intent::None,
            }
        } else if hidden_consume || consume_advance || (camera_waiting() && !ui.skip_mode) {
            Intent::None
        } else if let Some(menu) = &mut ui.menu {
            hotspots_ui::reset_cursor();
            menu_input(
                menu,
                story.backlog(),
                &theme,
                &layout,
                &fonts,
                bundle.screens(),
                dt as f64 * 1000.0,
                &persistent.settings,
                &persistent.achievements,
                &menu_room,
            )
        } else if hotspots_active {
            let drawer_result = drawer_input(
                &mut ui.drawer,
                &ui.story_screen,
                &theme,
                &layout,
                &quick_enabled,
                true,
            );
            if drawer_result.consumed {
                hotspots_ui::reset_cursor();
                drawer_result.intent
            } else {
                hotspots_ui::input(
                    &mut story,
                    &fonts,
                    &theme,
                    &layout,
                    bundle,
                    &mut ui.textures,
                )
            }
        } else {
            let drawer_result = drawer_input(
                &mut ui.drawer,
                &ui.story_screen,
                &theme,
                &layout,
                &quick_enabled,
                false,
            );
            if drawer_result.consumed {
                hotspots_ui::reset_cursor();
                drawer_result.intent
            } else {
                hotspots_ui::reset_cursor();
                story_input(
                    &mut ui.story_screen,
                    &persistent.settings,
                    &theme,
                    &layout,
                    &fonts,
                    dt,
                    &mut ui.auto_wait,
                    &mut ui.skip_mode,
                    ui.drawer.open,
                    quick_ctx,
                    &quick_enabled,
                )
            }
        };

        // Themed hover/click sounds for the current screen: at most one per
        // frame, only on a real activation or on entering a new button.
        // Buttons act when the mouse is released over them, so their click
        // sound plays then too.
        let controls = crate::control_sounds::take();
        let activated = sound_activation(
            is_mouse_button_pressed(MouseButton::Left),
            is_mouse_button_released(MouseButton::Left),
            is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter),
        );
        let hover = hover_target(
            &ui,
            &theme,
            &layout,
            &fonts,
            persistent.settings.text_scale as f64,
            bundle.screens(),
            &quick_enabled,
            quick_shown,
            controls.hover,
            &menu_room,
        );
        let (sound, next_hover) = next_hover_state(
            &intent,
            &ui,
            &theme,
            activated,
            controls.click,
            hover,
            ui.last_hover,
        );
        if let Some(path) = sound {
            audio.play_effect(path, sound_gain(&persistent.settings));
        }
        ui.last_hover = next_hover;

        // The web build needs a user gesture before the AudioContext starts.
        if is_mouse_button_pressed(MouseButton::Left)
            || is_mouse_button_pressed(MouseButton::Right)
            || get_last_key_pressed().is_some()
        {
            audio.unlock(music_gain(&persistent.settings));
        }

        apply(
            intent,
            &mut story,
            bundle,
            &mut ui,
            &mut audio,
            &mut persistent,
            &store,
            &fonts,
            &theme,
            &layout,
        );
        if take_auto_save_wrote() {
            ui.has_any_save = true;
        }
        if debug_enabled {
            let label =
                debug_selected_label(ui.menu.as_ref(), &ui.story_screen, &theme, bundle.screens());
            let debug_state = crate::preview::DebugState {
                screen: debug_screen_name(ui.menu.as_ref(), &ui.story_screen).to_string(),
                scene: Some(story.current_scene().to_string()),
                step: Some(story.state().step),
                label,
                hidden: ui.ui_hidden,
                drawer: ui.drawer.open,
                playing: debug_playing(ui.menu.as_ref()),
                hotspots: hotspots_ui::debug_snapshot(&story),
            };
            if let Some(payload) = crate::preview::debug_state_payload(true, &debug_state) {
                if payload != debug_last {
                    crate::preview::emit_debug_state(&payload);
                    debug_last = payload;
                }
            }
        }
        let mut draw_quick_ctx = quick_context(
            &ui.story_screen,
            &persistent.settings,
            story.backlog().len(),
            ui.has_quick_save,
            ui.has_any_save,
        );
        if crate::hotspots::hotspots_active(&story) && matches!(ui.story_screen, StoryScreen::Blank)
        {
            draw_quick_ctx.mode = StoryMode::Choice;
        }
        let draw_quick_enabled = quick_button_enabled(&theme, draw_quick_ctx);
        if let Some(error) = take_auto_save_error() {
            ui.say(error);
        }
        if player_font_changed(&mut last_player_font, &persistent.settings) {
            fonts.apply_choice(last_player_font.as_deref());
            crate::italic::clear_italic_cache();
            clear_caption_cache();
            relayout_dialogue_line(
                &mut ui.story_screen,
                &fonts,
                &theme,
                &layout,
                persistent.settings.text_scale as f64,
            );
        }
        if let Some(screens) = bundle.screens() {
            let newly =
                vn_core::screens::newly_unlocked(screens, story.state(), &persistent.achievements);
            for id in newly {
                persistent.achievements.insert(id.clone());
                ui.dirty_persistent = true;
                if let Some(achievement) = screens.achievements.iter().find(|a| a.id == id) {
                    let text = theme
                        .strings
                        .toasts
                        .achievement
                        .replace("{title}", &achievement.title);
                    ui.say_achievement(text, achievement.icon.clone());
                }
            }
        }
        if ui.dirty_persistent {
            if let Err(error) = store.save_persistent(&persistent) {
                ui.say(error.to_string());
            }
            ui.dirty_persistent = false;
        }

        let scene_now = story.current_scene().to_string();
        let bg_now = story.visual().background.clone();
        if scene_now != last_scene {
            let saved = story.visual().camera;
            camera_snap(saved);
            anim_reset(AnimPhase::Running);
            preload_scene_animations(bundle, bundle.project(), &scene_now, &mut ui.textures);
        }
        if scene_now != last_scene || bg_now != last_bg {
            let fade = match theme.transitions.scene.kind {
                vn_core::theme::TransitionKind::Fade => Some(&theme.transitions.scene),
                _ => match theme.transitions.background.kind {
                    vn_core::theme::TransitionKind::Fade => Some(&theme.transitions.background),
                    _ => None,
                },
            };
            if let Some(fade) = fade {
                if fade.duration_ms > 0.0 {
                    ui.fade = Some(Fade {
                        start: get_time(),
                        duration: fade.duration_ms as f32 / 1000.0,
                        color: theme_color(
                            fade.color.as_deref().unwrap_or(&theme.transitions.color),
                        ),
                    });
                }
            }
            last_scene = scene_now;
            last_bg = bg_now;
        }
        let fade_now = ui.fade.and_then(|fade| {
            let elapsed = (get_time() - fade.start) as f32;
            if elapsed >= fade.duration {
                None
            } else {
                Some((fade_alpha(elapsed, fade.duration), fade.color))
            }
        });
        if fade_now.is_none() {
            ui.fade = None;
        }

        if !crate::preview::still() {
            let shorten = ui.skip_mode
                || is_key_down(KeyCode::LeftControl)
                || is_key_down(KeyCode::RightControl);
            ui.toasts.tick(get_time(), TOAST_SECONDS, 1.0, shorten);
        }

        let aux_decision = aux_thumbnail_capture_decision(
            aux_thumbnails_pending(),
            scene_transition_active() || bg_transition_active(),
            SKIP_ACTIVE.with(|c| c.get()),
        );
        let aux_capture_ready = aux_decision.capture;
        let capture_now = ui.capture_game_frame || aux_capture_ready;
        let toast_now = ui.toasts.current().map(|t| {
            (
                (
                    t.text.clone(),
                    get_time() + ui.toasts.remaining(get_time()),
                    t.kind,
                ),
                t.icon.as_deref(),
            )
        });
        let (draw_fade, draw_toast, draw_toast_icon) = if capture_now {
            (None, None, None)
        } else if let Some((toast, icon)) = toast_now.as_ref() {
            (fade_now, Some(toast), *icon)
        } else {
            (fade_now, None, None)
        };
        ui.screenshot_flow.begin_capture();
        let backdrop_mode = crate::blur::backdrop_mode(
            theme.menus.chrome.backdrop.game_frame_blur,
            theme.menus.chrome.backdrop.game_frame_dim,
        );
        let backdrop_menu_open = ui.menu.as_ref().is_some_and(Menu::over_game);
        // A thumbnail-capture frame hides the menu and draws a clean game
        // frame; keep the held backdrop untouched and capture on the next
        // visible menu frame instead.
        let backdrop_action = if capture_now && backdrop_menu_open {
            crate::blur::BackdropAction::None
        } else {
            let action = backdrop_state.update(backdrop_menu_open, backdrop_mode);
            if action == crate::blur::BackdropAction::Release {
                crate::blur::backdrop_release();
            }
            action
        };
        // A choice that opened this frame, a loaded one, a new theme or window:
        // what is drawn now is what the next frame's input goes by.
        sync_question(
            &mut ui.story_screen,
            || asked_line(&story, &ui.still_choice),
            &fonts,
            &theme,
            &layout,
            persistent.settings.text_scale as f64,
        );
        draw_all(
            &story,
            &ui.story_screen,
            ui.menu.as_ref(),
            &persistent,
            ui.skip_mode,
            &ui.drawer,
            &draw_quick_enabled,
            ingame::hide_ui_visibility(ui.ui_hidden),
            draw_toast,
            draw_toast_icon,
            &fonts,
            bundle,
            &mut ui.textures,
            &theme,
            &layout,
            draw_fade,
            capture_now,
            sw,
            sh,
            backdrop_mode,
            backdrop_action,
            &mut backdrop_state,
        );
        if capture_now {
            let thumbnail = capture_thumbnail(theme.save_slots.thumbnail);
            if ui.capture_game_frame {
                ui.game_thumbnail = thumbnail.clone();
                ui.capture_game_frame = false;
            }
            if aux_capture_ready {
                let mut error_shown = false;
                for target in take_aux_thumbnails() {
                    if let Err(error) = store_aux_thumbnail(target, thumbnail.as_deref(), &store) {
                        ui.say(error.to_string());
                        error_shown = true;
                    }
                }
                if QUICK_SAVED_TOAST_PENDING.with(|cell| cell.replace(false)) && !error_shown {
                    ui.say(theme.strings.toasts.quick_saved.clone());
                }
            }
        }
        if ui.screenshot_flow.capturing {
            let result = capture_screenshot_file(&store);
            ui.screenshot_flow.finish_capture();
            if ui.screenshot_flow.take_toast_queued() {
                let message = match result {
                    Ok(ScreenshotOutcome::Saved) => theme.strings.toasts.screenshot_saved.clone(),
                    Ok(ScreenshotOutcome::Downloaded(_)) => {
                        theme.strings.toasts.screenshot_downloaded.clone()
                    }
                    Err(error) => theme
                        .strings
                        .toasts
                        .screenshot_failed
                        .replace("{error}", &error),
                };
                ui.say(message);
            }
        }

        if !preview_ready_sent {
            if let Some((screen, _)) = preview_screen {
                crate::preview::report_ready(screen.id());
                preview_ready_sent = true;
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            let (visual_screen, visual_state) =
                visual_preview_context(preview_screen, &ui.story_screen);
            let visual_layout = UiLayout::new(&theme, sw, sh);
            let name_font = style_font(
                &fonts,
                theme.dialogue.name.text.font,
                vn_core::theme::FontRole::Name,
            );
            let name_size = visual_layout.font_size(theme.dialogue.name.text.size);
            let measure_name = |text: &str| measure_name_text(name_font, name_size, text);
            // The fonts and sizes `draw_title` writes its texts with.
            let measure_title_text = |kind: crate::visual_query::TitleText, text: &str| {
                measure_title_text(kind, text, &fonts, &theme, &visual_layout)
            };
            let measure_quick =
                |word: &str, size: u16| quick_word_width(&fonts, &theme, word, size);
            let patched = !live_acks.is_empty();
            for (seq, started) in live_acks.drain(..) {
                let ack = crate::stage::live_ack(
                    seq,
                    crate::visual_query::revision(),
                    Ok((get_time() - started) * 1000.0),
                );
                crate::preview::emit_visual_result(&ack.to_string());
            }
            let view = (visual_screen == "game").then(|| stage_view(&story, &ui));
            let text_scale = persistent.settings.text_scale as f64;
            let (choice_areas, question): (Vec<_>, _) = match &ui.story_screen {
                StoryScreen::Choice {
                    options, question, ..
                } => {
                    let question = question.as_deref();
                    let geometry =
                        choice_geometry(options, question, &fonts, &theme, &layout, text_scale);
                    let shown = question.filter(|_| geometry.beside).and_then(|question| {
                        let key = &question.key.line.key;
                        let kept = question_areas(question, &fonts, &theme, &layout);
                        Some(crate::visual_query::QuestionBox {
                            area: *kept.first()?,
                            room: crate::choice_stack::room_beside(&layout, &kept)?,
                            scene: key.scene.clone(),
                            step: key.id.clone(),
                        })
                    });
                    let areas = geometry.rects.iter().map(|rect| area_of_rect(*rect));
                    (areas.collect(), shown)
                }
                _ => (Vec::new(), None),
            };
            let asset_dims = |path: &str| {
                if let Some(cached) = visual_asset_dims_cache.borrow().get(path) {
                    return *cached;
                }
                let dims = ui.textures.logical_dims(bundle, path);
                visual_asset_dims_cache
                    .borrow_mut()
                    .insert(path.to_string(), dims);
                dims
            };
            let sprite_bounds = |path: &str| ui.textures.opaque_bounds(bundle, path);
            let insert_dims = |id: &str| DRAWN_INSERTS.with(|c| c.borrow().get(id).copied());
            let extras_tab_widths = bundle.screens().map(|screens| {
                let labels: Vec<String> = screens_ui::extras_collections(screens)
                    .iter()
                    .map(|kind| screens_ui::extra_label(*kind, &theme))
                    .collect();
                // Text measurement is slow on wasm: cache the widths until the
                // labels (theme/language), tab text style or window scale change.
                let font = theme.extras.tabs.style.text.font;
                let size_bits = theme.extras.tabs.style.text.size.to_bits();
                let window = [
                    visual_layout.window_w.to_bits(),
                    visual_layout.window_h.to_bits(),
                    visual_layout.font_scale.to_bits(),
                ];
                if let Some(cached) = extras_tab_widths_cache.as_ref() {
                    if cached.labels == labels
                        && cached.font == font
                        && cached.size_bits == size_bits
                        && cached.window == window
                    {
                        return cached.widths.clone();
                    }
                }
                let widths =
                    screens_ui::tab_widths(&labels, &theme.extras.tabs, &fonts, &visual_layout);
                extras_tab_widths_cache = Some(ExtrasTabWidthsCache {
                    labels,
                    font,
                    size_bits,
                    window,
                    widths: widths.clone(),
                });
                widths
            });
            let credit_blocks = if visual_screen == "extras" && visual_state == "credits" {
                bundle.screens().map(|screens| {
                    let content =
                        screens_ui::extras_credits_content(screens, &theme, &fonts, &layout);
                    let scroll = match &ui.menu {
                        Some(Menu::Extras { credits_scroll, .. }) => *credits_scroll,
                        _ => Default::default(),
                    };
                    screens_ui::credit_block_rects(
                        &screens.credits,
                        &theme,
                        &fonts,
                        &layout,
                        content,
                        scroll,
                    )
                })
            } else {
                None
            };
            crate::visual_query::service_bridge(
                &theme,
                project,
                bundle,
                &visual_screen,
                &visual_state,
                (sw, sh),
                &mut visual_logo_cache,
                crate::visual_query::QueryEnv {
                    view: view.as_ref(),
                    measure_name: Some(&measure_name),
                    measure_title_text: Some(&measure_title_text),
                    measure_quick: Some(&measure_quick),
                    asset_dims: Some(&asset_dims),
                    sprite_bounds: Some(&sprite_bounds),
                    insert_dims: Some(&insert_dims),
                    credit_blocks: credit_blocks.as_deref(),
                    extras_tab_widths: extras_tab_widths.as_deref(),
                    choice_areas: Some(&choice_areas),
                    question: question.as_ref(),
                },
                &|| {
                    text_overlay(
                        &ui.story_screen,
                        &fonts,
                        bundle,
                        &theme,
                        &layout,
                        persistent.settings.text_scale as f64,
                    )
                },
                &|index| {
                    choice_overlay(
                        &ui.story_screen,
                        &fonts,
                        bundle,
                        &theme,
                        &layout,
                        persistent.settings.text_scale as f64,
                        index,
                    )
                },
            );
            if crate::preview::visual_edit_enabled() {
                service_font_requests(bundle, &theme);
                // One still per frame, and none while a drag is being drawn.
                if !patched && crate::preview::still() {
                    service_still(
                        project,
                        bundle,
                        &mut ui.textures,
                        &fonts,
                        &theme,
                        &persistent,
                        &mut still_cache,
                        &mut still_fonts,
                        (sw, sh),
                    );
                }
            }
        }
        #[cfg(target_arch = "wasm32")]
        PREVIEW_TIMED.with(|cell| {
            cell.set(Some(preview_timed(
                &ui,
                bundle,
                &persistent.settings,
                crate::hotspots::hotspots_active(&story),
                !loader_ready_sent,
            )))
        });
        next_frame().await;
        if !loader_ready_sent {
            loader_ready_sent = true;
            #[cfg(target_arch = "wasm32")]
            unsafe {
                vn_loader_ready();
            }
        }
    }
}

// Frames of the editor's preview (see `frame_need`). Only the preview page
// asks; an exported game's page never does.

#[cfg(target_arch = "wasm32")]
thread_local! {
    /// What the last frame left on a clock; `None` until the game runs.
    static PREVIEW_TIMED: std::cell::Cell<Option<crate::frame_need::Timed>> =
        const { std::cell::Cell::new(None) };
    static PREVIEW_PICTURE: RefCell<crate::frame_need::PictureWatch> =
        RefCell::new(Default::default());
    /// The page was told that no frame is needed: the next one may come late.
    /// Nothing moves meanwhile, so the stop is no time (`skip_stop`).
    static PREVIEW_STOPPED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Asked by `vn_preview.js` right after a frame: is another one needed?
/// `resting`: the editor says that nobody sees the preview.
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn vn_preview_frame_needed(resting: i32) -> i32 {
    macroquad::frame_print::enable();
    let print = macroquad::frame_print::last();
    let now_ms = macroquad::miniquad::date::now() * 1000.0;
    let unchanged = PREVIEW_PICTURE.with(|cell| cell.borrow_mut().unchanged_ms(print, now_ms));
    let needed = PREVIEW_TIMED.with(|cell| cell.get()).is_none_or(|timed| {
        let resting = resting != 0;
        crate::frame_need::frame_needed(unchanged, &crate::frame_need::Timed { resting, ..timed })
    });
    PREVIEW_STOPPED.with(|cell| cell.set(!needed));
    needed as i32
}

#[cfg(target_arch = "wasm32")]
fn preview_timed(
    ui: &Ui,
    bundle: &Bundle,
    settings: &Settings,
    hotspots_active: bool,
    loading: bool,
) -> crate::frame_need::Timed {
    let in_story = ui.menu.is_none();
    let line = match &ui.story_screen {
        StoryScreen::Line(dialogue) if in_story => Some(dialogue),
        _ => None,
    };
    let between_lines =
        in_story && !hotspots_active && matches!(ui.story_screen, StoryScreen::Blank);
    let credits = match &ui.menu {
        Some(Menu::Credits { scroll, .. }) => scroll.moves_by_itself(),
        Some(Menu::Extras {
            tab,
            credits_scroll,
            ..
        }) => {
            credits_scroll.moves_by_itself()
                && bundle.screens().is_some_and(|screens| {
                    screens_ui::extras_collections(screens).get(*tab)
                        == Some(&screens_ui::ExtraCollection::Credits)
                })
        }
        _ => false,
    };
    crate::frame_need::Timed {
        still: crate::preview::still(),
        resting: false,
        scrubbed: scrub_at().is_some(),
        typing: between_lines || line.is_some_and(|line| !line.page_fully_revealed()),
        auto: line.is_some() && (settings.auto_advance || SKIP_ACTIVE.with(|c| c.get())),
        toast: ui.toasts.is_active(),
        splash: matches!(ui.menu, Some(Menu::Splash { .. })),
        jukebox: debug_playing(ui.menu.as_ref()),
        moving: ui.fade.is_some()
            || (ui.drawer.anim > 0.0 && ui.drawer.anim < 1.0)
            || scene_transition_active()
            || bg_transition_active()
            || element_moving()
            || camera_moving()
            || pump_stalled()
            || EFFECTS.with(|cell| !cell.borrow().is_done()),
        credits,
        hint: hotspots_ui::hint_timed(),
        frames: ANIM_FRAMES_TO_COME.with(|cell| cell.replace(false)),
        work: loading
            || ui.capture_game_frame
            || ui.screenshot_flow.pending
            || ui.screenshot_flow.capturing
            || aux_thumbnails_pending()
            || ui.textures.atlases_waiting(),
    }
}

#[cfg(target_arch = "wasm32")]
fn visual_preview_context(
    preview_screen: Option<(
        crate::preview::PreviewScreen,
        Option<crate::preview::PreviewState>,
    )>,
    story_screen: &StoryScreen,
) -> (String, String) {
    match preview_screen {
        Some((screen, state)) => {
            let id = screen.id().to_string();
            let help_tab = crate::preview::help_tab();
            let splash_entry = crate::preview::splash_entry();
            let state = match screen {
                crate::preview::PreviewScreen::Game => match state {
                    Some(crate::preview::PreviewState::Choice) => "choice".to_string(),
                    Some(crate::preview::PreviewState::End) => "end".to_string(),
                    Some(crate::preview::PreviewState::NoQuicksave) => "no_quicksave".to_string(),
                    Some(crate::preview::PreviewState::EmptyBacklog) => "empty_backlog".to_string(),
                    Some(crate::preview::PreviewState::NothingToSkip) => {
                        "nothing_to_skip".to_string()
                    }
                    Some(crate::preview::PreviewState::Toast) => "toast".to_string(),
                    _ => "normal".to_string(),
                },
                crate::preview::PreviewScreen::Extras if crate::preview::credits_tab() => {
                    "credits".to_string()
                }
                crate::preview::PreviewScreen::Extras if crate::preview::achievements_tab() => {
                    "achievements".to_string()
                }
                crate::preview::PreviewScreen::Help if help_tab > 0 => {
                    format!("tab.{help_tab}")
                }
                crate::preview::PreviewScreen::Splash if splash_entry > 0 => {
                    format!("entry.{splash_entry}")
                }
                _ => id.clone(),
            };
            (id, state)
        }
        None => {
            let state = match story_screen {
                StoryScreen::Choice { .. } => "choice",
                StoryScreen::End { .. } => "end",
                _ => "normal",
            };
            ("game".to_string(), state.to_string())
        }
    }
}

// Native saves the file, the web downloads it: each build makes one of the two.
enum ScreenshotOutcome {
    #[cfg_attr(target_arch = "wasm32", allow(dead_code))]
    Saved,
    #[allow(dead_code)]
    Downloaded(String),
}

#[cfg(target_arch = "wasm32")]
mod web_screenshot {
    extern "C" {
        fn vn_screenshot_download(
            name_ptr: *const u8,
            name_len: u32,
            bytes_ptr: *const u8,
            bytes_len: u32,
        ) -> i32;
    }

    pub fn download(file_name: &str, png: &[u8]) -> Result<(), String> {
        let status = unsafe {
            vn_screenshot_download(
                file_name.as_ptr(),
                file_name.len() as u32,
                png.as_ptr(),
                png.len() as u32,
            )
        };
        if status == 0 {
            Ok(())
        } else {
            Err("the browser refused the download".into())
        }
    }
}

/// Capture the current frame (after all drawing for this frame, including
/// transitions and menus) and save it natively or download it on web.
fn capture_screenshot_file(_store: &Store) -> Result<ScreenshotOutcome, String> {
    let screen = capture_screen_image();
    let png =
        screenshot::encode_screenshot_png(screen.width as u32, screen.height as u32, screen.bytes)?;
    let file_name = screenshot::screenshot_file_name(screenshot::now_millis());
    #[cfg(not(target_arch = "wasm32"))]
    {
        _store
            .save_screenshot(&file_name, &png)
            .map_err(|error| error.to_string())?;
        Ok(ScreenshotOutcome::Saved)
    }
    #[cfg(target_arch = "wasm32")]
    {
        web_screenshot::download(&file_name, &png)?;
        Ok(ScreenshotOutcome::Downloaded(file_name))
    }
}

/// A simple centred message screen for fatal load errors (no panic).
async fn error_screen(message: &str) {
    crate::preview::report_error(message);
    #[cfg(target_arch = "wasm32")]
    unsafe {
        vn_loader_error(message.as_ptr(), message.len() as u32);
    }
    loop {
        clear_background(Color::from_rgba(20, 8, 12, 255));
        let font_size = 28;
        let lines = wrap(message, None, font_size, screen_width() - 80.0);
        let mut y = screen_height() * 0.5 - lines.len() as f32 * 20.0;
        for line in lines {
            let width = measure_text(&line, None, font_size, 1.0).width;
            draw_text(
                &line,
                (screen_width() - width) / 2.0,
                y,
                font_size as f32,
                WHITE,
            );
            y += 34.0;
        }
        next_frame().await;
    }
}

impl FontRoles {
    /// Role font for theme rendering (`TextStyle.font` overrides).
    #[allow(dead_code)] // used by the theme rendering tasks (#zrqr5sc7/#83cvqvbq)
    pub(crate) fn for_role(&self, role: vn_core::theme::FontRole) -> &Font {
        match role {
            vn_core::theme::FontRole::Dialogue => &self.dialogue,
            vn_core::theme::FontRole::Name => &self.name,
            vn_core::theme::FontRole::Ui => &self.ui,
        }
    }
}

#[derive(Clone)]
struct FontRoleSet {
    dialogue: Font,
    name: Font,
    ui: Font,
    /// Optional theme v3 faces: [role: dialogue/name/ui][style: bold/italic/bold_italic].
    faces: [[Option<Font>; 3]; 3],
}

pub(crate) struct FontRoles {
    dialogue: Font,
    name: Font,
    ui: Font,
    faces: [[Option<Font>; 3]; 3],
    base: FontRoleSet,
    choices: std::collections::BTreeMap<String, FontRoleSet>,
    /// What the theme they were loaded for asks for.
    spec: vn_core::theme::Fonts,
    /// Another number for every other set of faces: what is measured with them
    /// may be kept while it stays.
    revision: u64,
}

fn next_font_revision() -> u64 {
    static LAST: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    LAST.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
}

impl FontRoles {
    fn apply_choice(&mut self, id: Option<&str>) {
        let set = selected_choice(&self.choices, id)
            .and_then(|id| self.choices.get(id))
            .cloned()
            .unwrap_or_else(|| self.base.clone());
        self.dialogue = set.dialogue;
        self.name = set.name;
        self.ui = set.ui;
        self.faces = set.faces;
        self.revision = next_font_revision();
    }
}

impl FontRoles {
    fn resolve_rich(
        &self,
        role: vn_core::theme::FontRole,
        bold: bool,
        italic: bool,
    ) -> (&Font, bool, bool) {
        let r = match role {
            vn_core::theme::FontRole::Dialogue => 0,
            vn_core::theme::FontRole::Name => 1,
            vn_core::theme::FontRole::Ui => 2,
        };
        let base = self.for_role(role);
        if bold && italic {
            if let Some(f) = &self.faces[r][2] {
                return (f, false, false);
            }
            if let Some(f) = &self.faces[r][0] {
                return (f, false, true);
            }
            if let Some(f) = &self.faces[r][1] {
                return (f, true, false);
            }
            return (base, true, true);
        }
        if bold {
            return match &self.faces[r][0] {
                Some(f) => (f, false, italic),
                None => (base, true, italic),
            };
        }
        if italic {
            return match &self.faces[r][1] {
                Some(f) => (f, false, false),
                None => (base, false, true),
            };
        }
        (base, false, false)
    }
}

/// Load the role fonts from the theme. A font that can't be read is replaced by
/// the game's default font. A letter a font lacks comes from the default font,
/// then from the second font (`SECOND_FONT_PATH`): the same order as
/// `vn_core::letters`, which tells the artist what stays blank.
fn load_font_roles(bundle: &Bundle, theme: Option<&Theme>) -> Result<FontRoles, String> {
    let builtin = || {
        load_ttf_font_from_bytes(FONT_BYTES)
            .map_err(|error| format!("The built-in font could not be loaded: {error}"))
    };
    let asset = |path: &str| match bundle.asset(path) {
        Ok(bytes) => bytes,
        Err(error) => {
            eprintln!("bundle asset `{path}` failed to read ({error})");
            None
        }
    };
    let bundle_font = || {
        if let Some(bytes) = asset(FONT_PATH) {
            match load_ttf_font_from_bytes(&bytes) {
                Ok(font) => return Ok(font),
                Err(error) => {
                    eprintln!("bundle font `{FONT_PATH}` failed to load ({error}); using built-in");
                }
            }
        }
        builtin()
    };
    let second = asset(SECOND_FONT_PATH).and_then(|bytes| match load_ttf_font_from_bytes(&bytes) {
        Ok(font) => Some(font),
        Err(error) => {
            eprintln!("bundle font `{SECOND_FONT_PATH}` failed to load ({error})");
            None
        }
    });
    let mut game_font = bundle_font()?;
    if let Some(second) = &second {
        game_font.set_fallbacks(&[second]);
    }
    let load_own = |bytes: &[u8]| {
        load_ttf_font_from_bytes(bytes).map(|mut font| {
            let others: Vec<&Font> = std::iter::once(&game_font).chain(&second).collect();
            font.set_fallbacks(&others);
            font
        })
    };
    let load_role = |spec: Option<&vn_core::theme::FontSpec>| -> Font {
        match spec {
            Some(spec) => match asset(&spec.path) {
                Some(bytes) => match load_own(&bytes) {
                    Ok(font) => font,
                    Err(error) => {
                        eprintln!(
                            "theme font `{}` failed to load ({error}); falling back to the bundled subset",
                            spec.path
                        );
                        game_font.clone()
                    }
                },
                None => {
                    eprintln!(
                        "theme font `{}` is missing from the bundle; falling back to the bundled subset",
                        spec.path
                    );
                    game_font.clone()
                }
            },
            None => game_font.clone(),
        }
    };

    let dialogue_spec = theme.and_then(|t| t.fonts.dialogue.as_ref());
    let name_spec = theme.and_then(|t| t.fonts.name.as_ref());
    let ui_spec = theme.and_then(|t| t.fonts.ui.as_ref());
    let load_face = |face: Option<&vn_core::theme::FontFace>| -> Option<Font> {
        let face = face?;
        let bytes = asset(&face.path)?;
        match load_own(&bytes) {
            Ok(font) => Some(font),
            Err(error) => {
                eprintln!(
                    "theme font face `{}` failed to load ({error}); using faux style",
                    face.path
                );
                None
            }
        }
    };
    let faces_for = |spec: Option<&vn_core::theme::FontSpec>| -> [Option<Font>; 3] {
        match spec {
            Some(spec) => [
                load_face(spec.bold.as_ref()),
                load_face(spec.italic.as_ref()),
                load_face(spec.bold_italic.as_ref()),
            ],
            None => [None, None, None],
        }
    };
    let dialogue = load_role(dialogue_spec);
    // name/ui inherit dialogue when null.
    let name = match name_spec {
        Some(_) => load_role(name_spec),
        None => dialogue.clone(),
    };
    let ui = match ui_spec {
        Some(_) => load_role(ui_spec),
        None => dialogue.clone(),
    };
    let faces = [
        match dialogue_spec {
            Some(_) => faces_for(dialogue_spec),
            None => [None, None, None],
        },
        match name_spec {
            Some(_) => faces_for(name_spec),
            None => faces_for(dialogue_spec),
        },
        match ui_spec {
            Some(_) => faces_for(ui_spec),
            None => faces_for(dialogue_spec),
        },
    ];
    let base = FontRoleSet {
        dialogue: dialogue.clone(),
        name: name.clone(),
        ui: ui.clone(),
        faces: faces.clone(),
    };
    let mut choices = std::collections::BTreeMap::new();
    if let Some(theme) = theme {
        for choice in &theme.fonts.player_choices {
            let Some(path) = choice.path.as_deref() else {
                continue;
            };
            let Some(bytes) = asset(path) else {
                continue;
            };
            let Ok(font) = load_own(&bytes) else {
                continue;
            };
            let mut set = base.clone();
            let mut ch_roles = [false; 3];
            for role in &choice.roles {
                match role {
                    vn_core::theme::FontRole::Dialogue => ch_roles[0] = true,
                    vn_core::theme::FontRole::Name => ch_roles[1] = true,
                    vn_core::theme::FontRole::Ui => ch_roles[2] = true,
                }
            }
            if ch_roles[0] {
                set.dialogue = font.clone();
            }
            if ch_roles[1] {
                set.name = font.clone();
            }
            if ch_roles[2] {
                set.ui = font.clone();
            }
            let choice_faces = [
                Some(load_face(choice.bold.as_ref()))
                    .filter(Option::is_some)
                    .flatten(),
                Some(load_face(choice.italic.as_ref()))
                    .filter(Option::is_some)
                    .flatten(),
                Some(load_face(choice.bold_italic.as_ref()))
                    .filter(Option::is_some)
                    .flatten(),
            ];
            for (r, enabled) in ch_roles.iter().enumerate() {
                if *enabled {
                    set.faces[r] = choice_faces.clone();
                }
            }
            choices.insert(choice.id.clone(), set);
        }
    }
    Ok(FontRoles {
        dialogue,
        name,
        ui,
        faces,
        base,
        choices,
        spec: theme.map(|theme| theme.fonts.clone()).unwrap_or_default(),
        revision: next_font_revision(),
    })
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// UI state
// ---------------------------------------------------------------------------

struct Ui {
    story_screen: StoryScreen,
    /// Shown options of a still choice (a still has no pending choice).
    still_choice: crate::stage::ShownChoice,
    /// The still is shown «Как видит игрок» (`?play=1`): its hotspots take the
    /// player's input (`preview::still_input`, #hmr64dus).
    still_play: bool,
    menu: Option<Menu>,
    textures: Textures,
    /// Last hovered (section, index) for hover sounds.
    last_hover: Option<(u8, usize)>,
    toasts: crate::toast::ToastQueue,
    last_width: f32,
    last_height: f32,
    auto_wait: f64,
    /// Quick-menu Skip toggle (separate from hold-to-skip with Ctrl).
    skip_mode: bool,
    dirty_persistent: bool,
    fade: Option<Fade>,
    game_thumbnail: Option<Vec<u8>>,
    capture_game_frame: bool,
    /// Drawer quick-bar state and cached save-presence flags for availability.
    drawer: DrawerState,
    has_quick_save: bool,
    has_any_save: bool,
    /// Hide-UI (H) state and deferred screenshot capture/toast state (S).
    ui_hidden: bool,
    screenshot_flow: ScreenshotFlow,
    /// Last windowed size before entering fullscreen (restored on exit).
    windowed_size: Option<(f32, f32)>,
    /// Retired menus/textures are dropped one frame later, after the frame
    /// that queued their draw calls has been presented.
    retired_menus: crate::ui_blocks::DeferredDrop<Menu>,
    retired_textures: crate::ui_blocks::DeferredDrop<Option<Texture2D>>,
}

#[derive(Clone, Copy)]
struct Fade {
    start: f64,
    duration: f32,
    color: Color,
}

fn fade_alpha(elapsed: f32, duration: f32) -> f32 {
    if duration <= 0.0 {
        return 0.0;
    }
    (1.0 - elapsed / duration).clamp(0.0, 1.0)
}

impl Ui {
    fn new(width: f32) -> Self {
        Ui {
            story_screen: StoryScreen::Blank,
            still_choice: Default::default(),
            still_play: false,
            menu: None,
            textures: Textures::new(),
            last_hover: None,
            toasts: crate::toast::ToastQueue::new(),
            last_width: width,
            last_height: screen_height(),
            auto_wait: 0.0,
            skip_mode: false,
            dirty_persistent: false,
            fade: None,
            game_thumbnail: None,
            capture_game_frame: false,
            drawer: DrawerState::new(),
            has_quick_save: false,
            has_any_save: false,
            ui_hidden: false,
            screenshot_flow: ScreenshotFlow::default(),
            windowed_size: None,
            retired_menus: crate::ui_blocks::DeferredDrop::new(),
            retired_textures: crate::ui_blocks::DeferredDrop::new(),
        }
    }

    fn say(&mut self, message: impl Into<String>) {
        self.toasts.push_normal(message.into(), None);
    }

    fn say_achievement(&mut self, text: String, icon: Option<String>) {
        self.toasts.push_achievement(text, icon);
    }
}

// One story screen at a time; boxing the line would only add indirection.
#[allow(clippy::large_enum_variant)]
#[derive(Default)]
enum StoryScreen {
    #[default]
    Blank,
    Line(Dialogue),
    Choice {
        options: Vec<ChoiceView>,
        /// Places of the buttons drawn dimmed: answers their condition hides,
        /// on the editor's editing frame only. Empty in the game.
        hidden: Vec<usize>,
        focus: crate::choice_focus::ChoiceFocus,
        /// The line it answers, on show beside the answers where they leave
        /// room (`choices.keep_last_line`). Kept up to date by `sync_question`.
        question: Option<Box<Question>>,
    },
    End {
        stuck: Option<String>,
    },
}

/// The line a choice answers, laid out for the dialogue box.
struct Question {
    key: QuestionKey,
    dialogue: Dialogue,
}

/// Everything the layout of the question depends on.
#[derive(Clone, PartialEq)]
struct QuestionKey {
    line: BacklogLine,
    style: vn_core::theme::Dialogue,
    quick_bar: vn_core::theme::QuickBar,
    layout: UiLayout,
    text_scale: f64,
    fonts: u64,
}

impl Question {
    fn new(key: QuestionKey, fonts: &FontRoles, theme: &Theme) -> Self {
        let speaker = key.line.speaker_name.is_some();
        let display = ingame::adv_display_text(
            &key.line.text,
            speaker,
            false,
            theme.dialogue.mode,
            &theme.dialogue.adv,
        );
        let (max_width, max_lines, text_size) =
            dialogue_metrics(theme, &key.layout, speaker, key.text_scale);
        let mut dialogue = Dialogue::from_backlog(
            key.line.clone(),
            display,
            fonts,
            max_width,
            max_lines,
            text_size,
            0.0,
        );
        dialogue.keep_last_rows(max_lines);
        dialogue.waits = false;
        Question { key, dialogue }
    }
}

/// Puts the line the choice on show answers beside it, as the theme says, or
/// takes it off. The line is only laid out again when something it depends on
/// has changed.
fn sync_question(
    screen: &mut StoryScreen,
    line: impl FnOnce() -> Option<BacklogLine>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    text_scale: f64,
) {
    let StoryScreen::Choice { question, .. } = screen else {
        return;
    };
    let line = if theme.choices.keep_last_line {
        line()
    } else {
        None
    };
    let Some(line) = line else {
        *question = None;
        return;
    };
    let key = QuestionKey {
        line,
        style: theme.dialogue.clone(),
        quick_bar: theme.quick_bar.clone(),
        layout: *layout,
        text_scale,
        fonts: fonts.revision,
    };
    if question.as_ref().is_none_or(|known| known.key != key) {
        *question = Some(Box::new(Question::new(key, fonts, theme)));
    }
}

/// The line the choice on show answers: of a running story, or of a still
/// (`shown`), which stands at the choice without waiting for an answer.
fn asked_line(story: &Story, shown: &crate::stage::ShownChoice) -> Option<BacklogLine> {
    if story.state().pending.is_some() {
        return story.question_line();
    }
    let step = if shown.exit {
        None
    } else {
        Some(story.state().step.checked_sub(1)?)
    };
    story.question_line_at(&story.state().scene, step)
}

/// What the answers keep clear of while the question is on show: the box or the
/// text at the bottom, a name plate that stands out of the box, the quick menu.
fn question_areas(
    question: &Question,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> Vec<crate::layout::Area> {
    let dialogue = &question.dialogue;
    let (speaker, text_scale) = (dialogue.has_speaker(), question.key.text_scale);
    let mut areas = Vec::new();
    if theme.dialogue.mode == DialogueMode::Adv {
        let lines = dialogue.pages.get(dialogue.page).map_or(0, Vec::len);
        areas.push(AdvGeometry::new(theme, layout, speaker, text_scale).block_for_lines(lines));
    } else {
        let box_rect =
            DialogueGeometry::with_text_scale(theme, layout, speaker, text_scale).box_rect;
        areas.push(box_rect);
        if let Some(name) = &dialogue.speaker {
            areas.push(name_on_box(name, fonts, theme, layout, box_rect).1.plate);
        }
    }
    if quick_bar_in_row(theme) {
        areas.extend(quick_row(fonts, theme, layout).rects);
    }
    areas
}

/// A menu drawn over the game (or the title screen when there is no game yet).
enum Menu {
    Splash {
        index: usize,
        elapsed_ms: f64,
    },
    Title {
        selected: usize,
        has_continue: bool,
        has_load: bool,
    },
    Pause {
        selected: usize,
    },
    Help {
        tab: usize,
        back: Back,
    },
    Credits {
        scroll: crate::credits_scroll::CreditsScroll,
        back: Back,
    },
    Extras {
        tab: usize,
        page: usize,
        selected: usize,
        credits_scroll: crate::credits_scroll::CreditsScroll,
        jukebox: JukeboxState,
        durations: Vec<f64>,
        back: Back,
    },
    Save {
        selected: usize,
        slots: Vec<Option<SaveSlot>>,
        thumbs: Vec<Option<Texture2D>>,
        scroll: usize,
        page: usize,
        auto_slot: Option<SaveSlot>,
        quick_slot: Option<SaveSlot>,
        auto_thumb: Option<Texture2D>,
        quick_thumb: Option<Texture2D>,
        back: Back,
    },
    Load {
        selected: usize,
        slots: Vec<Option<SaveSlot>>,
        thumbs: Vec<Option<Texture2D>>,
        scroll: usize,
        page: usize,
        auto_slot: Option<SaveSlot>,
        quick_slot: Option<SaveSlot>,
        auto_thumb: Option<Texture2D>,
        quick_thumb: Option<Texture2D>,
        back: Back,
    },
    Backlog {
        scroll: crate::backlog::Position,
        back: Back,
    },
    Settings {
        selected: usize,
        back: Back,
        /// Slider being dragged with the mouse, if any.
        drag: Option<usize>,
    },
}

impl Menu {
    /// True when the menu is drawn over a frozen game frame (not over the
    /// title/splash, which have no game frame behind them).
    fn over_game(&self) -> bool {
        match self {
            Menu::Title { .. } | Menu::Splash { .. } => false,
            Menu::Pause { .. } | Menu::Backlog { .. } => true,
            Menu::Help { back, .. }
            | Menu::Credits { back, .. }
            | Menu::Extras { back, .. }
            | Menu::Save { back, .. }
            | Menu::Load { back, .. }
            | Menu::Settings { back, .. } => !matches!(back, Back::Title),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum SavePage {
    Auto,
    Quick,
    Manual(u32),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Back {
    /// Opened from the always-visible quick menu (or the game); closing returns
    /// straight to the game.
    Game,
    Pause,
    Title,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Destination {
    Game,
    Pause,
    Title,
}

/// Where closing a menu opened from `back` leads.
fn close_destination(back: Back) -> Destination {
    match back {
        Back::Game => Destination::Game,
        Back::Pause => Destination::Pause,
        Back::Title => Destination::Title,
    }
}

/// «Как видит игрок» keeps the still a moment of its step (#hmr64dus): a zone
/// click goes through (it only marks the zone visited there); pause, saves,
/// rollback and the quick bar's menus are the game's, not the preview's.
fn still_play_intent(intent: Intent) -> Intent {
    match intent {
        Intent::HotspotAct(index) => Intent::HotspotAct(index),
        _ => Intent::None,
    }
}

#[derive(Debug, PartialEq)]
enum Intent {
    None,
    Rollback,
    RollbackForward,
    Advance,
    Choose(usize),
    NewGame,
    Continue,
    OpenPause,
    OpenSave(Back),
    OpenLoad(Back),
    OpenBacklog(Back),
    OpenSettings(Back),
    OpenHelp(Back),
    OpenCredits(Back),
    OpenExtras(Back),
    JukeboxEnter,
    JukeboxLeave,
    JukeboxPlay(usize),
    JukeboxStop,
    JukeboxVolume(f32),
    Resume,
    GoTitle,
    Quit,
    PickSlot(usize),
    /// Say which keys choose an answer.
    HintChoice,
    PickPageSlot(SavePage, usize),
    AdjustSetting(usize, i32),
    SetSetting(usize, f32),
    ToggleSetting(usize),
    ToggleFullscreen,
    ToggleSkip,
    QuickSave,
    QuickLoad,
    CloseMenu,
    HotspotAct(usize),
}

/// The menu an editor preview shows for `screen`: sample saves, the first splash
/// entry. `None` for the game itself and for a project without splash screens.
fn preview_scroll_to_credits_entry(
    menu: &mut Menu,
    bundle: &Bundle,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    (part, entry): (usize, usize),
) {
    let Some(screens) = bundle.screens() else {
        return;
    };
    let Menu::Extras {
        tab,
        credits_scroll,
        ..
    } = menu
    else {
        return;
    };
    let collections = screens_ui::extras_collections(screens);
    let Some(credits_tab) = collections
        .iter()
        .position(|kind| *kind == screens_ui::ExtraCollection::Credits)
    else {
        return;
    };
    *tab = credits_tab;
    let content = screens_ui::extras_credits_content(screens, theme, fonts, layout);
    screens_ui::scroll_credits_to_entry(
        credits_scroll,
        &screens.credits,
        theme,
        fonts,
        layout,
        content,
        part,
        entry,
    );
}

#[allow(clippy::too_many_arguments)]
fn preview_menu(
    screen: crate::preview::PreviewScreen,
    bundle: &Bundle,
    theme: &Theme,
    story: &Story,
    credits_tab: bool,
    achievements_tab: bool,
    help_tab: usize,
    splash_entry: usize,
) -> Option<Menu> {
    use crate::preview::PreviewScreen;
    let (scene_title, line_preview) = crate::preview::sample_save_words(bundle.project());
    let sample = |index: usize| SaveSlot {
        format_version: vn_core::save::SAVE_FORMAT_VERSION,
        story_state: story.state().clone(),
        scene_title: scene_title.clone(),
        line_preview: line_preview.clone(),
        timestamp: 1_700_000_000 - index as i64 * 3600,
        thumbnail: None,
    };
    let count = manual_slot_count(theme);
    let slots = || -> Vec<Option<SaveSlot>> {
        (0..count)
            .map(|index| matches!(index, 0 | 2 | 5).then(|| sample(index)))
            .collect()
    };
    let thumbs = || -> Vec<Option<Texture2D>> { (0..count).map(|_| None).collect() };
    Some(match screen {
        PreviewScreen::Game => return None,
        PreviewScreen::Title => Menu::Title {
            selected: 0,
            has_continue: true,
            has_load: true,
        },
        PreviewScreen::Settings => Menu::Settings {
            selected: 0,
            back: Back::Title,
            drag: None,
        },
        PreviewScreen::Help => Menu::Help {
            tab: screens_ui::help_preview_tab(
                bundle.screens().map_or(0, |screens| screens.help.len()),
                help_tab,
            ),
            back: Back::Title,
        },
        PreviewScreen::Extras => Menu::Extras {
            tab: bundle.screens().map_or(0, |screens| {
                screens_ui::preview_extras_tab(
                    &screens_ui::extras_collections(screens),
                    credits_tab,
                    achievements_tab,
                )
            }),
            page: 0,
            selected: 0,
            credits_scroll: Default::default(),
            jukebox: JukeboxState::new(),
            durations: bundle
                .screens()
                .map(|screens| jukebox_durations(screens, bundle))
                .unwrap_or_default(),
            back: Back::Title,
        },
        PreviewScreen::Save => Menu::Save {
            selected: 0,
            slots: slots(),
            thumbs: thumbs(),
            scroll: 0,
            page: default_save_page(theme),
            auto_slot: Some(sample(0)),
            quick_slot: Some(sample(1)),
            auto_thumb: None,
            quick_thumb: None,
            back: Back::Title,
        },
        PreviewScreen::Load => Menu::Load {
            selected: 0,
            slots: slots(),
            thumbs: thumbs(),
            scroll: 0,
            page: default_save_page(theme),
            auto_slot: Some(sample(0)),
            quick_slot: Some(sample(1)),
            auto_thumb: None,
            quick_thumb: None,
            back: Back::Title,
        },
        PreviewScreen::Splash => {
            let state = bundle
                .screens()
                .and_then(|screens| screens_ui::splash_start_at(screens, splash_entry))?;
            Menu::Splash {
                index: state.index,
                elapsed_ms: state.elapsed_ms,
            }
        }
        PreviewScreen::Pause => Menu::Pause { selected: 0 },
        PreviewScreen::Backlog => Menu::Backlog {
            scroll: crate::backlog::Position::default(),
            back: Back::Title,
        },
    })
}

fn open_title(store: &Store) -> Menu {
    let has_manual = !store.list_slots().is_empty();
    // Continue uses the same source as latest_slot: manual 1..60 + auto + quick.
    let has_continue = store.latest_slot().is_some();
    Menu::Title {
        selected: 0,
        has_continue,
        has_load: has_manual,
    }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

#[allow(clippy::too_many_arguments)]
fn story_input(
    screen: &mut StoryScreen,
    settings: &Settings,
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
    dt: f32,
    auto_wait: &mut f64,
    skip_mode: &mut bool,
    drawer_open: bool,
    quick_context: QuickContext,
    quick_enabled: &[bool],
) -> Intent {
    if scene_transition_active() {
        if effects_instant_flag() {
            scene_transition_finish();
        } else {
            if is_key_pressed(KeyCode::F5) {
                scene_transition_finish();
                return Intent::QuickSave;
            }
            if is_key_pressed(KeyCode::F9) {
                scene_transition_finish();
                return Intent::QuickLoad;
            }
            if is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right) {
                scene_transition_finish();
                return Intent::OpenPause;
            }
            let (_, wheel) = mouse_wheel();
            if let Some(nav) = crate::player_transitions::transition_nav_action(
                is_key_pressed(KeyCode::PageUp),
                wheel,
                is_key_pressed(KeyCode::PageDown),
            ) {
                return match nav {
                    crate::player_transitions::TransitionNav::Rollback => Intent::Rollback,
                    crate::player_transitions::TransitionNav::RollbackForward => {
                        Intent::RollbackForward
                    }
                };
            }
            let confirm = is_mouse_button_pressed(MouseButton::Left)
                || is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter);
            if confirm
                && scene_transition_skippable()
                    .is_some_and(crate::player_transitions::click_finishes)
                && scene_transition_click_consumes().is_some()
            {
                camera_finish();
                effects_finish_if_active();
                return Intent::None;
            }
            if scene_transition_active() {
                return Intent::None;
            }
        }
    }
    if bg_transition_active() {
        if effects_instant_flag() {
            bg_transition_finish();
        } else {
            if is_key_pressed(KeyCode::F5) {
                bg_transition_finish();
                return Intent::QuickSave;
            }
            if is_key_pressed(KeyCode::F9) {
                bg_transition_finish();
                return Intent::QuickLoad;
            }
            if is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right) {
                bg_transition_finish();
                return Intent::OpenPause;
            }
            let (_, wheel) = mouse_wheel();
            if let Some(nav) = crate::player_transitions::transition_nav_action(
                is_key_pressed(KeyCode::PageUp),
                wheel,
                is_key_pressed(KeyCode::PageDown),
            ) {
                return match nav {
                    crate::player_transitions::TransitionNav::Rollback => Intent::Rollback,
                    crate::player_transitions::TransitionNav::RollbackForward => {
                        Intent::RollbackForward
                    }
                };
            }
            let confirm = is_mouse_button_pressed(MouseButton::Left)
                || is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter);
            if confirm
                && bg_transition_skippable().is_some_and(crate::player_transitions::click_finishes)
            {
                bg_transition_finish();
                camera_finish();
                effects_finish_if_active();
            }
            return Intent::None;
        }
    }
    if element_blocking() {
        if effects_instant_flag() {
            element_transitions_finish();
        } else {
            if is_key_pressed(KeyCode::F5) {
                element_transitions_finish();
                return Intent::QuickSave;
            }
            if is_key_pressed(KeyCode::F9) {
                element_transitions_finish();
                return Intent::QuickLoad;
            }
            if is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right) {
                element_transitions_finish();
                return Intent::OpenPause;
            }
            let (_, wheel) = mouse_wheel();
            if let Some(nav) = crate::player_transitions::transition_nav_action(
                is_key_pressed(KeyCode::PageUp),
                wheel,
                is_key_pressed(KeyCode::PageDown),
            ) {
                return match nav {
                    crate::player_transitions::TransitionNav::Rollback => Intent::Rollback,
                    crate::player_transitions::TransitionNav::RollbackForward => {
                        Intent::RollbackForward
                    }
                };
            }
            let confirm = is_mouse_button_pressed(MouseButton::Left)
                || is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter);
            if confirm && element_finish_skippable_blocking() {
                camera_finish();
                effects_finish_if_active();
            }
            return Intent::None;
        }
    }
    if is_key_pressed(KeyCode::F5) {
        return Intent::QuickSave;
    }
    if is_key_pressed(KeyCode::F9) {
        return Intent::QuickLoad;
    }
    if is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right) {
        return Intent::OpenPause;
    }

    // Rollback/rewind in game: PageUp or wheel-up one stop, PageDown or
    // wheel-down forward through unchanged redo history (else normal click).
    if !matches!(screen, StoryScreen::Blank) {
        let (_, wheel) = mouse_wheel();
        if is_key_pressed(KeyCode::PageUp) || wheel > 0.0 {
            return Intent::Rollback;
        }
        if is_key_pressed(KeyCode::PageDown) || wheel < 0.0 {
            return Intent::RollbackForward;
        }
    }

    // The inline quick bar sits inside the dialogue box; a click on an enabled
    // button acts on release and never advances the text. Disabled buttons
    // ignore hover/press/click/sounds, but presses on the strip are still
    // absorbed so the story does not advance underneath them.
    let text_scale = settings.text_scale as f64;
    if theme.quick_bar.mode == QuickMode::Inline
        && (matches!(screen, StoryScreen::Line(_))
            || question_shown(screen, fonts, theme, layout, text_scale))
    {
        let buttons = quick_buttons(theme);
        let rects = quick_menu_rects(fonts, theme, layout);
        if let Some(index) = clicked_enabled_section(&rects, quick_enabled, BTN_QUICK) {
            if let Some(button) = buttons.get(index) {
                return quick_action_intent(button.action);
            }
        }
        if quick_press_absorbed(
            is_mouse_button_pressed(MouseButton::Left),
            hovered(&rects).is_some(),
        ) {
            return Intent::None;
        }
    }

    if is_key_pressed(KeyCode::Tab)
        && ingame::tab_route(false, false, quick_context) == ingame::TabRoute::ToggleSkip
    {
        return Intent::ToggleSkip;
    }

    let confirm = is_mouse_button_pressed(MouseButton::Left)
        || is_key_pressed(KeyCode::Space)
        || is_key_pressed(KeyCode::Enter)
        || is_key_pressed(KeyCode::KpEnter);
    let ctrl = is_key_down(KeyCode::LeftControl) || is_key_down(KeyCode::RightControl);

    match screen {
        StoryScreen::Line(dialogue) => {
            let skipping = ingame::skip_should_advance(
                drawer_open,
                ctrl || *skip_mode,
                settings.skip_unread,
                dialogue.was_seen,
            );
            if skipping {
                return Intent::Advance;
            }
            if ingame::click_should_advance(drawer_open, confirm) {
                return Intent::Advance;
            }
            if ingame::auto_should_advance(
                drawer_open,
                settings.auto_advance,
                dialogue.page_fully_revealed(),
                auto_wait,
                dt as f64,
                settings.auto_delay,
            ) {
                return Intent::Advance;
            }
            Intent::None
        }
        StoryScreen::Choice {
            options,
            focus,
            question,
            ..
        } => {
            if options.is_empty() {
                return Intent::None;
            }
            let geometry = choice_geometry(
                options,
                question.as_deref(),
                fonts,
                theme,
                layout,
                settings.text_scale as f64,
            );
            let keys = crate::choice_focus::ChoiceKeys {
                up: is_key_pressed(KeyCode::Up),
                down: is_key_pressed(KeyCode::Down),
                confirm: is_key_pressed(KeyCode::Space)
                    || is_key_pressed(KeyCode::Enter)
                    || is_key_pressed(KeyCode::KpEnter),
            };
            let confirmed = focus.step(
                options.len(),
                keys,
                mouse_position_opt(),
                hovered(&geometry.rects),
            );
            // A click takes the answer under it, highlighted or not.
            match clicked(&geometry.rects).or(confirmed) {
                Some(index) => {
                    *skip_mode = skip_after_choice(*skip_mode, settings.skip_after_choices);
                    Intent::Choose(index)
                }
                None if focus.asks_for_hint(options.len(), keys) => Intent::HintChoice,
                None => Intent::None,
            }
        }
        StoryScreen::End { .. } => {
            if confirm {
                Intent::GoTitle
            } else {
                Intent::None
            }
        }
        StoryScreen::Blank => Intent::None,
    }
}

/// Ctrl-skip fast-forwards only lines the player has read already, unless the
/// settings opt into skipping unread lines too.
#[cfg(test)]
fn should_skip(ctrl_held: bool, skip_unread: bool, was_seen: bool) -> bool {
    ctrl_held && (skip_unread || was_seen)
}

#[allow(clippy::too_many_arguments)]
fn menu_input(
    menu: &mut Menu,
    backlog: &[BacklogLine],
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
    screens: Option<&vn_core::screens::Screens>,
    dt_ms: f64,
    settings: &Settings,
    unlocked: &std::collections::BTreeSet<String>,
    room: &MenuRoom,
) -> Intent {
    let chrome = chrome_drawn(menu);
    let close_clicked = chrome && chrome_close_clicked(theme, layout);
    if close_clicked {
        crate::control_sounds::note_click(crate::control_sounds::Control::CloseButton);
    }
    if chrome && chrome_side_tab_clicked(theme, layout) {
        crate::control_sounds::note_click(crate::control_sounds::Control::SideTab);
    }
    let back_pressed = is_key_pressed(KeyCode::Escape)
        || is_mouse_button_pressed(MouseButton::Right)
        || close_clicked;

    match menu {
        Menu::Title {
            selected,
            has_continue,
            has_load,
        } => {
            if back_pressed {
                return Intent::None;
            }
            let actions = title_actions(theme, *has_continue, *has_load, screens);
            if actions.is_empty() {
                return Intent::None;
            }
            // Title buttons use their own themed layout: hit-test the rects that
            // are actually drawn (not the generic centered menu list).
            *selected = (*selected).min(actions.len() - 1);
            if is_key_pressed(KeyCode::Down) {
                *selected = (*selected + 1) % actions.len();
            }
            if is_key_pressed(KeyCode::Up) {
                *selected = (*selected + actions.len() - 1) % actions.len();
            }
            let keys_lead = menu_keys_lead(arrow_pressed(), false);
            let rects = title_rects(theme, layout, actions.len(), &room.heading);
            if let Some(index) = hovered(&rects).filter(|_| !keys_lead) {
                *selected = index;
            }
            let clicked_index = clicked(&rects).or_else(|| {
                let confirm = is_key_pressed(KeyCode::Space)
                    || is_key_pressed(KeyCode::Enter)
                    || is_key_pressed(KeyCode::KpEnter);
                confirm.then_some(*selected)
            });
            match clicked_index.and_then(|index| actions.get(index).map(|(action, _)| *action)) {
                Some(TitleAction::NewGame) => Intent::NewGame,
                Some(TitleAction::Continue) => Intent::Continue,
                Some(TitleAction::Load) => Intent::OpenLoad(Back::Title),
                Some(TitleAction::Settings) => Intent::OpenSettings(Back::Title),
                Some(TitleAction::Extras) => Intent::OpenExtras(Back::Title),
                Some(TitleAction::Help) => Intent::OpenHelp(Back::Title),
                Some(TitleAction::Credits) => Intent::OpenCredits(Back::Title),
                Some(TitleAction::Quit) => Intent::Quit,
                None => Intent::None,
            }
        }
        Menu::Pause { selected } => {
            if back_pressed {
                return Intent::Resume;
            }
            let actions = pause_actions(theme, screens);
            match list_input(selected, &pause_items(theme, screens), theme, layout) {
                Intent::Choose(i) => match actions.get(i).map(|(action, _)| *action) {
                    Some(PauseAction::Resume) => Intent::Resume,
                    Some(PauseAction::Save) => Intent::OpenSave(Back::Pause),
                    Some(PauseAction::Load) => Intent::OpenLoad(Back::Pause),
                    Some(PauseAction::Backlog) => Intent::OpenBacklog(Back::Pause),
                    Some(PauseAction::Extras) => Intent::OpenExtras(Back::Pause),
                    Some(PauseAction::Help) => Intent::OpenHelp(Back::Pause),
                    Some(PauseAction::Settings) => Intent::OpenSettings(Back::Pause),
                    Some(PauseAction::Title) => Intent::GoTitle,
                    None => Intent::None,
                },
                _ => Intent::None,
            }
        }
        Menu::Splash { index, elapsed_ms } => {
            if back_pressed {
                return Intent::GoTitle;
            }
            screens_ui::splash_input(index, elapsed_ms, dt_ms, screens)
        }
        Menu::Help { tab, .. } => {
            if back_pressed {
                return Intent::CloseMenu;
            }
            screens_ui::help_input(tab, screens, theme, layout, fonts)
        }
        Menu::Credits { scroll, .. } => {
            if back_pressed {
                return Intent::CloseMenu;
            }
            screens_ui::credits_input(scroll, screens, theme, layout, fonts, settings, dt_ms)
        }
        Menu::Extras {
            tab,
            page,
            selected,
            credits_scroll,
            jukebox,
            durations,
            ..
        } => {
            if back_pressed {
                return Intent::CloseMenu;
            }
            screens_ui::extras_input(
                tab,
                page,
                selected,
                credits_scroll,
                jukebox,
                durations,
                screens,
                theme,
                layout,
                fonts,
                unlocked,
                settings,
                dt_ms,
            )
        }
        Menu::Save {
            selected,
            slots,
            thumbs: _,
            scroll,
            page,
            auto_slot,
            quick_slot,
            auto_thumb: _,
            quick_thumb: _,
            back: _,
        } => {
            if back_pressed {
                return Intent::CloseMenu;
            }
            if theme.save_slots.pages.enabled {
                return slot_pages_input(
                    page,
                    selected,
                    slots,
                    auto_slot.as_ref(),
                    quick_slot.as_ref(),
                    false,
                    theme,
                    layout,
                );
            }
            match slot_menu_input(selected, scroll, slots, false, theme, layout, room) {
                Intent::Choose(i) => Intent::PickSlot(i + 1),
                Intent::CloseMenu => Intent::CloseMenu,
                _ => Intent::None,
            }
        }
        Menu::Load {
            selected,
            slots,
            thumbs: _,
            scroll,
            page,
            auto_slot,
            quick_slot,
            auto_thumb: _,
            quick_thumb: _,
            back: _,
        } => {
            if back_pressed {
                return Intent::CloseMenu;
            }
            if theme.save_slots.pages.enabled {
                return slot_pages_input(
                    page,
                    selected,
                    slots,
                    auto_slot.as_ref(),
                    quick_slot.as_ref(),
                    true,
                    theme,
                    layout,
                );
            }
            match slot_menu_input(selected, scroll, slots, true, theme, layout, room) {
                Intent::Choose(i) if slots.get(i).is_some_and(Option::is_some) => {
                    Intent::PickSlot(i + 1)
                }
                Intent::CloseMenu => Intent::CloseMenu,
                _ => Intent::None,
            }
        }
        Menu::Backlog { scroll, back: _ } => {
            if back_pressed
                || is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter)
            {
                return Intent::CloseMenu;
            }
            let mut steps = 0;
            if is_key_pressed(KeyCode::Up) {
                steps -= 1;
            }
            if is_key_pressed(KeyCode::Down) {
                steps += 1;
            }
            let (_, wheel) = mouse_wheel();
            if wheel.abs() > 0.0 {
                steps -= wheel as i32;
            }
            let mut pages = Vec::new();
            if is_key_pressed(KeyCode::PageUp) {
                pages.push(false);
            }
            if is_key_pressed(KeyCode::PageDown) {
                pages.push(true);
            }
            if steps != 0 || !pages.is_empty() {
                let story_layout = layout.scaled(settings.text_scale);
                let mut window = backlog_window(backlog, theme, fonts, layout, &story_layout);
                *scroll = window.scroll(*scroll, steps);
                for down in pages {
                    *scroll = window.page(*scroll, down);
                }
            }
            Intent::None
        }
        Menu::Settings { selected, drag, .. } => {
            if back_pressed {
                return Intent::CloseMenu;
            }
            let (tabs, _, _) = crate::options::resolve_layout(theme);
            let tab_count = tabs.len();
            let mut tab = settings_tab_index(tab_count);
            let geom = crate::options::options_geometry(theme, layout, tab);
            let tab_rects: Vec<Rect> = geom.tabs.iter().map(|t| to_mq_rect(t.rect)).collect();
            let switch_tab = |delta: i32, tab: &mut usize| {
                if tab_count > 0 {
                    *tab = ((*tab as i32 + delta).rem_euclid(tab_count as i32)) as usize;
                    SETTINGS_TAB.with(|c| c.set(*tab));
                }
            };
            if is_key_pressed(KeyCode::Tab) {
                let backward = is_key_down(KeyCode::LeftShift) || is_key_down(KeyCode::RightShift);
                switch_tab(if backward { -1 } else { 1 }, &mut tab);
                if tab_count > 1 {
                    crate::control_sounds::note_click(crate::control_sounds::Control::OptionsTab);
                }
                return Intent::None;
            }
            if let Some(index) = clicked_section(&tab_rects, BTN_TABS) {
                crate::control_sounds::note_click(crate::control_sounds::Control::OptionsTab);
                SETTINGS_TAB.with(|c| c.set(index));
                *selected = crate::options::focus_rows(&geom)
                    .first()
                    .copied()
                    .unwrap_or(0);
                return Intent::None;
            }
            let rows = crate::options::focus_rows(&geom);
            if !rows.contains(selected) {
                if let Some(first) = rows.first() {
                    *selected = *first;
                }
            }
            if is_key_pressed(KeyCode::Down) && !rows.is_empty() {
                let pos = rows.iter().position(|r| *r == *selected).unwrap_or(0);
                *selected = rows[(pos + 1) % rows.len()];
            }
            if is_key_pressed(KeyCode::Up) && !rows.is_empty() {
                let pos = rows.iter().position(|r| *r == *selected).unwrap_or(0);
                *selected = rows[(pos + rows.len() - 1) % rows.len()];
            }
            let (mx, my) = mouse_position();
            let hovered_row = crate::options::hit_row(&geom, mx, my);
            let keys_lead = menu_keys_lead(arrow_pressed(), false);
            if let Some(index) = hovered_row.filter(|_| !keys_lead) {
                *selected = index;
            }
            // Shared button automaton: toggles/selectors/Back arm on press and
            // activate on release over the same row; sliders stay on press.
            let clicked_row = clicked_target(
                BTN_MAIN,
                hovered_row.filter(|index| setting_spec(*index).is_none()),
            );
            let row_rect = |index: usize| -> Option<Rect> {
                geom.groups
                    .iter()
                    .flat_map(|g| g.rows.iter())
                    .find(|r| r.setting.index == index)
                    .map(|r| to_mq_rect(r.rect))
            };
            let track_rect = |_index: usize, rect: Rect| -> Rect {
                let row_area = area_of_rect(rect);
                to_mq_rect(
                    crate::ui_blocks::slider_geometry(row_area, &theme.menus.slider, 0.0, layout)
                        .track,
                )
            };
            if is_mouse_button_pressed(MouseButton::Left) {
                if let Some(index) = hovered_row {
                    if let Some(rect) = row_rect(index) {
                        if let Some(spec) = setting_spec(index) {
                            *drag = Some(index);
                            let track = track_rect(index, rect);
                            return Intent::SetSetting(index, spec.value_at_x(mx, track));
                        }
                    }
                }
            }
            if let Some(index) = clicked_row {
                if index == crate::options::BACK_INDEX {
                    return Intent::CloseMenu;
                }
                return Intent::ToggleSetting(index);
            }
            if let Some(index) = *drag {
                if is_mouse_button_down(MouseButton::Left) {
                    if let (Some(spec), Some(rect)) = (setting_spec(index), row_rect(index)) {
                        let track = track_rect(index, rect);
                        return Intent::SetSetting(index, spec.value_at_x(mx, track));
                    }
                } else {
                    *drag = None;
                }
            }
            let (_, wheel) = mouse_wheel();
            if wheel.abs() > 0.0 {
                if let Some(index) = crate::options::hit_row(&geom, mx, my) {
                    if setting_spec(index).is_some() {
                        return Intent::AdjustSetting(index, if wheel > 0.0 { 1 } else { -1 });
                    }
                }
            }
            let mut direction = 0;
            if is_key_pressed(KeyCode::Right) || is_key_pressed(KeyCode::D) {
                direction = 1;
            }
            if is_key_pressed(KeyCode::Left) || is_key_pressed(KeyCode::A) {
                direction = -1;
            }
            if direction != 0 {
                if setting_spec(*selected).is_some() {
                    return Intent::AdjustSetting(*selected, direction);
                }
                switch_tab(direction, &mut tab);
                let new_geom = crate::options::options_geometry(theme, layout, tab);
                if let Some(first) = crate::options::focus_rows(&new_geom).first() {
                    *selected = *first;
                }
            }
            if is_key_pressed(KeyCode::Enter) || is_key_pressed(KeyCode::Space) {
                if *selected == crate::options::BACK_INDEX {
                    return Intent::CloseMenu;
                }
                if setting_spec(*selected).is_none() {
                    return Intent::ToggleSetting(*selected);
                }
            }
            Intent::None
        }
    }
}

/// The visible title-screen actions in theme order, with resolved labels.
pub(crate) fn title_actions(
    theme: &Theme,
    has_continue: bool,
    has_load: bool,
    screens: Option<&vn_core::screens::Screens>,
) -> Vec<(TitleAction, String)> {
    let mut actions = Vec::new();
    for button in &theme.title.buttons {
        if !button.show {
            continue;
        }
        match button.action {
            TitleAction::Continue if !has_continue => continue,
            TitleAction::Load if !has_load => continue,
            TitleAction::Quit if cfg!(target_arch = "wasm32") => continue,
            TitleAction::Extras if !screens_ui::extras_available(screens) => continue,
            TitleAction::Help if !screens_ui::help_available(screens) => continue,
            TitleAction::Credits if !screens_ui::credits_available(screens) => continue,
            _ => {}
        }
        let label = button.label.clone().unwrap_or_else(|| {
            let strings = &theme.strings.menu;
            match button.action {
                TitleAction::NewGame => strings.new_game.clone(),
                TitleAction::Continue => strings.r#continue.clone(),
                TitleAction::Load => strings.load.clone(),
                TitleAction::Settings => strings.settings.clone(),
                TitleAction::Extras => strings.extras.clone(),
                TitleAction::Help => strings.help.clone(),
                TitleAction::Credits => strings.credits.clone(),
                TitleAction::Quit => strings.quit.clone(),
            }
        });
        actions.push((button.action, label));
    }
    actions
}

/// Smallest gap, button and label of a title stack squeezed under the heading,
/// and its margins, in reference pixels (agreed with @designer, #d6kzudmv).
const MENU_MIN_GAP: f64 = 6.0;
const TITLE_MIN_ITEM_H: f64 = 36.0;
const TITLE_LEAST_ITEM_H: f64 = 24.0;
const TITLE_MIN_TEXT: f64 = 14.0;
pub(crate) const MENU_TEXT_MARGIN: f64 = 8.0;
pub(crate) const MENU_SCREEN_MARGIN: f64 = 12.0;

/// The heading on the title screen now, measured with the fonts and the logo
/// `draw_title` draws it with.
fn drawn_title_heading(
    project_title: &str,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) -> TitleHeading {
    let logo_dims = theme
        .title
        .logo
        .as_deref()
        .and_then(|logo| textures.get(bundle, logo))
        .map(|texture| (texture.width(), texture.height()));
    let measure = |kind: crate::visual_query::TitleText, text: &str| {
        measure_title_text(kind, text, fonts, theme, layout)
    };
    crate::visual_query::title_heading(theme, project_title, layout, logo_dims, Some(&measure))
}

/// A title text's metrics in the font and size `draw_title` writes it with.
fn measure_title_text(
    kind: crate::visual_query::TitleText,
    text: &str,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> NameMetrics {
    let style = match kind {
        crate::visual_query::TitleText::Title => &theme.title.title_text,
        crate::visual_query::TitleText::Subtitle => &theme.title.subtitle_text,
        crate::visual_query::TitleText::Version => &theme.title.version_label.style,
        crate::visual_query::TitleText::MenuHeading => &theme.menus.heading,
        crate::visual_query::TitleText::MenuHint => &theme.menus.hint,
    };
    let font = style_font(fonts, style.font, vn_core::theme::FontRole::Ui);
    measure_name_text(font, layout.font_size(style.size), text)
}

/// The room of the slot list, measured with the fonts its texts are drawn with.
fn drawn_slots_room(load: bool, fonts: &FontRoles, theme: &Theme, layout: &UiLayout) -> MenuRoom {
    let measure = |kind: crate::visual_query::TitleText, text: &str| {
        measure_title_text(kind, text, fonts, theme, layout)
    };
    crate::visual_query::slots_room(theme, layout, load, Some(&measure))
}

/// The title buttons: where the theme puts them, or clear of the heading and on
/// the screen when that place is not (`title_stack`). Drawing, hit-test, focus
/// and the editor's frames all use these.
pub(crate) fn title_rects(
    theme: &Theme,
    layout: &UiLayout,
    count: usize,
    heading: &TitleHeading,
) -> Vec<Rect> {
    let mut rects = themed_title_rects(theme, layout, count);
    let (Some(first), Some(last)) = (rects.first().copied(), rects.last().copied()) else {
        return rects;
    };
    let vertical = matches!(theme.title.button_layout, LayoutDirection::Vertical);
    let stack = Stack {
        x: first.x,
        y: first.y,
        w: last.x + last.w - first.x,
        count: if vertical { count } else { 1 },
        item_h: first.h,
        gap: layout.h(theme.title.button_gap),
    };
    let limits = StackLimits {
        heading_margin: layout.h(MENU_TEXT_MARGIN),
        screen_margin: layout.h(MENU_SCREEN_MARGIN),
        min_gap: layout.h(MENU_MIN_GAP),
        min_item_h: layout.h(TITLE_MIN_ITEM_H),
        least_item_h: layout.h(TITLE_LEAST_ITEM_H),
    };
    let fitted = clear_of_heading(stack, heading, layout.area, limits);
    if fitted != stack {
        for (index, rect) in rects.iter_mut().enumerate() {
            let below = if vertical { index as f32 } else { 0.0 };
            rect.y = fitted.y + below * (fitted.item_h + fitted.gap);
            rect.h = fitted.item_h;
        }
    }
    rects
}

/// The title buttons where the theme puts them.
fn themed_title_rects(theme: &Theme, layout: &UiLayout, count: usize) -> Vec<Rect> {
    let area = layout.area;
    let h = layout.h(MENU_ITEM_H as f64);
    let gap = layout.h(theme.title.button_gap);
    let center_x = area.x + area.w * theme.title.button_position.x as f32;
    let center_y = area.y + area.h * theme.title.button_position.y as f32;
    let vertical = matches!(theme.title.button_layout, LayoutDirection::Vertical);
    if count == 0 {
        return Vec::new();
    }
    let mut rects = Vec::with_capacity(count);
    let native_cap = matches!(theme.screen.scaling, vn_core::theme::Scaling::Native);
    if vertical {
        let cap = if native_cap {
            area.w * 0.7
        } else {
            area.w * 0.92
        };
        let w = layout.w(theme.title.button_width).min(cap);
        let total = count as f32 * h + (count - 1) as f32 * gap;
        let x = center_x - w / 2.0;
        let mut y = center_y - total / 2.0;
        for _ in 0..count {
            rects.push(Rect { x, y, w, h });
            y += h + gap;
        }
    } else {
        let gap_total = (count - 1) as f32 * gap;
        let mut w = layout.w(theme.title.button_width);
        if native_cap {
            w = w.min(area.w * 0.7);
        }
        if w * count as f32 + gap_total > area.w * 0.92 {
            w = ((area.w * 0.92 - gap_total) / count as f32).max(1.0);
        }
        let total = count as f32 * w + gap_total;
        let mut x = center_x - total / 2.0;
        let y = center_y - h / 2.0;
        for _ in 0..count {
            rects.push(Rect { x, y, w, h });
            x += w + gap;
        }
    }
    rects
}

fn jukebox_durations(screens: &vn_core::screens::Screens, bundle: &Bundle) -> Vec<f64> {
    screens
        .jukebox
        .tracks
        .iter()
        .map(|track| {
            let extension = crate::audio::extension(&track.asset);
            bundle
                .asset(&track.asset)
                .ok()
                .flatten()
                .and_then(|bytes| jukebox::audio_duration_ms(&bytes, extension.as_deref()))
                .filter(|duration| duration.is_finite() && *duration > 0.0)
                .unwrap_or(jukebox::DEFAULT_TRACK_DURATION_MS)
        })
        .collect()
}

fn start_title_music(theme: &Theme, audio: &mut Audio, volume: f32) {
    if let Some(music) = theme.title.music.as_deref() {
        audio.set_music(Some(music), true, volume);
    } else {
        audio.stop_music();
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum PauseAction {
    Resume,
    Save,
    Load,
    Backlog,
    Extras,
    Help,
    Settings,
    Title,
}

fn pause_actions(
    theme: &Theme,
    screens: Option<&vn_core::screens::Screens>,
) -> Vec<(PauseAction, String)> {
    let strings = &theme.strings.menu;
    let mut out = vec![
        (PauseAction::Resume, strings.resume.clone()),
        (PauseAction::Save, strings.save.clone()),
        (PauseAction::Load, strings.load.clone()),
        (PauseAction::Backlog, strings.backlog.clone()),
    ];
    if screens_ui::extras_available(screens) {
        out.push((PauseAction::Extras, strings.extras.clone()));
    }
    if screens_ui::help_available(screens) {
        out.push((PauseAction::Help, strings.help.clone()));
    }
    out.push((PauseAction::Settings, strings.settings.clone()));
    out.push((PauseAction::Title, strings.title.clone()));
    out
}

fn pause_items(theme: &Theme, screens: Option<&vn_core::screens::Screens>) -> Vec<(String, bool)> {
    pause_actions(theme, screens)
        .into_iter()
        .map(|(_, label)| (label, true))
        .collect()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum AutoSaveTrigger {
    SceneChange,
    Choice,
}

thread_local! {
    static AUTO_SAVE_ERROR: RefCell<Option<String>> = const { RefCell::new(None) };
    static AUTO_SAVE_WROTE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn take_auto_save_wrote() -> bool {
    AUTO_SAVE_WROTE.with(|cell| cell.replace(false))
}

/// Whether an auto-save is due at this point: on a scene-change event and
/// after a choice (never in preview still frames).
fn auto_save_due(trigger: AutoSaveTrigger, event: Option<&Event>) -> bool {
    if crate::preview::still() {
        return false;
    }
    match trigger {
        AutoSaveTrigger::SceneChange => {
            event.is_some_and(|event| matches!(event, Event::SceneChange { .. }))
        }
        AutoSaveTrigger::Choice => true,
    }
}

/// Auto-save the current story state into the separate auto key (never touches
/// manual or quick slots). Failures (e.g. web quota) are remembered so the
/// main loop can show the existing error toast; returns whether a save ran.
fn run_auto_save(
    trigger: AutoSaveTrigger,
    event: Option<&Event>,
    story: &Story,
    store: &Store,
    want_thumbnail: bool,
) -> bool {
    if !auto_save_due(trigger, event) {
        return false;
    }
    let slot = story.to_save(storage::now_seconds());
    match store.save_auto(&slot) {
        Ok(()) => {
            if want_thumbnail {
                queue_aux_thumbnail(AuxThumbTarget::Auto);
            }
            AUTO_SAVE_WROTE.with(|cell| cell.set(true));
            true
        }
        Err(error) => {
            AUTO_SAVE_ERROR.with(|cell| *cell.borrow_mut() = Some(error.to_string()));
            false
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum AuxThumbTarget {
    Auto,
    Quick,
}

thread_local! {
    static AUX_THUMB_QUEUE: RefCell<Vec<AuxThumbTarget>> = const { RefCell::new(Vec::new()) };
}

/// Queue a deferred thumbnail capture for an auto/quick slot. The frame is
/// captured after the next draw with menus/toasts hidden (same safe path as
/// manual saves), never during input/update or after swap.
fn queue_aux_thumbnail(target: AuxThumbTarget) {
    AUX_THUMB_QUEUE.with(|cell| {
        let mut queue = cell.borrow_mut();
        if !queue.contains(&target) {
            queue.push(target);
        }
    });
}

fn take_aux_thumbnails() -> Vec<AuxThumbTarget> {
    AUX_THUMB_QUEUE.with(|cell| std::mem::take(&mut *cell.borrow_mut()))
}

fn aux_thumbnails_pending() -> bool {
    AUX_THUMB_QUEUE.with(|cell| !cell.borrow().is_empty())
}

/// Loading a save (F9 / Load / Continue) clears any pending auto/quick
/// thumbnail capture so the next frame never captures the loaded state.
fn clear_aux_thumbnails() {
    AUX_THUMB_QUEUE.with(|cell| cell.borrow_mut().clear());
    QUICK_SAVED_TOAST_PENDING.with(|cell| cell.set(false));
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct AuxCaptureDecision {
    /// Capture the deferred auto/quick thumbnail on this frame.
    capture: bool,
    /// On a capture frame the menu and toasts are hidden (like manual saves).
    hide_ui: bool,
}

/// Pure decision: capture a pending aux thumbnail only when no scene/background
/// transition is running and skip is not active; the capture frame hides UI.
fn aux_thumbnail_capture_decision(
    pending: bool,
    transition_active: bool,
    skip_active: bool,
) -> AuxCaptureDecision {
    let capture = pending && !transition_active && !skip_active;
    AuxCaptureDecision {
        capture,
        hide_ui: capture,
    }
}

thread_local! {
    static QUICK_SAVED_TOAST_PENDING: std::cell::Cell<bool> =
        const { std::cell::Cell::new(false) };
}

/// Store (or clear on failure/None) one deferred aux thumbnail. On error the
/// stale thumbnail is cleared and the error is returned for the toast.
fn store_aux_thumbnail(
    target: AuxThumbTarget,
    thumbnail: Option<&[u8]>,
    store: &Store,
) -> Result<(), storage::StoreError> {
    let result = match (target, thumbnail) {
        (AuxThumbTarget::Auto, Some(bytes)) => store.save_auto_thumbnail(bytes),
        (AuxThumbTarget::Auto, None) => {
            store.clear_auto_thumbnail();
            Ok(())
        }
        (AuxThumbTarget::Quick, Some(bytes)) => store.save_quick_thumbnail(bytes),
        (AuxThumbTarget::Quick, None) => {
            store.clear_quick_thumbnail();
            Ok(())
        }
    };
    if result.is_err() {
        match target {
            AuxThumbTarget::Auto => store.clear_auto_thumbnail(),
            AuxThumbTarget::Quick => store.clear_quick_thumbnail(),
        }
    }
    result
}

fn take_auto_save_error() -> Option<String> {
    AUTO_SAVE_ERROR.with(|cell| cell.borrow_mut().take())
}

/// Pages in the save/load screen: A (auto), Q (quick) and 1..manual_pages,
/// ordered by `save_slots.pages.include`.
pub(crate) fn save_pages(theme: &Theme) -> Vec<SavePage> {
    let pages = &theme.save_slots.pages;
    if !pages.enabled {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut seen_auto = false;
    let mut seen_quick = false;
    let mut seen_manual = false;
    for kind in &pages.include {
        match kind.as_str() {
            "auto" if !seen_auto => {
                seen_auto = true;
                out.push(SavePage::Auto);
            }
            "quick" if !seen_quick => {
                seen_quick = true;
                out.push(SavePage::Quick);
            }
            "manual" if !seen_manual => {
                seen_manual = true;
                let count = pages.manual_pages.clamp(1, 10);
                for page in 1..=count {
                    out.push(SavePage::Manual(page));
                }
            }
            _ => {}
        }
    }
    if out.is_empty() {
        out.push(SavePage::Auto);
        out.push(SavePage::Quick);
        let count = pages.manual_pages.clamp(1, 10);
        for page in 1..=count {
            out.push(SavePage::Manual(page));
        }
    }
    out
}

/// Slots per manual page: `columns × rows` from the theme save grid.
fn save_per_page(theme: &Theme) -> usize {
    theme.save_slots.columns.clamp(1, 3) as usize * theme.save_slots.rows.clamp(1, 6) as usize
}

/// Size of the manual slot vector used by the save/load menu.
pub(crate) fn manual_slot_count(theme: &Theme) -> usize {
    if theme.save_slots.pages.enabled {
        (save_per_page(theme) * theme.save_slots.pages.manual_pages.clamp(1, 10) as usize)
            .min(storage::MAX_MANUAL_SLOTS)
    } else {
        SLOT_COUNT
    }
}

pub(crate) fn page_slot_count(theme: &Theme, page: SavePage) -> usize {
    match page {
        SavePage::Auto | SavePage::Quick => 1,
        SavePage::Manual(_) => save_per_page(theme),
    }
}

/// Fixed manual slot number (1..=60) for a manual page/local cell, or None if
/// the page overflows the 60-slot cap.
fn page_slot_number(theme: &Theme, page: SavePage, local: usize) -> Option<usize> {
    match page {
        SavePage::Manual(manual_page) => {
            storage::manual_slot_index(manual_page as usize, local + 1, save_per_page(theme))
        }
        SavePage::Auto | SavePage::Quick => None,
    }
}

fn page_slot_at<'a>(
    page: SavePage,
    local: usize,
    slots: &'a [Option<SaveSlot>],
    auto_slot: Option<&'a SaveSlot>,
    quick_slot: Option<&'a SaveSlot>,
    theme: &Theme,
) -> Option<&'a SaveSlot> {
    match page {
        SavePage::Auto => auto_slot,
        SavePage::Quick => quick_slot,
        SavePage::Manual(_) => {
            let number = page_slot_number(theme, page, local)?;
            slots.get(number - 1).and_then(Option::as_ref)
        }
    }
}

fn page_slot_thumb<'a>(
    page: SavePage,
    local: usize,
    thumbs: &'a [Option<Texture2D>],
    theme: &Theme,
) -> Option<&'a Texture2D> {
    let number = page_slot_number(theme, page, local)?;
    thumbs.get(number - 1).and_then(Option::as_ref)
}

/// Whether saving is allowed on a page: A (auto) is load-only.
fn page_save_allowed(page: SavePage) -> bool {
    !matches!(page, SavePage::Auto)
}

/// Whether a page cell can be activated: A is load-only (saving refused), and
/// Load requires an existing save in that cell.
fn page_slot_enabled(
    load: bool,
    page: SavePage,
    present: bool,
    theme: &Theme,
    local: usize,
) -> bool {
    let valid = match page {
        SavePage::Auto | SavePage::Quick => true,
        SavePage::Manual(_) => page_slot_number(theme, page, local).is_some(),
    };
    if !valid {
        return false;
    }
    if load {
        present
    } else {
        page_save_allowed(page)
    }
}

pub(crate) fn default_save_page(theme: &Theme) -> usize {
    let pages = save_pages(theme);
    pages
        .iter()
        .position(|page| matches!(page, SavePage::Manual(1)))
        .or_else(|| {
            pages
                .iter()
                .position(|page| matches!(page, SavePage::Quick))
        })
        .unwrap_or(0)
}

fn save_page_label(page: SavePage) -> String {
    match page {
        SavePage::Auto => "A".into(),
        SavePage::Quick => "Q".into(),
        SavePage::Manual(number) => number.to_string(),
    }
}

/// A list row shares its width between the title and the line, so a long title
/// leaves some of it to the line. A card's title has a line of its own.
const LIST_TITLE_CHARS: usize = 28;

fn slot_items(slots: &[Option<SaveSlot>], load: bool, theme: &Theme) -> Vec<(String, bool)> {
    slots
        .iter()
        .enumerate()
        .map(|(i, slot)| match slot {
            Some(slot) => (
                format!(
                    "{}. {} — {} ({})",
                    i + 1,
                    clip(&slot.scene_title, LIST_TITLE_CHARS),
                    clip(
                        &crate::display_text(slot.line_preview.as_deref().unwrap_or("")),
                        36
                    ),
                    storage::format_timestamp(slot.timestamp),
                ),
                true,
            ),
            None => (
                format!("{}. {}", i + 1, theme.strings.menu.empty_slot),
                !load,
            ),
        })
        .collect()
}

/// Shared list navigation: Up/Down, mouse hover and click. Returns
/// `Intent::Choose(index)` on a confirmed enabled item.
fn list_input(
    selected: &mut usize,
    items: &[(String, bool)],
    theme: &Theme,
    layout: &UiLayout,
) -> Intent {
    if items.is_empty() {
        return Intent::None;
    }
    let enabled_flags: Vec<bool> = items.iter().map(|(_, enabled)| *enabled).collect();
    if is_key_pressed(KeyCode::Down) {
        if let Some(next) = crate::ui_blocks::focus_next(&enabled_flags, *selected, true) {
            *selected = next;
        }
    }
    if is_key_pressed(KeyCode::Up) {
        if let Some(next) = crate::ui_blocks::focus_next(&enabled_flags, *selected, false) {
            *selected = next;
        }
    }
    let keys_lead = menu_keys_lead(arrow_pressed(), false);
    let rects = pause_menu_rects(theme, layout, items.len());
    if let Some(index) = hovered(&rects).filter(|_| !keys_lead) {
        if items.get(index).is_some_and(|(_, enabled)| *enabled) {
            *selected = index;
        }
    }
    if let Some(index) = clicked(&rects) {
        if items.get(index).is_some_and(|(_, enabled)| *enabled) {
            return Intent::Choose(index);
        }
    }
    let confirm = is_key_pressed(KeyCode::Space)
        || is_key_pressed(KeyCode::Enter)
        || is_key_pressed(KeyCode::KpEnter);
    if confirm && items.get(*selected).is_some_and(|(_, enabled)| *enabled) {
        return Intent::Choose(*selected);
    }
    Intent::None
}

thread_local! {
    /// A menu was last moved over with keys: a pointer that only rests on it
    /// must not take the selection back.
    static MENU_KEYS_LEAD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Whether the keys lead the selection now. `keys`: pressed in this frame.
/// `scrolled`: the wheel moved the list, which is the pointer's doing.
fn menu_keys_lead(keys: bool, scrolled: bool) -> bool {
    let held = is_mouse_button_down(MouseButton::Left)
        || is_mouse_button_released(MouseButton::Left)
        || is_mouse_button_pressed(MouseButton::Left);
    let pointer = held || scrolled || mouse_delta_position() != Vec2::ZERO;
    MENU_KEYS_LEAD.with(|lead| {
        lead.set(crate::ui_blocks::keys_lead(lead.get(), keys, pointer));
        lead.get()
    })
}

fn arrow_pressed() -> bool {
    is_key_pressed(KeyCode::Down) || is_key_pressed(KeyCode::Up)
}

/// Save and load without pages: keys, wheel, hover and click over the slots
/// `slot_rects` puts on the screen. `selected`/`scroll` are absolute indices.
fn slot_menu_input(
    selected: &mut usize,
    scroll: &mut usize,
    slots: &[Option<SaveSlot>],
    load: bool,
    theme: &Theme,
    layout: &UiLayout,
    room: &MenuRoom,
) -> Intent {
    let count = slots.len();
    if count == 0 {
        *selected = 0;
        *scroll = 0;
        return Intent::None;
    }
    let enabled: Vec<bool> = slots.iter().map(|slot| !load || slot.is_some()).collect();
    let grid = theme.save_slots.layout == SaveLayout::Grid;
    let columns = if grid { slot_grid_columns(theme) } else { 1 };
    let rects = slot_rects(theme, layout, count, room);

    let back = slots_back_rect(theme, layout);
    let step_keys = grid.then_some(columns);
    let past_edge = back.and_then(|_| slot_back_step(*selected, &enabled, step_keys));
    if let Some(to) = past_edge {
        *selected = to;
    }
    let focus = match past_edge {
        Some(crate::slot_list::BACK) => None,
        Some(slot) => Some(slot),
        None if *selected == crate::slot_list::BACK => None,
        None => slot_key_focus(*selected, &enabled, step_keys),
    };
    // A click means the slot that is seen: no scrolling under a held button.
    let held = is_mouse_button_down(MouseButton::Left)
        || is_mouse_button_released(MouseButton::Left)
        || is_mouse_button_pressed(MouseButton::Left);
    let wheel = if held { 0.0 } else { mouse_wheel().1 };
    let wheel = if wheel == 0.0 {
        0
    } else {
        -(wheel.signum() as i32) * columns as i32
    };
    let keys_lead = menu_keys_lead(focus.is_some() || past_edge.is_some(), wheel != 0);
    let over_back = back.is_some_and(|back| hovered(&[back]).is_some());
    let over_slot = hovered(&rects).filter(|_| !over_back);
    if over_back && !keys_lead {
        *selected = crate::slot_list::BACK;
    }
    let on_back = *selected == crate::slot_list::BACK;
    let at = crate::slot_list::Position {
        selected: if on_back { *scroll } else { *selected },
        scroll: *scroll,
    };
    let input = SlotInput {
        focus,
        wheel,
        hovered: over_slot.filter(|_| !keys_lead),
    };
    let now = crate::slot_list::step(at, input, rects.len(), &enabled);
    if !on_back || input.hovered.is_some() {
        *selected = now.selected;
    }
    *scroll = now.scroll;

    // The button comes after the places of the slots.
    let target = if over_back {
        Some(rects.len())
    } else {
        over_slot
    };
    if let Some(local) = clicked_target(BTN_MAIN, target) {
        if local == rects.len() {
            return Intent::CloseMenu;
        }
        let index = *scroll + local;
        if enabled.get(index).copied().unwrap_or(false) {
            return Intent::Choose(index);
        }
    }
    let confirm = is_key_pressed(KeyCode::Space)
        || is_key_pressed(KeyCode::Enter)
        || is_key_pressed(KeyCode::KpEnter);
    if confirm && *selected == crate::slot_list::BACK {
        return Intent::CloseMenu;
    }
    if confirm && enabled.get(*selected).copied().unwrap_or(false) {
        if !crate::slot_list::in_view(*selected, *scroll, rects.len()) {
            // Never a slot the player can't see: show it first.
            *scroll = crate::slot_list::into_view(*selected, *scroll, rects.len());
            return Intent::None;
        }
        return Intent::Choose(*selected);
    }
    Intent::None
}

fn over_slots_back(theme: &Theme, layout: &UiLayout) -> bool {
    slots_back_rect(theme, layout).is_some_and(|back| hovered(&[back]).is_some())
}

/// The Back button of the save and load screens, when the theme has one.
fn slots_back_rect(theme: &Theme, layout: &UiLayout) -> Option<Rect> {
    crate::visual_query::slots_back_area(theme, layout).map(to_mq_rect)
}

/// `slot_list::back_step` with the keys pressed now.
fn slot_back_step(selected: usize, enabled: &[bool], columns: Option<usize>) -> Option<usize> {
    let (down, up) = (is_key_pressed(KeyCode::Down), is_key_pressed(KeyCode::Up));
    crate::slot_list::back_step(selected, enabled, columns, down, up)
}

fn draw_slots_back(
    selected: usize,
    pressed: bool,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let Some(back) = slots_back_rect(theme, layout) else {
        return;
    };
    let state = if pressed {
        ButtonState::Pressed
    } else if selected == crate::slot_list::BACK {
        ButtonState::Hover
    } else {
        ButtonState::Normal
    };
    draw_button(
        back,
        &theme.strings.menu.back,
        &theme.menus.button,
        state,
        true,
        fonts,
        vn_core::theme::FontRole::Ui,
        layout,
        bundle,
        textures,
    );
}

/// Where the arrow keys pressed now move the selection. `columns` in a grid.
fn slot_key_focus(selected: usize, enabled: &[bool], columns: Option<usize>) -> Option<usize> {
    let last = enabled.len().checked_sub(1)?;
    let mut to = selected;
    match columns {
        Some(columns) => {
            if is_key_pressed(KeyCode::Down) {
                to = (to + columns).min(last);
            }
            if is_key_pressed(KeyCode::Up) {
                to = to.saturating_sub(columns);
            }
            if is_key_pressed(KeyCode::Right) {
                to = (to + 1).min(last);
            }
            if is_key_pressed(KeyCode::Left) {
                to = to.saturating_sub(1);
            }
        }
        None => {
            if is_key_pressed(KeyCode::Down) {
                to = crate::ui_blocks::focus_next(enabled, to, true)?;
            }
            if is_key_pressed(KeyCode::Up) {
                to = crate::ui_blocks::focus_next(enabled, to, false)?;
            }
        }
    }
    let pressed = [KeyCode::Down, KeyCode::Up, KeyCode::Left, KeyCode::Right];
    let used = if columns.is_some() { 4 } else { 2 };
    pressed[..used]
        .iter()
        .any(|key| is_key_pressed(*key))
        .then_some(to)
}

#[allow(clippy::too_many_arguments)]
fn slot_pages_input(
    page: &mut usize,
    selected: &mut usize,
    slots: &[Option<SaveSlot>],
    auto_slot: Option<&SaveSlot>,
    quick_slot: Option<&SaveSlot>,
    load: bool,
    theme: &Theme,
    layout: &UiLayout,
) -> Intent {
    let pages = save_pages(theme);
    if pages.is_empty() {
        return Intent::None;
    }
    *page = (*page).min(pages.len() - 1);
    let page_kind = pages[*page];
    let slot_count = page_slot_count(theme, page_kind);
    let geom = crate::visual_query::slot_pages(theme, layout, pages.len(), slot_count);

    let mut target_page = *page as isize;
    if is_key_pressed(KeyCode::PageUp) {
        target_page -= 1;
    }
    if is_key_pressed(KeyCode::PageDown) {
        target_page += 1;
    }
    // The page keys work the arrows; the wheel only scrolls.
    if target_page != *page as isize && pages.len() > 1 {
        crate::control_sounds::note_click(crate::control_sounds::Control::PageArrow);
    }
    let (_, wheel) = mouse_wheel();
    if wheel.abs() > 0.0 {
        target_page -= wheel.signum() as isize;
    }
    let target_page = target_page.rem_euclid(pages.len() as isize) as usize;
    if target_page != *page {
        *page = target_page;
        *selected = 0;
        return Intent::None;
    }

    let (mx, my) = mouse_position();
    let over_back = slots_back_rect(theme, layout).is_some_and(|back| point_in_rect(mx, my, back));
    let hit = crate::ui_blocks::save_pages_hit(&geom, mx, my).filter(|_| !over_back);
    // With a Back button the keys may leave the card the mouse rests on.
    let arrows = arrow_pressed() || is_key_pressed(KeyCode::Left) || is_key_pressed(KeyCode::Right);
    let keys_lead = theme.save_slots.back_button && menu_keys_lead(arrows, false);
    let hit_leads = hit.filter(|_| !keys_lead);
    if let Some(crate::ui_blocks::SavePageHit::Card(local)) = hit_leads {
        if local < slot_count {
            *selected = local;
        }
    }
    let target = match hit {
        Some(crate::ui_blocks::SavePageHit::PrevArrow) => Some(PAGE_HIT_PREV),
        Some(crate::ui_blocks::SavePageHit::NextArrow) => Some(PAGE_HIT_NEXT),
        Some(crate::ui_blocks::SavePageHit::Tab(tab))
            if theme.save_slots.pages.show_page_labels && tab < pages.len() =>
        {
            Some(PAGE_HIT_TAB_BASE + tab)
        }
        Some(crate::ui_blocks::SavePageHit::Card(local)) if local < slot_count => {
            Some(PAGE_HIT_CARD_BASE + local)
        }
        _ if over_back => Some(PAGE_HIT_BACK),
        _ => None,
    };
    if let Some(encoded) = clicked_target(BTN_PAGES, target) {
        match encoded {
            PAGE_HIT_BACK => return Intent::CloseMenu,
            PAGE_HIT_PREV => {
                crate::control_sounds::note_click(crate::control_sounds::Control::PageArrow);
                *page = (*page + pages.len() - 1) % pages.len();
                *selected = 0;
                return Intent::None;
            }
            PAGE_HIT_NEXT => {
                crate::control_sounds::note_click(crate::control_sounds::Control::PageArrow);
                *page = (*page + 1) % pages.len();
                *selected = 0;
                return Intent::None;
            }
            _ if (PAGE_HIT_TAB_BASE..PAGE_HIT_CARD_BASE).contains(&encoded) => {
                let tab = encoded - PAGE_HIT_TAB_BASE;
                if tab < pages.len() {
                    *page = tab;
                    *selected = 0;
                    return Intent::None;
                }
            }
            _ if encoded >= PAGE_HIT_CARD_BASE => {
                let local = encoded - PAGE_HIT_CARD_BASE;
                if local < slot_count {
                    let present =
                        page_slot_at(page_kind, local, slots, auto_slot, quick_slot, theme)
                            .is_some();
                    if page_slot_enabled(load, page_kind, present, theme, local) {
                        return Intent::PickPageSlot(page_kind, local);
                    }
                }
                return Intent::None;
            }
            _ => {}
        }
    }

    let columns = theme.save_slots.columns.clamp(1, 3) as usize;
    let count = geom.cards.len();
    let to_back = slots_back_rect(theme, layout)
        .and_then(|_| slot_back_step(*selected, &vec![true; count], Some(columns)));
    if let Some(to) = to_back {
        *selected = to;
        return Intent::None;
    }
    if over_back && !keys_lead {
        *selected = crate::slot_list::BACK;
    }
    if *selected == crate::slot_list::BACK {
        let confirm = is_key_pressed(KeyCode::Space)
            || is_key_pressed(KeyCode::Enter)
            || is_key_pressed(KeyCode::KpEnter);
        return if confirm {
            Intent::CloseMenu
        } else {
            Intent::None
        };
    }
    if count > 0 {
        let current = (*selected).min(count - 1);
        let mut next = current;
        if is_key_pressed(KeyCode::Left) && !current.is_multiple_of(columns) {
            next = current - 1;
        }
        if is_key_pressed(KeyCode::Right) && current % columns + 1 < columns && current + 1 < count
        {
            next = current + 1;
        }
        if is_key_pressed(KeyCode::Up) && current >= columns {
            next = current - columns;
        }
        if is_key_pressed(KeyCode::Down) && current + columns < count {
            next = current + columns;
        }
        *selected = next;
        let confirm = is_key_pressed(KeyCode::Space)
            || is_key_pressed(KeyCode::Enter)
            || is_key_pressed(KeyCode::KpEnter);
        if confirm {
            let present =
                page_slot_at(page_kind, current, slots, auto_slot, quick_slot, theme).is_some();
            if page_slot_enabled(load, page_kind, present, theme, current) {
                return Intent::PickPageSlot(page_kind, current);
            }
        }
    }
    Intent::None
}

fn page_hover_target(
    page: usize,
    slots: &[Option<SaveSlot>],
    auto_slot: Option<&SaveSlot>,
    quick_slot: Option<&SaveSlot>,
    load: bool,
    theme: &Theme,
    layout: &UiLayout,
) -> Option<usize> {
    let pages = save_pages(theme);
    if pages.is_empty() {
        return None;
    }
    let page_kind = pages[page.min(pages.len() - 1)];
    let slot_count = page_slot_count(theme, page_kind);
    let geom = crate::visual_query::slot_pages(theme, layout, pages.len(), slot_count);
    let (mx, my) = mouse_position();
    if over_slots_back(theme, layout) {
        return Some(HOVER_BACK);
    }
    match crate::ui_blocks::save_pages_hit(&geom, mx, my)? {
        crate::ui_blocks::SavePageHit::Card(local) => {
            let present =
                page_slot_at(page_kind, local, slots, auto_slot, quick_slot, theme).is_some();
            page_slot_enabled(load, page_kind, present, theme, local).then_some(local)
        }
        crate::ui_blocks::SavePageHit::PrevArrow => Some(1000),
        crate::ui_blocks::SavePageHit::NextArrow => Some(1001),
        crate::ui_blocks::SavePageHit::Tab(tab) => Some(2000 + tab),
    }
}

fn slot_columns(theme: &Theme) -> usize {
    theme.save_slots.columns.clamp(1, 3) as usize
}

fn slot_card_height(theme: &Theme, layout: &UiLayout) -> f32 {
    match theme.save_slots.thumbnail {
        Thumbnail::Off => layout.h(104.0),
        Thumbnail::Small => layout.h(156.0),
        Thumbnail::Large => layout.h(210.0),
    }
}

fn slot_visible_rows(theme: &Theme, layout: &UiLayout) -> usize {
    let card = slot_card_height(theme, layout);
    let gap = layout.h(12.0);
    (((layout.area.h * 0.74) + gap) / (card + gap))
        .floor()
        .max(1.0) as usize
}

/// Columns of the slot grid as it is drawn (`ui_blocks::grid_rects`).
fn slot_grid_columns(theme: &Theme) -> usize {
    theme.save_slots.grid.columns.max(1) as usize
}

/// The slots on the screen without pages, list or grid; the rest of `count`
/// scroll. Drawing, hit-test, focus, hover sounds and the editor's frames all
/// use these.
pub(crate) fn slot_rects(
    theme: &Theme,
    layout: &UiLayout,
    count: usize,
    room: &MenuRoom,
) -> Vec<Rect> {
    if theme.save_slots.layout == SaveLayout::Grid {
        let grid = &theme.save_slots.grid;
        let columns = if grid.columns > 0 {
            grid.columns as usize
        } else {
            slot_columns(theme)
        };
        let rows = if grid.rows > 0 {
            grid.rows as usize
        } else {
            slot_visible_rows(theme, layout)
        };
        return slot_grid_rects(theme, layout, (rows * columns).min(count));
    }
    let rects = menu_rects(layout, list_visible_count(layout).min(count));
    let Some(first) = rects.first().copied() else {
        return rects;
    };
    let list = Stack {
        x: first.x,
        y: first.y,
        w: first.w,
        count: rects.len(),
        item_h: first.h,
        gap: layout.h(MENU_GAP as f64),
    };
    let limits = StackLimits {
        heading_margin: layout.h(MENU_TEXT_MARGIN),
        screen_margin: layout.h(MENU_SCREEN_MARGIN),
        min_gap: layout.h(MENU_MIN_GAP),
        min_item_h: first.h,
        least_item_h: first.h,
    };
    let fitted = fit_list(list, room, layout.area, limits);
    if fitted == list {
        return rects;
    }
    (0..fitted.count)
        .map(|index| Rect {
            y: fitted.y + index as f32 * (fitted.item_h + fitted.gap),
            ..first
        })
        .collect()
}

/// The box of the slot grid that `save_slots.grid_positioning` places: all its
/// rows, also those with no slots left for them.
pub(crate) fn slot_grid_area(theme: &Theme, layout: &UiLayout, visible: usize) -> Area {
    let spec = &theme.save_slots.grid;
    let columns = if spec.columns > 0 {
        spec.columns
    } else {
        slot_columns(theme) as u32
    } as usize;
    let card_h = slot_card_height(theme, layout);
    let area = layout.area;
    let grid_w = (area.w * 0.78).min(layout.w(920.0));
    let rows = if spec.rows > 0 {
        spec.rows as usize
    } else {
        visible.div_ceil(columns).max(1)
    };
    let gy = layout.h(spec.gap_y);
    let grid_h = rows as f32 * card_h + rows.saturating_sub(1) as f32 * gy;
    if let Some(positioning) = &theme.save_slots.grid_positioning {
        return crate::layout::placed_rect(layout, positioning, grid_w, grid_h);
    }
    let y = area.y + area.h * 0.16;
    // Lower cards where the Back button is in the way.
    let room = crate::visual_query::slots_back_area(theme, layout).map_or(grid_h, |back| {
        back.y - layout.h(crate::visual_query::SLOTS_BACK_GAP) - y
    });
    Area {
        x: area.x + (area.w - grid_w) * 0.5,
        y,
        w: grid_w,
        h: grid_h.min(room.max(1.0)),
    }
}

pub(crate) fn slot_grid_rects(theme: &Theme, layout: &UiLayout, visible: usize) -> Vec<Rect> {
    let spec = &theme.save_slots.grid;
    let grid_area = slot_grid_area(theme, layout, visible);
    crate::ui_blocks::grid_rects(grid_area, spec, visible, layout)
        .into_iter()
        .map(to_mq_rect)
        .collect()
}

fn set_menu(ui: &mut Ui, next: Option<Menu>) {
    if let Some(old) = ui.menu.take() {
        ui.retired_menus.retire(old);
    }
    ui.menu = next;
}

fn write_manual_save(
    story: &Story,
    store: &Store,
    theme: &Theme,
    index: usize,
    thumbnail: Option<&[u8]>,
) -> Result<storage::SlotSaveOutcome, storage::StoreError> {
    let slot = story.to_save(storage::now_seconds());
    let thumbnail = if theme.save_slots.thumbnail == Thumbnail::Off {
        None
    } else {
        thumbnail
    };
    store.save_slot_with_thumbnail(index, &slot, thumbnail)
}

fn refresh_slot_menu(ui: &mut Ui, store: &Store, theme: &Theme) {
    let count = manual_slot_count(theme);
    let slots = read_slots(store, count);
    let thumbs = load_thumbs(store, theme, count);
    let auto_slot = store.load_auto();
    let quick_slot = store.load_quick();
    let (auto_thumb, quick_thumb) = load_aux_thumbs(store, theme);
    let mut retired: crate::ui_blocks::DeferredDrop<Option<Texture2D>> =
        crate::ui_blocks::DeferredDrop::new();
    match &mut ui.menu {
        Some(Menu::Save {
            slots: current,
            thumbs: current_thumbs,
            auto_slot: current_auto,
            quick_slot: current_quick,
            auto_thumb: current_auto_thumb,
            quick_thumb: current_quick_thumb,
            ..
        }) => {
            *current = slots;
            retired.retire_all(std::mem::replace(current_thumbs, thumbs));
            *current_auto = auto_slot;
            *current_quick = quick_slot;
            *current_auto_thumb = auto_thumb;
            *current_quick_thumb = quick_thumb;
        }
        Some(Menu::Load {
            slots: current,
            thumbs: current_thumbs,
            auto_slot: current_auto,
            quick_slot: current_quick,
            auto_thumb: current_auto_thumb,
            quick_thumb: current_quick_thumb,
            ..
        }) => {
            *current = slots;
            retired.retire_all(std::mem::replace(current_thumbs, thumbs));
            *current_auto = auto_slot;
            *current_quick = quick_slot;
            *current_auto_thumb = auto_thumb;
            *current_quick_thumb = quick_thumb;
        }
        _ => {}
    }
    ui.retired_textures.retire_all(retired.flush_next_frame());
}

// ---------------------------------------------------------------------------
// Applying intents
// ---------------------------------------------------------------------------

#[allow(clippy::too_many_arguments)]
fn apply<'a>(
    intent: Intent,
    story: &mut Story<'a>,
    bundle: &'a Bundle,
    ui: &mut Ui,
    audio: &mut Audio,
    persistent: &mut Persistent,
    store: &Store,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) {
    match intent {
        Intent::None => {}
        Intent::HotspotAct(index) if crate::preview::still() => {
            // «Как видит игрок»: the zone turns visited, the still stays on
            // its step (#hmr64dus). The editor is told which zone, to say
            // what the game would do (#zaukrwkt).
            match story.preview_visit_hotspot(index) {
                Ok(visit) => crate::preview::report_hotspot_visit(&visit),
                Err(error) => ui.say(error.to_string()),
            }
        }
        Intent::HotspotAct(index) => {
            if let Err(error) = story.choose_hotspot(index) {
                ui.say(error.to_string());
                return;
            }
            ui.story_screen = StoryScreen::Blank;
            pump(
                story,
                bundle,
                &mut ui.story_screen,
                audio,
                store,
                persistent,
                &mut ui.dirty_persistent,
                fonts,
                theme,
                layout,
            );
        }
        Intent::Rollback => {
            rollback::step(false, story, ui, audio, persistent, fonts, theme, layout);
        }
        Intent::RollbackForward => {
            let moved = rollback::step(true, story, ui, audio, persistent, fonts, theme, layout);
            if !moved {
                let advance = match &mut ui.story_screen {
                    StoryScreen::Line(dialogue) => Some(dialogue.advance()),
                    _ => None,
                };
                if advance == Some(true) {
                    ui.story_screen = StoryScreen::Blank;
                    ui.auto_wait = 0.0;
                    pump(
                        story,
                        bundle,
                        &mut ui.story_screen,
                        audio,
                        store,
                        persistent,
                        &mut ui.dirty_persistent,
                        fonts,
                        theme,
                        layout,
                    );
                }
            }
        }
        Intent::Advance => {
            let done = match &mut ui.story_screen {
                StoryScreen::Line(dialogue) => dialogue.advance(),
                _ => false,
            };
            if done {
                ui.story_screen = StoryScreen::Blank;
                ui.auto_wait = 0.0;
                pump(
                    story,
                    bundle,
                    &mut ui.story_screen,
                    audio,
                    store,
                    persistent,
                    &mut ui.dirty_persistent,
                    fonts,
                    theme,
                    layout,
                );
            }
        }
        Intent::HintChoice => {
            ui.toasts.push_hint(theme.strings.hints.choice.clone());
        }
        Intent::Choose(index) => {
            ui.toasts.end_hint();
            if let StoryScreen::Choice { options, .. } = &ui.story_screen {
                if index < options.len() {
                    if let Err(error) = story.choose(index) {
                        ui.say(error.to_string());
                        return;
                    }
                    ui.story_screen = StoryScreen::Blank;
                    ui.auto_wait = 0.0;
                    pump(
                        story,
                        bundle,
                        &mut ui.story_screen,
                        audio,
                        store,
                        persistent,
                        &mut ui.dirty_persistent,
                        fonts,
                        theme,
                        layout,
                    );
                    if auto_save_due(AutoSaveTrigger::Choice, None) {
                        let want_thumbnail = theme.save_slots.thumbnail != Thumbnail::Off;
                        let _ = run_auto_save(
                            AutoSaveTrigger::Choice,
                            None,
                            story,
                            store,
                            want_thumbnail,
                        );
                    }
                }
            }
        }
        Intent::NewGame => match Story::new(bundle.project())
            .map(|story| story.with_transition_defaults(&theme.transitions))
        {
            Ok(fresh) => {
                *story = fresh;
                camera_snap(story.visual().camera);
                ui.game_thumbnail = None;
                ui.capture_game_frame = false;
                ui.story_screen = StoryScreen::Blank;
                ui.menu = None;
                ui.drawer.reset();
                ui.auto_wait = 0.0;
                set_pump_stalled(false);
                anim_reset(AnimPhase::Running);
                audio.stop_music();
                pump(
                    story,
                    bundle,
                    &mut ui.story_screen,
                    audio,
                    store,
                    persistent,
                    &mut ui.dirty_persistent,
                    fonts,
                    theme,
                    layout,
                );
            }
            Err(error) => ui.say(format!("cannot start a new game: {error}")),
        },
        Intent::Continue => {
            if let Some((_, slot)) = store.latest_slot() {
                load_slot(
                    story, bundle, ui, audio, store, persistent, &slot, fonts, theme, layout,
                );
            } else {
                ui.say(theme.strings.toasts.no_saved_game.clone());
            }
        }
        Intent::OpenPause => {
            if theme.save_slots.thumbnail != Thumbnail::Off {
                ui.capture_game_frame = true;
            }
            ui.menu = Some(Menu::Pause { selected: 0 });
        }
        Intent::OpenSave(back) => {
            if theme.save_slots.thumbnail != Thumbnail::Off {
                ui.capture_game_frame = true;
            }
            let count = manual_slot_count(theme);
            let slots = read_slots(store, count);
            let thumbs = load_thumbs(store, theme, count);
            let (auto_thumb, quick_thumb) = load_aux_thumbs(store, theme);
            let menu = Some(Menu::Save {
                selected: 0,
                slots,
                thumbs,
                scroll: 0,
                page: default_save_page(theme),
                auto_slot: store.load_auto(),
                quick_slot: store.load_quick(),
                auto_thumb,
                quick_thumb,
                back,
            });
            set_menu(ui, menu);
        }
        Intent::OpenLoad(back) => {
            let count = manual_slot_count(theme);
            let slots = read_slots(store, count);
            let thumbs = load_thumbs(store, theme, count);
            let (auto_thumb, quick_thumb) = load_aux_thumbs(store, theme);
            let menu = Some(Menu::Load {
                selected: 0,
                slots,
                thumbs,
                scroll: 0,
                page: default_save_page(theme),
                auto_slot: store.load_auto(),
                quick_slot: store.load_quick(),
                auto_thumb,
                quick_thumb,
                back,
            });
            set_menu(ui, menu);
        }
        Intent::OpenBacklog(back) => {
            set_menu(
                ui,
                Some(Menu::Backlog {
                    scroll: crate::backlog::Position::END,
                    back,
                }),
            );
        }
        Intent::OpenSettings(back) => {
            set_menu(
                ui,
                Some(Menu::Settings {
                    selected: 0,
                    back,
                    drag: None,
                }),
            );
        }
        Intent::OpenHelp(back) => {
            set_menu(ui, Some(Menu::Help { tab: 0, back }));
        }
        Intent::OpenCredits(back) => {
            set_menu(
                ui,
                Some(Menu::Credits {
                    scroll: Default::default(),
                    back,
                }),
            );
        }
        Intent::OpenExtras(back) => {
            let durations = bundle
                .screens()
                .map(|screens| jukebox_durations(screens, bundle))
                .unwrap_or_default();
            let starts_on_jukebox = bundle.screens().is_some_and(|screens| {
                screens_ui::extras_collections(screens).first()
                    == Some(&screens_ui::ExtraCollection::Jukebox)
            });
            set_menu(
                ui,
                Some(Menu::Extras {
                    tab: 0,
                    page: 0,
                    selected: 0,
                    credits_scroll: Default::default(),
                    jukebox: JukeboxState::new(),
                    durations,
                    back,
                }),
            );
            if starts_on_jukebox {
                audio.enter_jukebox();
            }
        }
        Intent::JukeboxEnter => {
            audio.enter_jukebox();
        }
        Intent::JukeboxLeave => {
            audio.leave_jukebox(music_gain(&persistent.settings));
        }
        Intent::JukeboxPlay(track) => {
            let track_loop = bundle
                .screens()
                .and_then(|screens| screens.jukebox.tracks.get(track))
                .map(|track| (track.asset.clone(), track.r#loop));
            if let Some((asset, track_loop)) = track_loop {
                let looping = match &ui.menu {
                    Some(Menu::Extras { jukebox, .. }) => jukebox.loop_enabled,
                    _ => track_loop,
                };
                audio.play_jukebox(&asset, looping, music_gain(&persistent.settings));
            }
        }
        Intent::JukeboxStop => {
            audio.stop_jukebox();
        }
        Intent::JukeboxVolume(value) => {
            persistent.settings.music_volume = value.clamp(0.0, 1.0);
            audio.set_music_volume(music_gain(&persistent.settings));
            if let Err(error) = store.save_persistent(persistent) {
                ui.say(error.to_string());
            }
        }
        Intent::Resume => {
            audio.leave_jukebox(music_gain(&persistent.settings));
            set_menu(ui, None);
        }
        Intent::GoTitle => {
            audio.leave_jukebox(music_gain(&persistent.settings));
            if let Err(error) = store.save_persistent(persistent) {
                ui.say(error.to_string());
            }
            start_title_music(theme, audio, music_gain(&persistent.settings));
            ui.story_screen = StoryScreen::Blank;
            set_menu(ui, Some(open_title(store)));
        }
        Intent::Quit => {
            let _ = store.save_persistent(persistent);
            std::process::exit(0);
        }
        Intent::PickSlot(index) => {
            let is_save = matches!(ui.menu, Some(Menu::Save { .. }));
            if is_save {
                let thumbnail = ui.game_thumbnail.clone();
                let saved =
                    match write_manual_save(story, store, theme, index, thumbnail.as_deref()) {
                        Ok(storage::SlotSaveOutcome::Saved) => {
                            ui.say(
                                theme
                                    .strings
                                    .toasts
                                    .saved_slot
                                    .replace("{slot}", &index.to_string()),
                            );
                            true
                        }
                        Ok(storage::SlotSaveOutcome::SavedWithoutThumbnail(error)) => {
                            ui.say(error.to_string());
                            true
                        }
                        Err(error) => {
                            ui.say(error.to_string());
                            false
                        }
                    };
                if saved {
                    ui.has_any_save = true;
                    refresh_slot_menu(ui, store, theme);
                    let count = manual_slot_count(theme);
                    // The list stays where it is: another click in the same
                    // place must not save to another slot.
                    if let Some(Menu::Save { selected, .. }) = &mut ui.menu {
                        *selected = (index - 1).min(count.saturating_sub(1));
                    }
                }
            } else if let Some(slot) = store.load_slot(index) {
                load_slot(
                    story, bundle, ui, audio, store, persistent, &slot, fonts, theme, layout,
                );
            } else {
                ui.say(
                    theme
                        .strings
                        .toasts
                        .empty_slot
                        .replace("{slot}", &index.to_string()),
                );
            }
        }
        Intent::PickPageSlot(page, local) => {
            let is_save = matches!(ui.menu, Some(Menu::Save { .. }));
            match page {
                SavePage::Auto => {
                    if is_save {
                        // Auto page is load-only; saving to A is refused.
                        debug_assert!(!page_save_allowed(page));
                        return;
                    }
                    if let Some(slot) = store.load_auto() {
                        load_slot(
                            story, bundle, ui, audio, store, persistent, &slot, fonts, theme,
                            layout,
                        );
                    } else {
                        ui.say(theme.strings.toasts.empty_slot.replace("{slot}", "A"));
                    }
                }
                SavePage::Quick => {
                    if is_save {
                        let slot = story.to_save(storage::now_seconds());
                        let thumbnail = if theme.save_slots.thumbnail == Thumbnail::Off {
                            None
                        } else {
                            ui.game_thumbnail.clone()
                        };
                        match store.save_quick_with_thumbnail(&slot, thumbnail.as_deref()) {
                            Ok(storage::SlotSaveOutcome::Saved) => {
                                ui.has_quick_save = true;
                                ui.has_any_save = true;
                                ui.say(theme.strings.toasts.saved_slot.replace("{slot}", "Q"));
                                refresh_slot_menu(ui, store, theme);
                            }
                            Ok(storage::SlotSaveOutcome::SavedWithoutThumbnail(error)) => {
                                ui.has_quick_save = true;
                                ui.has_any_save = true;
                                ui.say(error.to_string());
                                refresh_slot_menu(ui, store, theme);
                            }
                            Err(error) => ui.say(error.to_string()),
                        }
                    } else if let Some(slot) = store.load_quick() {
                        load_slot(
                            story, bundle, ui, audio, store, persistent, &slot, fonts, theme,
                            layout,
                        );
                        ui.say(theme.strings.toasts.loaded_quick_save.clone());
                    } else {
                        ui.say(theme.strings.toasts.empty_slot.replace("{slot}", "Q"));
                    }
                }
                SavePage::Manual(_) => {
                    let Some(index) = page_slot_number(theme, page, local) else {
                        return;
                    };
                    if is_save {
                        let thumbnail = ui.game_thumbnail.clone();
                        let saved = match write_manual_save(
                            story,
                            store,
                            theme,
                            index,
                            thumbnail.as_deref(),
                        ) {
                            Ok(storage::SlotSaveOutcome::Saved) => {
                                ui.say(
                                    theme
                                        .strings
                                        .toasts
                                        .saved_slot
                                        .replace("{slot}", &index.to_string()),
                                );
                                true
                            }
                            Ok(storage::SlotSaveOutcome::SavedWithoutThumbnail(error)) => {
                                ui.say(error.to_string());
                                true
                            }
                            Err(error) => {
                                ui.say(error.to_string());
                                false
                            }
                        };
                        if saved {
                            ui.has_any_save = true;
                            refresh_slot_menu(ui, store, theme);
                            let count = page_slot_count(theme, page);
                            if let Some(Menu::Save {
                                selected, scroll, ..
                            }) = &mut ui.menu
                            {
                                *selected = local.min(count.saturating_sub(1));
                                *scroll = 0;
                            }
                        }
                    } else if let Some(slot) = store.load_slot(index) {
                        load_slot(
                            story, bundle, ui, audio, store, persistent, &slot, fonts, theme,
                            layout,
                        );
                    } else {
                        ui.say(
                            theme
                                .strings
                                .toasts
                                .empty_slot
                                .replace("{slot}", &index.to_string()),
                        );
                    }
                }
            }
        }
        Intent::AdjustSetting(index, direction) => {
            adjust_setting(&mut persistent.settings, index, direction);
            audio.set_music_volume(music_gain(&persistent.settings));
            if let Err(error) = store.save_persistent(persistent) {
                ui.say(error.to_string());
            }
        }
        Intent::SetSetting(index, value) => {
            set_setting(&mut persistent.settings, index, value);
            audio.set_music_volume(music_gain(&persistent.settings));
            if let Err(error) = store.save_persistent(persistent) {
                ui.say(error.to_string());
            }
        }
        Intent::ToggleSetting(index) => {
            let was_fullscreen = persistent.settings.fullscreen;
            if index == 10 {
                cycle_player_font(&mut persistent.settings, theme);
            } else {
                toggle_setting(&mut persistent.settings, index);
            }
            if index == 11 {
                apply_fullscreen_setting(ui, &persistent.settings, theme, was_fullscreen);
            }
            if index == 13 {
                crate::italic::clear_italic_cache();
                clear_caption_cache();
                relayout_dialogue_line(
                    &mut ui.story_screen,
                    fonts,
                    theme,
                    layout,
                    persistent.settings.text_scale as f64,
                );
            }
            if index == 1 {
                ui.auto_wait = 0.0;
            }
            // Mute all (and any toggle) applies to the music already playing.
            audio.set_music_volume(music_gain(&persistent.settings));
            if let Err(error) = store.save_persistent(persistent) {
                ui.say(error.to_string());
            }
        }
        Intent::ToggleFullscreen => {
            if crate::options::fullscreen_enabled() {
                let was_fullscreen = persistent.settings.fullscreen;
                toggle_setting(&mut persistent.settings, 11);
                if persistent.settings.fullscreen != was_fullscreen {
                    apply_fullscreen_setting(ui, &persistent.settings, theme, was_fullscreen);
                    if let Err(error) = store.save_persistent(persistent) {
                        ui.say(error.to_string());
                    }
                    let message = if persistent.settings.fullscreen {
                        theme.strings.toasts.fullscreen.clone()
                    } else {
                        theme.strings.toasts.windowed.clone()
                    };
                    ui.say(message);
                }
            }
        }
        Intent::ToggleSkip => ui.skip_mode = !ui.skip_mode,
        Intent::QuickSave => {
            let slot = story.to_save(storage::now_seconds());
            match store.save_quick(&slot) {
                Ok(()) => {
                    ui.has_quick_save = true;
                    ui.has_any_save = true;
                    if theme.save_slots.thumbnail != Thumbnail::Off {
                        queue_aux_thumbnail(AuxThumbTarget::Quick);
                        // Show "Quick saved" after the hidden-UI capture frame.
                        QUICK_SAVED_TOAST_PENDING.with(|cell| cell.set(true));
                    } else {
                        ui.say(theme.strings.toasts.quick_saved.clone());
                    }
                }
                Err(error) => ui.say(error.to_string()),
            }
        }
        Intent::QuickLoad => match store.load_quick() {
            Some(slot) => {
                load_slot(
                    story, bundle, ui, audio, store, persistent, &slot, fonts, theme, layout,
                );
                ui.say(theme.strings.toasts.loaded_quick_save.clone());
            }
            None => ui.say(theme.strings.toasts.nothing_to_load.clone()),
        },
        Intent::CloseMenu => {
            audio.leave_jukebox(music_gain(&persistent.settings));
            let close_from = match &ui.menu {
                Some(Menu::Save { back, .. })
                | Some(Menu::Load { back, .. })
                | Some(Menu::Backlog { back, .. })
                | Some(Menu::Settings { back, .. })
                | Some(Menu::Help { back, .. })
                | Some(Menu::Credits { back, .. })
                | Some(Menu::Extras { back, .. }) => Some(*back),
                _ => None,
            };
            let next_menu = match ui.menu.take() {
                Some(
                    old @ (Menu::Save { .. }
                    | Menu::Load { .. }
                    | Menu::Backlog { .. }
                    | Menu::Settings { .. }
                    | Menu::Help { .. }
                    | Menu::Credits { .. }
                    | Menu::Extras { .. }),
                ) => {
                    let dest = close_from.map(close_destination);
                    ui.retired_menus.retire(old);
                    match dest {
                        Some(Destination::Game) => None,
                        Some(Destination::Pause) => Some(Menu::Pause { selected: 0 }),
                        Some(Destination::Title) | None => Some(open_title(store)),
                    }
                }
                other => other,
            };
            ui.menu = next_menu;
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn load_slot<'a>(
    story: &mut Story<'a>,
    bundle: &'a Bundle,
    ui: &mut Ui,
    audio: &mut Audio,
    store: &Store,
    persistent: &mut Persistent,
    slot: &SaveSlot,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) {
    clear_aux_thumbnails();
    match Story::from_save(bundle.project(), slot)
        .map(|story| story.with_transition_defaults(&theme.transitions))
    {
        Ok(restored) => {
            *story = restored;
            stage_restore(story.visual(), audio, &persistent.settings);
            set_pump_stalled(false);
            anim_reset(AnimPhase::Settled);
            set_menu(ui, None);
            ui.drawer.reset();
            ui.game_thumbnail = None;
            ui.capture_game_frame = false;
            ui.auto_wait = 0.0;
            if let Some(line) = story.visual().current_line.clone() {
                let caption = line.presentation == vn_core::model::LinePresentation::Caption;
                let speaker_present = line.speaker_name.is_some();
                let display = ingame::adv_display_text(
                    &line.text,
                    speaker_present,
                    caption,
                    theme.dialogue.mode,
                    &theme.dialogue.adv,
                );
                let (max_width, max_lines, text_size) = line_metrics(
                    theme,
                    layout,
                    speaker_present,
                    caption,
                    persistent.settings.text_scale as f64,
                    line.caption_style.as_deref(),
                );
                let letter_spacing = if caption {
                    caption_metrics(theme, layout, line.caption_style.as_deref()).3
                } else {
                    0.0
                };
                ui.story_screen = StoryScreen::Line(Dialogue::from_backlog(
                    line,
                    display,
                    fonts,
                    max_width,
                    max_lines,
                    text_size,
                    letter_spacing,
                ));
            } else {
                ui.story_screen = StoryScreen::Blank;
                pump(
                    story,
                    bundle,
                    &mut ui.story_screen,
                    audio,
                    store,
                    persistent,
                    &mut ui.dirty_persistent,
                    fonts,
                    theme,
                    layout,
                );
            }
        }
        Err(error) => ui.say(format!("cannot load: {error}")),
    }
}

fn decode_thumbnail_rgba(bytes: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    // Decode by signature: new thumbnails are JPEG, legacy ones are PNG.
    let image = image::load_from_memory(bytes).ok()?.to_rgba8();
    Some((image.width(), image.height(), image.into_raw()))
}

fn decode_thumbnail(bytes: &[u8]) -> Option<Texture2D> {
    let (width, height, rgba) = decode_thumbnail_rgba(bytes)?;
    Some(Texture2D::from_rgba8(width as u16, height as u16, &rgba))
}

fn load_thumbs(store: &Store, theme: &Theme, count: usize) -> Vec<Option<Texture2D>> {
    if theme.save_slots.thumbnail == Thumbnail::Off {
        return (0..count).map(|_| None).collect();
    }
    (1..=count)
        .map(|index| {
            store
                .load_thumbnail(index)
                .and_then(|bytes| decode_thumbnail(&bytes))
        })
        .collect()
}

fn load_aux_thumbs(store: &Store, theme: &Theme) -> (Option<Texture2D>, Option<Texture2D>) {
    if theme.save_slots.thumbnail == Thumbnail::Off {
        return (None, None);
    }
    let auto = store
        .load_auto_thumbnail()
        .and_then(|bytes| decode_thumbnail(&bytes));
    let quick = store
        .load_quick_thumbnail()
        .and_then(|bytes| decode_thumbnail(&bytes));
    (auto, quick)
}

/// Flip an RGBA image vertically. macroquad's `get_screen_data` returns rows
/// bottom-up (GL), so encode after this to get a normal PNG.
fn flip_vertical(bytes: &[u8], width: usize, height: usize) -> Vec<u8> {
    let row = width * 4;
    let mut out = Vec::with_capacity(bytes.len());
    for y in (0..height).rev() {
        let start = y * row;
        out.extend_from_slice(&bytes[start..start + row]);
    }
    out
}

thread_local! {
    /// Persistent capture target for save/auto-save thumbnails. Using a kept
    /// RenderTarget instead of macroquad's `get_screen_data()` (which allocates
    /// a temporary texture and schedules its deletion at frame end) avoids the
    /// web "glBindTexture called with an already deleted texture ID" warning
    /// after a choice/auto-save.
    static CAPTURE_RT: RefCell<Option<(u32, u32, RenderTarget)>> = const { RefCell::new(None) };
    static CAPTURE_RETIRED: RefCell<crate::ui_blocks::DeferredDrop<RenderTarget>> =
        RefCell::new(crate::ui_blocks::DeferredDrop::new());
}

/// Everything drawn so far this frame, as GL gives it: rows bottom-up.
fn capture_screen_image() -> Image {
    // The whole framebuffer: on a dense screen it has more pixels than the
    // layout's `screen_width()`/`screen_height()`.
    let (w, h) = miniquad::window::screen_size();
    let w = w.round().max(1.0) as u32;
    let h = h.round().max(1.0) as u32;
    CAPTURE_RT.with(|cell| {
        let mut slot = cell.borrow_mut();
        let needs_new = slot.as_ref().is_none_or(|(sw, sh, _)| *sw != w || *sh != h);
        if needs_new {
            if let Some((_, _, old)) = slot.take() {
                CAPTURE_RETIRED.with(|retired| retired.borrow_mut().retire(old));
            }
            *slot = Some((w, h, render_target(w, h)));
        }
        let rt = &slot.as_ref().unwrap().2;
        // Everything drawn so far is only queued: without the flush the grab
        // copies the cleared screen, one flat colour.
        unsafe { get_internal_gl().flush() };
        rt.texture.grab_screen();
        rt.texture.get_texture_data()
    })
}

/// Grab the current framebuffer and encode a small/large capped JPEG thumbnail.
fn capture_thumbnail(size: Thumbnail) -> Option<Vec<u8>> {
    let large = match size {
        Thumbnail::Off => return None,
        Thumbnail::Small => false,
        Thumbnail::Large => true,
    };
    let screen = capture_screen_image();
    let source_w = screen.width as u32;
    let source_h = screen.height as u32;
    if source_w == 0 || source_h == 0 {
        return None;
    }
    let flipped = flip_vertical(&screen.bytes, source_w as usize, source_h as usize);
    let rgba = image::RgbaImage::from_raw(source_w, source_h, flipped)?;
    crate::thumbnail::encode_frame_for_size(&rgba, large)
}

fn read_slots(store: &Store, count: usize) -> Vec<Option<SaveSlot>> {
    (1..=count).map(|index| store.load_slot(index)).collect()
}

/// How one settings slider maps pixels to values. Pure maths so the mapping is
/// unit-tested without a window.
#[derive(Clone, Copy, Debug, PartialEq)]
struct SliderSpec {
    min: f32,
    max: f32,
    /// Value change per wheel notch / arrow key press.
    step: f32,
}

impl SliderSpec {
    fn clamp(&self, value: f32) -> f32 {
        if value.is_finite() {
            value.clamp(self.min, self.max)
        } else {
            self.min
        }
    }

    /// Snap a value to the slider's step grid and clamp it to the range.
    fn quantize(&self, value: f32) -> f32 {
        let value = self.clamp(value);
        let steps = ((value - self.min) / self.step).round();
        self.clamp(self.min + steps * self.step)
    }

    /// Value at a fraction along the track (`0.0` = left, `1.0` = right).
    fn value_at_fraction(&self, fraction: f32) -> f32 {
        let fraction = if fraction.is_finite() {
            fraction.clamp(0.0, 1.0)
        } else {
            0.0
        };
        self.quantize(self.min + fraction * (self.max - self.min))
    }

    /// Fraction along the track for a value (for drawing knob and fill).
    fn fraction_of(&self, value: f32) -> f32 {
        ((self.clamp(value) - self.min) / (self.max - self.min)).clamp(0.0, 1.0)
    }

    /// Value at an absolute screen `x` over `track` (click / drag mapping).
    fn value_at_x(&self, x: f32, track: Rect) -> f32 {
        if track.w <= 0.0 {
            return self.min;
        }
        self.value_at_fraction((x - track.x) / track.w)
    }

    /// One step up (`direction > 0`) or down from `value`.
    fn nudged(&self, value: f32, direction: i32) -> f32 {
        if direction == 0 {
            return self.quantize(value);
        }
        self.quantize(self.clamp(value) + direction.signum() as f32 * self.step)
    }
}

/// The slider specification for a settings row, or `None` for toggles/Back.
/// Puts the runtime's stage (camera, background, sprites, inserts, effects,
/// music) on `visual` at once, with nothing animating. Shared by loading a
/// save and by "Play from here", which both start on a stage built elsewhere.
fn stage_restore(visual: &vn_core::story::VisualState, audio: &mut Audio, settings: &Settings) {
    camera_snap(visual.camera);
    inserts_reset(visual);
    sprite_anims_reset();
    sprites_sync(visual);
    effects_reset(&visual.effects);
    bg_transition_reset();
    scene_transition_finish();
    if let Some(music) = visual.music.as_ref() {
        audio.set_music(Some(&music.asset), music.looping, music_gain(settings));
    } else {
        audio.stop_music();
    }
}

fn music_gain(settings: &Settings) -> f32 {
    crate::audio::effective_volume(
        settings.master_volume,
        settings.music_volume,
        settings.mute_all,
    )
}

fn sound_gain(settings: &Settings) -> f32 {
    crate::audio::effective_volume(
        settings.master_volume,
        settings.sound_volume,
        settings.mute_all,
    )
}

fn voice_gain(settings: &Settings) -> f32 {
    crate::audio::effective_volume(
        settings.master_volume,
        settings.voice_volume,
        settings.mute_all,
    )
}

fn snap_text_scale(value: f32) -> f32 {
    [1.0_f32, 1.25, 1.5]
        .into_iter()
        .min_by(|a, b| (value - *a).abs().partial_cmp(&(value - *b).abs()).unwrap())
        .unwrap()
}

fn next_text_scale(value: f32) -> f32 {
    match snap_text_scale(value) {
        v if v < 1.2 => 1.25,
        v if v < 1.4 => 1.5,
        _ => 1.0,
    }
}

/// Skip state after a choice: stays on only when the setting allows it.
fn skip_after_choice(current: bool, after_choices: bool) -> bool {
    current && after_choices
}

fn setting_spec(index: usize) -> Option<SliderSpec> {
    let spec = match index {
        0 => SliderSpec {
            min: 10.0,
            max: 205.0,
            step: 5.0,
        },
        2 => SliderSpec {
            min: 0.5,
            max: 10.0,
            step: 0.25,
        },
        4..=7 => SliderSpec {
            min: 0.0,
            max: 1.0,
            step: 0.05,
        },
        _ => return None,
    };
    Some(spec)
}

fn text_speed_is_instant(settings: &Settings) -> bool {
    settings.text_speed >= Settings::TEXT_SPEED_MAX
}

/// Snap a loaded `text_speed` between the old 200 cps slider maximum and the
/// Instant sentinel to the nearest actual slider step, so knob and speed agree.
fn normalize_loaded_text_speed(speed: f32) -> f32 {
    const OLD_MAX: f32 = 200.0;
    if speed > OLD_MAX && speed < Settings::TEXT_SPEED_MAX {
        if speed >= (OLD_MAX + Settings::TEXT_SPEED_MAX) / 2.0 {
            Settings::TEXT_SPEED_MAX
        } else {
            OLD_MAX
        }
    } else {
        speed
    }
}

fn setting_value(settings: &Settings, index: usize) -> f32 {
    match index {
        0 => {
            let spec = setting_spec(0).unwrap();
            if text_speed_is_instant(settings) {
                spec.max
            } else {
                settings.text_speed.min(200.0)
            }
        }
        2 => settings.auto_delay,
        4 => settings.music_volume,
        5 => settings.sound_volume,
        6 => settings.master_volume,
        7 => settings.voice_volume,
        13 => settings.text_scale,
        _ => 0.0,
    }
}

fn set_setting(settings: &mut Settings, index: usize, value: f32) {
    let Some(spec) = setting_spec(index) else {
        return;
    };
    let value = spec.quantize(value);
    match index {
        0 => {
            // One step right of the old 200 cps maximum is "Instant"
            // (persistent >= TEXT_SPEED_MAX); old 200 saves stay 200 cps.
            let spec = setting_spec(0).unwrap();
            settings.text_speed = if value >= spec.max {
                Settings::TEXT_SPEED_MAX
            } else {
                value
            };
        }
        2 => settings.auto_delay = value,
        4 => settings.music_volume = value,
        5 => settings.sound_volume = value,
        6 => settings.master_volume = value,
        7 => settings.voice_volume = value,
        13 => settings.text_scale = snap_text_scale(value),
        _ => {}
    }
}

fn adjust_setting(settings: &mut Settings, index: usize, direction: i32) {
    let Some(spec) = setting_spec(index) else {
        return;
    };
    set_setting(
        settings,
        index,
        spec.nudged(setting_value(settings, index), direction),
    );
}

/// Human-readable value shown at the right of a settings row.
fn format_decimal(value: f32, separator: &str) -> String {
    // Up to two decimals, but no rounding artefacts for slider steps such as
    // 1.25/1.75: format exactly, then drop trailing zeros.
    let mut text = format!("{value:.2}");
    while text.ends_with('0') {
        text.pop();
    }
    if text.ends_with('.') {
        text.pop();
    }
    if separator.is_empty() || separator == "." {
        text
    } else {
        text.replace('.', separator)
    }
}

fn setting_value_text(
    settings: &Settings,
    index: usize,
    strings: &vn_core::theme::SettingsStrings,
) -> String {
    // Older settings may sit outside the UI's slider range (the core allows
    // text speed 1..=1000). Clamp the label to the same range as the knob so
    // the two always agree.
    let Some(spec) = setting_spec(index) else {
        return String::new();
    };
    let value = spec.clamp(setting_value(settings, index));
    match index {
        0 => {
            if text_speed_is_instant(settings) {
                strings.instant.clone()
            } else {
                format!("{value:.0} {}", strings.text_speed_unit)
            }
        }
        2 => format!(
            "{} {}",
            format_decimal(value, &strings.decimal_separator),
            strings.auto_delay_unit
        ),
        4..=7 => format!("{:.0}%", value * 100.0),
        11 if !crate::options::fullscreen_enabled() => strings.fullscreen_web_hint.clone(),
        13 => {
            let scale = snap_text_scale(settings.text_scale);
            format!("{scale:.2}x")
        }
        _ => String::new(),
    }
}

fn fullscreen_screen_kind(ui: &Ui, hotspots_active: bool) -> FullscreenScreen {
    match &ui.menu {
        Some(Menu::Splash { .. }) => FullscreenScreen::Splash,
        Some(Menu::Title { .. }) => FullscreenScreen::Title,
        Some(Menu::Extras { .. }) => FullscreenScreen::Extras,
        Some(_) => FullscreenScreen::Menu,
        None if hotspots_active => FullscreenScreen::Hotspots,
        None => FullscreenScreen::Story,
    }
}

/// Apply `settings.fullscreen` to the window. Entering saves the current
/// windowed size; leaving restores a usable windowed size (never 0×0/NaN)
/// through `request_new_screen_size`, which also triggers the normal resize
/// path (layout + `relayout_dialogue_line` with paginate_preserving).
fn apply_fullscreen_setting(ui: &mut Ui, settings: &Settings, theme: &Theme, was_fullscreen: bool) {
    if !crate::options::fullscreen_enabled() {
        return;
    }
    if settings.fullscreen {
        if !was_fullscreen {
            let size = (screen_width(), screen_height());
            if fullscreen::usable_window_size(size.0, size.1) {
                ui.windowed_size = Some(size);
            }
        }
        macroquad::window::set_fullscreen(true);
    } else {
        macroquad::window::set_fullscreen(false);
        let fallback = (
            theme.screen.base_width as f32,
            theme.screen.base_height as f32,
        );
        let (width, height) = fullscreen::windowed_restore_size(ui.windowed_size, fallback);
        macroquad::window::request_new_screen_size(width, height);
    }
}

fn toggle_setting(settings: &mut Settings, index: usize) {
    match index {
        1 => settings.auto_advance = !settings.auto_advance,
        3 => settings.skip_unread = !settings.skip_unread,
        8 => settings.mute_all = !settings.mute_all,
        9 => settings.reduce_motion = !settings.reduce_motion,
        11 => {
            if crate::options::fullscreen_enabled() {
                settings.fullscreen = !settings.fullscreen;
            }
        }
        12 => settings.skip_after_choices = !settings.skip_after_choices,
        13 => settings.text_scale = next_text_scale(settings.text_scale),
        _ => {}
    }
}

/// Resolve a saved `player_font` id to an available choice; unknown or absent
/// ids fall back to the base role fonts.
fn selected_choice<'a, V>(
    choices: &std::collections::BTreeMap<String, V>,
    id: Option<&'a str>,
) -> Option<&'a str> {
    id.filter(|id| choices.contains_key(*id))
}

/// Text width, pagination capacity and base text size for one dialogue line
/// in the active mode (box keeps its existing geometry; ADV uses the gradient
/// band, width/position and text_scale-aware font size).
fn dialogue_metrics(
    theme: &Theme,
    layout: &UiLayout,
    speaker: bool,
    text_scale: f64,
) -> (f32, usize, u16) {
    match theme.dialogue.mode {
        DialogueMode::Adv => {
            let geometry = AdvGeometry::new(theme, layout, speaker, text_scale);
            (geometry.inner_w, geometry.max_lines, geometry.text_size)
        }
        DialogueMode::Box => {
            let geometry = DialogueGeometry::with_text_scale(theme, layout, speaker, text_scale);
            let scaled = layout.scaled(text_scale as f32);
            (
                geometry.inner_w,
                geometry.max_lines,
                scaled.font_size(theme.dialogue.text.size),
            )
        }
    }
}

fn caption_style_for(theme: &Theme, id: Option<&str>) -> vn_core::theme::CaptionStyle {
    id.and_then(|id| theme.captions.styles.get(id))
        .or_else(|| theme.captions.styles.get("default"))
        .cloned()
        .unwrap_or_default()
}

/// Caption box metrics from its own style: `(max_width, max_lines, text_size,
/// letter_spacing)`. Normal lines use the active dialogue mode.
fn caption_metrics(
    theme: &Theme,
    layout: &UiLayout,
    caption_style: Option<&str>,
) -> (f32, usize, u16, f32) {
    let style = caption_style_for(theme, caption_style);
    let size = layout.font_size(style.size).min(240);
    let max_width = layout.area.w * style.max_width as f32;
    let max_lines = ((layout.area.h * style.max_height as f32)
        / (style.size as f32 * layout.font_scale.max(0.1) * 1.25))
        .floor()
        .max(1.0) as usize;
    let letter_spacing = layout.w(style.letter_spacing);
    (max_width, max_lines, size, letter_spacing)
}

/// Geometry of the caption text block on the stage. Shared by drawing and the
/// editor's preview query (`visual_query` and `text_overlay`), so the selection
/// frame, hit-test and text field sit exactly where the player draws the words.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct CaptionTextGeometry {
    pub rect: Area,
    pub anchor_x: f32,
    pub anchor_y: f32,
    pub block_w: f32,
    pub total_h: f32,
    pub line_height: f32,
    pub letter_spacing: f32,
    pub first_baseline: f32,
    pub align: vn_core::theme::Align,
}

pub(crate) fn caption_text_geometry(
    theme: &Theme,
    layout: &UiLayout,
    caption_style: Option<&str>,
    lines: usize,
    sw: f32,
    sh: f32,
    min_lines: usize,
) -> CaptionTextGeometry {
    let style = caption_style_for(theme, caption_style);
    let (block_w, _, text_size, letter_spacing) = caption_metrics(theme, layout, caption_style);
    let base_line_h = (text_size as f32 * 1.25).max(1.0);
    let line_space = layout.h(style.line_spacing);
    let line_height = base_line_h + line_space;
    let count = lines.max(min_lines) as f32;
    let total_h = if count <= 0.0 {
        0.0
    } else {
        count * base_line_h + (count - 1.0) * line_space
    };
    let anchor_x = sw * style.position.x as f32;
    let anchor_y = sh * style.position.y as f32;
    let rect = Area {
        x: anchor_x - block_w / 2.0,
        y: anchor_y - total_h / 2.0,
        w: block_w,
        h: total_h,
    };
    CaptionTextGeometry {
        rect,
        anchor_x,
        anchor_y,
        block_w,
        total_h,
        line_height,
        letter_spacing,
        first_baseline: rect.y + text_size as f32,
        align: style.align,
    }
}

/// Normal lines use the active dialogue mode; captions use their own style.
fn line_metrics(
    theme: &Theme,
    layout: &UiLayout,
    speaker: bool,
    caption: bool,
    text_scale: f64,
    caption_style: Option<&str>,
) -> (f32, usize, u16) {
    if caption {
        let (max_width, max_lines, text_size, _) = caption_metrics(theme, layout, caption_style);
        (max_width, max_lines, text_size)
    } else {
        dialogue_metrics(theme, layout, speaker, text_scale)
    }
}

/// Re-lay out and re-paginate the currently shown line; shared by the window
/// resize path, text_scale changes and player typeface changes.
fn relayout_dialogue_line(
    screen: &mut StoryScreen,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    text_scale: f64,
) {
    if let StoryScreen::Line(dialogue) = screen {
        let (max_width, max_lines, text_size, letter_spacing) = if dialogue.caption {
            caption_metrics(theme, layout, dialogue.caption_style.as_deref())
        } else {
            let (max_width, max_lines, text_size) = line_metrics(
                theme,
                layout,
                dialogue.has_speaker(),
                false,
                text_scale,
                None,
            );
            (max_width, max_lines, text_size, 0.0)
        };
        dialogue.relayout(fonts, max_width, max_lines, text_size, letter_spacing);
    }
}

/// True when the selected player typeface changed (the caller re-applies the
/// fonts and re-lays out / re-paginates the current line through relayout, the
/// same path as a window resize).
fn player_font_changed(last: &mut Option<String>, settings: &Settings) -> bool {
    if *last == settings.player_font {
        false
    } else {
        *last = settings.player_font.clone();
        true
    }
}

fn cycle_player_font(settings: &mut Settings, theme: &Theme) {
    let mut ids: Vec<Option<String>> = vec![None];
    for choice in &theme.fonts.player_choices {
        if crate::options::is_other_font(choice) {
            ids.push(Some(choice.id.clone()));
        }
    }
    if ids.len() <= 1 {
        return;
    }
    let current = ids
        .iter()
        .position(|id| id.as_deref() == settings.player_font.as_deref())
        .unwrap_or(0);
    settings.player_font = ids[(current + 1) % ids.len()].clone();
}

/// The story screen for a choice, if there is one, else for a line.
fn make_still_screen(
    line: Option<vn_core::story::BacklogLine>,
    choice: Option<Vec<vn_core::story::ChoiceView>>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> StoryScreen {
    if let Some(options) = choice {
        return StoryScreen::Choice {
            options,
            hidden: Vec::new(),
            focus: Default::default(),
            question: None,
        };
    }
    if let Some(line) = line {
        let caption = line.presentation == vn_core::model::LinePresentation::Caption;
        let speaker_present = line.speaker_name.is_some();
        let display = ingame::adv_display_text(
            &line.text,
            speaker_present,
            caption,
            theme.dialogue.mode,
            &theme.dialogue.adv,
        );
        let (max_width, max_lines, text_size, letter_spacing) = if caption {
            caption_metrics(theme, layout, line.caption_style.as_deref())
        } else {
            let (max_width, max_lines, text_size) =
                line_metrics(theme, layout, speaker_present, false, 1.0, None);
            (max_width, max_lines, text_size, 0.0)
        };
        let mut dialogue = Dialogue::new(
            line.speaker_name,
            line.name_color.as_deref().and_then(parse_hex_color),
            display,
            fonts,
            max_width,
            max_lines,
            text_size,
            letter_spacing,
        );
        dialogue.caption = caption;
        dialogue.caption_style = line.caption_style.clone();
        dialogue.reveal_all();
        return StoryScreen::Line(dialogue);
    }
    StoryScreen::Blank
}

/// A frozen story moment: the story, its screen and which answers of the choice
/// its buttons are.
struct StillMoment<'a> {
    story: Story<'a>,
    screen: StoryScreen,
    choice: crate::stage::ShownChoice,
}

/// How a still opens and what it shows of a choice.
#[derive(Clone, Copy, Default)]
struct StillView<'a> {
    /// The scenes leading into the still's scene, oldest first.
    lead_in: &'a [String],
    /// The editor's editing frame: answers that their condition hides are
    /// drawn too (`preview::PreviewStart::all_answers`). Never set for play,
    /// the moment cards or the game.
    all_answers: bool,
}

impl<'a> StillView<'a> {
    /// What the player sees, on the stage the scenes in `lead_in` leave.
    #[cfg(any(test, target_arch = "wasm32"))]
    fn player(lead_in: &'a [String]) -> Self {
        StillView {
            lead_in,
            all_answers: false,
        }
    }

    fn asked(request: &'a crate::preview::PreviewStart) -> Self {
        StillView {
            lead_in: &request.lead_in,
            all_answers: request.all_answers,
        }
    }
}

fn still_story_at<'a>(
    project: &'a vn_core::Project,
    scene: &str,
    step_id: Option<&str>,
    view: StillView,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> Result<StillMoment<'a>, String> {
    let scene_ref = project
        .scene(scene)
        .ok_or_else(|| format!("unknown scene `{scene}`"))?;
    let index = match step_id {
        Some(id) => scene_ref
            .steps
            .iter()
            .position(|step| step.id() == id)
            .ok_or_else(|| format!("unknown step `{id}` in scene `{scene}`"))?,
        None => 0,
    };
    still_story_at_index(project, scene_ref, index, view, fonts, theme, layout)
}

/// The choice a scene ends with, one past its last step.
fn still_exit_choice<'a>(
    project: &'a vn_core::Project,
    scene: &str,
    view: StillView,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> Result<StillMoment<'a>, String> {
    let scene = project
        .scene(scene)
        .filter(|scene| matches!(scene.exit, vn_core::model::Exit::Choice { .. }))
        .ok_or_else(|| format!("scene `{scene}` does not end with a choice"))?;
    still_story_at_index(
        project,
        scene,
        scene.steps.len(),
        view,
        fonts,
        theme,
        layout,
    )
}

/// `index` one past the last step is the choice the scene ends with.
fn still_story_at_index<'a>(
    project: &'a vn_core::Project,
    scene_ref: &vn_core::model::Scene,
    index: usize,
    view: StillView,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> Result<StillMoment<'a>, String> {
    let (story, at) = settled_story_at(project, scene_ref, index, view, &theme.transitions)?;
    let mut screen = make_still_screen(at.line, at.choice, fonts, theme, layout);
    let choice = crate::stage::ShownChoice {
        options: at.choice_options,
        hidden: at.hidden_options,
        exit: index >= scene_ref.steps.len(),
    };
    if let StoryScreen::Choice { hidden, .. } = &mut screen {
        *hidden = choice.hidden_places();
    }
    let line = || asked_line(&story, &choice);
    sync_question(&mut screen, line, fonts, theme, layout, 1.0);
    Ok(StillMoment {
        story,
        screen,
        choice,
    })
}

/// The story standing settled at step `index` of a scene, and what the
/// player sees there. `index` one past the last step is the scene's end.
/// The scene opens on the stage that `view.lead_in` leaves (empty: a clean
/// stage).
fn settled_story_at<'a>(
    project: &'a vn_core::Project,
    scene_ref: &vn_core::model::Scene,
    index: usize,
    view: StillView,
    transitions: &vn_core::theme::Transitions,
) -> Result<(Story<'a>, vn_core::story::StateAt), String> {
    let scene = scene_ref.id.as_str();
    let chain: Vec<&str> = view.lead_in.iter().map(String::as_str).collect();
    let start =
        vn_core::story::carried_visual(project, &chain).map_err(|error| error.to_string())?;
    let at = if view.all_answers {
        vn_core::story::editing_state_from(project, scene, index, start.as_ref())
    } else {
        vn_core::story::visual_state_from(project, scene, index, start.as_ref())
    }
    .map_err(|error| error.to_string())?;
    let base = Story::start_at(project, scene).map_err(|error| error.to_string())?;
    let mut state = base.state().clone();
    state.step = (index + 1).min(scene_ref.steps.len());
    state.step_id = scene_ref
        .steps
        .get(state.step)
        .map(|step| step.id().to_string())
        .filter(|id| !id.is_empty());
    state.visual = at.visual.clone();
    state.backlog = at.line.clone().into_iter().collect();
    state.pending = None;
    state.finished = at.finished;
    let story = Story::from_state(project, state)
        .map_err(|error| error.to_string())?
        .with_transition_defaults(transitions);
    Ok((story, at))
}

/// What the in-game preview shows; none for the other screens.
fn game_setup(
    project: &vn_core::Project,
    preview_screen: Option<(
        crate::preview::PreviewScreen,
        Option<crate::preview::PreviewState>,
    )>,
) -> Result<Option<crate::preview_states::PreviewStorySetup>, String> {
    let Some((crate::preview::PreviewScreen::Game, state)) = preview_screen else {
        return Ok(None);
    };
    let state = state.unwrap_or(crate::preview::PreviewState::Normal);
    crate::preview_states::setup_for_state(project, state.into()).map(Some)
}

/// The message of the in-game preview's `toast` state, in the words of now.
fn preview_toast(ui: &mut Ui, theme: &Theme) {
    ui.toasts
        .push_normal(theme.strings.toasts.quick_saved.clone(), None);
    ui.toasts.tick(get_time(), TOAST_SECONDS, 1.0, false);
}

/// Build the frozen story + screen for an in-game preview state from the pure
/// `preview_states` setup (first line, first choice, end, or backlog/skip
/// variants) without touching storage.
fn story_from_preview_setup<'a>(
    project: &'a vn_core::Project,
    setup: &crate::preview_states::PreviewStorySetup,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> Result<(Story<'a>, StoryScreen), String> {
    let story = Story::from_state(project, setup.state.clone())
        .map_err(|error| error.to_string())?
        .with_transition_defaults(&theme.transitions);
    let mut screen = frame_screen(&setup.frame, setup.line_seen, fonts, theme, layout);
    let line = || story.question_line();
    sync_question(&mut screen, line, fonts, theme, layout, 1.0);
    Ok((story, screen))
}

/// The story screen of a preview's frame.
fn frame_screen(
    frame: &crate::preview_states::PreviewFrame,
    line_seen: bool,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> StoryScreen {
    use crate::preview_states::PreviewFrame;
    match frame {
        PreviewFrame::Line(line) => {
            let mut screen = make_still_screen(Some((**line).clone()), None, fonts, theme, layout);
            if let StoryScreen::Line(dialogue) = &mut screen {
                dialogue.was_seen = line_seen;
            }
            screen
        }
        PreviewFrame::Choice(options) => {
            make_still_screen(None, Some(options.clone()), fonts, theme, layout)
        }
        PreviewFrame::End { stuck } => StoryScreen::End {
            stuck: stuck.clone(),
        },
    }
}

/// The story after a swap, over the new project and theme, and the frame to
/// build its screen from (none: the screen on show stays). What is shown stays:
/// the stage, the line or the answers, the backlog. The states of the in-game
/// preview (`setup`) are taken again, as a fresh page takes them. A line on
/// show (`line_shown`) is built again: its text and wrapping follow the theme.
fn story_after_swap<'b>(
    story: &Story,
    line_shown: bool,
    setup: Option<&crate::preview_states::PreviewStorySetup>,
    project: &'b vn_core::Project,
    theme: &Theme,
) -> Result<(Story<'b>, Option<crate::preview_states::PreviewFrame>), String> {
    use crate::preview_states::PreviewFrame;
    let (next, frame) = if let Some(setup) = setup {
        let next = Story::from_state(project, setup.state.clone());
        (next, Some(setup.frame.clone()))
    } else if let Ok(next) = story.with_project(project) {
        // A still's backlog ends with the line it shows.
        let line = next.backlog().last().filter(|_| line_shown).cloned();
        let frame = line.map(|line| PreviewFrame::Line(Box::new(line)));
        (Ok(next), frame)
    } else {
        // The scene is gone: the editor asks for another one next.
        (Story::new(project), None)
    };
    let next = next.map_err(|error| error.to_string())?;
    Ok((next.with_transition_defaults(&theme.transitions), frame))
}

/// Puts everything drawn on the stage where `visual` has it, settled.
fn settle_stage(visual: &vn_core::story::VisualState) {
    camera_snap(visual.camera);
    inserts_reset(visual);
    sprite_anims_reset();
    sprites_sync(visual);
    effects_reset(&visual.effects);
    bg_transition_reset();
    scene_transition_finish();
    anim_reset(AnimPhase::Still);
}

/// Apply a queued `swap_project` request: parse + validate project/theme, keep
/// the story where it stands (`story_after_swap`), keep the texture cache
/// (`ui.textures` untouched) and keep the last good frame on any error.
#[allow(clippy::too_many_arguments)]
fn apply_swap_request(
    bundle: &Bundle,
    project: &mut &'static vn_core::Project,
    theme: &mut Theme,
    story: &mut Story<'static>,
    layout: &mut UiLayout,
    ui: &mut Ui,
    preview_screen: Option<(
        crate::preview::PreviewScreen,
        Option<crate::preview::PreviewState>,
    )>,
    fonts: &mut FontRoles,
    player_font: Option<&str>,
    swaps_used: &mut usize,
) -> bool {
    let request = match crate::preview::take_swap_request() {
        Ok(Some(request)) => request,
        Ok(None) => return false,
        Err(error) => {
            crate::preview::report_error(&error);
            return false;
        }
    };
    if *swaps_used >= crate::preview::MAX_SWAPS_PER_PREVIEW {
        // Only report when a real request arrives; never spam every frame.
        crate::preview::report_error("Preview swap limit reached; reloading.");
        return false;
    }
    let (new_project, new_theme, new_screens) =
        match crate::preview::validate_swap(bundle, &request) {
            Ok(value) => value,
            Err(error) => {
                crate::preview::report_error(&error);
                return false;
            }
        };
    if crate::preview::swap_changes_screens(bundle, new_screens.as_ref()) {
        crate::preview::report_error("Preview screens changed; reloading.");
        return false;
    }
    // The files are in the bundle: a page is opened anew when they change.
    let new_fonts = if fonts.spec == new_theme.fonts {
        None
    } else {
        match load_font_roles(bundle, Some(&new_theme)) {
            Ok(mut loaded) => {
                loaded.apply_choice(player_font);
                Some(loaded)
            }
            Err(error) => {
                crate::preview::report_error(&error);
                return false;
            }
        }
    };
    let leaked = Box::leak(Box::new(new_project));
    let new_layout = UiLayout::new(&new_theme, screen_width(), screen_height());
    let shown_seen = match &ui.story_screen {
        StoryScreen::Line(line) => Some(line.was_seen),
        _ => None,
    };
    let drawn_fonts = new_fonts.as_ref().unwrap_or(&*fonts);
    let built = game_setup(leaked, preview_screen).and_then(|setup| {
        let (next, frame) = story_after_swap(
            story,
            shown_seen.is_some(),
            setup.as_ref(),
            leaked,
            &new_theme,
        )?;
        let seen = setup
            .as_ref()
            .map_or(shown_seen.unwrap_or(false), |setup| setup.line_seen);
        let screen =
            frame.map(|frame| frame_screen(&frame, seen, drawn_fonts, &new_theme, &new_layout));
        Ok(((next, screen), setup.is_some_and(|setup| setup.toast)))
    });
    let ((next_story, next_screen), toast) = match built {
        Ok(built) => built,
        Err(error) => {
            crate::preview::report_error(&format!("Preview swap failed: {error}"));
            return false;
        }
    };
    // What runs on the stage goes on, unless the edit put something else there.
    let same_stage = story.visual() == next_story.visual();
    if let Some(new_fonts) = new_fonts {
        *fonts = new_fonts;
    }
    *project = leaked;
    *theme = new_theme;
    *story = next_story;
    if !same_stage {
        settle_stage(story.visual());
    }
    crate::italic::clear_italic_cache();
    clear_caption_cache();
    *layout = new_layout;
    if let Some(screen) = next_screen {
        ui.story_screen = screen;
    }
    if toast {
        preview_toast(ui, theme);
    }
    // A menu preview is drawn from `ui.menu`: rebuild it for the new theme.
    // Story swaps keep no menu, so a closing pause never stays stale.
    let before = ui.menu.take();
    ui.menu = preview_screen.and_then(|(screen, _)| {
        preview_menu(
            screen,
            bundle,
            theme,
            story,
            crate::preview::credits_tab(),
            crate::preview::achievements_tab(),
            crate::preview::help_tab(),
            crate::preview::splash_entry(),
        )
    });
    if let (Some(entry), Some(menu)) = (crate::preview::credits_entry(), ui.menu.as_mut()) {
        preview_scroll_to_credits_entry(menu, bundle, theme, fonts, layout, entry);
    } else if let (
        Some(Menu::Extras {
            tab: old_tab,
            credits_scroll: old,
            ..
        }),
        Some(Menu::Extras {
            tab,
            credits_scroll,
            ..
        }),
    ) = (before, ui.menu.as_mut())
    {
        // Credits that move by themselves go on from where they are.
        if old_tab == *tab {
            *credits_scroll = old;
        }
    }
    ui.auto_wait = 0.0;
    *swaps_used += 1;
    crate::visual_query::reset_text_hidden();
    crate::visual_query::bump_revision();
    true
}

/// Apply every queued live patch before the frame is drawn. Applied patches go
/// to `acks` with their start time and are answered once the frame is drawn; a
/// refused patch is answered at once and changes nothing.
#[cfg(target_arch = "wasm32")]
#[allow(clippy::too_many_arguments)]
fn apply_live_patches(
    bundle: &Bundle,
    theme: &mut Theme,
    layout: &mut UiLayout,
    story: &mut Story<'static>,
    screen: &mut StoryScreen,
    fonts: &FontRoles,
    text_scale: f64,
    acks: &mut Vec<(u64, f64)>,
) {
    use crate::preview::{take_stage_request, StageQueue};
    let mut assets = None;
    while let Some(text) = take_stage_request(StageQueue::LivePatch) {
        let started = get_time();
        let Ok(request) = serde_json::from_str::<serde_json::Value>(&text) else {
            continue;
        };
        let Some(seq) = request.get("seq").and_then(serde_json::Value::as_u64) else {
            continue;
        };
        let assets = assets.get_or_insert_with(|| {
            vn_core::AssetIndex::from_paths(bundle.paths().map(str::to_string))
        });
        let patch = request.get("patch").unwrap_or(&serde_json::Value::Null);
        match crate::stage::apply_patch(theme, story.visual(), assets, patch) {
            Ok(outcome) => {
                if let Some(next) = outcome.theme {
                    *theme = next;
                    *layout = UiLayout::new(theme, screen_width(), screen_height());
                    clear_caption_cache();
                    // A resized box wraps its text again.
                    relayout_dialogue_line(screen, fonts, theme, layout, text_scale);
                    if let (true, StoryScreen::Line(dialogue)) =
                        (crate::preview::still(), &mut *screen)
                    {
                        dialogue.reveal_all();
                    }
                }
                if let Some(next) = outcome.visual {
                    *story.visual_mut() = next;
                    if outcome.camera_changed {
                        camera_snap(story.visual().camera);
                    }
                    if outcome.inserts_changed {
                        inserts_reset(story.visual());
                    }
                }
                crate::visual_query::bump_revision();
                acks.push((seq, started));
            }
            Err(error) => {
                let revision = crate::visual_query::revision();
                let ack = crate::stage::live_ack(seq, revision, Err(&error));
                crate::preview::emit_visual_result(&ack.to_string());
            }
        }
    }
}

/// What the player shows right now, for the editor's story elements.
#[cfg(target_arch = "wasm32")]
fn stage_view(story: &Story, ui: &Ui) -> crate::stage::StageView {
    use crate::stage::{StageFrame, StageView};
    let frame = match &ui.story_screen {
        StoryScreen::Blank => StageFrame::Blank,
        StoryScreen::Line(dialogue) => StageFrame::Line {
            speaker_name: dialogue.speaker.clone(),
            caption: dialogue.caption,
            caption_style: dialogue.caption_style.clone(),
            lines: dialogue.pages.get(dialogue.page).map_or(0, Vec::len),
        },
        StoryScreen::Choice { options, .. } => {
            let mut shown = story
                .state()
                .pending
                .as_ref()
                .map(crate::stage::ShownChoice::from_pending)
                .unwrap_or_else(|| ui.still_choice.clone());
            if shown.options.len() != options.len() {
                shown.options = (0..options.len()).collect();
                shown.hidden = Vec::new();
            }
            StageFrame::Choice(shown)
        }
        StoryScreen::End { .. } => StageFrame::End,
    };
    StageView::from_state(story.state(), frame)
}

/// Name of the built-in font in `font_file` (it is not a project file).
#[cfg(target_arch = "wasm32")]
const BUILTIN_FONT: &str = "builtin";

/// Regular/bold/italic/bold-italic font files of the dialogue, name and ui
/// roles, as the editor's text fields load them.
#[cfg(target_arch = "wasm32")]
fn font_faces(bundle: &Bundle, theme: &Theme) -> [[Option<String>; 4]; 3] {
    // Same fallbacks as `load_font_roles`: the file, the bundled subset, the
    // built-in font. A missing bold/italic face is drawn faux (`None`).
    let exists = |path: &str| bundle.entry_hash(path).is_some();
    let specs = &theme.fonts;
    let dialogue_spec = specs.dialogue.as_ref();
    [
        dialogue_spec,
        specs.name.as_ref().or(dialogue_spec),
        specs.ui.as_ref().or(dialogue_spec),
    ]
    .map(|spec| {
        let face = |face: Option<&vn_core::theme::FontFace>| {
            face.map(|face| face.path.clone())
                .filter(|path| exists(path))
        };
        let regular = spec
            .map(|spec| spec.path.as_str())
            .filter(|path| exists(path))
            .or(Some(FONT_PATH).filter(|path| exists(path)))
            .unwrap_or(BUILTIN_FONT);
        [
            Some(regular.to_string()),
            face(spec.and_then(|spec| spec.bold.as_ref())),
            face(spec.and_then(|spec| spec.italic.as_ref())),
            face(spec.and_then(|spec| spec.bold_italic.as_ref())),
        ]
    })
}

/// Files a letter comes from when a text's own font lacks it, in order: the
/// editor's text field lists them after the font (see `load_font_roles`).
#[cfg(target_arch = "wasm32")]
fn fallback_font_files(bundle: &Bundle) -> Vec<String> {
    let exists = |path: &str| bundle.entry_hash(path).is_some();
    let game = Some(FONT_PATH).filter(|path| exists(path));
    std::iter::once(game.unwrap_or(BUILTIN_FONT))
        .chain(Some(SECOND_FONT_PATH).filter(|path| exists(path)))
        .map(str::to_string)
        .collect()
}

/// Metrics of the line on screen (dialogue box or caption); `None` for
/// anything else.
#[cfg(target_arch = "wasm32")]
fn text_overlay(
    screen: &StoryScreen,
    fonts: &FontRoles,
    bundle: &Bundle,
    theme: &Theme,
    layout: &UiLayout,
    text_scale: f64,
) -> Option<crate::visual_query::TextOverlay> {
    use vn_core::theme::FontRole;
    let StoryScreen::Line(dialogue) = screen else {
        return None;
    };
    let caption = dialogue.caption;
    let caption_style =
        caption.then(|| caption_style_for(theme, dialogue.caption_style.as_deref()));
    let speaker = dialogue.has_speaker();
    let size = dialogue.text_size;
    let role = caption_style
        .as_ref()
        .and_then(|style| style.font)
        .unwrap_or(FontRole::Dialogue);
    // ADV centres its block on the lines of the page: measure it the same way.
    // Captions use their own block geometry, shared with drawing.
    let (first_baseline, line_height) = if let Some(_style) = &caption_style {
        let page_lines = dialogue.pages.get(dialogue.page).map_or(0, Vec::len);
        let geometry = caption_text_geometry(
            theme,
            layout,
            dialogue.caption_style.as_deref(),
            page_lines,
            layout.window_w.max(1.0),
            layout.window_h.max(1.0),
            1,
        );
        (geometry.first_baseline, geometry.line_height)
    } else if theme.dialogue.mode == DialogueMode::Adv {
        let geometry = AdvGeometry::new(theme, layout, speaker, text_scale);
        let lines = dialogue.pages.get(dialogue.page).map_or(1, Vec::len);
        let block = geometry.block_for_lines(lines);
        (geometry.first_text_baseline(block), geometry.line_height)
    } else {
        let geometry = DialogueGeometry::with_text_scale(theme, layout, speaker, text_scale);
        let name_size = layout.font_size(theme.dialogue.name.text.size) as f32;
        (
            geometry.first_text_baseline(speaker, name_size, size as f32),
            geometry.line_height,
        )
    };
    let (ascent, descent) = fonts.for_role(role).line_metrics(size as f32)?;
    let mut end = dialogue.starts.get(dialogue.page).copied().unwrap_or(0);
    let lines = dialogue
        .pages
        .get(dialogue.page)
        .map(Vec::as_slice)
        .unwrap_or(&[])
        .iter()
        .map(|line| {
            let start = line.glyphs.first().map_or(end, |glyph| glyph.char_index);
            end = line
                .glyphs
                .last()
                .map_or(start, |glyph| glyph.char_index + 1);
            (start, end, line.width)
        })
        .collect();
    let faces = font_faces(bundle, theme);
    let spans = crate::stage::text_spans(&dialogue.raw, |font, bold, italic| {
        let role = match font {
            Some("name") => FontRole::Name,
            Some("ui") => FontRole::Ui,
            _ => role,
        };
        let (_, faux_bold, faux_italic) = fonts.resolve_rich(role, bold, italic);
        (faux_bold, faux_italic)
    });
    // ADV quotes are the player's, not the line's: report them apart (see
    // `ingame::adv_display_text`, which adds them to spoken lines only).
    let (quote_open, quote_close, text) = if caption {
        (String::new(), String::new(), dialogue.raw.clone())
    } else {
        ingame::split_adv_quotes(
            &dialogue.raw,
            speaker,
            theme.dialogue.mode,
            &theme.dialogue.adv,
        )
    };
    let color = caption_style
        .as_ref()
        .map(|style| style.color.clone())
        .unwrap_or_else(|| theme.dialogue.text.color.clone());
    let align = caption_style.as_ref().map(|style| match style.align {
        vn_core::theme::Align::Left => "left",
        vn_core::theme::Align::Center => "center",
        vn_core::theme::Align::Right => "right",
    });
    let letter_spacing = caption_style
        .as_ref()
        .map(|style| layout.w(style.letter_spacing))
        .unwrap_or(0.0);
    Some(crate::visual_query::TextOverlay {
        text,
        quote_open,
        quote_close,
        caption,
        crowded: false,
        font_role: role,
        color,
        align,
        letter_spacing,
        first_baseline,
        size,
        line_height,
        ascent,
        descent,
        lines,
        faces,
        fallbacks: fallback_font_files(bundle),
        spans,
    })
}

/// Answer font requests with the file's bytes, so the editor can draw its text
/// field in the player's own font (`new FontFace(name, bytes)`).
#[cfg(target_arch = "wasm32")]
fn service_font_requests(bundle: &Bundle, theme: &Theme) {
    use crate::preview::{take_stage_request, StageQueue};
    use crate::stage::{plan_font, FontPlan};
    while let Some(text) = take_stage_request(StageQueue::Font) {
        let Ok(request) = serde_json::from_str::<serde_json::Value>(&text) else {
            continue;
        };
        let file = request["file"].as_str().unwrap_or_default();
        let mut answer = serde_json::json!({
            "type": "vn-preview-font-result",
            "seq": request["seq"],
            "file": file,
        });
        let is_font = file == FONT_PATH
            || file == SECOND_FONT_PATH
            || crate::stage::theme_font_files(theme).any(|f| f == file);
        let (hash, bytes) = if file == BUILTIN_FONT {
            (Some(BUILTIN_FONT), Some(FONT_BYTES.to_vec()))
        } else if is_font {
            (bundle.entry_hash(file), bundle.asset(file).ok().flatten())
        } else {
            (None, None)
        };
        let bytes = bytes.unwrap_or_default();
        let hash = hash.filter(|_| !bytes.is_empty());
        answer["hash"] = serde_json::json!(hash);
        match plan_font(file, hash, request["have"].as_str(), bytes.len()) {
            FontPlan::Send => {
                crate::preview::emit_stage_bytes(&answer.to_string(), &bytes);
                continue;
            }
            FontPlan::Unchanged => answer["unchanged"] = serde_json::json!(true),
            FontPlan::Refuse(error) => answer["error"] = serde_json::json!(error),
        }
        crate::preview::emit_visual_result(&answer.to_string());
    }
}

/// Render at most one requested still off screen and answer with a JPEG under
/// the save-thumbnail byte caps. The visible stage is not touched.
#[cfg(target_arch = "wasm32")]
#[allow(clippy::too_many_arguments)]
fn service_still(
    project: &vn_core::Project,
    bundle: &Bundle,
    textures: &mut Textures,
    fonts: &FontRoles,
    theme: &Theme,
    persistent: &Persistent,
    cache: &mut crate::stage::StillCache,
    own_fonts: &mut Option<(vn_core::theme::Fonts, FontRoles)>,
    size: (f32, f32),
) {
    use crate::preview::{emit_stage_bytes, emit_visual_result, take_stage_request, StageQueue};
    let Some(text) = take_stage_request(StageQueue::MomentStill) else {
        return;
    };
    let Ok(request) = serde_json::from_str::<serde_json::Value>(&text) else {
        return;
    };
    let mut answer = serde_json::json!({
        "type": "vn-preview-moment-still-result",
        "seq": request["seq"],
    });
    let result = answer_still(
        &request, project, bundle, textures, fonts, theme, persistent, cache, own_fonts, size,
    );
    match result {
        Ok((key, bytes)) => {
            answer["key"] = serde_json::json!(key);
            match bytes {
                Some(bytes) => emit_stage_bytes(&answer.to_string(), &bytes),
                None => {
                    answer["unchanged"] = serde_json::json!(true);
                    emit_visual_result(&answer.to_string());
                }
            }
        }
        Err(error) => {
            answer["error"] = serde_json::json!(error);
            emit_visual_result(&answer.to_string());
        }
    }
}

/// The still's content key and its JPEG, or no bytes when the editor has them.
#[cfg(target_arch = "wasm32")]
#[allow(clippy::too_many_arguments)]
fn answer_still(
    request: &serde_json::Value,
    project: &vn_core::Project,
    bundle: &Bundle,
    textures: &mut Textures,
    fonts: &FontRoles,
    theme: &Theme,
    persistent: &Persistent,
    cache: &mut crate::stage::StillCache,
    own_fonts: &mut Option<(vn_core::theme::Fonts, FontRoles)>,
    size: (f32, f32),
) -> Result<(String, Option<Vec<u8>>), String> {
    use crate::stage::{parse_still, plan_still, StillPlan};
    let assets = vn_core::AssetIndex::from_paths(bundle.paths().map(str::to_string));
    let parsed = parse_still(request, &assets)?;
    let theme = parsed.theme.as_ref().unwrap_or(theme);
    // The player's fonts are those of the theme it shows. A style with fonts of
    // its own gets a second set, kept until a still needs another one.
    let fonts = if fonts.spec == theme.fonts {
        fonts
    } else {
        if own_fonts.as_ref().map(|(spec, _)| spec) != Some(&theme.fonts) {
            let loaded = load_font_roles(bundle, Some(theme))?;
            *own_fonts = Some((theme.fonts.clone(), loaded));
        }
        own_fonts.as_ref().map_or(fonts, |(_, roles)| roles)
    };
    let layout = UiLayout::new(theme, size.0, size.1);
    let still = still_scene(
        &parsed.subject,
        project,
        bundle,
        persistent,
        fonts,
        theme,
        &layout,
    )?;
    let key = still_key(&still, bundle, theme, parsed.large, size);
    let bytes = match plan_still(cache, &key, request["have"].as_str()) {
        StillPlan::Unchanged => None,
        StillPlan::Cached(bytes) => Some(bytes),
        StillPlan::Render => {
            let bytes = render_still(
                &still,
                bundle,
                textures,
                fonts,
                theme,
                &layout,
                parsed.large,
                size,
            )
            .ok_or_else(|| "the still could not be rendered".to_string())?;
            cache.insert(key.clone(), bytes.clone());
            Some(bytes)
        }
    };
    Ok((key, bytes))
}

/// Everything one still draws, resolved but not drawn yet.
#[cfg(target_arch = "wasm32")]
struct StillScene<'a> {
    moment: StillMoment<'a>,
    /// The previewed screen; its menu is built only when it is really drawn.
    screen: Option<crate::preview::PreviewScreen>,
    persistent: Persistent,
    quick_enabled: Vec<bool>,
    drawer: DrawerState,
    toast: bool,
}

#[cfg(target_arch = "wasm32")]
fn still_scene<'a>(
    subject: &crate::stage::StillSubject,
    project: &'a vn_core::Project,
    bundle: &Bundle,
    persistent: &Persistent,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> Result<StillScene<'a>, String> {
    use crate::preview::PreviewScreen;
    use crate::stage::StillSubject;
    let moment_at = |scene: &str, step: Option<&str>, lead_in: &[String]| {
        still_story_at(
            project,
            scene,
            step,
            StillView::player(lead_in),
            fonts,
            theme,
            layout,
        )
    };
    let mut has_quick_save = true;
    let mut toast = false;
    let mut drawer = DrawerState::default();
    let (moment, screen) = match subject {
        StillSubject::Moment {
            scene,
            step,
            lead_in,
        } => (moment_at(scene, step.as_deref(), lead_in)?, None),
        StillSubject::ExitChoice { scene, lead_in } => (
            still_exit_choice(
                project,
                scene,
                StillView::player(lead_in),
                fonts,
                theme,
                layout,
            )?,
            None,
        ),
        StillSubject::Screen { screen, state } => {
            let start = project.meta.start_scene.as_str();
            let moment = match screen {
                PreviewScreen::Game => {
                    let setup = crate::preview_states::setup_for_state(project, *state)?;
                    has_quick_save = setup.quick_save_exists;
                    toast = setup.toast;
                    let (story, screen) =
                        story_from_preview_setup(project, &setup, fonts, theme, layout)?;
                    StillMoment {
                        story,
                        screen,
                        choice: Default::default(),
                    }
                }
                PreviewScreen::Pause | PreviewScreen::Backlog => {
                    let step = crate::preview::first_narrative_step_id(project, start);
                    moment_at(start, step.as_deref(), &[])?
                }
                _ => StillMoment {
                    story: Story::new(project)
                        .map_err(|error| error.to_string())?
                        .with_transition_defaults(&theme.transitions),
                    screen: StoryScreen::Blank,
                    choice: Default::default(),
                },
            };
            // Without splash screens the preview shows the title too.
            let no_splash = *screen == PreviewScreen::Splash
                && bundle
                    .screens()
                    .and_then(screens_ui::splash_start)
                    .is_none();
            let shown = if no_splash {
                PreviewScreen::Title
            } else {
                *screen
            };
            (moment, Some(shown))
        }
    };
    // A screen looks the same whoever asks: never the author's own play-through.
    let persistent = match screen {
        Some(_) => {
            let mut fresh = Persistent::default();
            fresh.settings.text_speed = normalize_loaded_text_speed(fresh.settings.text_speed);
            fresh.reconcile(project);
            fresh
        }
        None => persistent.clone(),
    };
    let quick_enabled = quick_button_enabled(
        theme,
        quick_context(
            &moment.screen,
            &persistent.settings,
            moment.story.backlog().len(),
            has_quick_save,
            true,
        ),
    );
    if crate::preview::game_preview_drawer_open(theme.quick_bar.mode, screen) {
        if let Some(first) = quick_enabled.iter().position(|enabled| *enabled) {
            drawer.open = true;
            drawer.anim = 1.0;
            drawer.focus = Some(first);
        }
    }
    Ok(StillScene {
        moment,
        screen,
        persistent,
        quick_enabled,
        drawer,
        toast,
    })
}

/// Content key of a still: everything its picture depends on.
#[cfg(target_arch = "wasm32")]
fn still_key(
    still: &StillScene,
    bundle: &Bundle,
    theme: &Theme,
    large: bool,
    (sw, sh): (f32, f32),
) -> String {
    let story = &still.moment.story;
    let visual = serde_json::to_string(story.visual()).unwrap_or_default();
    let theme = serde_json::to_string(theme).unwrap_or_default();
    let screen = match &still.moment.screen {
        StoryScreen::Blank => "blank".to_string(),
        StoryScreen::Line(line) => format!(
            "line {:?} {:?} {:?} {:?}",
            line.speaker, line.name_color, line.raw, line.caption_style
        ),
        StoryScreen::Choice { options, .. } => {
            let texts: Vec<&str> = options.iter().map(|option| option.text.as_str()).collect();
            format!("choice {texts:?}")
        }
        StoryScreen::End { stuck } => format!("end {stuck:?}"),
    };
    // Menus also show the game's title, the history and the texts and pictures
    // of `screens.json`.
    let menu = match still.screen {
        Some(id) => format!(
            "{} {} {:?} {}",
            id.id(),
            still.toast,
            story.project().meta.title,
            serde_json::to_string(&(story.backlog(), bundle.screens())).unwrap_or_default()
        ),
        None => String::new(),
    };
    // An animation's picture is its atlas, so the manifest counts as a document
    // whenever the still shows an animated asset.
    let documents = [visual.as_str(), &theme, &menu];
    let animations = if documents.iter().any(|text| text.contains(".anim.json")) {
        format!("{:?}", bundle.entry_hash("animations.json"))
    } else {
        String::new()
    };
    let assets = crate::stage::referenced_assets(
        &documents,
        bundle
            .paths()
            .filter_map(|path| Some((path, bundle.entry_hash(path)?))),
    );
    let frame = format!(
        "{large} {:?} {} {sw}x{sh}",
        still.quick_enabled, still.persistent.settings.text_scale
    );
    crate::stage::content_key([
        visual.as_str(),
        &theme,
        &screen,
        &menu,
        &animations,
        &assets,
        &frame,
    ])
}

/// Cached Extras tab text widths for the wasm preview (theme/language/window
/// changes invalidate it; the tab spec and `UiLayout` are its other inputs).
#[cfg(target_arch = "wasm32")]
struct ExtrasTabWidthsCache {
    labels: Vec<String>,
    font: Option<vn_core::theme::FontRole>,
    size_bits: u64,
    window: [u32; 3],
    widths: Vec<f32>,
}

/// State of the visible stage that drawing a still would disturb.
#[cfg(target_arch = "wasm32")]
struct OffScreen {
    text_hidden: bool,
    hidden_choice: Option<usize>,
    settings_tab: usize,
}

#[cfg(target_arch = "wasm32")]
impl OffScreen {
    fn begin() -> Self {
        OFF_SCREEN.with(|cell| cell.set(true));
        let text_hidden = crate::visual_query::text_hidden();
        let hidden_choice = crate::visual_query::hidden_choice();
        crate::visual_query::reset_text_hidden();
        OffScreen {
            text_hidden,
            hidden_choice,
            settings_tab: SETTINGS_TAB.with(|cell| cell.replace(0)),
        }
    }
}

#[cfg(target_arch = "wasm32")]
impl Drop for OffScreen {
    fn drop(&mut self) {
        SETTINGS_TAB.with(|cell| cell.set(self.settings_tab));
        crate::visual_query::set_text_hidden(self.text_hidden);
        crate::visual_query::set_hidden_choice(self.hidden_choice);
        OFF_SCREEN.with(|cell| cell.set(false));
    }
}

#[cfg(target_arch = "wasm32")]
#[allow(clippy::too_many_arguments)]
fn render_still(
    still: &StillScene,
    bundle: &Bundle,
    textures: &mut Textures,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    large: bool,
    (sw, sh): (f32, f32),
) -> Option<Vec<u8>> {
    // Submit the visible frame first: loading an atlas below may evict a
    // texture it has queued.
    let flush = || unsafe { get_internal_gl().flush() };
    flush();
    let story = &still.moment.story;
    let visual = story.visual();
    let sprites = visual.sprites_in_draw_order();
    for path in visual
        .background
        .iter()
        .chain(
            sprites
                .iter()
                .filter_map(|(_, sprite)| sprite.asset.as_ref()),
        )
        .chain(visual.inserts.values().filter_map(|i| i.asset.as_ref()))
    {
        textures.preload_animation(bundle, path);
    }
    let menu = still.screen.and_then(|screen| {
        let menu = preview_menu(screen, bundle, theme, story, false, false, 0, 0)?;
        prewarm_slot_pages_text(&menu, fonts, theme, layout);
        screens_ui::prewarm_menu_text(&menu, bundle.screens(), fonts, theme, layout);
        Some(menu)
    });
    // Twice the thumbnail width, so downscaling smooths the edges.
    let width: u32 = if large { 640 } else { 320 };
    let height = ((width as f32 * sh / sw.max(1.0)).round() as u32).max(2);
    let target = crate::blur::acquire_rt(width, height)?;
    let guard = OffScreen::begin();
    // The slanted-text cache does not know one font set from another.
    crate::italic::clear_italic_cache();
    let persistent = &still.persistent;
    world_camera(&target, sw, sh);
    clear_background(BLACK);
    if !matches!(menu, Some(Menu::Title { .. } | Menu::Splash { .. })) {
        let backdrop = &theme.menus.chrome.backdrop;
        let blurred = menu.as_ref().is_some_and(Menu::over_game)
            && crate::blur::backdrop_mode(backdrop.game_frame_blur, backdrop.game_frame_dim)
                == crate::blur::BackdropMode::Blur;
        let capture = blurred
            .then(|| crate::blur::backdrop_begin(sw.round() as u32, sh.round() as u32))
            .flatten();
        let world_target = capture.as_ref().map_or(&target, |capture| capture.source());
        let snapshot = WorldSnapshot {
            visual: visual.clone(),
            effects: visual.effects.clone(),
            camera: visual.camera,
            shake: (0.0, 0.0),
        };
        world_camera(world_target, sw, sh);
        render_world_snapshot(
            &snapshot,
            world_target,
            fonts,
            bundle,
            textures,
            theme,
            layout,
            persistent,
            false,
            sw,
            sh,
        );
        // A blur effect leaves the default camera active.
        world_camera(world_target, sw, sh);
        draw_story_ui(
            &still.moment.screen,
            false,
            None,
            fonts,
            theme,
            layout,
            bundle,
            textures,
            sw,
            sh,
            true,
            persistent.settings.text_scale as f64,
        );
        if let Some(capture) = capture {
            capture.finish_onto(
                backdrop.game_frame_blur,
                || world_camera(&target, sw, sh),
                sw,
                sh,
            );
        }
    }
    if layout.area.x > 0.0 || layout.area.y > 0.0 {
        draw_letterbox(theme, layout, sw, sh);
    }
    match &menu {
        Some(menu) => draw_menu(
            story, menu, persistent, fonts, bundle, textures, theme, layout, sw, sh,
        ),
        None => draw_ingame_quick_bar(
            &still.moment.screen,
            false,
            &still.drawer,
            &still.quick_enabled,
            &persistent.settings,
            false,
            fonts,
            theme,
            layout,
            bundle,
            textures,
            sw,
            sh,
        ),
    }
    if still.toast {
        draw_toast(
            &theme.strings.toasts.quick_saved,
            None,
            fonts,
            theme,
            layout,
            bundle,
            textures,
            true,
            TOAST_SECONDS,
            &[],
        );
    }
    flush();
    set_default_camera();
    crate::italic::clear_italic_cache();
    drop(guard);
    let image = target.texture.get_texture_data();
    crate::blur::release_rt(width, height, target);
    // The GPU returns the bottom row first.
    let pixels = flip_vertical(&image.bytes, image.width as usize, image.height as usize);
    let rgba = image::RgbaImage::from_raw(image.width as u32, image.height as u32, pixels)?;
    crate::thumbnail::encode_frame_for_size(&rgba, large)
}

/// «Как видит игрок» on a zones moment (#hmr64dus): the still stands one past
/// its step (`settled_story_at`); that step becomes the pending hotspots step,
/// so its zones take input and draw hover as in play. Other stills stay
/// pictures: nothing pending, as before.
fn still_play_hotspots(story: &mut Story, play: bool) {
    if play {
        let index = story.state().step.saturating_sub(1);
        story.preview_pending_hotspots(index);
    }
}

/// Consume a queued still-frame request in preview (no page reload).
fn apply_still_request<'a>(
    project: &'a vn_core::Project,
    story: &mut Story<'a>,
    ui: &mut Ui,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> bool {
    let Some(request) = crate::preview::take_request() else {
        return false;
    };
    if !request.still {
        return false;
    }
    // Another moment: the scrubbed effect is over.
    scrub_clear();
    let moment = if request.exit {
        still_exit_choice(
            project,
            &request.scene,
            StillView::asked(&request),
            fonts,
            theme,
            layout,
        )
    } else {
        still_story_at(
            project,
            &request.scene,
            request.step.as_deref(),
            StillView::asked(&request),
            fonts,
            theme,
            layout,
        )
    };
    match moment {
        Ok(moment) => {
            *story = moment.story;
            ui.story_screen = moment.screen;
            ui.still_choice = moment.choice;
            // `play` is never set with `exit` (preview::parse_query).
            ui.still_play = request.play;
            still_play_hotspots(story, request.play);
            ui.menu = None;
            ui.auto_wait = 0.0;
            settle_stage(story.visual());
            crate::visual_query::reset_text_hidden();
            crate::visual_query::bump_revision();
            true
        }
        Err(error) => {
            crate::preview::report_error(&error);
            false
        }
    }
}

// ---- The editor's scrub bar (preview only, `effect_scrub_version`) ----
//
// The stage shows one step's effect part-way: the moment before is built
// settled, the step starts its effects exactly as in play (theme defaults
// included), and every animation is advanced by `t` ms and then held there.
// Frames advance nothing while a scrub is shown; the next still request ends
// it. Reduce motion and skip don't apply: the editor asked for this frame.

thread_local! {
    /// How far into the scrubbed effect the stage stands, in ms.
    static SCRUB_AT: std::cell::Cell<Option<f64>> = const { std::cell::Cell::new(None) };
}

fn scrub_at() -> Option<f64> {
    SCRUB_AT.with(|cell| cell.get())
}

fn scrub_clear() {
    SCRUB_AT.with(|cell| cell.set(None));
}

/// The clock camera moves and shakes run on, in seconds. While scrubbing it
/// is the scrub time, so an effect started at 0 stands where `t` puts it.
fn anim_clock() -> f64 {
    match scrub_at() {
        Some(ms) => ms / 1000.0,
        None => get_time(),
    }
}

/// The story with the step `step_id` just applied, its effects `t_ms` in, and
/// the effect's length in ms (0 when the step starts nothing that moves).
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn scrub_moment<'a>(
    project: &'a vn_core::Project,
    scene_id: &str,
    step_id: &str,
    lead_in: &[&str],
    t_ms: f64,
    transitions: &vn_core::theme::Transitions,
) -> Result<(Story<'a>, f64), String> {
    let scene = project
        .scenes
        .get(scene_id)
        .ok_or_else(|| format!("unknown scene `{scene_id}`"))?;
    let index = scene
        .steps
        .iter()
        .position(|step| step.id() == step_id)
        .ok_or_else(|| format!("unknown step `{step_id}`"))?;
    // The same start as "Play from here": the stage the scenes leading in and
    // the earlier steps built.
    let state = vn_core::story::play_start_state(project, scene_id, index, lead_in)
        .map_err(|error| error.to_string())?;
    let mut story = Story::from_state(project, state)
        .map_err(|error| error.to_string())?
        .with_transition_defaults(transitions);
    // Settle whatever was running, then stand in the moment before.
    let before = story.visual().clone();
    scene_transition_finish();
    bg_transition_reset();
    CURRENT_BG.with(|cell| *cell.borrow_mut() = before.background.clone());
    sprite_anims_reset();
    sprites_sync(&before);
    inserts_reset(&before);
    effects_reset(&before.effects);
    camera_snap(before.camera);
    SCRUB_AT.with(|cell| cell.set(Some(0.0)));

    let event = story.advance();
    if story.state().step != index + 1 {
        // The step makes no event of its own (or the story moved on).
        scrub_clear();
        return Err(format!("step `{step_id}` has no effect to show part-way"));
    }
    let defaults = vn_core::transitions::TransitionDefaults::from_theme(transitions);
    scrub_start(event, &before, &defaults);
    let length = scrub_length();
    let t = if t_ms.is_finite() {
        t_ms.clamp(0.0, length)
    } else {
        0.0
    };
    bg_transition_tick(t, false);
    sprite_anims_tick(t, false);
    inserts_tick(t, false);
    effects_tick(t);
    SCRUB_AT.with(|cell| cell.set(Some(t)));
    Ok((story, length))
}

/// Start the step's effects as `pump` does, never instant.
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn scrub_start(
    event: Event,
    before: &vn_core::story::VisualState,
    defaults: &vn_core::transitions::TransitionDefaults,
) {
    match event {
        Event::Background { transition, .. } => {
            if transition.kind != vn_core::model::TransitionKind::None
                && transition.duration_ms > 0.0
            {
                bg_transition_start(before.background.clone(), &transition, false);
            }
        }
        Event::Show {
            character,
            expression,
            position,
            scale,
            asset,
            keep_layer,
            transition,
            move_transition,
            expression_transition,
        } => sprite_show(
            character,
            expression,
            position,
            scale,
            asset,
            &transition,
            &move_transition,
            &expression_transition,
            false,
            keep_layer,
        ),
        Event::Hide {
            character,
            transition,
        } => sprite_hide(character, &transition, false),
        Event::InsertShow {
            insert,
            asset,
            character,
            expression,
            position,
            width,
            height,
            style,
            z,
            transition,
        } => insert_show(
            vn_core::model::InsertState {
                insert,
                asset,
                character,
                expression,
                position,
                width,
                height,
                style,
                z,
            },
            transition,
            &vn_core::transitions::insert_fallback(Some(&defaults.show)),
            false,
        ),
        Event::InsertHide { insert, transition } => insert_hide(
            &insert,
            transition,
            &vn_core::transitions::insert_fallback(Some(&defaults.hide)),
            false,
        ),
        Event::Camera {
            zoom,
            x,
            y,
            duration_ms,
            easing,
            ..
        } => camera_animate(zoom, x, y, duration_ms, easing, false),
        Event::CameraShake {
            strength,
            duration_ms,
        } => camera_shake(strength, duration_ms),
        Event::SceneEffect {
            effects,
            duration_ms,
            easing,
        } => effects_start(effects, duration_ms, easing, false),
        _ => {}
    }
}

/// The longest effect now running, in ms.
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn scrub_length() -> f64 {
    let running = |t: &crate::element_transitions::ElementTransition| {
        if t.finished {
            0.0
        } else {
            t.transition.duration_ms
        }
    };
    let sprites = SPRITE_ANIMS.with(|cell| {
        cell.borrow()
            .values()
            .map(|anim| running(&anim.trans).max(anim.expr.as_ref().map_or(0.0, running)))
            .fold(0.0, f64::max)
    });
    let inserts = INSERTS.with(|cell| {
        cell.borrow()
            .iter()
            .map(|anim| running(&anim.trans))
            .fold(0.0, f64::max)
    });
    let background =
        BG_TRANSITION.with(|cell| cell.borrow().as_ref().map_or(0.0, |bg| bg.duration_ms));
    let effects = EFFECTS.with(|cell| cell.borrow().running_ms());
    let camera = CAMERA.with(|cell| {
        let cam = cell.borrow();
        (cam.duration * 1000.0).max(cam.shake.map_or(0.0, |(_, duration, _)| duration * 1000.0))
    });
    [sprites, inserts, background, effects, camera]
        .into_iter()
        .fold(0.0, f64::max)
}

// ---- Scene change scrub (preview only, `scene_transition_scrub_version`) ----
//
// The stage shows a scene enter/exit transition part-way: the outgoing
// scene's moment and the incoming scene's moment are both built settled, the
// transition resolves as in play (route override > source exit > target enter
// > theme) and is held `t` ms in. With no outgoing scene (the start scene)
// the old side is the theme's transition colour.

thread_local! {
    /// The outgoing side of a scrubbed scene change that starts from nothing.
    static SCENE_FROM_COLOR: RefCell<Option<Color>> = const { RefCell::new(None) };
}

/// One side of a scrubbed scene change: a scene and the step of its moment.
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
struct SceneSide<'r> {
    scene: &'r str,
    step: &'r str,
    /// The outgoing side: the ways into the incoming scene, oldest first, the
    /// last one out of this scene (`still_lead_in_version` 2). Empty: this
    /// scene opens clean and is left at its end, as before.
    lead_in: &'r [&'r str],
}

#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn side_index(scene: &vn_core::model::Scene, step: &str, last: bool) -> Result<usize, String> {
    if step.is_empty() {
        return Ok(if last {
            scene.steps.len().saturating_sub(1)
        } else {
            0
        });
    }
    scene
        .steps
        .iter()
        .position(|item| item.id() == step)
        .ok_or_else(|| format!("unknown step `{step}` in scene `{}`", scene.id))
}

/// The step the outgoing side is left from; none at the scene's end.
fn left_from<'r>(side: Option<&SceneSide<'r>>) -> Option<&'r str> {
    let way = side?.lead_in.last()?;
    vn_core::story::LeadIn::parse(way).step
}

/// What the outgoing side of a scrubbed scene change shows.
fn outgoing_visual(
    project: &vn_core::Project,
    side: &SceneSide<'_>,
    index: usize,
) -> Result<vn_core::story::VisualState, String> {
    use vn_core::story::{carried_visual, leaving_visual, visual_state_from, LeadIn};
    let (way, before) = match side.lead_in.split_last() {
        Some((way, before)) => (Some(LeadIn::parse(way)), before),
        None => (None, side.lead_in),
    };
    let start = carried_visual(project, before).map_err(|error| error.to_string())?;
    match way.filter(|way| way.step.is_some()) {
        Some(way) => leaving_visual(project, way, start.as_ref()),
        None => visual_state_from(project, side.scene, index, start.as_ref()).map(|at| at.visual),
    }
    .map_err(|error| error.to_string())
}

/// The transition the way out itself asks for, as in play: a jump's own, or
/// that of answer `option` of the choice (the step's, or the scene's end). A
/// zone has none.
fn route_transition<'s>(
    scene: &'s vn_core::model::Scene,
    step: Option<&str>,
    option: Option<usize>,
) -> Result<Option<&'s vn_core::model::Transition>, String> {
    use vn_core::model::{Exit, Step};
    let step = step.and_then(|id| scene.steps.iter().find(|step| step.id() == id));
    let missing = |option| format!("scene `{}` has no answer {option}", scene.id);
    Ok(match (step, option) {
        (Some(Step::Jump { transition, .. }), _) => transition.as_ref(),
        (Some(Step::Choice { options, .. }), Some(option)) => options
            .get(option)
            .ok_or_else(|| missing(option))?
            .transition
            .as_ref(),
        (None, Some(option)) => match &scene.exit {
            Exit::Choice { options } => options
                .get(option)
                .ok_or_else(|| missing(option))?
                .transition
                .as_ref(),
            _ => None,
        },
        _ => None,
    })
}

/// The scene change from `from` (None: from the theme colour) to `to`, with
/// the route of `from`'s choice exit (`option`), `t_ms` in. Returns the
/// incoming story and the transition's length in ms (0 when it is instant).
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn scene_scrub_moment<'a>(
    project: &'a vn_core::Project,
    from: Option<SceneSide<'_>>,
    to: SceneSide<'_>,
    option: Option<usize>,
    t_ms: f64,
    transitions: &vn_core::theme::Transitions,
) -> Result<(Story<'a>, f64), String> {
    let to_scene = project
        .scene(to.scene)
        .ok_or_else(|| format!("unknown scene `{}`", to.scene))?;
    let to_index = side_index(to_scene, to.step, false)?;
    let outgoing = match &from {
        Some(side) => {
            let scene = project
                .scene(side.scene)
                .ok_or_else(|| format!("unknown scene `{}`", side.scene))?;
            let index = side_index(scene, side.step, true)?;
            let visual = outgoing_visual(project, side, index)?;
            Some((scene, index, visual))
        }
        None => None,
    };
    let explicit = match &outgoing {
        Some((scene, _, _)) => route_transition(scene, left_from(from.as_ref()), option)?,
        None => None,
    };
    let defaults = vn_core::transitions::TransitionDefaults::from_theme(transitions);
    let transition = vn_core::transitions::resolve_scene_change(
        explicit,
        outgoing
            .as_ref()
            .and_then(|(scene, _, _)| scene.exit_transition.as_ref()),
        to_scene.enter_transition.as_ref(),
        Some(&defaults.scene),
    );
    // The incoming moment as play reaches it: from the outgoing moment through
    // the ending, so what stays on the stage across a scene change (the
    // background, the characters) stays. From nothing: the scene's own start.
    let story = match &outgoing {
        Some(_) if from.as_ref().is_some_and(|side| !side.lead_in.is_empty()) => {
            let lead_in: Vec<String> = from
                .iter()
                .flat_map(|side| side.lead_in.iter().map(|entry| entry.to_string()))
                .collect();
            settled_story_at(
                project,
                to_scene,
                to_index,
                StillView {
                    lead_in: &lead_in,
                    ..StillView::default()
                },
                transitions,
            )?
            .0
        }
        Some((scene, index, _)) => scene_change_into(
            project,
            scene,
            *index,
            option,
            to_scene,
            to_index,
            transitions,
        )?,
        None => {
            settled_story_at(
                project,
                to_scene,
                to_index,
                StillView::default(),
                transitions,
            )?
            .0
        }
    };

    // Settle whatever was running, then stand in the incoming moment.
    let incoming = story.visual().clone();
    scrub_clear();
    scene_transition_finish();
    bg_transition_reset();
    CURRENT_BG.with(|cell| *cell.borrow_mut() = incoming.background.clone());
    sprite_anims_reset();
    sprites_sync(&incoming);
    inserts_reset(&incoming);
    effects_reset(&incoming.effects);
    camera_snap(incoming.camera);

    let length = if transition.kind == vn_core::model::TransitionKind::None {
        0.0
    } else {
        transition.duration_ms.max(0.0)
    };
    let t = if t_ms.is_finite() {
        t_ms.clamp(0.0, length)
    } else {
        0.0
    };
    if t < length {
        match outgoing {
            Some((_, _, visual)) => SCENE_SNAPSHOT.with(|cell| {
                *cell.borrow_mut() = Some(WorldSnapshot {
                    effects: visual.effects.clone(),
                    camera: visual.camera,
                    shake: (0.0, 0.0),
                    visual,
                })
            }),
            None => {
                let color =
                    parse_hex_color(&transitions.color).unwrap_or(Color::from_rgba(0, 0, 0, 255));
                SCENE_FROM_COLOR.with(|cell| *cell.borrow_mut() = Some(color));
            }
        }
        let mut playback = crate::player_transitions::Playback::start(transition, false);
        playback.tick(t, false);
        SCENE_TRANSITION.with(|cell| *cell.borrow_mut() = Some(playback));
    }
    SCRUB_AT.with(|cell| cell.set(Some(t)));
    Ok((story, length))
}

/// Play on from `from`'s settled moment at `from_index` through its ending
/// (answer `option`, or the first one shown) into `to`, until `to`'s step
/// `to_index` is applied. Falls back to `to`'s own start when the ending leads
/// elsewhere (a branch that picks another scene with default variables).
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn scene_change_into<'a>(
    project: &'a vn_core::Project,
    from: &vn_core::model::Scene,
    from_index: usize,
    option: Option<usize>,
    to: &vn_core::model::Scene,
    to_index: usize,
    transitions: &vn_core::theme::Transitions,
) -> Result<Story<'a>, String> {
    let (mut story, _) =
        settled_story_at(project, from, from_index, StillView::default(), transitions)?;
    let mut crossed = false;
    for _ in 0..4096 {
        if crossed && story.state().step > to_index {
            break;
        }
        if story.is_finished() {
            break;
        }
        let event = story.advance();
        match event {
            Event::SceneChange { to: ref target, .. } => {
                if target != &to.id {
                    break;
                }
                crossed = true;
            }
            Event::Choice { .. } => {
                if crossed && story.state().step > to_index {
                    break;
                }
                // Before the scene change: the answer that leads there. Inside
                // the new scene: the first one, like the editor's stills.
                let pick = match (crossed, option, &story.state().pending) {
                    (false, Some(option), Some(pending)) if pending.step.is_none() => pending
                        .options
                        .iter()
                        .position(|&original| original == option)
                        .unwrap_or(0),
                    _ => 0,
                };
                let _ = story.choose(pick);
            }
            Event::Hotspots { .. } => {
                if crossed && story.state().step > to_index {
                    break;
                }
                let _ = story.choose_hotspot(0);
            }
            Event::End => break,
            _ => {}
        }
    }
    if !crossed || story.current_scene() != to.id {
        return Ok(settled_story_at(project, to, to_index, StillView::default(), transitions)?.0);
    }
    let mut state = story.state().clone();
    state.pending = None;
    state.finished = false;
    Ok(Story::from_state(project, state)
        .map_err(|error| error.to_string())?
        .with_transition_defaults(transitions))
}

/// How far a held scene change stands, in ms (tests).
#[cfg(test)]
fn scene_scrub_elapsed() -> Option<f64> {
    SCENE_TRANSITION.with(|cell| cell.borrow().as_ref().map(|p| p.elapsed_ms))
}

/// Serve one `vn-preview-scrub` request: show the step part-way, answer with
/// the effect's length.
#[cfg(target_arch = "wasm32")]
fn apply_scrub_request<'a>(
    project: &'a vn_core::Project,
    story: &mut Story<'a>,
    ui: &mut Ui,
    theme: &Theme,
) {
    use crate::preview::{emit_visual_result, take_stage_request, StageQueue};
    let Some(text) = take_stage_request(StageQueue::Scrub) else {
        return;
    };
    let Ok(request) = serde_json::from_str::<serde_json::Value>(&text) else {
        return;
    };
    let mut answer = serde_json::json!({
        "type": "vn-preview-scrub-result",
        "seq": request["seq"],
    });
    let t_ms = request["t_ms"].as_f64().unwrap_or(0.0);
    // `to_scene`: a scene change (`scene_transition_scrub_version`).
    // `lead_in`: the scenes leading in, as the still gets them.
    let lead_in: Vec<&str> = request["lead_in"]
        .as_array()
        .map(|ids| ids.iter().filter_map(|id| id.as_str()).collect())
        .unwrap_or_default();
    let shown = if let Some(to_scene) = request["to_scene"].as_str() {
        let from = request["from_scene"].as_str().map(|scene| SceneSide {
            scene,
            step: request["from_step"].as_str().unwrap_or_default(),
            lead_in: &lead_in,
        });
        let to = SceneSide {
            scene: to_scene,
            step: request["to_step"].as_str().unwrap_or_default(),
            lead_in: &[],
        };
        let option = request["option"].as_u64().map(|option| option as usize);
        scene_scrub_moment(project, from, to, option, t_ms, &theme.transitions)
    } else {
        let scene = request["scene"].as_str().unwrap_or_default();
        let step = request["step"].as_str().unwrap_or_default();
        scrub_moment(project, scene, step, &lead_in, t_ms, &theme.transitions)
    };
    match shown {
        Ok((moment, length)) => {
            *story = moment;
            // The effect alone: no line or menu over it.
            ui.story_screen = StoryScreen::Blank;
            ui.still_choice = Default::default();
            ui.menu = None;
            crate::visual_query::reset_text_hidden();
            crate::visual_query::bump_revision();
            answer["duration_ms"] = serde_json::json!(length);
            answer["t_ms"] = serde_json::json!(scrub_at().unwrap_or(0.0));
        }
        Err(error) => answer["error"] = serde_json::json!(error),
    }
    emit_visual_result(&answer.to_string());
}

#[allow(clippy::too_many_arguments)]
fn pump(
    story: &mut Story,
    _bundle: &Bundle,
    screen: &mut StoryScreen,
    audio: &mut Audio,
    store: &Store,
    persistent: &mut Persistent,
    dirty: &mut bool,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) {
    let music_volume = music_gain(&persistent.settings);
    let sound_volume = sound_gain(&persistent.settings);
    let theme_defaults = vn_core::transitions::TransitionDefaults::from_theme(&theme.transitions);
    let insert_show_fallback = vn_core::transitions::insert_fallback(Some(&theme_defaults.show));
    let insert_hide_fallback = vn_core::transitions::insert_fallback(Some(&theme_defaults.hide));

    loop {
        let was_examining = story.state().examine.is_some();
        let event = story.advance();
        if auto_save_due(AutoSaveTrigger::SceneChange, Some(&event)) {
            let want_thumbnail = theme.save_slots.thumbnail != Thumbnail::Off;
            let _ = run_auto_save(
                AutoSaveTrigger::SceneChange,
                Some(&event),
                story,
                store,
                want_thumbnail,
            );
        }
        if was_examining && story.state().examine.is_none() {
            let cam = story.visual().camera;
            match crate::hotspots::examine_camera_action(
                theme.hotspots.examine_camera_return_transition,
            ) {
                crate::hotspots::ExamineCameraAction::Snap => camera_snap(cam),
                crate::hotspots::ExamineCameraAction::Slide => {
                    let instant = persistent.settings.reduce_motion
                        || SKIP_ACTIVE.with(|c| c.get())
                        || crate::preview::still();
                    if instant {
                        camera_snap(cam);
                    } else {
                        camera_animate(cam.zoom, cam.x, cam.y, 300, Easing::EaseInOut, false)
                    }
                }
            }
        }
        match event {
            Event::Background { transition, .. } => {
                let has_bg_transition = transition.kind != vn_core::model::TransitionKind::None
                    && transition.duration_ms > 0.0;
                match crate::player_transitions::pump_action(
                    crate::player_transitions::PumpEvent::Background,
                    scene_transition_active(),
                    has_bg_transition,
                ) {
                    crate::player_transitions::PumpAction::BackgroundInstant => {}
                    crate::player_transitions::PumpAction::BackgroundStartStall => {
                        let from = CURRENT_BG.with(|cell| cell.borrow().clone());
                        bg_transition_start(from, &transition, effects_instant_flag());
                        if bg_transition_active() {
                            *screen = StoryScreen::Blank;
                            set_pump_stalled(true);
                            return;
                        }
                    }
                    _ => {}
                }
            }
            Event::Show {
                character,
                expression,
                position,
                scale,
                asset,
                keep_layer,
                transition,
                move_transition,
                expression_transition,
            } => {
                sprite_show(
                    character,
                    expression,
                    position,
                    scale,
                    asset,
                    &transition,
                    &move_transition,
                    &expression_transition,
                    effects_instant_flag(),
                    keep_layer,
                );
                if element_blocking() {
                    *screen = StoryScreen::Blank;
                    set_pump_stalled(true);
                    return;
                }
            }
            Event::Hide {
                character,
                transition,
            } => {
                sprite_hide(character.clone(), &transition, effects_instant_flag());
                TALK.with(|talk| talk.borrow_mut().forget_rep(&format!("sprite:{character}")));
                if sprites_blocking() {
                    *screen = StoryScreen::Blank;
                    set_pump_stalled(true);
                    return;
                }
            }
            Event::SceneEffect {
                effects,
                duration_ms,
                easing,
            } => {
                effects_start(effects, duration_ms, easing, effects_instant_flag());
            }
            Event::SceneChange { transition, .. } => {
                effects_reset(&vn_core::model::SceneEffects::default());
                inserts_reset(story.visual());
                sprite_anims_reset();
                sprites_sync(story.visual());
                bg_transition_reset();
                scene_transition_start(transition, effects_instant_flag());
            }
            Event::InsertShow {
                insert,
                asset,
                character,
                expression,
                position,
                width,
                height,
                style,
                z,
                transition,
                ..
            } => {
                let state = vn_core::model::InsertState {
                    insert,
                    asset,
                    character,
                    expression,
                    position,
                    width,
                    height,
                    style,
                    z,
                };
                let cut = INSERTS.with(|cell| {
                    let list = cell.borrow();
                    list.iter()
                        .any(|a| a.state.insert == state.insert && !a.exiting)
                });
                let character = state.character.clone();
                let insert_id = state.insert.clone();
                insert_show(
                    state,
                    transition,
                    &insert_show_fallback,
                    effects_instant_flag(),
                );
                if cut {
                    TALK.with(|talk| {
                        talk.borrow_mut()
                            .note_insert_cut(character.as_deref(), &format!("insert:{insert_id}"))
                    });
                }
                if inserts_blocking() {
                    *screen = StoryScreen::Blank;
                    set_pump_stalled(true);
                    return;
                }
            }
            Event::InsertHide { insert, transition } => {
                insert_hide(
                    &insert,
                    transition,
                    &insert_hide_fallback,
                    effects_instant_flag(),
                );
                if inserts_blocking() {
                    *screen = StoryScreen::Blank;
                    set_pump_stalled(true);
                    return;
                }
            }
            Event::Hotspots { .. } => {
                // The hotspots step is pending: stop pumping and let the
                // hotspots screen module drive input/views.
                return;
            }
            Event::Camera {
                zoom,
                x,
                y,
                duration_ms,
                easing,
                wait,
            } => {
                if wait && duration_ms > 0 && !crate::preview::still() {
                    camera_animate(zoom, x, y, duration_ms, easing, true);
                    set_pump_stalled(true);
                    return;
                }
                camera_animate(zoom, x, y, duration_ms, easing, false);
            }
            Event::CameraShake {
                strength,
                duration_ms,
            } => {
                camera_shake(strength, duration_ms);
            }
            Event::Music { asset, looping } => {
                audio.set_music(asset.as_deref(), looping, music_volume);
            }
            Event::Sound { asset } => {
                audio.play_effect(&asset, sound_volume);
            }
            Event::Line {
                speaker_name,
                name_color,
                text,
                key,
                presentation,
                caption_style,
                ..
            } => {
                // Capture whether the line was read before this showing. `insert`
                // returns true when it was newly added (so it was *not* seen).
                let was_seen = !persistent.seen_lines.insert(key.clone());
                if !was_seen {
                    *dirty = true;
                }

                let caption = presentation == vn_core::model::LinePresentation::Caption;
                let speaker_present = speaker_name.is_some();
                let (text_size, max_width, max_lines, letter_spacing) = if caption {
                    let (width, lines, size, spacing) =
                        caption_metrics(theme, layout, caption_style.as_deref());
                    (size, width, lines, spacing)
                } else {
                    let (width, lines, size) = dialogue_metrics(
                        theme,
                        layout,
                        speaker_present,
                        persistent.settings.text_scale as f64,
                    );
                    (size, width, lines, 0.0)
                };
                let display = ingame::adv_display_text(
                    &text,
                    speaker_present,
                    caption,
                    theme.dialogue.mode,
                    &theme.dialogue.adv,
                );
                let mut dialogue = Dialogue::new(
                    speaker_name,
                    name_color.as_deref().and_then(parse_hex_color),
                    display,
                    fonts,
                    max_width,
                    max_lines,
                    text_size,
                    letter_spacing,
                );
                dialogue.caption = caption;
                dialogue.caption_style = caption_style;
                dialogue.was_seen = was_seen;
                if crate::preview::still() {
                    dialogue.reveal_all();
                }
                *screen = StoryScreen::Line(dialogue);
                return;
            }
            Event::Choice { options } => {
                *screen = StoryScreen::Choice {
                    options,
                    hidden: Vec::new(),
                    focus: Default::default(),
                    question: None,
                };
                return;
            }
            Event::End => {
                crate::preview::report_end(story.stuck_at());
                *screen = StoryScreen::End {
                    stuck: story.stuck_at().map(str::to_string),
                };
                return;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Dialogue: pagination + typewriter
// ---------------------------------------------------------------------------

struct Dialogue {
    speaker: Option<String>,
    name_color: Option<Color>,
    raw: String,
    pages: Vec<Vec<crate::rich_layout::LaidLine>>,
    starts: Vec<usize>,
    ends: Vec<usize>,
    typing: crate::rich_layout::Typing,
    page: usize,
    caption: bool,
    caption_style: Option<String>,
    text_size: u16,
    typed_since_sound: u32,
    last_sound_at: f64,
    was_seen: bool,
    /// The arrow shows that a click goes on. Not while the answers wait.
    waits: bool,
}

impl Dialogue {
    #[allow(clippy::too_many_arguments)]
    fn new(
        speaker: Option<String>,
        name_color: Option<Color>,
        text: String,
        fonts: &FontRoles,
        max_width: f32,
        max_lines: usize,
        text_size: u16,
        letter_spacing: f32,
    ) -> Self {
        let mut dialogue = Dialogue {
            speaker,
            name_color,
            raw: text,
            pages: Vec::new(),
            starts: Vec::new(),
            ends: Vec::new(),
            typing: crate::rich_layout::Typing::new(0, &[]),
            page: 0,
            caption: false,
            caption_style: None,
            text_size,
            typed_since_sound: 0,
            last_sound_at: 0.0,
            was_seen: false,
            waits: true,
        };
        dialogue.relayout(fonts, max_width, max_lines, text_size, letter_spacing);
        dialogue
    }

    #[allow(clippy::too_many_arguments)]
    fn from_backlog(
        line: BacklogLine,
        display_text: String,
        fonts: &FontRoles,
        max_width: f32,
        max_lines: usize,
        text_size: u16,
        letter_spacing: f32,
    ) -> Self {
        let name_color = line.name_color.as_deref().and_then(parse_hex_color);
        let mut dialogue = Dialogue::new(
            line.speaker_name,
            name_color,
            display_text,
            fonts,
            max_width,
            max_lines,
            text_size,
            letter_spacing,
        );
        dialogue.caption = line.presentation == vn_core::model::LinePresentation::Caption;
        dialogue.caption_style = line.caption_style.clone();
        dialogue.typing.revealed_whole();
        dialogue.was_seen = true;
        dialogue
    }

    fn has_speaker(&self) -> bool {
        self.speaker.is_some()
    }

    fn page_end(&self) -> usize {
        self.ends.get(self.page).copied().unwrap_or(0)
    }

    fn page_fully_revealed(&self) -> bool {
        self.typing.revealed >= self.page_end() as f32
    }

    /// Of a line longer than the box, its last rows stay on show as one page.
    fn keep_last_rows(&mut self, max_lines: usize) {
        let rows = crate::rich_layout::last_rows(std::mem::take(&mut self.pages), max_lines);
        let first = rows.iter().flat_map(|row| &row.glyphs).next();
        self.starts = vec![first.map_or(0, |glyph| glyph.char_index)];
        self.ends = vec![self.typing.total_chars];
        self.pages = vec![rows];
        self.page = 0;
    }

    fn reveal_all(&mut self) {
        self.typing.revealed_whole();
    }

    fn relayout(
        &mut self,
        fonts: &FontRoles,
        max_width: f32,
        max_lines: usize,
        text_size: u16,
        letter_spacing: f32,
    ) {
        self.text_size = text_size;
        let laid = crate::rich_layout::layout_with_spacing(
            &self.raw,
            1.0,
            text_size as f32,
            max_width,
            letter_spacing,
            |ch, glyph, size_px| {
                let role = match glyph.font.as_deref() {
                    Some("name") => vn_core::theme::FontRole::Name,
                    Some("ui") => vn_core::theme::FontRole::Ui,
                    _ => vn_core::theme::FontRole::Dialogue,
                };
                let (font, _, _) = fonts.resolve_rich(role, glyph.bold, glyph.italic);
                let mut buf = [0u8; 4];
                measure_text(
                    ch.encode_utf8(&mut buf) as &str,
                    Some(font),
                    size_px.round().max(1.0) as u16,
                    1.0,
                )
                .width
            },
        );
        let total = laid.plain_text.chars().count();
        let controls = laid.controls;
        let previous = if self.pages.is_empty() {
            None
        } else {
            let page = self.page.min(self.pages.len() - 1);
            Some(crate::rich_layout::RevealAnchor {
                revealed: self.typing.revealed,
                page_start: self.starts.get(page).copied().unwrap_or(0),
                page_end: self.ends.get(page).copied().unwrap_or(total),
            })
        };
        let paged = crate::rich_layout::paginate_preserving(laid.lines, max_lines, total, previous);
        self.pages = paged.pages;
        self.starts = paged.starts;
        self.ends = paged.ends;
        let mut typing = crate::rich_layout::Typing::new(total, &controls);
        typing.set_revealed(paged.revealed);
        self.typing = typing;
        self.page = paged.page;
    }

    fn tick(&mut self, dt: f32, chars_per_second: f32, instant: bool) -> u32 {
        let before = self.typing.revealed.floor() as u32;
        let limit = self.page_end();
        self.typing
            .tick_limited(dt, chars_per_second, false, instant, limit);
        self.typing.revealed.floor() as u32 - before
    }

    fn wants_typewriter_click(
        &mut self,
        new_chars: u32,
        every_chars: u32,
        min_interval_ms: u32,
        now: f64,
    ) -> bool {
        if new_chars == 0 {
            return false;
        }
        self.typed_since_sound += new_chars;
        let every = every_chars.max(1);
        if self.typed_since_sound < every {
            return false;
        }
        if min_interval_ms > 0
            && self.last_sound_at > 0.0
            && (now - self.last_sound_at) * 1000.0 < min_interval_ms as f64
        {
            return false;
        }
        self.typed_since_sound = 0;
        self.last_sound_at = now;
        true
    }

    fn advance(&mut self) -> bool {
        if !self.page_fully_revealed() {
            self.typing.click_to(self.page_end());
            return false;
        }
        if self.page + 1 < self.pages.len() {
            self.page += 1;
            return false;
        }
        true
    }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

/// Pre-populate the font glyph atlases for the paged save/load menu before the
/// frame queues any draw calls, so a mid-frame atlas resize cannot delete a
/// texture that is already queued (web GL warning / driver crash).
fn prewarm_slot_pages_text(menu: &Menu, fonts: &FontRoles, theme: &Theme, layout: &UiLayout) {
    if !theme.save_slots.pages.enabled {
        return;
    }
    use vn_core::theme::FontRole;
    let (page, slots, auto_slot, quick_slot, heading, hint) = match menu {
        Menu::Save {
            page,
            slots,
            auto_slot,
            quick_slot,
            ..
        } => (
            *page,
            slots,
            auto_slot.as_ref(),
            quick_slot.as_ref(),
            theme.strings.headings.save_game.as_str(),
            theme.strings.hints.save.as_str(),
        ),
        Menu::Load {
            page,
            slots,
            auto_slot,
            quick_slot,
            ..
        } => (
            *page,
            slots,
            auto_slot.as_ref(),
            quick_slot.as_ref(),
            theme.strings.headings.load_game.as_str(),
            theme.strings.hints.load.as_str(),
        ),
        _ => return,
    };
    let measure = |text: &str, font_role: FontRole, font_override: Option<FontRole>, size: f64| {
        let font = style_font(fonts, font_override, font_role);
        let size = layout.font_size(size);
        let _ = measure_text(text, Some(font), size, 1.0);
    };
    measure(
        heading,
        FontRole::Ui,
        theme.menus.heading.font,
        theme.menus.heading.size,
    );
    measure(
        hint,
        FontRole::Ui,
        theme.menus.hint.font,
        theme.menus.hint.size,
    );
    let pages = save_pages(theme);
    if pages.is_empty() {
        return;
    }
    let arrow_style = &theme.save_slots.pages.page_arrows;
    for label in ["<", ">"] {
        measure(
            label,
            FontRole::Ui,
            arrow_style.text.font,
            arrow_style.text.size,
        );
    }
    if theme.save_slots.pages.show_page_labels {
        for page_kind in &pages {
            let label = save_page_label(*page_kind);
            measure(
                &label,
                FontRole::Ui,
                arrow_style.text.font,
                arrow_style.text.size,
            );
        }
    }
    let page_index = page.min(pages.len() - 1);
    let page_kind = pages[page_index];
    let slot_count = page_slot_count(theme, page_kind);
    let card = &theme.save_slots.card;
    for local in 0..slot_count {
        let slot = page_slot_at(page_kind, local, slots, auto_slot, quick_slot, theme);
        let title = slot
            .map(|slot| format!("{}…", slot.scene_title))
            .unwrap_or_else(|| theme.strings.menu.empty_slot.clone());
        measure(
            &title,
            FontRole::Ui,
            card.title_style.font,
            card.title_style.size,
        );
        if let Some(slot) = slot {
            let preview_source = clip(
                &crate::display_text(slot.line_preview.as_deref().unwrap_or("")),
                80,
            );
            measure(
                &preview_source,
                FontRole::Ui,
                card.preview_style.font,
                card.preview_style.size,
            );
            let time = storage::format_timestamp(slot.timestamp);
            measure(
                &time,
                FontRole::Ui,
                card.time_style.font,
                card.time_style.size,
            );
        }
    }
}

/// Draw one menu screen over whatever is already on the current target.
#[allow(clippy::too_many_arguments)]
fn draw_menu(
    story: &Story,
    menu: &Menu,
    persistent: &Persistent,
    fonts: &FontRoles,
    bundle: &Bundle,
    textures: &mut Textures,
    theme: &Theme,
    layout: &UiLayout,
    sw: f32,
    sh: f32,
) {
    match menu {
        Menu::Title {
            selected,
            has_continue,
            has_load,
        } => draw_title(
            &story.project().meta.title,
            *selected,
            &title_actions(theme, *has_continue, *has_load, bundle.screens()),
            fonts,
            theme,
            layout,
            bundle,
            textures,
            sw,
            sh,
        ),
        Menu::Splash { index, elapsed_ms } => {
            let entry = bundle
                .screens()
                .and_then(|screens| screens.splash.get(*index));
            screens_ui::draw_splash(
                entry,
                *elapsed_ms,
                theme,
                fonts,
                layout,
                // Still previews show the first splash entry without running
                // timers, so the fade-in must settle immediately.
                persistent.settings.reduce_motion || crate::preview::still(),
            );
        }
        Menu::Help { tab, .. } => screens_ui::draw_help(
            bundle.screens(),
            *tab,
            theme,
            fonts,
            layout,
            bundle,
            textures,
            sw,
            sh,
        ),
        Menu::Credits { scroll, .. } => screens_ui::draw_credits(
            bundle.screens(),
            *scroll,
            theme,
            fonts,
            layout,
            bundle,
            textures,
            sw,
            sh,
        ),
        Menu::Extras {
            tab,
            page,
            selected,
            credits_scroll,
            jukebox,
            durations,
            ..
        } => screens_ui::draw_extras(
            bundle.screens(),
            *tab,
            *page,
            *selected,
            *credits_scroll,
            jukebox,
            durations,
            theme,
            fonts,
            layout,
            bundle,
            textures,
            &persistent.achievements,
            &persistent.settings,
            sw,
            sh,
        ),
        Menu::Pause { selected } => draw_menu_overlay(
            &theme.strings.headings.pause,
            *selected,
            &pause_items(theme, bundle.screens()),
            None,
            theme,
            fonts,
            layout,
            bundle,
            textures,
            theme.menus.background_images.pause.as_deref(),
            sw,
            sh,
        ),
        Menu::Save {
            selected,
            slots,
            thumbs,
            scroll,
            page,
            auto_slot,
            quick_slot,
            auto_thumb,
            quick_thumb,
            ..
        } => draw_slots_overlay(
            &theme.strings.headings.save_game,
            *selected,
            *scroll,
            *page,
            slots,
            thumbs,
            auto_slot.as_ref(),
            quick_slot.as_ref(),
            auto_thumb.as_ref(),
            quick_thumb.as_ref(),
            false,
            Some(&theme.strings.hints.save),
            theme,
            fonts,
            layout,
            bundle,
            textures,
            theme.menus.background_images.save.as_deref(),
            sw,
            sh,
        ),
        Menu::Load {
            selected,
            slots,
            thumbs,
            scroll,
            page,
            auto_slot,
            quick_slot,
            auto_thumb,
            quick_thumb,
            ..
        } => draw_slots_overlay(
            &theme.strings.headings.load_game,
            *selected,
            *scroll,
            *page,
            slots,
            thumbs,
            auto_slot.as_ref(),
            quick_slot.as_ref(),
            auto_thumb.as_ref(),
            quick_thumb.as_ref(),
            true,
            Some(&theme.strings.hints.load),
            theme,
            fonts,
            layout,
            bundle,
            textures,
            theme.menus.background_images.load.as_deref(),
            sw,
            sh,
        ),
        Menu::Backlog { scroll, .. } => {
            let story_layout = layout.scaled(persistent.settings.text_scale);
            draw_backlog(
                story,
                *scroll,
                fonts,
                theme,
                layout,
                &story_layout,
                bundle,
                textures,
                sw,
                sh,
            );
        }
        Menu::Settings { selected, drag, .. } => {
            draw_settings(
                &persistent.settings,
                *selected,
                *drag,
                fonts,
                theme,
                layout,
                bundle,
                textures,
                sw,
                sh,
            );
        }
    }
}

thread_local! {
    /// Set while a still is drawn off screen: it shows no hover or press.
    static OFF_SCREEN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// The pointer, or a far-away point while a still is drawn off screen. Shadows
/// macroquad's function for this file and its submodules.
pub(crate) fn mouse_position() -> (f32, f32) {
    if OFF_SCREEN.with(std::cell::Cell::get) {
        (-1.0e6, -1.0e6)
    } else {
        macroquad::input::mouse_position()
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_all(
    story: &Story,
    story_screen: &StoryScreen,
    menu: Option<&Menu>,
    persistent: &Persistent,
    skip_mode: bool,
    drawer: &DrawerState,
    quick_enabled: &[bool],
    hide_ui: ingame::HideUiVisibility,
    toast: Option<&(String, f64, crate::toast::ToastKind)>,
    toast_icon: Option<&str>,
    fonts: &FontRoles,
    bundle: &Bundle,
    textures: &mut Textures,
    theme: &Theme,
    layout: &UiLayout,
    fade: Option<(f32, Color)>,
    hide_menu: bool,
    sw: f32,
    sh: f32,
    backdrop_mode: crate::blur::BackdropMode,
    backdrop_action: crate::blur::BackdropAction,
    backdrop_state: &mut crate::blur::BackdropState,
) {
    crate::blur::trim_rt_pool();
    let menu = if hide_menu { None } else { menu };
    if let Some(menu) = menu {
        prewarm_slot_pages_text(menu, fonts, theme, layout);
        screens_ui::prewarm_menu_text(menu, bundle.screens(), fonts, theme, layout);
    }
    let title_only = matches!(menu, Some(Menu::Title { .. } | Menu::Splash { .. }));
    let over_game = menu.is_some_and(Menu::over_game);
    let mut backdrop_drawn = false;
    if over_game && backdrop_mode == crate::blur::BackdropMode::Blur && !backdrop_state.failed() {
        if backdrop_action == crate::blur::BackdropAction::Capture {
            let sw_u = sw.round().max(2.0) as u32;
            let sh_u = sh.round().max(2.0) as u32;
            match capture_blurred_game_frame(
                story,
                story_screen,
                fonts,
                bundle,
                textures,
                theme,
                layout,
                persistent,
                skip_mode,
                !hide_ui.hotspots,
                sw,
                sh,
                theme.menus.chrome.backdrop.game_frame_blur,
            ) {
                BackdropAttempt::NotRendered => {
                    debug_assert_eq!(
                        crate::blur::backdrop_fallback(false),
                        crate::blur::BackdropFallback::DrawLiveWorld
                    );
                    warn_backdrop_blur_fallback();
                    backdrop_state.capture_failed();
                }
                BackdropAttempt::Blurred => {
                    if crate::blur::backdrop_draw(sw_u, sh_u) {
                        backdrop_drawn = true;
                    } else {
                        warn_backdrop_blur_fallback();
                        backdrop_state.capture_failed();
                    }
                }
                BackdropAttempt::Unblurred(frame) => {
                    match crate::blur::backdrop_fallback(true) {
                        crate::blur::BackdropFallback::ReuseRenderedSource => {
                            frame.draw_unblurred(sw_u, sh_u);
                            backdrop_drawn = true;
                        }
                        crate::blur::BackdropFallback::DrawLiveWorld => frame.release(),
                    }
                    warn_backdrop_blur_fallback();
                    backdrop_state.capture_failed();
                }
            }
        } else if crate::blur::backdrop_draw(sw.round().max(2.0) as u32, sh.round().max(2.0) as u32)
        {
            backdrop_drawn = true;
        } else {
            warn_backdrop_blur_fallback();
            backdrop_state.capture_failed();
        }
    }
    if !title_only && !backdrop_drawn {
        draw_world(
            story,
            story_screen,
            fonts,
            bundle,
            textures,
            theme,
            layout,
            persistent,
            skip_mode,
            !hide_ui.box_and_caption,
            !hide_ui.hotspots,
            sw,
            sh,
        );
    } else if backdrop_drawn {
        anim_end_frame();
    }
    if layout.area.x > 0.0 || layout.area.y > 0.0 {
        draw_letterbox(theme, layout, sw, sh);
    }
    match menu {
        Some(menu) => draw_menu(
            story, menu, persistent, fonts, bundle, textures, theme, layout, sw, sh,
        ),
        None => {
            if hide_ui.quick_bar {
                let hotspots_active = crate::hotspots::hotspots_active(story);
                draw_ingame_quick_bar(
                    story_screen,
                    hotspots_active,
                    drawer,
                    quick_enabled,
                    &persistent.settings,
                    skip_mode,
                    fonts,
                    theme,
                    layout,
                    bundle,
                    textures,
                    sw,
                    sh,
                );
                draw_status_indicators(&persistent.settings, skip_mode, &fonts.ui, theme, sw);
            }
        }
    }

    // Hide-UI (H) hides all in-game UI, including notifications; a screenshot
    // captured with H active has no toast either.
    if hide_ui.box_and_caption {
        if let Some((message, until, kind)) = toast {
            // The word about the keys never lies on the answers it is about.
            let answers: Vec<_> = match story_screen {
                StoryScreen::Choice {
                    options, question, ..
                } if *kind == crate::toast::ToastKind::Hint => {
                    let scale = persistent.settings.text_scale as f64;
                    let question = question.as_deref();
                    let geometry = choice_geometry(options, question, fonts, theme, layout, scale);
                    let mut parts: Vec<_> = geometry
                        .rects
                        .iter()
                        .map(|rect| crate::layout::Area {
                            x: rect.x,
                            y: rect.y,
                            w: rect.w,
                            h: rect.h,
                        })
                        .collect();
                    if let Some(question) = question.filter(|_| geometry.beside) {
                        parts.extend(question_areas(question, fonts, theme, layout));
                    }
                    parts
                }
                _ => Vec::new(),
            };
            draw_toast(
                message,
                toast_icon,
                fonts,
                theme,
                layout,
                bundle,
                textures,
                persistent.settings.reduce_motion,
                until - get_time(),
                &answers,
            );
        }
    }
    if let Some((alpha, color)) = fade {
        draw_rectangle(0.0, 0.0, sw, sh, with_opacity(color, alpha as f64));
    }
}

static EFFECTS_INSTANT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn effects_instant_flag() -> bool {
    EFFECTS_INSTANT.load(std::sync::atomic::Ordering::Relaxed)
}

#[derive(Clone)]
struct SpriteAnim {
    trans: crate::element_transitions::ElementTransition,
    expr: Option<crate::element_transitions::ElementTransition>,
    old_asset: Option<String>,
    exiting_sprite: Option<vn_core::story::SpriteState>,
}

impl SpriteAnim {
    fn tick(&mut self, dt_ms: f64, instant: bool) {
        self.trans.tick(dt_ms, instant);
        if let Some(expr) = &mut self.expr {
            expr.tick(dt_ms, instant);
        }
    }

    fn finished(&self) -> bool {
        self.trans.finished && self.expr.as_ref().is_none_or(|e| e.finished)
    }

    fn is_blocking(&self) -> bool {
        self.trans.is_blocking() || self.expr.as_ref().is_some_and(|e| e.is_blocking())
    }

    fn finish(&mut self) {
        self.trans.finish();
        if let Some(expr) = &mut self.expr {
            expr.finish();
        }
    }

    fn finish_skippable_blocking(&mut self) -> bool {
        let mut consumed = false;
        if self.trans.is_blocking() && self.trans.transition.skippable {
            self.trans.finish();
            consumed = true;
        }
        if let Some(expr) = &mut self.expr {
            if expr.is_blocking() && expr.transition.skippable {
                expr.finish();
                consumed = true;
            }
        }
        consumed
    }

    fn current(&self) -> crate::element_transitions::ElementState {
        self.trans.current
    }

    fn frame(&self) -> crate::element_transitions::ElementFrame {
        let mut frame = self.trans.frame();
        if let Some(expr) = &self.expr {
            let ef = expr.frame();
            frame.old_alpha = ef.old_alpha;
            frame.new_alpha = ef.new_alpha;
        }
        frame
    }
}

thread_local! {
    static SPRITE_ANIMS: RefCell<std::collections::BTreeMap<String, SpriteAnim>> =
        const { RefCell::new(std::collections::BTreeMap::new()) };
    static LAST_SPRITES: RefCell<std::collections::BTreeMap<String, vn_core::story::SpriteState>> =
        const { RefCell::new(std::collections::BTreeMap::new()) };
    static LAST_ORDER: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

fn sprite_anims_reset() {
    SPRITE_ANIMS.with(|c| c.borrow_mut().clear());
    LAST_SPRITES.with(|c| c.borrow_mut().clear());
    LAST_ORDER.with(|c| c.borrow_mut().clear());
}

/// Seed the last-drawn sprite map from a restored visual state (save load,
/// rollback, still preview) so the next `show` sees expression/move changes.
fn sprites_sync(visual: &vn_core::story::VisualState) {
    let draw_order = visual.sprites_in_draw_order();
    LAST_SPRITES.with(|c| {
        let mut map = c.borrow_mut();
        map.clear();
        for (id, sprite) in &draw_order {
            map.insert(id.to_string(), (*sprite).clone());
        }
    });
    LAST_ORDER.with(|c| {
        *c.borrow_mut() = draw_order
            .into_iter()
            .map(|(id, _)| id.to_string())
            .collect();
    });
}

/// Render order for current sprites plus exiting (hide) sprites. Exiting
/// sprites keep their previous z slot instead of jumping above the stack.
fn sprite_render_order(
    visual: &vn_core::story::VisualState,
    last_order: &[String],
    exiting: &std::collections::BTreeSet<String>,
) -> Vec<(String, bool)> {
    let mut out = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    for id in last_order {
        if !seen.insert(id.clone()) {
            continue;
        }
        if visual.has_sprite(id) {
            out.push((id.clone(), false));
        } else if exiting.contains(id) {
            out.push((id.clone(), true));
        }
    }
    for (id, _) in visual.sprites_in_draw_order() {
        if seen.insert(id.to_string()) {
            out.push((id.to_string(), false));
        }
    }
    out
}

fn last_order_set_top(character: &str) {
    LAST_ORDER.with(|c| {
        let mut order = c.borrow_mut();
        order.retain(|id| id != character);
        order.push(character.to_string());
    });
}

fn last_order_remove(character: &str) {
    LAST_ORDER.with(|c| c.borrow_mut().retain(|id| id != character));
}

fn sprite_transitions_finish() {
    SPRITE_ANIMS.with(|cell| {
        for a in cell.borrow_mut().values_mut() {
            a.finish();
        }
    });
}

fn sprite_anims_tick(dt_ms: f64, instant: bool) {
    SPRITE_ANIMS.with(|cell| {
        let mut map = cell.borrow_mut();
        for a in map.values_mut() {
            a.tick(dt_ms, instant);
        }
        map.retain(|_, a| !a.finished());
    });
}

#[allow(clippy::too_many_arguments)]
fn sprite_show(
    character: String,
    expression: String,
    position: vn_core::model::Position,
    scale: f64,
    asset: Option<String>,
    transition: &vn_core::transitions::ResolvedTransition,
    move_transition: &vn_core::transitions::ResolvedTransition,
    expression_transition: &vn_core::transitions::ResolvedTransition,
    instant: bool,
    keep_layer: bool,
) {
    use crate::element_transitions::{
        show_from, show_target, ElementContext, ElementState, ElementTransition,
    };
    let prev = LAST_SPRITES.with(|c| c.borrow().get(&character).cloned());
    let active = SPRITE_ANIMS.with(|c| c.borrow().get(&character).cloned());
    let new_sprite = vn_core::story::SpriteState {
        expression: expression.clone(),
        position: position.clone(),
        scale,
        asset,
    };
    if prev.is_none() {
        LAST_SPRITES.with(|c| c.borrow_mut().insert(character.clone(), new_sprite.clone()));
    }
    let Some(prev) = prev else {
        last_order_set_top(&character);
        let from = show_from(transition);
        let target = show_target(transition);
        let anim = ElementTransition::start(
            transition.clone(),
            ElementContext::Show,
            from,
            target,
            instant,
        );
        SPRITE_ANIMS.with(|c| {
            let mut map = c.borrow_mut();
            if anim.finished {
                map.remove(&character);
            } else {
                map.insert(
                    character,
                    SpriteAnim {
                        trans: anim,
                        expr: None,
                        old_asset: None,
                        exiting_sprite: None,
                    },
                );
            }
        });
        return;
    };
    let expr_changed = prev.expression != expression;
    let (old_x, old_y) = prev.position.point();
    let (new_x, new_y) = position.point();
    let pos_changed = old_x != new_x || old_y != new_y || prev.scale != scale;
    LAST_SPRITES.with(|c| c.borrow_mut().insert(character.clone(), new_sprite.clone()));
    // On the stage already: the step says whether the layer stays.
    if !keep_layer {
        last_order_set_top(&character);
    }
    if !expr_changed && !pos_changed {
        // Show of an already visible character with the same look is a no-op.
        return;
    }

    let old_asset = if expr_changed {
        prev.asset.clone()
    } else {
        active.as_ref().and_then(|a| a.old_asset.clone())
    };
    let base = ElementState::default();
    let current = active.as_ref().map(|a| a.current()).unwrap_or_default();

    let primary = if pos_changed {
        let old_scale = if prev.scale.is_finite() {
            prev.scale
        } else {
            1.0
        };
        let new_scale = if scale.is_finite() && scale > 0.0 {
            scale
        } else {
            1.0
        };
        let from = ElementState {
            x: current.x + (old_x - new_x) as f32,
            y: current.y + (old_y - new_y) as f32,
            scale: current.scale * (old_scale / new_scale) as f32,
            alpha: current.alpha,
        };
        ElementTransition::start(
            move_transition.clone(),
            ElementContext::Move,
            from,
            base,
            instant,
        )
    } else if let Some(a) = &active {
        if !a.trans.finished && a.trans.context != ElementContext::Expression {
            // Keep the running show/move geometry, cross-fade the texture on top.
            a.trans.clone()
        } else {
            ElementTransition::start(
                expression_transition.clone(),
                ElementContext::Expression,
                current,
                base,
                instant,
            )
        }
    } else {
        ElementTransition::start(
            expression_transition.clone(),
            ElementContext::Expression,
            current,
            base,
            instant,
        )
    };

    let expr = if expr_changed {
        if primary.context == ElementContext::Expression {
            None
        } else {
            let e = ElementTransition::start(
                expression_transition.clone(),
                ElementContext::Expression,
                base,
                base,
                instant,
            );
            if e.finished {
                None
            } else {
                Some(e)
            }
        }
    } else {
        active.as_ref().and_then(|a| a.expr.clone())
    };

    let anim = SpriteAnim {
        trans: primary,
        expr,
        old_asset,
        exiting_sprite: None,
    };
    SPRITE_ANIMS.with(|c| {
        let mut map = c.borrow_mut();
        if anim.finished() {
            map.remove(&character);
        } else {
            map.insert(character, anim);
        }
    });
}

fn sprite_hide(
    character: String,
    transition: &vn_core::transitions::ResolvedTransition,
    instant: bool,
) {
    use crate::element_transitions::{hide_from, hide_target, ElementContext, ElementTransition};
    let sprite = LAST_SPRITES.with(|c| c.borrow_mut().remove(&character));
    let active = SPRITE_ANIMS.with(|c| c.borrow().get(&character).cloned());
    let current = active.as_ref().map(|a| a.current()).unwrap_or_default();
    let from = hide_from(transition, current);
    let target = hide_target(transition, from);
    let anim = ElementTransition::start(
        transition.clone(),
        ElementContext::Hide,
        from,
        target,
        instant,
    );
    if anim.finished || sprite.is_none() {
        SPRITE_ANIMS.with(|c| {
            c.borrow_mut().remove(&character);
        });
        last_order_remove(&character);
    } else {
        SPRITE_ANIMS.with(|c| {
            c.borrow_mut().insert(
                character,
                SpriteAnim {
                    trans: anim,
                    expr: None,
                    old_asset: None,
                    exiting_sprite: sprite,
                },
            );
        });
    }
}

struct InsertAnim {
    state: vn_core::model::InsertState,
    trans: crate::element_transitions::ElementTransition,
    exiting: bool,
}

thread_local! {
    /// Picture size each insert was last drawn with (editor stage only).
    static DRAWN_INSERTS: RefCell<HashMap<String, (f32, f32)>> = RefCell::new(HashMap::new());
    static INSERTS: RefCell<Vec<InsertAnim>> = const { RefCell::new(Vec::new()) };
}

fn inserts_tick(dt_ms: f64, instant: bool) {
    INSERTS.with(|cell| {
        let mut list = cell.borrow_mut();
        for a in list.iter_mut() {
            a.trans.tick(dt_ms, instant);
        }
        list.retain(|a| !(a.exiting && a.trans.finished));
    });
}

fn inserts_finish() {
    INSERTS.with(|cell| {
        for a in cell.borrow_mut().iter_mut() {
            a.trans.finish();
        }
    });
}

fn inserts_blocking() -> bool {
    INSERTS.with(|cell| cell.borrow().iter().any(|a| a.trans.is_blocking()))
}

fn inserts_finish_skippable_blocking() -> bool {
    INSERTS.with(|cell| {
        let mut consumed = false;
        for a in cell.borrow_mut().iter_mut() {
            if a.trans.is_blocking() && a.trans.transition.skippable {
                a.trans.finish();
                consumed = true;
            }
        }
        consumed
    })
}

fn sprites_blocking() -> bool {
    SPRITE_ANIMS.with(|cell| cell.borrow().values().any(|a| a.is_blocking()))
}

fn sprites_finish_skippable_blocking() -> bool {
    SPRITE_ANIMS.with(|cell| {
        let mut consumed = false;
        for a in cell.borrow_mut().values_mut() {
            consumed |= a.finish_skippable_blocking();
        }
        consumed
    })
}

/// A sprite or an insert is appearing, leaving or changing.
#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn element_moving() -> bool {
    SPRITE_ANIMS.with(|cell| cell.borrow().values().any(|a| !a.finished()))
        || INSERTS.with(|cell| cell.borrow().iter().any(|a| !a.trans.finished))
}

fn element_blocking() -> bool {
    sprites_blocking() || inserts_blocking()
}

fn element_finish_skippable_blocking() -> bool {
    let sprites = sprites_finish_skippable_blocking();
    let inserts = inserts_finish_skippable_blocking();
    sprites || inserts
}

fn element_transitions_finish() {
    sprite_transitions_finish();
    inserts_finish();
}

fn inserts_reset(visual: &vn_core::story::VisualState) {
    use crate::element_transitions::{ElementContext, ElementState, ElementTransition};
    let mut list = Vec::new();
    for id in &visual.insert_order {
        if let Some(state) = visual.inserts.get(id) {
            let tr = vn_core::transitions::ResolvedTransition::default();
            list.push(InsertAnim {
                state: state.clone(),
                trans: ElementTransition::start(
                    tr,
                    ElementContext::Insert,
                    ElementState::default(),
                    ElementState::default(),
                    true,
                ),
                exiting: false,
            });
        }
    }
    INSERTS.with(|cell| *cell.borrow_mut() = list);
}

fn insert_show(
    state: vn_core::model::InsertState,
    transition: Option<vn_core::model::Transition>,
    fallback: &vn_core::model::Transition,
    instant: bool,
) {
    use crate::element_transitions::{
        show_from, show_target, ElementContext, ElementState, ElementTransition,
    };
    let tr = crate::player_transitions::resolve_transition(transition.as_ref(), fallback);
    INSERTS.with(|cell| {
        let mut list = cell.borrow_mut();
        let prev = list
            .iter()
            .position(|a| a.state.insert == state.insert)
            .map(|i| {
                let a = &list[i];
                (a.state.clone(), a.trans.current, a.trans.finished)
            });
        list.retain(|a| a.state.insert != state.insert);
        let from = match prev {
            Some((prev_state, current, false)) => {
                // Mid-transition replace: continue from the current visual state.
                let dx = (prev_state.position.x - state.position.x) as f32;
                let dy = (prev_state.position.y - state.position.y) as f32;
                ElementState {
                    x: current.x + dx,
                    y: current.y + dy,
                    scale: current.scale,
                    alpha: current.alpha,
                }
            }
            _ => show_from(&tr),
        };
        let target = show_target(&tr);
        let anim = ElementTransition::start(tr, ElementContext::Insert, from, target, instant);
        list.push(InsertAnim {
            state,
            trans: anim,
            exiting: false,
        });
    });
}

fn insert_hide(
    insert: &str,
    transition: Option<vn_core::model::Transition>,
    fallback: &vn_core::model::Transition,
    instant: bool,
) {
    use crate::element_transitions::{hide_from, hide_target, ElementContext, ElementTransition};
    TALK.with(|talk| talk.borrow_mut().forget_rep(&format!("insert:{insert}")));
    let tr = crate::player_transitions::resolve_transition(transition.as_ref(), fallback);
    INSERTS.with(|cell| {
        let mut list = cell.borrow_mut();
        let Some(index) = list
            .iter()
            .position(|a| a.state.insert == insert && !a.exiting)
        else {
            return;
        };
        let current = list[index].trans.current;
        let from = hide_from(&tr, current);
        let target = hide_target(&tr, from);
        let anim = ElementTransition::start(tr, ElementContext::Hide, from, target, instant);
        if anim.finished {
            list.retain(|a| a.state.insert != insert);
        } else {
            list[index].exiting = true;
            list[index].trans = anim;
        }
    });
}

fn draw_inserts(
    bundle: &Bundle,
    textures: &mut Textures,
    theme: &Theme,
    layout: &UiLayout,
    sw: f32,
    sh: f32,
    reduce_motion: bool,
) {
    INSERTS.with(|cell| {
        let list = cell.borrow();
        let mut order: Vec<usize> = (0..list.len()).collect();
        order.sort_by_key(|&i| (list[i].state.z, i));
        for index in order {
            let a = &list[index];
            let state = &a.state;
            let ef = a.trans.frame();
            let alpha = ef.alpha;
            let scale = ef.scale as f64;
            let talk = talk_frame_for(
                bundle,
                textures,
                &format!("insert:{}", state.insert),
                state.character.as_deref().unwrap_or(""),
                state.expression.as_deref(),
            );
            let still = crate::preview::still();
            let anim = talk.clone().or_else(|| {
                state.asset.as_deref().and_then(|asset| {
                    if textures.animation(bundle, asset).is_some() {
                        animation_frame(
                            bundle,
                            textures,
                            &format!("insert:{}", state.insert),
                            asset,
                            still,
                            reduce_motion,
                        )
                    } else {
                        None
                    }
                })
            });
            let texture = match &anim {
                Some((tex, _, _)) => Some(tex.clone()),
                None => state
                    .asset
                    .as_deref()
                    .and_then(|asset| textures.get(bundle, asset)),
            };
            if texture.is_none() && anim.is_none() {
                continue;
            }
            let style = theme
                .inserts
                .styles
                .get(&state.style)
                .or_else(|| theme.inserts.styles.get("default"))
                .cloned()
                .unwrap_or_default();
            let (talk_w, talk_h) = anim
                .as_ref()
                .map(|(_, def, _)| {
                    let (w, h) = crate::animation::AnimationExt::logical_dimensions(def);
                    (w as f32, h as f32)
                })
                .unwrap_or((0.0, 0.0));
            let image = match &texture {
                _ if talk.is_some() && talk_w > 0.0 => (talk_w, talk_h),
                Some(tex) => (tex.width(), tex.height()),
                None => (0.0, 0.0),
            };
            if crate::preview::visual_edit_enabled() {
                DRAWN_INSERTS.with(|c| c.borrow_mut().insert(state.insert.clone(), image));
            }
            let outer = crate::inserts::insert_rect(state, image, (ef.x, ef.y, ef.scale), sw, sh);
            if let Some(shadow) = &style.shadow {
                // Cheap soft shadow without an extra RT: a few expanding
                // translucent rectangles approximating the blur radius.
                let layers = 4;
                let blur = layout.w(shadow.blur).max(0.0);
                for layer in (1..=layers).rev() {
                    let spread = blur * layer as f32 / layers as f32;
                    let mut color = theme_color(&shadow.color);
                    color.a *= alpha * (1.0 / layers as f32);
                    draw_rectangle(
                        outer.x + layout.w(shadow.offset_x) - spread,
                        outer.y + layout.h(shadow.offset_y) - spread,
                        outer.w + spread * 2.0,
                        outer.h + spread * 2.0,
                        color,
                    );
                }
            }
            // Only draw a plate when the style has one. The default insert
            // style has no background/frame/border; drawing a fallback plate at
            // the transition alpha and then the image at the same alpha again
            // would darken a fading insert (double compositing).
            if style.background.is_some() || style.frame.is_some() || style.border.width > 0.0 {
                draw_panel(
                    outer,
                    style.background.as_deref().unwrap_or("#000000"),
                    style.opacity * alpha as f64,
                    style.frame.as_deref(),
                    &style.slice,
                    &style.border,
                    bundle,
                    textures,
                    layout,
                );
            }
            if let Some(tex) = &texture {
                let (cx, cy, cw, ch) = crate::inserts::padded_rect(
                    outer.x,
                    outer.y,
                    outer.w,
                    outer.h,
                    layout.w(style.padding.left) * scale as f32,
                    layout.w(style.padding.right) * scale as f32,
                    layout.h(style.padding.top) * scale as f32,
                    layout.h(style.padding.bottom) * scale as f32,
                );
                let content = Area {
                    x: cx,
                    y: cy,
                    w: cw,
                    h: ch,
                };
                let (tw, th) = if anim.is_some() && talk_w > 0.0 {
                    (talk_w, talk_h)
                } else {
                    (tex.width(), tex.height())
                };
                let (dx, dy, dw, dh) = crate::inserts::contain_rect(content.w, content.h, tw, th);
                let dst = Area {
                    x: content.x + dx,
                    y: content.y + dy,
                    w: dw,
                    h: dh,
                };
                let mut tint = WHITE;
                tint.a = (style.opacity * alpha as f64) as f32;
                if let Some((_, def, frame)) = &anim {
                    draw_animation_frame(
                        tex,
                        &def.frames[*frame],
                        dst.x,
                        dst.y,
                        dst.w,
                        dst.h,
                        tint,
                    );
                } else {
                    draw_texture_ex(
                        tex,
                        dst.x,
                        dst.y,
                        tint,
                        DrawTextureParams {
                            dest_size: Some(vec2(dst.w, dst.h)),
                            ..Default::default()
                        },
                    );
                }
            }
        }
    });
}

fn effects_finish_if_active() {
    EFFECTS.with(|cell| cell.borrow_mut().finish());
}

fn effects_set_instant(instant: bool) {
    EFFECTS_INSTANT.store(instant, std::sync::atomic::Ordering::Relaxed);
}

thread_local! {
    static EFFECTS: RefCell<crate::effects::EffectsAnim> =
        RefCell::new(crate::effects::EffectsAnim::default());
}

fn effects_reset(settled: &vn_core::model::SceneEffects) {
    EFFECTS.with(|cell| cell.borrow_mut().snap(settled));
}

fn effects_start(
    target: vn_core::model::SceneEffects,
    duration_ms: u32,
    easing: vn_core::model::Easing,
    instant: bool,
) {
    EFFECTS.with(|cell| {
        cell.borrow_mut()
            .start(target, duration_ms, easing, instant)
    });
}

fn effects_tick(dt_ms: f64) {
    EFFECTS.with(|cell| cell.borrow_mut().tick(dt_ms));
}

fn effects_current() -> vn_core::model::SceneEffects {
    EFFECTS.with(|cell| cell.borrow().current().clone())
}

struct BgTransition {
    from: String,
    /// Frame of the old animated background captured when the transition started.
    from_frame: Option<usize>,
    elapsed_ms: f64,
    duration_ms: f64,
    kind: vn_core::model::TransitionKind,
    easing: vn_core::model::Easing,
    phase: vn_core::model::TransitionPhase,
    direction: Option<vn_core::model::TransitionDirection>,
    scale_from: f64,
    skippable: bool,
    color: String,
}

thread_local! {
    static BG_TRANSITION: RefCell<Option<BgTransition>> = const { RefCell::new(None) };
    static CURRENT_BG: RefCell<Option<String>> = const { RefCell::new(None) };
}

fn bg_transition_start(
    from: Option<String>,
    transition: &vn_core::transitions::ResolvedTransition,
    instant: bool,
) {
    let active = !instant
        && transition.kind != vn_core::model::TransitionKind::None
        && transition.duration_ms > 0.0;
    let from_frame = from.as_deref().and_then(bg_last_frame);
    BG_TRANSITION.with(|cell| {
        *cell.borrow_mut() = if active {
            from.map(|from| BgTransition {
                from,
                from_frame,
                elapsed_ms: 0.0,
                duration_ms: transition.duration_ms,
                kind: transition.kind,
                easing: transition.easing,
                phase: transition.phase,
                direction: transition.direction,
                scale_from: transition.scale_from,
                skippable: transition.skippable,
                color: transition.color.clone(),
            })
        } else {
            None
        };
    });
}

fn bg_last_frame(asset: &str) -> Option<usize> {
    ANIM_PLAYBACK.with(|cell| {
        let map = cell.borrow();
        let (path, playback, _) = map.get("bg")?;
        (path == asset).then_some(playback.frame)
    })
}

fn bg_transition_from_frame() -> Option<usize> {
    BG_TRANSITION.with(|cell| cell.borrow().as_ref().and_then(|t| t.from_frame))
}

fn bg_transition_reset() {
    BG_TRANSITION.with(|cell| *cell.borrow_mut() = None);
    CURRENT_BG.with(|cell| *cell.borrow_mut() = None);
}

fn bg_transition_tick(dt_ms: f64, instant: bool) -> Option<crate::player_transitions::Composite> {
    BG_TRANSITION.with(|cell| {
        let mut borrow = cell.borrow_mut();
        let tr = borrow.as_mut()?;
        if instant {
            *borrow = None;
            return None;
        }
        tr.elapsed_ms = (tr.elapsed_ms + dt_ms.max(0.0)).min(tr.duration_ms);
        let t = crate::player_transitions::ease(
            tr.easing,
            crate::player_transitions::progress(tr.elapsed_ms, tr.duration_ms),
        );
        let c =
            crate::player_transitions::composite(tr.kind, tr.phase, t, tr.direction, tr.scale_from);
        if tr.elapsed_ms >= tr.duration_ms {
            *borrow = None;
        }
        Some(c)
    })
}

fn bg_transition_from() -> Option<String> {
    BG_TRANSITION.with(|cell| cell.borrow().as_ref().map(|t| t.from.clone()))
}

fn bg_transition_kind() -> Option<vn_core::model::TransitionKind> {
    BG_TRANSITION.with(|cell| cell.borrow().as_ref().map(|t| t.kind))
}

fn bg_transition_phase() -> Option<vn_core::model::TransitionPhase> {
    BG_TRANSITION.with(|cell| cell.borrow().as_ref().map(|t| t.phase))
}

fn bg_transition_direction() -> Option<vn_core::model::TransitionDirection> {
    BG_TRANSITION.with(|cell| cell.borrow().as_ref().and_then(|t| t.direction))
}

fn bg_transition_color() -> String {
    BG_TRANSITION.with(|cell| {
        cell.borrow()
            .as_ref()
            .map(|t| t.color.clone())
            .unwrap_or_else(|| "#000000".into())
    })
}

fn bg_transition_active() -> bool {
    BG_TRANSITION.with(|cell| cell.borrow().is_some())
}

fn bg_transition_finish() {
    BG_TRANSITION.with(|cell| *cell.borrow_mut() = None);
}

/// Draw one frame rect from `texture` (a static image or an animation atlas
/// frame) through the cover/camera/transition composite pipeline.
#[allow(clippy::too_many_arguments)]
fn draw_cover_frame_composited(
    texture: &Texture2D,
    frame: Rect,
    sw: f32,
    sh: f32,
    world_w: f32,
    world_h: f32,
    camera: CameraState,
    shake_x: f64,
    shake_y: f64,
    alpha: f32,
    offset: (f32, f32),
    scale: f32,
    wipe: Option<(f32, Option<vn_core::model::TransitionDirection>)>,
) {
    if alpha <= 0.001 {
        return;
    }
    let zoom = camera.zoom as f32 * scale;
    let focus_x = camera.x as f32 * world_w;
    let focus_y = camera.y as f32 * world_h;
    let x = sw * 0.5 - focus_x * zoom + shake_x as f32 * sw + offset.0 * sw;
    let y = sh * 0.5 - focus_y * zoom + shake_y as f32 * sh + offset.1 * sh;
    let mut tint = WHITE;
    tint.a = alpha;
    let mut dest_size = vec2(world_w * zoom, world_h * zoom);
    let mut source = Some(frame);
    let mut dx = x;
    let mut dy = y;
    if let Some((f, dir)) = wipe {
        use vn_core::model::TransitionDirection as D;
        let w = frame.w;
        let h = frame.h;
        match dir.unwrap_or(D::Left) {
            D::Right => {
                source = Some(Rect::new(frame.x + w * (1.0 - f), frame.y, w * f, h));
                dx = x + dest_size.x * (1.0 - f);
                dest_size.x *= f;
            }
            D::Down => {
                source = Some(Rect::new(frame.x, frame.y, w, h * f));
                dest_size.y *= f;
            }
            D::Up => {
                source = Some(Rect::new(frame.x, frame.y + h * (1.0 - f), w, h * f));
                dy = y + dest_size.y * (1.0 - f);
                dest_size.y *= f;
            }
            _ => {
                source = Some(Rect::new(frame.x, frame.y, w * f, h));
                dest_size.x *= f;
            }
        }
    }
    draw_texture_ex(
        texture,
        dx,
        dy,
        tint,
        DrawTextureParams {
            dest_size: Some(dest_size),
            source,
            ..Default::default()
        },
    );
}

thread_local! {
    static SCENE_TRANSITION: RefCell<Option<crate::player_transitions::Playback>> =
        const { RefCell::new(None) };
}

fn scene_transition_start(tr: vn_core::transitions::ResolvedTransition, instant: bool) {
    release_scene_rts();
    if instant || tr.kind == vn_core::model::TransitionKind::None || tr.duration_ms <= 0.0 {
        SCENE_TRANSITION.with(|c| *c.borrow_mut() = None);
        release_scene_rts();
    } else {
        SCENE_SNAPSHOT.with(|c| *c.borrow_mut() = LAST_SNAPSHOT.with(|l| l.borrow().clone()));
        SCENE_TRANSITION.with(|c| {
            *c.borrow_mut() = Some(crate::player_transitions::Playback::start(tr, false))
        });
    }
}

fn scene_transition_active() -> bool {
    SCENE_TRANSITION.with(|c| c.borrow().as_ref().is_some_and(|p| !p.finished))
}

fn scene_transition_click_consumes() -> Option<bool> {
    SCENE_TRANSITION.with(|cell| {
        let mut b = cell.borrow_mut();
        let p = b.as_mut()?;
        if p.finished {
            return None;
        }
        if p.transition.skippable {
            p.finish();
            *b = None;
            Some(true)
        } else {
            Some(false)
        }
    })
}

fn scene_transition_tick(
    dt_ms: f64,
    instant: bool,
) -> Option<crate::player_transitions::Composite> {
    SCENE_TRANSITION.with(|cell| {
        let mut b = cell.borrow_mut();
        let p = b.as_mut()?;
        p.tick(dt_ms, instant);
        if p.finished {
            *b = None;
            release_scene_rts();
            None
        } else {
            Some(p.composite())
        }
    })
}

fn scene_transition_backdrop() -> (String, f32) {
    SCENE_TRANSITION.with(|c| match c.borrow().as_ref() {
        Some(p) => (p.transition.color.clone(), 0.0),
        None => (String::new(), 0.0),
    })
}

fn scene_transition_kind() -> Option<vn_core::model::TransitionKind> {
    SCENE_TRANSITION.with(|c| c.borrow().as_ref().map(|p| p.transition.kind))
}

fn scene_transition_phase() -> Option<vn_core::model::TransitionPhase> {
    SCENE_TRANSITION.with(|c| c.borrow().as_ref().map(|p| p.transition.phase))
}

fn scene_transition_direction() -> Option<vn_core::model::TransitionDirection> {
    SCENE_TRANSITION.with(|c| c.borrow().as_ref().and_then(|p| p.transition.direction))
}

fn scene_transition_skippable() -> Option<bool> {
    SCENE_TRANSITION.with(|c| {
        c.borrow()
            .as_ref()
            .filter(|p| !p.finished)
            .map(|p| p.transition.skippable)
    })
}

fn bg_transition_skippable() -> Option<bool> {
    BG_TRANSITION.with(|c| c.borrow().as_ref().map(|t| t.skippable))
}

fn scene_transition_finish() {
    SCENE_TRANSITION.with(|c| *c.borrow_mut() = None);
    SCENE_SNAPSHOT.with(|c| *c.borrow_mut() = None);
    SCENE_FROM_COLOR.with(|c| *c.borrow_mut() = None);
    release_scene_rts();
}

fn world_camera(rt: &RenderTarget, sw: f32, sh: f32) {
    let mut cam = Camera2D::from_display_rect(Rect::new(0.0, 0.0, sw, sh));
    cam.render_target = Some(rt.clone());
    set_camera(&cam);
}

#[allow(clippy::too_many_arguments)]
fn draw_world_texture(
    texture: &Texture2D,
    sw: f32,
    sh: f32,
    alpha: f32,
    offset: (f32, f32),
    scale: f32,
    wipe: Option<f32>,
    wipe_dir: Option<vn_core::model::TransitionDirection>,
) {
    if alpha <= 0.001 {
        return;
    }
    let w = sw * scale;
    let h = sh * scale;
    let mut x = sw * 0.5 - w * 0.5 + offset.0 * sw;
    let mut y = sh * 0.5 - h * 0.5 + offset.1 * sh;
    let mut tint = WHITE;
    tint.a = alpha;
    let mut params = DrawTextureParams {
        dest_size: Some(vec2(w, h)),
        flip_y: true,
        ..Default::default()
    };
    if let Some(fraction) = wipe {
        use vn_core::model::TransitionDirection as D;
        let f = fraction.clamp(0.0, 1.0);
        let tex_w = texture.width();
        let tex_h = texture.height();
        match wipe_dir.unwrap_or(D::Left) {
            D::Right => {
                params.source = Some(Rect::new(tex_w * (1.0 - f), 0.0, tex_w * f, tex_h));
                x = (sw - w) * 0.5 + offset.0 * sw + w * (1.0 - f);
                params.dest_size = Some(vec2(w * f, h));
            }
            D::Down => {
                params.source = Some(Rect::new(0.0, 0.0, tex_w, tex_h * f));
                params.dest_size = Some(vec2(w, h * f));
            }
            D::Up => {
                params.source = Some(Rect::new(0.0, tex_h * (1.0 - f), tex_w, tex_h * f));
                y = (sh - h) * 0.5 + offset.1 * sh + h * (1.0 - f);
                params.dest_size = Some(vec2(w, h * f));
            }
            _ => {
                params.source = Some(Rect::new(0.0, 0.0, tex_w * f, tex_h));
                params.dest_size = Some(vec2(w * f, h));
            }
        }
    }
    draw_texture_ex(texture, x, y, tint, params);
}

struct CameraAnim {
    current: CameraState,
    from: CameraState,
    to: CameraState,
    start: f64,
    duration: f64,
    easing: Easing,
    shake: Option<(f64, f64, f64)>,
    wait_until: f64,
}

impl Default for CameraAnim {
    fn default() -> Self {
        CameraAnim {
            current: CameraState::default(),
            from: CameraState::default(),
            to: CameraState::default(),
            start: 0.0,
            duration: 0.0,
            easing: Easing::Linear,
            shake: None,
            wait_until: 0.0,
        }
    }
}

thread_local! {
    static CAMERA: RefCell<CameraAnim> = RefCell::new(CameraAnim::default());
    static PUMP_STALLED: RefCell<bool> = const { RefCell::new(false) };
}

fn pump_stalled() -> bool {
    PUMP_STALLED.with(|cell| *cell.borrow())
}
fn set_pump_stalled(value: bool) {
    PUMP_STALLED.with(|cell| *cell.borrow_mut() = value);
}

fn camera_animate(zoom: f64, x: f64, y: f64, duration_ms: u32, easing: Easing, wait: bool) {
    CAMERA.with(|cell| {
        let mut cam = cell.borrow_mut();
        let to = CameraState { zoom, x, y };
        let still = crate::preview::still() && scrub_at().is_none();
        cam.wait_until = if wait && !still && duration_ms > 0 {
            anim_clock() + duration_ms as f64 / 1000.0
        } else {
            0.0
        };
        if duration_ms == 0 || still {
            cam.current = to;
            cam.from = to;
            cam.to = to;
            cam.duration = 0.0;
        } else {
            cam.from = cam.current;
            cam.to = to;
            cam.start = anim_clock();
            cam.duration = duration_ms as f64 / 1000.0;
            cam.easing = easing;
        }
    });
}

fn camera_shake(strength: f64, duration_ms: u32) {
    CAMERA.with(|cell| {
        cell.borrow_mut().shake = Some((strength, duration_ms as f64 / 1000.0, anim_clock()));
    });
}

fn camera_snap(state: CameraState) {
    CAMERA.with(|cell| {
        let mut cam = cell.borrow_mut();
        cam.current = state;
        cam.from = state;
        cam.to = state;
        cam.duration = 0.0;
        cam.shake = None;
        cam.wait_until = 0.0;
    });
}

fn camera_waiting() -> bool {
    CAMERA.with(|cell| cell.borrow().wait_until > anim_clock())
}

#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
fn camera_moving() -> bool {
    camera_waiting()
        || CAMERA.with(|cell| {
            let cam = cell.borrow();
            cam.duration > 0.0 || cam.shake.is_some()
        })
}

/// Finish a `wait` camera move immediately (skip, Ctrl, still).
fn camera_finish() {
    CAMERA.with(|cell| {
        let mut cam = cell.borrow_mut();
        cam.current = cam.to;
        cam.from = cam.to;
        cam.duration = 0.0;
        cam.wait_until = 0.0;
        cam.shake = None;
    });
}

fn camera_view() -> (CameraState, f64, f64) {
    let now = anim_clock();
    CAMERA.with(|cell| {
        let mut cam = cell.borrow_mut();
        if cam.duration > 0.0 {
            let t = ((now - cam.start) / cam.duration).clamp(0.0, 1.0);
            cam.current = interpolate(cam.from, cam.to, ease(cam.easing, t));
            if t >= 1.0 {
                cam.duration = 0.0;
            }
        }
        let mut offset = (0.0, 0.0);
        if let Some((strength, duration, start)) = cam.shake {
            let elapsed = now - start;
            if elapsed < duration {
                offset = shake_offset(strength, elapsed, duration);
            } else {
                cam.shake = None;
            }
        }
        (cam.current, offset.0, offset.1)
    })
}

thread_local! {
    static SKIP_ACTIVE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static TALK: RefCell<crate::talk::Talk> = RefCell::new(crate::talk::Talk::new());
    static ANIM_PHASE: RefCell<AnimPhase> = const { RefCell::new(AnimPhase::Running) };
    static ANIM_PLAYBACK: RefCell<HashMap<String, (String, Playback, bool)>> =
        RefCell::new(HashMap::new());
}

fn anim_reset(phase: AnimPhase) {
    ANIM_PHASE.with(|cell| *cell.borrow_mut() = phase);
    ANIM_PLAYBACK.with(|cell| cell.borrow_mut().clear());
    ANIM_TRACKER.with(|tracker| *tracker.borrow_mut() = AdvanceTracker::default());
    TALK.with(|talk| talk.borrow_mut().reset());
}

thread_local! {
    static ANIM_TRACKER: RefCell<AdvanceTracker> = RefCell::new(AdvanceTracker::default());
    static ANIM_DT_MS: std::cell::Cell<f64> = const { std::cell::Cell::new(0.0) };
    /// A picture drawn since this was last read has more frames to show.
    static ANIM_FRAMES_TO_COME: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Call once per rendered frame before drawing: stores dt and allows each
/// animation instance to advance at most once per frame (thumbnails/double draw).
fn anim_begin_frame(dt_ms: f64) {
    ANIM_DT_MS.with(|dt| dt.set(dt_ms));
    ANIM_TRACKER.with(|tracker| tracker.borrow_mut().begin_frame());
}

/// Settled-on-load mode only applies to instances created in this frame; later
/// frames/instances play normally.
fn anim_end_frame() {
    ANIM_PHASE.with(|cell| {
        let mut phase = cell.borrow_mut();
        if *phase == AnimPhase::Settled {
            *phase = AnimPhase::Running;
        }
    });
}

/// Talking animation for a character representation (sprite or linked insert):
/// `character.talk[expression]` -> manifest animation, frame driven by `talk.rs`.
fn talk_frame_for(
    bundle: &Bundle,
    textures: &mut Textures,
    rep: &str,
    character: &str,
    expression: Option<&str>,
) -> Option<(Texture2D, crate::animation::AnimationDef, usize)> {
    let expression = expression?;
    let asset = bundle
        .project()
        .character(character)?
        .talk
        .get(expression)?
        .clone();
    let def = textures.animation(bundle, &asset)?;
    let frame = TALK.with(|talk| talk.borrow_mut().frame_for(rep, character, &asset, &def))?;
    let texture = textures.ensure_atlas(bundle, &def.atlas)?;
    Some((texture, def, frame))
}

fn animation_frame(
    bundle: &Bundle,
    textures: &mut Textures,
    instance: &str,
    asset: &str,
    still: bool,
    reduce_motion: bool,
) -> Option<(Texture2D, crate::animation::AnimationDef, usize)> {
    let def = textures.animation(bundle, asset)?;
    let phase = ANIM_PHASE.with(|cell| *cell.borrow());
    let frame = ANIM_PLAYBACK.with(|cell| -> Option<usize> {
        let mut map = cell.borrow_mut();
        let advance = phase == AnimPhase::Running
            && ANIM_TRACKER.with(|tracker| tracker.borrow_mut().should_advance(instance));
        let tracked = map
            .get(instance)
            .map(|(path, playback, reduced)| (path.as_str(), playback, *reduced));
        let instant_phase = match phase {
            AnimPhase::Running => InstantPhase::Running,
            AnimPhase::Settled => InstantPhase::Settled,
            AnimPhase::Still => InstantPhase::Still,
        };
        let (playback, reduced) = crate::animation::step_playback(
            tracked,
            asset,
            &def,
            instant_phase,
            still,
            reduce_motion,
            ANIM_DT_MS.with(|dt| dt.get()),
            advance,
        );
        let frame = playback.frame.min(def.frames.len() - 1);
        if !still
            && !reduce_motion
            && phase != AnimPhase::Still
            && !playback.done
            && def.frames.len() > 1
        {
            ANIM_FRAMES_TO_COME.with(|cell| cell.set(true));
        }
        map.insert(instance.to_string(), (asset.to_string(), playback, reduced));
        Some(frame)
    })?;
    let texture = textures.ensure_atlas(bundle, &def.atlas)?;
    Some((texture, def, frame))
}

/// A non-advancing frame of an animation, used for the outgoing/frozen side.
fn frozen_animation_frame(
    bundle: &Bundle,
    textures: &mut Textures,
    asset: &str,
    frame: Option<usize>,
) -> Option<(Texture2D, crate::animation::AnimationDef, usize)> {
    let def = textures.animation(bundle, asset)?;
    let index = frame.unwrap_or(0).min(def.frames.len().saturating_sub(1));
    let texture = textures.ensure_atlas(bundle, &def.atlas)?;
    Some((texture, def, index))
}

fn preload_scene_animations(
    bundle: &Bundle,
    project: &vn_core::Project,
    scene_id: &str,
    textures: &mut Textures,
) {
    let mut scenes: Vec<&str> = vec![scene_id];
    let mut paths: Vec<&str> = Vec::new();
    if let Some(scene) = project.scene(scene_id) {
        match &scene.exit {
            vn_core::Exit::Goto { scene } => scenes.push(scene),
            vn_core::Exit::Branch { cases, default } => {
                scenes.push(default);
                for case in cases {
                    scenes.push(&case.target);
                }
            }
            vn_core::Exit::Choice { options } => {
                for option in options {
                    scenes.push(&option.target);
                }
            }
            vn_core::Exit::End => {}
        }
    }
    for scene in scenes {
        let Some(scene) = project.scene(scene) else {
            continue;
        };
        for step in &scene.steps {
            match step {
                vn_core::Step::Background { asset, .. } => paths.push(asset),
                vn_core::Step::Show {
                    character,
                    expression,
                    ..
                } => {
                    if let Some(path) = project
                        .character(character)
                        .and_then(|known| known.expressions.get(expression))
                    {
                        paths.push(path);
                    }
                }
                vn_core::Step::Jump { to, .. } => {
                    if let Some(vn_core::Step::Background { asset, .. }) =
                        project.scene(to).and_then(|next| next.steps.first())
                    {
                        paths.push(asset);
                    }
                }
                _ => {}
            }
        }
    }
    if textures.animations(bundle).is_none() {
        return;
    }
    for path in paths {
        if textures.animation(bundle, path).is_some() {
            textures.preload_animation(bundle, path);
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[derive(Clone)]
struct WorldSnapshot {
    visual: vn_core::story::VisualState,
    effects: vn_core::model::SceneEffects,
    camera: CameraState,
    shake: (f64, f64),
}

thread_local! {
    static LAST_SNAPSHOT: RefCell<Option<WorldSnapshot>> = const { RefCell::new(None) };
    static SCENE_SNAPSHOT: RefCell<Option<WorldSnapshot>> = const { RefCell::new(None) };
}

struct SceneRts {
    w: u32,
    h: u32,
    outgoing: RenderTarget,
    current: RenderTarget,
    outgoing_done: bool,
}

thread_local! {
    static SCENE_RTS: RefCell<Option<SceneRts>> = const { RefCell::new(None) };
}

fn ensure_scene_rts(w: u32, h: u32) -> bool {
    let disabled = std::env::var_os("VN_NO_TRANSITION_RT").is_some();
    if !crate::player_transitions::world_rt_available(w as f32, h as f32, disabled) {
        return false;
    }
    SCENE_RTS.with(|cell| {
        let mut b = cell.borrow_mut();
        if let Some(r) = b.as_ref() {
            if r.w == w && r.h == h {
                return true;
            }
        }
        *b = None;
        let Some(outgoing) = crate::blur::acquire_rt(w, h) else {
            return false;
        };
        let Some(current) = crate::blur::acquire_rt(w, h) else {
            crate::blur::release_rt(w, h, outgoing);
            return false;
        };
        *b = Some(SceneRts {
            w,
            h,
            outgoing,
            current,
            outgoing_done: false,
        });
        true
    })
}

fn release_scene_rts() {
    SCENE_RTS.with(|cell| {
        if let Some(r) = cell.borrow_mut().take() {
            crate::blur::release_rt(r.w, r.h, r.outgoing);
            crate::blur::release_rt(r.w, r.h, r.current);
        }
    });
}

fn save_last_snapshot(
    visual: &vn_core::story::VisualState,
    effects: &vn_core::model::SceneEffects,
) {
    let (camera, sx, sy) = camera_view();
    LAST_SNAPSHOT.with(|cell| {
        *cell.borrow_mut() = Some(WorldSnapshot {
            visual: visual.clone(),
            effects: effects.clone(),
            camera,
            shake: (sx, sy),
        });
    });
}

#[allow(clippy::too_many_arguments)]
fn draw_world_content(
    visual: &vn_core::story::VisualState,
    screen: &StoryScreen,
    story: Option<&Story>,
    fonts: &FontRoles,
    bundle: &Bundle,
    textures: &mut Textures,
    theme: &Theme,
    layout: &UiLayout,
    persistent: &Persistent,
    skip_mode: bool,
    hide_hotspots: bool,
    sw: f32,
    sh: f32,
    camera_override: Option<CameraState>,
    shake: (f64, f64),
    effects_override: Option<vn_core::model::SceneEffects>,
    live: bool,
    target: Option<&RenderTarget>,
) {
    if let Some(rt) = target {
        world_camera(rt, sw, sh);
    }
    clear_background(Color::from_rgba(8, 10, 16, 255));
    if live {
        CURRENT_BG.with(|cell| *cell.borrow_mut() = visual.background.clone());
    }
    // While the editor scrubs, the effects stand still where it put them.
    let scrubbing = scrub_at().is_some();
    let tick_ms = if scrubbing {
        0.0
    } else {
        get_frame_time() as f64 * 1000.0
    };
    let bg_comp = if live {
        bg_transition_tick(tick_ms, effects_instant_flag())
    } else {
        None
    };
    if live {
        sprite_anims_tick(tick_ms, effects_instant_flag());
        inserts_tick(
            tick_ms,
            effects_instant_flag() || (persistent.settings.reduce_motion && !scrubbing),
        );
    }
    let bg_from = if live { bg_transition_from() } else { None };
    if live {
        if crate::preview::still() && !scrubbing {
            effects_reset(&visual.effects);
        }
        effects_tick(tick_ms);
    }
    let (requested, shake_x, shake_y) = if let Some(cam) = camera_override {
        (cam, shake.0, shake.1)
    } else {
        let (c, sx, sy) = camera_view();
        (c, sx, sy)
    };
    let dt_ms = get_frame_time() as f64 * 1000.0;
    if live {
        anim_begin_frame(dt_ms);
    }
    let still = crate::preview::still();
    let (talk_speaker, talk_cue) = match screen {
        StoryScreen::Line(dialogue) => {
            let speaker = visual
                .current_line
                .as_ref()
                .and_then(|line| line.speaker.as_deref())
                .filter(|id| bundle.project().character(id).is_some());
            let instant = text_speed_is_instant(&persistent.settings);
            let skip = skip_mode
                || is_key_down(KeyCode::LeftControl)
                || is_key_down(KeyCode::RightControl);
            let cue = if still
                || persistent.settings.reduce_motion
                || instant
                || skip
                || dialogue.page_fully_revealed()
            {
                crate::talk::Cue::Rest
            } else if dialogue.typing.wait_remaining > 0.0 {
                crate::talk::Cue::Paused
            } else {
                crate::talk::Cue::Running
            };
            (speaker, cue)
        }
        _ => (None, crate::talk::Cue::Rest),
    };
    TALK.with(|talk| {
        talk.borrow_mut()
            .begin_frame(talk_speaker, talk_cue, dt_ms, still)
    });
    if live {
        textures.decode_pending_atlas(bundle);
    }
    let still = crate::preview::still();
    let bg_anim = visual.background.as_deref().and_then(|asset| {
        if textures.animation(bundle, asset).is_some() {
            animation_frame(
                bundle,
                textures,
                "bg",
                asset,
                still,
                persistent.settings.reduce_motion,
            )
        } else {
            None
        }
    });
    let background = if bg_anim.is_some() {
        None
    } else {
        visual
            .background
            .as_deref()
            .and_then(|asset| textures.get(bundle, asset))
    };
    let anim_dims = bg_anim.as_ref().map(|(_, def, _)| def.logical_dimensions());
    let (world_w, world_h) = match (anim_dims, &background) {
        (Some((lw, lh)), _) => {
            let scale = (sw / lw as f32).max(sh / lh as f32);
            (lw as f32 * scale, lh as f32 * scale)
        }
        (None, Some(texture)) => {
            let scale = (sw / texture.width()).max(sh / texture.height());
            (texture.width() * scale, texture.height() * scale)
        }
        _ => (sw, sh),
    };
    let camera = match (anim_dims, &background) {
        (Some((lw, lh)), _) => clamp_to_view(requested, lw as f64, lh as f64, sw as f64, sh as f64),
        (None, Some(texture)) => clamp_to_view(
            requested,
            texture.width() as f64,
            texture.height() as f64,
            sw as f64,
            sh as f64,
        ),
        _ => clamp_to_view(requested, sw as f64, sh as f64, sw as f64, sh as f64),
    };
    let effects = effects_override.unwrap_or_else(effects_current);
    let tint_rgb = effects
        .tint
        .as_deref()
        .and_then(parse_hex_color)
        .map(|c| [c.r, c.g, c.b])
        .unwrap_or([0.0, 0.0, 0.0]);
    let blur_settings = crate::blur::BlurSettings {
        blur: effects.blur,
        dim: effects.dim,
        tint: effects.tint.clone(),
        tint_strength: effects.tint_strength,
        desaturate: effects.desaturate,
    };
    let use_gpu =
        (effects.blur > 0.01 || effects.desaturate > 0.01 || effects.tint_strength > 0.01)
            && crate::blur::gpu_begin(sw.round().max(1.0) as u32, sh.round().max(1.0) as u32);
    let mut bg_composited = false;
    if let (Some(c), Some(from)) = (&bg_comp, bg_from.as_deref()) {
        use crate::player_transitions::{transition_source, FrameSource, TransitionSide};
        let bg_kind = bg_transition_kind();
        let kind_now = bg_kind.unwrap_or(vn_core::model::TransitionKind::None);
        let phase_now = bg_transition_phase().unwrap_or(vn_core::model::TransitionPhase::OutIn);
        let still = crate::preview::still();
        let reduce_motion = persistent.settings.reduce_motion;
        let old_source = transition_source(
            kind_now,
            phase_now,
            TransitionSide::Outgoing,
            false,
            still,
            reduce_motion,
        );
        let new_source = transition_source(
            kind_now,
            phase_now,
            TransitionSide::Incoming,
            false,
            still,
            reduce_motion,
        );
        // Outgoing side: static image, or the transition_source frame choice
        // (frozen at the captured frame for an active animated old background).
        let old_anim = if textures.animation(bundle, from).is_some() {
            match old_source {
                FrameSource::Frozen => {
                    frozen_animation_frame(bundle, textures, from, bg_transition_from_frame())
                }
                FrameSource::Live => {
                    animation_frame(bundle, textures, "bg_from", from, still, reduce_motion)
                }
            }
        } else {
            None
        };
        let old_static = if old_anim.is_none() {
            textures.get(bundle, from)
        } else {
            None
        };
        let old_draw = if let Some((tex, def, frame)) = &old_anim {
            let (lw, lh) = def.logical_dimensions();
            let scale = (sw / lw as f32).max(sh / lh as f32);
            let f = &def.frames[*frame];
            Some((
                tex.clone(),
                Rect::new(f.x as f32, f.y as f32, f.w as f32, f.h as f32),
                lw as f32 * scale,
                lh as f32 * scale,
            ))
        } else if let Some(tex) = &old_static {
            let scale = (sw / tex.width()).max(sh / tex.height());
            Some((
                tex.clone(),
                Rect::new(0.0, 0.0, tex.width(), tex.height()),
                tex.width() * scale,
                tex.height() * scale,
            ))
        } else {
            None
        };
        // Incoming side: live each frame for animations so the clock keeps running.
        let new_anim = match new_source {
            FrameSource::Live => bg_anim.clone(),
            FrameSource::Frozen => visual
                .background
                .as_deref()
                .filter(|asset| textures.animation(bundle, asset).is_some())
                .and_then(|asset| {
                    frozen_animation_frame(bundle, textures, asset, bg_last_frame(asset))
                }),
        };
        let new_draw = if let Some((tex, def, frame)) = &new_anim {
            let f = &def.frames[*frame];
            Some((
                tex.clone(),
                Rect::new(f.x as f32, f.y as f32, f.w as f32, f.h as f32),
                world_w,
                world_h,
            ))
        } else {
            background.as_ref().map(|tex| {
                (
                    tex.clone(),
                    Rect::new(0.0, 0.0, tex.width(), tex.height()),
                    world_w,
                    world_h,
                )
            })
        };
        if let (Some((old_tex, old_rect, old_w, old_h)), Some((new_tex, new_rect, new_w, new_h))) =
            (old_draw, new_draw)
        {
            let (old_alpha, new_alpha) = bg_kind
                .map(|kind| crate::player_transitions::bg_frame_alphas(kind, c))
                .unwrap_or((c.old_alpha, c.new_alpha));
            draw_cover_frame_composited(
                &old_tex,
                old_rect,
                sw,
                sh,
                old_w,
                old_h,
                camera,
                shake_x,
                shake_y,
                old_alpha,
                c.old_offset,
                c.old_scale,
                None,
            );
            let bg_wipe = bg_kind
                .and_then(|kind| crate::player_transitions::background_wipe(kind, c.wipe))
                .map(|f| {
                    (
                        f,
                        scene_transition_direction().or(bg_transition_direction()),
                    )
                });
            draw_cover_frame_composited(
                &new_tex,
                new_rect,
                sw,
                sh,
                new_w,
                new_h,
                camera,
                shake_x,
                shake_y,
                new_alpha,
                c.new_offset,
                c.new_scale,
                bg_wipe,
            );
            bg_composited = true;
        }
    }
    if !bg_composited {
        if let Some((texture, def, frame)) = &bg_anim {
            let (lw, lh) = def.logical_dimensions();
            let scale = (sw / lw as f32).max(sh / lh as f32);
            let (aw, ah) = (lw as f32 * scale, lh as f32 * scale);
            let rect = crate::layout::background_rect(sw, sh, aw, ah, camera);
            let f = &def.frames[*frame];
            draw_animation_frame(
                texture,
                f,
                rect.x + shake_x as f32 * sw,
                rect.y + shake_y as f32 * sh,
                rect.w,
                rect.h,
                WHITE,
            );
        } else if let Some(texture) = &background {
            draw_cover_camera(texture, sw, sh, world_w, world_h, camera, shake_x, shake_y);
        }
    }
    if let Some(c) = &bg_comp {
        if crate::player_transitions::bg_backdrop_after_frames(c) {
            let color_hex = bg_transition_color();
            let mut color = parse_hex_color(&color_hex).unwrap_or(Color::from_rgba(0, 0, 0, 255));
            color.a = c.backdrop_alpha;
            draw_rectangle(0.0, 0.0, sw, sh, color);
        }
    }
    if use_gpu {
        crate::blur::gpu_finish(sw as u32, sh as u32, &blur_settings, tint_rgb, target);
    } else if effects.dim > 0.0 {
        draw_rectangle(
            0.0,
            0.0,
            sw,
            sh,
            Color::from_rgba(0, 0, 0, (effects.dim * 255.0).round() as u8),
        );
    }
    if !use_gpu && effects.tint_strength > 0.0 {
        if let Some(tint) = effects.tint.as_deref() {
            let mut color = theme_color(tint);
            color.a = effects.tint_strength as f32;
            draw_rectangle(0.0, 0.0, sw, sh, color);
        }
    }
    draw_sprites(
        visual,
        sw,
        sh,
        world_w,
        world_h,
        bundle,
        textures,
        camera,
        shake_x,
        shake_y,
        persistent.settings.reduce_motion,
    );
    draw_inserts(
        bundle,
        textures,
        theme,
        layout,
        sw,
        sh,
        persistent.settings.reduce_motion,
    );
    if let Some(story) = story {
        if !hide_hotspots {
            hotspots_ui::draw(story, theme, layout, fonts, bundle, textures, sw, sh);
        }
    }
}

fn snapshot_insert_states(
    visual: &vn_core::story::VisualState,
) -> Vec<vn_core::model::InsertState> {
    visual
        .insert_order
        .iter()
        .filter_map(|id| visual.inserts.get(id).cloned())
        .collect()
}

fn snapshot_insert_anims(visual: &vn_core::story::VisualState) -> Vec<InsertAnim> {
    use crate::element_transitions::{ElementContext, ElementState, ElementTransition};
    snapshot_insert_states(visual)
        .into_iter()
        .map(|state| InsertAnim {
            state,
            trans: ElementTransition::start(
                vn_core::transitions::ResolvedTransition::default(),
                ElementContext::Insert,
                ElementState::default(),
                ElementState::default(),
                true,
            ),
            exiting: false,
        })
        .collect()
}

/// Paint a whole render target one colour: the outgoing side of a scene
/// change that starts from nothing.
fn fill_render_target(rt: &RenderTarget, sw: f32, sh: f32, color: Color) {
    let mut camera = Camera2D::from_display_rect(Rect::new(0.0, 0.0, sw, sh));
    camera.render_target = Some(rt.clone());
    set_camera(&camera);
    clear_background(color);
    set_default_camera();
}

#[allow(clippy::too_many_arguments)]
fn render_world_snapshot(
    snap: &WorldSnapshot,
    rt: &RenderTarget,
    fonts: &FontRoles,
    bundle: &Bundle,
    textures: &mut Textures,
    theme: &Theme,
    layout: &UiLayout,
    persistent: &Persistent,
    skip_mode: bool,
    sw: f32,
    sh: f32,
) {
    // Isolate all live animation/order state so rendering the frozen outgoing
    // world neither sees the new scene's inserts/animations nor mutates them.
    let saved_anims = SPRITE_ANIMS.with(|c| std::mem::take(&mut *c.borrow_mut()));
    let saved_last = LAST_SPRITES.with(|c| std::mem::take(&mut *c.borrow_mut()));
    let saved_order = LAST_ORDER.with(|c| std::mem::take(&mut *c.borrow_mut()));
    let saved_inserts = INSERTS
        .with(|c| std::mem::replace(&mut *c.borrow_mut(), snapshot_insert_anims(&snap.visual)));
    draw_world_content(
        &snap.visual,
        &StoryScreen::Blank,
        None,
        fonts,
        bundle,
        textures,
        theme,
        layout,
        persistent,
        skip_mode,
        false,
        sw,
        sh,
        Some(snap.camera),
        snap.shake,
        Some(snap.effects.clone()),
        false,
        Some(rt),
    );
    SPRITE_ANIMS.with(|c| *c.borrow_mut() = saved_anims);
    LAST_SPRITES.with(|c| *c.borrow_mut() = saved_last);
    LAST_ORDER.with(|c| *c.borrow_mut() = saved_order);
    INSERTS.with(|c| *c.borrow_mut() = saved_inserts);
}

#[allow(clippy::too_many_arguments)]
fn draw_story_ui(
    screen: &StoryScreen,
    hotspot_keep: bool,
    last_hotspot_line: Option<&vn_core::story::BacklogLine>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
    reduce_motion: bool,
    text_scale: f64,
) {
    let transitions_active = crate::player_transitions::transition_hides_story_ui(
        scene_transition_active(),
        bg_transition_active(),
    );
    if !transitions_active {
        match screen {
            StoryScreen::Line(dialogue) => {
                if dialogue.caption {
                    draw_caption(dialogue, fonts, theme, layout, bundle, textures, sw, sh);
                } else {
                    draw_dialogue(
                        dialogue,
                        fonts,
                        theme,
                        layout,
                        bundle,
                        textures,
                        reduce_motion,
                        text_scale,
                    )
                }
            }
            StoryScreen::Choice {
                options,
                hidden,
                focus,
                question,
            } => draw_choice(
                options,
                question.as_deref(),
                hidden,
                focus.selected(),
                fonts,
                theme,
                layout,
                bundle,
                textures,
                sw,
                sh,
                text_scale,
            ),
            StoryScreen::End { stuck } => draw_end(stuck.as_deref(), fonts, theme, layout, sw, sh),
            StoryScreen::Blank => {
                if hotspot_keep && theme.hotspots.dialogue == vn_core::theme::HotspotDialogue::Keep
                {
                    if let Some(line) = last_hotspot_line.cloned() {
                        let caption =
                            line.presentation == vn_core::model::LinePresentation::Caption;
                        let speaker_present = line.speaker_name.is_some();
                        let display = ingame::adv_display_text(
                            &line.text,
                            speaker_present,
                            caption,
                            theme.dialogue.mode,
                            &theme.dialogue.adv,
                        );
                        let (max_width, max_lines, text_size) = line_metrics(
                            theme,
                            layout,
                            speaker_present,
                            caption,
                            text_scale,
                            line.caption_style.as_deref(),
                        );
                        let letter_spacing = if caption {
                            caption_metrics(theme, layout, line.caption_style.as_deref()).3
                        } else {
                            0.0
                        };
                        let mut dialogue = Dialogue::from_backlog(
                            line,
                            display,
                            fonts,
                            max_width,
                            max_lines,
                            text_size,
                            letter_spacing,
                        );
                        dialogue.reveal_all();
                        draw_dialogue(
                            &dialogue,
                            fonts,
                            theme,
                            layout,
                            bundle,
                            textures,
                            reduce_motion,
                            text_scale,
                        );
                    }
                }
            }
        }
    }
}

enum BackdropAttempt {
    /// No render targets/shader: nothing was drawn into a capture target.
    NotRendered,
    /// The game frame was captured and the blurred target is held.
    Blurred,
    /// The game frame was captured but the blur pass failed; the rendered
    /// source can be reused once instead of drawing the world twice.
    Unblurred(crate::blur::BackdropFallbackFrame),
}

/// Render the current game frame (world + story UI) into a reduced-resolution
/// pooled render target and blur it once into the held menu backdrop target.
#[allow(clippy::too_many_arguments)]
fn capture_blurred_game_frame(
    story: &Story,
    screen: &StoryScreen,
    fonts: &FontRoles,
    bundle: &Bundle,
    textures: &mut Textures,
    theme: &Theme,
    layout: &UiLayout,
    persistent: &Persistent,
    skip_mode: bool,
    hide_hotspots: bool,
    sw: f32,
    sh: f32,
    radius: f64,
) -> BackdropAttempt {
    let sw_u = sw.round().max(2.0) as u32;
    let sh_u = sh.round().max(2.0) as u32;
    let Some(cap) = crate::blur::backdrop_begin(sw_u, sh_u) else {
        return BackdropAttempt::NotRendered;
    };
    let hotspot_keep = crate::hotspots::hotspots_active(story)
        && theme.hotspots.dialogue == vn_core::theme::HotspotDialogue::Keep;
    let last_hotspot_line = if hotspot_keep {
        story.backlog().last().cloned()
    } else {
        None
    };
    let ui_hidden = crate::player_transitions::transition_hides_story_ui(
        scene_transition_active(),
        bg_transition_active(),
    );
    world_camera(cap.source(), sw, sh);
    draw_world_content(
        story.visual(),
        screen,
        Some(story),
        fonts,
        bundle,
        textures,
        theme,
        layout,
        persistent,
        skip_mode,
        hide_hotspots,
        sw,
        sh,
        None,
        (0.0, 0.0),
        None,
        true,
        Some(cap.source()),
    );
    save_last_snapshot(story.visual(), &effects_current());
    if !ui_hidden {
        draw_story_ui(
            screen,
            hotspot_keep,
            last_hotspot_line.as_ref(),
            fonts,
            theme,
            layout,
            bundle,
            textures,
            sw,
            sh,
            persistent.settings.reduce_motion,
            persistent.settings.text_scale as f64,
        );
    }
    set_default_camera();
    match cap.finish(radius) {
        crate::blur::BackdropOutcome::Blurred => BackdropAttempt::Blurred,
        crate::blur::BackdropOutcome::Unblurred(frame) => BackdropAttempt::Unblurred(frame),
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_world(
    story: &Story,
    screen: &StoryScreen,
    fonts: &FontRoles,
    bundle: &Bundle,
    textures: &mut Textures,
    theme: &Theme,
    layout: &UiLayout,
    persistent: &Persistent,
    skip_mode: bool,
    hide_story_ui: bool,
    hide_hotspots: bool,
    sw: f32,
    sh: f32,
) {
    let sw_u = sw.round().max(1.0) as u32;
    let sh_u = sh.round().max(1.0) as u32;
    let hotspot_keep = crate::hotspots::hotspots_active(story)
        && theme.hotspots.dialogue == vn_core::theme::HotspotDialogue::Keep;
    let last_hotspot_line = if hotspot_keep {
        story.backlog().last().cloned()
    } else {
        None
    };
    let ui_hidden = hide_story_ui
        || crate::player_transitions::transition_hides_story_ui(
            scene_transition_active(),
            bg_transition_active(),
        );

    if scene_transition_active() {
        if ensure_scene_rts(sw_u, sh_u) {
            use crate::player_transitions::{scene_frame_sources, FrameSource};
            let kind = scene_transition_kind().unwrap_or(vn_core::model::TransitionKind::None);
            let phase = scene_transition_phase().unwrap_or(vn_core::model::TransitionPhase::OutIn);
            // A scrubbed scene change is an explicit editor request: both
            // sides are drawn whatever still or reduce motion say.
            let scrubbing = scrub_at().is_some();
            let (outgoing_source, incoming_source) = scene_frame_sources(
                kind,
                phase,
                crate::preview::still(),
                persistent.settings.reduce_motion,
                scrubbing,
            );
            let outgoing_done =
                SCENE_RTS.with(|c| c.borrow().as_ref().is_some_and(|r| r.outgoing_done));
            if !outgoing_done {
                if outgoing_source == FrameSource::Frozen {
                    let snap = SCENE_SNAPSHOT.with(|c| c.borrow().clone());
                    let color = SCENE_FROM_COLOR.with(|c| *c.borrow());
                    let rt = SCENE_RTS.with(|c| c.borrow().as_ref().map(|r| r.outgoing.clone()));
                    match (snap, color, rt) {
                        (Some(snap), _, Some(rt)) => render_world_snapshot(
                            &snap, &rt, fonts, bundle, textures, theme, layout, persistent,
                            skip_mode, sw, sh,
                        ),
                        (None, Some(color), Some(rt)) => fill_render_target(&rt, sw, sh, color),
                        _ => {}
                    }
                }
                SCENE_RTS.with(|c| {
                    if let Some(r) = c.borrow_mut().as_mut() {
                        r.outgoing_done = true;
                    }
                });
            }
            let current_rt = SCENE_RTS.with(|c| c.borrow().as_ref().map(|r| r.current.clone()));
            let outgoing_rt = SCENE_RTS.with(|c| c.borrow().as_ref().map(|r| r.outgoing.clone()));
            if let (Some(current_rt), Some(outgoing_rt)) = (current_rt, outgoing_rt) {
                draw_world_content(
                    story.visual(),
                    screen,
                    Some(story),
                    fonts,
                    bundle,
                    textures,
                    theme,
                    layout,
                    persistent,
                    skip_mode,
                    hide_hotspots,
                    sw,
                    sh,
                    None,
                    (0.0, 0.0),
                    None,
                    incoming_source == FrameSource::Live,
                    Some(&current_rt),
                );
                save_last_snapshot(story.visual(), &effects_current());
                set_default_camera();
                clear_background(Color::from_rgba(8, 10, 16, 255));
                // A scrub holds the transition where the editor put it.
                let dt_ms = if scrubbing {
                    0.0
                } else {
                    get_frame_time() as f64 * 1000.0
                };
                let comp = scene_transition_tick(dt_ms, effects_instant_flag() && !scrubbing);
                if let Some(c) = &comp {
                    draw_world_texture(
                        &outgoing_rt.texture,
                        sw,
                        sh,
                        c.old_alpha,
                        c.old_offset,
                        c.old_scale,
                        None,
                        None,
                    );
                    let wipe =
                        if scene_transition_kind() == Some(vn_core::model::TransitionKind::Wipe) {
                            Some(c.wipe)
                        } else {
                            None
                        };
                    draw_world_texture(
                        &current_rt.texture,
                        sw,
                        sh,
                        c.new_alpha,
                        c.new_offset,
                        c.new_scale,
                        wipe,
                        scene_transition_direction(),
                    );
                    if c.backdrop_alpha > 0.001 {
                        let (color_hex, _) = scene_transition_backdrop();
                        let mut color =
                            parse_hex_color(&color_hex).unwrap_or(Color::from_rgba(0, 0, 0, 255));
                        color.a = c.backdrop_alpha;
                        draw_rectangle(0.0, 0.0, sw, sh, color);
                    }
                } else {
                    crate::blur::gpu_copy_opaque(&current_rt.texture, sw_u, sh_u, true);
                }
                if !scene_transition_active() {
                    release_scene_rts();
                }
            }
            if !ui_hidden {
                draw_story_ui(
                    screen,
                    hotspot_keep,
                    last_hotspot_line.as_ref(),
                    fonts,
                    theme,
                    layout,
                    bundle,
                    textures,
                    sw,
                    sh,
                    persistent.settings.reduce_motion,
                    persistent.settings.text_scale as f64,
                );
            }
            anim_end_frame();
            return;
        }
        scene_transition_finish();
        bg_transition_finish();
        release_scene_rts();
    }

    draw_world_content(
        story.visual(),
        screen,
        Some(story),
        fonts,
        bundle,
        textures,
        theme,
        layout,
        persistent,
        skip_mode,
        hide_hotspots,
        sw,
        sh,
        None,
        (0.0, 0.0),
        None,
        true,
        None,
    );
    save_last_snapshot(story.visual(), &effects_current());
    if !ui_hidden {
        draw_story_ui(
            screen,
            hotspot_keep,
            last_hotspot_line.as_ref(),
            fonts,
            theme,
            layout,
            bundle,
            textures,
            sw,
            sh,
            persistent.settings.reduce_motion,
            persistent.settings.text_scale as f64,
        );
    }
    anim_end_frame();
}

fn draw_cover(texture: &Texture2D, sw: f32, sh: f32) {
    let scale = (sw / texture.width()).max(sh / texture.height());
    draw_texture_ex(
        texture,
        0.0,
        0.0,
        WHITE,
        DrawTextureParams {
            dest_size: Some(vec2(texture.width() * scale, texture.height() * scale)),
            ..Default::default()
        },
    );
}

#[allow(clippy::too_many_arguments)]
fn draw_animation_frame(
    texture: &Texture2D,
    frame: &crate::animation::AnimationFrame,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    tint: Color,
) {
    let inset = 0.5_f32.min(frame.w as f32 * 0.25);
    draw_texture_ex(
        texture,
        x,
        y,
        tint,
        DrawTextureParams {
            dest_size: Some(vec2(w, h)),
            source: Some(Rect {
                x: frame.x as f32 + inset,
                y: frame.y as f32 + inset,
                w: (frame.w as f32 - inset * 2.0).max(1.0),
                h: (frame.h as f32 - inset * 2.0).max(1.0),
            }),
            ..Default::default()
        },
    );
}

#[allow(clippy::too_many_arguments)]
fn draw_cover_camera(
    texture: &Texture2D,
    sw: f32,
    sh: f32,
    world_w: f32,
    world_h: f32,
    camera: CameraState,
    shake_x: f64,
    shake_y: f64,
) {
    let rect = crate::layout::background_rect(sw, sh, world_w, world_h, camera);
    draw_texture_ex(
        texture,
        rect.x + shake_x as f32 * sw,
        rect.y + shake_y as f32 * sh,
        WHITE,
        DrawTextureParams {
            dest_size: Some(vec2(rect.w, rect.h)),
            ..Default::default()
        },
    );
}

#[derive(Clone, Debug, PartialEq)]
struct SpriteAnimLayer {
    asset: String,
    rep: String,
    alpha: f32,
    old: bool,
}

/// Draw layers for an animated sprite during a transition: the old texture
/// frame underneath (expression crossfade) and the new frame on top. Each
/// layer gets its own animation clock rep so both keep playing.
fn sprite_anim_layers(
    id: &str,
    new_asset: &str,
    old_asset: Option<&str>,
    frame: &crate::element_transitions::ElementFrame,
) -> Vec<SpriteAnimLayer> {
    let alpha = frame.alpha.clamp(0.0, 1.0);
    let mut layers = Vec::new();
    if let Some(old) = old_asset {
        if frame.old_alpha > 0.001 {
            let a = (alpha * frame.old_alpha).clamp(0.0, 1.0);
            if a > 0.0 {
                layers.push(SpriteAnimLayer {
                    asset: old.to_string(),
                    rep: format!("sprite:{id}:old"),
                    alpha: a,
                    old: true,
                });
            }
        }
    }
    let a = (alpha * frame.new_alpha).clamp(0.0, 1.0);
    if a > 0.0 {
        layers.push(SpriteAnimLayer {
            asset: new_asset.to_string(),
            rep: format!("sprite:{id}"),
            alpha: a,
            old: false,
        });
    }
    layers
}

#[allow(clippy::too_many_arguments)]
fn draw_sprites(
    visual: &vn_core::story::VisualState,
    sw: f32,
    sh: f32,
    world_w: f32,
    world_h: f32,
    bundle: &Bundle,
    textures: &mut Textures,
    camera: CameraState,
    shake_x: f64,
    shake_y: f64,
    reduce_motion: bool,
) {
    // Back-to-front order comes from vn_core (kept in StoryState), so live play
    // and a loaded save stack sprites the same way. Exiting hide transitions
    // keep their previous slot in that order.
    let still = crate::preview::still();
    let exiting_ids: std::collections::BTreeSet<String> = SPRITE_ANIMS.with(|c| {
        c.borrow()
            .iter()
            .filter(|(id, a)| a.exiting_sprite.is_some() && !visual.has_sprite(id))
            .map(|(id, _)| id.clone())
            .collect()
    });
    let order = LAST_ORDER.with(|c| sprite_render_order(visual, &c.borrow(), &exiting_ids));
    LAST_ORDER.with(|c| {
        *c.borrow_mut() = order.iter().map(|(id, _)| id.clone()).collect();
    });
    for (id, is_exiting) in order {
        if is_exiting {
            let pair = SPRITE_ANIMS.with(|c| {
                c.borrow()
                    .get(&id)
                    .and_then(|a| a.exiting_sprite.clone().map(|sprite| (sprite, a.frame())))
            });
            if let Some((sprite, frame)) = pair {
                draw_sprite_frame(
                    &sprite, frame, None, sw, sh, world_w, world_h, bundle, textures, camera,
                    shake_x, shake_y,
                );
            }
            continue;
        }
        let Some(sprite) = visual.sprite(&id) else {
            continue;
        };
        LAST_SPRITES.with(|c| {
            c.borrow_mut().insert(id.clone(), sprite.clone());
        });
        let sprite_rep = format!("sprite:{id}");
        let anim = talk_frame_for(bundle, textures, &sprite_rep, &id, Some(&sprite.expression))
            .or_else(|| {
                sprite.asset.as_deref().and_then(|asset| {
                    if textures.animation(bundle, asset).is_some() {
                        animation_frame(
                            bundle,
                            textures,
                            &format!("sprite:{id}"),
                            asset,
                            still,
                            reduce_motion,
                        )
                    } else {
                        None
                    }
                })
            });
        let (frame, old_asset) = SPRITE_ANIMS.with(|c| {
            c.borrow()
                .get(&id)
                .map(|a| (a.frame(), a.old_asset.clone()))
                .unwrap_or((crate::element_transitions::ElementFrame::default(), None))
        });
        if let Some((texture, def, frame_index)) = anim {
            let (lw, lh) = def.logical_dimensions();
            let screen_pos = |aspect: f32| {
                let base = crate::layout::sprite_stage_rect(
                    sw,
                    sh,
                    aspect,
                    &sprite.position,
                    sprite.scale,
                );
                let staged =
                    crate::layout::sprite_frame_rect(base, frame.x, frame.y, frame.scale, sw, sh);
                let rect =
                    crate::layout::sprite_camera_rect(staged, sw, sh, world_w, world_h, camera);
                (rect.x, rect.y, rect.w, rect.h)
            };
            let new_asset = sprite.asset.as_deref().unwrap_or_default();
            for layer in sprite_anim_layers(&id, new_asset, old_asset.as_deref(), &frame) {
                if layer.alpha <= 0.001 {
                    continue;
                }
                if !layer.old {
                    let aspect = lw as f32 / lh.max(1) as f32;
                    let (sx, sy, dw, dh) = screen_pos(aspect);
                    draw_animation_frame(
                        &texture,
                        &def.frames[frame_index],
                        sx + shake_x as f32 * sw,
                        sy + shake_y as f32 * sh,
                        dw,
                        dh,
                        Color::new(1.0, 1.0, 1.0, 0.98 * layer.alpha),
                    );
                } else if textures.animation(bundle, &layer.asset).is_some() {
                    if let Some((otex, odef, oframe)) = animation_frame(
                        bundle,
                        textures,
                        &layer.rep,
                        &layer.asset,
                        still,
                        reduce_motion,
                    ) {
                        let (olw, olh) = odef.logical_dimensions();
                        let oaspect = olw as f32 / olh.max(1) as f32;
                        let (sx, sy, dw, dh) = screen_pos(oaspect);
                        draw_animation_frame(
                            &otex,
                            &odef.frames[oframe],
                            sx + shake_x as f32 * sw,
                            sy + shake_y as f32 * sh,
                            dw,
                            dh,
                            Color::new(1.0, 1.0, 1.0, 0.98 * layer.alpha),
                        );
                    }
                } else if let Some(otex) = textures.get(bundle, &layer.asset) {
                    let oaspect = if otex.height() > 0.0 {
                        otex.width() / otex.height()
                    } else {
                        lw as f32 / lh.max(1) as f32
                    };
                    let (sx, sy, dw, dh) = screen_pos(oaspect);
                    draw_texture_ex(
                        &otex,
                        sx + shake_x as f32 * sw,
                        sy + shake_y as f32 * sh,
                        Color::new(1.0, 1.0, 1.0, 0.98 * layer.alpha),
                        DrawTextureParams {
                            dest_size: Some(vec2(dw, dh)),
                            ..Default::default()
                        },
                    );
                }
            }
        } else {
            draw_sprite_frame(
                sprite,
                frame,
                old_asset.as_deref(),
                sw,
                sh,
                world_w,
                world_h,
                bundle,
                textures,
                camera,
                shake_x,
                shake_y,
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_sprite_frame(
    sprite: &vn_core::story::SpriteState,
    frame: crate::element_transitions::ElementFrame,
    old_asset: Option<&str>,
    sw: f32,
    sh: f32,
    world_w: f32,
    world_h: f32,
    bundle: &Bundle,
    textures: &mut Textures,
    camera: CameraState,
    shake_x: f64,
    shake_y: f64,
) {
    let Some(asset) = &sprite.asset else {
        return;
    };
    let draw_tex = |texture: &Texture2D, alpha: f32| {
        let aspect = if texture.height() > 0.0 {
            texture.width() / texture.height()
        } else {
            0.5
        };
        let base = crate::layout::sprite_stage_rect(sw, sh, aspect, &sprite.position, sprite.scale);
        let staged = crate::layout::sprite_frame_rect(base, frame.x, frame.y, frame.scale, sw, sh);
        let rect = crate::layout::sprite_camera_rect(staged, sw, sh, world_w, world_h, camera);
        let mut tint = Color::new(1.0, 1.0, 1.0, 0.98 * alpha.clamp(0.0, 1.0));
        if alpha <= 0.001 {
            tint.a = 0.0;
        }
        draw_texture_ex(
            texture,
            rect.x + shake_x as f32 * sw,
            rect.y + shake_y as f32 * sh,
            tint,
            DrawTextureParams {
                dest_size: Some(vec2(rect.w, rect.h)),
                ..Default::default()
            },
        );
    };
    if let Some(old) = old_asset {
        if frame.old_alpha > 0.001 {
            if let Some(tex) = textures.get(bundle, old) {
                draw_tex(&tex, frame.alpha * frame.old_alpha);
            }
        }
    }
    if let Some(tex) = textures.get(bundle, asset) {
        draw_tex(&tex, frame.alpha * frame.new_alpha);
    }
}

/// The font for a text style: its role override, or the section's default role.
fn style_font(
    fonts: &FontRoles,
    role: Option<vn_core::theme::FontRole>,
    default: vn_core::theme::FontRole,
) -> &Font {
    fonts.for_role(role.unwrap_or(default))
}

fn theme_color(value: &str) -> Color {
    parse_hex_color(value).unwrap_or(WHITE)
}

fn with_opacity(color: Color, opacity: f64) -> Color {
    let mut color = color;
    color.a = opacity.clamp(0.0, 1.0) as f32;
    color
}

fn fill_panel_color(
    rect: Area,
    color: Color,
    image: bool,
    slice: &vn_core::theme::Slice,
    scale: f32,
) {
    let area = if image {
        crate::nineslice::content_rect(
            crate::nineslice::Rect::new(rect.x, rect.y, rect.w, rect.h),
            slice,
            scale,
        )
    } else {
        crate::nineslice::Rect::new(rect.x, rect.y, rect.w, rect.h)
    };
    draw_rectangle(area.x, area.y, area.w, area.h, color);
}

#[allow(clippy::too_many_arguments)]
fn draw_panel(
    rect: Area,
    color: &str,
    opacity: f64,
    image: Option<&str>,
    slice: &vn_core::theme::Slice,
    border: &vn_core::theme::BorderStyle,
    bundle: &Bundle,
    textures: &mut Textures,
    layout: &UiLayout,
) {
    fill_panel_color(
        rect,
        with_opacity(theme_color(color), opacity),
        image.is_some(),
        slice,
        layout.font_scale,
    );
    if let Some(path) = image {
        if let Some(texture) = textures.get(bundle, path) {
            draw_nine_slice(&texture, rect, slice, layout.font_scale, WHITE);
        }
    }
    if border.width > 0.0 {
        if let Some(color) = border.color.as_deref() {
            draw_rectangle_lines(
                rect.x,
                rect.y,
                rect.w,
                rect.h,
                layout.h(border.width).max(1.0),
                theme_color(color),
            );
        }
    }
}

/// Draw a texture into `rect`, using `slice` margins as a 9-slice when set.
fn draw_nine_slice(
    texture: &Texture2D,
    rect: Area,
    slice: &vn_core::theme::Slice,
    scale: f32,
    tint: Color,
) {
    let Some(parts) = crate::nineslice::layout(
        crate::nineslice::Rect::new(rect.x, rect.y, rect.w, rect.h),
        slice,
        scale,
        texture.width(),
        texture.height(),
    ) else {
        draw_texture_ex(
            texture,
            rect.x,
            rect.y,
            tint,
            DrawTextureParams {
                dest_size: Some(vec2(rect.w, rect.h)),
                ..Default::default()
            },
        );
        return;
    };
    for part in parts {
        draw_texture_ex(
            texture,
            part.dest.x,
            part.dest.y,
            tint,
            DrawTextureParams {
                dest_size: Some(vec2(part.dest.w, part.dest.h)),
                source: Some(Rect {
                    x: part.source.x,
                    y: part.source.y,
                    w: part.source.w,
                    h: part.source.h,
                }),
                ..Default::default()
            },
        );
    }
}

fn draw_letterbox(theme: &Theme, layout: &UiLayout, sw: f32, sh: f32) {
    let color = theme_color(&theme.screen.letterbox_color);
    let area = layout.area;
    if area.y > 0.0 {
        draw_rectangle(0.0, 0.0, sw, area.y, color);
        draw_rectangle(0.0, area.y + area.h, sw, sh - area.y - area.h, color);
    }
    if area.x > 0.0 {
        draw_rectangle(0.0, 0.0, area.x, sh, color);
        draw_rectangle(area.x + area.w, 0.0, sw - area.x - area.w, sh, color);
    }
}

static BACKDROP_BLUR_WARNED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

fn warn_backdrop_blur_fallback() {
    if !BACKDROP_BLUR_WARNED.swap(true, std::sync::atomic::Ordering::Relaxed) {
        eprintln!("menu backdrop blur: render target unavailable, falling back to game_frame_dim");
    }
}

fn warn_faux_italic() {
    static WARNED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if !WARNED.swap(true, std::sync::atomic::Ordering::Relaxed) {
        eprintln!("rich text italic: render target unavailable, drawing upright text");
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_rich_glyph(
    text: &str,
    font: &Font,
    size: f32,
    color: Color,
    x: f32,
    y: f32,
    faux_bold: bool,
    faux_italic: bool,
    shake: Option<f64>,
    wave: Option<f64>,
    revealed: usize,
) {
    let font_key = format!("{font:p}");
    let italic_rt = faux_italic && crate::italic::motion_allows_italic_rt(shake, wave);
    if italic_rt
        && crate::italic::draw_italic_run(
            text, font, &font_key, size, color, x, y, revealed, faux_bold,
        )
    {
        return;
    }
    if italic_rt {
        // Only a failed/unavailable RT warns; shake/wave runs use upright by design.
        warn_faux_italic();
    }
    draw_text_ex(
        text,
        x,
        y,
        TextParams {
            font: Some(font),
            font_size: size.round().max(1.0) as u16,
            color,
            ..Default::default()
        },
    );
    if faux_bold {
        draw_text_ex(
            text,
            x + (size * 0.04).max(0.5),
            y,
            TextParams {
                font: Some(font),
                font_size: size.round().max(1.0) as u16,
                color,
                ..Default::default()
            },
        );
    }
}

fn glyph_role(
    glyph: &crate::rich_layout::StyledGlyph,
    default: vn_core::theme::FontRole,
) -> vn_core::theme::FontRole {
    match glyph.font.as_deref() {
        Some("name") => vn_core::theme::FontRole::Name,
        Some("ui") => vn_core::theme::FontRole::Ui,
        _ => default,
    }
}

#[allow(clippy::too_many_arguments)]
fn try_draw_italic_run(
    glyphs: &[crate::rich_layout::StyledGlyph],
    start: usize,
    base_size: f32,
    base_color: Color,
    default_role: vn_core::theme::FontRole,
    fonts: &FontRoles,
    x: f32,
    baseline_y: f32,
    revealed: usize,
) -> Option<(usize, f32)> {
    let first = glyphs.get(start)?;
    if first.shake.is_some() || first.wave.is_some() {
        return None;
    }
    let role = glyph_role(first, default_role);
    let (font, faux_bold, faux_italic) = fonts.resolve_rich(role, first.bold, first.italic);
    if !faux_italic {
        return None;
    }
    let end = start + crate::rich_layout::italic_run_len(glyphs, start).max(1);
    let mut run = String::new();
    for glyph in &glyphs[start..end] {
        run.push(glyph.ch);
    }
    let size = base_size * (first.size_percent as f32 / 100.0);
    let color = first
        .color
        .as_deref()
        .map(|color| with_opacity(theme_color(color), base_color.a as f64))
        .unwrap_or(base_color);
    let revealed_count = glyphs[start..end]
        .iter()
        .take_while(|g| g.char_index < revealed)
        .count();
    let font_key = format!("{font:p}");
    if !crate::italic::draw_italic_run(
        &run,
        font,
        &font_key,
        size,
        color,
        x,
        baseline_y,
        revealed_count,
        faux_bold,
    ) {
        return None;
    }
    let mut advance = 0.0;
    for glyph in &glyphs[start..end] {
        let gsize = base_size * (glyph.size_percent as f32 / 100.0);
        let gcolor = glyph
            .color
            .as_deref()
            .map(|color| with_opacity(theme_color(color), base_color.a as f64))
            .unwrap_or(base_color);
        let mut buf = [0u8; 4];
        let text = glyph.ch.encode_utf8(&mut buf);
        let w = measure_text(text, Some(font), gsize.round().max(1.0) as u16, 1.0).width;
        if glyph.char_index < revealed && glyph.underline {
            draw_rectangle(
                x + advance,
                baseline_y + gsize * 0.12,
                w,
                (gsize * 0.06).max(1.0),
                gcolor,
            );
        }
        if glyph.char_index < revealed && glyph.strike {
            draw_rectangle(
                x + advance,
                baseline_y - gsize * 0.32,
                w,
                (gsize * 0.06).max(1.0),
                gcolor,
            );
        }
        advance += w;
    }
    Some((end, advance))
}

fn draw_adv_gradient(theme: &Theme, layout: &UiLayout) {
    let gradient = &theme.dialogue.adv.gradient;
    let area = layout.area;
    let height = layout.h(gradient.height).clamp(0.0, area.h.max(0.0));
    if height <= 0.0 {
        return;
    }
    let top = gradient.top_opacity.clamp(0.0, 1.0) as f32;
    let bottom = gradient.bottom_opacity.clamp(0.0, 1.0) as f32;
    if top <= 0.0 && bottom <= 0.0 {
        return;
    }
    let color = theme_color(&gradient.color);
    let bands = 128;
    let y = area.y + area.h - height;
    for band in 0..bands {
        let t0 = band as f32 / bands as f32;
        let t1 = (band + 1) as f32 / bands as f32;
        let alpha = top + (bottom - top) * (t0 + t1) * 0.5;
        draw_rectangle(
            area.x,
            y + height * t0,
            area.w,
            height * (t1 - t0),
            with_opacity(color, alpha as f64),
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_adv_dialogue(
    dialogue: &Dialogue,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    reduce_motion: bool,
    text_scale: f64,
) {
    let adv = &theme.dialogue.adv;
    draw_adv_gradient(theme, layout);
    let geometry = AdvGeometry::new(theme, layout, dialogue.has_speaker(), text_scale);
    let lines = dialogue
        .pages
        .get(dialogue.page)
        .map_or(0, |page| page.len());
    let block = geometry.block_for_lines(lines);
    let name_font = style_font(fonts, adv.name_style.font, vn_core::theme::FontRole::Name);
    if adv.show_name {
        if let Some(speaker) = &dialogue.speaker {
            let color = dialogue
                .name_color
                .unwrap_or_else(|| theme_color(&adv.name_style.color));
            draw_text_ex(
                speaker,
                block.x,
                block.y + geometry.name_size as f32,
                TextParams {
                    font: Some(name_font),
                    font_size: geometry.name_size,
                    color,
                    ..Default::default()
                },
            );
        }
    }
    let default_role = adv
        .text_style
        .font
        .unwrap_or(vn_core::theme::FontRole::Dialogue);
    let base_color = theme_color(&adv.text_style.color);
    let text_size = geometry.text_size;
    let mut text_y = geometry.first_text_baseline(block);
    let mut line_index = 0usize;
    let revealed = dialogue.typing.revealed.floor() as usize;
    // The editor types over the line: its own letters, the name stays.
    let typed_over = crate::visual_query::text_hidden();
    if let Some(lines) = dialogue.pages.get(dialogue.page).filter(|_| !typed_over) {
        for line in lines {
            let mut x = block.x;
            let mut gi = 0usize;
            while gi < line.glyphs.len() {
                let glyph = &line.glyphs[gi];
                if glyph.char_index >= revealed {
                    break;
                }
                if let Some((next, advance)) = try_draw_italic_run(
                    &line.glyphs,
                    gi,
                    text_size as f32,
                    base_color,
                    default_role,
                    fonts,
                    x,
                    text_y,
                    revealed,
                ) {
                    x += advance;
                    gi = next;
                    continue;
                }
                let size = text_size as f32 * (glyph.size_percent as f32 / 100.0);
                let role = match glyph.font.as_deref() {
                    Some("name") => vn_core::theme::FontRole::Name,
                    Some("ui") => vn_core::theme::FontRole::Ui,
                    _ => default_role,
                };
                let (font, faux_bold, faux_italic) =
                    fonts.resolve_rich(role, glyph.bold, glyph.italic);
                let color = glyph
                    .color
                    .as_deref()
                    .map(theme_color)
                    .unwrap_or(base_color);
                let mut buf = [0u8; 4];
                let text: &str = glyph.ch.encode_utf8(&mut buf);
                let (dx, dy) = if crate::preview::still() {
                    (0.0, 0.0)
                } else {
                    crate::rich_layout::motion_offset(
                        glyph.char_index + 1,
                        line_index as u64 + 1,
                        get_time(),
                        glyph.shake,
                        glyph.wave,
                    )
                };
                draw_rich_glyph(
                    text,
                    font,
                    size,
                    color,
                    x + dx,
                    text_y + dy,
                    faux_bold,
                    faux_italic,
                    glyph.shake,
                    glyph.wave,
                    1,
                );
                let advance =
                    measure_text(text, Some(font), size.round().max(1.0) as u16, 1.0).width;
                if glyph.underline {
                    draw_rectangle(
                        x,
                        text_y + dy + size * 0.12,
                        advance,
                        (size * 0.06).max(1.0),
                        color,
                    );
                }
                if glyph.strike {
                    draw_rectangle(
                        x,
                        text_y + dy - size * 0.32,
                        advance,
                        (size * 0.06).max(1.0),
                        color,
                    );
                }
                x += advance;
                gi += 1;
            }
            text_y += geometry.line_height;
            line_index += 1;
        }
    }
    if dialogue.waits && dialogue.page_fully_revealed() {
        let indicator = &adv.continue_indicator;
        let rect = geometry.indicator_rect;
        let alpha = ingame::adv_indicator_alpha(get_time(), indicator.pulse, reduce_motion);
        if let Some(image) = &indicator.image {
            if let Some(texture) = textures.get(bundle, image) {
                draw_texture_ex(
                    &texture,
                    rect.x,
                    rect.y,
                    Color::new(1.0, 1.0, 1.0, alpha),
                    DrawTextureParams {
                        dest_size: Some(vec2(rect.w, rect.h)),
                        ..Default::default()
                    },
                );
            }
        } else if !indicator.glyph.is_empty() {
            let font = style_font(fonts, indicator.font, vn_core::theme::FontRole::Dialogue);
            let size = layout.font_size(indicator.size.max(1.0));
            let width = measure_text(&indicator.glyph, Some(font), size, 1.0).width;
            draw_text_ex(
                &indicator.glyph,
                rect.x + (rect.w - width) * 0.5,
                rect.y + rect.h * 0.78,
                TextParams {
                    font: Some(font),
                    font_size: size,
                    color: with_opacity(theme_color(&indicator.color), alpha as f64),
                    ..Default::default()
                },
            );
        }
    }
}

/// Measure a speaker name for the plate: advance width plus the font's
/// ascent/descent around the draw baseline (so descenders are inside the
/// plate even when theme padding is small or zero).
fn measure_name_text(font: &Font, size: u16, text: &str) -> NameMetrics {
    let dims = measure_text(text, Some(font), size, 1.0);
    // Reference glyphs cover ascenders/descenders in Latin and Cyrillic; the
    // actual name may contain taller/descending glyphs, so take the max.
    let reference = measure_text("AgjpqyДЦЩЁ", Some(font), size, 1.0);
    let ascent = reference.offset_y.max(dims.offset_y);
    let descent = (reference.height - reference.offset_y)
        .max(dims.height - dims.offset_y)
        .max(0.0);
    NameMetrics {
        width: dims.width.max(0.0),
        ascent: ascent.max(0.0),
        descent,
    }
}

/// The speaker's name as it is drawn on the dialogue box, cut when too long,
/// and where it and its plate are.
fn name_on_box(
    speaker: &str,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    box_rect: crate::layout::Area,
) -> (String, crate::layout::DialogueNameGeometry) {
    let style = &theme.dialogue.name.text;
    let font = style_font(fonts, style.font, vn_core::theme::FontRole::Name);
    let size = layout.font_size(style.size);
    let max_text_w = dialogue_name_max_text_w(theme, layout, box_rect);
    let shown = fit_dialogue_name(speaker, max_text_w, |text| {
        measure_name_text(font, size, text).width
    });
    let metrics = measure_name_text(font, size, &shown);
    let geometry = dialogue_name_geometry(theme, layout, box_rect, metrics);
    (shown, geometry)
}

#[allow(clippy::too_many_arguments)]
fn draw_dialogue(
    dialogue: &Dialogue,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    reduce_motion: bool,
    text_scale: f64,
) {
    if theme.dialogue.mode == DialogueMode::Adv {
        draw_adv_dialogue(
            dialogue,
            fonts,
            theme,
            layout,
            bundle,
            textures,
            reduce_motion,
            text_scale,
        );
        return;
    }
    let scaled_layout = layout.scaled(text_scale as f32);
    let geometry =
        DialogueGeometry::with_text_scale(theme, layout, dialogue.has_speaker(), text_scale);
    let dialog = &theme.dialogue;
    let box_style = &dialog.r#box;
    draw_panel(
        geometry.box_rect,
        &box_style.color,
        box_style.opacity,
        box_style.image.as_deref(),
        &box_style.slice,
        &box_style.border,
        bundle,
        textures,
        layout,
    );
    let name_style = &dialog.name;
    let name_font = style_font(fonts, name_style.text.font, vn_core::theme::FontRole::Name);
    let text_size = scaled_layout.font_size(dialog.text.size);
    let name_size = layout.font_size(name_style.text.size);
    let mut text_y =
        geometry.first_text_baseline(dialogue.has_speaker(), name_size as f32, text_size as f32);

    if let Some(speaker) = &dialogue.speaker {
        let color = dialogue
            .name_color
            .unwrap_or_else(|| theme_color(&name_style.text.color));
        let plate = &name_style.plate;
        let (shown, name_geometry) = name_on_box(speaker, fonts, theme, layout, geometry.box_rect);
        if plate.color.is_some() || plate.image.is_some() || plate.border.width > 0.0 {
            draw_panel(
                name_geometry.plate,
                plate.color.as_deref().unwrap_or("#000000"),
                plate.opacity,
                plate.image.as_deref(),
                &plate.slice,
                &plate.border,
                bundle,
                textures,
                layout,
            );
        }
        draw_text_ex(
            &shown,
            name_geometry.text_x,
            name_geometry.text_baseline_y,
            TextParams {
                font: Some(name_font),
                font_size: name_size,
                color,
                ..Default::default()
            },
        );
    }

    let base_color = theme_color(&dialog.text.color);
    let mut line_index = 0usize;
    let revealed = dialogue.typing.revealed.floor() as usize;
    // While the editor's text field is open only the line itself goes: the name
    // and the arrow stay, so nothing else on the box blinks.
    let typed_over = crate::visual_query::text_hidden();
    if let Some(lines) = dialogue.pages.get(dialogue.page).filter(|_| !typed_over) {
        for line in lines {
            let mut x = geometry.inner_x;
            let mut gi = 0usize;
            while gi < line.glyphs.len() {
                let glyph = &line.glyphs[gi];
                if glyph.char_index >= revealed {
                    break;
                }
                if let Some((next, advance)) = try_draw_italic_run(
                    &line.glyphs,
                    gi,
                    text_size as f32,
                    base_color,
                    vn_core::theme::FontRole::Dialogue,
                    fonts,
                    x,
                    text_y,
                    revealed,
                ) {
                    x += advance;
                    gi = next;
                    continue;
                }
                let size = text_size as f32 * (glyph.size_percent as f32 / 100.0);
                let role = match glyph.font.as_deref() {
                    Some("name") => vn_core::theme::FontRole::Name,
                    Some("ui") => vn_core::theme::FontRole::Ui,
                    _ => vn_core::theme::FontRole::Dialogue,
                };
                let (font, faux_bold, faux_italic) =
                    fonts.resolve_rich(role, glyph.bold, glyph.italic);
                let color = glyph
                    .color
                    .as_deref()
                    .map(theme_color)
                    .unwrap_or(base_color);
                let mut buf = [0u8; 4];
                let text: &str = glyph.ch.encode_utf8(&mut buf);
                let (dx, dy) = if crate::preview::still() {
                    (0.0, 0.0)
                } else {
                    crate::rich_layout::motion_offset(
                        glyph.char_index + 1,
                        line_index as u64 + 1,
                        get_time(),
                        glyph.shake,
                        glyph.wave,
                    )
                };
                draw_rich_glyph(
                    text,
                    font,
                    size,
                    color,
                    x + dx,
                    text_y + dy,
                    faux_bold,
                    faux_italic,
                    glyph.shake,
                    glyph.wave,
                    1,
                );
                let advance =
                    measure_text(text, Some(font), size.round().max(1.0) as u16, 1.0).width;
                if glyph.underline {
                    draw_rectangle(
                        x,
                        text_y + dy + size * 0.12,
                        advance,
                        (size * 0.06).max(1.0),
                        color,
                    );
                }
                if glyph.strike {
                    draw_rectangle(
                        x,
                        text_y + dy - size * 0.32,
                        advance,
                        (size * 0.06).max(1.0),
                        color,
                    );
                }
                x += advance;
                gi += 1;
            }
            text_y += geometry.line_height;
            line_index += 1;
        }
    }

    if dialogue.waits && dialogue.page_fully_revealed() {
        let indicator = &dialog.continue_indicator;
        let rect = crate::layout::dialogue_continue_rect(theme, layout, geometry.box_rect);
        let size = rect.w;
        let center = vec2(rect.x + rect.w * 0.5, rect.y + rect.h * 0.5);
        if let Some(image) = &indicator.image {
            if let Some(texture) = textures.get(bundle, image) {
                draw_texture_ex(
                    &texture,
                    rect.x,
                    rect.y,
                    WHITE,
                    DrawTextureParams {
                        dest_size: Some(vec2(size, rect.h)),
                        ..Default::default()
                    },
                );
            }
        } else {
            let half = size * 0.5;
            draw_triangle(
                vec2(center.x - half, center.y - half * 0.6),
                vec2(center.x + half, center.y - half * 0.6),
                vec2(center.x, center.y + half * 0.6),
                theme_color(&indicator.color),
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
/// How an answer's words sit on its button: drawing and the editor's field
/// over it both use this.
struct ChoiceLabel {
    role: vn_core::theme::FontRole,
    size: f32,
    line_height: f32,
    /// First baseline in window pixels.
    first_baseline: f32,
    laid: crate::rich_layout::LaidRich,
}

/// Room kept on each side of an answer's words inside its button, in theme
/// pixels.
const CHOICE_LABEL_INSET: f64 = 20.0;

fn choice_role(theme: &Theme) -> vn_core::theme::FontRole {
    theme
        .choices
        .button
        .text
        .font
        .unwrap_or(vn_core::theme::FontRole::Dialogue)
}

/// An answer's words in rows on a button `width` wide, in letters `size` tall.
/// They are measured `measured` tall and scaled: trying smaller letters would
/// otherwise fill the font's texture with every size on the way.
fn choice_rows(
    text: &str,
    width: f32,
    size: f32,
    measured: f32,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> crate::rich_layout::LaidRich {
    let role = choice_role(theme);
    crate::rich_layout::layout(
        text,
        1.0,
        size,
        choice_wrap_width(width, layout),
        |ch, glyph, sz| {
            let (gfont, _, _) = fonts.resolve_rich(role, glyph.bold, glyph.italic);
            let mut buf = [0u8; 4];
            let drawn = sz.round().max(1.0);
            let known = if size == measured {
                drawn
            } else {
                (sz * measured / size).round().max(1.0)
            };
            let advance =
                measure_text(ch.encode_utf8(&mut buf), Some(gfont), known as u16, 1.0).width;
            if drawn == known {
                advance
            } else {
                advance * drawn / known
            }
        },
    )
}

/// The buttons of the answers on show and their letters. Drawing, input,
/// sounds and the editor's frames and typing all take it from
/// `choice_geometry`.
#[derive(Clone, Debug, PartialEq)]
struct ChoiceGeometry {
    rects: Vec<Rect>,
    /// Letter size in window pixels, and the one the widths are measured at.
    size: f32,
    measured: f32,
    /// The theme's letters are too large for the screen (`is_crowded`).
    crowded: bool,
    /// The question stays on show: the answers stand beside its box.
    beside: bool,
}

#[derive(Clone, PartialEq)]
struct ChoiceGeometryKey {
    texts: Vec<String>,
    choices: vn_core::theme::Choices,
    kept: Vec<crate::layout::Area>,
    layout: UiLayout,
    text_scale: f64,
    fonts: u64,
}

/// Choices measured at once: the one on show and the editor's stills.
const CHOICE_GEOMETRIES: usize = 4;

/// Measured once for a set of answers, window, font and text scale.
fn choice_geometry(
    options: &[ChoiceView],
    question: Option<&Question>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    text_scale: f64,
) -> std::rc::Rc<ChoiceGeometry> {
    thread_local! {
        static KNOWN: std::cell::RefCell<Vec<(ChoiceGeometryKey, std::rc::Rc<ChoiceGeometry>)>> =
            const { std::cell::RefCell::new(Vec::new()) };
    }
    let kept = question.map_or_else(Vec::new, |question| {
        question_areas(question, fonts, theme, layout)
    });
    let key = ChoiceGeometryKey {
        texts: options.iter().map(|option| option.text.clone()).collect(),
        choices: theme.choices.clone(),
        kept,
        layout: *layout,
        text_scale,
        fonts: fonts.revision,
    };
    let known = KNOWN.with(|known| {
        let known = known.borrow();
        let found = known.iter().find(|(other, _)| *other == key);
        found.map(|(_, geometry)| geometry.clone())
    });
    if let Some(geometry) = known {
        return geometry;
    }
    let geometry = std::rc::Rc::new(measure_choice(
        options, &key.kept, fonts, theme, layout, text_scale,
    ));
    KNOWN.with(|known| {
        let mut known = known.borrow_mut();
        if known.len() == CHOICE_GEOMETRIES {
            known.remove(0);
        }
        known.push((key, geometry.clone()));
    });
    geometry
}

fn measure_choice(
    options: &[ChoiceView],
    kept: &[crate::layout::Area],
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    text_scale: f64,
) -> ChoiceGeometry {
    if !kept.is_empty() {
        let mut measured = 0.0;
        let stack = crate::choice_stack::fit_beside(
            &theme.choices,
            layout,
            text_scale,
            options.len(),
            kept,
            |size, width| {
                measured = layout.font_size(size) as f32;
                let rows = |option: &ChoiceView| {
                    choice_rows(
                        &option.text,
                        width,
                        measured,
                        measured,
                        fonts,
                        theme,
                        layout,
                    )
                    .lines
                    .len()
                };
                options.iter().map(rows).collect()
            },
        );
        if let Some(stack) = stack {
            return ChoiceGeometry {
                rects: stack.rects.into_iter().map(to_mq_rect).collect(),
                size: measured,
                measured,
                crowded: false,
                beside: true,
            };
        }
    }
    let fit = |text_scale: f64| {
        let mut measured = 0.0;
        let stack = crate::choice_stack::fit(
            &theme.choices,
            layout,
            text_scale,
            options.len(),
            |size, width| {
                let size = layout.font_size(size) as f32;
                if measured == 0.0 {
                    measured = size;
                }
                let rows = |option: &ChoiceView| {
                    choice_rows(&option.text, width, size, measured, fonts, theme, layout)
                        .lines
                        .len()
                };
                options.iter().map(rows).collect()
            },
        );
        (stack, measured)
    };
    let (stack, measured) = fit(text_scale);
    let crowded = if text_scale <= 1.0 {
        crate::choice_stack::is_crowded(&theme.choices, &stack)
    } else {
        crate::choice_stack::is_crowded(&theme.choices, &fit(1.0).0)
    };
    let size = layout.font_size(stack.size) as f32;
    if size != measured {
        // Letters of the size that is drawn, before anything is.
        for (option, rect) in options.iter().zip(&stack.rects) {
            choice_rows(&option.text, rect.w, size, size, fonts, theme, layout);
        }
    }
    ChoiceGeometry {
        rects: stack.rects.into_iter().map(to_mq_rect).collect(),
        size,
        measured,
        crowded,
        beside: false,
    }
}

fn choice_label(
    text: &str,
    index: usize,
    geometry: &ChoiceGeometry,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> ChoiceLabel {
    let (rect, size) = (geometry.rects[index], geometry.size);
    let laid = choice_rows(text, rect.w, size, geometry.measured, fonts, theme, layout);
    let line_height = size * crate::choice_stack::ROW_STEP;
    ChoiceLabel {
        role: choice_role(theme),
        size,
        line_height,
        first_baseline: choice_first_baseline(rect, laid.lines.len(), size, line_height),
        laid,
    }
}

/// Opacity of an answer that its condition hides, on the editor's editing
/// frame: faint, and still easy to read.
const HIDDEN_ANSWER_OPACITY: f32 = 0.45;

/// How strongly the answer button at `place` is drawn; `hidden` is empty in
/// the game.
fn choice_opacity(hidden: &[usize], place: usize) -> f32 {
    if hidden.contains(&place) {
        HIDDEN_ANSWER_OPACITY
    } else {
        1.0
    }
}

/// First baseline of an answer's `rows` rows, the block centred top to bottom
/// on its button. An empty answer counts as one row: the editor's caret and
/// the first typed letter stand where its words will be.
fn choice_first_baseline(rect: Rect, rows: usize, size: f32, line_height: f32) -> f32 {
    let total = rows.max(1) as f32 * line_height;
    rect.y + (rect.h - total) / 2.0 + size
}

/// Width the words of an answer wrap at on a button `width` wide.
pub(crate) fn choice_wrap_width(width: f32, layout: &UiLayout) -> f32 {
    (width - layout.w(CHOICE_LABEL_INSET * 2.0)).max(40.0)
}

/// What the editor needs to type answer `index` over its button (see
/// `text_overlay` for lines).
#[cfg(target_arch = "wasm32")]
fn choice_overlay(
    screen: &StoryScreen,
    fonts: &FontRoles,
    bundle: &Bundle,
    theme: &Theme,
    layout: &UiLayout,
    text_scale: f64,
    index: usize,
) -> Option<crate::visual_query::TextOverlay> {
    let StoryScreen::Choice {
        options, question, ..
    } = screen
    else {
        return None;
    };
    let option = options.get(index)?;
    let question = question.as_deref();
    let geometry = choice_geometry(options, question, fonts, theme, layout, text_scale);
    let label = choice_label(&option.text, index, &geometry, fonts, theme, layout);
    let (ascent, descent) = fonts.for_role(label.role).line_metrics(label.size)?;
    let mut end = 0;
    let lines = label
        .laid
        .lines
        .iter()
        .map(|line| {
            let start = line.glyphs.first().map_or(end, |glyph| glyph.char_index);
            end = line
                .glyphs
                .last()
                .map_or(start, |glyph| glyph.char_index + 1);
            (start, end, line.width)
        })
        .collect();
    let role = match label.role {
        vn_core::theme::FontRole::Dialogue => 0,
        vn_core::theme::FontRole::Name => 1,
        vn_core::theme::FontRole::Ui => 2,
    };
    // Answers are drawn in the button's font only (no `{font=…}` runs): every
    // role the field might ask for is that one.
    let faces = font_faces(bundle, theme);
    let faces = [
        faces[role].clone(),
        faces[role].clone(),
        faces[role].clone(),
    ];
    let spans = crate::stage::text_spans(&option.text, |_, bold, italic| {
        let (_, faux_bold, faux_italic) = fonts.resolve_rich(label.role, bold, italic);
        (faux_bold, faux_italic)
    });
    Some(crate::visual_query::TextOverlay {
        text: option.text.clone(),
        crowded: geometry.crowded,
        quote_open: String::new(),
        quote_close: String::new(),
        caption: false,
        font_role: label.role,
        color: crate::ui_blocks::button_text_color(
            &theme.choices.button,
            crate::ui_blocks::ButtonVisualState::Normal,
        )
        .to_string(),
        align: None,
        letter_spacing: 0.0,
        first_baseline: label.first_baseline,
        size: label.size.round() as u16,
        line_height: label.line_height,
        ascent,
        descent,
        lines,
        faces,
        fallbacks: fallback_font_files(bundle),
        spans,
    })
}

#[allow(clippy::too_many_arguments)]
fn draw_choice(
    options: &[ChoiceView],
    question: Option<&Question>,
    hidden: &[usize],
    selected: Option<usize>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
    text_scale: f64,
) {
    draw_rectangle(0.0, 0.0, sw, sh, Color::from_rgba(4, 6, 12, 170));
    let geometry = choice_geometry(options, question, fonts, theme, layout, text_scale);
    // Over the dimmed stage, as bright as when it was read.
    if let Some(question) = question.filter(|_| geometry.beside) {
        draw_dialogue(
            &question.dialogue,
            fonts,
            theme,
            layout,
            bundle,
            textures,
            true,
            text_scale,
        );
    }
    for (index, option) in options.iter().enumerate() {
        let rect = geometry.rects[index];
        let dim = choice_opacity(hidden, index);
        let state = if button_is_pressed(index) {
            ButtonState::Pressed
        } else if selected == Some(index) {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        };
        let style = match state {
            ButtonState::Normal => &theme.choices.button.normal,
            ButtonState::Hover => &theme.choices.button.hover,
            ButtonState::Pressed => &theme.choices.button.pressed,
        };
        draw_state_style(rect, style, dim, layout, bundle, textures);
        // The editor types this answer over the button: its own letters.
        if crate::visual_query::hidden_choice() == Some(index) {
            continue;
        }
        let ChoiceLabel {
            role: default_role,
            size,
            line_height: line_h,
            first_baseline,
            laid,
        } = choice_label(&option.text, index, &geometry, fonts, theme, layout);
        let faded = |color: Color| with_opacity(color, dim as f64);
        let color = faded(theme_color(crate::ui_blocks::button_text_color(
            &theme.choices.button,
            state.visual(),
        )));
        let mut y = first_baseline;
        for line in &laid.lines {
            let mut x = rect.x + (rect.w - line.width) / 2.0;
            let mut gi = 0usize;
            while gi < line.glyphs.len() {
                let glyph = &line.glyphs[gi];
                if let Some((next, advance)) = try_draw_italic_run(
                    &line.glyphs,
                    gi,
                    size,
                    color,
                    default_role,
                    fonts,
                    x,
                    y,
                    usize::MAX,
                ) {
                    x += advance;
                    gi = next;
                    continue;
                }
                let gsize = size * glyph.size_percent as f32 / 100.0;
                let gcolor = glyph.color.as_deref().map(theme_color).map_or(color, faded);
                let (gfont, faux_bold, faux_italic) =
                    fonts.resolve_rich(default_role, glyph.bold, glyph.italic);
                let mut buf = [0u8; 4];
                let text: &str = glyph.ch.encode_utf8(&mut buf);
                draw_rich_glyph(
                    text,
                    gfont,
                    gsize,
                    gcolor,
                    x,
                    y,
                    faux_bold,
                    faux_italic,
                    None,
                    None,
                    1,
                );
                let advance = measure_text(text, Some(gfont), gsize as u16, 1.0).width;
                if glyph.underline {
                    draw_rectangle(
                        x,
                        y + gsize * 0.12,
                        advance,
                        (gsize * 0.06).max(1.0),
                        gcolor,
                    );
                }
                if glyph.strike {
                    draw_rectangle(
                        x,
                        y - gsize * 0.32,
                        advance,
                        (gsize * 0.06).max(1.0),
                        gcolor,
                    );
                }
                x += advance;
                gi += 1;
            }
            y += line_h;
        }
    }
}

/// Destination of a caption frame image inside the padded caption rect.
/// Nine-slice and stretch fill the rect; fit contains and centres the image.
pub(crate) fn caption_frame_rect(
    rect: Area,
    tex_w: f32,
    tex_h: f32,
    mode: vn_core::theme::CaptionFrameMode,
) -> Area {
    match mode {
        vn_core::theme::CaptionFrameMode::NineSlice | vn_core::theme::CaptionFrameMode::Stretch => {
            rect
        }
        vn_core::theme::CaptionFrameMode::Fit => {
            if tex_w <= 0.0 || tex_h <= 0.0 || rect.w <= 0.0 || rect.h <= 0.0 {
                return rect;
            }
            let scale = (rect.w / tex_w).min(rect.h / tex_h);
            let w = tex_w * scale;
            let h = tex_h * scale;
            Area {
                x: rect.x + (rect.w - w) / 2.0,
                y: rect.y + (rect.h - h) / 2.0,
                w,
                h,
            }
        }
    }
}

/// Maximum outline copies per glyph, so the count stays bounded on huge
/// windows. Within this budget the ring step is 1 px for a smooth, pinhole-free
/// outline.
const MAX_OUTLINE_OFFSETS: usize = 5000;

/// Offsets that cover a disk of radius `width` for a text outline: concentric
/// rings spaced 1 px apart with points at most 1 px apart along each ring,
/// plus the centre. The copied caption is cached in render targets, so this
/// dense sampling is paid only when a new glyph appears, not every frame.
// `!(width > 0.0)` also turns a NaN width away.
#[allow(clippy::neg_cmp_op_on_partial_ord)]
fn outline_offsets(width: f32, _stroke: f32) -> Vec<(f32, f32)> {
    if !(width > 0.0) {
        return Vec::new();
    }
    const STEP: f32 = 1.0;
    let mut ring_step = STEP;
    loop {
        let mut offsets = Vec::new();
        let mut ring = width;
        while ring > 0.0 {
            let count = ((std::f32::consts::TAU * ring) / STEP).ceil().max(1.0) as usize;
            for index in 0..count {
                let angle = index as f32 * std::f32::consts::TAU / count as f32;
                offsets.push((angle.cos() * ring, angle.sin() * ring));
            }
            ring -= ring_step;
        }
        offsets.push((0.0, 0.0));
        if offsets.len() <= MAX_OUTLINE_OFFSETS || ring_step > width.max(1.5) * 2.0 {
            return offsets;
        }
        ring_step *= 1.12;
    }
}

/// Faux-italic outline ring: keep the outer boundary dense (smooth silhouette)
/// and sample the interior more coarsely, where shifted glyph copies overlap.
// `!(width > 0.0)` also turns a NaN width away.
#[allow(clippy::neg_cmp_op_on_partial_ord)]
fn italic_outline_offsets(width: f32) -> Vec<(f32, f32)> {
    if !(width > 0.0) {
        return Vec::new();
    }
    const OUTER_STEP: f32 = 1.0;
    let mut offsets = Vec::new();
    let outer_count = ((std::f32::consts::TAU * width) / OUTER_STEP)
        .ceil()
        .max(1.0) as usize;
    for index in 0..outer_count {
        let angle = index as f32 * std::f32::consts::TAU / outer_count as f32;
        offsets.push((angle.cos() * width, angle.sin() * width));
    }
    let inner_step = 2.0;
    let mut ring = width - inner_step;
    while ring > 0.0 {
        let count = ((std::f32::consts::TAU * ring) / inner_step)
            .ceil()
            .max(1.0) as usize;
        for index in 0..count {
            let angle = index as f32 * std::f32::consts::TAU / count as f32;
            offsets.push((angle.cos() * ring, angle.sin() * ring));
        }
        ring -= inner_step;
    }
    offsets.push((0.0, 0.0));
    if offsets.len() > MAX_OUTLINE_OFFSETS {
        return outline_offsets(width, 0.0);
    }
    offsets
}

struct CaptionGlyphDraw<'a> {
    ch: char,
    font: &'a Font,
    size: f32,
    color: Color,
    x: f32,
    y: f32,
    faux_bold: bool,
    faux_italic: bool,
    underline: bool,
    strike: bool,
}

#[allow(clippy::too_many_arguments)]
fn collect_caption_glyphs<'a>(
    lines: &[crate::rich_layout::LaidLine],
    dialogue: &Dialogue,
    fonts: &'a FontRoles,
    role: vn_core::theme::FontRole,
    base_color: Color,
    letter_spacing: f32,
    line_h: f32,
    total_h: f32,
    anchor_x: f32,
    anchor_y: f32,
    block_w: f32,
    align: vn_core::theme::Align,
) -> Vec<CaptionGlyphDraw<'a>> {
    let revealed = dialogue.typing.revealed.floor() as usize;
    let mut out = Vec::new();
    let mut y = anchor_y - total_h / 2.0 + dialogue.text_size as f32;
    for line in lines {
        let mut x = match align {
            vn_core::theme::Align::Left => anchor_x - block_w * 0.5,
            vn_core::theme::Align::Right => anchor_x + block_w * 0.5 - line.width,
            vn_core::theme::Align::Center => anchor_x - line.width / 2.0,
        };
        for (index, glyph) in line.glyphs.iter().enumerate() {
            if glyph.char_index >= revealed {
                break;
            }
            let size = dialogue.text_size as f32 * glyph.size_percent as f32 / 100.0;
            let color = glyph
                .color
                .as_deref()
                .map(theme_color)
                .unwrap_or(base_color);
            let (font, faux_bold, faux_italic) = fonts.resolve_rich(role, glyph.bold, glyph.italic);
            let mut buf = [0u8; 4];
            let text: &str = glyph.ch.encode_utf8(&mut buf);
            out.push(CaptionGlyphDraw {
                ch: glyph.ch,
                font,
                size,
                color,
                x,
                y,
                faux_bold,
                faux_italic,
                underline: glyph.underline,
                strike: glyph.strike,
            });
            let advance = measure_text(text, Some(font), size as u16, 1.0).width;
            x += advance;
            if index + 1 < line.glyphs.len() {
                x += letter_spacing;
            }
        }
        y += line_h;
    }
    out
}

#[allow(clippy::too_many_arguments)]
fn draw_caption_shadow(
    glyph: &CaptionGlyphDraw,
    shadow: &vn_core::theme::TextShadow,
    layout: &UiLayout,
) {
    let mut buf = [0u8; 4];
    let text: &str = glyph.ch.encode_utf8(&mut buf);
    let color = theme_color(&shadow.color);
    let dx = layout.w(shadow.offset_x);
    let dy = layout.h(shadow.offset_y);
    let blur = layout.w(shadow.blur).max(0.0);
    if glyph.faux_italic {
        crate::premult::begin_mask();
    }
    if blur <= 0.5 {
        draw_rich_glyph(
            text,
            glyph.font,
            glyph.size,
            color,
            glyph.x + dx,
            glyph.y + dy,
            glyph.faux_bold,
            glyph.faux_italic,
            None,
            None,
            1,
        );
        if glyph.faux_italic {
            crate::premult::end_mask();
        }
        return;
    }
    // A few translucent copies around the offset approximate a soft text
    // shadow without a render target.
    let ring = blur * 0.55;
    let mut samples: Vec<(f32, f32, f32)> = Vec::with_capacity(9);
    for step in 0..8 {
        let angle = step as f32 * std::f32::consts::TAU / 8.0;
        samples.push((dx + angle.cos() * ring, dy + angle.sin() * ring, 0.14));
    }
    samples.push((dx, dy, 0.24));
    for (sx, sy, weight) in samples {
        draw_rich_glyph(
            text,
            glyph.font,
            glyph.size,
            with_opacity(color, color.a as f64 * weight as f64),
            glyph.x + sx,
            glyph.y + sy,
            glyph.faux_bold,
            glyph.faux_italic,
            None,
            None,
            1,
        );
    }
    if glyph.faux_italic {
        crate::premult::end_mask();
    }
}

fn draw_caption_outline(
    glyph: &CaptionGlyphDraw,
    outline: &vn_core::theme::TextOutline,
    layout: &UiLayout,
) {
    let width = layout.w(outline.width).max(0.0);
    if width <= 0.0 {
        return;
    }
    let height = layout.h(outline.width).max(0.0);
    let ratio = if width > 0.0 { height / width } else { 1.0 };
    let color = theme_color(&outline.color);
    let stroke = glyph.size * 0.06;
    let mut buf = [0u8; 4];
    let text: &str = glyph.ch.encode_utf8(&mut buf);
    if glyph.faux_italic {
        let offsets = italic_outline_offsets(width);
        let font_key = format!("{:p}", glyph.font);
        let scaled: Vec<(f32, f32)> = offsets.iter().map(|(ox, oy)| (*ox, *oy * ratio)).collect();
        if crate::italic::draw_italic_offsets(
            text,
            glyph.font,
            &font_key,
            glyph.size,
            color,
            glyph.x,
            glyph.y,
            1,
            glyph.faux_bold,
            &scaled,
        ) {
            return;
        }
    }
    crate::premult::begin_outline();
    for (ox, oy) in outline_offsets(width, stroke) {
        draw_rich_glyph(
            text,
            glyph.font,
            glyph.size,
            color,
            glyph.x + ox,
            glyph.y + oy * ratio,
            glyph.faux_bold,
            glyph.faux_italic,
            None,
            None,
            1,
        );
    }
    crate::premult::end_outline();
}

struct CaptionCache {
    key: u64,
    w: u32,
    h: u32,
    shadow: Option<RenderTarget>,
    outline: Option<RenderTarget>,
    drawn: usize,
}

thread_local! {
    static CAPTION_CACHE: RefCell<Option<CaptionCache>> = const { RefCell::new(None) };
    static CAPTION_RETIRED: RefCell<crate::ui_blocks::DeferredDrop<RenderTarget>> =
        RefCell::new(crate::ui_blocks::DeferredDrop::new());
}

fn clear_caption_cache() {
    CAPTION_CACHE.with(|cell| {
        if let Some(old) = cell.borrow_mut().take() {
            CAPTION_RETIRED.with(|retired| {
                let mut retired = retired.borrow_mut();
                if let Some(rt) = old.shadow {
                    retired.retire(rt);
                }
                if let Some(rt) = old.outline {
                    retired.retire(rt);
                }
            });
        }
    });
}

/// Key for the caption effect cache. Deliberately excludes the reveal count:
/// typing only appends the new glyph's shadow/outline to the cached targets.
fn caption_cache_key(
    dialogue: &Dialogue,
    style: &vn_core::theme::CaptionStyle,
    layout: &UiLayout,
    sw: f32,
    sh: f32,
    dpi: f32,
) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    dialogue.raw.hash(&mut hasher);
    dialogue.page.hash(&mut hasher);
    dialogue.text_size.hash(&mut hasher);
    serde_json::to_string(style)
        .unwrap_or_default()
        .hash(&mut hasher);
    sw.to_bits().hash(&mut hasher);
    sh.to_bits().hash(&mut hasher);
    dpi.to_bits().hash(&mut hasher);
    layout.area.x.to_bits().hash(&mut hasher);
    layout.area.y.to_bits().hash(&mut hasher);
    layout.area.w.to_bits().hash(&mut hasher);
    layout.area.h.to_bits().hash(&mut hasher);
    layout.scale_x.to_bits().hash(&mut hasher);
    layout.scale_y.to_bits().hash(&mut hasher);
    layout.font_scale.to_bits().hash(&mut hasher);
    hasher.finish()
}

fn draw_caption_shadow_glyphs(
    glyphs: &[CaptionGlyphDraw],
    shadow: &vn_core::theme::TextShadow,
    layout: &UiLayout,
) {
    for glyph in glyphs {
        draw_caption_shadow(glyph, shadow, layout);
    }
}

fn draw_caption_outline_glyphs(
    glyphs: &[CaptionGlyphDraw],
    outline: &vn_core::theme::TextOutline,
    layout: &UiLayout,
) {
    for glyph in glyphs {
        draw_caption_outline(glyph, outline, layout);
    }
}

fn draw_caption_fill_glyphs(
    glyphs: &[CaptionGlyphDraw],
    style: &vn_core::theme::CaptionStyle,
    layout: &UiLayout,
) {
    // Fill is cheap (one draw per glyph) and is drawn straight to the screen on
    // top of the cached shadow/outline textures.
    let _ = (style, layout);
    for glyph in glyphs {
        let mut buf = [0u8; 4];
        let text: &str = glyph.ch.encode_utf8(&mut buf);
        if glyph.faux_italic {
            crate::premult::begin_mask();
        }
        draw_rich_glyph(
            text,
            glyph.font,
            glyph.size,
            glyph.color,
            glyph.x,
            glyph.y,
            glyph.faux_bold,
            glyph.faux_italic,
            None,
            None,
            1,
        );
        if glyph.faux_italic {
            crate::premult::end_mask();
        }
        let advance = measure_text(text, Some(glyph.font), glyph.size as u16, 1.0).width;
        if glyph.underline {
            draw_rectangle(
                glyph.x,
                glyph.y + glyph.size * 0.12,
                advance,
                (glyph.size * 0.06).max(1.0),
                glyph.color,
            );
        }
        if glyph.strike {
            draw_rectangle(
                glyph.x,
                glyph.y - glyph.size * 0.32,
                advance,
                (glyph.size * 0.06).max(1.0),
                glyph.color,
            );
        }
    }
}

fn with_caption_target(rt: &RenderTarget, sw: f32, sh: f32, clear: bool, draw: impl FnOnce()) {
    push_camera_state();
    let mut camera = Camera2D::from_display_rect(Rect::new(0.0, 0.0, sw, sh));
    camera.render_target = Some(rt.clone());
    set_camera(&camera);
    if clear {
        clear_background(Color::new(0.0, 0.0, 0.0, 0.0));
    }
    draw();
    pop_camera_state();
}

fn draw_caption_target(rt: &RenderTarget, sw: f32, sh: f32) {
    // RenderTarget from Camera2D is vertically flipped: sample v inverted.
    let mesh = Mesh {
        vertices: vec![
            Vertex::new(0.0, 0.0, 0.0, 0.0, 1.0, WHITE),
            Vertex::new(sw, 0.0, 0.0, 1.0, 1.0, WHITE),
            Vertex::new(sw, sh, 0.0, 1.0, 0.0, WHITE),
            Vertex::new(0.0, sh, 0.0, 0.0, 0.0, WHITE),
        ],
        indices: vec![0, 1, 2, 0, 2, 3],
        texture: Some(rt.texture.clone()),
    };
    crate::premult::draw_mesh_premultiplied(&mesh);
}

/// Maintain the cached shadow and outline render targets and draw them. New
/// glyphs are appended as the typewriter reveals them; nothing is redrawn
/// while the text is unchanged. Returns false when the caller must draw the
/// effects directly (target too large or no render target available).
fn draw_caption_effects_cached(
    key: u64,
    glyphs: &[CaptionGlyphDraw],
    style: &vn_core::theme::CaptionStyle,
    layout: &UiLayout,
    sw: f32,
    sh: f32,
) -> bool {
    let dpi = screen_dpi_scale().max(1.0);
    let w = (sw * dpi).round().max(1.0) as u32;
    let h = (sh * dpi).round().max(1.0) as u32;
    if w < 2 || h < 2 || w > 4096 || h > 4096 {
        return false;
    }
    CAPTION_CACHE.with(|cell| {
        let mut guard = cell.borrow_mut();
        let reset = match guard.as_ref() {
            Some(cache) => cache.key != key || cache.w != w || cache.h != h,
            None => true,
        };
        if reset {
            if let Some(old) = guard.take() {
                CAPTION_RETIRED.with(|retired| {
                    let mut retired = retired.borrow_mut();
                    if let Some(rt) = old.shadow {
                        retired.retire(rt);
                    }
                    if let Some(rt) = old.outline {
                        retired.retire(rt);
                    }
                });
            }
            let shadow = style.shadow.as_ref().map(|_| render_target(w, h));
            let outline = style
                .outline
                .as_ref()
                .filter(|outline| layout.w(outline.width) > 0.0)
                .map(|_| render_target(w, h));
            if let Some(rt) = &shadow {
                rt.texture.set_filter(FilterMode::Linear);
                with_caption_target(rt, sw, sh, true, || {});
            }
            if let Some(rt) = &outline {
                rt.texture.set_filter(FilterMode::Linear);
                with_caption_target(rt, sw, sh, true, || {});
            }
            *guard = Some(CaptionCache {
                key,
                w,
                h,
                shadow,
                outline,
                drawn: 0,
            });
        }
        let cache = guard.as_mut().unwrap();
        if glyphs.len() < cache.drawn {
            // The reveal moved backwards (page change/rollback): restart both.
            if let Some(rt) = cache.shadow.clone() {
                with_caption_target(&rt, sw, sh, true, || {});
            }
            if let Some(rt) = cache.outline.clone() {
                with_caption_target(&rt, sw, sh, true, || {});
            }
            cache.drawn = 0;
        }
        if cache.drawn < glyphs.len() {
            let start = cache.drawn;
            let slice = &glyphs[start..];
            if let (Some(rt), Some(shadow)) = (cache.shadow.clone(), style.shadow.as_ref()) {
                with_caption_target(&rt, sw, sh, false, || {
                    draw_caption_shadow_glyphs(slice, shadow, layout);
                });
            }
            if let (Some(rt), Some(outline)) = (cache.outline.clone(), style.outline.as_ref()) {
                with_caption_target(&rt, sw, sh, false, || {
                    draw_caption_outline_glyphs(slice, outline, layout);
                });
            }
            cache.drawn = glyphs.len();
        }
        let cache = guard.as_ref().unwrap();
        if let Some(rt) = &cache.shadow {
            draw_caption_target(rt, sw, sh);
        }
        if let Some(rt) = &cache.outline {
            draw_caption_target(rt, sw, sh);
        }
        true
    })
}

#[allow(clippy::too_many_arguments)]
fn draw_caption(
    dialogue: &Dialogue,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    let style = caption_style_for(theme, dialogue.caption_style.as_deref());
    let role = style.font.unwrap_or(vn_core::theme::FontRole::Dialogue);
    let base_color = theme_color(&style.color);
    let lines = dialogue
        .pages
        .get(dialogue.page)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    // An empty caption keeps its old in-game frame (padding only), while the
    // editor's field (player text hidden) and queries always get one line.
    let editor_typing = crate::visual_query::text_hidden();
    let geometry = caption_text_geometry(
        theme,
        layout,
        dialogue.caption_style.as_deref(),
        lines.len(),
        sw,
        sh,
        usize::from(editor_typing),
    );
    let letter_spacing = geometry.letter_spacing;
    let line_h = geometry.line_height;
    let total_h = geometry.total_h;
    let anchor_x = geometry.anchor_x;
    let anchor_y = geometry.anchor_y;
    let block_w = geometry.block_w;
    if let Some(frame) = &style.frame {
        let pad_x = layout.w(frame.padding.left + frame.padding.right);
        let pad_y = layout.h(frame.padding.top + frame.padding.bottom);
        let w = (block_w + pad_x).min(sw);
        let h = total_h + pad_y;
        let rect = Area {
            x: (anchor_x - w / 2.0).clamp(0.0, (sw - w).max(0.0)),
            y: (anchor_y - h / 2.0).clamp(0.0, (sh - h).max(0.0)),
            w,
            h,
        };
        if let Some(path) = frame.image.as_deref() {
            if let Some(texture) = textures.get(bundle, path) {
                let tint = Color::new(1.0, 1.0, 1.0, frame.opacity.clamp(0.0, 1.0) as f32);
                match frame.mode {
                    vn_core::theme::CaptionFrameMode::NineSlice => {
                        draw_nine_slice(&texture, rect, &frame.slice, layout.font_scale, tint);
                    }
                    vn_core::theme::CaptionFrameMode::Fit
                    | vn_core::theme::CaptionFrameMode::Stretch => {
                        let dest =
                            caption_frame_rect(rect, texture.width(), texture.height(), frame.mode);
                        draw_texture_ex(
                            &texture,
                            dest.x,
                            dest.y,
                            tint,
                            DrawTextureParams {
                                dest_size: Some(vec2(dest.w, dest.h)),
                                ..Default::default()
                            },
                        );
                    }
                }
            }
        } else {
            let color = frame.color.as_deref().unwrap_or("#000000");
            draw_rectangle(
                rect.x,
                rect.y,
                rect.w,
                rect.h,
                with_opacity(theme_color(color), frame.opacity),
            );
        }
    }
    // While the editor's text field is open the frame stays and the letters go.
    if crate::visual_query::text_hidden() {
        return;
    }
    let outline_width = style
        .outline
        .as_ref()
        .map(|outline| layout.w(outline.width))
        .unwrap_or(0.0);
    let styled = letter_spacing != 0.0 || style.shadow.is_some() || outline_width > 0.0;
    if styled {
        // Three whole-caption passes: every shadow, then every outline, then
        // every letter, so a later letter's outline/shadow never covers an
        // earlier letter's fill. Cached in a render target for speed.
        let glyphs = collect_caption_glyphs(
            lines,
            dialogue,
            fonts,
            role,
            base_color,
            letter_spacing,
            line_h,
            geometry.total_h,
            geometry.anchor_x,
            geometry.anchor_y,
            geometry.block_w,
            geometry.align,
        );
        // Prepare faux-italic glyph textures before switching to a caption
        // render target so no nested camera switch happens inside it.
        for glyph in glyphs.iter().filter(|glyph| glyph.faux_italic) {
            let mut buf = [0u8; 4];
            let text: &str = glyph.ch.encode_utf8(&mut buf);
            crate::italic::prewarm_italic_run(
                text,
                glyph.font,
                &format!("{:p}", glyph.font),
                glyph.size,
                glyph.faux_bold,
            );
        }
        let dpi = screen_dpi_scale().max(1.0);
        let key = caption_cache_key(dialogue, &style, layout, sw, sh, dpi);
        if !draw_caption_effects_cached(key, &glyphs, &style, layout, sw, sh) {
            if let Some(shadow) = &style.shadow {
                draw_caption_shadow_glyphs(&glyphs, shadow, layout);
            }
            if let Some(outline) = &style.outline {
                draw_caption_outline_glyphs(&glyphs, outline, layout);
            }
        }
        draw_caption_fill_glyphs(&glyphs, &style, layout);
        return;
    }
    let mut y = geometry.first_baseline;
    for line in lines {
        let revealed = dialogue.typing.revealed.floor() as usize;
        let mut x = match geometry.align {
            vn_core::theme::Align::Left => geometry.anchor_x - geometry.block_w * 0.5,
            vn_core::theme::Align::Right => geometry.anchor_x + geometry.block_w * 0.5 - line.width,
            vn_core::theme::Align::Center => geometry.anchor_x - line.width / 2.0,
        };
        let mut gi = 0usize;
        while gi < line.glyphs.len() {
            let glyph = &line.glyphs[gi];
            if glyph.char_index >= revealed {
                break;
            }
            if let Some((next, advance)) = try_draw_italic_run(
                &line.glyphs,
                gi,
                dialogue.text_size as f32,
                base_color,
                role,
                fonts,
                x,
                y,
                revealed,
            ) {
                x += advance;
                gi = next;
                continue;
            }
            let size = dialogue.text_size as f32 * glyph.size_percent as f32 / 100.0;
            let color = glyph
                .color
                .as_deref()
                .map(theme_color)
                .unwrap_or(base_color);
            let (font, faux_bold, faux_italic) = fonts.resolve_rich(role, glyph.bold, glyph.italic);
            let mut buf = [0u8; 4];
            let text: &str = glyph.ch.encode_utf8(&mut buf);
            draw_rich_glyph(
                text,
                font,
                size,
                color,
                x,
                y,
                faux_bold,
                faux_italic,
                None,
                None,
                1,
            );
            let advance = measure_text(text, Some(font), size as u16, 1.0).width;
            if glyph.underline {
                draw_rectangle(x, y + size * 0.12, advance, (size * 0.06).max(1.0), color);
            }
            if glyph.strike {
                draw_rectangle(x, y - size * 0.32, advance, (size * 0.06).max(1.0), color);
            }
            x += advance;
            gi += 1;
        }
        y += line_h;
    }
}
fn draw_end(
    stuck: Option<&str>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    sw: f32,
    sh: f32,
) {
    let font = &fonts.dialogue;
    draw_rectangle(0.0, 0.0, sw, sh, Color::from_rgba(4, 6, 12, 210));
    let title = &theme.strings.headings.the_end;
    let size = layout.font_size(64.0);
    let width = measure_text(title, Some(font), size, 1.0).width;
    draw_text_ex(
        title,
        (sw - width) / 2.0,
        sh * 0.42,
        TextParams {
            font: Some(font),
            font_size: size,
            color: WHITE,
            ..Default::default()
        },
    );

    if let Some(_scene) = stuck {
        let message = crate::player_text::story_stuck().to_string();
        let lines = wrap(
            &message,
            Some(font),
            layout.font_size(26.0),
            layout.area.w - 160.0,
        );
        let mut y = sh * 0.52;
        for line in lines {
            let width = measure_text(&line, Some(font), layout.font_size(26.0), 1.0).width;
            draw_text_ex(
                &line,
                (sw - width) / 2.0,
                y,
                TextParams {
                    font: Some(font),
                    font_size: layout.font_size(26.0),
                    color: Color::from_rgba(255, 200, 160, 255),
                    ..Default::default()
                },
            );
            y += layout.h(34.0);
        }
    }

    let hint = &theme.strings.hints.end;
    let hint_size = layout.font_size(22.0);
    let hint_width = measure_text(hint, Some(font), hint_size, 1.0).width;
    draw_text_ex(
        hint,
        (sw - hint_width) / 2.0,
        sh * 0.82,
        TextParams {
            font: Some(font),
            font_size: hint_size,
            color: Color::from_rgba(180, 200, 240, 255),
            ..Default::default()
        },
    );
}

#[allow(clippy::too_many_arguments)]
fn draw_title(
    project_title: &str,
    selected: usize,
    actions: &[(TitleAction, String)],
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    _sw: f32,
    _sh: f32,
) {
    clear_background(theme_color(&theme.title.background_color));
    if let Some(background) = theme.title.background.as_deref() {
        if let Some(texture) = textures.get(bundle, background) {
            draw_cover(&texture, layout.window_w, layout.window_h);
        }
    }
    if layout.area.x > 0.0 || layout.area.y > 0.0 {
        // The full-window background covered the bars drawn before the menu;
        // restore them so the fit title matches the other screens.
        draw_letterbox(theme, layout, layout.window_w, layout.window_h);
    }
    for decoration in &theme.title.decorations {
        if decoration.layer == vn_core::theme::DecorationLayer::Back {
            draw_decoration(decoration, layout, bundle, textures);
        }
    }

    let title_font = style_font(
        fonts,
        theme.title.title_text.font,
        vn_core::theme::FontRole::Ui,
    );
    let subtitle_font = style_font(
        fonts,
        theme.title.subtitle_text.font,
        vn_core::theme::FontRole::Ui,
    );
    let title_size = layout.font_size(theme.title.title_text.size);
    let subtitle_size = layout.font_size(theme.title.subtitle_text.size);
    let mut logo_bottom: Option<f32> = None;
    if let Some(logo) = theme.title.logo.as_deref() {
        if let Some(texture) = textures.get(bundle, logo) {
            if let Some(logo_area) = crate::visual_query::title_logo_area(
                theme,
                layout,
                (texture.width(), texture.height()),
            ) {
                let w = logo_area.w;
                let h = logo_area.h;
                draw_texture_ex(
                    &texture,
                    logo_area.x,
                    logo_area.y,
                    WHITE,
                    DrawTextureParams {
                        dest_size: Some(vec2(w, h)),
                        ..Default::default()
                    },
                );
                if theme.title.logo_reflection.enabled {
                    let refl = crate::ui_blocks::reflection_rect(
                        logo_area,
                        &theme.title.logo_reflection,
                        layout,
                    );
                    let src_h = (texture.height() * (refl.h / h).clamp(0.0, 1.0)).max(1.0);
                    draw_texture_ex(
                        &texture,
                        refl.x,
                        refl.y,
                        with_opacity(WHITE, theme.title.logo_reflection.opacity),
                        DrawTextureParams {
                            dest_size: Some(vec2(refl.w, refl.h)),
                            source: Some(Rect::new(
                                0.0,
                                texture.height() - src_h,
                                texture.width(),
                                src_h,
                            )),
                            flip_y: true,
                            ..Default::default()
                        },
                    );
                }
                logo_bottom = Some(crate::visual_query::title_logo_bottom(
                    theme, layout, logo_area,
                ));
            }
        }
    }
    if logo_bottom.is_none() {
        let width = measure_text(project_title, Some(title_font), title_size, 1.0).width;
        let text_area = crate::visual_query::title_text_area(
            theme,
            project_title,
            layout,
            width,
            title_size as f32,
        );
        draw_text_ex(
            project_title,
            text_area.x,
            text_area.y + title_size as f32,
            TextParams {
                font: Some(title_font),
                font_size: title_size,
                color: theme_color(&theme.title.title_text.color),
                ..Default::default()
            },
        );
    }

    let subtitle = &theme.strings.title.subtitle;
    let sub_width = measure_text(subtitle, Some(subtitle_font), subtitle_size, 1.0).width;
    let subtitle_area = crate::visual_query::title_subtitle_area(
        theme,
        layout,
        logo_bottom,
        sub_width,
        subtitle_size as f32,
    );
    draw_text_ex(
        subtitle,
        subtitle_area.x,
        subtitle_area.y + subtitle_size as f32,
        TextParams {
            font: Some(subtitle_font),
            font_size: subtitle_size,
            color: theme_color(&theme.title.subtitle_text.color),
            ..Default::default()
        },
    );
    if let Some(line) = crate::visual_query::title_divider_area(theme, layout) {
        draw_rectangle(
            line.x,
            line.y,
            line.w,
            line.h,
            theme_color(&theme.title.divider.color),
        );
    }

    let heading = drawn_title_heading(project_title, fonts, theme, layout, bundle, textures);
    let rects = title_rects(theme, layout, actions.len(), &heading);
    for (index, (_, label)) in actions.iter().enumerate() {
        if let Some(rect) = rects.get(index) {
            let (button, label) = squeezed_title_button(*rect, label, theme, fonts, layout);
            draw_button(
                *rect,
                &label,
                &button,
                if button_is_pressed(index) {
                    ButtonState::Pressed
                } else if index == selected {
                    ButtonState::Hover
                } else {
                    ButtonState::Normal
                },
                true,
                fonts,
                vn_core::theme::FontRole::Ui,
                layout,
                bundle,
                textures,
            );
        }
    }
    if theme.title.version_label.show {
        let version = crate::visual_query::version_text();
        let label = &theme.title.version_label;
        let font = style_font(fonts, label.style.font, vn_core::theme::FontRole::Ui);
        let size = layout.font_size(label.style.size);
        let text_w = measure_text(&version, Some(font), size, 1.0).width;
        if let Some(version_area) =
            crate::visual_query::title_version_area(theme, layout, text_w, size as f32)
        {
            draw_text_ex(
                &version,
                version_area.x,
                version_area.y + size as f32,
                TextParams {
                    font: Some(font),
                    font_size: size,
                    color: theme_color(&label.style.color),
                    ..Default::default()
                },
            );
        }
    }
    for decoration in &theme.title.decorations {
        if decoration.layer == vn_core::theme::DecorationLayer::Front {
            draw_decoration(decoration, layout, bundle, textures);
        }
    }
}

/// A title button's style and label. On a button squeezed to fit under the
/// heading the label is smaller, and ends in "…" when even that is too wide.
fn squeezed_title_button<'a>(
    rect: Rect,
    label: &'a str,
    theme: &'a Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
) -> (
    std::borrow::Cow<'a, vn_core::theme::ButtonStyle>,
    std::borrow::Cow<'a, str>,
) {
    use std::borrow::Cow;
    let style = &theme.title.button;
    let full_h = layout.h(MENU_ITEM_H as f64);
    let size = squeezed_text_size(style.text.size, rect.h, full_h, TITLE_MIN_TEXT);
    if size == style.text.size {
        return (Cow::Borrowed(style), Cow::Borrowed(label));
    }
    let mut style = style.clone();
    style.text.size = size;
    let font = style_font(fonts, style.text.font, vn_core::theme::FontRole::Ui);
    let label = clip_to_width(label, font, layout.font_size(size), rect.w);
    (Cow::Owned(style), Cow::Owned(label))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ButtonState {
    Normal,
    Hover,
    Pressed,
}

impl ButtonState {
    fn visual(self) -> crate::ui_blocks::ButtonVisualState {
        match self {
            ButtonState::Normal => crate::ui_blocks::ButtonVisualState::Normal,
            ButtonState::Hover => crate::ui_blocks::ButtonVisualState::Hover,
            ButtonState::Pressed => crate::ui_blocks::ButtonVisualState::Pressed,
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_state_style(
    rect: Rect,
    style: &vn_core::theme::StateStyle,
    dim: f32,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    if let Some(image) = style.image.as_deref() {
        if let Some(texture) = textures.get(bundle, image) {
            let tint = Color::new(1.0, 1.0, 1.0, dim.clamp(0.0, 1.0));
            draw_nine_slice(
                &texture,
                Area {
                    x: rect.x,
                    y: rect.y,
                    w: rect.w,
                    h: rect.h,
                },
                &style.slice,
                layout.font_scale,
                tint,
            );
        } else {
            draw_rectangle(
                rect.x,
                rect.y,
                rect.w,
                rect.h,
                with_opacity(theme_color(&style.color), style.opacity * dim as f64),
            );
        }
    } else {
        fill_panel_color(
            Area {
                x: rect.x,
                y: rect.y,
                w: rect.w,
                h: rect.h,
            },
            with_opacity(theme_color(&style.color), style.opacity * dim as f64),
            style.image.is_some(),
            &style.slice,
            layout.font_scale,
        );
    }
    if style.border.width > 0.0 {
        if let Some(color) = style.border.color.as_deref() {
            draw_rectangle_lines(
                rect.x,
                rect.y,
                rect.w,
                rect.h,
                layout.h(style.border.width).max(1.0),
                with_opacity(theme_color(color), dim as f64),
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_button(
    rect: Rect,
    label: &str,
    button: &vn_core::theme::ButtonStyle,
    state: ButtonState,
    enabled: bool,
    fonts: &FontRoles,
    default_role: vn_core::theme::FontRole,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    draw_button_indented(
        rect,
        label,
        None,
        button,
        state,
        enabled,
        fonts,
        default_role,
        layout,
        bundle,
        textures,
    );
}

/// A button whose label starts `indent` from its left edge; `None` centres it.
#[allow(clippy::too_many_arguments)]
fn draw_button_indented(
    rect: Rect,
    label: &str,
    indent: Option<f32>,
    button: &vn_core::theme::ButtonStyle,
    state: ButtonState,
    enabled: bool,
    fonts: &FontRoles,
    default_role: vn_core::theme::FontRole,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    use crate::ui_blocks::{button_state_style, button_visual_state, ButtonVisualState};
    let visual = button_visual_state(
        enabled,
        matches!(state, ButtonState::Hover),
        matches!(state, ButtonState::Pressed),
    );
    let style = button_state_style(button, visual);
    let variant = button.variant;
    if variant != vn_core::theme::ButtonVariant::Text {
        draw_state_style(rect, style, 1.0, layout, bundle, textures);
    }
    let font = style_font(fonts, button.text.font, default_role);
    let font_size = layout.font_size(button.text.size);
    let width = measure_text(label, Some(font), font_size, 1.0).width;
    let text_alpha = if visual == ButtonVisualState::Disabled {
        button.disabled.opacity.clamp(0.0, 1.0)
    } else {
        1.0
    };
    let text_x = crate::slot_list::label_x(area_of_rect(rect), width, indent);
    let text_y = rect.y + rect.h / 2.0 + font_size as f32 / 3.0;
    draw_text_ex(
        label,
        text_x,
        text_y,
        TextParams {
            font: Some(font),
            font_size,
            color: with_opacity(
                theme_color(crate::ui_blocks::button_text_color(button, visual)),
                text_alpha,
            ),
            ..Default::default()
        },
    );
    if variant == vn_core::theme::ButtonVariant::Text
        && enabled
        && matches!(
            visual,
            ButtonVisualState::Hover | ButtonVisualState::Pressed
        )
    {
        let underline_y = text_y + layout.h(4.0).max(2.0);
        let line_h = layout.h(button.underline.width).max(1.0);
        draw_rectangle(
            text_x,
            underline_y,
            width,
            line_h,
            theme_color(&button.underline.color),
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_list_item(
    rect: Rect,
    label: &str,
    enabled: bool,
    selected: bool,
    pressed: bool,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let state = if pressed && enabled {
        ButtonState::Pressed
    } else if selected && enabled {
        ButtonState::Hover
    } else {
        ButtonState::Normal
    };
    draw_button(
        rect,
        label,
        &theme.menus.button,
        state,
        enabled,
        fonts,
        vn_core::theme::FontRole::Ui,
        layout,
        bundle,
        textures,
    );
}

pub(crate) fn menu_rects(layout: &UiLayout, count: usize) -> Vec<Rect> {
    let area = layout.area;
    let w = (area.w * 0.7).min(layout.w(820.0));
    let h = layout.h(MENU_ITEM_H as f64);
    let gap = layout.h(MENU_GAP as f64);
    let total = count as f32 * h + count.saturating_sub(1) as f32 * gap;
    let x = area.x + (area.w - w) * 0.5;
    let mut y = area.y + (area.h - total) * 0.5;
    let mut rects = Vec::with_capacity(count);
    for _ in 0..count {
        rects.push(Rect { x, y, w, h });
        y += h + gap;
    }
    rects
}

/// The heading line shared by menu draw, hit-test and visual query.
pub(crate) fn menu_heading_area(theme: &Theme, layout: &UiLayout) -> crate::layout::Area {
    let area = layout.area;
    crate::layout::Area {
        x: area.x,
        y: area.y + area.h * 0.1,
        w: area.w,
        h: layout.font_size(theme.menus.heading.size) as f32 * 1.35,
    }
}

/// The bottom hint line shared by menu draw, hit-test and visual query.
pub(crate) fn menu_hint_area(theme: &Theme, layout: &UiLayout) -> crate::layout::Area {
    let area = layout.area;
    let hint_h = layout.font_size(theme.menus.hint.size) as f32 * 1.35;
    crate::layout::Area {
        x: area.x,
        y: area.y + area.h - layout.h(24.0) - hint_h,
        w: area.w,
        h: hint_h,
    }
}

/// Pause buttons start below the heading (same heading geometry as
/// `menu_heading_area`), centered in the room left under it (#7x5f9aki).
pub(crate) fn pause_menu_rects(theme: &Theme, layout: &UiLayout, count: usize) -> Vec<Rect> {
    let area = layout.area;
    let heading = menu_heading_area(theme, layout);
    let w = (area.w * 0.7).min(layout.w(820.0));
    let h = layout.h(MENU_ITEM_H as f64);
    let gap = layout.h(MENU_GAP as f64);
    let total = count as f32 * h + count.saturating_sub(1) as f32 * gap;
    let x = area.x + (area.w - w) * 0.5;
    let top_min = heading.y + heading.h + layout.h(MENU_HEADING_GAP as f64);
    let bottom = area.y + area.h;
    let mut y = top_min + ((bottom - top_min - total).max(0.0) * 0.5);
    let mut rects = Vec::with_capacity(count);
    for _ in 0..count {
        rects.push(Rect { x, y, w, h });
        y += h + gap;
    }
    rects
}

fn list_visible_count(layout: &UiLayout) -> usize {
    let step = layout.h(MENU_ITEM_H as f64) + layout.h(MENU_GAP as f64);
    // Reserve room for the heading and the hint, as the pre-theme list did.
    (((layout.area.h - layout.h(100.0)) / step).floor() as usize).clamp(1, 20)
}

#[allow(clippy::too_many_arguments)]
fn draw_item_list(
    items: &[(String, bool)],
    selected: usize,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let rects = pause_menu_rects(theme, layout, items.len());
    for (index, (label, enabled)) in items.iter().enumerate() {
        draw_list_item(
            rects[index],
            label,
            *enabled,
            index == selected && *enabled,
            button_is_pressed(index),
            theme,
            fonts,
            layout,
            bundle,
            textures,
        );
    }
}

#[allow(dead_code)]
fn draw_text_spec(
    text: &str,
    spec: &vn_core::theme::TextSpec,
    fonts: &FontRoles,
    layout: &UiLayout,
) {
    let area = crate::ui_blocks::text_spec_rect(layout, spec);
    let font = style_font(fonts, spec.font, vn_core::theme::FontRole::Ui);
    let size = layout.font_size(spec.size);
    let width = measure_text(text, Some(font), size, 1.0).width;
    let x = if spec.width > 0.0 {
        area.x
    } else {
        match spec.align {
            vn_core::theme::Align::Left => area.x,
            vn_core::theme::Align::Center => area.x - width * 0.5,
            vn_core::theme::Align::Right => area.x - width,
        }
    };
    draw_text_ex(
        text,
        x,
        area.y + size as f32,
        TextParams {
            font: Some(font),
            font_size: size,
            color: with_opacity(theme_color(&spec.color), spec.opacity),
            ..Default::default()
        },
    );
}

fn chrome_label(theme: &Theme, key: &str) -> String {
    match key {
        "menu.tab" => theme.strings.menu.back.chars().take(6).collect(),
        "menu.close" => theme.strings.menu.back.clone(),
        other => other.rsplit('.').next().unwrap_or(other).to_string(),
    }
}

fn decoration_area(layout: &UiLayout, decoration: &vn_core::theme::Decoration) -> Area {
    crate::ui_blocks::decoration_rect(layout, decoration)
}

#[allow(clippy::too_many_arguments)]
fn draw_decoration(
    decoration: &vn_core::theme::Decoration,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let area = decoration_area(layout, decoration);
    if area.w <= 0.0 || area.h <= 0.0 {
        return;
    }
    if let Some(image) = decoration.image.as_deref() {
        if let Some(texture) = textures.get(bundle, image) {
            let tint = with_opacity(WHITE, decoration.opacity);
            if let Some(slice) = decoration.slice.as_ref() {
                draw_nine_slice(&texture, area, slice, layout.font_scale, tint);
            } else {
                draw_texture_ex(
                    &texture,
                    area.x,
                    area.y,
                    tint,
                    DrawTextureParams {
                        dest_size: Some(vec2(area.w, area.h)),
                        ..Default::default()
                    },
                );
            }
            return;
        }
    }
    if let Some(color) = decoration.color.as_deref() {
        draw_rectangle(
            area.x,
            area.y,
            area.w,
            area.h,
            with_opacity(theme_color(color), decoration.opacity),
        );
    }
}

fn close_button_area(theme: &Theme, layout: &UiLayout) -> Option<(Area, String)> {
    let close = theme.menus.chrome.close_button.as_ref()?;
    let width = if close.icon.is_some() {
        layout.w(36.0)
    } else {
        layout.w(80.0)
    };
    let area = crate::ui_blocks::close_button_rect(layout, close, width);
    Some((area, chrome_label(theme, &close.label_key)))
}

/// Menus drawn with the menu chrome (side tab, close button, decorations).
fn chrome_drawn(menu: &Menu) -> bool {
    !matches!(menu, Menu::Title { .. } | Menu::Splash { .. })
}

/// The side tab of the menu chrome: one rectangle for drawing and pointing.
fn side_tab_area(theme: &Theme, layout: &UiLayout) -> Option<Area> {
    let tab = theme.menus.chrome.side_tab.as_ref()?;
    Some(crate::ui_blocks::side_tab_rect(
        layout,
        tab,
        layout.h(120.0),
    ))
}

/// The side tab only labels the menu; a release over it is a click for its sound.
fn chrome_side_tab_clicked(theme: &Theme, layout: &UiLayout) -> bool {
    let Some(area) = side_tab_area(theme, layout) else {
        return false;
    };
    clicked_section(&[to_mq_rect(area)], BTN_SIDE_TAB).is_some()
}

fn chrome_close_clicked(theme: &Theme, layout: &UiLayout) -> bool {
    let Some((area, _)) = close_button_area(theme, layout) else {
        return false;
    };
    clicked_section(&[to_mq_rect(area)], BTN_CLOSE).is_some()
}

fn to_mq_rect(area: Area) -> Rect {
    Rect::new(area.x, area.y, area.w, area.h)
}

fn area_of_rect(rect: Rect) -> Area {
    Area {
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
    }
}

fn draw_menu_chrome_back(
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let chrome = &theme.menus.chrome;
    for decoration in &chrome.decorations {
        if decoration.layer == vn_core::theme::DecorationLayer::Back {
            draw_decoration(decoration, layout, bundle, textures);
        }
    }
    if let Some(watermark) = chrome.watermark.as_ref() {
        if let Some(image) = watermark.image.as_deref() {
            if let Some(texture) = textures.get(bundle, image) {
                let aspect = if texture.height() > 0.0 {
                    texture.width() / texture.height()
                } else {
                    1.0
                };
                let area = crate::ui_blocks::watermark_rect(layout, watermark, aspect);
                draw_texture_ex(
                    &texture,
                    area.x,
                    area.y,
                    with_opacity(WHITE, watermark.opacity),
                    DrawTextureParams {
                        dest_size: Some(vec2(area.w, area.h)),
                        ..Default::default()
                    },
                );
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_menu_chrome_front(
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let chrome = &theme.menus.chrome;
    for decoration in &chrome.decorations {
        if decoration.layer == vn_core::theme::DecorationLayer::Front {
            draw_decoration(decoration, layout, bundle, textures);
        }
    }
    if let (Some(tab), Some(area)) = (chrome.side_tab.as_ref(), side_tab_area(theme, layout)) {
        // Draw the tab background then its label stacked vertically.
        draw_button(
            to_mq_rect(area),
            "",
            &tab.style,
            ButtonState::Normal,
            true,
            fonts,
            vn_core::theme::FontRole::Ui,
            layout,
            bundle,
            textures,
        );
        let label = chrome_label(theme, &tab.label_key);
        let font = style_font(fonts, tab.style.text.font, vn_core::theme::FontRole::Ui);
        let size = layout.font_size(tab.style.text.size);
        let chars: Vec<char> = label.chars().take(5).collect();
        let step = (size as f32 * 1.05).min(area.h / chars.len().max(1) as f32);
        let start_y = area.y + (area.h - step * chars.len() as f32) * 0.5 + size as f32;
        for (i, ch) in chars.iter().enumerate() {
            let text = ch.to_string();
            let w = measure_text(&text, Some(font), size, 1.0).width;
            draw_text_ex(
                &text,
                area.x + (area.w - w) * 0.5,
                start_y + i as f32 * step,
                TextParams {
                    font: Some(font),
                    font_size: size,
                    color: theme_color(crate::ui_blocks::button_text_color(
                        &tab.style,
                        crate::ui_blocks::ButtonVisualState::Normal,
                    )),
                    ..Default::default()
                },
            );
        }
    }
    if let Some((area, label)) = close_button_area(theme, layout) {
        if let Some(close) = chrome.close_button.as_ref() {
            let hovered = mouse_position_opt()
                .map(|(x, y)| point_in_rect(x, y, to_mq_rect(area)))
                .unwrap_or(false);
            if let Some(icon) = close.icon.as_deref() {
                if let Some(texture) = textures.get(bundle, icon) {
                    if hovered {
                        draw_rectangle(
                            area.x,
                            area.y,
                            area.w,
                            area.h,
                            Color::from_rgba(60, 90, 150, 90),
                        );
                    }
                    let size = area.h.min(area.w);
                    draw_texture_ex(
                        &texture,
                        area.x + (area.w - size) * 0.5,
                        area.y + (area.h - size) * 0.5,
                        WHITE,
                        DrawTextureParams {
                            dest_size: Some(vec2(size, size)),
                            ..Default::default()
                        },
                    );
                } else {
                    draw_button(
                        to_mq_rect(area),
                        &label,
                        &close.style,
                        if pressed_in(BTN_CLOSE, 0) {
                            ButtonState::Pressed
                        } else if hovered {
                            ButtonState::Hover
                        } else {
                            ButtonState::Normal
                        },
                        true,
                        fonts,
                        vn_core::theme::FontRole::Ui,
                        layout,
                        bundle,
                        textures,
                    );
                }
            } else {
                draw_button(
                    to_mq_rect(area),
                    &label,
                    &close.style,
                    if pressed_in(BTN_CLOSE, 0) {
                        ButtonState::Pressed
                    } else if hovered {
                        ButtonState::Hover
                    } else {
                        ButtonState::Normal
                    },
                    true,
                    fonts,
                    vn_core::theme::FontRole::Ui,
                    layout,
                    bundle,
                    textures,
                );
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_menu_backdrop(
    theme: &Theme,
    image: Option<&str>,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
    opacity: f64,
) {
    if let Some(image) = image {
        if let Some(texture) = textures.get(bundle, image) {
            draw_cover(&texture, sw, sh);
        }
    }
    draw_rectangle(
        0.0,
        0.0,
        sw,
        sh,
        with_opacity(theme_color(&theme.menus.background_color), opacity),
    );
    if layout.area.x > 0.0 || layout.area.y > 0.0 {
        draw_letterbox(theme, layout, sw, sh);
    }
    let dim = theme.menus.chrome.backdrop.game_frame_dim.clamp(0.0, 1.0);
    if dim > 0.0 {
        draw_rectangle(0.0, 0.0, sw, sh, Color::new(0.0, 0.0, 0.0, dim as f32));
    }
    draw_menu_chrome_back(theme, layout, bundle, textures);
}

fn draw_menu_text(
    text: &str,
    style: &vn_core::theme::TextStyle,
    fonts: &FontRoles,
    layout: &UiLayout,
    y: f32,
) {
    let draw_font = style_font(fonts, style.font, vn_core::theme::FontRole::Ui);
    let size = layout.font_size(style.size);
    let width = measure_text(text, Some(draw_font), size, 1.0).width;
    draw_text_ex(
        text,
        layout.area.x + (layout.area.w - width) * 0.5,
        y,
        TextParams {
            font: Some(draw_font),
            font_size: size,
            color: theme_color(&style.color),
            ..Default::default()
        },
    );
}

#[allow(clippy::too_many_arguments)]
fn draw_menu_overlay(
    heading: &str,
    selected: usize,
    items: &[(String, bool)],
    hint: Option<&str>,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    background: Option<&str>,
    sw: f32,
    sh: f32,
) {
    draw_menu_backdrop(
        theme,
        background,
        layout,
        bundle,
        textures,
        sw,
        sh,
        theme.menus.background_opacity,
    );
    draw_rectangle(
        layout.area.x,
        layout.area.y + layout.area.h * 0.12,
        layout.area.w,
        1.0,
        theme_color(&theme.menus.line_color),
    );
    draw_menu_text(
        heading,
        &theme.menus.heading,
        fonts,
        layout,
        layout.area.y + layout.area.h * 0.1,
    );
    draw_item_list(items, selected, theme, fonts, layout, bundle, textures);
    if let Some(hint) = hint {
        draw_menu_text(
            hint,
            &theme.menus.hint,
            fonts,
            layout,
            layout.area.y + layout.area.h - layout.h(24.0),
        );
    }
    draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
}

/// Font roles used by a save/load slot row: header/labels use the menu button
/// style, the line preview is story text and uses the dialogue style.
fn slot_row_roles(theme: &Theme) -> (vn_core::theme::FontRole, vn_core::theme::FontRole) {
    (
        theme
            .menus
            .button
            .text
            .font
            .unwrap_or(vn_core::theme::FontRole::Ui),
        theme
            .dialogue
            .text
            .font
            .unwrap_or(vn_core::theme::FontRole::Dialogue),
    )
}

#[allow(clippy::too_many_arguments)]
fn draw_save_card(
    rect: Rect,
    title: String,
    slot: Option<&SaveSlot>,
    thumb: Option<&Texture2D>,
    enabled: bool,
    active: bool,
    pressed: bool,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let card = &theme.save_slots.card;
    let title_font = style_font(fonts, card.title_style.font, vn_core::theme::FontRole::Ui);
    let preview_font = style_font(fonts, card.preview_style.font, vn_core::theme::FontRole::Ui);
    let time_font = style_font(fonts, card.time_style.font, vn_core::theme::FontRole::Ui);
    let title_size = layout.font_size(card.title_style.size);
    let preview_size = layout.font_size(card.preview_style.size);
    let time_size = layout.font_size(card.time_style.size);
    let show_thumbs = theme.save_slots.thumbnail != Thumbnail::Off;
    let state = if enabled && pressed {
        ButtonState::Pressed
    } else if active {
        ButtonState::Hover
    } else {
        ButtonState::Normal
    }
    .visual();
    // A card pointed at or pressed lies on that state of the menu buttons.
    let words = |own| {
        theme_color(crate::ui_blocks::state_text_color(
            &theme.menus.button,
            state,
            own,
        ))
    };
    if enabled && pressed {
        draw_state_style(
            rect,
            &theme.menus.button.pressed,
            1.0,
            layout,
            bundle,
            textures,
        );
    } else if active {
        draw_state_style(
            rect,
            &theme.menus.button.hover,
            1.0,
            layout,
            bundle,
            textures,
        );
    } else {
        let opacity = if enabled {
            card.opacity
        } else {
            card.opacity * 0.4
        };
        draw_panel(
            area_of_rect(rect),
            &card.background,
            opacity,
            card.image.as_deref(),
            &card.slice,
            &card.border,
            bundle,
            textures,
            layout,
        );
    }
    let parts = crate::ui_blocks::card_layout(area_of_rect(rect), card, layout);
    if show_thumbs {
        if let Some(texture) = thumb {
            let fit = match card.thumb.fit {
                vn_core::theme::ThumbFit::Cover => {
                    (parts.thumb.w / texture.width()).max(parts.thumb.h / texture.height())
                }
                _ => (parts.thumb.w / texture.width()).min(parts.thumb.h / texture.height()),
            };
            let w = texture.width() * fit;
            let h = texture.height() * fit;
            draw_texture_ex(
                texture,
                parts.thumb.x + (parts.thumb.w - w) * 0.5,
                parts.thumb.y + (parts.thumb.h - h) * 0.5,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(w, h)),
                    ..Default::default()
                },
            );
        }
        if let Some(frame) = card.thumb.frame_image.as_deref() {
            if let Some(frame_texture) = textures.get(bundle, frame) {
                let slice = card.thumb.frame_slice.unwrap_or_default();
                draw_nine_slice(
                    &frame_texture,
                    parts.thumb,
                    &slice,
                    layout.font_scale,
                    WHITE,
                );
            }
        }
    }
    let dim = if enabled { 1.0 } else { 0.4 };
    let title = match slot {
        Some(_) => crate::slot_list::cut_words(&title, parts.title.w, |text| {
            measure_text(text, Some(title_font), title_size, 1.0).width
        }),
        None => title,
    };
    draw_text_ex(
        &title,
        parts.title.x,
        parts.title.y + title_size as f32,
        TextParams {
            font: Some(title_font),
            font_size: title_size,
            color: with_opacity(words(&card.title_style.color), dim),
            ..Default::default()
        },
    );
    if let Some(slot) = slot {
        let preview = crate::slot_list::cut_words(&slot_line(slot), parts.preview.w, |text| {
            measure_text(text, Some(preview_font), preview_size, 1.0).width
        });
        if !preview.is_empty() {
            draw_text_ex(
                &preview,
                parts.preview.x,
                parts.preview.y + preview_size as f32,
                TextParams {
                    font: Some(preview_font),
                    font_size: preview_size,
                    color: with_opacity(words(&card.preview_style.color), 0.9),
                    ..Default::default()
                },
            );
        }
        let time = storage::format_timestamp(slot.timestamp);
        draw_text_ex(
            &time,
            parts.time.x,
            parts.time.y + time_size as f32,
            TextParams {
                font: Some(time_font),
                font_size: time_size,
                color: with_opacity(words(&card.time_style.color), 0.8),
                ..Default::default()
            },
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_slot_grid_cards(
    selected: usize,
    scroll: usize,
    slots: &[Option<SaveSlot>],
    thumbs: &[Option<Texture2D>],
    load: bool,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let rects = slot_rects(theme, layout, slots.len(), &MenuRoom::default());
    let scroll = scroll.min(slots.len().saturating_sub(rects.len()));
    for (local, &rect) in rects.iter().enumerate() {
        let index = scroll + local;
        let slot = slots.get(index).and_then(Option::as_ref);
        let enabled = !load || slot.is_some();
        let active = index == selected && enabled;
        let title = slot
            .map(|slot| format!("{}. {}", index + 1, slot.scene_title))
            .unwrap_or_else(|| format!("{}. {}", index + 1, theme.strings.menu.empty_slot));
        let thumb = thumbs.get(index).and_then(Option::as_ref);
        draw_save_card(
            rect,
            title,
            slot,
            thumb,
            enabled,
            active,
            button_is_pressed(local),
            theme,
            fonts,
            layout,
            bundle,
            textures,
        );
    }
    let color = theme_color(&theme.menus.button.text.color);
    draw_slot_scroll_bar(&rects, scroll, slots.len(), color, layout);
}

#[allow(clippy::too_many_arguments)]
fn draw_save_pages_body(
    selected: usize,
    page: usize,
    slots: &[Option<SaveSlot>],
    thumbs: &[Option<Texture2D>],
    auto_slot: Option<&SaveSlot>,
    quick_slot: Option<&SaveSlot>,
    auto_thumb: Option<&Texture2D>,
    quick_thumb: Option<&Texture2D>,
    load: bool,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let pages = save_pages(theme);
    if pages.is_empty() {
        return;
    }
    let page_index = page.min(pages.len() - 1);
    let page_kind = pages[page_index];
    let slot_count = page_slot_count(theme, page_kind);
    let geom = crate::visual_query::slot_pages(theme, layout, pages.len(), slot_count);
    let arrow_style = &theme.save_slots.pages.page_arrows;
    let (mx, my) = mouse_position();
    let hover = crate::ui_blocks::save_pages_hit(&geom, mx, my);
    let prev_state = if pressed_in(BTN_PAGES, PAGE_HIT_PREV) {
        ButtonState::Pressed
    } else if matches!(hover, Some(crate::ui_blocks::SavePageHit::PrevArrow)) {
        ButtonState::Hover
    } else {
        ButtonState::Normal
    };
    let next_state = if pressed_in(BTN_PAGES, PAGE_HIT_NEXT) {
        ButtonState::Pressed
    } else if matches!(hover, Some(crate::ui_blocks::SavePageHit::NextArrow)) {
        ButtonState::Hover
    } else {
        ButtonState::Normal
    };
    draw_button(
        to_mq_rect(geom.prev_arrow),
        "<",
        arrow_style,
        prev_state,
        true,
        fonts,
        vn_core::theme::FontRole::Ui,
        layout,
        bundle,
        textures,
    );
    draw_button(
        to_mq_rect(geom.next_arrow),
        ">",
        arrow_style,
        next_state,
        true,
        fonts,
        vn_core::theme::FontRole::Ui,
        layout,
        bundle,
        textures,
    );
    if theme.save_slots.pages.show_page_labels {
        for (i, tab) in geom.tabs.iter().enumerate() {
            let state = if pressed_in(BTN_PAGES, PAGE_HIT_TAB_BASE + i) {
                ButtonState::Pressed
            } else if i == page_index
                || matches!(hover, Some(crate::ui_blocks::SavePageHit::Tab(t)) if t == i)
            {
                ButtonState::Hover
            } else {
                ButtonState::Normal
            };
            draw_button(
                to_mq_rect(*tab),
                &save_page_label(pages[i]),
                arrow_style,
                state,
                true,
                fonts,
                vn_core::theme::FontRole::Ui,
                layout,
                bundle,
                textures,
            );
        }
    }
    for (local, card_area) in geom.cards.iter().enumerate() {
        let slot = page_slot_at(page_kind, local, slots, auto_slot, quick_slot, theme);
        let thumb = match page_kind {
            SavePage::Auto => auto_thumb,
            SavePage::Quick => quick_thumb,
            SavePage::Manual(_) => page_slot_thumb(page_kind, local, thumbs, theme),
        };
        let present = slot.is_some();
        let enabled = page_slot_enabled(load, page_kind, present, theme, local);
        let on_back = selected == crate::slot_list::BACK;
        let active =
            !on_back && local == selected.min(geom.cards.len().saturating_sub(1)) && enabled;
        let title = slot
            .map(|slot| slot.scene_title.clone())
            .unwrap_or_else(|| theme.strings.menu.empty_slot.clone());
        draw_save_card(
            to_mq_rect(*card_area),
            title,
            slot,
            thumb,
            enabled,
            active,
            pressed_in(BTN_PAGES, PAGE_HIT_CARD_BASE + local),
            theme,
            fonts,
            layout,
            bundle,
            textures,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_slots_overlay(
    heading: &str,
    selected: usize,
    scroll: usize,
    page: usize,
    slots: &[Option<SaveSlot>],
    thumbs: &[Option<Texture2D>],
    auto_slot: Option<&SaveSlot>,
    quick_slot: Option<&SaveSlot>,
    auto_thumb: Option<&Texture2D>,
    quick_thumb: Option<&Texture2D>,
    load: bool,
    hint: Option<&str>,
    theme: &Theme,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    background: Option<&str>,
    sw: f32,
    sh: f32,
) {
    draw_menu_backdrop(
        theme,
        background,
        layout,
        bundle,
        textures,
        sw,
        sh,
        theme.menus.background_opacity,
    );
    let line = crate::visual_query::menu_line_area(layout);
    draw_rectangle(
        line.x,
        line.y,
        line.w,
        line.h,
        theme_color(&theme.menus.line_color),
    );
    draw_menu_text(
        heading,
        &theme.menus.heading,
        fonts,
        layout,
        layout.area.y + layout.area.h * 0.1,
    );

    if theme.save_slots.pages.enabled {
        draw_save_pages_body(
            selected,
            page,
            slots,
            thumbs,
            auto_slot,
            quick_slot,
            auto_thumb,
            quick_thumb,
            load,
            theme,
            fonts,
            layout,
            bundle,
            textures,
        );
        let pressed = pressed_in(BTN_PAGES, PAGE_HIT_BACK);
        draw_slots_back(selected, pressed, theme, fonts, layout, bundle, textures);
        if let Some(hint) = hint {
            draw_menu_text(
                hint,
                &theme.menus.hint,
                fonts,
                layout,
                layout.area.y + layout.area.h - layout.h(24.0),
            );
        }
        draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
        return;
    }
    if theme.save_slots.layout == SaveLayout::Grid {
        draw_slot_grid_cards(
            selected, scroll, slots, thumbs, load, theme, fonts, layout, bundle, textures,
        );
        let places = slot_rects(theme, layout, slots.len(), &MenuRoom::default()).len();
        let pressed = button_is_pressed(places);
        draw_slots_back(selected, pressed, theme, fonts, layout, bundle, textures);
        if let Some(hint) = hint {
            draw_menu_text(
                hint,
                &theme.menus.hint,
                fonts,
                layout,
                layout.area.y + layout.area.h - layout.h(24.0),
            );
        }
        return;
    }

    let items = slot_items(slots, load, theme);
    let room = drawn_slots_room(load, fonts, theme, layout);
    let rects = slot_rects(theme, layout, items.len(), &room);
    let pressed = button_is_pressed(rects.len());
    draw_slots_back(selected, pressed, theme, fonts, layout, bundle, textures);
    let scroll = scroll.min(items.len().saturating_sub(rects.len()));
    let (header_role, preview_role) = slot_row_roles(theme);
    let ui_font = fonts.for_role(header_role);
    let line_font = fonts.for_role(preview_role);
    let ui_size = layout.font_size(theme.menus.button.text.size);
    let color = theme_color(&theme.menus.button.text.color);
    let show_thumbs = theme.save_slots.thumbnail != Thumbnail::Off;
    // One left edge for the words of the whole list; `None` draws it as before
    // the setting: empty slots centred, used ones after their own picture.
    let one_edge = theme.save_slots.empty_align == EmptySlotAlign::Left;
    let aspect = theme.screen.base_width.max(1) as f32 / theme.screen.base_height.max(1) as f32;
    let space = crate::slot_list::RowSpace {
        plain: layout.w(12.0),
        picture_x: layout.w(8.0),
        picture_y: layout.h(4.0),
        after_picture: layout.w(10.0),
    };
    for (local, rect) in rects.iter().enumerate() {
        let indent = one_edge.then(|| {
            crate::slot_list::words_indent(
                area_of_rect(*rect),
                show_thumbs.then_some(aspect),
                space,
            )
        });
        let index = scroll + local;
        let Some(slot) = slots.get(index) else {
            break;
        };
        let Some(slot) = slot else {
            if let Some((label, _)) = items.get(index) {
                let state = if button_is_pressed(local) {
                    ButtonState::Pressed
                } else if index == selected {
                    ButtonState::Hover
                } else {
                    ButtonState::Normal
                };
                draw_button_indented(
                    *rect,
                    label,
                    indent,
                    &theme.menus.button,
                    state,
                    !load,
                    fonts,
                    vn_core::theme::FontRole::Ui,
                    layout,
                    bundle,
                    textures,
                );
            }
            continue;
        };
        let state = if button_is_pressed(local) {
            ButtonState::Pressed
        } else if index == selected {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        };
        let style = match state {
            ButtonState::Pressed => &theme.menus.button.pressed,
            ButtonState::Hover => &theme.menus.button.hover,
            ButtonState::Normal => &theme.menus.button.normal,
        };
        draw_state_style(*rect, style, 1.0, layout, bundle, textures);
        let mut pad = layout.w(12.0);
        if show_thumbs {
            if let Some(Some(texture)) = thumbs.get(index) {
                let height = rect.h - layout.h(8.0);
                let width = height * texture.width() / texture.height();
                let picture = if one_edge {
                    let place = crate::slot_list::picture_place(area_of_rect(*rect), aspect, space);
                    crate::slot_list::picture_in(place, texture.width(), texture.height())
                } else {
                    Area {
                        x: rect.x + layout.w(8.0),
                        y: rect.y + layout.h(4.0),
                        w: width,
                        h: height,
                    }
                };
                draw_texture_ex(
                    texture,
                    picture.x,
                    picture.y,
                    WHITE,
                    DrawTextureParams {
                        dest_size: Some(vec2(picture.w, picture.h)),
                        ..Default::default()
                    },
                );
                pad = layout.w(8.0) + width + layout.w(10.0);
            }
        }
        let pad = indent.unwrap_or(pad);
        let baseline = rect.y + rect.h / 2.0 + ui_size as f32 / 3.0;
        let measure = |text: &str, font: &Font| measure_text(text, Some(font), ui_size, 1.0).width;
        let words = crate::slot_list::row_words(
            crate::slot_list::RowText {
                number: index + 1,
                title: &clip_words(&slot.scene_title, LIST_TITLE_CHARS),
                line: &slot_line(slot),
                time: &storage::format_timestamp(slot.timestamp),
            },
            rect.w - pad * 2.0,
            |text| measure(text, ui_font),
            |text| measure(text, line_font),
        );
        let words_color = theme_color(crate::ui_blocks::button_text_color(
            &theme.menus.button,
            state.visual(),
        ));
        let mut x = rect.x + pad;
        for (text, font) in [
            (&words.head, ui_font),
            (&words.line, line_font),
            (&words.time, ui_font),
        ] {
            if text.is_empty() {
                continue;
            }
            draw_text_ex(
                text,
                x,
                baseline,
                TextParams {
                    font: Some(font),
                    font_size: ui_size,
                    color: words_color,
                    ..Default::default()
                },
            );
            x += measure(text, font);
        }
    }
    draw_slot_scroll_bar(&rects, scroll, items.len(), color, layout);

    if let Some(hint) = hint {
        draw_menu_text(
            hint,
            &theme.menus.hint,
            fonts,
            layout,
            layout.area.y + layout.area.h - layout.h(24.0),
        );
    }
    draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
}

/// The frame around all slots on the screen.
fn frame_of(rects: &[Rect]) -> Option<Area> {
    let all = rects
        .iter()
        .copied()
        .reduce(|frame, rect| frame.combine_with(rect))?;
    Some(Area {
        x: all.x,
        y: all.y,
        w: all.w,
        h: all.h,
    })
}

/// Track and thumb of the bar that shows there are more slots than fit.
fn slot_scroll_bar(
    rects: &[Rect],
    scroll: usize,
    count: usize,
    layout: &UiLayout,
) -> Option<(Area, Area)> {
    let size = crate::slot_list::BarSize {
        gap: layout.w(8.0),
        width: layout.w(4.0),
        min_thumb: layout.h(24.0),
    };
    let slots = frame_of(rects)?;
    crate::slot_list::scroll_bar(slots, layout.area, scroll, rects.len(), count, size)
}

/// Shows that there are more slots and where they are. Not a control.
fn draw_slot_scroll_bar(
    rects: &[Rect],
    scroll: usize,
    count: usize,
    color: Color,
    layout: &UiLayout,
) {
    let Some((track, thumb)) = slot_scroll_bar(rects, scroll, count, layout) else {
        return;
    };
    for (part, opacity) in [(track, 0.25), (thumb, 0.7)] {
        draw_capsule(part, with_opacity(color, opacity));
    }
}

/// An upright bar with round ends. One fan of triangles, so that a see-through
/// colour has no darker seams.
fn draw_capsule(area: Area, color: Color) {
    const STEPS: usize = 8;
    let r = area.w * 0.5;
    let middle = vec2(area.x + r, area.y + area.h * 0.5);
    let point = |index: usize| {
        // Two half circles of STEPS + 1 points: the top one, then the bottom one.
        let index = index % (2 * STEPS + 2);
        let bottom = index > STEPS;
        let turn = std::f32::consts::PI * (index - usize::from(bottom)) as f32 / STEPS as f32;
        let y = if bottom {
            area.y + area.h - r
        } else {
            area.y + r
        };
        vec2(middle.x - r * turn.cos(), y - r * turn.sin())
    };
    for index in 0..2 * STEPS + 2 {
        draw_triangle(middle, point(index), point(index + 1), color);
    }
}

// ---------------------------------------------------------------------------
// Settings sliders
// ---------------------------------------------------------------------------

fn settings_geometry(theme: &Theme, layout: &UiLayout) -> crate::ui_blocks::SettingsGeometry {
    crate::ui_blocks::settings_geometry(
        layout.area,
        theme.menus.heading.size as f32,
        SETTINGS_ROW_H,
        SETTINGS_GAP,
        SETTINGS_COUNT,
        theme.menus.hint.size as f32,
        if theme
            .options
            .as_ref()
            .is_some_and(|o| !o.tabs.items.is_empty())
        {
            layout.h(112.0)
        } else {
            0.0
        },
        layout,
    )
}

fn settings_rects(theme: &Theme, layout: &UiLayout) -> Vec<Rect> {
    settings_geometry(theme, layout)
        .rows
        .into_iter()
        .map(to_mq_rect)
        .collect()
}

thread_local! {
    static SETTINGS_TAB: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    static SETTINGS_TAB_RECTS: std::cell::RefCell<Vec<Rect>> = const { std::cell::RefCell::new(Vec::new()) };
}

pub(crate) fn settings_tab_index(count: usize) -> usize {
    if count == 0 {
        0
    } else {
        SETTINGS_TAB.with(|c| c.get().min(count - 1))
    }
}

fn setting_label(theme: &Theme, index: usize) -> String {
    let x = &theme.strings.settings;
    match index {
        0 => x.text_speed.clone(),
        1 => x.auto_advance.clone(),
        2 => x.auto_delay.clone(),
        3 => x.skip_unread.clone(),
        4 => x.music_volume.clone(),
        5 => x.sound_volume.clone(),
        6 => x.master_volume.clone(),
        7 => x.voice_volume.clone(),
        8 => x.mute_all.clone(),
        9 => x.reduce_motion.clone(),
        10 => x.typeface.clone(),
        11 => x.fullscreen.clone(),
        12 => x.skip_after_choices.clone(),
        13 => x.text_scale.clone(),
        _ => theme.strings.menu.back.clone(),
    }
}

fn setting_toggle_on(settings: &Settings, index: usize) -> bool {
    match index {
        1 => settings.auto_advance,
        3 => settings.skip_unread,
        8 => settings.mute_all,
        9 => settings.reduce_motion,
        11 => settings.fullscreen,
        12 => settings.skip_after_choices,
        _ => false,
    }
}

fn setting_display_value(settings: &Settings, theme: &Theme, index: usize) -> String {
    match index {
        10 => settings
            .player_font
            .as_deref()
            .and_then(|id| theme.fonts.player_choices.iter().find(|c| c.id == id))
            .or_else(|| {
                theme
                    .fonts
                    .player_choices
                    .iter()
                    .find(|c| c.id == "default" || c.path.is_none())
            })
            .map(|c| c.label.clone())
            .unwrap_or_else(|| theme.strings.settings.typeface.clone()),
        13 => format!("{:.2}x", snap_text_scale(settings.text_scale)),
        _ => setting_value_text(settings, index, &theme.strings.settings),
    }
}

/// Hint shown next to a disabled toggle row (currently the web Fullscreen row).
/// Kept pure so the "disabled toggle -> hint" decision is unit-tested.
fn toggle_row_hint(theme: &Theme, index: usize, fullscreen_enabled: bool) -> Option<String> {
    if index == 11 && !fullscreen_enabled {
        Some(theme.strings.settings.fullscreen_web_hint.clone())
    } else {
        None
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct ToggleHintLayout {
    x: f32,
    max_width: f32,
}

/// Place the disabled-toggle hint in the free space between the row label and
/// the switch, right-aligned to the switch. The hint is clipped with an
/// ellipsis to `max_width`; `None` means there is no room between them.
fn toggle_hint_layout(
    label_x: f32,
    label_width: f32,
    switch_x: f32,
    hint_width: f32,
    label_gap: f32,
    switch_gap: f32,
) -> Option<ToggleHintLayout> {
    let free_start = label_x + label_width + label_gap;
    let free_end = switch_x - switch_gap;
    let available = free_end - free_start;
    if available <= 0.0 {
        return None;
    }
    let drawn_width = hint_width.min(available);
    Some(ToggleHintLayout {
        x: free_end - drawn_width,
        max_width: available,
    })
}

#[allow(clippy::too_many_arguments)]
fn draw_settings(
    settings: &Settings,
    selected: usize,
    drag: Option<usize>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    draw_menu_backdrop(
        theme,
        theme.menus.background_images.settings.as_deref(),
        layout,
        bundle,
        textures,
        sw,
        sh,
        theme.menus.background_opacity,
    );
    let (tabs, _, _) = crate::options::resolve_layout(theme);
    let active = settings_tab_index(tabs.len());
    let geometry = crate::options::options_geometry(theme, layout, active);
    let heading_size = layout.font_size(theme.menus.heading.size) as f32;
    draw_menu_text(
        &theme.strings.headings.settings,
        &theme.menus.heading,
        fonts,
        layout,
        geometry.heading.y + heading_size,
    );

    let label_font = style_font(
        fonts,
        theme.menus.button.text.font,
        vn_core::theme::FontRole::Ui,
    );
    // Tabs from the shared tab block.
    for (i, tab) in geometry.tabs.iter().enumerate() {
        let hovered = mouse_position_opt()
            .map(|(x, y)| {
                x >= tab.rect.x
                    && x <= tab.rect.x + tab.rect.w
                    && y >= tab.rect.y
                    && y <= tab.rect.y + tab.rect.h
            })
            .unwrap_or(false);
        let state = if i == active {
            ButtonState::Pressed
        } else if hovered {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        };
        let label = crate::options::tab_label(theme, &tab.label_key);
        draw_button(
            to_mq_rect(tab.rect),
            &label,
            &geometry.tab_bar.style,
            state,
            true,
            fonts,
            vn_core::theme::FontRole::Ui,
            layout,
            bundle,
            textures,
        );
    }
    // Group titles.
    for group in &geometry.groups {
        let title = crate::options::group_label(theme, &group.title_key);
        draw_text_ex(
            &title,
            group
                .rows
                .first()
                .map(|r| r.rect.x)
                .unwrap_or(layout.area.x),
            group.title_baseline,
            TextParams {
                font: Some(label_font),
                font_size: group.title_size,
                color: theme_color(&theme.menus.heading.color),
                ..Default::default()
            },
        );
    }
    let slider = &theme.menus.slider;
    let checkbox = &theme.menus.checkbox;
    for group in &geometry.groups {
        for row_geom in &group.rows {
            let def = row_geom.setting;
            let index = def.index;
            let row = to_mq_rect(row_geom.rect);
            let label = setting_label(theme, index);
            let is_selected = index == selected;
            let state = if button_is_pressed(index) {
                ButtonState::Pressed
            } else if is_selected {
                ButtonState::Hover
            } else {
                ButtonState::Normal
            };
            let style = match state {
                ButtonState::Normal => &theme.menus.button.normal,
                ButtonState::Hover => &theme.menus.button.hover,
                ButtonState::Pressed => &theme.menus.button.pressed,
            };
            let label_color = theme_color(crate::ui_blocks::button_text_color(
                &theme.menus.button,
                state.visual(),
            ));
            let value_color =
                theme_color(crate::ui_blocks::setting_value_color(theme, state.visual()));
            let disabled = index == 11 && !crate::options::fullscreen_enabled();
            draw_state_style(
                row,
                style,
                if disabled { 0.5 } else { 1.0 },
                layout,
                bundle,
                textures,
            );
            let label_x = row.x + layout.w(14.0);
            draw_text_ex(
                &label,
                label_x,
                row_geom.label_baseline,
                TextParams {
                    font: Some(label_font),
                    font_size: row_geom.label_size,
                    color: if disabled {
                        with_opacity(label_color, 0.5)
                    } else {
                        label_color
                    },
                    ..Default::default()
                },
            );
            match def.kind {
                crate::options::SettingKind::Slider => {
                    let Some(spec) = setting_spec(index) else {
                        continue;
                    };
                    let value = setting_value(settings, index);
                    let value_text = setting_display_value(settings, theme, index);
                    let text_w =
                        measure_text(&value_text, Some(label_font), row_geom.value_size, 1.0).width;
                    draw_text_ex(
                        &value_text,
                        row.x + row.w - layout.w(14.0) - text_w,
                        row_geom.label_baseline,
                        TextParams {
                            font: Some(label_font),
                            font_size: row_geom.value_size,
                            color: value_color,
                            ..Default::default()
                        },
                    );
                    let geom = crate::ui_blocks::slider_geometry(
                        row_geom.rect,
                        slider,
                        spec.fraction_of(value) as f64,
                        layout,
                    );
                    let active = drag == Some(index);
                    screens_ui::draw_slider_parts(
                        geom.track,
                        geom.fill,
                        geom.knob,
                        slider,
                        slider.settings_art,
                        active,
                        is_selected,
                        layout,
                        bundle,
                        textures,
                    );
                }
                crate::options::SettingKind::Toggle => {
                    let on = setting_toggle_on(settings, index);
                    let switch = to_mq_rect(crate::ui_blocks::checkbox_switch_rect(
                        row_geom.rect,
                        checkbox,
                        layout,
                    ));
                    if let Some(hint) =
                        toggle_row_hint(theme, index, crate::options::fullscreen_enabled())
                    {
                        let hint_size = row_geom.value_size.saturating_sub(3).max(10);
                        let hint_width =
                            measure_text(&hint, Some(label_font), hint_size, 1.0).width;
                        let label_width =
                            measure_text(&label, Some(label_font), row_geom.label_size, 1.0).width;
                        let gap = layout.w(12.0);
                        if let Some(hint_layout) =
                            toggle_hint_layout(label_x, label_width, switch.x, hint_width, gap, gap)
                        {
                            let drawn =
                                clip_to_width(&hint, label_font, hint_size, hint_layout.max_width);
                            draw_text_ex(
                                &drawn,
                                hint_layout.x,
                                row_geom.label_baseline,
                                TextParams {
                                    font: Some(label_font),
                                    font_size: hint_size,
                                    color: with_opacity(label_color, 0.85),
                                    ..Default::default()
                                },
                            );
                        }
                    }
                    let switch_tex = if on {
                        checkbox.on_image.as_deref()
                    } else {
                        checkbox.off_image.as_deref()
                    }
                    .and_then(|i| textures.get(bundle, i));
                    let switch_image_drawn = switch_tex.is_some();
                    if let Some(tex) = switch_tex {
                        draw_texture_ex(
                            &tex,
                            switch.x,
                            switch.y,
                            WHITE,
                            DrawTextureParams {
                                dest_size: Some(vec2(switch.w, switch.h)),
                                ..Default::default()
                            },
                        );
                    } else {
                        draw_rectangle(
                            switch.x,
                            switch.y,
                            switch.w,
                            switch.h,
                            theme_color(if on {
                                &checkbox.on_color
                            } else {
                                &checkbox.off_color
                            }),
                        );
                    }
                    let knob_image = is_selected
                        .then_some(checkbox.knob_hover_image.as_deref())
                        .flatten()
                        .or({
                            if on {
                                checkbox.knob_on_image.as_deref()
                            } else {
                                checkbox.knob_off_image.as_deref()
                            }
                        });
                    let knob_center_x = switch.x + switch.w * if on { 0.72 } else { 0.28 };
                    let knob_center_y = switch.y + switch.h * 0.5;
                    if let Some(tex) = knob_image.and_then(|i| textures.get(bundle, i)) {
                        let side = switch.h * 0.72;
                        draw_texture_ex(
                            &tex,
                            knob_center_x - side * 0.5,
                            knob_center_y - side * 0.5,
                            WHITE,
                            DrawTextureParams {
                                dest_size: Some(vec2(side, side)),
                                ..Default::default()
                            },
                        );
                    } else if !switch_image_drawn {
                        draw_circle(
                            knob_center_x,
                            knob_center_y,
                            switch.h * 0.36,
                            theme_color(&checkbox.knob_color),
                        );
                    }
                }
                crate::options::SettingKind::Typeface | crate::options::SettingKind::TextScale => {
                    let value_text = setting_display_value(settings, theme, index);
                    let text_w =
                        measure_text(&value_text, Some(label_font), row_geom.value_size, 1.0).width;
                    draw_text_ex(
                        &value_text,
                        row.x + row.w - layout.w(14.0) - text_w,
                        row_geom.label_baseline,
                        TextParams {
                            font: Some(label_font),
                            font_size: row_geom.value_size,
                            color: value_color,
                            ..Default::default()
                        },
                    );
                }
            }
        }
    }
    // Back button.
    let back = to_mq_rect(geometry.back);
    let back_selected = selected == crate::options::BACK_INDEX;
    draw_button(
        back,
        &theme.strings.menu.back,
        &theme.menus.button,
        if back_selected {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        },
        true,
        fonts,
        vn_core::theme::FontRole::Ui,
        layout,
        bundle,
        textures,
    );
    let hint_baseline = geometry.hint.y + layout.font_size(theme.menus.hint.size) as f32;
    draw_menu_text(
        &theme.strings.hints.settings,
        &theme.menus.hint,
        fonts,
        layout,
        hint_baseline,
    );
    draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
}

// ---------------------------------------------------------------------------
// Quick menu
// ---------------------------------------------------------------------------

fn quick_action_intent(action: QuickAction) -> Intent {
    match action {
        QuickAction::Back => Intent::Rollback,
        QuickAction::Backlog => Intent::OpenBacklog(Back::Game),
        QuickAction::Skip => Intent::ToggleSkip,
        QuickAction::Auto => Intent::ToggleSetting(1),
        QuickAction::Save => Intent::OpenSave(Back::Game),
        QuickAction::Load => Intent::OpenLoad(Back::Game),
        QuickAction::Quicksave => Intent::QuickSave,
        QuickAction::Quickload => Intent::QuickLoad,
        QuickAction::Settings => Intent::OpenSettings(Back::Game),
        QuickAction::ShowHotspots | QuickAction::Hint => Intent::None,
    }
}

fn quick_action_label<'a>(theme: &'a Theme, button: &'a QuickButton) -> &'a str {
    if let Some(label) = &button.label {
        return label;
    }
    let strings = &theme.strings.quick;
    match button.action {
        QuickAction::Back => &strings.back,
        QuickAction::Backlog => &strings.backlog,
        QuickAction::Skip => &strings.skip,
        QuickAction::Auto => &strings.auto,
        QuickAction::Save => &strings.save,
        QuickAction::Load => &strings.load,
        QuickAction::Quicksave => &strings.quicksave,
        QuickAction::Quickload => &strings.quickload,
        QuickAction::Settings => &strings.settings,
        QuickAction::ShowHotspots => &strings.show_hotspots,
        QuickAction::Hint => &strings.hint,
    }
}

/// The words shown when the player points at a quick-menu button: the
/// game's own `strings.quick.*_tooltip` (#42n8iv8k).
fn quick_tooltip(theme: &Theme, action: QuickAction) -> &str {
    let strings = &theme.strings.quick;
    match action {
        QuickAction::Back => &strings.back_tooltip,
        QuickAction::Backlog => &strings.backlog_tooltip,
        QuickAction::Skip => &strings.skip_tooltip,
        QuickAction::Auto => &strings.auto_tooltip,
        QuickAction::Save => &strings.save_tooltip,
        QuickAction::Load => &strings.load_tooltip,
        QuickAction::Quicksave => &strings.quicksave_tooltip,
        QuickAction::Quickload => &strings.quickload_tooltip,
        QuickAction::Settings => &strings.settings_tooltip,
        QuickAction::ShowHotspots => &strings.show_hotspots_tooltip,
        QuickAction::Hint => &strings.hint_tooltip,
    }
}

/// Left edge of a quick-menu tooltip box `text_width + 16` wide, centred over
/// the button at `center_x` but kept 8 px inside the screen, so a long
/// tooltip over the rightmost button is never cut by the edge.
fn quick_tooltip_x(center_x: f32, text_width: f32, screen_width: f32) -> f32 {
    (center_x - text_width / 2.0 - 8.0)
        .min(screen_width - text_width - 24.0)
        .max(8.0)
}

/// The words of the quick menu's buttons, in their order.
pub(crate) fn quick_words(theme: &Theme) -> Vec<&str> {
    quick_buttons(theme)
        .into_iter()
        .map(|button| quick_action_label(theme, button))
        .collect()
}

fn quick_row(fonts: &FontRoles, theme: &Theme, layout: &UiLayout) -> crate::layout::QuickRow {
    let measure = |word: &str, size: u16| quick_word_width(fonts, theme, word, size);
    crate::layout::quick_row(theme, layout, &quick_words(theme), &measure)
}

fn quick_word_width(fonts: &FontRoles, theme: &Theme, word: &str, size: u16) -> f32 {
    let role = vn_core::theme::FontRole::Ui;
    let font = style_font(fonts, theme.quick_bar.button.text.font, role);
    measure_text(word, Some(font), size, 1.0).width
}

/// The buttons of the quick menu where [`draw_quick_menu`] draws them.
fn quick_menu_rects(fonts: &FontRoles, theme: &Theme, layout: &UiLayout) -> Vec<Rect> {
    let row = quick_row(fonts, theme, layout);
    row.rects.into_iter().map(to_mq_rect).collect()
}

fn debug_screen_name(menu: Option<&Menu>, screen: &StoryScreen) -> &'static str {
    match menu {
        Some(Menu::Splash { .. }) => "splash",
        Some(Menu::Title { .. }) => "title",
        Some(Menu::Pause { .. }) => "pause",
        Some(Menu::Help { .. }) => "help",
        Some(Menu::Credits { .. }) => "credits",
        Some(Menu::Extras { .. }) => "extras",
        Some(Menu::Save { .. }) => "save",
        Some(Menu::Load { .. }) => "load",
        Some(Menu::Backlog { .. }) => "backlog",
        Some(Menu::Settings { .. }) => "settings",
        None => match screen {
            StoryScreen::Blank => "blank",
            StoryScreen::Line(_) => "story",
            StoryScreen::Choice { .. } => "choice",
            StoryScreen::End { .. } => "end",
        },
    }
}

fn debug_selected_label(
    menu: Option<&Menu>,
    screen: &StoryScreen,
    theme: &Theme,
    screens: Option<&vn_core::screens::Screens>,
) -> Option<String> {
    match (menu, screen) {
        (
            Some(Menu::Title {
                selected,
                has_continue,
                has_load,
            }),
            _,
        ) => title_actions(theme, *has_continue, *has_load, screens)
            .get(*selected)
            .map(|(_, label)| label.clone()),
        (Some(Menu::Pause { selected }), _) => pause_actions(theme, screens)
            .get(*selected)
            .map(|(_, label)| label.clone()),
        (Some(Menu::Save { selected, .. } | Menu::Load { selected, .. }), _)
            if *selected == crate::slot_list::BACK =>
        {
            Some(theme.strings.menu.back.clone())
        }
        (Some(Menu::Settings { selected, .. }), _) => {
            Some(if *selected == crate::options::BACK_INDEX {
                theme.strings.menu.back.clone()
            } else {
                setting_label(theme, *selected)
            })
        }
        (None, StoryScreen::Choice { options, focus, .. }) => focus
            .selected()
            .and_then(|index| options.get(index))
            .map(|option| option.text.clone()),
        _ => None,
    }
}

fn debug_playing(menu: Option<&Menu>) -> bool {
    matches!(menu, Some(Menu::Extras { jukebox, .. }) if jukebox.playing)
}

fn quick_context(
    screen: &StoryScreen,
    settings: &Settings,
    backlog_len: usize,
    has_quick_save: bool,
    has_any_save: bool,
) -> QuickContext {
    let (mode, line_skippable) = match screen {
        StoryScreen::Line(dialogue) => (StoryMode::Line, dialogue.was_seen || settings.skip_unread),
        StoryScreen::Choice { .. } => (StoryMode::Choice, false),
        StoryScreen::End { .. } => (StoryMode::End, false),
        StoryScreen::Blank => (StoryMode::Blank, false),
    };
    QuickContext {
        mode,
        quick_save_exists: has_quick_save,
        any_save_exists: has_any_save,
        backlog_len,
        line_skippable,
    }
}

fn quick_button_enabled(theme: &Theme, context: QuickContext) -> Vec<bool> {
    let buttons = quick_buttons(theme);
    buttons
        .iter()
        .map(|button| ingame::quick_action_available(button.action, context))
        .collect()
}

/// Whether the quick menu is the row of buttons, and has any.
fn quick_bar_in_row(theme: &Theme) -> bool {
    theme.quick_bar.enabled
        && theme.quick_bar.mode == QuickMode::Inline
        && !quick_buttons(theme).is_empty()
}

/// Whether the choice on show has the line it answers beside it.
fn question_shown(
    screen: &StoryScreen,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    text_scale: f64,
) -> bool {
    matches!(screen, StoryScreen::Choice { options, question: Some(question), .. }
        if choice_geometry(options, Some(question), fonts, theme, layout, text_scale).beside)
}

/// Whether the active quick-bar mode draws anything for this screen.
/// `question`: the choice on show keeps the dialogue box ([`question_shown`]).
fn quick_bar_shown(
    theme: &Theme,
    screen: &StoryScreen,
    hotspots_active: bool,
    question: bool,
) -> bool {
    if !theme.quick_bar.enabled || quick_buttons(theme).is_empty() {
        return false;
    }
    let line_ok =
        hotspots_active || matches!(screen, StoryScreen::Line(Dialogue { caption: false, .. }));
    match theme.quick_bar.mode {
        QuickMode::Inline => line_ok || question,
        QuickMode::Drawer => {
            line_ok || matches!(screen, StoryScreen::Choice { .. } | StoryScreen::End { .. })
        }
        QuickMode::Hidden => false,
    }
}

fn quick_key_label(theme: &Theme, key: &str) -> String {
    let quick = &theme.strings.quick;
    match key {
        "quick.back" => quick.back.clone(),
        "quick.backlog" => quick.backlog.clone(),
        "quick.skip" => quick.skip.clone(),
        "quick.auto" => quick.auto.clone(),
        "quick.save" => quick.save.clone(),
        "quick.load" => quick.load.clone(),
        "quick.quicksave" => quick.quicksave.clone(),
        "quick.quickload" => quick.quickload.clone(),
        "quick.settings" => quick.settings.clone(),
        "quick.show_hotspots" => quick.show_hotspots.clone(),
        "quick.hint" => quick.hint.clone(),
        "quick.menu" => quick.menu.clone(),
        other => other.to_string(),
    }
}

struct DrawerInputResult {
    consumed: bool,
    intent: Intent,
}

/// Input for the drawer quick bar. It mutates `DrawerState` directly and
/// returns `consumed = true` whenever the drawer (open or while pressing its
/// handle) owns the pointer/keyboard, so story/hotspot input never advances.
fn drawer_input(
    drawer: &mut DrawerState,
    screen: &StoryScreen,
    theme: &Theme,
    layout: &UiLayout,
    enabled: &[bool],
    hotspots_active: bool,
) -> DrawerInputResult {
    let none = |consumed: bool| DrawerInputResult {
        consumed,
        intent: Intent::None,
    };
    if theme.quick_bar.mode != QuickMode::Drawer
        || !quick_bar_shown(theme, screen, hotspots_active, false)
    {
        return none(false);
    }
    let buttons = quick_buttons(theme);
    let geometry =
        crate::layout::quick_drawer_geometry(theme, layout, buttons.len(), drawer.fraction());
    let handle_rect = [to_mq_rect(geometry.handle)];
    let (mx, my) = mouse_position();
    let handle_hover = crate::layout::drawer_handle_hit(&geometry, mx, my);

    if is_key_pressed(KeyCode::Q) {
        crate::control_sounds::note_click(crate::control_sounds::Control::DrawerHandle);
        drawer.toggle(enabled);
        return none(true);
    }

    if drawer.open {
        drawer.reconcile_focus(enabled);
        if is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right) {
            drawer.close();
            return none(true);
        }
        if is_key_pressed(KeyCode::Down) {
            drawer.move_focus(enabled, true);
            return none(true);
        }
        if is_key_pressed(KeyCode::Up) {
            drawer.move_focus(enabled, false);
            return none(true);
        }
        if clicked_section(&handle_rect, BTN_DRAWER_HANDLE).is_some() {
            crate::control_sounds::note_click(crate::control_sounds::Control::DrawerHandle);
            drawer.close();
            return none(true);
        }
        let item_rects: Vec<Rect> = geometry.items.iter().map(|a| to_mq_rect(*a)).collect();
        if let Some(index) = clicked_enabled_section(&item_rects, enabled, BTN_DRAWER_ITEMS) {
            if let Some(button) = buttons.get(index) {
                let intent = quick_action_intent(button.action);
                drawer.close();
                return DrawerInputResult {
                    consumed: true,
                    intent,
                };
            }
        }
        let confirm = is_key_pressed(KeyCode::Enter)
            || is_key_pressed(KeyCode::KpEnter)
            || is_key_pressed(KeyCode::Space);
        if confirm {
            if let Some(index) = drawer.focus {
                if enabled.get(index).copied().unwrap_or(false) {
                    if let Some(button) = buttons.get(index) {
                        let intent = quick_action_intent(button.action);
                        drawer.close();
                        return DrawerInputResult {
                            consumed: true,
                            intent,
                        };
                    }
                }
            }
        }
        // While open every click is consumed; an outside left press closes the
        // drawer without reaching the story underneath.
        if is_mouse_button_pressed(MouseButton::Left) {
            let inside_panel = point_in_rect(mx, my, to_mq_rect(geometry.panel));
            if !inside_panel && !handle_hover {
                drawer.close();
            }
            return none(true);
        }
        return none(true);
    }

    // Closed drawer: the handle toggles on release; a press on it is absorbed
    // so it never advances the story.
    if clicked_section(&handle_rect, BTN_DRAWER_HANDLE).is_some() {
        crate::control_sounds::note_click(crate::control_sounds::Control::DrawerHandle);
        drawer.toggle(enabled);
        return none(true);
    }
    if is_mouse_button_pressed(MouseButton::Left) && handle_hover {
        return none(true);
    }
    none(false)
}

#[allow(clippy::too_many_arguments)]
fn draw_quick_menu(
    enabled: &[bool],
    settings: &Settings,
    skip_mode: bool,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    _sh: f32,
) {
    let buttons = quick_buttons(theme);
    let row = quick_row(fonts, theme, layout);
    let rects: Vec<Rect> = row.rects.iter().copied().map(to_mq_rect).collect();
    let mut face = std::borrow::Cow::Borrowed(&theme.quick_bar.button);
    if row.size != layout.font_size(face.text.size) {
        face.to_mut().text.size = row.size as f64 / layout.font_scale as f64;
    }
    for (index, button) in buttons.iter().enumerate() {
        let Some(rect) = rects.get(index).copied() else {
            break;
        };
        let is_enabled = enabled.get(index).copied().unwrap_or(true);
        let label = row.words.get(index).map_or("", |word| word.as_str());
        let active = match button.action {
            QuickAction::Skip => skip_mode,
            QuickAction::Auto => settings.auto_advance,
            _ => false,
        };
        let hovered_now = mouse_position_opt()
            .map(|(x, y)| point_in_rect(x, y, rect))
            .unwrap_or(false);
        let state = if is_enabled && (pressed_in(BTN_QUICK, index) || active) {
            ButtonState::Pressed
        } else if is_enabled && hovered_now {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        };
        draw_button(
            rect,
            label,
            &face,
            state,
            is_enabled,
            fonts,
            vn_core::theme::FontRole::Ui,
            layout,
            bundle,
            textures,
        );
    }

    // Hotkey tooltip on hover (disabled items ignore hover/sounds).
    if let Some(index) = hovered_enabled(&rects, enabled) {
        if let Some(button) = buttons.get(index) {
            let tip = quick_tooltip(theme, button.action);
            let font = style_font(
                fonts,
                theme.quick_bar.button.text.font,
                vn_core::theme::FontRole::Ui,
            );
            let size = layout.font_size(theme.menus.hint.size);
            let width = measure_text(tip, Some(font), size, 1.0).width;
            let rect = rects[index];
            let box_top = DialogueGeometry::new(theme, layout, false).box_rect.y;
            let x = quick_tooltip_x(rect.x + rect.w / 2.0, width, sw);
            let y = box_top - 34.0;
            draw_rectangle(x, y, width + 16.0, 28.0, Color::from_rgba(12, 18, 30, 240));
            draw_text_ex(
                tip,
                x + 8.0,
                y + 20.0,
                TextParams {
                    font: Some(font),
                    font_size: size,
                    color: Color::from_rgba(220, 235, 255, 255),
                    ..Default::default()
                },
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_drawer_item(
    rect: Rect,
    label: &str,
    style: &vn_core::theme::ButtonStyle,
    state: ButtonState,
    enabled: bool,
    align: vn_core::theme::Align,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    use crate::ui_blocks::{button_state_style, button_visual_state, ButtonVisualState};
    let visual = button_visual_state(
        enabled,
        matches!(state, ButtonState::Hover),
        matches!(state, ButtonState::Pressed),
    );
    let visual_style = button_state_style(style, visual);
    if style.variant != vn_core::theme::ButtonVariant::Text {
        draw_state_style(rect, visual_style, 1.0, layout, bundle, textures);
    }
    let font = style_font(fonts, style.text.font, vn_core::theme::FontRole::Ui);
    let font_size = layout.font_size(style.text.size);
    let width = measure_text(label, Some(font), font_size, 1.0).width;
    let inset = layout.w(8.0);
    let text_x = match align {
        vn_core::theme::Align::Left => rect.x + inset,
        vn_core::theme::Align::Center => rect.x + (rect.w - width) * 0.5,
        vn_core::theme::Align::Right => rect.x + rect.w - inset - width,
    };
    let text_y = rect.y + rect.h * 0.5 + font_size as f32 / 3.0;
    let text_alpha = if visual == ButtonVisualState::Disabled {
        style.disabled.opacity.clamp(0.0, 1.0)
    } else {
        1.0
    };
    draw_text_ex(
        label,
        text_x,
        text_y,
        TextParams {
            font: Some(font),
            font_size,
            color: with_opacity(
                theme_color(crate::ui_blocks::button_text_color(style, visual)),
                text_alpha,
            ),
            ..Default::default()
        },
    );
    if style.variant == vn_core::theme::ButtonVariant::Text
        && enabled
        && matches!(
            visual,
            ButtonVisualState::Hover | ButtonVisualState::Pressed
        )
    {
        let underline_y = text_y + layout.h(4.0).max(2.0);
        draw_rectangle(
            text_x,
            underline_y,
            width,
            layout.h(style.underline.width).max(1.0),
            theme_color(&style.underline.color),
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_drawer_handle(
    rect: Rect,
    label: &str,
    style: &vn_core::theme::ButtonStyle,
    state: ButtonState,
    fonts: &FontRoles,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    use crate::ui_blocks::{button_state_style, button_visual_state};
    let visual = button_visual_state(
        true,
        matches!(state, ButtonState::Hover),
        matches!(state, ButtonState::Pressed),
    );
    let visual_style = button_state_style(style, visual);
    if style.variant != vn_core::theme::ButtonVariant::Text {
        draw_state_style(rect, visual_style, 1.0, layout, bundle, textures);
    }
    let font = style_font(fonts, style.text.font, vn_core::theme::FontRole::Ui);
    let chars: Vec<char> = label.chars().filter(|ch| !ch.is_whitespace()).collect();
    if chars.is_empty() {
        return;
    }
    let mut size = layout.font_size(style.text.size);
    let line_factor = 1.08;
    while size > 6 && chars.len() as f32 * size as f32 * line_factor > rect.h {
        size -= 1;
    }
    let line_h = size as f32 * line_factor;
    let total = chars.len() as f32 * line_h;
    let top = rect.y + (rect.h - total) * 0.5;
    let color = theme_color(crate::ui_blocks::button_text_color(style, visual));
    for (index, ch) in chars.iter().enumerate() {
        let mut buf = [0u8; 4];
        let text: &str = ch.encode_utf8(&mut buf);
        let w = measure_text(text, Some(font), size, 1.0).width;
        draw_text_ex(
            text,
            rect.x + (rect.w - w) * 0.5,
            top + index as f32 * line_h + size as f32,
            TextParams {
                font: Some(font),
                font_size: size,
                color,
                ..Default::default()
            },
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_drawer_quick_bar(
    drawer: &DrawerState,
    enabled: &[bool],
    settings: &Settings,
    skip_mode: bool,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let buttons = quick_buttons(theme);
    let geometry =
        crate::layout::quick_drawer_geometry(theme, layout, buttons.len(), drawer.fraction());
    let (mx, my) = mouse_position_opt().unwrap_or((f32::NAN, f32::NAN));
    let handle_rect = to_mq_rect(geometry.handle);
    let handle_hover = point_in_rect(mx, my, handle_rect);
    let handle_state = if pressed_in(BTN_DRAWER_HANDLE, 0) {
        ButtonState::Pressed
    } else if drawer.open || handle_hover {
        ButtonState::Hover
    } else {
        ButtonState::Normal
    };
    let label = quick_key_label(theme, &theme.quick_bar.drawer.handle.label_key);
    draw_drawer_handle(
        handle_rect,
        &label,
        &theme.quick_bar.drawer.handle.style,
        handle_state,
        fonts,
        layout,
        bundle,
        textures,
    );
    if drawer.fraction() <= 0.001 && !drawer.open {
        return;
    }
    let frame = &theme.quick_bar.drawer.frame;
    draw_panel(
        geometry.panel,
        &frame.background,
        frame.opacity,
        frame.image.as_deref(),
        &frame.slice,
        &frame.border,
        bundle,
        textures,
        layout,
    );
    let mut item_style = theme.quick_bar.button.clone();
    item_style.variant = theme.quick_bar.drawer.item.variant;
    let align = theme.quick_bar.drawer.item.align;
    for (index, button) in buttons.iter().enumerate() {
        let Some(area) = geometry.items.get(index).copied() else {
            break;
        };
        let rect = to_mq_rect(area);
        let is_enabled = enabled.get(index).copied().unwrap_or(true);
        let active = match button.action {
            QuickAction::Skip => skip_mode,
            QuickAction::Auto => settings.auto_advance,
            _ => false,
        };
        let hovered_now = mx.is_finite() && my.is_finite() && point_in_rect(mx, my, rect);
        let focused = drawer.open && drawer.focus == Some(index);
        let state = if is_enabled && (pressed_in(BTN_DRAWER_ITEMS, index) || active) {
            ButtonState::Pressed
        } else if is_enabled && (hovered_now || focused) {
            ButtonState::Hover
        } else {
            ButtonState::Normal
        };
        draw_drawer_item(
            rect,
            quick_action_label(theme, button),
            &item_style,
            state,
            is_enabled,
            align,
            fonts,
            layout,
            bundle,
            textures,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_ingame_quick_bar(
    screen: &StoryScreen,
    hotspots_active: bool,
    drawer: &DrawerState,
    enabled: &[bool],
    settings: &Settings,
    skip_mode: bool,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    let question = question_shown(screen, fonts, theme, layout, settings.text_scale as f64);
    if !quick_bar_shown(theme, screen, hotspots_active, question) {
        return;
    }
    match theme.quick_bar.mode {
        QuickMode::Inline => draw_quick_menu(
            enabled, settings, skip_mode, fonts, theme, layout, bundle, textures, sw, sh,
        ),
        QuickMode::Drawer => draw_drawer_quick_bar(
            drawer, enabled, settings, skip_mode, fonts, theme, layout, bundle, textures,
        ),
        QuickMode::Hidden => {}
    }
}

const SOUND_TITLE: u8 = 1;
const SOUND_MENUS: u8 = 2;
/// Hover target of the Back button under the slots.
const HOVER_BACK: usize = 3000;
const SOUND_QUICK: u8 = 3;
const SOUND_CHOICES: u8 = 4;
const SOUND_DRAWER_HANDLE: u8 = 5;
const SOUND_DRAWER_ITEM: u8 = 6;
/// Tabs and small controls: this plus `Control::index`.
const SOUND_CONTROL_BASE: u8 = 16;

/// The tab or small control under the pointer, from the input section that saw
/// it. Only where that control is drawn.
fn control_for_section(
    menu: &Menu,
    section: u8,
    index: usize,
) -> Option<crate::control_sounds::Control> {
    use crate::control_sounds::Control;
    match (section, menu) {
        (BTN_CLOSE, _) if chrome_drawn(menu) => Some(Control::CloseButton),
        (BTN_SIDE_TAB, _) if chrome_drawn(menu) => Some(Control::SideTab),
        (BTN_TABS, Menu::Settings { .. }) => Some(Control::OptionsTab),
        (screens_ui::BTN_SCREEN_TABS, Menu::Help { .. }) => Some(Control::HelpTab),
        (screens_ui::BTN_SCREEN_TABS, Menu::Extras { .. }) => Some(Control::ExtrasTab),
        (screens_ui::BTN_JUKEBOX_TRANSPORT, Menu::Extras { .. }) => Some(Control::JukeboxTransport),
        (BTN_PAGES, Menu::Save { .. } | Menu::Load { .. })
            if index == PAGE_HIT_PREV || index == PAGE_HIT_NEXT =>
        {
            Some(Control::PageArrow)
        }
        _ => None,
    }
}

fn hover_sound(theme: &Theme, section: u8) -> Option<&str> {
    if let Some(control) = section
        .checked_sub(SOUND_CONTROL_BASE)
        .and_then(crate::control_sounds::Control::from_index)
    {
        return crate::control_sounds::sound(theme, control, crate::control_sounds::Event::Hover);
    }
    let sounds = match section {
        SOUND_TITLE => &theme.title.button.sounds,
        SOUND_MENUS => &theme.menus.button.sounds,
        SOUND_QUICK => &theme.quick_bar.button.sounds,
        SOUND_CHOICES => &theme.choices.button.sounds,
        SOUND_DRAWER_HANDLE => &theme.quick_bar.drawer.handle.style.sounds,
        SOUND_DRAWER_ITEM => &theme.quick_bar.button.sounds,
        _ => return None,
    };
    sounds.hover.as_deref()
}

/// Exactly one sound (or none) for a frame: click on activation, otherwise a
/// hover sound only when the pointer entered a different button. A tab or
/// small control that was activated plays its own click, when the theme lets it.
fn frame_sound<'a>(
    intent: &Intent,
    ui: &Ui,
    theme: &'a Theme,
    activated: bool,
    control: Option<crate::control_sounds::Control>,
    hover: Option<(u8, usize)>,
    last_hover: Option<(u8, usize)>,
) -> Option<&'a str> {
    if let Some(control) = control.filter(|_| theme.menus.control_sounds) {
        return crate::control_sounds::sound(theme, control, crate::control_sounds::Event::Click);
    }
    if !matches!(intent, Intent::None) {
        return activated.then(|| click_sound(intent, ui, theme)).flatten();
    }
    let (section, _) = hover?;
    (hover != last_hover)
        .then(|| hover_sound(theme, section))
        .flatten()
}

/// Whether this frame may carry a click sound. Buttons act when the mouse is
/// released over the button they were pressed on, so the release frame counts,
/// as do the press frame (as before) and a key that activates at once. The
/// sound also needs an action in the same frame, so pressing and holding, or
/// releasing away from the pressed button, stays silent.
fn sound_activation(mouse_pressed: bool, mouse_released: bool, key_activates: bool) -> bool {
    mouse_pressed || mouse_released || key_activates
}

/// One frame of sound state: the sound to play and the hover target to remember.
fn next_hover_state<'a>(
    intent: &Intent,
    ui: &Ui,
    theme: &'a Theme,
    activated: bool,
    control: Option<crate::control_sounds::Control>,
    hover: Option<(u8, usize)>,
    last_hover: Option<(u8, usize)>,
) -> (Option<&'a str>, Option<(u8, usize)>) {
    (
        frame_sound(intent, ui, theme, activated, control, hover, last_hover),
        hover,
    )
}

fn click_sound<'a>(intent: &Intent, ui: &Ui, theme: &'a Theme) -> Option<&'a str> {
    match &ui.menu {
        Some(Menu::Title { .. }) => match intent {
            Intent::NewGame
            | Intent::Continue
            | Intent::Quit
            | Intent::OpenLoad(_)
            | Intent::OpenSettings(_)
            | Intent::OpenHelp(_)
            | Intent::OpenCredits(_)
            | Intent::OpenExtras(_) => theme.title.button.sounds.click.as_deref(),
            _ => None,
        },
        Some(_) => match intent {
            Intent::None | Intent::Advance | Intent::AdjustSetting(..) | Intent::SetSetting(..) => {
                None
            }
            _ => theme.menus.button.sounds.click.as_deref(),
        },
        None => match &ui.story_screen {
            StoryScreen::Choice { .. } if matches!(intent, Intent::Choose(_)) => {
                theme.choices.button.sounds.click.as_deref()
            }
            StoryScreen::Line(_) | StoryScreen::Choice { .. } | StoryScreen::End { .. } => {
                match intent {
                    Intent::OpenBacklog(_)
                    | Intent::OpenSave(_)
                    | Intent::OpenLoad(_)
                    | Intent::OpenSettings(_)
                    | Intent::ToggleSkip
                    | Intent::ToggleSetting(_)
                    | Intent::QuickSave
                    | Intent::QuickLoad => theme.quick_bar.button.sounds.click.as_deref(),
                    _ => None,
                }
            }
            _ => None,
        },
    }
}

#[allow(clippy::too_many_arguments)]
fn hover_target(
    ui: &Ui,
    theme: &Theme,
    layout: &UiLayout,
    fonts: &FontRoles,
    text_scale: f64,
    screens: Option<&vn_core::screens::Screens>,
    quick_enabled: &[bool],
    quick_shown: bool,
    control_hover: Option<(u8, usize)>,
    room: &MenuRoom,
) -> Option<(u8, usize)> {
    if let Some(menu) = &ui.menu {
        // Tabs and small controls count only when the theme lets them sound,
        // so older games keep exactly their hover sounds.
        if theme.menus.control_sounds {
            if let Some((section, index)) = control_hover {
                if let Some(control) = control_for_section(menu, section, index) {
                    return Some((SOUND_CONTROL_BASE + control.index(), index));
                }
            }
        }
        return match menu {
            Menu::Title {
                has_continue,
                has_load,
                ..
            } => {
                let count = title_actions(theme, *has_continue, *has_load, screens).len();
                let rects = title_rects(theme, layout, count, &room.heading);
                hovered(&rects).map(|index| (SOUND_TITLE, index))
            }
            Menu::Pause { .. } => {
                let rects = pause_menu_rects(theme, layout, pause_items(theme, screens).len());
                hovered(&rects).map(|index| (SOUND_MENUS, index))
            }
            Menu::Save {
                slots,
                scroll,
                page,
                auto_slot,
                quick_slot,
                ..
            } => {
                if theme.save_slots.pages.enabled {
                    return page_hover_target(
                        *page,
                        slots,
                        auto_slot.as_ref(),
                        quick_slot.as_ref(),
                        false,
                        theme,
                        layout,
                    )
                    .map(|index| (SOUND_MENUS, index));
                }
                if over_slots_back(theme, layout) {
                    return Some((SOUND_MENUS, HOVER_BACK));
                }
                let items = slot_items(slots, false, theme);
                let rects = slot_rects(theme, layout, items.len(), room);
                hovered(&rects)
                    .filter(|index| {
                        items
                            .get(index + *scroll)
                            .is_some_and(|(_, enabled)| *enabled)
                    })
                    .map(|index| (SOUND_MENUS, index + *scroll))
            }
            Menu::Load {
                slots,
                scroll,
                page,
                auto_slot,
                quick_slot,
                ..
            } => {
                if theme.save_slots.pages.enabled {
                    return page_hover_target(
                        *page,
                        slots,
                        auto_slot.as_ref(),
                        quick_slot.as_ref(),
                        true,
                        theme,
                        layout,
                    )
                    .map(|index| (SOUND_MENUS, index));
                }
                if over_slots_back(theme, layout) {
                    return Some((SOUND_MENUS, HOVER_BACK));
                }
                let items = slot_items(slots, true, theme);
                let rects = slot_rects(theme, layout, items.len(), room);
                hovered(&rects)
                    .filter(|index| {
                        items
                            .get(index + *scroll)
                            .is_some_and(|(_, enabled)| *enabled)
                    })
                    .map(|index| (SOUND_MENUS, index + *scroll))
            }
            Menu::Splash { .. }
            | Menu::Help { .. }
            | Menu::Credits { .. }
            | Menu::Extras { .. } => None,
            Menu::Backlog { .. } => None,
            Menu::Settings { .. } => {
                let rects = settings_rects(theme, layout);
                hovered(&rects).map(|index| (SOUND_MENUS, index))
            }
        };
    }
    if quick_shown {
        match theme.quick_bar.mode {
            QuickMode::Drawer => {
                let buttons = quick_buttons(theme);
                let geometry = crate::layout::quick_drawer_geometry(
                    theme,
                    layout,
                    buttons.len(),
                    ui.drawer.fraction(),
                );
                if ui.drawer.open {
                    if let Some(index) = hovered_enabled(
                        &geometry
                            .items
                            .iter()
                            .map(|area| to_mq_rect(*area))
                            .collect::<Vec<_>>(),
                        quick_enabled,
                    ) {
                        return Some((SOUND_DRAWER_ITEM, index));
                    }
                }
                if let Some((x, y)) = mouse_position_opt() {
                    if crate::layout::drawer_handle_hit(&geometry, x, y) {
                        return Some((SOUND_DRAWER_HANDLE, 0));
                    }
                }
            }
            // `quick_shown`: a line, or a choice with its question.
            QuickMode::Inline
                if matches!(
                    ui.story_screen,
                    StoryScreen::Line(_) | StoryScreen::Choice { .. }
                ) =>
            {
                let rects = quick_menu_rects(fonts, theme, layout);
                if let Some(index) = hovered_enabled(&rects, quick_enabled) {
                    return Some((SOUND_QUICK, index));
                }
            }
            _ => {}
        }
    }
    match &ui.story_screen {
        StoryScreen::Choice {
            options,
            focus,
            question,
            ..
        } => {
            let question = question.as_deref();
            let geometry = choice_geometry(options, question, fonts, theme, layout, text_scale);
            hovered(&geometry.rects)
                .filter(|index| focus.selected() == Some(*index))
                .map(|index| (SOUND_CHOICES, index))
        }
        _ => None,
    }
}

fn draw_status_indicators(
    settings: &Settings,
    skip_mode: bool,
    font: &Font,
    theme: &Theme,
    sw: f32,
) {
    let mut parts: Vec<String> = Vec::new();
    if skip_mode {
        parts.push(format!("{} ▶▶", theme.strings.quick.skip.to_uppercase()));
    }
    if settings.auto_advance {
        parts.push(format!("{} ▶", theme.strings.quick.auto.to_uppercase()));
    }
    if parts.is_empty() {
        return;
    }
    let text = parts.join("   ");
    let size = 20;
    let width = measure_text(&text, Some(font), size, 1.0).width;
    let pad = 12.0;
    let x = sw - width - pad * 2.0 - 16.0;
    draw_rectangle(
        x,
        12.0,
        width + pad * 2.0,
        32.0,
        Color::from_rgba(20, 40, 70, 235),
    );
    draw_text_ex(
        &text,
        x + pad,
        34.0,
        TextParams {
            font: Some(font),
            font_size: size,
            color: Color::from_rgba(180, 220, 255, 255),
            ..Default::default()
        },
    );
}

const BACKLOG_TEXT_SIZE: f64 = 22.0;

fn backlog_text_x(layout: &UiLayout) -> f32 {
    layout.area.x + layout.w(BOX_MARGIN as f64 + 8.0)
}

/// A History entry's text in lines. The right margin equals the left one.
fn backlog_lines(
    line: &BacklogLine,
    fonts: &FontRoles,
    layout: &UiLayout,
) -> Vec<crate::rich_layout::LaidLine> {
    let margin = backlog_text_x(layout) - layout.area.x;
    crate::rich_layout::layout(
        &line.text,
        1.0,
        layout.font_size(BACKLOG_TEXT_SIZE) as f32,
        (layout.area.w - margin * 2.0).max(100.0),
        |ch, glyph, size| {
            let (font, _, _) =
                fonts.resolve_rich(vn_core::theme::FontRole::Dialogue, glyph.bold, glyph.italic);
            let mut buf = [0u8; 4];
            measure_text(ch.encode_utf8(&mut buf), Some(font), size as u16, 1.0).width
        },
    )
    .lines
}

/// Which History entries are where, for input and drawing alike. `scaled`
/// has the player's text scale, `layout` doesn't.
fn backlog_window<'a>(
    backlog: &'a [BacklogLine],
    theme: &Theme,
    fonts: &'a FontRoles,
    layout: &UiLayout,
    scaled: &'a UiLayout,
) -> crate::backlog::Window<impl FnMut(usize) -> Vec<f32> + 'a> {
    let letters = scaled.font_size(BACKLOG_TEXT_SIZE) as f32;
    let line_spacing = match theme.dialogue.mode {
        DialogueMode::Adv => theme.dialogue.adv.text_style.line_spacing,
        _ => theme.dialogue.text.line_spacing,
    };
    let metrics = crate::backlog::Metrics::new(
        layout.area.h * 0.72,
        layout.h(1.0),
        layout.font_size(BACKLOG_TEXT_SIZE) as f32,
        letters,
        layout.h(line_spacing),
    );
    crate::backlog::Window::new(metrics, backlog.len(), move |entry| {
        backlog_lines(&backlog[entry], fonts, scaled)
            .iter()
            .map(|line| {
                let percent = line.glyphs.iter().map(|glyph| glyph.size_percent as f32);
                letters * percent.fold(0.0, f32::max) / 100.0
            })
            .collect()
    })
}

#[allow(clippy::too_many_arguments)]
fn draw_backlog(
    story: &Story,
    scroll: crate::backlog::Position,
    fonts: &FontRoles,
    theme: &Theme,
    plain_layout: &UiLayout,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    draw_menu_backdrop(
        theme,
        theme.menus.background_images.backlog.as_deref(),
        layout,
        bundle,
        textures,
        sw,
        sh,
        theme.menus.background_opacity,
    );
    let line_font = style_font(
        fonts,
        theme.dialogue.text.font,
        vn_core::theme::FontRole::Dialogue,
    );
    draw_menu_text(
        &theme.strings.headings.backlog,
        &theme.menus.heading,
        fonts,
        layout,
        layout.area.y + layout.area.h * 0.1,
    );

    let backlog = story.backlog();
    let mut window = backlog_window(backlog, theme, fonts, plain_layout, layout);
    let line_size = layout.font_size(BACKLOG_TEXT_SIZE);
    let text_x = backlog_text_x(layout);
    let top = layout.area.y + layout.area.h * 0.18;
    for shown in window.shown(scroll) {
        let line = &backlog[shown.entry];
        let y = top + shown.y;
        let (name, color) = match &line.speaker_name {
            Some(name) => (
                name.clone(),
                line.name_color
                    .as_deref()
                    .and_then(parse_hex_color)
                    .unwrap_or(Color::from_rgba(150, 190, 255, 255)),
            ),
            None => (String::new(), WHITE),
        };
        if !name.is_empty() {
            draw_text_ex(
                &name,
                text_x,
                y,
                TextParams {
                    font: Some(line_font),
                    font_size: line_size,
                    color,
                    ..Default::default()
                },
            );
        }
        let laid = backlog_lines(line, fonts, layout);
        let laid = &laid[shown.lines.clone()];
        let baselines = window.baselines(shown.entry, shown.lines);
        for (laid_line, baseline) in laid.iter().zip(baselines) {
            let line_y = y + baseline;
            let mut x = text_x;
            let mut gi = 0usize;
            while gi < laid_line.glyphs.len() {
                let glyph = &laid_line.glyphs[gi];
                if let Some((next, advance)) = try_draw_italic_run(
                    &laid_line.glyphs,
                    gi,
                    line_size as f32,
                    WHITE,
                    vn_core::theme::FontRole::Dialogue,
                    fonts,
                    x,
                    line_y,
                    usize::MAX,
                ) {
                    x += advance;
                    gi = next;
                    continue;
                }
                let size = line_size as f32 * glyph.size_percent as f32 / 100.0;
                let color = glyph.color.as_deref().map(theme_color).unwrap_or(WHITE);
                let (gfont, faux_bold, faux_italic) = fonts.resolve_rich(
                    vn_core::theme::FontRole::Dialogue,
                    glyph.bold,
                    glyph.italic,
                );
                let mut buf = [0u8; 4];
                let text: &str = glyph.ch.encode_utf8(&mut buf);
                draw_rich_glyph(
                    text,
                    gfont,
                    size,
                    color,
                    x,
                    line_y,
                    faux_bold,
                    faux_italic,
                    None,
                    None,
                    1,
                );
                let advance = measure_text(text, Some(gfont), size as u16, 1.0).width;
                if glyph.underline {
                    draw_rectangle(
                        x,
                        line_y + size * 0.12,
                        advance,
                        (size * 0.06).max(1.0),
                        color,
                    );
                }
                if glyph.strike {
                    draw_rectangle(
                        x,
                        line_y - size * 0.32,
                        advance,
                        (size * 0.06).max(1.0),
                        color,
                    );
                }
                x += advance;
                gi += 1;
            }
        }
    }

    draw_menu_text(
        &theme.strings.hints.backlog,
        &theme.menus.hint,
        fonts,
        layout,
        layout.area.y + layout.area.h - layout.h(24.0),
    );
    draw_menu_chrome_front(theme, fonts, layout, bundle, textures);
}

#[allow(clippy::too_many_arguments)]
fn draw_toast(
    message: &str,
    icon: Option<&str>,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
    bundle: &Bundle,
    textures: &mut Textures,
    reduce_motion: bool,
    remaining: f64,
    keep_clear: &[crate::layout::Area],
) {
    use macroquad::shapes::draw_circle;
    let toasts = &theme.toasts;
    let text = clip(message, 80);
    let font = style_font(fonts, Some(toasts.font), vn_core::theme::FontRole::Ui);
    let probe_size = layout.font_size(toasts.size.max(1.0));
    let text_w = measure_text(&text, Some(font), probe_size, 1.0).width;
    let icon_tex = icon.and_then(|path| textures.get(bundle, path));
    let mut geo = crate::layout::toast_layout(
        theme,
        layout,
        text_w,
        icon_tex.is_some(),
        reduce_motion,
        remaining,
    );
    let shift = crate::layout::shift_off(geo.rect, keep_clear, layout.area, layout.h(16.0));
    geo.rect.y += shift;
    geo.text_baseline += shift;
    let rect = geo.rect;
    let background = with_opacity(theme_color(&toasts.background), 235.0 / 255.0);
    let border = toasts.border_width.max(0.0) as f32;
    let radius = toasts.radius.max(0.0) as f32;
    let draw_round = |x: f32, y: f32, w: f32, h: f32, r: f32, color: Color| {
        if r <= 0.0 || w <= 0.0 || h <= 0.0 {
            draw_rectangle(x, y, w, h, color);
            return;
        }
        let r = r.min(w * 0.5).min(h * 0.5);
        draw_rectangle(x + r, y, w - r * 2.0, h, color);
        draw_rectangle(x, y + r, w, h - r * 2.0, color);
        draw_circle(x + r, y + r, r, color);
        draw_circle(x + w - r, y + r, r, color);
        draw_circle(x + r, y + h - r, r, color);
        draw_circle(x + w - r, y + h - r, r, color);
    };
    if border > 0.0 {
        draw_round(
            rect.x,
            rect.y,
            rect.w,
            rect.h,
            radius,
            theme_color(&toasts.border_color),
        );
        draw_round(
            rect.x + border,
            rect.y + border,
            (rect.w - border * 2.0).max(0.0),
            (rect.h - border * 2.0).max(0.0),
            (radius - border).max(0.0),
            background,
        );
    } else {
        draw_round(rect.x, rect.y, rect.w, rect.h, radius, background);
    }
    if let (Some(tex), Some(icon_rect)) = (icon_tex, geo.icon) {
        draw_texture_ex(
            &tex,
            icon_rect.x,
            icon_rect.y,
            WHITE,
            DrawTextureParams {
                dest_size: Some(vec2(icon_rect.w, icon_rect.h)),
                ..Default::default()
            },
        );
    }
    draw_text_ex(
        &text,
        geo.text_x,
        geo.text_baseline,
        TextParams {
            font: Some(font),
            font_size: geo.font_size,
            color: theme_color(&toasts.color),
            ..Default::default()
        },
    );
}

/// The answer buttons for answers of one row each: a frame for the editor when
/// no choice has been measured (`choice_geometry`).
pub(crate) fn choice_rects(theme: &Theme, layout: &UiLayout, count: usize) -> Vec<Rect> {
    crate::choice_stack::fit(&theme.choices, layout, 1.0, count, |_, _| vec![1; count])
        .rects
        .into_iter()
        .map(to_mq_rect)
        .collect()
}

fn hovered(rects: &[Rect]) -> Option<usize> {
    let (x, y) = mouse_position_opt()?;
    rects.iter().position(|rect| point_in_rect(x, y, *rect))
}

const BTN_MAIN: u8 = 0;
const BTN_TABS: u8 = 1;
const BTN_CLOSE: u8 = 2;
const BTN_PAGES: u8 = 3;
const BTN_DRAWER_HANDLE: u8 = 4;
const BTN_DRAWER_ITEMS: u8 = 5;
const BTN_SIDE_TAB: u8 = 6;
/// The quick menu's row: not `BTN_MAIN`, the answers of a choice beside it are.
const BTN_QUICK: u8 = 7;
const PAGE_HIT_PREV: usize = 0;
const PAGE_HIT_NEXT: usize = 1;
const PAGE_HIT_TAB_BASE: usize = 2;
const PAGE_HIT_CARD_BASE: usize = 100;
const PAGE_HIT_BACK: usize = usize::MAX;

thread_local! {
    static PRESSED_BUTTON: std::cell::Cell<Option<(u8, usize)>> = const { std::cell::Cell::new(None) };
}

fn pressed_in(section: u8, index: usize) -> bool {
    !OFF_SCREEN.with(std::cell::Cell::get)
        && is_mouse_button_down(MouseButton::Left)
        && PRESSED_BUTTON.with(|cell| cell.get() == Some((section, index)))
}

fn button_is_pressed(index: usize) -> bool {
    pressed_in(BTN_MAIN, index)
}

fn quick_press_absorbed(mouse_pressed: bool, over_quick_bar: bool) -> bool {
    mouse_pressed && over_quick_bar
}

/// Press starts on a button; activation happens only when the mouse is
/// released over the same enabled button. Moving away cancels the press.
fn clicked_target(section: u8, hovered_now: Option<usize>) -> Option<usize> {
    if let Some(index) = hovered_now {
        crate::control_sounds::note_hover(section, index);
    }
    let owns_target =
        PRESSED_BUTTON.with(|cell| matches!(cell.get(), Some((owner, _)) if owner == section));
    // A section that is neither hovered nor armed must not clear another
    // section's pressed button (e.g. the chrome close probe on the title).
    if hovered_now.is_none() && !owns_target {
        return None;
    }
    let armed_before =
        hovered_now.is_some_and(|i| PRESSED_BUTTON.with(|cell| cell.get() == Some((section, i))));
    let step = crate::ui_blocks::step_button_pointer(
        true,
        hovered_now.is_some(),
        is_mouse_button_down(MouseButton::Left),
        is_mouse_button_pressed(MouseButton::Left),
        is_mouse_button_released(MouseButton::Left),
        armed_before,
    );
    PRESSED_BUTTON.with(|cell| {
        cell.set(if step.armed {
            hovered_now.map(|i| (section, i))
        } else {
            None
        });
    });
    if step.activate {
        hovered_now
    } else {
        None
    }
}

fn clicked_section(rects: &[Rect], section: u8) -> Option<usize> {
    clicked_target(section, hovered(rects))
}

fn hovered_enabled(rects: &[Rect], enabled: &[bool]) -> Option<usize> {
    hovered(rects).filter(|index| enabled.get(*index).copied().unwrap_or(false))
}

/// Like `clicked_section`, but disabled entries never arm, show pressed, or
/// activate; moving onto a disabled entry cancels an armed press.
fn clicked_enabled_section(rects: &[Rect], enabled: &[bool], section: u8) -> Option<usize> {
    let hovered_now = hovered(rects);
    let hovered_enabled = hovered_now.filter(|index| enabled.get(*index).copied().unwrap_or(false));
    if let Some(index) = hovered_enabled {
        crate::control_sounds::note_hover(section, index);
    }
    let owns_target =
        PRESSED_BUTTON.with(|cell| matches!(cell.get(), Some((owner, _)) if owner == section));
    if hovered_now.is_none() && !owns_target {
        return None;
    }
    let armed_before = hovered_enabled
        .is_some_and(|index| PRESSED_BUTTON.with(|cell| cell.get() == Some((section, index))));
    let step = crate::ui_blocks::step_button_pointer(
        hovered_enabled.is_some(),
        hovered_enabled.is_some(),
        is_mouse_button_down(MouseButton::Left),
        is_mouse_button_pressed(MouseButton::Left),
        is_mouse_button_released(MouseButton::Left),
        armed_before,
    );
    PRESSED_BUTTON.with(|cell| {
        cell.set(if step.armed {
            hovered_enabled.map(|index| (section, index))
        } else {
            None
        });
    });
    if step.activate {
        hovered_enabled
    } else {
        None
    }
}

fn clicked(rects: &[Rect]) -> Option<usize> {
    clicked_section(rects, BTN_MAIN)
}

fn point_in_rect(x: f32, y: f32, rect: Rect) -> bool {
    x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

fn mouse_position_opt() -> Option<(f32, f32)> {
    let (x, y) = mouse_position();
    if x.is_finite() && y.is_finite() {
        Some((x, y))
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// Word wrap
// ---------------------------------------------------------------------------

/// Greedy word wrap: breaks at spaces for Latin/Cyrillic and hard-breaks CJK
/// (which has no spaces). macroquad has no built-in wrapping.
fn wrap(text: &str, font: Option<&Font>, size: u16, max_width: f32) -> Vec<String> {
    crate::layout::wrap_with(text, max_width, |trial| {
        measure_text(trial, font, size, 1.0).width
    })
}

fn parse_hex_color(value: &str) -> Option<Color> {
    let hex = value.strip_prefix('#')?;
    let (r, g, b) = match hex.len() {
        6 => (
            u8::from_str_radix(&hex[0..2], 16).ok()?,
            u8::from_str_radix(&hex[2..4], 16).ok()?,
            u8::from_str_radix(&hex[4..6], 16).ok()?,
        ),
        3 => {
            let digit = |i: usize| -> Option<u8> {
                let value = u8::from_str_radix(&hex[i..i + 1], 16).ok()?;
                Some(value * 17)
            };
            (digit(0)?, digit(1)?, digit(2)?)
        }
        _ => return None,
    };
    Some(Color::from_rgba(r, g, b, 255))
}

fn clip_to_width(text: &str, font: &Font, size: u16, max_width: f32) -> String {
    crate::slot_list::cut_to_width(text, max_width, |text| {
        measure_text(text, Some(font), size, 1.0).width
    })
}

/// [`clip`] for the words of a save slot: nothing hangs before the "…".
fn clip_words(text: &str, max_chars: usize) -> String {
    crate::slot_list::tidy_cut(clip(text, max_chars), text)
}

/// The line a save slot shows, before it is cut to its width.
fn slot_line(slot: &SaveSlot) -> String {
    let line = crate::display_text(slot.line_preview.as_deref().unwrap_or(""));
    clip_words(&line, 80)
}

fn clip(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let mut clipped: String = text.chars().take(max_chars.saturating_sub(1)).collect();
    clipped.push('…');
    clipped
}

// ---------------------------------------------------------------------------
// Assets: textures and audio
// ---------------------------------------------------------------------------

/// Per-run texture cache. Textures are kept for the whole session and never
/// deleted explicitly: macroquad defers deletion to its per-frame GC, and the
/// web browser destroys the GL context on unload. (Some Chromium builds log
/// "glBindTexture ... already deleted texture ID" from that teardown; see
/// `vn-player/web/README.md` — it is not app-side.)
#[derive(Clone, Copy, PartialEq, Eq)]
enum AnimPhase {
    Running,
    Settled,
    Still,
}

pub(crate) struct Textures {
    cache: HashMap<String, Option<Texture2D>>,
    /// Opaque-pixel bounds keyed by texture content hash (or animation+atlas
    /// content hashes). Filled lazily only for editor visual queries; exports
    /// never pay for the pixel scan.
    #[cfg_attr(not(any(target_arch = "wasm32", test)), allow(dead_code))]
    opaque_cache: std::cell::RefCell<HashMap<String, Option<crate::layout::OpaqueBounds>>>,
    anim_manifest: Option<AnimationsManifest>,
    anim_checked: bool,
    atlases: HashMap<String, Option<Texture2D>>,
    atlas_lru: LruIndex,
    atlas_queue: AtlasQueue,
}

impl Textures {
    fn new() -> Self {
        Textures {
            cache: HashMap::new(),
            opaque_cache: std::cell::RefCell::new(HashMap::new()),
            anim_manifest: None,
            anim_checked: false,
            atlases: HashMap::new(),
            atlas_lru: LruIndex::new(ATLAS_BUDGET_BYTES),
            atlas_queue: AtlasQueue::default(),
        }
    }

    fn animations(&mut self, bundle: &Bundle) -> Option<&AnimationsManifest> {
        if !self.anim_checked {
            self.anim_checked = true;
            match bundle.asset("animations.json") {
                Ok(Some(bytes)) => match parse_manifest(&bytes) {
                    Ok(manifest) => self.anim_manifest = Some(manifest),
                    Err(error) => eprintln!("{error}"),
                },
                Ok(None) => {}
                Err(error) => eprintln!("could not read animations.json: {error}"),
            }
        }
        self.anim_manifest.as_ref()
    }

    fn animation(&mut self, bundle: &Bundle, path: &str) -> Option<crate::animation::AnimationDef> {
        self.animations(bundle)
            .and_then(|manifest| manifest.animations.get(path).cloned())
    }

    fn load_atlas_now(&mut self, bundle: &Bundle, atlas: &str) -> Option<Texture2D> {
        if let Some(existing) = self.atlases.get(atlas).cloned() {
            if let Some(texture) = &existing {
                let bytes = texture.width() as usize * texture.height() as usize * 4;
                for evicted in self.atlas_lru.touch(atlas, bytes) {
                    if evicted != atlas {
                        self.atlases.remove(&evicted);
                    }
                }
            }
            return existing;
        }
        let loaded = match bundle.asset(atlas) {
            Ok(Some(bytes)) => match Image::from_file_with_format(&bytes, Some(ImageFormat::Png)) {
                Ok(image) => {
                    let texture = Texture2D::from_image(&image);
                    texture.set_filter(FilterMode::Linear);
                    Some(texture)
                }
                Err(error) => {
                    eprintln!("could not decode animation atlas `{atlas}`: {error}");
                    None
                }
            },
            Ok(None) => None,
            Err(error) => {
                eprintln!("could not read animation atlas `{atlas}`: {error}");
                None
            }
        };
        if let Some(texture) = &loaded {
            let bytes = texture.width() as usize * texture.height() as usize * 4;
            for evicted in self.atlas_lru.touch(atlas, bytes) {
                if evicted != atlas {
                    self.atlases.remove(&evicted);
                }
            }
        }
        self.atlases.insert(atlas.to_string(), loaded.clone());
        loaded
    }

    /// Return a resident atlas (refreshing LRU on every hit). A miss is queued
    /// for `decode_pending_atlas` on the next frame and returns None now.
    fn ensure_atlas(&mut self, bundle: &Bundle, atlas: &str) -> Option<Texture2D> {
        if let Some(existing) = self.atlases.get(atlas).cloned() {
            if let Some(texture) = &existing {
                let bytes = texture.width() as usize * texture.height() as usize * 4;
                for evicted in self.atlas_lru.touch(atlas, bytes) {
                    if evicted != atlas {
                        self.atlases.remove(&evicted);
                    }
                }
            }
            return existing;
        }
        self.atlas_queue.request(atlas);
        let _ = bundle;
        None
    }

    /// Animated pictures wait for their turn to be decoded, one per frame.
    #[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
    fn atlases_waiting(&self) -> bool {
        !self.atlas_queue.is_empty()
    }

    /// Decode at most one queued atlas per frame.
    fn decode_pending_atlas(&mut self, bundle: &Bundle) {
        if let Some(atlas) = self.atlas_queue.next() {
            if !self.atlases.contains_key(&atlas) {
                self.load_atlas_now(bundle, &atlas);
            }
        }
    }

    /// Lazily compute and cache opaque bounds for a static image or animation
    /// (union over frames). Only called for editor visual queries: the pixel
    /// scan/atlas decode is skipped completely in exported games.
    #[cfg_attr(not(any(target_arch = "wasm32", test)), allow(dead_code))]
    fn opaque_bounds_when(
        &self,
        bundle: &Bundle,
        path: &str,
        enabled: bool,
    ) -> Option<crate::layout::OpaqueBounds> {
        if !enabled {
            return None;
        }
        let animation = self
            .anim_manifest
            .as_ref()
            .and_then(|manifest| manifest.animations.get(path));
        let key = if let Some(def) = animation {
            let anim_hash = bundle.entry_hash(path)?;
            let atlas_hash = bundle.entry_hash(&def.atlas)?;
            format!("anim:{anim_hash}:{atlas_hash}")
        } else {
            bundle.entry_hash(path)?.to_string()
        };
        if let Some(cached) = self.opaque_cache.borrow().get(&key) {
            return *cached;
        }
        let bounds = if let Some(def) = animation {
            match bundle.asset(&def.atlas) {
                Ok(Some(bytes)) => match Image::from_file_with_format(&bytes, None) {
                    Ok(image) => crate::sprite_bounds::animation_opaque_bounds(
                        &image.bytes,
                        image.width as u32,
                        image.height as u32,
                        &def.frames,
                    ),
                    Err(_) => None,
                },
                _ => None,
            }
        } else {
            match bundle.asset(path) {
                Ok(Some(bytes)) => match Image::from_file_with_format(&bytes, None) {
                    Ok(image) => crate::sprite_bounds::image_opaque_bounds(
                        &image.bytes,
                        image.width as u32,
                        image.height as u32,
                    ),
                    Err(_) => None,
                },
                _ => None,
            }
        };
        self.opaque_cache.borrow_mut().insert(key, bounds);
        bounds
    }

    /// Cached opaque bounds for `visual_query`; disabled (and never computed)
    /// unless the editor visual-edit channel is explicitly enabled.
    #[cfg_attr(not(any(target_arch = "wasm32", test)), allow(dead_code))]
    pub(crate) fn opaque_bounds(
        &self,
        bundle: &Bundle,
        path: &str,
    ) -> Option<crate::layout::OpaqueBounds> {
        self.opaque_bounds_when(bundle, path, crate::preview::visual_edit_enabled())
    }

    /// Size an image is laid out with: the frame size of an animation, else the
    /// picture's own size.
    #[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
    fn logical_dims(&self, bundle: &Bundle, path: &str) -> Option<(f32, f32)> {
        if let Some(def) = self
            .anim_manifest
            .as_ref()
            .and_then(|manifest| manifest.animations.get(path))
        {
            let (w, h) = def.logical_dimensions();
            return Some((w as f32, h as f32));
        }
        let bytes = bundle.asset(path).ok().flatten()?;
        crate::visual_query::image_dimensions(&bytes)
    }

    #[cfg(test)]
    fn opaque_cache_len(&self) -> usize {
        self.opaque_cache.borrow().len()
    }

    fn preload_animation(&mut self, bundle: &Bundle, path: &str) {
        if let Some(def) = self.animation(bundle, path) {
            let _ = self.load_atlas_now(bundle, &def.atlas);
        }
    }

    fn get(&mut self, bundle: &Bundle, path: &str) -> Option<Texture2D> {
        if let Some(cached) = self.cache.get(path) {
            return cached.clone();
        }
        let loaded = match bundle.asset(path) {
            Ok(Some(bytes)) => match Image::from_file_with_format(&bytes, None) {
                Ok(image) => {
                    let texture = Texture2D::from_image(&image);
                    // UI art is scaled in fit/stretch modes; nearest would
                    // produce the stepped edges the owner saw.
                    texture.set_filter(FilterMode::Linear);
                    Some(texture)
                }
                Err(error) => {
                    eprintln!("could not decode image `{path}`: {error}");
                    crate::preview::report_warning(
                        "missing_asset.runtime_image_failed",
                        Some(path),
                        &format!("could not decode image `{path}`: {error}"),
                    );
                    None
                }
            },
            Ok(None) => {
                eprintln!("missing image `{path}` in the game bundle");
                crate::preview::report_warning(
                    "missing_asset.runtime_image_failed",
                    Some(path),
                    &format!("missing image `{path}` in the game bundle"),
                );
                None
            }
            Err(error) => {
                eprintln!("could not read image `{path}` from the game bundle: {error}");
                crate::preview::report_warning(
                    "missing_asset.runtime_image_failed",
                    Some(path),
                    &format!("could not read image `{path}` from the game bundle: {error}"),
                );
                None
            }
        };
        self.cache.insert(path.to_string(), loaded.clone());
        loaded
    }
}

fn jukebox_log(message: &str) {
    #[cfg(not(target_arch = "wasm32"))]
    eprintln!("{message}");
    #[cfg(target_arch = "wasm32")]
    let _ = message;
}

struct Audio {
    sounds: HashMap<String, Sound>,
    wanted_music: Option<(String, bool)>,
    playing_music: Option<Sound>,
    playing_jukebox: Option<Sound>,
    jukebox_wanted: Option<(String, bool, f32)>,
    jukebox_session: JukeboxMusicSession,
    unlocked: bool,
}

impl Audio {
    fn new(sounds: HashMap<String, Sound>) -> Self {
        Audio {
            sounds,
            wanted_music: None,
            playing_music: None,
            playing_jukebox: None,
            jukebox_wanted: None,
            jukebox_session: JukeboxMusicSession::new(),
            unlocked: !cfg!(target_arch = "wasm32"),
        }
    }

    fn unlock(&mut self, volume: f32) {
        if !self.unlocked {
            self.unlocked = true;
            if let Some((asset, looping, wanted_volume)) = self.jukebox_wanted.take() {
                let _ = wanted_volume;
                self.start_jukebox_sound(&asset, looping, volume);
                jukebox_log(&format!(
                    "jukebox: started `{asset}` loop={looping} after audio unlock"
                ));
            } else {
                self.start_wanted_music(volume);
            }
        }
    }

    fn set_music(&mut self, asset: Option<&str>, looping: bool, volume: f32) {
        if let Some(sound) = self.playing_music.take() {
            stop_sound(&sound);
        }
        self.wanted_music = asset.map(|path| (path.to_string(), looping));
        self.start_wanted_music(volume);
    }

    fn stop_music(&mut self) {
        if let Some(sound) = self.playing_music.take() {
            stop_sound(&sound);
        }
        self.wanted_music = None;
    }

    fn set_music_volume(&mut self, volume: f32) {
        if let Some(sound) = &self.playing_music {
            set_sound_volume(sound, volume);
        }
        if let Some(sound) = &self.playing_jukebox {
            set_sound_volume(sound, volume);
        }
        if let Some((_, _, wanted_volume)) = &mut self.jukebox_wanted {
            *wanted_volume = volume;
        }
    }

    /// Remember the title/in-game music and stop its output for the jukebox.
    /// macroquad's `Sound` has no pause/seek (its stop/volume act on every
    /// playback of an asset), so the snapshot keeps asset + loop and restores
    /// it from the start when leaving; track switches never overwrite it.
    fn enter_jukebox(&mut self) {
        if self.jukebox_session.is_active() {
            return;
        }
        let snapshot = self
            .wanted_music
            .as_ref()
            .map(|(asset, looping)| MusicSnapshot {
                asset: asset.clone(),
                looping: *looping,
            });
        let label = snapshot
            .as_ref()
            .map(|music| format!("`{}` loop={}", music.asset, music.looping))
            .unwrap_or_else(|| "silence".to_string());
        self.jukebox_session.enter(snapshot);
        if let Some(sound) = self.playing_music.take() {
            stop_sound(&sound);
        }
        self.wanted_music = None;
        jukebox_log(&format!("jukebox: suspended background music ({label})"));
    }

    fn start_jukebox_sound(&mut self, asset: &str, looping: bool, volume: f32) -> bool {
        if let Some(old) = self.playing_jukebox.take() {
            stop_sound(&old);
        }
        match self.sounds.get(asset) {
            Some(sound) => {
                play_sound(
                    sound,
                    PlaySoundParams {
                        looped: looping,
                        volume,
                    },
                );
                self.playing_jukebox = Some(sound.clone());
                true
            }
            None => {
                eprintln!("cannot play jukebox track `{asset}`: unsupported or failed to load");
                false
            }
        }
    }

    fn play_jukebox(&mut self, asset: &str, looping: bool, volume: f32) {
        self.enter_jukebox();
        if !self.unlocked {
            self.jukebox_wanted = Some((asset.to_string(), looping, volume));
            jukebox_log(&format!(
                "jukebox: waiting for the first click to play `{asset}` loop={looping}"
            ));
            return;
        }
        self.jukebox_wanted = None;
        let started = self.start_jukebox_sound(asset, looping, volume);
        if started {
            jukebox_log(&format!("jukebox: playing `{asset}` loop={looping}"));
        }
    }

    fn stop_jukebox(&mut self) {
        self.jukebox_wanted = None;
        if let Some(sound) = self.playing_jukebox.take() {
            stop_sound(&sound);
            jukebox_log("jukebox: stopped");
        }
    }

    /// Stop the jukebox and restore the saved title/in-game music (or silence).
    fn leave_jukebox(&mut self, volume: f32) {
        self.stop_jukebox();
        let Some(saved) = self.jukebox_session.leave() else {
            return;
        };
        match saved {
            Some(music) => {
                self.set_music(Some(&music.asset), music.looping, volume);
                jukebox_log(&format!(
                    "jukebox: restored background music `{}` loop={}",
                    music.asset, music.looping
                ));
            }
            None => {
                self.wanted_music = None;
                if let Some(sound) = self.playing_music.take() {
                    stop_sound(&sound);
                }
                jukebox_log("jukebox: restored silence (no background music)");
            }
        }
    }

    fn start_wanted_music(&mut self, volume: f32) {
        if !self.unlocked || self.playing_music.is_some() {
            return;
        }
        let Some((path, looping)) = self.wanted_music.clone() else {
            return;
        };
        match self.sounds.get(&path) {
            Some(sound) => {
                play_sound(
                    sound,
                    PlaySoundParams {
                        looped: looping,
                        volume,
                    },
                );
                self.playing_music = Some(sound.clone());
            }
            None => {
                eprintln!("cannot play music `{path}`: unsupported or failed to load");
            }
        }
    }

    fn play_effect(&mut self, asset: &str, volume: f32) {
        match self.sounds.get(asset) {
            Some(sound) => play_sound(
                sound,
                PlaySoundParams {
                    looped: false,
                    volume,
                },
            ),
            None => {
                eprintln!("cannot play sound `{asset}`: unsupported or failed to load");
            }
        }
    }
}

/// Per-file cap for one audio load. A browser whose `decodeAudioData` never
/// settles must not hold the first frame forever.
const AUDIO_LOAD_TIMEOUT: f64 = 3.0;
/// Total time spent on audio before the story starts; later files are skipped.
const AUDIO_LOAD_BUDGET: f64 = 6.0;

/// The warning shown in the editor preview when some sounds could not load.
/// `None` when everything loaded.
fn audio_warning(failed: &[String]) -> Option<String> {
    if failed.is_empty() {
        return None;
    }
    let _ = failed;
    Some(crate::player_text::audio_unavailable().to_string())
}

/// What to do with the next audio file given the remaining budget.
#[derive(Debug, PartialEq)]
enum AudioAttempt {
    /// Load with this timeout (never longer than `AUDIO_LOAD_TIMEOUT`).
    Load(f64),
    /// The overall budget is spent; skip this and later files.
    BudgetExhausted,
}

fn audio_attempt(deadline: f64, now: f64) -> AudioAttempt {
    let remaining = deadline - now;
    if remaining <= 0.0 {
        AudioAttempt::BudgetExhausted
    } else {
        AudioAttempt::Load(remaining.min(AUDIO_LOAD_TIMEOUT))
    }
}

/// Classify one load attempt: `None` = the sound is usable; `Some(reason)` =
/// it must be skipped. A decode error leaves the result `Ok` but increments the
/// browser failure counter, so both signals are required.
fn audio_failed(
    result: Result<(), &str>,
    failures_before: u32,
    failures_after: u32,
) -> Option<String> {
    match result {
        Ok(()) if failures_after > failures_before => {
            Some("the system decoder rejected it".to_string())
        }
        Ok(()) => None,
        Err(error) => Some(error.to_string()),
    }
}

/// Await `load_sound_from_bytes`, but give up after `timeout` seconds. On the
/// web quad-snd waits for a callback that never comes on a decode error; the
/// console.warn/error patch marks such buffers loaded, and this timeout covers
/// a decoder that hangs without calling back at all.
async fn load_sound_with_timeout(bytes: &[u8], timeout: f64) -> Result<Sound, String> {
    use std::future::Future;
    use std::task::{Context, Poll};

    let mut loading = Box::pin(load_sound_from_bytes(bytes));
    let deadline = get_time() + timeout.max(0.0);
    let mut context = Context::from_waker(std::task::Waker::noop());
    loop {
        match loading.as_mut().poll(&mut context) {
            Poll::Ready(result) => return result.map_err(|error| error.to_string()),
            Poll::Pending => {
                if get_time() >= deadline {
                    return Err(format!("timed out after {timeout:.1}s"));
                }
                next_frame().await;
            }
        }
    }
}

async fn load_audio(bundle: &Bundle) -> HashMap<String, Sound> {
    let mut sounds = HashMap::new();
    if !crate::preview::audio_enabled() {
        eprintln!("preview audio disabled: no system audio output; continuing muted");
        return sounds;
    }
    let paths: Vec<String> = bundle
        .paths()
        .filter(|path| crate::audio::extension(path).is_some())
        .map(str::to_string)
        .collect();

    let deadline = get_time() + AUDIO_LOAD_BUDGET;
    let mut failed: Vec<String> = Vec::new();
    for (index, path) in paths.iter().enumerate() {
        if !is_supported(path) {
            eprintln!("unsupported audio format `{path}`: this platform cannot play it");
            continue;
        }
        let bytes = match bundle.asset(path) {
            Ok(Some(bytes)) => bytes,
            Ok(None) => continue,
            Err(error) => {
                eprintln!("could not read audio `{path}`: {error}");
                failed.push(path.clone());
                continue;
            }
        };
        #[cfg(not(target_arch = "wasm32"))]
        if let Err(reason) = crate::audio_probe::probe(path, &bytes) {
            eprintln!("could not load audio `{path}`: {reason}");
            failed.push(path.clone());
            continue;
        }
        let timeout = match audio_attempt(deadline, get_time()) {
            AudioAttempt::Load(timeout) => timeout,
            AudioAttempt::BudgetExhausted => {
                eprintln!("audio loading budget exhausted; skipping `{path}` and later files");
                failed.extend(paths[index..].iter().cloned());
                break;
            }
        };
        let before = crate::preview::audio_failures();
        let result = load_sound_with_timeout(&bytes, timeout).await;
        let failure = audio_failed(
            result.as_ref().map(|_| ()).map_err(|error| error.as_str()),
            before,
            crate::preview::audio_failures(),
        );
        match (result, failure) {
            (Ok(sound), None) => {
                sounds.insert(path.clone(), sound);
            }
            (_, Some(reason)) => {
                eprintln!("could not load audio `{path}`: {reason}");
                failed.push(path.clone());
            }
            (Err(_), None) => unreachable!("a failed load always has a reason"),
        }
    }
    if let Some(message) = audio_warning(&failed) {
        eprintln!("{message}");
        crate::preview::report_audio_warning(&message, failed.first().map(String::as_str));
    }
    sounds
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::{Position, PositionPreset};

    #[test]
    fn a_played_still_takes_zone_clicks_and_nothing_of_the_game() {
        assert_eq!(
            still_play_intent(Intent::HotspotAct(2)),
            Intent::HotspotAct(2)
        );
        for intent in [
            Intent::OpenPause,
            Intent::QuickSave,
            Intent::QuickLoad,
            Intent::Rollback,
            Intent::RollbackForward,
            Intent::OpenSave(Back::Game),
            Intent::Advance,
        ] {
            assert_eq!(still_play_intent(intent), Intent::None);
        }
    }

    #[test]
    fn quick_menu_tooltips_come_from_the_theme() {
        let mut theme = Theme::default();
        assert_eq!(
            quick_tooltip(&theme, QuickAction::Quicksave),
            "Quick save (F5)"
        );
        assert_eq!(
            quick_tooltip(&theme, QuickAction::Skip),
            "Skip read text (hold Ctrl)"
        );

        theme.strings = vn_core::starter::starter_strings("ru");
        assert_eq!(
            quick_tooltip(&theme, QuickAction::Quicksave),
            "Быстрое сохранение (F5)"
        );
        assert_eq!(
            quick_tooltip(&theme, QuickAction::Skip),
            "Пропустить прочитанное (удерживайте Ctrl)"
        );
        theme.strings.quick.hint_tooltip = "Где искать?".into();
        assert_eq!(quick_tooltip(&theme, QuickAction::Hint), "Где искать?");
    }

    #[test]
    fn a_long_quick_tooltip_stays_inside_the_screen() {
        let (screen, text) = (1280.0, 420.0);
        let inside = |x: f32| x >= 8.0 && x + text + 16.0 <= screen - 8.0;
        // The rightmost button: the box moves left instead of leaving the screen.
        let right = quick_tooltip_x(screen - 30.0, text, screen);
        assert!(inside(right), "{right}");
        assert_eq!(right + text + 16.0, screen - 8.0);
        // The leftmost button: it stops 8 px from the left edge.
        assert_eq!(quick_tooltip_x(20.0, text, screen), 8.0);
        // In the middle it is centred over the button.
        let middle = quick_tooltip_x(640.0, text, screen);
        assert_eq!(middle + (text + 16.0) / 2.0, 640.0);
    }

    #[test]
    fn missing_audio_keeps_the_game_running() {
        assert_eq!(audio_warning(&[]), None);
        let warning = audio_warning(&["assets/audio/theme.ogg".to_string()]).unwrap();
        assert!(warning.contains("continues without sound"));
        assert!(!warning.contains("assets/audio/theme.ogg"));

        // The audio store simply has no entry; music/effects then log and the
        // story keeps going instead of panicking.
        let mut audio = Audio::new(HashMap::new());
        audio.unlocked = true;
        audio.set_music(Some("assets/audio/theme.ogg"), true, 1.0);
        audio.play_effect("assets/audio/chime.ogg", 1.0);
        audio.set_music_volume(0.5);
    }

    #[test]
    fn audio_attempts_respect_the_budget_and_timeout() {
        assert_eq!(audio_attempt(10.0, 9.0), AudioAttempt::Load(1.0));
        assert_eq!(
            audio_attempt(10.0, 1.0),
            AudioAttempt::Load(AUDIO_LOAD_TIMEOUT)
        );
        assert_eq!(audio_attempt(10.0, 10.0), AudioAttempt::BudgetExhausted);
        assert_eq!(audio_attempt(10.0, 11.0), AudioAttempt::BudgetExhausted);
    }

    #[test]
    fn audio_load_failures_are_classified() {
        assert_eq!(audio_failed(Ok(()), 0, 0), None);
        assert!(audio_failed(Ok(()), 0, 1)
            .unwrap()
            .contains("decoder rejected"));
        assert_eq!(
            audio_failed(Err("timed out after 3.0s"), 0, 0).as_deref(),
            Some("timed out after 3.0s")
        );
    }

    #[test]
    fn restored_state_keeps_its_draw_order() {
        use vn_core::story::{SpriteState, VisualState};
        use vn_core::{Position, PositionPreset};

        // A saved state carries the draw order back-to-front; the player draws
        // exactly that order (Anna shown last is on top).
        let mut visual = VisualState::default();
        for id in ["mira", "anna"] {
            visual.show_sprite(
                id,
                SpriteState {
                    expression: "neutral".into(),
                    position: Position::Preset(PositionPreset::Center),
                    scale: 1.0,
                    asset: None,
                },
            );
        }

        let order: Vec<&str> = visual
            .sprites_in_draw_order()
            .into_iter()
            .map(|(id, _)| id)
            .collect();
        assert_eq!(order, ["mira", "anna"]);
    }

    #[test]
    fn disabled_toggle_row_shows_the_theme_hint_text() {
        let mut theme = Theme::default();
        assert_eq!(
            toggle_row_hint(&theme, 11, false).as_deref(),
            Some("Use F11 / browser fullscreen")
        );
        assert_eq!(toggle_row_hint(&theme, 11, true), None);
        assert_eq!(toggle_row_hint(&theme, 3, false), None);
        theme.strings.settings.fullscreen_web_hint = "Browser F11".into();
        assert_eq!(
            toggle_row_hint(&theme, 11, false).as_deref(),
            Some("Browser F11")
        );
    }

    #[test]
    fn toggle_hint_layout_reserves_space_between_long_label_and_narrow_switch() {
        // Plenty of room: hint keeps its natural width, right-aligned to switch.
        let wide = toggle_hint_layout(70.0, 100.0, 600.0, 150.0, 12.0, 12.0).unwrap();
        assert_eq!(wide.max_width, 406.0);
        assert_eq!(wide.x, 438.0);
        assert_eq!(wide.x + 150.0, 600.0 - 12.0);
        // Long label + narrow row: available width shrinks, hint starts after label.
        let narrow = toggle_hint_layout(70.0, 300.0, 400.0, 150.0, 12.0, 12.0).unwrap();
        assert_eq!(narrow.max_width, 6.0);
        assert_eq!(narrow.x, 382.0);
        assert!(narrow.x >= 70.0 + 300.0 + 12.0);
        assert!(narrow.x + narrow.max_width <= 400.0 - 12.0);
        // No room at all: the hint is omitted instead of overlapping the label.
        assert_eq!(
            toggle_hint_layout(70.0, 320.0, 400.0, 150.0, 12.0, 12.0),
            None
        );
        assert_eq!(
            toggle_hint_layout(70.0, 400.0, 400.0, 150.0, 12.0, 12.0),
            None
        );
    }

    #[test]
    fn adjust_and_toggle_settings() {
        let mut settings = Settings::default();
        adjust_setting(&mut settings, 0, 1);
        assert_eq!(settings.text_speed, 45.0);
        adjust_setting(&mut settings, 4, -1);
        assert!((settings.music_volume - 0.75).abs() < 1e-6);
        toggle_setting(&mut settings, 1);
        assert!(settings.auto_advance);
        toggle_setting(&mut settings, 3);
        assert!(settings.skip_unread);
        toggle_setting(&mut settings, 8);
        assert!(settings.mute_all);
        toggle_setting(&mut settings, 9);
        assert!(settings.reduce_motion);
        adjust_setting(&mut settings, 6, -1);
        assert!((settings.master_volume - 0.95).abs() < 1e-6);
        adjust_setting(&mut settings, 7, -1);
        assert!((settings.voice_volume - 0.95).abs() < 1e-6);
        let strings = vn_core::theme::SettingsStrings::default();
        assert_eq!(setting_value_text(&settings, 6, &strings), "95%");
        assert_eq!(setting_value_text(&settings, 7, &strings), "95%");
    }

    #[test]
    fn audio_bus_gains_use_master_bus_and_mute_all() {
        let mut settings = Settings {
            master_volume: 0.5,
            music_volume: 0.8,
            sound_volume: 0.6,
            voice_volume: 0.4,
            ..Default::default()
        };
        assert!((music_gain(&settings) - 0.4).abs() < 1e-6);
        assert!((sound_gain(&settings) - 0.3).abs() < 1e-6);
        assert!((voice_gain(&settings) - 0.2).abs() < 1e-6);
        settings.mute_all = true;
        assert_eq!(music_gain(&settings), 0.0);
        assert_eq!(sound_gain(&settings), 0.0);
        assert_eq!(voice_gain(&settings), 0.0);
    }

    #[test]
    fn caption_frame_modes_place_image_in_caption_rect() {
        use vn_core::theme::CaptionFrameMode;
        let rect = Area {
            x: 10.0,
            y: 20.0,
            w: 200.0,
            h: 100.0,
        };
        assert_eq!(
            caption_frame_rect(rect, 400.0, 100.0, CaptionFrameMode::NineSlice),
            rect
        );
        assert_eq!(
            caption_frame_rect(rect, 400.0, 100.0, CaptionFrameMode::Stretch),
            rect
        );
        // Wide image contains to the rect width and is vertically centred.
        let wide = caption_frame_rect(rect, 400.0, 100.0, CaptionFrameMode::Fit);
        assert_eq!((wide.x, wide.y, wide.w, wide.h), (10.0, 45.0, 200.0, 50.0));
        // Tall image contains to the rect height and is horizontally centred.
        let tall = caption_frame_rect(rect, 100.0, 400.0, CaptionFrameMode::Fit);
        assert_eq!((tall.x, tall.y, tall.w, tall.h), (97.5, 20.0, 25.0, 100.0));
        // Degenerate textures leave the rect unchanged.
        assert_eq!(
            caption_frame_rect(rect, 0.0, 100.0, CaptionFrameMode::Fit),
            rect
        );
    }

    #[test]
    fn loaded_text_speed_between_200_and_instant_snaps_to_slider_step() {
        assert_eq!(normalize_loaded_text_speed(100.0), 100.0);
        assert_eq!(normalize_loaded_text_speed(200.0), 200.0);
        assert_eq!(normalize_loaded_text_speed(500.0), 200.0);
        assert_eq!(normalize_loaded_text_speed(599.0), 200.0);
        assert_eq!(normalize_loaded_text_speed(600.0), Settings::TEXT_SPEED_MAX);
        assert_eq!(normalize_loaded_text_speed(700.0), Settings::TEXT_SPEED_MAX);
        assert_eq!(
            normalize_loaded_text_speed(1000.0),
            Settings::TEXT_SPEED_MAX
        );
        let strings = vn_core::theme::SettingsStrings::default();
        let snapped_500 = Settings {
            text_speed: normalize_loaded_text_speed(500.0),
            ..Default::default()
        };
        assert_eq!(setting_value(&snapped_500, 0), 200.0);
        assert_eq!(setting_value_text(&snapped_500, 0, &strings), "200 chars/s");
        assert!(!text_speed_is_instant(&snapped_500));
        let snapped_700 = Settings {
            text_speed: normalize_loaded_text_speed(700.0),
            ..Default::default()
        };
        assert!(text_speed_is_instant(&snapped_700));
        assert_eq!(setting_value_text(&snapped_700, 0, &strings), "Instant");
    }

    #[test]
    fn slider_maps_pixels_to_values_and_clamps() {
        let spec = SliderSpec {
            min: 0.0,
            max: 1.0,
            step: 0.05,
        };
        let track = Rect {
            x: 100.0,
            y: 0.0,
            w: 200.0,
            h: 8.0,
        };
        // Left/right ends map to min/max; clicks outside the track clamp.
        assert_eq!(spec.value_at_x(100.0, track), 0.0);
        assert_eq!(spec.value_at_x(300.0, track), 1.0);
        assert_eq!(spec.value_at_x(20.0, track), 0.0);
        assert_eq!(spec.value_at_x(900.0, track), 1.0);
        assert!((spec.value_at_x(200.0, track) - 0.5).abs() < 1e-4);

        // The text-speed slider has normal 10..200 cps plus a separate
        // Instant step at 205.
        let text = setting_spec(0).expect("text speed is a slider");
        assert_eq!(text.max, 205.0);
        assert_eq!(text.value_at_fraction(1.0), 205.0);
        assert_eq!(text.value_at_fraction(0.0), 10.0);
        let old_max_fraction = (200.0 - text.min) / (text.max - text.min);
        assert_eq!(text.value_at_fraction(old_max_fraction), 200.0);
    }

    #[test]
    fn slider_wheel_steps_and_clamps() {
        let mut settings = Settings::default();
        adjust_setting(&mut settings, 4, -1);
        assert!((settings.music_volume - 0.75).abs() < 1e-5);
        for _ in 0..100 {
            adjust_setting(&mut settings, 4, -1);
        }
        assert_eq!(settings.music_volume, 0.0);
        for _ in 0..100 {
            adjust_setting(&mut settings, 4, 1);
        }
        assert_eq!(settings.music_volume, 1.0);

        let mut settings = Settings {
            text_speed: 10.0,
            ..Default::default()
        };
        adjust_setting(&mut settings, 0, -1);
        assert_eq!(settings.text_speed, 10.0);
        settings.text_speed = 195.0;
        adjust_setting(&mut settings, 0, 1);
        assert_eq!(settings.text_speed, 200.0, "old max stays 200 cps");
        assert!(!text_speed_is_instant(&settings));
        adjust_setting(&mut settings, 0, 1);
        assert_eq!(
            settings.text_speed,
            Settings::TEXT_SPEED_MAX,
            "one step right of 200 is Instant"
        );
        assert!(text_speed_is_instant(&settings));

        // Legacy 200 saves show 200 cps with the knob one step left of the edge.
        let legacy = Settings {
            text_speed: 200.0,
            ..Default::default()
        };
        let spec = setting_spec(0).unwrap();
        let value = setting_value(&legacy, 0);
        assert_eq!(value, 200.0);
        assert!(!text_speed_is_instant(&legacy));
        assert!(spec.fraction_of(value) < 1.0);
        assert_eq!(
            spec.nudged(value, 1),
            spec.max,
            "next step right is Instant"
        );
        let mut upgraded = legacy.clone();
        set_setting(&mut upgraded, 0, spec.max);
        assert!(text_speed_is_instant(&upgraded));
        assert_eq!(setting_value(&upgraded, 0), spec.max);
    }

    #[test]
    fn set_setting_quantizes_to_the_step() {
        let mut settings = Settings::default();
        set_setting(&mut settings, 0, 123.0);
        assert_eq!(settings.text_speed, 125.0);
        set_setting(&mut settings, 4, 0.37);
        assert!((settings.music_volume - 0.35).abs() < 1e-5);
        set_setting(&mut settings, 5, 5.0);
        assert_eq!(settings.sound_volume, 1.0);
    }

    #[test]
    fn out_of_range_legacy_settings_show_the_clamped_value() {
        let settings = Settings {
            text_speed: 300.0,
            auto_delay: 50.0,
            music_volume: 1.5,
            ..Default::default()
        };
        let strings = vn_core::theme::SettingsStrings::default();
        assert_eq!(setting_value_text(&settings, 0, &strings), "200 chars/s");
        assert_eq!(setting_value_text(&settings, 2, &strings), "10 s");
        assert_eq!(setting_value_text(&settings, 4, &strings), "100%");
        let russian = vn_core::theme::SettingsStrings {
            text_speed_unit: "симв./с".into(),
            auto_delay_unit: "с".into(),
            decimal_separator: ",".into(),
            ..strings
        };
        assert_eq!(setting_value_text(&settings, 0, &russian), "200 симв./с");
        assert_eq!(setting_value_text(&settings, 2, &russian), "10 с");
    }

    #[test]
    fn decimal_values_keep_two_digits_and_trim_zeros() {
        assert_eq!(format_decimal(2.0, ","), "2");
        assert_eq!(format_decimal(1.5, ","), "1,5");
        assert_eq!(format_decimal(1.25, ","), "1,25");
        assert_eq!(format_decimal(1.75, ","), "1,75");
        assert_eq!(format_decimal(1.25, "."), "1.25");
        assert_eq!(format_decimal(10.0, "."), "10");
    }

    fn test_ui() -> Ui {
        Ui {
            story_screen: StoryScreen::Blank,
            still_choice: Default::default(),
            still_play: false,
            menu: None,
            textures: Textures::new(),
            last_hover: None,
            toasts: crate::toast::ToastQueue::new(),
            last_width: 1024.0,
            last_height: 720.0,
            auto_wait: 0.0,
            skip_mode: false,
            dirty_persistent: false,
            fade: None,
            game_thumbnail: None,
            capture_game_frame: false,
            drawer: crate::ingame::DrawerState::new(),
            has_quick_save: false,
            has_any_save: false,
            ui_hidden: false,
            screenshot_flow: crate::screenshot::ScreenshotFlow::default(),
            windowed_size: None,
            retired_menus: crate::ui_blocks::DeferredDrop::new(),
            retired_textures: crate::ui_blocks::DeferredDrop::new(),
        }
    }

    #[test]
    fn one_activation_plays_one_click_and_plain_movement_plays_none() {
        let mut theme = Theme::default();
        theme.title.button.sounds.click = Some("assets/audio/click.wav".into());
        theme.title.button.sounds.hover = Some("assets/audio/hover.wav".into());
        let mut ui = test_ui();
        ui.menu = Some(Menu::Title {
            selected: 0,
            has_continue: false,
            has_load: false,
        });
        let quick_intent = Intent::NewGame;

        assert_eq!(
            frame_sound(&quick_intent, &ui, &theme, true, None, None, None),
            Some("assets/audio/click.wav")
        );
        assert_eq!(
            frame_sound(&quick_intent, &ui, &theme, false, None, None, None),
            None,
            "no sound without a real activation"
        );
        assert_eq!(
            frame_sound(&Intent::None, &ui, &theme, true, None, None, None),
            None,
            "mouse movement over empty space is silent"
        );
        assert_eq!(
            frame_sound(
                &Intent::None,
                &ui,
                &theme,
                true,
                None,
                Some((SOUND_TITLE, 0)),
                None
            ),
            Some("assets/audio/hover.wav")
        );
        assert_eq!(
            frame_sound(
                &Intent::None,
                &ui,
                &theme,
                true,
                None,
                Some((SOUND_TITLE, 0)),
                Some((SOUND_TITLE, 0))
            ),
            None,
            "moving inside the same button does not repeat the hover sound"
        );
        // A click records the hover target; the next frame over the same button
        // must not add a hover sound on top of the click.
        assert_eq!(
            frame_sound(
                &Intent::None,
                &ui,
                &theme,
                false,
                None,
                Some((SOUND_TITLE, 0)),
                Some((SOUND_TITLE, 0))
            ),
            None,
            "no hover sound right after clicking the same button"
        );
    }

    fn settings_menu() -> Menu {
        Menu::Settings {
            selected: 0,
            back: Back::Title,
            drag: None,
        }
    }

    #[test]
    fn small_controls_are_found_only_where_they_are_drawn() {
        use crate::control_sounds::Control;
        let settings = settings_menu();
        let title = Menu::Title {
            selected: 0,
            has_continue: false,
            has_load: false,
        };
        let save = Menu::Save {
            selected: 0,
            slots: Vec::new(),
            thumbs: Vec::new(),
            scroll: 0,
            page: 0,
            auto_slot: None,
            quick_slot: None,
            auto_thumb: None,
            quick_thumb: None,
            back: Back::Title,
        };
        assert_eq!(
            control_for_section(&settings, BTN_TABS, 1),
            Some(Control::OptionsTab)
        );
        assert_eq!(
            control_for_section(&settings, BTN_CLOSE, 0),
            Some(Control::CloseButton)
        );
        assert_eq!(
            control_for_section(&settings, BTN_SIDE_TAB, 0),
            Some(Control::SideTab)
        );
        assert_eq!(control_for_section(&settings, BTN_MAIN, 0), None);
        // The title has no menu chrome, though its close button is hit-tested.
        assert_eq!(control_for_section(&title, BTN_CLOSE, 0), None);
        assert_eq!(control_for_section(&title, BTN_SIDE_TAB, 0), None);
        assert_eq!(
            control_for_section(&save, BTN_PAGES, PAGE_HIT_PREV),
            Some(Control::PageArrow)
        );
        assert_eq!(
            control_for_section(&save, BTN_PAGES, PAGE_HIT_NEXT),
            Some(Control::PageArrow)
        );
        // Page labels and cards are not arrows.
        assert_eq!(
            control_for_section(&save, BTN_PAGES, PAGE_HIT_TAB_BASE),
            None
        );
        assert_eq!(
            control_for_section(&save, BTN_PAGES, PAGE_HIT_CARD_BASE),
            None
        );
        assert_eq!(
            control_for_section(&settings, screens_ui::BTN_SCREEN_TABS, 0),
            None
        );
    }

    #[test]
    fn small_controls_click_with_their_own_sound_only_when_the_theme_lets_them() {
        use crate::control_sounds::Control;
        let mut theme = Theme::default();
        theme.menus.button.sounds.click = Some("menu".into());
        theme.options = Some(Default::default());
        theme.options.as_mut().unwrap().tabs.base.style.sounds.click = Some("tab".into());
        theme.menus.chrome.close_button = Some(Default::default());
        let mut ui = test_ui();
        ui.menu = Some(settings_menu());
        let close = |theme: &Theme, ui: &Ui| {
            frame_sound(
                &Intent::CloseMenu,
                ui,
                theme,
                true,
                Some(Control::CloseButton),
                None,
                None,
            )
            .map(str::to_string)
        };
        let tab = |theme: &Theme, ui: &Ui| {
            frame_sound(
                &Intent::None,
                ui,
                theme,
                true,
                Some(Control::OptionsTab),
                None,
                None,
            )
            .map(str::to_string)
        };
        // Switch off: what older games always did.
        assert_eq!(close(&theme, &ui).as_deref(), Some("menu"));
        assert_eq!(tab(&theme, &ui), None);
        // Switch on: the control's own click, the close button keeping the menu click.
        theme.menus.control_sounds = true;
        assert_eq!(close(&theme, &ui).as_deref(), Some("menu"));
        assert_eq!(tab(&theme, &ui).as_deref(), Some("tab"));
        theme
            .menus
            .chrome
            .close_button
            .as_mut()
            .unwrap()
            .style
            .sounds
            .click = Some("close".into());
        assert_eq!(close(&theme, &ui).as_deref(), Some("close"));
        // A key that switches tabs is not a mouse or Enter press, but still clicks.
        assert_eq!(
            frame_sound(
                &Intent::None,
                &ui,
                &theme,
                false,
                Some(Control::OptionsTab),
                None,
                None
            ),
            Some("tab")
        );
    }

    #[test]
    fn small_controls_sound_when_pointed_at_only_when_the_theme_lets_them() {
        use crate::control_sounds::Control;
        let mut theme = Theme::default();
        theme.extras.tabs.style.sounds.hover = Some("tab-hover".into());
        let section = SOUND_CONTROL_BASE + Control::ExtrasTab.index();
        assert_eq!(hover_sound(&theme, section), None);
        theme.menus.control_sounds = true;
        assert_eq!(hover_sound(&theme, section), Some("tab-hover"));
        // The old sections are untouched.
        theme.menus.button.sounds.hover = Some("menu-hover".into());
        assert_eq!(hover_sound(&theme, SOUND_MENUS), Some("menu-hover"));
        let mut ui = test_ui();
        ui.menu = Some(settings_menu());
        let target = Some((section, 1));
        assert_eq!(
            frame_sound(&Intent::None, &ui, &theme, false, None, target, None),
            Some("tab-hover")
        );
        assert_eq!(
            frame_sound(&Intent::None, &ui, &theme, false, None, target, target),
            None
        );
    }

    #[test]
    fn hover_click_then_same_button_plays_hover_click_none() {
        let mut theme = Theme::default();
        theme.title.button.sounds.hover = Some("hover".into());
        theme.title.button.sounds.click = Some("click".into());
        let mut ui = test_ui();
        ui.menu = Some(Menu::Title {
            selected: 0,
            has_continue: false,
            has_load: false,
        });
        let target = Some((SOUND_TITLE, 0));
        let mut sounds = Vec::new();
        let mut last = None;
        for (intent, activated) in [
            (Intent::None, false),
            (Intent::NewGame, true),
            (Intent::None, false),
        ] {
            let (sound, next) =
                next_hover_state(&intent, &ui, &theme, activated, None, target, last);
            sounds.push(sound);
            last = next;
        }
        assert_eq!(sounds, vec![Some("hover"), Some("click"), None]);
        assert_eq!(last, target);
    }

    /// Mouse frames through the shared button state machine: the action (and
    /// so the click sound) happens once, on release over the pressed button.
    fn mouse_click_sounds(theme: &Theme, frames: &[(Option<usize>, bool, bool, bool)]) -> usize {
        let mut ui = test_ui();
        ui.menu = Some(Menu::Pause { selected: 0 });
        let mut armed: Option<usize> = None;
        let mut last = None;
        let mut clicks = 0;
        for &(hovered, down, pressed, released) in frames {
            let step = crate::ui_blocks::step_button_pointer(
                true,
                hovered.is_some(),
                down,
                pressed,
                released,
                hovered.is_some() && armed == hovered,
            );
            armed = if step.armed { hovered } else { None };
            let intent = match hovered.filter(|_| step.activate) {
                Some(_) => Intent::OpenSave(Back::Pause),
                None => Intent::None,
            };
            let target = hovered.map(|index| (SOUND_MENUS, index));
            let activated = sound_activation(pressed, released, false);
            let (sound, next) =
                next_hover_state(&intent, &ui, theme, activated, None, target, last);
            last = next;
            clicks += usize::from(sound == Some("click"));
        }
        clicks
    }

    #[test]
    fn mouse_click_sound_plays_once_on_release_over_the_pressed_button() {
        let mut theme = Theme::default();
        theme.menus.button.sounds.click = Some("click".into());
        let b = Some(0);
        // Press in frame N, hold, release in frame N+k: one click, at release.
        let press_hold_release = [
            (b, false, false, false),
            (b, true, true, false),
            (b, true, false, false),
            (b, true, false, false),
            (b, false, false, true),
            (b, false, false, false),
        ];
        assert_eq!(mouse_click_sounds(&theme, &press_hold_release), 1);
        assert_eq!(
            mouse_click_sounds(&theme, &press_hold_release[..4]),
            0,
            "holding is silent"
        );
        // Released elsewhere, or pressed elsewhere and released here: silent.
        let released_off = [
            (b, true, true, false),
            (None, true, false, false),
            (None, false, false, true),
        ];
        assert_eq!(mouse_click_sounds(&theme, &released_off), 0);
        let pressed_off = [
            (None, true, true, false),
            (b, true, false, false),
            (b, false, false, true),
        ];
        assert_eq!(mouse_click_sounds(&theme, &pressed_off), 0);
        let other_button = [
            (Some(1), true, true, false),
            (b, true, false, false),
            (b, false, false, true),
        ];
        assert_eq!(mouse_click_sounds(&theme, &other_button), 0);
        // A key that activates plays the click in the same frame.
        let ui = Ui {
            menu: Some(Menu::Pause { selected: 0 }),
            ..test_ui()
        };
        let (sound, _) = next_hover_state(
            &Intent::OpenSave(Back::Pause),
            &ui,
            &theme,
            sound_activation(false, false, true),
            None,
            None,
            None,
        );
        assert_eq!(sound, Some("click"));
    }

    #[test]
    fn opaque_bounds_are_lazy_only_for_visual_edit() {
        let root = concat!(env!("CARGO_MANIFEST_DIR"), "/../examples/demo");
        let packed = vn_export::pack_project_dir(root).expect("demo packs");
        let bundle = Bundle::open(&packed).expect("demo bundle opens");
        let textures = Textures::new();
        let path = "assets/images/anna_neutral.png";
        assert_eq!(textures.opaque_cache_len(), 0, "loading scans nothing");
        // Normal (non-visual-edit / export) mode never computes or stores it.
        assert_eq!(textures.opaque_bounds(&bundle, path), None);
        assert_eq!(textures.opaque_cache_len(), 0);
        assert_eq!(textures.opaque_bounds_when(&bundle, path, false), None);
        assert_eq!(textures.opaque_cache_len(), 0);
        // Visual edit computes on first request and caches by content hash.
        let bounds = textures
            .opaque_bounds_when(&bundle, path, true)
            .expect("sprite has opaque pixels");
        assert!(bounds.w > 0.0 && bounds.w <= 1.0);
        assert!(bounds.h > 0.0 && bounds.h <= 1.0);
        assert_eq!(textures.opaque_cache_len(), 1);
        assert_eq!(
            textures.opaque_bounds_when(&bundle, path, true),
            Some(bounds)
        );
        assert_eq!(textures.opaque_cache_len(), 1);
    }

    #[test]
    fn demo_sprites_are_transparent_and_theme_scales_with_the_window() {
        let image = image::load_from_memory(include_bytes!(
            "../../examples/demo/assets/images/anna_neutral.png"
        ))
        .unwrap()
        .to_rgba8();
        assert_eq!(
            image.get_pixel(0, 0).0[3],
            0,
            "sprite corner is transparent"
        );
        assert_eq!(image.get_pixel(image.width() - 1, 0).0[3], 0);

        let theme =
            vn_core::theme::Theme::from_json(include_str!("../../examples/demo/theme.json"))
                .unwrap();
        assert_eq!(theme.screen.scaling, vn_core::theme::Scaling::Fit);
    }

    #[test]
    fn demo_theme_has_a_short_click_and_silent_hover() {
        let theme =
            vn_core::theme::Theme::from_json(include_str!("../../examples/demo/theme.json"))
                .unwrap();
        for sounds in [
            &theme.title.button.sounds,
            &theme.menus.button.sounds,
            &theme.quick_bar.button.sounds,
            &theme.choices.button.sounds,
        ] {
            assert_eq!(sounds.hover, None);
            assert_eq!(sounds.click.as_deref(), Some("assets/audio/ui_click.ogg"));
        }
        let click = include_bytes!("../../examples/demo/assets/audio/ui_click.ogg");
        assert!(click.starts_with(b"OggS"), "recorded Ogg click");
        assert!(click.len() < 20_000, "UI click stays tiny (56 ms)");
    }

    #[test]
    fn quick_menu_menus_close_back_to_the_game() {
        // Backlog, Save, Load, Settings opened from the quick menu return to the
        // game, not to a Pause menu that needs a second "Resume" click.
        assert_eq!(
            quick_action_intent(QuickAction::Backlog),
            Intent::OpenBacklog(Back::Game)
        );
        assert_eq!(
            quick_action_intent(QuickAction::Save),
            Intent::OpenSave(Back::Game)
        );
        assert_eq!(
            quick_action_intent(QuickAction::Load),
            Intent::OpenLoad(Back::Game)
        );
        assert_eq!(
            quick_action_intent(QuickAction::Settings),
            Intent::OpenSettings(Back::Game)
        );
    }

    #[test]
    fn closing_a_menu_returns_to_where_it_was_opened() {
        assert_eq!(close_destination(Back::Game), Destination::Game);
        assert_eq!(close_destination(Back::Pause), Destination::Pause);
        assert_eq!(close_destination(Back::Title), Destination::Title);
    }

    #[test]
    fn default_title_buttons_match_the_pre_theme_centered_list() {
        let theme = Theme::default();
        for (sw, sh) in [(1280.0, 720.0), (1024.0, 768.0), (1920.0, 1080.0)] {
            let layout = UiLayout::new(&theme, sw, sh);
            let rects = title_rects(&theme, &layout, 5, &TitleHeading::default());
            let expected_w = (sw * 0.7).min(820.0);
            let total = 5.0 * 52.0 + 4.0 * 12.0;
            let expected_y = sh * 0.5 - total / 2.0;
            assert!((rects[0].x - (sw - expected_w) / 2.0).abs() < 1e-4);
            assert!((rects[0].y - expected_y).abs() < 1e-4);
            assert!((rects[0].w - expected_w).abs() < 1e-4);
            assert!((rects[4].y - (expected_y + 4.0 * 64.0)).abs() < 1e-4);
        }
    }

    #[test]
    fn title_rects_follow_position_width_gap_and_fit_scaling() {
        let mut theme = Theme::default();
        theme.screen.scaling = vn_core::theme::Scaling::Fit;
        theme.title.button_position = vn_core::theme::Point { x: 0.3, y: 0.4 };
        theme.title.button_width = 300.0;
        theme.title.button_gap = 20.0;
        let layout = UiLayout::new(&theme, 1024.0, 768.0);
        let rects = title_rects(&theme, &layout, 3, &TitleHeading::default());
        // 1280x720 base at 0.8 scale, letterboxed at y=96; 300*0.8=240 wide.
        let center_x = 1024.0 * 0.3 + layout.area.x;
        let center_y = layout.area.y + 576.0 * 0.4;
        let total = 3.0 * (52.0 * 0.8) + 2.0 * (20.0 * 0.8);
        assert!((rects[0].w - 240.0).abs() < 1e-4);
        assert!((rects[0].x + rects[0].w / 2.0 - center_x).abs() < 1e-4);
        assert!((rects[0].y - (center_y - total / 2.0)).abs() < 1e-4);
        for pair in rects.windows(2) {
            assert!((pair[1].y - pair[0].y - (52.0 * 0.8 + 20.0 * 0.8)).abs() < 1e-4);
        }
    }

    fn demo_theme() -> Theme {
        serde_json::from_str(include_str!("../../examples/demo/theme.json")).unwrap()
    }

    /// The heading with estimated text widths (no fonts in tests).
    fn heading_of(theme: &Theme, layout: &UiLayout) -> TitleHeading {
        crate::visual_query::title_heading(theme, "Крыша", layout, None, None)
    }

    fn assert_clear(rects: &[Rect], heading: &TitleHeading, layout: &UiLayout) {
        let bottom = layout.area.y + layout.area.h;
        for rect in rects {
            assert!(rect.y >= layout.area.y && rect.y + rect.h <= bottom + 0.01);
            for part in heading.blocks.iter().chain(&heading.divider) {
                assert!(
                    rect.y >= part.y + part.h || rect.y + rect.h <= part.y,
                    "{rect:?} covers {part:?}"
                );
            }
        }
        for pair in rects.windows(2) {
            assert!(pair[0].y + pair[0].h < pair[1].y);
        }
    }

    #[test]
    fn demo_title_keeps_six_and_seven_buttons_and_moves_eight_off_the_heading() {
        let theme = demo_theme();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let heading = heading_of(&theme, &layout);
        for count in [6, 7] {
            assert_eq!(
                title_rects(&theme, &layout, count, &heading),
                themed_title_rects(&theme, &layout, count)
            );
        }
        let themed = themed_title_rects(&theme, &layout, 8);
        let line = heading.divider.unwrap();
        assert!(themed[0].y < line.y, "the bug: the first button covers it");
        let rects = title_rects(&theme, &layout, 8, &heading);
        assert_clear(&rects, &heading, &layout);
        assert!((rects[0].y - (line.y + line.h + 8.0)).abs() < 0.01);
        assert!((rects[7].y + rects[7].h - 708.0).abs() < 0.01);
        assert!(rects
            .iter()
            .all(|rect| rect.h == 52.0 && rect.w == themed[0].w));
    }

    #[test]
    fn title_buttons_are_clear_of_the_heading_on_every_screen_shape() {
        for scaling in [
            vn_core::theme::Scaling::Native,
            vn_core::theme::Scaling::Stretch,
            vn_core::theme::Scaling::Fit,
        ] {
            for (w, h) in [
                (1024.0, 768.0),
                (2560.0, 1080.0),
                (720.0, 1280.0),
                (1280.0, 720.0),
            ] {
                let mut theme = demo_theme();
                theme.screen.scaling = scaling;
                let layout = UiLayout::new(&theme, w, h);
                let heading = heading_of(&theme, &layout);
                for count in 1..=8 {
                    let rects = title_rects(&theme, &layout, count, &heading);
                    assert_eq!(rects.len(), count);
                    assert_clear(&rects, &heading, &layout);
                }
            }
        }
    }

    #[test]
    fn a_row_of_title_buttons_only_moves_down() {
        let mut theme = demo_theme();
        theme.title.button_layout = vn_core::theme::LayoutDirection::Horizontal;
        theme.title.button_position.y = 0.27;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let heading = heading_of(&theme, &layout);
        let themed = themed_title_rects(&theme, &layout, 4);
        let rects = title_rects(&theme, &layout, 4, &heading);
        let line = heading.divider.unwrap();
        for (rect, old) in rects.iter().zip(&themed) {
            assert!((rect.y - (line.y + line.h + 8.0)).abs() < 0.01 && rect.y > old.y);
            assert_eq!((rect.x, rect.w, rect.h), (old.x, old.w, old.h));
        }
        theme.title.button_position.y = 0.6;
        assert_eq!(
            title_rects(&theme, &layout, 4, &heading),
            themed_title_rects(&theme, &layout, 4)
        );
    }

    #[test]
    fn title_heading_counts_only_what_is_drawn() {
        let mut theme = demo_theme();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        assert_eq!(heading_of(&theme, &layout).blocks.len(), 2);
        theme.strings.title.subtitle = " ".into();
        theme.title.divider.enabled = Some(false);
        let heading = heading_of(&theme, &layout);
        assert_eq!((heading.blocks.len(), heading.divider), (1, None));
        // A logo stands in for the title, down to the end of its reflection.
        theme.title.logo = Some("assets/logo.png".into());
        let logo = |theme: &Theme| {
            crate::visual_query::title_heading(theme, "Крыша", &layout, Some((400.0, 200.0)), None)
                .blocks[0]
        };
        let plain = logo(&theme);
        theme.title.logo_reflection.enabled = true;
        assert!(logo(&theme).h > plain.h);
    }

    #[test]
    fn horizontal_title_rects_are_centered_and_gapped() {
        let mut theme = Theme::default();
        theme.title.button_layout = vn_core::theme::LayoutDirection::Horizontal;
        theme.title.button_width = 300.0;
        theme.title.button_gap = 10.0;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let rects = title_rects(&theme, &layout, 3, &TitleHeading::default());
        let total = 3.0 * 300.0 + 2.0 * 10.0;
        assert!((rects[0].x - (1280.0 - total) / 2.0).abs() < 1e-4);
        assert!((rects[0].y - (360.0 - 26.0)).abs() < 1e-4);
        assert!((rects[1].x - (rects[0].x + 310.0)).abs() < 1e-4);
        assert!((rects[2].x - (rects[0].x + 620.0)).abs() < 1e-4);
    }

    #[test]
    fn title_actions_follow_theme_order_and_hide_unavailable_entries() {
        let mut theme = Theme::default();
        theme.title.buttons = vec![
            vn_core::theme::TitleButton {
                action: TitleAction::Load,
                label: None,
                show: true,
            },
            vn_core::theme::TitleButton {
                action: TitleAction::NewGame,
                label: Some("Start".into()),
                show: true,
            },
            vn_core::theme::TitleButton {
                action: TitleAction::Quit,
                label: None,
                show: false,
            },
        ];
        let actions = title_actions(&theme, false, false, None);
        assert_eq!(actions.len(), 1);
        assert_eq!(actions[0], (TitleAction::NewGame, "Start".to_string()));
        let with_saves = title_actions(&theme, true, true, None);
        assert_eq!(
            with_saves
                .iter()
                .map(|(action, _)| *action)
                .collect::<Vec<_>>(),
            vec![TitleAction::Load, TitleAction::NewGame]
        );
    }

    #[test]
    fn quick_menu_has_eight_non_overlapping_buttons_in_the_box() {
        let theme = Theme::default();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let rects = crate::layout::quick_menu_rects(&theme, &layout, quick_buttons(&theme).len());
        assert_eq!(rects.len(), quick_buttons(&theme).len());
        let box_rect = DialogueGeometry::new(&theme, &layout, false).box_rect;
        for rect in &rects {
            assert!(rect.y >= box_rect.y);
            assert!(rect.y + rect.h <= box_rect.y + box_rect.h);
        }
        for pair in rects.windows(2) {
            assert!(pair[0].x + pair[0].w <= pair[1].x + 0.01);
        }
    }

    #[test]
    fn quick_bar_follows_theme_order_show_and_enabled() {
        let mut theme = Theme::default();
        theme.quick_bar.buttons = vec![
            vn_core::theme::QuickButton {
                action: QuickAction::Settings,
                label: Some("Gear".into()),
                show: true,
            },
            vn_core::theme::QuickButton {
                action: QuickAction::Skip,
                label: None,
                show: false,
            },
            vn_core::theme::QuickButton {
                action: QuickAction::Backlog,
                label: None,
                show: true,
            },
        ];
        let buttons = quick_buttons(&theme);
        assert_eq!(buttons.len(), 2);
        assert_eq!(buttons[0].action, QuickAction::Settings);
        assert_eq!(quick_action_label(&theme, buttons[0]), "Gear");
        assert_eq!(buttons[1].action, QuickAction::Backlog);
        assert_eq!(quick_words(&theme).len(), 2);
        theme.quick_bar.enabled = false;
        assert!(quick_buttons(&theme).is_empty());
        assert!(quick_words(&theme).is_empty());
    }

    #[test]
    fn slot_row_roles_use_menu_and_dialogue_fonts() {
        let mut theme = Theme::default();
        theme.menus.button.text.font = Some(vn_core::theme::FontRole::Ui);
        theme.dialogue.text.font = Some(vn_core::theme::FontRole::Name);
        assert_eq!(
            slot_row_roles(&theme),
            (vn_core::theme::FontRole::Ui, vn_core::theme::FontRole::Name)
        );
        theme.menus.button.text.font = None;
        theme.dialogue.text.font = None;
        assert_eq!(
            slot_row_roles(&theme),
            (
                vn_core::theme::FontRole::Ui,
                vn_core::theme::FontRole::Dialogue
            )
        );
    }

    #[test]
    fn an_empty_answer_has_its_row_in_the_middle_of_the_button() {
        let button = Rect::new(100.0, 200.0, 400.0, 43.0);
        // One row of 27.5 centred in 43: its top at 7.75, the baseline 22 below.
        let one = choice_first_baseline(button, 1, 22.0, 27.5);
        assert!((one - (200.0 + 7.75 + 22.0)).abs() < 1e-4);
        // Nothing typed yet: the row the first letter goes in, not half a row lower.
        assert_eq!(choice_first_baseline(button, 0, 22.0, 27.5), one);
        // Two rows: the block goes up half a row.
        assert!((choice_first_baseline(button, 2, 22.0, 27.5) - (one - 13.75)).abs() < 1e-4);
    }

    /// The editor flags an answer whose rows are taller than its button when
    /// its first row's top (`baseline - size`) is above the button. A short
    /// one-row answer must never be flagged, in any bundled look or example
    /// theme, at the usual window sizes.
    #[test]
    fn a_short_answer_fits_its_button_in_every_preset_and_example_theme() {
        let base = Theme::default();
        let assets = vn_core::AssetIndex::from_paths(Vec::<&str>::new());
        let mut themes: Vec<(String, Theme)> = vec![("default".into(), base.clone())];
        for preset in vn_core::style::bundled_presets() {
            let theme = preset.apply(&base, &assets).expect("preset applies").theme;
            themes.push((preset.id.clone(), theme));
        }
        for (name, text) in [
            ("demo", include_str!("../../examples/demo/theme.json")),
            (
                "demo adv",
                include_str!("../../examples/demo/theme-adv.json"),
            ),
            (
                "last-sunbeam",
                include_str!("../../examples/last-sunbeam/theme.json"),
            ),
            (
                "tutorial en",
                include_str!("../../examples/tutorial/en/theme.json"),
            ),
            (
                "tutorial ru",
                include_str!("../../examples/tutorial/ru/theme.json"),
            ),
        ] {
            themes.push((name.into(), Theme::from_json(text).expect("example theme")));
        }
        for (name, theme) in &themes {
            for (w, h) in [
                (1280.0, 720.0),
                (1920.0, 1080.0),
                (2560.0, 1440.0),
                (1024.0, 768.0),
            ] {
                let layout = UiLayout::new(theme, w, h);
                for rect in choice_rects(theme, &layout, 3) {
                    let size = layout.font_size(theme.choices.button.text.size) as f32;
                    let line_height = size * 1.25;
                    let top = choice_first_baseline(rect, 1, size, line_height) - size;
                    assert!(
                        top >= rect.y - 0.5,
                        "{name} at {w}x{h}: one row of {size}px stands {:.1}px above a {:.1}px button",
                        rect.y - top,
                        rect.h
                    );
                    assert!(
                        choice_wrap_width(rect.w, &layout) > size,
                        "{name} at {w}x{h}: no room for a word"
                    );
                }
            }
        }
    }

    /// #chg7frkn: the editing frame lays out every answer with the game's own
    /// geometry; without the flag a still is what the player sees.
    #[test]
    fn a_still_at_a_choice_knows_the_line_it_answers() {
        let project: vn_core::Project = serde_json::from_value(serde_json::json!({
            "meta": {"format_version": 8, "title": "P", "start_scene": "s"},
            "characters": {},
            "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0},
                "steps": [
                    {"type": "choice", "id": "first", "options": [{"label": "A", "then": "continue"}]},
                    {"type": "line", "id": "q", "text": "Where to?"},
                    {"type": "choice", "id": "second", "options": [{"label": "B", "then": "continue"}]},
                    {"type": "line", "id": "end", "text": "And now?"}],
                "exit": {"type": "choice", "options": [
                    {"text": "Again", "target": "s"}, {"text": "Stop", "target": "s"}]}}}
        }))
        .unwrap();
        let scene = project.scene("s").unwrap();
        let asked = |index: usize| {
            let transitions = vn_core::theme::Transitions::default();
            let view = StillView::default();
            let (story, _) = settled_story_at(&project, scene, index, view, &transitions).unwrap();
            let shown = crate::stage::ShownChoice {
                options: vec![0],
                hidden: vec![],
                exit: index >= scene.steps.len(),
            };
            asked_line(&story, &shown).map(|line| line.key.id)
        };
        assert_eq!(asked(0), None, "nothing is said before it");
        assert_eq!(asked(2).as_deref(), Some("q"));
        assert_eq!(asked(4).as_deref(), Some("end"), "the scene's own choice");
    }

    #[test]
    fn a_hidden_answer_keeps_its_place_only_on_the_editing_frame() {
        let choice = |id: &str| {
            serde_json::json!({"type": "choice", "id": id, "options": [
                {"label": "Hidden", "then": "continue", "condition":
                    {"all": [{"variable": "key", "op": "eq", "value": true}]}},
                {"label": "Shown", "then": "continue"}]})
        };
        let project: vn_core::Project = serde_json::from_value(serde_json::json!({
            "meta": {"format_version": 10, "title": "T", "start_scene": "s",
                "variables": [{"id": "key", "name": "Key", "kind": "bool", "default": false}]},
            "characters": {},
            "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0},
                "steps": [choice("c")], "exit": {"type": "end"}}}
        }))
        .unwrap();
        let scene = project.scene("s").unwrap();
        let theme = Theme::default();
        let at = |view| {
            settled_story_at(&project, scene, 0, view, &theme.transitions)
                .unwrap()
                .1
        };
        let texts = |at: &vn_core::story::StateAt| -> Vec<String> {
            let choice = at.choice.as_ref().unwrap();
            choice.iter().map(|option| option.text.clone()).collect()
        };

        let game = at(StillView::player(&[]));
        assert_eq!(texts(&game), ["Shown"]);
        assert!(game.hidden_options.is_empty());

        let editing = at(StillView {
            all_answers: true,
            ..Default::default()
        });
        assert_eq!(texts(&editing), ["Hidden", "Shown"]);
        let shown = crate::stage::ShownChoice {
            options: editing.choice_options.clone(),
            hidden: editing.hidden_options.clone(),
            exit: false,
        };
        assert_eq!(shown.hidden_places(), [0]);
        assert_eq!(choice_opacity(&shown.hidden_places(), 0), 0.45);
        assert_eq!(choice_opacity(&shown.hidden_places(), 1), 1.0);
        assert_eq!(choice_opacity(&[], 0), 1.0, "the game dims nothing");
    }

    #[test]
    fn horizontal_choice_rects_are_centered_and_fit_inside_the_canvas() {
        let mut theme = Theme::default();
        theme.screen.scaling = vn_core::theme::Scaling::Fit;
        theme.choices.layout = LayoutDirection::Horizontal;
        theme.choices.position = vn_core::theme::Point { x: 0.5, y: 0.6 };
        let layout = UiLayout::new(&theme, 1024.0, 768.0);
        let rects = choice_rects(&theme, &layout, 3);
        let last = rects.last().unwrap();
        let first = rects.first().unwrap();
        let center = first.x + (last.x + last.w - first.x) / 2.0;
        assert!((center - (layout.area.x + layout.area.w * 0.5)).abs() < 1.0);
        assert!(first.x >= layout.area.x);
        assert!(last.x + last.w <= layout.area.x + layout.area.w + 0.01);
        assert!((first.y + first.h * 0.5 - (layout.area.y + layout.area.h * 0.6)).abs() < 1e-3);
    }

    #[test]
    fn a_grown_answer_holds_its_rows_and_takes_the_pointer_everywhere_on_it() {
        for direction in [LayoutDirection::Vertical, LayoutDirection::Horizontal] {
            let mut theme = Theme::default();
            theme.choices.layout = direction;
            let layout = UiLayout::new(&theme, 1280.0, 720.0);
            let rows = [1, 2, 3];
            for scale in [1.0, 1.25, 1.5] {
                let stack =
                    crate::choice_stack::fit(&theme.choices, &layout, scale, 3, |_, _| rows.into());
                let size = layout.font_size(stack.size) as f32;
                let step = size * crate::choice_stack::ROW_STEP;
                let rects: Vec<Rect> = stack.rects.into_iter().map(to_mq_rect).collect();
                let at = |x: f32, y: f32| rects.iter().position(|rect| point_in_rect(x, y, *rect));
                for (index, rect) in rects.iter().enumerate() {
                    let (right, bottom) = (rect.x + rect.w, rect.y + rect.h);
                    assert_eq!(at(rect.x + 1.0, rect.y + 1.0), Some(index));
                    assert_eq!(at(right - 1.0, bottom - 1.0), Some(index));
                    assert_eq!(at(rect.x + 1.0, rect.y - 1.0), None);
                    assert_eq!(at(rect.x + 1.0, bottom + 1.0), None);
                    let first = choice_first_baseline(*rect, rows[index], size, step);
                    let last = first + (rows[index] - 1) as f32 * step;
                    // Two rows of the default letters stay on the default
                    // button with a pixel to spare, as before.
                    let slack = if scale == 1.0 { 3.6 } else { 0.0 };
                    assert!(first - size >= rect.y - slack, "{scale} {rect:?} {first}");
                    assert!(last <= bottom + slack, "{scale} {rect:?} {last}");
                }
            }
        }
    }

    #[test]
    fn save_list_reserves_room_for_heading_and_hint_in_short_windows() {
        let theme = Theme::default();
        let layout = UiLayout::new(&theme, 1280.0, 600.0);
        let visible = list_visible_count(&layout);
        assert_eq!(visible, 7);
        let rects = menu_rects(&layout, visible);
        let heading_bottom = layout.area.y + layout.area.h * 0.1 + 12.0;
        let hint_top = layout.area.y + layout.area.h - layout.h(40.0);
        assert!(rects[0].y > heading_bottom);
        let last = rects.last().unwrap();
        assert!(last.y + last.h < hint_top);
    }

    fn save_places(theme: &Theme, w: f32, h: f32, load: bool) -> (Vec<Rect>, MenuRoom) {
        let layout = UiLayout::new(theme, w, h);
        let room = crate::visual_query::slots_room(theme, &layout, load, None);
        (slot_rects(theme, &layout, SLOT_COUNT, &room), room)
    }

    fn slots_theme(heading: &str, size: f64) -> Theme {
        let mut theme = Theme::default();
        theme.strings.headings.save_game = heading.into();
        theme.strings.headings.load_game = heading.into();
        theme.menus.heading.size = size;
        theme
    }

    #[test]
    fn slots_that_covered_the_heading_start_8_px_below_its_line() {
        for heading in ["Save game", "Сохранить игру"] {
            for load in [false, true] {
                let theme = slots_theme(heading, Theme::default().menus.heading.size);
                let (rects, room) = save_places(&theme, 1280.0, 720.0, load);
                assert_eq!(rects.len(), 9);
                // The line is at 86.4 and 1 px thick.
                assert!((rects[0].y - 95.4).abs() < 0.01, "{:?}", rects[0]);
                assert!((rects[1].y - rects[0].y - 64.0).abs() < 0.01);
                assert!(rects[8].y + rects[8].h <= room.bottom);
                // A heading font whose letters reach below the line.
                for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0)] {
                    for size in [120.0, 400.0, 700.0] {
                        let theme = slots_theme(heading, size);
                        let (rects, room) = save_places(&theme, w, h, load);
                        let under = h * 0.1 + size as f32 * 0.25;
                        let clear = (under + 8.0).max(h * 0.12 + 9.0);
                        assert!(rects[0].y > clear - 0.01, "{size} at {h}: {:?}", rects[0]);
                        assert!(rects.iter().all(|rect| rect.h == 52.0));
                        let last = rects.last().unwrap();
                        assert!(last.y + last.h <= room.bottom + 0.01);
                    }
                }
            }
        }
    }

    /// Moved, with closer gaps, with fewer slots: the places never overlap, stay
    /// between the heading and the hint, and the last slot can be reached.
    #[test]
    fn every_form_of_the_list_is_whole_and_reaches_the_last_slot() {
        use crate::slot_list::{in_view, step, Position};
        for (heading, size, h, shown, closer) in [
            ("Сохранить игру", 26.0, 720.0, 9, false),
            ("Сохранить игру", 26.0, 676.0, 9, true),
            ("Save game", 26.0, 660.0, 8, false),
            ("Save game", 400.0, 720.0, 8, true),
        ] {
            let theme = slots_theme(heading, size);
            let (rects, room) = save_places(&theme, 1280.0, h, false);
            assert_eq!(rects.len(), shown, "{heading} {size} {h}: {rects:?}");
            let gap = rects[1].y - rects[0].y - rects[0].h;
            assert_eq!(gap < 11.99, closer, "{heading} {size} {h}: gap {gap}");
            assert!(gap > 5.99 && rects[shown - 1].y + 52.0 <= room.bottom + 0.01);
            // A point on a drawn slot is that slot and no other.
            for (index, rect) in rects.iter().enumerate() {
                let (x, y) = (rect.x + 1.0, rect.y + rect.h * 0.5);
                let hits: Vec<usize> = (0..shown)
                    .filter(|other| point_in_rect(x, y, rects[*other]))
                    .collect();
                assert_eq!(hits, [index]);
            }
            let mut now = Position {
                selected: 0,
                scroll: 0,
            };
            for focus in 1..SLOT_COUNT {
                let input = SlotInput {
                    focus: Some(focus),
                    ..Default::default()
                };
                now = step(now, input, rects.len(), &[true; SLOT_COUNT]);
                assert!(in_view(focus, now.scroll, rects.len()));
            }
        }
    }

    /// Old projects: every place that covered nothing stays, to the number.
    #[test]
    fn slots_clear_of_the_heading_keep_their_places() {
        for heading in ["Save game", "Сохранить игру"] {
            let theme = slots_theme(heading, Theme::default().menus.heading.size);
            let (rects, _) = save_places(&theme, 1920.0, 1080.0, false);
            let tops: Vec<f32> = rects.iter().map(|rect| rect.y).collect();
            let old: Vec<f32> = (0..9).map(|index| 258.0 + index as f32 * 64.0).collect();
            assert_eq!(tops, old);
            assert!(rects
                .iter()
                .all(|r| (r.x, r.w, r.h) == (550.0, 820.0, 52.0)));
            // A low window that already showed fewer.
            let (rects, _) = save_places(&theme, 1280.0, 600.0, false);
            assert_eq!((rects.len(), rects[0].y), (7, 82.0));
        }
    }

    /// The Back button of new projects: whole, above the hint and clear of the
    /// slots in every arrangement (#mnxgnegh).
    #[test]
    fn the_back_button_stands_clear_under_the_slots() {
        let apart = |a: &Rect, b: &Rect| a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01;
        for lang in ["en", "ru"] {
            for (w, h) in [
                (1280.0, 720.0),
                (1920.0, 1080.0),
                (1024.0, 768.0),
                (1280.0, 600.0),
            ] {
                for load in [false, true] {
                    let mut theme = vn_core::starter::starter_theme(lang, 1280, 720);
                    let layout = UiLayout::new(&theme, w, h);
                    let back = slots_back_rect(&theme, &layout).unwrap();
                    let hint = layout.area.y + layout.area.h
                        - layout.h(24.0)
                        - layout.font_size(theme.menus.hint.size) as f32;
                    assert!(back.y + back.h < hint);
                    let (rects, room) = save_places(&theme, w, h, load);
                    assert!(rects.len() >= 6, "{w}x{h}: {}", rects.len());
                    assert!(rects.iter().all(|rect| rect.h == layout.h(52.0)));
                    assert!(rects.last().unwrap().y + layout.h(52.0) <= room.bottom + 0.01);
                    assert!(rects.iter().all(|rect| apart(rect, &back)), "{w}x{h}");
                    // Not one more slot of the list.
                    let last = rects.last().unwrap();
                    let between = rects[1].y - rects[0].y - rects[0].h;
                    let space = back.y - last.y - last.h;
                    assert!(space >= 1.5 * between.max(layout.h(12.0)) - 0.01, "{w}x{h}");
                    if (w, h) == (1280.0, 720.0) {
                        assert_eq!(rects.len(), 9);
                    }
                    assert_eq!((back.x, back.w), (rects[0].x, rects[0].w));

                    for rows in [2, 3, 5] {
                        theme.save_slots.layout = SaveLayout::Grid;
                        theme.save_slots.grid.rows = rows;
                        let (cards, _) = save_places(&theme, w, h, load);
                        assert!(cards.iter().all(|card| card.h > 20.0 && apart(card, &back)));
                    }
                    theme.save_slots.pages.enabled = true;
                    let pages = crate::visual_query::slot_pages(&theme, &layout, 12, 3);
                    let mut parts = pages.cards.clone();
                    parts.extend(
                        pages
                            .tabs
                            .iter()
                            .chain([&pages.prev_arrow, &pages.next_arrow]),
                    );
                    assert!(parts.iter().all(|part| apart(&to_mq_rect(*part), &back)));
                }
            }
        }
    }

    /// Without the button nothing on these screens moves.
    #[test]
    fn a_theme_without_the_back_button_has_the_old_places() {
        let theme = Theme::default();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        assert!(slots_back_rect(&theme, &layout).is_none());
        let (rects, room) = save_places(&theme, 1280.0, 720.0, false);
        assert_eq!(rects.len(), 9);
        assert!(!room.closed);
        let pages = crate::visual_query::slot_pages(&theme, &layout, 12, 3);
        assert_eq!(pages.prev_arrow.y, 624.0);
    }

    /// The default colour is the one that was written in the code.
    #[test]
    fn the_menu_line_is_the_old_blue_until_a_theme_changes_it() {
        let line = theme_color(&Theme::default().menus.line_color);
        assert_eq!(line, Color::from_rgba(60, 90, 150, 255));
    }

    #[test]
    fn a_new_projects_five_title_buttons_stay_off_the_line() {
        for (w, h) in [(1280, 720), (1920, 1080), (1024, 768)] {
            let theme = vn_core::starter::starter_theme("ru", 1280, 720);
            let layout = UiLayout::new(&theme, w as f32, h as f32);
            let line = crate::visual_query::title_divider_area(&theme, &layout).unwrap();
            let measured = crate::visual_query::title_heading(&theme, "Игра", &layout, None, None);
            for count in 1..=5 {
                let rects = title_rects(&theme, &layout, count, &measured);
                let gap = rects[0].y - line.y - line.h;
                assert!(gap >= layout.h(24.0), "{count} at {w}x{h}: {gap}");
                let last = rects.last().unwrap();
                assert!(last.y + last.h <= layout.area.y + layout.area.h - layout.h(12.0));
            }
        }
    }

    #[test]
    fn a_slot_grid_shows_a_bar_only_when_there_are_more_slots() {
        let layout = UiLayout::new(&Theme::default(), 1280.0, 720.0);
        let mut theme = Theme::default();
        theme.save_slots.layout = SaveLayout::Grid;
        theme.save_slots.grid.columns = 3;
        theme.save_slots.grid.rows = 2;
        let no_room = MenuRoom::default();
        let rects = slot_rects(&theme, &layout, 9, &no_room);
        assert_eq!(rects.len(), 6);
        // More slots never move the cells.
        assert_eq!(rects, slot_rects(&theme, &layout, 6, &no_room));
        assert_eq!(slot_scroll_bar(&rects, 0, 6, &layout), None);

        let right = rects[2].x + rects[2].w;
        let (track, thumb) = slot_scroll_bar(&rects, 3, 9, &layout).unwrap();
        assert_eq!((track.x, track.y), (right + 8.0, rects[0].y));
        assert_eq!(track.h, rects[5].y + rects[5].h - rects[0].y);
        assert!((thumb.y + thumb.h - track.y - track.h).abs() < 0.01);

        // The last row may be shorter: the bar still stands beside all cells.
        let short = slot_scroll_bar(&rects[..4], 0, 9, &layout).unwrap().0;
        assert_eq!(short.x, right + 8.0);
    }

    #[test]
    fn the_bar_of_a_grid_at_the_screen_edge_stays_on_the_screen() {
        let layout = UiLayout::new(&Theme::default(), 1280.0, 720.0);
        let mut theme = Theme::default();
        theme.save_slots.layout = SaveLayout::Grid;
        theme.save_slots.grid.rows = 2;
        theme.save_slots.grid_positioning = Some(vn_core::theme::Positioning {
            anchor: vn_core::theme::DecorationAnchor::CenterRight,
            ..Default::default()
        });
        let rects = slot_rects(&theme, &layout, 60, &MenuRoom::default());
        let slots = frame_of(&rects).unwrap();
        assert!((slots.x + slots.w - 1280.0).abs() < 0.01);
        let (track, _) = slot_scroll_bar(&rects, 0, 60, &layout).unwrap();
        assert!((track.x + track.w - 1280.0).abs() < 0.01);
    }

    #[test]
    fn the_slot_grid_keeps_its_place_whatever_the_heading() {
        let mut theme = slots_theme("Save game", 400.0);
        theme.save_slots.layout = SaveLayout::Grid;
        let (rects, _) = save_places(&theme, 1280.0, 720.0, false);
        let at = |rect: &Rect| (rect.x, rect.y, rect.w, rect.h);
        assert_eq!(rects.len(), 6);
        assert!((rects[0].y - 115.2).abs() < 0.01);
        assert_eq!((rects[0].x, rects[0].w), (180.0, 454.0));
        assert!((rects[2].y - 231.2).abs() < 0.01);
        // Placed by the artist, over the heading.
        theme.save_slots.grid_positioning = Some(vn_core::theme::Positioning {
            anchor: vn_core::theme::DecorationAnchor::TopLeft,
            offset: vn_core::theme::Point { x: 30.0, y: 20.0 },
        });
        let (rects, _) = save_places(&theme, 1280.0, 720.0, false);
        assert_eq!(at(&rects[0]), (30.0, 20.0, 454.0, 104.0));
        assert_eq!(at(&rects[5]), (496.0, 252.0, 454.0, 104.0));
    }

    #[test]
    fn menu_rects_match_the_old_centered_list_and_stay_in_the_fit_canvas() {
        let theme = Theme::default();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let rects = menu_rects(&layout, 6);
        assert!((rects[0].w - 820.0).abs() < 1e-4);
        assert!((rects[0].x - 230.0).abs() < 1e-4);
        assert!((rects[0].y - 174.0).abs() < 1e-4);
        assert!((rects[1].y - 238.0).abs() < 1e-4);

        let fit = UiLayout::new(&theme, 1024.0, 768.0);
        for rect in menu_rects(&fit, 6) {
            assert!(rect.x >= fit.area.x);
            assert!(rect.y >= fit.area.y);
            assert!(rect.x + rect.w <= fit.area.x + fit.area.w + 0.01);
            assert!(rect.y + rect.h <= fit.area.y + fit.area.h + 0.01);
        }
    }

    #[test]
    fn settings_geometry_stays_inside_the_fit_canvas() {
        let theme = Theme::default();
        let layout = UiLayout::new(&theme, 1024.0, 768.0);
        let rects = settings_rects(&theme, &layout);
        for rect in &rects {
            assert!(rect.x >= layout.area.x);
            assert!(rect.y >= layout.area.y);
            assert!(rect.x + rect.w <= layout.area.x + layout.area.w + 0.01);
            assert!(rect.y + rect.h <= layout.area.y + layout.area.h + 0.01);
        }
    }

    #[test]
    fn skip_only_read_lines_unless_configured() {
        // New line, Ctrl held, skip-unread off: must NOT skip.
        assert!(!should_skip(true, false, false));
        // Already read line: skip.
        assert!(should_skip(true, false, true));
        // Skip-unread on: skip anything while Ctrl is held.
        assert!(should_skip(true, true, false));
        // Ctrl not held: never skip.
        assert!(!should_skip(false, true, true));
    }

    #[test]
    fn start_story_at_uses_a_step_id() {
        use std::collections::BTreeMap;
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            format!(
                r#"{{"format_version":{},"title":"T","start_scene":"s"}}"#,
                vn_core::FORMAT_VERSION
            ),
        );
        files.insert(
            "scenes/s.json".to_string(),
            r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
                {"id":"s1","type":"line","text":"one"},
                {"id":"s2","type":"line","text":"two"}
            ],"exit":{"type":"end"}}"#
                .to_string(),
        );
        let project = vn_core::Project::from_files(files).unwrap();

        let theme = Theme::default();
        let story = start_story_at(&project, "s", Some("s2"), &[], &theme).expect("start at s2");
        assert_eq!(story.state().step, 1);
        assert_eq!(story.state().step_id.as_deref(), Some("s2"));

        let missing = start_story_at(&project, "s", Some("nope"), &[], &theme).unwrap_err();
        assert!(missing.contains("unknown step `nope`"), "{missing}");
    }

    #[test]
    fn play_from_a_moment_starts_on_the_stage_of_its_still() {
        // #nxnj7eyy F2: "Play from here" on Rooftop's moment 2 (step s5) stood
        // on a black stage. It must stand where the still of moment 2 does.
        let root = concat!(env!("CARGO_MANIFEST_DIR"), "/../examples/demo");
        let packed = vn_export::pack_project_dir(root).expect("demo packs");
        let bundle = Bundle::open(&packed).expect("demo bundle opens");
        let project = bundle.project();
        let theme = Theme::default();
        let story =
            start_story_at(project, "rooftop", Some("s5"), &[], &theme).expect("start at s5");
        assert_eq!(story.state().step_id.as_deref(), Some("s5"));
        let still = vn_core::story::visual_state_at(project, "rooftop", story.state().step)
            .expect("still of s5");
        let visual = story.visual();
        assert!(
            visual.background.is_some(),
            "a background, not a black stage"
        );
        assert_eq!(visual.background, still.visual.background);
        let ids = |v: &vn_core::story::VisualState| {
            v.sprites_in_draw_order()
                .into_iter()
                .map(|(id, _)| id.to_string())
                .collect::<Vec<_>>()
        };
        assert_eq!(ids(visual), ids(&still.visual));
        assert!(!ids(visual).is_empty(), "Anna stands on the stage");
        assert_eq!(visual.music, still.visual.music);
    }

    #[test]
    fn play_from_a_scene_with_a_lead_in_starts_on_the_stage_its_still_shows() {
        // #f7na4bzp: Talking with Anna's still opens on Rooftop's stage
        // ("background as at the end of Rooftop"); so does playing from it.
        let root = concat!(env!("CARGO_MANIFEST_DIR"), "/../examples/demo");
        let packed = vn_export::pack_project_dir(root).expect("demo packs");
        let bundle = Bundle::open(&packed).expect("demo bundle opens");
        let project = bundle.project();
        let theme = Theme::default();
        let lead_in = vec!["rooftop".to_string()];
        let talk = project.scene("talk").expect("talk");
        let (still, _) = settled_story_at(
            project,
            talk,
            0,
            StillView::player(&lead_in),
            &theme.transitions,
        )
        .expect("still of moment 1");
        assert_eq!(
            still.visual().background.as_deref(),
            Some("assets/images/bg_rooftop.png")
        );
        // Moment 1 sends no step; a later moment sends its first step.
        let first = start_story_at(project, "talk", None, &lead_in, &theme).expect("moment 1");
        assert_eq!(first.state().step, 0);
        assert_eq!(first.visual().background, still.visual().background);
        let later = start_story_at(project, "talk", Some("s3"), &lead_in, &theme).expect("s3");
        assert_eq!(later.visual().background, still.visual().background);
        // Without a lead-in: as before, a clean stage.
        let clean = start_story_at(project, "talk", None, &[], &theme).expect("clean");
        assert_eq!(clean.visual().background, None);
        let (scrubbed, _) =
            scrub_moment(project, "talk", "s3", &["rooftop"], 0.0, &theme.transitions)
                .expect("scrub with lead-in");
        assert_eq!(scrubbed.visual().background, still.visual().background);
    }

    #[test]
    fn flip_vertical_moves_the_bottom_row_to_the_top() {
        // Two 2-pixel rows, bottom row first (GL order).
        let bytes = [1u8, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
        let flipped = flip_vertical(&bytes, 2, 2);
        assert_eq!(
            flipped,
            [9, 10, 11, 12, 13, 14, 15, 16, 1, 2, 3, 4, 5, 6, 7, 8]
        );
        assert_eq!(flip_vertical(&flipped, 2, 2), bytes);
    }

    #[test]
    fn fade_alpha_starts_opaque_and_clears() {
        assert_eq!(fade_alpha(0.0, 0.5), 1.0);
        assert_eq!(fade_alpha(0.25, 0.5), 0.5);
        assert_eq!(fade_alpha(0.5, 0.5), 0.0);
        assert_eq!(fade_alpha(1.0, 0.5), 0.0);
        assert_eq!(fade_alpha(0.0, 0.0), 0.0);
    }

    #[test]
    fn clip_shortens_with_an_ellipsis() {
        assert_eq!(clip("hello", 10), "hello");
        assert_eq!(clip("hello world", 6), "hello…");
    }
    #[test]
    fn unsupported_title_and_quick_actions_are_not_drawn_yet() {
        let mut theme = Theme::default();
        theme.title.buttons = vec![
            vn_core::theme::TitleButton {
                action: TitleAction::Extras,
                label: None,
                show: true,
            },
            vn_core::theme::TitleButton {
                action: TitleAction::Help,
                label: None,
                show: true,
            },
            vn_core::theme::TitleButton {
                action: TitleAction::Credits,
                label: None,
                show: true,
            },
            vn_core::theme::TitleButton {
                action: TitleAction::NewGame,
                label: None,
                show: true,
            },
        ];
        let actions = title_actions(&theme, false, false, None);
        assert_eq!(actions.len(), 1);
        assert_eq!(actions[0].0, TitleAction::NewGame);

        theme.quick_bar.buttons = vec![
            vn_core::theme::QuickButton {
                action: QuickAction::ShowHotspots,
                label: None,
                show: true,
            },
            vn_core::theme::QuickButton {
                action: QuickAction::Hint,
                label: None,
                show: true,
            },
            vn_core::theme::QuickButton {
                action: QuickAction::Save,
                label: None,
                show: true,
            },
        ];
        let buttons = quick_buttons(&theme);
        assert_eq!(buttons.len(), 1);
        assert_eq!(buttons[0].action, QuickAction::Save);
    }
    #[test]
    fn thumbnails_decode_new_jpeg_and_legacy_png() {
        let src = image::RgbaImage::from_pixel(4, 4, image::Rgba([10, 20, 30, 255]));
        let jpeg = crate::thumbnail::fit_for_size(&src, false).expect("jpeg");
        assert!(
            decode_thumbnail_rgba(&jpeg).is_some(),
            "new JPEG thumbnail decodes"
        );
        let mut png = Vec::new();
        image::DynamicImage::ImageRgba8(src)
            .write_to(
                &mut std::io::Cursor::new(&mut png),
                image::ImageOutputFormat::Png,
            )
            .unwrap();
        assert!(
            decode_thumbnail_rgba(&png).is_some(),
            "legacy PNG thumbnail decodes"
        );
        assert!(decode_thumbnail_rgba(b"not an image").is_none());
    }
    #[test]
    fn title_continue_is_visible_for_auto_or_quick_only_saves() {
        use vn_core::save::{SaveSlot, SAVE_FORMAT_VERSION};
        use vn_core::story::StoryState;
        let mk = |preview: &str, timestamp: i64| SaveSlot {
            format_version: SAVE_FORMAT_VERSION,
            story_state: StoryState {
                scene: "s".into(),
                step: 0,
                step_id: None,
                variables: Default::default(),
                visual: Default::default(),
                backlog: Vec::new(),
                pending: None,
                pending_hotspots: None,
                examine: None,
                visited_hotspots: Default::default(),
                finished: false,
                stuck: None,
            },
            scene_title: "S".into(),
            line_preview: Some(preview.into()),
            timestamp,
            thumbnail: None,
        };
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("vn-title-continue-{}-{nanos}", std::process::id()));
        let store = Store::at(&dir, "t");
        let empty = open_title(&store);
        assert!(matches!(
            empty,
            Menu::Title {
                has_continue: false,
                has_load: false,
                ..
            }
        ));

        store.save_auto(&mk("auto", 10)).unwrap();
        let menu = open_title(&store);
        assert!(matches!(
            menu,
            Menu::Title {
                has_continue: true,
                has_load: false,
                ..
            }
        ));
        assert_eq!(
            store.latest_slot().unwrap().1.line_preview.as_deref(),
            Some("auto")
        );
        assert_eq!(store.list_slots().len(), 0);

        std::fs::remove_dir_all(&dir).ok();
        let store = Store::at(&dir, "t");
        store.save_quick(&mk("quick", 20)).unwrap();
        let menu = open_title(&store);
        assert!(matches!(
            menu,
            Menu::Title {
                has_continue: true,
                has_load: false,
                ..
            }
        ));
        assert_eq!(
            store.latest_slot().unwrap().1.line_preview.as_deref(),
            Some("quick")
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn instant_text_speed_shows_label_and_reveals_without_pauses() {
        let make = |text: &str| {
            let parsed = vn_core::rich::parse(text);
            let controls = parsed.controls;
            let chars = vn_core::rich::plain_text(text).chars().count();
            Dialogue {
                speaker: None,
                name_color: None,
                raw: text.into(),
                pages: vec![vec![]],
                starts: vec![0],
                ends: vec![chars],
                typing: crate::rich_layout::Typing::new(chars, &controls),
                page: 0,
                caption: false,
                caption_style: None,
                text_size: 24,
                typed_since_sound: 0,
                last_sound_at: 0.0,
                was_seen: false,
                waits: true,
            }
        };
        let normal_max = Settings {
            text_speed: 200.0,
            ..Default::default()
        };
        let mut strings = vn_core::theme::SettingsStrings::default();
        assert!(!text_speed_is_instant(&normal_max));
        assert_eq!(
            setting_value_text(&normal_max, 0, &strings),
            "200 chars/s",
            "old maximum stays 200 cps, not Instant"
        );
        let mut settings = Settings::default();
        let top = setting_spec(0).unwrap().max;
        set_setting(&mut settings, 0, top);
        assert!(text_speed_is_instant(&settings));
        assert_eq!(setting_value(&settings, 0), top, "knob sits at slider top");
        assert_eq!(setting_value_text(&settings, 0, &strings), "Instant");
        strings.instant = "Мгновенно".into();
        assert_eq!(setting_value_text(&settings, 0, &strings), "Мгновенно");

        let mut instant = make("Start{w=2.0}END");
        instant.tick(0.0, settings.text_speed, text_speed_is_instant(&settings));
        assert_eq!(
            instant.typing.revealed, 8.0,
            "max speed shows whole page on first frame via Dialogue::tick"
        );

        settings.text_speed = 195.0;
        assert!(!text_speed_is_instant(&settings));
        let mut timed = make("Start{w=2.0}END");
        timed.tick(0.2, settings.text_speed, text_speed_is_instant(&settings));
        assert_eq!(timed.typing.revealed, 5.0, "reveal stops at the pause");
        timed.tick(1.0, settings.text_speed, text_speed_is_instant(&settings));
        assert_eq!(timed.typing.revealed, 5.0, "still paused before w expires");
        timed.tick(1.1, settings.text_speed, text_speed_is_instant(&settings));
        assert_eq!(timed.typing.revealed, 5.0, "pause started and 1.1s elapsed");
        timed.tick(1.0, settings.text_speed, text_speed_is_instant(&settings));
        assert_eq!(timed.typing.revealed, 8.0, "finishes after the pause");
    }
    #[test]
    fn runtime_animation_with_reduce_motion_holds_frame_while_time_advances() {
        use crate::animation::{AnimationDef, AnimationFrame};
        use vn_core::animation::AnimationMode;
        let def = AnimationDef {
            atlas: "atlas.png".into(),
            frames: (0..4)
                .map(|i| AnimationFrame {
                    x: i * 10,
                    y: 0,
                    w: 10,
                    h: 10,
                    delay_ms: 50,
                })
                .collect(),
            logical_size: [10, 10],
            mode: AnimationMode::Loop,
            loop_start: 0,
            rest_frame: Some(1),
        };
        let mut tracked: Option<(String, Playback, bool)> = None;
        let mut run = |rm: bool, dt: f64, advance: bool| {
            let tup = tracked.as_ref().map(|(a, p, r)| (a.as_str(), p, *r));
            let (p, flag) = crate::animation::step_playback(
                tup,
                "bg_anim.anim.json",
                &def,
                InstantPhase::Running,
                false,
                rm,
                dt,
                advance,
            );
            let frame = p.frame;
            tracked = Some(("bg_anim.anim.json".into(), p, flag));
            frame
        };
        let first = run(true, 50.0, true);
        assert_eq!(first, 1);
        assert_eq!(run(true, 5000.0, true), first);
        assert_eq!(run(false, 50.0, true), 0, "off resumes from new/start");
        assert_eq!(run(false, 50.0, true), 1, "off animates normally");
        assert_eq!(run(true, 50.0, true), first, "on snaps back to rest_frame");
    }
    #[test]
    fn background_transition_keeps_incoming_animation_running_under_fade_and_slide() {
        use crate::animation::{AnimationDef, InstantPhase, Playback};
        use crate::player_transitions::{
            background_pump_action, BackgroundPumpAction, Playback as TransitionPlayback,
        };
        use vn_core::model::{Easing, TransitionDirection, TransitionKind, TransitionPhase};
        let manifest = parse_manifest(include_bytes!(
            "../tests/fixtures/animations/animations.json"
        ))
        .expect("fixture manifest");
        let def: AnimationDef = manifest
            .animations
            .get("assets/images/test.anim.json")
            .expect("fixture entry")
            .clone();
        let asset = "assets/images/test.anim.json";
        assert_eq!(
            background_pump_action(false),
            BackgroundPumpAction::StartTransition
        );
        for kind in [TransitionKind::Fade, TransitionKind::Slide] {
            let tr = vn_core::transitions::ResolvedTransition {
                kind,
                duration_ms: 500.0,
                easing: Easing::Linear,
                direction: Some(TransitionDirection::Left),
                phase: TransitionPhase::OutIn,
                skippable: true,
                ..Default::default()
            };
            let mut transition = TransitionPlayback::start(tr, false);
            let mut incoming = Playback::start(&def);
            let mut last_frame = incoming.frame;
            let mut saw_advance = false;
            let mut saw_live_side = false;
            for _ in 0..4 {
                transition.tick(100.0, false);
                assert!(!transition.finished);
                let composite = transition.composite();
                if kind == TransitionKind::Fade {
                    if composite.new_alpha > 0.0 && composite.new_alpha < 1.0 {
                        saw_live_side = true;
                    }
                } else if composite.new_offset != (0.0, 0.0) {
                    saw_live_side = true;
                }
                let tracked = Some((asset, &incoming, false));
                let (next, _) = crate::animation::step_playback(
                    tracked,
                    asset,
                    &def,
                    InstantPhase::Running,
                    false,
                    false,
                    100.0,
                    true,
                );
                if next.frame != last_frame {
                    saw_advance = true;
                }
                last_frame = next.frame;
                incoming = next;
            }
            assert!(saw_live_side);
            assert!(
                saw_advance,
                "incoming animated background frame must advance during {kind:?}"
            );
        }
    }

    #[test]
    fn scene_transition_keeps_incoming_sprite_slot_live_and_advancing() {
        use crate::animation::{InstantPhase, Playback};
        let manifest = parse_manifest(include_bytes!(
            "../tests/fixtures/animations/animations.json"
        ))
        .expect("fixture manifest");
        let def = manifest
            .animations
            .get("assets/images/test.anim.json")
            .expect("fixture entry")
            .clone();
        let mut plan = crate::player_transitions::WorldPlan::default();
        let (live_a, _) = plan.begin(false);
        let (cur_a, old_a) = plan.begin(true);
        assert_ne!(cur_a, old_a.expect("outgoing slot"));
        let (cur_a2, old_a2) = plan.begin(true);
        assert_eq!(
            cur_a, cur_a2,
            "incoming slot stays live across transition frames"
        );
        assert_eq!(old_a, old_a2, "outgoing capture stays frozen");
        assert_ne!(live_a, cur_a);
        let mut playback = Playback::start(&def);
        let mut saw_advance = false;
        for _ in 0..4 {
            let ticked = playback.clone();
            let tracked = Some(("assets/images/test.anim.json", &ticked, false));
            let (next, _) = crate::animation::step_playback(
                tracked,
                "assets/images/test.anim.json",
                &def,
                InstantPhase::Running,
                false,
                false,
                100.0,
                true,
            );
            if next.frame != playback.frame {
                saw_advance = true;
            }
            playback = next;
        }
        assert!(
            saw_advance,
            "incoming sprite animation advances during scene transition"
        );
    }

    fn eres(
        kind: vn_core::model::TransitionKind,
        duration: f64,
    ) -> vn_core::transitions::ResolvedTransition {
        vn_core::transitions::ResolvedTransition {
            kind,
            duration_ms: duration,
            easing: vn_core::model::Easing::Linear,
            ..Default::default()
        }
    }

    fn tpatch(
        kind: vn_core::model::TransitionKind,
        duration: f64,
        wait: bool,
        skippable: bool,
    ) -> vn_core::model::Transition {
        vn_core::model::Transition {
            kind: Some(kind),
            duration_ms: Some(duration),
            easing: Some(vn_core::model::Easing::Linear),
            wait: Some(wait),
            skippable: Some(skippable),
            ..Default::default()
        }
    }

    fn test_insert(id: &str, x: f64) -> vn_core::model::InsertState {
        vn_core::model::InsertState {
            insert: id.to_string(),
            asset: Some("assets/images/mug.png".into()),
            character: None,
            expression: None,
            position: vn_core::model::InsertPosition { x, y: 0.5 },
            width: 0.2,
            height: None,
            style: "default".into(),
            z: 0,
        }
    }

    fn visible_sprite(expression: &str, position: Position) -> vn_core::story::SpriteState {
        vn_core::story::SpriteState {
            expression: expression.to_string(),
            position,
            scale: 1.0,
            asset: Some(format!("assets/images/{expression}.png")),
        }
    }

    #[test]
    fn sprite_replace_mid_transition_starts_from_current_state() {
        use vn_core::model::TransitionKind;
        sprite_anims_reset();
        LAST_SPRITES.with(|c| {
            c.borrow_mut().insert(
                "anna".into(),
                visible_sprite("neutral", Position::Preset(PositionPreset::Center)),
            )
        });
        let move_tr = eres(TransitionKind::Slide, 1000.0);
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Right),
            1.0,
            None,
            &eres(TransitionKind::Fade, 100.0),
            &move_tr,
            &eres(TransitionKind::Dissolve, 200.0),
            false,
            false,
        );
        sprite_anims_tick(500.0, false);
        let mid = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().current());
        assert!((mid.x - (-0.16)).abs() < 1e-4, "mid move x={}", mid.x);
        // No draw between consecutive show steps: state is tracked eagerly.
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Left),
            1.0,
            None,
            &eres(TransitionKind::Fade, 100.0),
            &move_tr,
            &eres(TransitionKind::Dissolve, 200.0),
            false,
            false,
        );
        let anims = SPRITE_ANIMS.with(|c| c.borrow().len());
        assert_eq!(anims, 1, "old transition is replaced");
        let current = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().current());
        // old x offset relative to Right plus (right_x - left_x) = -0.16 + 0.64
        assert!((current.x - 0.48).abs() < 1e-4, "new start x={}", current.x);
    }

    #[test]
    fn sprite_move_interpolates_free_xy_and_scale() {
        use vn_core::model::TransitionKind;
        sprite_anims_reset();
        LAST_SPRITES.with(|c| {
            c.borrow_mut().insert(
                "anna".into(),
                visible_sprite("neutral", Position::Preset(PositionPreset::Center)),
            )
        });
        let move_tr = eres(TransitionKind::Slide, 1000.0);
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Point { x: 0.7, y: 0.55 },
            1.5,
            None,
            &eres(TransitionKind::Fade, 100.0),
            &move_tr,
            &eres(TransitionKind::Dissolve, 200.0),
            false,
            false,
        );
        sprite_anims_tick(500.0, false);
        let mid = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().current());
        // Anchor moves from center (0.5, 0.92) to (0.7, 0.55); scale from 1.0
        // to 1.5 via the relative frame scale 1.0/1.5 * new base 1.5.
        assert!((mid.x - (-0.1)).abs() < 1e-4, "mid x={}", mid.x);
        assert!((mid.y - 0.185).abs() < 1e-4, "mid y={}", mid.y);
        assert!(
            (mid.scale - 0.833_333).abs() < 1e-4,
            "mid scale={}",
            mid.scale
        );
        assert!(
            ((1.5 * mid.scale) - 1.25).abs() < 1e-4,
            "absolute mid scale"
        );
        sprite_anims_tick(500.0, false);
        let done = SPRITE_ANIMS.with(|c| c.borrow().contains_key("anna"));
        assert!(!done, "move transition finished");
    }

    #[test]
    fn show_from_free_x_to_point_with_default_y_is_not_a_move() {
        use vn_core::model::TransitionKind;
        sprite_anims_reset();
        LAST_SPRITES.with(|c| {
            c.borrow_mut().insert(
                "anna".into(),
                visible_sprite("neutral", Position::Free { x: 0.3 }),
            )
        });
        let move_tr = eres(TransitionKind::Slide, 1000.0);
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Point {
                x: 0.3,
                y: vn_core::model::DEFAULT_SPRITE_Y,
            },
            1.0,
            None,
            &eres(TransitionKind::Fade, 100.0),
            &move_tr,
            &eres(TransitionKind::Dissolve, 200.0),
            false,
            false,
        );
        assert!(
            !SPRITE_ANIMS.with(|c| c.borrow().contains_key("anna")),
            "{{x}} -> {{x, y: default}} must not start a move transition"
        );
    }

    #[test]
    fn sprite_expression_crossfade_keeps_old_texture_and_noop_show_is_stable() {
        use vn_core::model::TransitionKind;
        sprite_anims_reset();
        LAST_SPRITES.with(|c| {
            c.borrow_mut().insert(
                "anna".into(),
                visible_sprite("neutral", Position::Preset(PositionPreset::Center)),
            )
        });
        sprite_show(
            "anna".into(),
            "smile".into(),
            Position::Preset(PositionPreset::Center),
            1.0,
            Some("assets/images/smile.png".into()),
            &eres(TransitionKind::Fade, 100.0),
            &eres(TransitionKind::Slide, 200.0),
            &eres(TransitionKind::Dissolve, 400.0),
            false,
            false,
        );
        sprite_anims_tick(200.0, false);
        let (frame, old_asset) = SPRITE_ANIMS.with(|c| {
            let m = c.borrow();
            let a = m.get("anna").unwrap();
            (a.frame(), a.old_asset.clone())
        });
        assert_eq!(old_asset.as_deref(), Some("assets/images/neutral.png"));
        assert_eq!(frame.old_alpha, 1.0);
        assert!((frame.new_alpha - 0.5).abs() < 1e-4);
        LAST_SPRITES.with(|c| {
            c.borrow_mut().insert(
                "anna".into(),
                visible_sprite("smile", Position::Preset(PositionPreset::Center)),
            )
        });
        // A show with the same expression and position is a no-op.
        sprite_show(
            "anna".into(),
            "smile".into(),
            Position::Preset(PositionPreset::Center),
            1.0,
            Some("assets/images/smile.png".into()),
            &eres(TransitionKind::Fade, 900.0),
            &eres(TransitionKind::Slide, 900.0),
            &eres(TransitionKind::Dissolve, 900.0),
            false,
            false,
        );
        let still = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().frame());
        assert!((still.new_alpha - frame.new_alpha).abs() < 1e-4);
    }

    #[test]
    fn sprite_blocking_wait_click_skippable_and_reduce_motion() {
        use vn_core::model::TransitionKind;
        sprite_anims_reset();
        let mut tr = eres(TransitionKind::Fade, 1000.0);
        tr.wait = true;
        tr.skippable = true;
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Center),
            1.0,
            None,
            &tr,
            &tr,
            &tr,
            false,
            false,
        );
        assert!(element_blocking());
        assert!(element_finish_skippable_blocking());
        assert!(!element_blocking(), "skippable click finishes the wait");
        sprite_anims_tick(1.0, false);
        assert!(!SPRITE_ANIMS.with(|c| c.borrow().contains_key("anna")));

        // Non-skippable ignores clicks until natural completion.
        tr.skippable = false;
        sprite_show(
            "mira".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Right),
            1.0,
            None,
            &tr,
            &tr,
            &tr,
            false,
            false,
        );
        assert!(element_blocking());
        assert!(!element_finish_skippable_blocking());
        assert!(element_blocking());
        sprite_anims_tick(999.0, false);
        assert!(element_blocking());
        sprite_anims_tick(1.0, false);
        assert!(!element_blocking());

        // wait:false is non-blocking.
        let mut nonblocking = tr.clone();
        nonblocking.wait = false;
        sprite_show(
            "anna".into(),
            "smile".into(),
            Position::Preset(PositionPreset::Left),
            1.0,
            None,
            &nonblocking,
            &nonblocking,
            &nonblocking,
            false,
            false,
        );
        assert!(!element_blocking());

        // reduce_motion / skip instant: finishes immediately.
        sprite_anims_tick(1.0, true);
        assert!(!SPRITE_ANIMS.with(|c| c.borrow().contains_key("anna")));
        sprite_anims_reset();
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Center),
            1.0,
            None,
            &tr,
            &tr,
            &tr,
            true,
            false,
        );
        assert!(!SPRITE_ANIMS.with(|c| c.borrow().contains_key("anna")));
        assert!(!element_blocking());
    }

    #[test]
    fn insert_replace_mid_transition_starts_from_current_state() {
        use vn_core::model::TransitionKind;
        INSERTS.with(|c| c.borrow_mut().clear());
        let fade = tpatch(TransitionKind::Fade, 1000.0, false, true);
        let fallback = vn_core::model::Transition::default();
        insert_show(
            test_insert("mug", 0.5),
            Some(fade.clone()),
            &fallback,
            false,
        );
        inserts_tick(500.0, false);
        let (alpha, x) = INSERTS.with(|c| {
            let l = c.borrow();
            assert_eq!(l.len(), 1);
            let cur = l[0].trans.current;
            (cur.alpha, cur.x)
        });
        assert!((alpha - 0.5).abs() < 1e-4);
        assert_eq!(x, 0.0);
        let slide = tpatch(TransitionKind::Slide, 1000.0, false, true);
        insert_show(
            test_insert("mug", 0.7),
            Some(slide.clone()),
            &fallback,
            false,
        );
        INSERTS.with(|c| {
            let l = c.borrow();
            assert_eq!(l.len(), 1, "old transition is replaced");
            let cur = l[0].trans.current;
            assert!(
                (cur.alpha - 0.5).abs() < 1e-4,
                "alpha continues: {}",
                cur.alpha
            );
            // position delta 0.5 - 0.7 = -0.2 carried into the new offset
            assert!((cur.x - (-0.2)).abs() < 1e-4, "x continues: {}", cur.x);
            assert_eq!(l[0].state.position.x, 0.7);
        });
    }

    #[test]
    fn insert_blocking_wait_click_skippable_and_reduce_motion() {
        use vn_core::model::TransitionKind;
        INSERTS.with(|c| c.borrow_mut().clear());
        let fallback = vn_core::model::Transition::default();
        let mut patch = tpatch(TransitionKind::FadeZoom, 1000.0, true, true);
        insert_show(
            test_insert("mug", 0.5),
            Some(patch.clone()),
            &fallback,
            false,
        );
        assert!(inserts_blocking());
        assert!(element_blocking());
        assert!(element_finish_skippable_blocking());
        assert!(!element_blocking());
        inserts_tick(1.0, false);
        // The settled insert stays in the list but is not blocking.
        assert_eq!(INSERTS.with(|c| c.borrow().len()), 1);

        // Hide wait:true skippable:false is waited out; reduce_motion finishes.
        patch.duration_ms = Some(1000.0);
        let mut non_skip = patch.clone();
        non_skip.skippable = Some(false);
        insert_hide("mug", Some(non_skip.clone()), &fallback, false);
        assert!(inserts_blocking());
        assert!(!element_finish_skippable_blocking());
        assert!(inserts_blocking());
        inserts_tick(1000.0, false);
        assert!(!inserts_blocking());
        assert_eq!(INSERTS.with(|c| c.borrow().len()), 0);

        // wait:false does not block.
        let mut nonblocking = patch.clone();
        nonblocking.wait = Some(false);
        insert_show(
            test_insert("mug", 0.5),
            Some(nonblocking.clone()),
            &fallback,
            false,
        );
        assert!(!inserts_blocking());

        // reduce_motion / skip instant.
        inserts_tick(1.0, true);
        assert_eq!(INSERTS.with(|c| c.borrow().len()), 1);
        INSERTS.with(|c| c.borrow_mut().clear());
        insert_show(
            test_insert("mug", 0.5),
            Some(patch.clone()),
            &fallback,
            true,
        );
        INSERTS.with(|c| c.borrow().iter().for_each(|a| assert!(a.trans.finished)));
        assert!(!inserts_blocking());
        // Hide instant removes immediately.
        insert_hide("mug", Some(patch.clone()), &fallback, true);
        assert_eq!(INSERTS.with(|c| c.borrow().len()), 0);
    }

    #[test]
    fn sprite_fade_interrupted_by_move_keeps_alpha_and_scale() {
        use vn_core::model::TransitionKind;
        sprite_anims_reset();
        let fade = eres(TransitionKind::Fade, 300.0);
        let slide = eres(TransitionKind::Slide, 1000.0);
        let expr = eres(TransitionKind::Dissolve, 200.0);
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Center),
            1.0,
            None,
            &fade,
            &slide,
            &expr,
            false,
            false,
        );
        sprite_anims_tick(150.0, false);
        let mid = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().frame());
        assert!((mid.alpha - 0.5).abs() < 1e-4);
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Left),
            1.0,
            None,
            &fade,
            &slide,
            &expr,
            false,
            false,
        );
        let f0 = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().frame());
        assert!((f0.alpha - 0.5).abs() < 1e-4, "alpha kept: {}", f0.alpha);
        assert!(
            (f0.scale - mid.scale).abs() < 1e-4,
            "scale kept: {}",
            f0.scale
        );
        sprite_anims_tick(100.0, false);
        let later = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().frame());
        assert!(later.alpha > 0.5 && later.alpha < 1.0);
    }

    /// The step «In front of the others» adds: the look is the same, only the
    /// layer changes. Nothing that runs starts again, whatever it is.
    #[test]
    fn a_show_with_the_same_look_only_changes_the_layer() {
        use vn_core::model::TransitionKind;
        let at = |preset| Position::Preset(preset);
        let long = eres(TransitionKind::Slide, 1000.0);
        let show = |who: &str, expression: &str, position: Position, keep_layer: bool| {
            sprite_show(
                who.into(),
                expression.into(),
                position,
                1.0,
                Some(format!("assets/images/{expression}.png")),
                &long,
                &long,
                &long,
                false,
                keep_layer,
            )
        };
        let order = || LAST_ORDER.with(|c| c.borrow().clone());
        let pose = || {
            SPRITE_ANIMS.with(|c| {
                c.borrow().get("anna").map(|anim| {
                    let state = anim.current();
                    (state.x, state.y, state.scale, state.alpha)
                })
            })
        };
        // What runs on Anna: her entrance, a move, a change of emotion, nothing.
        let running: [(&str, Option<(&str, PositionPreset)>); 4] = [
            ("entrance", None),
            ("move", Some(("neutral", PositionPreset::Right))),
            ("emotion", Some(("smile", PositionPreset::Center))),
            ("scene before", Some(("neutral", PositionPreset::Center))),
        ];
        for (what, change) in running {
            sprite_anims_reset();
            let (expression, preset) = change.unwrap_or(("neutral", PositionPreset::Center));
            if change.is_some() {
                // Both came over from the scene before.
                let mut visual = vn_core::story::VisualState::default();
                for id in ["anna", "bob"] {
                    visual.show_sprite(id, visible_sprite("neutral", at(PositionPreset::Center)));
                }
                sprites_sync(&visual);
                show("anna", expression, at(preset), true);
            } else {
                show("anna", expression, at(preset), false);
                show("bob", "neutral", at(PositionPreset::Center), false);
            }
            assert_eq!(order(), ["anna", "bob"], "{what}: the layer is kept");
            sprite_anims_tick(400.0, false);
            let before = pose();
            assert_eq!(before.is_some(), what != "scene before", "{what}");

            show("anna", expression, at(preset), false);
            assert_eq!(order(), ["bob", "anna"], "{what}: to the front");
            assert_eq!(pose(), before, "{what}: goes on from where it was");
            sprite_anims_tick(100.0, false);
            show("bob", "neutral", at(PositionPreset::Center), false);
            let before = pose();
            show("anna", expression, at(preset), true);
            assert_eq!(order(), ["anna", "bob"], "{what}: marked, stays behind");
            assert_eq!(pose(), before, "{what}");
        }
        // Hidden and shown again: a new entrance, in front even with the mark.
        sprite_hide("anna".into(), &long, true);
        show("anna", "neutral", at(PositionPreset::Center), true);
        assert_eq!(order(), ["bob", "anna"]);
        sprite_anims_reset();
    }

    #[test]
    fn sprite_render_order_keeps_hidden_middle_sprite_in_its_z_slot() {
        use std::collections::BTreeSet;
        sprite_anims_reset();
        let mut visual = vn_core::story::VisualState::default();
        for id in ["anna", "bob"] {
            visual.show_sprite(
                id,
                visible_sprite("neutral", Position::Preset(PositionPreset::Center)),
            );
        }
        let last: Vec<String> = ["anna", "mira", "bob"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let exiting: BTreeSet<String> = ["mira".to_string()].into_iter().collect();
        let order = sprite_render_order(&visual, &last, &exiting);
        assert_eq!(
            order,
            vec![
                ("anna".to_string(), false),
                ("mira".to_string(), true),
                ("bob".to_string(), false),
            ]
        );
    }

    #[test]
    fn show_zoom_ignores_scale_to_and_settles_at_scale_one() {
        use vn_core::model::TransitionKind;
        sprite_anims_reset();
        let mut zoom = eres(TransitionKind::Zoom, 1000.0);
        zoom.scale_from = 0.4;
        zoom.scale_to = 1.2;
        zoom.scale_from_explicit = true;
        zoom.scale_to_explicit = true;
        sprite_show(
            "anna".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Center),
            1.0,
            None,
            &zoom,
            &zoom,
            &zoom,
            false,
            false,
        );
        sprite_anims_tick(500.0, false);
        let mid = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().frame());
        assert!(
            (mid.scale - 0.7).abs() < 1e-4,
            "scale_from->1.0 mid: {}",
            mid.scale
        );
        SPRITE_ANIMS.with(|c| {
            let mut map = c.borrow_mut();
            map.get_mut("anna").unwrap().trans.tick(500.0, false);
        });
        let last = SPRITE_ANIMS.with(|c| c.borrow().get("anna").unwrap().frame());
        assert!(
            (last.scale - 1.0).abs() < 1e-4,
            "last frame scale: {}",
            last.scale
        );
        sprite_anims_tick(0.0, false);
        assert!(!SPRITE_ANIMS.with(|c| c.borrow().contains_key("anna")));
        let settled = crate::element_transitions::ElementFrame::default();
        assert!(
            (settled.scale - last.scale).abs() < 1e-4,
            "no snap after finish: settled {} last {}",
            settled.scale,
            last.scale
        );

        // Insert show ignores scale_to too and settles at scale 1.0.
        INSERTS.with(|c| c.borrow_mut().clear());
        let mut patch = tpatch(TransitionKind::Zoom, 1000.0, false, true);
        patch.scale_from = Some(0.4);
        patch.scale_to = Some(1.3);
        let fallback = vn_core::model::Transition::default();
        insert_show(test_insert("mug", 0.5), Some(patch), &fallback, false);
        inserts_tick(500.0, false);
        let imid = INSERTS.with(|c| c.borrow()[0].trans.frame());
        assert!((imid.scale - 0.7).abs() < 1e-4);
        inserts_tick(500.0, false);
        inserts_tick(1.0, false);
        let isettled = INSERTS.with(|c| c.borrow()[0].trans.frame());
        assert!((isettled.scale - 1.0).abs() < 1e-4);

        // Hide still uses explicit scale_to exactly.
        sprite_anims_reset();
        let plain = eres(TransitionKind::None, 0.0);
        sprite_show(
            "mira".into(),
            "neutral".into(),
            Position::Preset(PositionPreset::Center),
            1.0,
            None,
            &plain,
            &plain,
            &plain,
            true,
            false,
        );
        let mut hide = eres(TransitionKind::Zoom, 1000.0);
        hide.scale_from = 0.8;
        hide.scale_to = 0.5;
        hide.scale_from_explicit = true;
        hide.scale_to_explicit = true;
        sprite_hide("mira".into(), &hide, false);
        sprite_anims_tick(500.0, false);
        let hmid = SPRITE_ANIMS.with(|c| c.borrow().get("mira").unwrap().frame());
        assert!((hmid.scale - 0.65).abs() < 1e-4, "hide mid: {}", hmid.scale);
        SPRITE_ANIMS.with(|c| {
            let mut map = c.borrow_mut();
            map.get_mut("mira").unwrap().trans.tick(500.0, false);
        });
        let hlast = SPRITE_ANIMS.with(|c| c.borrow().get("mira").unwrap().frame());
        assert!(
            (hlast.scale - 0.5).abs() < 1e-4,
            "hide exact scale_to: {}",
            hlast.scale
        );
    }

    #[test]
    fn animated_sprite_expression_mid_transition_draws_old_and_new_animation() {
        use crate::element_transitions::{ElementContext, ElementState, ElementTransition};
        use vn_core::model::TransitionKind;
        let manifest = parse_manifest(include_bytes!(
            "../tests/fixtures/animations/animations.json"
        ))
        .expect("fixture manifest");
        let old_asset = "assets/images/old.anim.json";
        let new_asset = "assets/images/new.anim.json";
        assert!(manifest.animations.contains_key(old_asset));
        assert!(manifest.animations.contains_key(new_asset));
        let expr = eres(TransitionKind::Dissolve, 400.0);
        let mut t = ElementTransition::start(
            expr,
            ElementContext::Expression,
            ElementState::default(),
            ElementState::default(),
            false,
        );
        t.tick(200.0, false);
        let frame = t.frame();
        let layers = sprite_anim_layers("anna", new_asset, Some(old_asset), &frame);
        assert_eq!(
            layers.len(),
            2,
            "mid crossfade draws old and new: {layers:?}"
        );
        assert!(layers[0].old);
        assert_eq!(layers[0].asset, old_asset);
        assert!(
            (layers[0].alpha - 1.0).abs() < 1e-4,
            "old opaque underneath"
        );
        let new_layer = layers.iter().find(|l| !l.old).expect("new layer");
        assert_eq!(new_layer.asset, new_asset);
        assert!((new_layer.alpha - 0.5).abs() < 1e-4);
        assert_ne!(
            layers[0].rep, new_layer.rep,
            "old and new animations use separate clocks"
        );
        assert_eq!(layers[0].rep, "sprite:anna:old");
        assert_eq!(new_layer.rep, "sprite:anna");
    }

    #[test]
    fn hotspot_appear_and_hover_resolution_uses_step_override_theme_deep_and_ignores_wait() {
        use std::collections::BTreeMap;
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            format!(
                r#"{{"format_version":{},"title":"T","start_scene":"s"}}"#,
                vn_core::FORMAT_VERSION
            ),
        );
        files.insert(
            "scenes/s.json".to_string(),
            r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
                {"id":"scan","type":"hotspots",
                 "appear_transition":{"kind":"zoom","duration_ms":300,"wait":true},
                 "hotspots":[{"id":"door","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":"continue"}]}
            ],"exit":{"type":"end"}}"#
                .to_string(),
        );
        let project = vn_core::Project::from_files(files).unwrap();
        let mut story = Story::new(&project).unwrap();
        let event = story.advance();
        assert!(matches!(event, Event::Hotspots { .. }));
        let mut theme = Theme::default();
        theme.hotspots.appear_transition.kind = vn_core::theme::TransitionKind::Fade;
        theme.hotspots.appear_transition.duration_ms = 50.0;
        theme.hotspots.hover_transition.kind = vn_core::theme::TransitionKind::Dissolve;
        theme.hotspots.hover_transition.duration_ms = 150.0;
        let (appear, hover) = hotspots_ui::resolved_hotspot_transitions(&story, &theme);
        assert_eq!(appear.kind, vn_core::model::TransitionKind::Zoom);
        assert_eq!(appear.duration_ms, 300.0);
        assert!(!appear.wait, "wait is ignored on hotspots");
        assert_eq!(hover.kind, vn_core::model::TransitionKind::Dissolve);
        assert_eq!(hover.duration_ms, 150.0);
        assert!(!hover.wait);
    }

    #[test]
    fn player_font_cycle_skips_fontless_choices_and_wraps() {
        let mut theme = Theme::default();
        theme.fonts.player_choices = vec![
            vn_core::theme::PlayerFontChoice {
                id: "default".into(),
                label: "Default".into(),
                ..Default::default()
            },
            vn_core::theme::PlayerFontChoice {
                id: "reader".into(),
                label: "Reader".into(),
                path: Some("assets/fonts/reader.ttf".into()),
                ..Default::default()
            },
            vn_core::theme::PlayerFontChoice {
                id: "serif".into(),
                label: "Serif".into(),
                path: Some("assets/fonts/serif.ttf".into()),
                ..Default::default()
            },
        ];
        let mut settings = Settings::default();
        assert_eq!(settings.player_font, None);
        cycle_player_font(&mut settings, &theme);
        assert_eq!(settings.player_font.as_deref(), Some("reader"));
        cycle_player_font(&mut settings, &theme);
        assert_eq!(settings.player_font.as_deref(), Some("serif"));
        cycle_player_font(&mut settings, &theme);
        assert_eq!(settings.player_font, None, "wraps back to role fonts");
    }

    #[test]
    fn player_font_change_triggers_relayout_path() {
        let mut settings = Settings::default();
        let mut last = settings.player_font.clone();
        assert!(!player_font_changed(&mut last, &settings));
        settings.player_font = Some("sans".into());
        assert!(player_font_changed(&mut last, &settings));
        assert!(!player_font_changed(&mut last, &settings));
        settings.player_font = None;
        assert!(player_font_changed(&mut last, &settings));
    }

    #[test]
    fn player_font_choice_resolution_falls_back_to_base() {
        use std::collections::BTreeMap;
        let choices = BTreeMap::from([("sans".to_string(), 1), ("serif".to_string(), 2)]);
        assert_eq!(selected_choice(&choices, Some("sans")), Some("sans"));
        assert_eq!(selected_choice(&choices, Some("removed")), None);
        assert_eq!(selected_choice(&choices, None), None);
    }

    #[test]
    fn skip_after_choice_stops_or_continues_by_setting() {
        assert!(skip_after_choice(true, true));
        assert!(!skip_after_choice(true, false));
        assert!(!skip_after_choice(false, true));
        let mut settings = Settings::default();
        assert!(!settings.skip_after_choices);
        toggle_setting(&mut settings, 12);
        assert!(settings.skip_after_choices);
        assert!(skip_after_choice(true, settings.skip_after_choices));
    }

    #[test]
    fn text_scale_cycles_one_to_one_point_five() {
        let mut settings = Settings::default();
        assert_eq!(settings.text_scale, 1.0);
        toggle_setting(&mut settings, 13);
        assert_eq!(settings.text_scale, 1.25);
        toggle_setting(&mut settings, 13);
        assert_eq!(settings.text_scale, 1.5);
        toggle_setting(&mut settings, 13);
        assert_eq!(settings.text_scale, 1.0);
    }

    #[test]
    fn quick_bar_press_is_absorbed_and_does_not_advance() {
        assert!(quick_press_absorbed(true, true));
        assert!(!quick_press_absorbed(true, false));
        assert!(!quick_press_absorbed(false, true));
        assert!(!quick_press_absorbed(false, false));
    }

    #[test]
    fn save_pages_mapping_for_2x3x10_and_3x3_layouts() {
        use vn_core::theme::Theme;
        let mut theme = Theme::default();
        theme.save_slots.pages.enabled = true;
        theme.save_slots.columns = 2;
        theme.save_slots.rows = 3;
        theme.save_slots.pages.manual_pages = 10;
        let pages = save_pages(&theme);
        assert_eq!(pages.len(), 12);
        assert_eq!(pages[0], SavePage::Auto);
        assert_eq!(pages[1], SavePage::Quick);
        assert_eq!(pages[2], SavePage::Manual(1));
        assert_eq!(pages[11], SavePage::Manual(10));
        assert_eq!(save_per_page(&theme), 6);
        assert_eq!(manual_slot_count(&theme), 60);
        assert_eq!(page_slot_number(&theme, SavePage::Manual(1), 0), Some(1));
        assert_eq!(page_slot_number(&theme, SavePage::Manual(1), 5), Some(6));
        assert_eq!(page_slot_number(&theme, SavePage::Manual(2), 0), Some(7));
        assert_eq!(page_slot_number(&theme, SavePage::Manual(10), 5), Some(60));
        assert_eq!(page_slot_number(&theme, SavePage::Manual(1), 6), None);
        assert_eq!(storage::slot_page_index(7, 6), Some((2, 1)));
        assert_eq!(storage::slot_page_index(60, 6), Some((10, 6)));

        // 3×3 grid: 9 per page; a 3×3×10 layout clamps the manual slots at 60.
        theme.save_slots.columns = 3;
        theme.save_slots.rows = 3;
        assert_eq!(save_per_page(&theme), 9);
        assert_eq!(manual_slot_count(&theme), 60);
        assert_eq!(page_slot_number(&theme, SavePage::Manual(1), 8), Some(9));
        assert_eq!(page_slot_number(&theme, SavePage::Manual(2), 0), Some(10));
        assert_eq!(page_slot_number(&theme, SavePage::Manual(7), 0), Some(55));
        assert_eq!(page_slot_number(&theme, SavePage::Manual(7), 5), Some(60));
        assert_eq!(page_slot_number(&theme, SavePage::Manual(7), 6), None);
        theme.save_slots.pages.manual_pages = 6;
        assert_eq!(manual_slot_count(&theme), 54);
        assert_eq!(page_slot_number(&theme, SavePage::Manual(6), 8), Some(54));

        // include order is honoured and pages disabled yields no page list.
        theme.save_slots.pages.include = vec!["manual".into(), "quick".into(), "auto".into()];
        let ordered = save_pages(&theme);
        assert_eq!(ordered.first(), Some(&SavePage::Manual(1)));
        assert_eq!(ordered.last(), Some(&SavePage::Auto));
        assert_eq!(default_save_page(&theme), 0);
        theme.save_slots.pages.enabled = false;
        assert!(save_pages(&theme).is_empty());
        assert_eq!(manual_slot_count(&theme), SLOT_COUNT);
        assert_eq!(default_save_page(&theme), 0);
    }

    #[test]
    fn page_a_refuses_save_and_is_load_only_when_present() {
        use vn_core::theme::Theme;
        let mut theme = Theme::default();
        theme.save_slots.pages.enabled = true;
        theme.save_slots.columns = 2;
        theme.save_slots.rows = 3;
        assert!(!page_save_allowed(SavePage::Auto));
        assert!(page_save_allowed(SavePage::Quick));
        assert!(page_save_allowed(SavePage::Manual(1)));
        assert!(!page_slot_enabled(false, SavePage::Auto, true, &theme, 0));
        assert!(page_slot_enabled(true, SavePage::Auto, true, &theme, 0));
        assert!(!page_slot_enabled(true, SavePage::Auto, false, &theme, 0));
        assert!(page_slot_enabled(false, SavePage::Quick, false, &theme, 0));
        assert!(!page_slot_enabled(true, SavePage::Quick, false, &theme, 0));
        assert!(page_slot_enabled(
            true,
            SavePage::Manual(1),
            true,
            &theme,
            0
        ));
        assert!(!page_slot_enabled(
            true,
            SavePage::Manual(1),
            false,
            &theme,
            0
        ));
        // Out-of-range manual cells (above 60 slots) are never enabled.
        assert!(!page_slot_enabled(
            false,
            SavePage::Manual(10),
            false,
            &theme,
            6
        ));
    }

    #[test]
    fn aux_thumbnail_capture_decision_respects_transition_skip_pending_and_hides_ui() {
        // Pending + no transition + not skipping: capture once and hide UI.
        let due = aux_thumbnail_capture_decision(true, false, false);
        assert!(due.capture);
        assert!(due.hide_ui, "capture frame hides menu/toasts");
        // Active scene/bg transition blocks the capture (pending stays queued).
        let waiting = aux_thumbnail_capture_decision(true, true, false);
        assert!(!waiting.capture);
        assert!(!waiting.hide_ui);
        // Skip (Ctrl/Skip toggle) blocks the capture until skip stops.
        let skipping = aux_thumbnail_capture_decision(true, false, true);
        assert!(!skipping.capture);
        assert!(!skipping.hide_ui);
        // No pending work: no capture.
        let idle = aux_thumbnail_capture_decision(false, false, false);
        assert!(!idle.capture);
        assert!(!idle.hide_ui);
        // Repeated scene-change saves dedupe to one pending Auto target: last
        // state wins, captured once when skip stops.
        let _ = take_aux_thumbnails();
        queue_aux_thumbnail(AuxThumbTarget::Auto);
        queue_aux_thumbnail(AuxThumbTarget::Auto);
        assert_eq!(take_aux_thumbnails(), vec![AuxThumbTarget::Auto]);
        assert!(!aux_thumbnails_pending());
    }

    #[test]
    fn quick_save_writes_capped_thumbnail_and_falls_back_to_slot_on_quota() {
        use vn_core::save::{SaveSlot, SAVE_FORMAT_VERSION};
        use vn_core::story::StoryState;
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("vn-quick-thumb-{}-{nanos}", std::process::id()));
        let mut store = Store::at(&dir, "quick-thumb");
        let mk = |preview: &str, timestamp: i64| SaveSlot {
            format_version: SAVE_FORMAT_VERSION,
            story_state: StoryState {
                scene: "s1".into(),
                step: 0,
                step_id: None,
                variables: Default::default(),
                visual: Default::default(),
                backlog: Vec::new(),
                pending: None,
                pending_hotspots: None,
                examine: None,
                visited_hotspots: Default::default(),
                finished: false,
                stuck: None,
            },
            scene_title: "Scene".into(),
            line_preview: Some(preview.into()),
            timestamp,
            thumbnail: None,
        };
        let frame = image::RgbaImage::from_fn(1920, 1080, |x, y| {
            image::Rgba([(x % 251) as u8, (y % 241) as u8, ((x + y) % 239) as u8, 255])
        });
        let thumb = crate::thumbnail::encode_frame_for_size(&frame, true).expect("thumb");
        assert!(thumb.len() <= crate::thumbnail::LARGE_CAP_BYTES);
        // F5-style two-phase save: slot first, deferred frame capture queued.
        store.save_quick(&mk("quick", 10)).unwrap();
        queue_aux_thumbnail(AuxThumbTarget::Quick);
        assert!(aux_thumbnails_pending());
        assert_eq!(
            take_aux_thumbnails(),
            vec![AuxThumbTarget::Quick],
            "quick save queues its thumbnail capture"
        );
        store_aux_thumbnail(AuxThumbTarget::Quick, Some(&thumb), &store).unwrap();
        let stored = store.load_quick_thumbnail().expect("quick thumbnail");
        assert_eq!(&stored[..2], &[0xFF, 0xD8], "JPEG thumbnail");
        assert!(stored.len() <= crate::thumbnail::LARGE_CAP_BYTES);
        assert_eq!(stored, thumb);
        assert_eq!(
            store.load_quick().unwrap().line_preview.as_deref(),
            Some("quick")
        );

        // Old quick save without a thumbnail still loads.
        store.clear_quick_thumbnail();
        store.save_quick(&mk("old-quick", 20)).unwrap();
        assert_eq!(
            store.load_quick().unwrap().line_preview.as_deref(),
            Some("old-quick")
        );
        assert!(store.load_quick_thumbnail().is_none());

        // Quota failure keeps the quick slot, drops the thumbnail.
        store.save_quick(&mk("quick2", 30)).unwrap();
        store.set_fail_thumbnail_writes(true);
        let error = store_aux_thumbnail(AuxThumbTarget::Quick, Some(&thumb), &store)
            .expect_err("quota failure");
        assert!(error.to_string().contains("storage is full"), "{error}");
        assert_eq!(
            store.load_quick().unwrap().line_preview.as_deref(),
            Some("quick2")
        );
        assert!(store.load_quick_thumbnail().is_none());
        store.set_fail_thumbnail_writes(false);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn auto_save_writes_on_scene_change_and_after_choice_without_touching_manual_quick() {
        use std::collections::BTreeMap;
        use vn_core::save::{SaveSlot, SAVE_FORMAT_VERSION};
        use vn_core::story::{Event, StoryState};
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            format!(
                r#"{{"format_version":{},"title":"Auto","start_scene":"s1"}}"#,
                vn_core::FORMAT_VERSION
            ),
        );
        files.insert(
            "scenes/s1.json".to_string(),
            r#"{"id":"s1","title":"Scene One","graph_pos":{"x":0.0,"y":0.0},"steps":[
                {"id":"l1","type":"line","text":"one"},
                {"id":"c1","type":"choice","options":[{"label":"Stay","then":"continue"}]},
                {"id":"l2","type":"line","text":"after choice"},
                {"id":"j1","type":"jump","to":"s2"}
            ],"exit":{"type":"end"}}"#
                .into(),
        );
        files.insert(
            "scenes/s2.json".to_string(),
            r#"{"id":"s2","title":"Scene Two","graph_pos":{"x":0.0,"y":0.0},"steps":[
                {"id":"l3","type":"line","text":"two"}
            ],"exit":{"type":"end"}}"#
                .into(),
        );
        let project = vn_core::Project::from_files(files).unwrap();
        let mut story = Story::new(&project).unwrap();

        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("vn-auto-save-{}-{nanos}", std::process::id()));
        let mut store = Store::at(&dir, "auto-test");
        let mk = |preview: &str, timestamp: i64| SaveSlot {
            format_version: SAVE_FORMAT_VERSION,
            story_state: StoryState {
                scene: "s1".into(),
                step: 0,
                step_id: None,
                variables: Default::default(),
                visual: Default::default(),
                backlog: Vec::new(),
                pending: None,
                pending_hotspots: None,
                examine: None,
                visited_hotspots: Default::default(),
                finished: false,
                stuck: None,
            },
            scene_title: "Manual".into(),
            line_preview: Some(preview.into()),
            timestamp,
            thumbnail: None,
        };
        store.save_slot(1, &mk("manual", 10)).unwrap();
        store.save_quick(&mk("quick", 20)).unwrap();

        // Line events never trigger the scene-change hook.
        let line_event = story.advance();
        assert!(matches!(line_event, Event::Line { .. }));
        assert!(!auto_save_due(
            AutoSaveTrigger::SceneChange,
            Some(&line_event)
        ));
        assert!(!run_auto_save(
            AutoSaveTrigger::SceneChange,
            Some(&line_event),
            &story,
            &store,
            false
        ));
        assert!(store.load_auto().is_none());

        // Choice: the choice branch of apply runs the Choice trigger.
        let choice_event = story.advance();
        assert!(matches!(choice_event, Event::Choice { .. }));
        assert!(!auto_save_due(
            AutoSaveTrigger::SceneChange,
            Some(&choice_event)
        ));
        story.choose(0).unwrap();
        assert!(auto_save_due(AutoSaveTrigger::Choice, None));
        // Capture a capped thumbnail like the runtime path and verify it is
        // stored with the auto slot.
        let frame = image::RgbaImage::from_fn(1920, 1080, |x, y| {
            image::Rgba([(x % 251) as u8, (y % 241) as u8, ((x + y) % 239) as u8, 255])
        });
        let thumb = crate::thumbnail::encode_frame_for_size(&frame, false).expect("thumb");
        assert!(thumb.len() <= crate::thumbnail::SMALL_CAP_BYTES);
        assert!(run_auto_save(
            AutoSaveTrigger::Choice,
            None,
            &story,
            &store,
            true
        ));
        let after_choice = store.load_auto().expect("auto-save after choice");
        assert_eq!(after_choice.scene_title, "Scene One");
        assert_eq!(
            take_aux_thumbnails(),
            vec![AuxThumbTarget::Auto],
            "auto-save queues its thumbnail capture"
        );
        store_aux_thumbnail(AuxThumbTarget::Auto, Some(&thumb), &store).unwrap();
        let stored_thumb = store.load_auto_thumbnail().expect("auto thumbnail saved");
        assert_eq!(&stored_thumb[..2], &[0xFF, 0xD8], "JPEG thumbnail");
        assert!(stored_thumb.len() <= crate::thumbnail::SMALL_CAP_BYTES);
        assert_eq!(stored_thumb, thumb);

        // Scene change: the pump event loop runs the SceneChange trigger.
        assert!(matches!(story.advance(), Event::Line { .. }));
        let scene_event = story.advance();
        assert!(matches!(scene_event, Event::SceneChange { .. }));
        assert!(auto_save_due(
            AutoSaveTrigger::SceneChange,
            Some(&scene_event)
        ));
        assert!(run_auto_save(
            AutoSaveTrigger::SceneChange,
            Some(&scene_event),
            &story,
            &store,
            true
        ));
        assert_eq!(take_aux_thumbnails(), vec![AuxThumbTarget::Auto]);
        let after_scene = store.load_auto().expect("auto-save after scene change");
        assert_eq!(after_scene.scene_title, "Scene Two");
        assert_eq!(after_scene.story_state.scene, "s2");

        // Manual and quick saves are untouched by auto-save.
        assert_eq!(
            store.load_slot(1).unwrap().line_preview.as_deref(),
            Some("manual")
        );
        assert_eq!(
            store.load_quick().unwrap().line_preview.as_deref(),
            Some("quick")
        );
        assert_eq!(store.list_slots().len(), 1);
        // Auto is the latest save for Continue.
        assert_eq!(store.latest_slot().unwrap().1.story_state.scene, "s2");

        // Thumbnail quota failure keeps the auto slot, drops the thumbnail and
        // records the error for the main-loop toast.
        assert!(run_auto_save(
            AutoSaveTrigger::Choice,
            None,
            &story,
            &store,
            true
        ));
        assert_eq!(take_aux_thumbnails(), vec![AuxThumbTarget::Auto]);
        store.set_fail_thumbnail_writes(true);
        let error = store_aux_thumbnail(AuxThumbTarget::Auto, Some(&thumb), &store)
            .expect_err("quota failure");
        assert!(error.to_string().contains("storage is full"), "{error}");
        assert_eq!(
            store.load_auto().unwrap().story_state.scene,
            "s2",
            "auto slot kept with new state"
        );
        assert!(
            store.load_auto_thumbnail().is_none(),
            "stale thumbnail cleared"
        );
        store.set_fail_thumbnail_writes(false);

        // Slot write failure keeps the previous auto slot and reports the error.
        store.set_fail_auto_writes(true);
        assert!(!run_auto_save(
            AutoSaveTrigger::Choice,
            None,
            &story,
            &store,
            true
        ));
        assert!(
            take_aux_thumbnails().is_empty(),
            "no capture queued on save failure"
        );
        let error = take_auto_save_error().expect("auto-save error reported");
        assert!(error.contains("storage is full"), "{error}");
        assert!(take_auto_save_error().is_none(), "error reported once");
        assert_eq!(
            store.load_auto().unwrap().story_state.scene,
            "s2",
            "failed auto-save leaves the previous auto slot"
        );
        store.set_fail_auto_writes(false);
        std::fs::remove_dir_all(&dir).ok();
    }
    #[test]
    fn help_extras_and_credits_title_actions_follow_screens_content() {
        use vn_core::screens::Screens;
        let mut theme = Theme::default();
        theme.title.buttons = [
            TitleAction::NewGame,
            TitleAction::Extras,
            TitleAction::Help,
            TitleAction::Credits,
        ]
        .into_iter()
        .map(|action| vn_core::theme::TitleButton {
            action,
            label: None,
            show: true,
        })
        .collect();
        let actions_for = |screens: Option<&Screens>| {
            title_actions(&theme, false, false, screens)
                .into_iter()
                .map(|(action, _)| action)
                .collect::<Vec<_>>()
        };
        // No screens.json / empty content: Extras, Help and Credits hidden.
        assert_eq!(actions_for(None), vec![TitleAction::NewGame]);
        let empty = Screens::default();
        assert_eq!(actions_for(Some(&empty)), vec![TitleAction::NewGame]);
        // Content makes the matching actions visible.
        let help_only = Screens::from_json(
            r#"{"screens_version":1,"help":[{"id":"keys","title":"Keys","rows":[{"keys":"Enter","action":"Advance"}]}]}"#,
        )
        .unwrap();
        assert_eq!(
            actions_for(Some(&help_only)),
            vec![TitleAction::NewGame, TitleAction::Help]
        );
        let credits_and_achievements = Screens::from_json(
            r#"{"screens_version":1,"credits":[{"id":"c","title":"Credits","sections":[{"heading":"H","body":"B"}]}],"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[]}}]}"#,
        )
        .unwrap();
        assert_eq!(
            actions_for(Some(&credits_and_achievements)),
            vec![
                TitleAction::NewGame,
                TitleAction::Extras,
                TitleAction::Credits
            ]
        );
        // Pause menu exposes Extras only when an Extras collection exists, and
        // Help only when help content exists (after Extras, before Settings).
        let pause_labels = |screens: Option<&Screens>| pause_actions(&theme, screens);
        let pause_actions_only = |screens: Option<&Screens>| {
            pause_labels(screens)
                .into_iter()
                .map(|(action, _)| action)
                .collect::<Vec<_>>()
        };
        assert_eq!(
            pause_actions_only(None),
            vec![
                PauseAction::Resume,
                PauseAction::Save,
                PauseAction::Load,
                PauseAction::Backlog,
                PauseAction::Settings,
                PauseAction::Title
            ]
        );
        assert_eq!(pause_actions_only(Some(&empty)), pause_actions_only(None));
        let empty_fixture = Screens::from_json(r#"{"screens_version":1,"help":[]}"#).unwrap();
        assert_eq!(
            pause_actions_only(Some(&empty_fixture)),
            pause_actions_only(None)
        );
        let help_pause = pause_actions_only(Some(&help_only));
        assert!(!help_pause.contains(&PauseAction::Extras));
        assert_eq!(
            help_pause,
            vec![
                PauseAction::Resume,
                PauseAction::Save,
                PauseAction::Load,
                PauseAction::Backlog,
                PauseAction::Help,
                PauseAction::Settings,
                PauseAction::Title
            ]
        );
        let extra_pause = pause_actions_only(Some(&credits_and_achievements));
        assert!(extra_pause.contains(&PauseAction::Extras));
        assert!(!extra_pause.contains(&PauseAction::Help));
        assert!(
            extra_pause.iter().position(|a| *a == PauseAction::Extras)
                < extra_pause.iter().position(|a| *a == PauseAction::Settings)
        );
        assert!(
            help_pause.iter().position(|a| *a == PauseAction::Help)
                < help_pause.iter().position(|a| *a == PauseAction::Settings)
        );
        // Both Extras and Help present: Extras before Help before Settings.
        let extras_and_help = Screens::from_json(
            r#"{"screens_version":1,"help":[{"id":"keys","title":"Keys","rows":[{"keys":"Enter","action":"Advance"}]}],"credits":[{"id":"c","title":"Credits","sections":[{"heading":"H","body":"B"}]}]}"#,
        )
        .unwrap();
        assert_eq!(
            pause_actions_only(Some(&extras_and_help)),
            vec![
                PauseAction::Resume,
                PauseAction::Save,
                PauseAction::Load,
                PauseAction::Backlog,
                PauseAction::Extras,
                PauseAction::Help,
                PauseAction::Settings,
                PauseAction::Title
            ]
        );
    }

    #[test]
    fn load_clears_pending_aux_thumbnail_capture() {
        let _ = take_aux_thumbnails();
        QUICK_SAVED_TOAST_PENDING.with(|cell| cell.set(false));
        queue_aux_thumbnail(AuxThumbTarget::Auto);
        queue_aux_thumbnail(AuxThumbTarget::Quick);
        QUICK_SAVED_TOAST_PENDING.with(|cell| cell.set(true));
        assert!(aux_thumbnails_pending());
        // What load_slot calls for F9 / Load / Continue.
        clear_aux_thumbnails();
        assert!(!aux_thumbnails_pending());
        assert!(take_aux_thumbnails().is_empty());
        assert!(!QUICK_SAVED_TOAST_PENDING.with(|cell| cell.get()));
    }

    #[test]
    fn asset_authors_page_follows_the_artists_credits_only_when_packed() {
        use std::collections::BTreeMap;
        let pack = |theme: &str| {
            let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
            files.insert(
                "project.json".into(),
                br#"{"format_version":10,"title":"Credits","start_scene":"s","assets":{"assets/images/bg.png":{"licence":"cc_by","author":"Jane Doe"}}}"#.to_vec(),
            );
            files.insert(
                "scenes/s.json".into(),
                br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"id":"l","type":"line","text":"hi"}],"exit":{"type":"end"}}"#.to_vec(),
            );
            files.insert(
                "screens.json".into(),
                br#"{"screens_version":1,"credits":[{"id":"c","title":"Credits","sections":[{"heading":"Story","body":"By us"}]}]}"#.to_vec(),
            );
            files.insert("theme.json".into(), theme.as_bytes().to_vec());
            Bundle::open(&vn_export::pack_project(files).unwrap()).unwrap()
        };
        // No file: the same pages as before.
        let off = pack(r#"{"theme_version":4}"#);
        let credits = &off.screens().unwrap().credits;
        assert_eq!(credits.len(), 1);
        assert!(off
            .read(vn_core::credits::ASSET_CREDITS_FILE)
            .unwrap()
            .is_none());

        let on = pack(r#"{"theme_version":4,"extras":{"credits":{"asset_credits":true}}}"#);
        let screens = on.screens().unwrap();
        assert!(screens_ui::credits_available(Some(screens)));
        let ids: Vec<&str> = screens
            .credits
            .iter()
            .map(|page| page.id.as_str())
            .collect();
        assert_eq!(ids, ["c", vn_core::credits::ASSET_CREDITS_PAGE_ID]);
        assert_eq!(screens.credits[1].title, "Asset credits");
        assert_eq!(screens.credits[1].sections[0].heading, "CC BY 4.0");
        assert_eq!(screens.credits[1].sections[0].body, "Jane Doe — bg");
    }

    #[test]
    fn bundle_with_screens_json_feeds_splash_help_credits_and_extras() {
        use std::collections::BTreeMap;
        assert_eq!(
            crate::SUPPORTED_SCREENS_VERSION,
            1,
            "full screens are supported"
        );
        let mut files: BTreeMap<String, String> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            format!(
                r#"{{"format_version":{},"title":"Screens","start_scene":"s","variables":[{{"id":"met_anna","kind":"bool","default":false}}]}}"#,
                vn_core::FORMAT_VERSION
            ),
        );
        files.insert(
            "scenes/s.json".into(),
            r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"id":"l","type":"line","text":"hi"}],"exit":{"type":"end"}}"#.into(),
        );
        files.insert(
            "screens.json".into(),
            r#"{"screens_version":1,
                "splash":[{"id":"s1","text":"Welcome","duration_ms":500}],
                "help":[{"id":"keys","title":"Keys","rows":[{"keys":"Enter","action":"Advance"}]},
                        {"id":"tips","title":"Tips","rows":[{"keys":"H","action":"Hide"}]}],
                "credits":[{"id":"c","title":"Credits","sections":[{"heading":"Story","body":"By us"}]}],
                "extras_order":["credits","achievements"],
                "achievements":[
                  {"id":"a","title":"Alpha","description":"First","condition":{"all":[{"variable":"met_anna","op":"eq","value":true}]}},
                  {"id":"b","title":"Beta","description":"Second","condition":{"all":[{"variable":"met_anna","op":"eq","value":true}]}},
                  {"id":"c","title":"Secret","description":"Hidden","hidden":true,"condition":{"all":[{"variable":"met_anna","op":"eq","value":true}]}}
                ]}"#.into(),
        );
        let mut bytes: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        for (k, v) in files {
            bytes.insert(k, v.into_bytes());
        }
        let packed = vn_export::pack_project(bytes).expect("packs with screens.json");
        let bundle = Bundle::open(&packed).expect("bundle opens with screens.json");
        let screens = bundle.screens().expect("screens parsed from bundle");
        assert!(screens.splash.len() == 1);
        assert!(screens_ui::splash_start(screens).is_some());
        assert_eq!(
            screens_ui::help_tab_labels(&screens.help),
            vec!["Keys", "Tips"]
        );
        assert_eq!(
            screens_ui::extras_collections(screens),
            vec![
                screens_ui::ExtraCollection::Credits,
                screens_ui::ExtraCollection::Achievements
            ]
        );
        let mut unlocked = std::collections::BTreeSet::new();
        unlocked.insert("a".to_string());
        assert!(matches!(
            screens_ui::achievement_card_view(
                &screens.achievements[0],
                &unlocked,
                &bundle
                    .theme()
                    .cloned()
                    .unwrap_or_default()
                    .extras
                    .achievements
                    .locked_text
            ),
            screens_ui::AchievementCardView::Unlocked { .. }
        ));
        assert_eq!(
            screens_ui::achievement_card_view(&screens.achievements[2], &unlocked, "???"),
            screens_ui::AchievementCardView::LockedHidden {
                title: "???".into()
            }
        );
        assert!(screens_ui::credits_available(Some(screens)));
    }

    #[test]
    fn snapshot_insert_states_come_from_outgoing_visual() {
        let mut visual = vn_core::story::VisualState::default();
        visual.inserts.insert(
            "pic".into(),
            vn_core::model::InsertState {
                insert: "pic".into(),
                asset: Some("assets/images/old.png".into()),
                ..Default::default()
            },
        );
        visual.insert_order.push("pic".into());
        let states = snapshot_insert_states(&visual);
        assert_eq!(states.len(), 1);
        assert_eq!(states[0].insert, "pic");
        assert_eq!(states[0].asset.as_deref(), Some("assets/images/old.png"));
    }

    #[test]
    fn box_text_scale_wraps_inside_inner_width_at_all_scales() {
        let theme = Theme::default();
        let text = "Text scale check: The quick brown fox jumps over the lazy dog. ".repeat(8);
        for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0)] {
            let layout = UiLayout::new(&theme, w, h);
            for scale in [1.0_f64, 1.25, 1.5] {
                let (inner_w, _max_lines, text_size) =
                    dialogue_metrics(&theme, &layout, true, scale);
                assert!(text_size >= layout.font_size(theme.dialogue.text.size));
                let laid = crate::rich_layout::layout(
                    &text,
                    scale,
                    layout.font_size(theme.dialogue.text.size) as f32,
                    inner_w,
                    |_, _, size| size.max(1.0) * 0.55,
                );
                for line in &laid.lines {
                    assert!(
                        line.width <= inner_w + 0.01,
                        "line {} > inner_w {} at {w}x{h} x{scale}",
                        line.width,
                        inner_w
                    );
                }
            }
        }
    }

    #[test]
    fn text_scale_15_to_10_relayout_preserves_page_two_start() {
        use crate::rich_layout::{paginate, paginate_preserving, RevealAnchor};
        let theme = Theme::default();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let text =
            "Text scale check: {i}The quick brown fox{/i} jumps over the lazy dog. ".repeat(5);
        let total = vn_core::rich::plain_text(&text).chars().count();
        let make = |scale: f64| {
            let (inner_w, max_lines, size) = dialogue_metrics(&theme, &layout, true, scale);
            let laid =
                crate::rich_layout::layout(&text, scale, size as f32, inner_w, |_, _, px| {
                    px * 0.55
                });
            (laid.lines, max_lines)
        };
        let (lines15, max15) = make(1.5);
        let old = paginate(lines15, max15);
        assert!(old.len() > 2, "string must have at least page 2");
        let prev_start = old[1]
            .iter()
            .flat_map(|l| l.glyphs.iter())
            .map(|g| g.char_index)
            .min()
            .unwrap();
        let prev_end = old[2]
            .iter()
            .flat_map(|l| l.glyphs.iter())
            .map(|g| g.char_index)
            .min()
            .unwrap_or(total);
        let (lines10, max10) = make(1.0);
        let previous = RevealAnchor {
            revealed: prev_end as f32,
            page_start: prev_start,
            page_end: prev_end,
        };
        let new = paginate_preserving(lines10, max10, total, Some(previous));
        let new_start = new.starts[new.page];
        eprintln!(
            "prev.page_start={prev_start} starts[new_page]={new_start} new_page={}",
            new.page
        );
        assert!(new.pages.len() <= old.len());
        assert!(
            new_start <= prev_start,
            "new page {new_start} must start at or before old page start {prev_start}"
        );
    }

    #[test]
    fn a_long_adv_line_on_more_pages_above_the_quick_menu_loses_no_letter() {
        use crate::rich_layout::{layout, paginate_preserving, RevealAnchor};
        let mut theme = Theme::default();
        theme.dialogue.mode = DialogueMode::Adv;
        let screen = UiLayout::new(&theme, 1280.0, 720.0);
        let text = "A long line of a game made before the words kept clear. ".repeat(14);
        let total = vn_core::rich::plain_text(&text).chars().count();
        let lines = |theme: &Theme| {
            let (width, max_lines, size) = dialogue_metrics(theme, &screen, true, 1.0);
            let laid = layout(&text, 1.0, size as f32, width, |_, _, px| px * 0.55);
            (laid.lines, max_lines)
        };
        let (above, few) = lines(&theme);
        theme.quick_bar.mode = QuickMode::Drawer;
        let (free, many) = lines(&theme);
        assert!(few < many);
        // A save has no page number: the line opens on its first page, whatever
        // page it was saved on, and the pages go on without a gap.
        let opened = paginate_preserving(above.clone(), few, total, None);
        let before = paginate_preserving(free, many, total, None);
        assert!(opened.pages.len() > before.pages.len());
        assert_eq!((opened.page, opened.starts[0]), (0, 0));
        assert_eq!(opened.ends.last(), Some(&total));
        for page in 1..opened.pages.len() {
            assert_eq!(opened.starts[page], opened.ends[page - 1]);
            assert!(opened.pages[page].len() <= few);
        }
        // The reader stays at the words they are on when the pages change.
        for page in 0..before.pages.len() {
            let now = paginate_preserving(
                above.clone(),
                few,
                total,
                Some(RevealAnchor {
                    revealed: before.ends[page] as f32,
                    page_start: before.starts[page],
                    page_end: before.ends[page],
                }),
            );
            assert!(now.starts[now.page] <= before.starts[page]);
            assert!(before.starts[page] < now.ends[now.page]);
        }
    }

    #[test]
    fn outline_offsets_cover_thick_outlines_with_inner_rings() {
        assert!(outline_offsets(0.0, 2.0).is_empty());
        assert!(outline_offsets(-3.0, 2.0).is_empty());
        let thin = outline_offsets(2.0, 2.0);
        let thick = outline_offsets(20.0, 2.88);
        assert!(
            thick.len() > thin.len() * 10,
            "{} vs {}",
            thick.len(),
            thin.len()
        );
        assert!(thick.contains(&(0.0, 0.0)), "centre is covered");
        for (x, y) in &thick {
            let radius = (x * x + y * y).sqrt();
            assert!(radius <= 20.0 + 0.001, "outside radius: {radius}");
        }
        // Thick outlines include inner rings, not only the outer circumference.
        let inner = thick
            .iter()
            .filter(|(x, y)| {
                let radius = (x * x + y * y).sqrt();
                radius > 0.0 && radius < 5.0
            })
            .count();
        assert!(inner >= 3, "expected inner-ring samples, got {inner}");
    }

    #[test]
    fn caption_metrics_come_from_the_caption_style_not_the_dialogue_box() {
        let theme: Theme = serde_json::from_str(
            r#"{"theme_version":4,"captions":{"styles":{"big":{"size":60,"max_width":0.5,"max_height":0.25,"letter_spacing":4}}}}"#,
        )
        .unwrap();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let (width, lines, size, spacing) = caption_metrics(&theme, &layout, Some("big"));
        assert!((width - 640.0).abs() < 0.001);
        assert_eq!(size, 60);
        assert_eq!(lines, ((720.0f32 * 0.25) / (60.0 * 1.25)).floor() as usize);
        assert!((spacing - 4.0).abs() < 0.001);
        // Missing id falls back to "default", then to the built-in caption style.
        let (width, _, size, spacing) = caption_metrics(&theme, &layout, Some("missing"));
        assert!((width - 1280.0 * 0.8).abs() < 0.001);
        assert_eq!(size, 32);
        assert_eq!(spacing, 0.0);
    }

    // ---- The editor's scrub bar: a scene change part-way ----

    #[test]
    fn a_new_look_keeps_the_stage_the_line_and_the_backlog() {
        let project = scene_scrub_project();
        let mut story = Story::new(&project).unwrap();
        while !matches!(story.advance(), vn_core::Event::Line { .. }) {}
        // The state holds the pictures and their order, the effects, the line
        // and the backlog.
        assert_eq!(story.visual().background.as_deref(), Some("bg_a.png"));
        assert_eq!(story.backlog().len(), 1);
        let mut theme = Theme::default();
        theme.dialogue.text.size += 6.0;
        let edited = project.clone();
        let (next, frame) = story_after_swap(&story, true, None, &edited, &theme).unwrap();
        assert_eq!(next.state(), story.state());
        // The line is laid out again with the new look; its words stay.
        match frame {
            Some(crate::preview_states::PreviewFrame::Line(line)) => assert_eq!(line.text, "Hi"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_new_look_keeps_an_open_choice() {
        let project = scene_scrub_project();
        let mut story = Story::new(&project).unwrap();
        while !matches!(story.advance(), vn_core::Event::Choice { .. }) {}
        let (next, frame) =
            story_after_swap(&story, false, None, &project, &Theme::default()).unwrap();
        assert_eq!(next.state(), story.state());
        assert!(next.state().pending.is_some());
        // The answers on show stay as they are.
        assert!(frame.is_none());
    }

    #[test]
    fn a_new_look_shows_every_in_game_state_as_a_fresh_page_does() {
        use crate::preview_states::{setup_for_state, PreviewGameState};
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
        let packed = vn_export::pack_project_dir(&root).expect("demo packs");
        let bundle = Bundle::open(&packed).unwrap();
        let project = bundle.project();
        for state in PreviewGameState::ALL {
            let setup = setup_for_state(project, state).unwrap();
            let shown = Story::from_state(project, setup.state.clone()).unwrap();
            let (next, frame) =
                story_after_swap(&shown, true, Some(&setup), project, &Theme::default()).unwrap();
            assert_eq!(next.state(), shown.state(), "{}", state.id());
            assert_eq!(frame.as_ref(), Some(&setup.frame), "{}", state.id());
        }
        // The first line stands on a background: an empty stage is the bug.
        let setup = setup_for_state(project, PreviewGameState::Normal).unwrap();
        assert!(setup.state.visual.background.is_some());
    }

    #[test]
    fn a_swap_that_removes_the_scene_starts_the_story_again() {
        let project = scene_scrub_project();
        let mut story = Story::start_at(&project, "c").unwrap();
        while !matches!(story.advance(), vn_core::Event::Line { .. }) {}
        // No link leads to `c` any more, and it is gone.
        let mut edited = project.clone();
        edited.scenes.get_mut("b").unwrap().exit = vn_core::model::Exit::End;
        edited.scenes.retain(|id, _| id != "c");
        let (next, frame) =
            story_after_swap(&story, true, None, &edited, &Theme::default()).unwrap();
        assert_eq!(next.state().scene, "a");
        assert!(next.visual().background.is_none());
        assert!(frame.is_none());
    }

    fn scene_scrub_project() -> vn_core::Project {
        use std::collections::BTreeMap;
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            format!(
                r#"{{"format_version":{},"title":"T","start_scene":"a"}}"#,
                vn_core::FORMAT_VERSION
            ),
        );
        files.insert(
            "characters/anna.json".to_string(),
            r#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"a.png"}}"#.to_string(),
        );
        // `a` ends with a dissolve; its second answer has a wipe of its own.
        files.insert(
            "scenes/a.json".to_string(),
            r#"{"id":"a","title":"A","graph_pos":{"x":0.0,"y":0.0},
                "enter_transition":{"kind":"fade","duration_ms":500,"easing":"linear"},
                "exit_transition":{"kind":"dissolve","duration_ms":600,"easing":"linear"},
                "steps":[
                    {"id":"bg","type":"background","asset":"bg_a.png"},
                    {"id":"anna","type":"show","character":"anna","expression":"neutral","position":"center"},
                    {"id":"say","type":"line","text":"Hi"}
                ],
                "exit":{"type":"choice","options":[
                    {"text":"Go","target":"b"},
                    {"text":"Wipe","target":"b","transition":{"kind":"wipe","direction":"left","duration_ms":300,"easing":"linear"}}
                ]}}"#
                .to_string(),
        );
        files.insert(
            "scenes/b.json".to_string(),
            r#"{"id":"b","title":"B","graph_pos":{"x":1.0,"y":0.0},
                "enter_transition":{"kind":"fade","duration_ms":400,"easing":"linear"},
                "steps":[
                    {"id":"bg","type":"background","asset":"bg_b.png"},
                    {"id":"say","type":"line","text":"There"}
                ],
                "exit":{"type":"goto","scene":"c"}}"#
                .to_string(),
        );
        // An animated background comes in under a dissolve.
        files.insert(
            "scenes/c.json".to_string(),
            r#"{"id":"c","title":"C","graph_pos":{"x":2.0,"y":0.0},
                "enter_transition":{"kind":"dissolve","duration_ms":400,"easing":"linear"},
                "steps":[
                    {"id":"bg","type":"background","asset":"assets/images/test.anim.json"},
                    {"id":"say","type":"line","text":"Moving"}
                ],
                "exit":{"type":"goto","scene":"n"}}"#
                .to_string(),
        );
        // A scene that sets no background of its own.
        files.insert(
            "scenes/n.json".to_string(),
            r#"{"id":"n","title":"N","graph_pos":{"x":3.0,"y":0.0},
                "enter_transition":{"kind":"fade","duration_ms":200,"easing":"linear"},
                "steps":[{"id":"say","type":"line","text":"Night"}],
                "exit":{"type":"end"}}"#
                .to_string(),
        );
        vn_core::Project::from_files(files).unwrap()
    }

    fn side<'r>(scene: &'r str, step: &'r str) -> SceneSide<'r> {
        SceneSide {
            scene,
            step,
            lead_in: &[],
        }
    }

    /// `a` leaves for `c` by a jump and for `n` by an answer, both before its
    /// end, where Anna has gone and the background is another one.
    fn middle_ways_project() -> vn_core::Project {
        let mut files = std::collections::BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            format!(
                r#"{{"format_version":{},"title":"T","start_scene":"o","variables":[{{"id":"met","kind":"bool","default":false}}]}}"#,
                vn_core::FORMAT_VERSION
            ),
        );
        for (id, steps, exit) in [
            (
                "o",
                r#"{"id":"bg","type":"background","asset":"bg_o.png"},
                   {"id":"say","type":"line","text":"First"}"#,
                r#"{"type":"goto","scene":"a"}"#,
            ),
            (
                "a",
                r#"{"id":"in","type":"show","character":"anna","expression":"neutral","position":"center"},
                   {"id":"go","type":"jump","to":"c",
                    "when":{"all":[{"variable":"met","op":"eq","value":true}]},
                    "transition":{"kind":"dissolve","duration_ms":700,"easing":"linear"}},
                   {"id":"ask","type":"choice","options":[
                     {"label":"Stay","then":"continue"},
                     {"label":"Go","then":{"goto":"n"},
                      "transition":{"kind":"wipe","duration_ms":300,"easing":"linear"}}]},
                   {"id":"out","type":"hide","character":"anna"},
                   {"id":"late","type":"background","asset":"bg_late.png"},
                   {"id":"end","type":"line","text":"End"}"#,
                r#"{"type":"end"}"#,
            ),
            (
                "c",
                r#"{"id":"say","type":"line","text":"C"}"#,
                r#"{"type":"end"}"#,
            ),
            (
                "n",
                r#"{"id":"say","type":"line","text":"N"}"#,
                r#"{"type":"end"}"#,
            ),
        ] {
            files.insert(
                format!("scenes/{id}.json"),
                format!(
                    r#"{{"id":"{id}","title":"{id}","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{steps}],"exit":{exit}}}"#
                ),
            );
        }
        vn_core::Project::from_files(files).unwrap()
    }

    #[test]
    fn scene_scrub_leaves_from_the_jump_or_the_answer_that_leads_there() {
        let project = middle_ways_project();
        let theme = Theme::default();
        for (to, way, step, option, ms) in [
            ("c", "a:go", "go", None, 700.0),
            ("n", "a:ask", "ask", Some(1), 300.0),
        ] {
            let lead_in = ["o", way];
            let scrub = |t: f64| {
                let from = SceneSide {
                    scene: "a",
                    step,
                    lead_in: &lead_in,
                };
                scene_scrub_moment(
                    &project,
                    Some(from),
                    side(to, "say"),
                    option,
                    t,
                    &theme.transitions,
                )
                .unwrap()
            };
            // The way's own transition, over the stage at that moment: Anna is
            // there, on the background the scene before `a` left.
            let (_, length) = scrub(0.0);
            assert_eq!(length, ms, "{way}");
            let old = SCENE_SNAPSHOT.with(|cell| cell.borrow().clone()).unwrap();
            assert_eq!(old.visual.background.as_deref(), Some("bg_o.png"), "{way}");
            assert!(old.visual.sprite("anna").is_some(), "{way}");
            // The end is the still of the scene it leads to.
            let (story, _) = scrub(ms);
            assert_eq!(story.current_scene(), to);
            let still = settled_story_at(
                &project,
                project.scene(to).unwrap(),
                0,
                StillView::player(&lead_in.map(String::from)),
                &theme.transitions,
            )
            .unwrap()
            .0;
            assert_eq!(story.visual(), still.visual(), "{way}");
            assert!(story.visual().sprite("anna").is_some(), "{way}");
        }
        scrub_clear();
        scene_transition_finish();
    }

    fn held_composite() -> Option<crate::player_transitions::Composite> {
        SCENE_TRANSITION.with(|cell| cell.borrow().as_ref().map(|p| p.composite()))
    }

    #[test]
    fn a_still_with_its_lead_in_opens_on_the_stage_those_scenes_left() {
        // `n` sets no background: led in by `c` (itself led in by `a`, `b`),
        // its still shows `c`'s animated background and Anna from `a`.
        let project = scene_scrub_project();
        let theme = Theme::default();
        let n = project.scene("n").unwrap();
        let lead_in: Vec<String> = ["a", "b", "c"].map(String::from).to_vec();
        let (story, at) = settled_story_at(
            &project,
            n,
            0,
            StillView::player(&lead_in),
            &theme.transitions,
        )
        .unwrap();
        assert_eq!(
            story.visual().background.as_deref(),
            Some("assets/images/test.anim.json")
        );
        assert!(story.visual().sprite("anna").is_some());
        assert_eq!(at.line.map(|line| line.text), Some("Night".into()));
        // Without it (an older editor, or the start scene) the stage is clean.
        let (alone, _) =
            settled_story_at(&project, n, 0, StillView::default(), &theme.transitions).unwrap();
        assert_eq!(alone.visual().background, None);
        assert!(alone.visual().sprite("anna").is_none());
        // A scene with a background of its own keeps it.
        let b = project.scene("b").unwrap();
        let (own, _) = settled_story_at(
            &project,
            b,
            1,
            StillView::player(&["a".to_string()]),
            &theme.transitions,
        )
        .unwrap();
        assert_eq!(own.visual().background.as_deref(), Some("bg_b.png"));
    }

    #[test]
    fn scene_scrub_shows_a_scene_change_at_start_middle_end_and_past_it() {
        let project = scene_scrub_project();
        let theme = Theme::default();
        let scrub = |t: f64| {
            scene_scrub_moment(
                &project,
                Some(side("a", "say")),
                side("b", "say"),
                Some(0),
                t,
                &theme.transitions,
            )
            .unwrap()
        };
        // `a`'s exit wins over `b`'s enter, as in play.
        let (_, length) = scrub(0.0);
        assert_eq!(length, 600.0);
        assert_eq!(scrub_at(), Some(0.0));
        assert_eq!(scene_scrub_elapsed(), Some(0.0));
        let start = held_composite().unwrap();
        assert_eq!((start.old_alpha, start.new_alpha), (1.0, 0.0));
        // The old side is `a`'s last moment, settled.
        let old = SCENE_SNAPSHOT.with(|cell| cell.borrow().clone()).unwrap();
        let a_end = vn_core::story::visual_state_at(&project, "a", 2)
            .unwrap()
            .visual;
        assert_eq!(old.visual, a_end);
        assert_eq!(old.visual.background.as_deref(), Some("bg_a.png"));

        // Half-way: the dissolve keeps the old scene opaque under the new one
        // at half, so the middle is never darker than both (#y7ydvig9).
        scrub(300.0);
        assert_eq!(scene_scrub_elapsed(), Some(300.0));
        let mid = held_composite().unwrap();
        assert!((mid.old_alpha - 1.0).abs() < 1e-6, "old {}", mid.old_alpha);
        assert!((mid.new_alpha - 0.5).abs() < 1e-6, "new {}", mid.new_alpha);
        assert!(mid.backdrop_alpha < 1e-6);

        // The end is `b`'s first moment as play reaches it, with nothing held:
        // its own background, and Anna, who stays across the scene change.
        let (story, _) = scrub(600.0);
        assert!(held_composite().is_none());
        assert!(SCENE_SNAPSHOT.with(|cell| cell.borrow().is_none()));
        assert_eq!(story.current_scene(), "b");
        assert_eq!(story.visual().background.as_deref(), Some("bg_b.png"));
        assert!(story.visual().sprite("anna").is_some());
        let mut play = Story::start_at(&project, "a").unwrap();
        while !matches!(play.advance(), Event::Choice { .. }) {}
        play.choose(0).unwrap();
        while !matches!(play.advance(), Event::Line { .. }) {}
        assert_eq!(story.visual(), play.visual(), "the same as in play");
        assert_eq!(
            CURRENT_BG.with(|cell| cell.borrow().clone()).as_deref(),
            Some("bg_b.png")
        );

        // Past the end stays at the end.
        scrub(9000.0);
        assert_eq!(scrub_at(), Some(600.0));
        assert!(held_composite().is_none());
        scrub_clear();
        scene_transition_finish();
    }

    #[test]
    fn scene_scrub_twice_gives_the_same_frame() {
        let project = scene_scrub_project();
        let theme = Theme::default();
        let scrub = |t: f64| {
            scene_scrub_moment(
                &project,
                Some(side("a", "say")),
                side("b", "say"),
                Some(0),
                t,
                &theme.transitions,
            )
            .unwrap()
        };
        let (first, _) = scrub(250.0);
        let first = first.visual().clone();
        let first_comp = held_composite().unwrap();
        // Something else ran in between: the next scrub settles it first.
        scrub_moment(
            &scrub_project(),
            "s",
            "enter",
            &[],
            100.0,
            &theme.transitions,
        )
        .unwrap();
        scene_scrub_moment(
            &project,
            None,
            side("a", "say"),
            None,
            100.0,
            &theme.transitions,
        )
        .unwrap();
        let (second, _) = scrub(250.0);
        assert_eq!(&first, second.visual());
        assert_eq!(first_comp, held_composite().unwrap());
        assert_eq!(scene_scrub_elapsed(), Some(250.0));
        // The colour of a start from nothing does not linger.
        assert!(SCENE_FROM_COLOR.with(|cell| cell.borrow().is_none()));
        scrub_clear();
        scene_transition_finish();
    }

    #[test]
    fn scene_scrub_follows_the_answer_that_leads_there() {
        let project = scene_scrub_project();
        let theme = Theme::default();
        // The second answer's own wipe wins over the scene's exit.
        let (_, length) = scene_scrub_moment(
            &project,
            Some(side("a", "say")),
            side("b", "say"),
            Some(1),
            150.0,
            &theme.transitions,
        )
        .unwrap();
        assert_eq!(length, 300.0);
        assert_eq!(
            scene_transition_kind(),
            Some(vn_core::model::TransitionKind::Wipe)
        );
        let mid = held_composite().unwrap();
        assert!((mid.wipe - 0.5).abs() < 1e-6, "wipe {}", mid.wipe);
        // No such answer: a plain error, nothing held.
        assert!(scene_scrub_moment(
            &project,
            Some(side("a", "say")),
            side("b", "say"),
            Some(7),
            0.0,
            &theme.transitions,
        )
        .is_err());
        scrub_clear();
        scene_transition_finish();
    }

    #[test]
    fn scene_scrub_of_the_start_scene_comes_from_the_colour() {
        let project = scene_scrub_project();
        let theme = Theme::default();
        let (story, length) = scene_scrub_moment(
            &project,
            None,
            side("a", ""),
            None,
            250.0,
            &theme.transitions,
        )
        .unwrap();
        assert_eq!(length, 500.0);
        assert_eq!(story.current_scene(), "a");
        assert!(SCENE_SNAPSHOT.with(|cell| cell.borrow().is_none()));
        let color = SCENE_FROM_COLOR.with(|cell| *cell.borrow()).unwrap();
        assert_eq!(
            (color.r, color.g, color.b, color.a),
            (0.0, 0.0, 0.0, 1.0),
            "the theme's transition colour"
        );
        // An out_in fade is at its colour half-way.
        let mid = held_composite().unwrap();
        assert!((mid.backdrop_alpha - 1.0).abs() < 1e-6);
        scrub_clear();
        scene_transition_finish();
        assert!(SCENE_FROM_COLOR.with(|cell| cell.borrow().is_none()));
    }

    #[test]
    fn scene_scrub_brings_an_animated_background_in_live() {
        use crate::player_transitions::{scene_frame_sources, FrameSource};
        let project = scene_scrub_project();
        let theme = Theme::default();
        let (story, length) = scene_scrub_moment(
            &project,
            Some(side("b", "say")),
            side("c", "say"),
            None,
            200.0,
            &theme.transitions,
        )
        .unwrap();
        assert_eq!(length, 400.0);
        assert_eq!(
            story.visual().background.as_deref(),
            Some("assets/images/test.anim.json")
        );
        // Held, not cut: the transition is still running at 200 ms...
        assert!(scene_transition_active());
        assert_eq!(scene_scrub_elapsed(), Some(200.0));
        // ...and while the editor scrubs, the incoming scene (with its animated
        // background) is drawn live and the old one frozen, even in the still
        // preview with reduce motion on (#tmn4i4vu).
        assert_eq!(
            scene_frame_sources(
                scene_transition_kind().unwrap(),
                scene_transition_phase().unwrap(),
                true,
                true,
                scrub_at().is_some(),
            ),
            (FrameSource::Frozen, FrameSource::Live)
        );
        scrub_clear();
        scene_transition_finish();
    }

    #[test]
    fn scene_scrub_keeps_what_play_keeps_across_the_change() {
        let project = scene_scrub_project();
        let theme = Theme::default();
        // `n` sets no background: as in play, the one from `c` stays.
        let (story, length) = scene_scrub_moment(
            &project,
            Some(side("c", "say")),
            side("n", "say"),
            None,
            100.0,
            &theme.transitions,
        )
        .unwrap();
        assert_eq!(length, 200.0);
        assert_eq!(
            story.visual().background.as_deref(),
            Some("assets/images/test.anim.json")
        );
        // Its own still starts from nothing; the scrub does not.
        let own = vn_core::story::visual_state_at(&project, "n", 0)
            .unwrap()
            .visual;
        assert_eq!(own.background, None);
        scrub_clear();
        scene_transition_finish();
    }

    #[test]
    fn a_step_scrub_after_a_scene_scrub_drops_the_scene_change() {
        let project = scene_scrub_project();
        let theme = Theme::default();
        scene_scrub_moment(
            &project,
            Some(side("a", "say")),
            side("b", "say"),
            Some(0),
            300.0,
            &theme.transitions,
        )
        .unwrap();
        assert!(scene_transition_active());
        scrub_moment(
            &scrub_project(),
            "s",
            "enter",
            &[],
            100.0,
            &theme.transitions,
        )
        .unwrap();
        assert!(!scene_transition_active());
        assert!(SCENE_SNAPSHOT.with(|cell| cell.borrow().is_none()));
        scrub_clear();
    }

    // ---- The editor's scrub bar: a step's effect part-way ----

    fn scrub_project() -> vn_core::Project {
        use std::collections::BTreeMap;
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            format!(
                r#"{{"format_version":{},"title":"T","start_scene":"s"}}"#,
                vn_core::FORMAT_VERSION
            ),
        );
        files.insert(
            "characters/anna.json".to_string(),
            r#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"a.png","smile":"b.png"}}"#
                .to_string(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
                {"id":"bg","type":"background","asset":"bg_a.png"},
                {"id":"enter","type":"show","character":"anna","expression":"neutral","position":"center",
                 "transition":{"kind":"fade","duration_ms":400,"easing":"linear"}},
                {"id":"bg2","type":"background","asset":"bg_b.png",
                 "transition":{"kind":"dissolve","duration_ms":600,"easing":"linear"}},
                {"id":"cam","type":"camera","zoom":2.0,"x":0.25,"y":0.25,"duration_ms":1000,"easing":"linear"},
                {"id":"move","type":"show","character":"anna","expression":"neutral","position":"left",
                 "move_transition":{"kind":"slide","duration_ms":500,"easing":"linear"}},
                {"id":"say","type":"line","text":"Hi"}
            ],"exit":{"type":"end"}}"#
                .to_string(),
        );
        vn_core::Project::from_files(files).unwrap()
    }

    fn anna_frame() -> Option<crate::element_transitions::ElementState> {
        SPRITE_ANIMS.with(|cell| cell.borrow().get("anna").map(|anim| anim.current()))
    }

    #[test]
    fn scrub_shows_an_entrance_at_start_middle_and_end() {
        let project = scrub_project();
        let theme = Theme::default();
        let (_, length) =
            scrub_moment(&project, "s", "enter", &[], 0.0, &theme.transitions).unwrap();
        assert_eq!(length, 400.0);
        assert_eq!(scrub_at(), Some(0.0));
        assert!(
            anna_frame().unwrap().alpha.abs() < 1e-6,
            "not there yet at 0"
        );

        scrub_moment(&project, "s", "enter", &[], 200.0, &theme.transitions).unwrap();
        assert!((anna_frame().unwrap().alpha - 0.5).abs() < 1e-4, "half-way");

        // The end is the settled moment: Anna fully there, where play leaves her.
        let (story, _) =
            scrub_moment(&project, "s", "enter", &[], 400.0, &theme.transitions).unwrap();
        assert!(anna_frame().is_none_or(|frame| (frame.alpha - 1.0).abs() < 1e-6));
        let settled = vn_core::story::visual_state_at(&project, "s", 1)
            .unwrap()
            .visual;
        assert_eq!(story.visual(), &settled);
        // Past the end stays at the end.
        scrub_moment(&project, "s", "enter", &[], 9000.0, &theme.transitions).unwrap();
        assert_eq!(scrub_at(), Some(400.0));
        scrub_clear();
    }

    #[test]
    fn scrub_twice_gives_the_same_frame() {
        let project = scrub_project();
        let theme = Theme::default();
        let (first, _) =
            scrub_moment(&project, "s", "move", &[], 250.0, &theme.transitions).unwrap();
        let a = anna_frame().unwrap();
        let first = first.visual().clone();
        // Something else ran in between: a later scrub settles it first.
        scrub_moment(&project, "s", "enter", &[], 100.0, &theme.transitions).unwrap();
        let (second, _) =
            scrub_moment(&project, "s", "move", &[], 250.0, &theme.transitions).unwrap();
        assert_eq!(&first, second.visual());
        assert_eq!(a, anna_frame().unwrap());
        scrub_clear();
    }

    #[test]
    fn scrub_moves_a_character_from_where_it_stood() {
        let project = scrub_project();
        let theme = Theme::default();
        let (_, length) =
            scrub_moment(&project, "s", "move", &[], 0.0, &theme.transitions).unwrap();
        assert_eq!(length, 500.0);
        let anim = SPRITE_ANIMS.with(|cell| cell.borrow().get("anna").unwrap().trans.clone());
        assert_eq!(anim.current, anim.from);
        scrub_moment(&project, "s", "move", &[], 250.0, &theme.transitions).unwrap();
        let mid = anna_frame().unwrap();
        assert!(
            (mid.x - (anim.from.x + anim.to.x) / 2.0).abs() < 1e-4,
            "mid x={}",
            mid.x
        );
        scrub_moment(&project, "s", "move", &[], 500.0, &theme.transitions).unwrap();
        assert!(anna_frame().is_none_or(|frame| (frame.x - anim.to.x).abs() < 1e-4));
        scrub_clear();
    }

    #[test]
    fn scrub_blends_backgrounds_from_the_old_one() {
        let project = scrub_project();
        let theme = Theme::default();
        let (story, length) =
            scrub_moment(&project, "s", "bg2", &[], 300.0, &theme.transitions).unwrap();
        assert_eq!(length, 600.0);
        assert_eq!(story.visual().background.as_deref(), Some("bg_b.png"));
        BG_TRANSITION.with(|cell| {
            let bg = cell.borrow();
            let bg = bg.as_ref().expect("blending");
            assert_eq!(bg.from, "bg_a.png");
            assert_eq!(bg.elapsed_ms, 300.0);
        });
        scrub_moment(&project, "s", "bg2", &[], 600.0, &theme.transitions).unwrap();
        assert!(
            BG_TRANSITION.with(|cell| cell.borrow().is_none()),
            "settled at the end"
        );
        scrub_clear();
    }

    #[test]
    fn scrub_aims_the_camera_part_way() {
        let project = scrub_project();
        let theme = Theme::default();
        let (_, length) = scrub_moment(&project, "s", "cam", &[], 0.0, &theme.transitions).unwrap();
        assert_eq!(length, 1000.0);
        assert_eq!(camera_view().0, CameraState::default());
        scrub_moment(&project, "s", "cam", &[], 500.0, &theme.transitions).unwrap();
        let mid = camera_view().0;
        assert!(
            (mid.zoom - 1.5).abs() < 1e-9 && (mid.x - 0.375).abs() < 1e-9,
            "{mid:?}"
        );
        // Held there: drawing more frames does not move it.
        assert_eq!(camera_view().0, mid);
        scrub_moment(&project, "s", "cam", &[], 1000.0, &theme.transitions).unwrap();
        assert_eq!(
            camera_view().0,
            CameraState {
                zoom: 2.0,
                x: 0.25,
                y: 0.25
            }
        );
        scrub_clear();
    }

    #[test]
    fn scrub_of_a_step_without_motion_has_no_length() {
        let project = scrub_project();
        let theme = Theme::default();
        let (_, length) =
            scrub_moment(&project, "s", "say", &[], 100.0, &theme.transitions).unwrap();
        assert_eq!(length, 0.0);
        assert_eq!(scrub_at(), Some(0.0));
        let missing =
            scrub_moment(&project, "s", "nope", &[], 0.0, &theme.transitions).unwrap_err();
        assert!(missing.contains("unknown step"), "{missing}");
        scrub_clear();
    }
}
