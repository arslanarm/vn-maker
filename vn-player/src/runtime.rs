//! The macroquad player: menus, saves, settings, and the story presentation.
//!
//! Story events come from [`vn_core::Story`]; the player never interprets the
//! project format. Storage (save slots, settings, seen lines) is in
//! [`crate::storage`]. This module is behind the `runtime` cargo feature.

use std::collections::HashMap;

use macroquad::audio::{
    load_sound_from_bytes, play_sound, set_sound_volume, stop_sound, PlaySoundParams, Sound,
};
use macroquad::prelude::*;
use vn_core::bundle::{Bundle, FONT_PATH};
use vn_core::save::{Persistent, SaveSlot, Settings};
use vn_core::story::{BacklogLine, ChoiceView, Event, Story};
use vn_core::{Position, PositionPreset};

use crate::audio::is_supported;
use crate::layout::{text_max_lines, BOX_HEIGHT, LINE_HEIGHT, TEXT_TOP_PAD};
use crate::storage::{self, Store, SLOT_COUNT};

/// Bundled default font: Noto Sans CJK SC (SIL OFL 1.1) subset. Used when the
/// bundle does not carry its own subset (`FONT_PATH`).
const FONT_BYTES: &[u8] = include_bytes!("../assets/font/NotoSansCJKsc-subset.otf");

const TEXT_SIZE: u16 = 30;
const SPEAKER_SIZE: u16 = 28;
const BOX_MARGIN: f32 = 24.0;
const TEXT_LEFT_PAD: f32 = 24.0;

const MENU_ITEM_H: f32 = 52.0;
const MENU_GAP: f32 = 12.0;
const TOAST_SECONDS: f64 = 3.0;

/// Load a bundle from bytes and run the game until the window closes.
pub async fn run_native(bundle_bytes: Vec<u8>, start_scene: Option<String>) {
    run_loaded(bundle_bytes, start_scene).await;
}

/// Load `game.vnb` next to `index.html` and run the game (web build).
#[cfg(target_arch = "wasm32")]
pub async fn run_web(start_scene: Option<String>) {
    match macroquad::file::load_file("game.vnb").await {
        Ok(bytes) => run_loaded(bytes, start_scene).await,
        Err(error) => {
            eprintln!("could not fetch game.vnb: {error}");
            error_screen(&format!("Could not load game.vnb: {error}")).await;
        }
    }
}

async fn run_loaded(bundle_bytes: Vec<u8>, start_scene: Option<String>) {
    let bundle = match Bundle::open(&bundle_bytes) {
        Ok(bundle) => bundle,
        Err(error) => {
            eprintln!("could not open game bundle: {error}");
            error_screen(&format!("This game bundle is damaged: {error}")).await;
            return;
        }
    };

    let font = match load_font(&bundle) {
        Ok(font) => font,
        Err(error) => {
            eprintln!("{error}");
            error_screen(&error).await;
            return;
        }
    };

    let project = bundle.project();
    let store = Store::for_title(&project.meta.title);
    let mut persistent = store.load_persistent();

    let sounds = load_audio(&bundle).await;
    let mut audio = Audio::new(sounds);

    let started = match &start_scene {
        Some(scene) => Story::start_at(project, scene.clone()),
        None => Story::new(project),
    };
    let mut story = match started {
        Ok(story) => story,
        Err(error) => {
            eprintln!("could not start the story: {error}");
            error_screen(&format!("Could not start the story: {error}")).await;
            return;
        }
    };

    let mut ui = Ui::new(screen_width());
    if start_scene.is_some() {
        pump(
            &mut story,
            &bundle,
            &mut ui.story_screen,
            &mut ui.sprite_order,
            &mut audio,
            &mut persistent,
            &mut ui.dirty_persistent,
            &font,
        );
    } else {
        ui.menu = Some(open_title(&store));
    }

    loop {
        let dt = get_frame_time();
        let sw = screen_width();
        let sh = screen_height();

        if (sw - ui.last_width).abs() > 1.0 {
            ui.last_width = sw;
            if let StoryScreen::Line(dialogue) = &mut ui.story_screen {
                dialogue.relayout(
                    &font,
                    dialogue_width(sw),
                    text_max_lines(dialogue.has_speaker()),
                );
            }
        }

        let intent = match &mut ui.menu {
            Some(menu) => menu_input(menu, story.backlog().len()),
            None => story_input(
                &mut ui.story_screen,
                &persistent.settings,
                dt,
                &mut ui.auto_wait,
            ),
        };

        // The web build needs a user gesture before the AudioContext starts.
        if is_mouse_button_pressed(MouseButton::Left)
            || is_mouse_button_pressed(MouseButton::Right)
            || get_last_key_pressed().is_some()
        {
            audio.unlock(persistent.settings.music_volume);
        }

        apply(
            intent,
            &mut story,
            &bundle,
            &mut ui,
            &mut audio,
            &mut persistent,
            &store,
            &font,
        );
        if ui.dirty_persistent {
            if let Err(error) = store.save_persistent(&persistent) {
                ui.say(error.to_string());
            }
            ui.dirty_persistent = false;
        }

        if let Some((_, until)) = &ui.toast {
            if *until < get_time() {
                ui.toast = None;
            }
        }

        draw_all(
            &story,
            &ui.story_screen,
            &ui.sprite_order,
            ui.menu.as_ref(),
            &persistent,
            ui.toast.as_ref(),
            &font,
            &bundle,
            &mut ui.textures,
            sw,
            sh,
        );

        next_frame().await;
    }
}

/// A simple centred message screen for fatal load errors (no panic).
async fn error_screen(message: &str) {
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

fn load_font(bundle: &Bundle) -> Result<Font, String> {
    if let Some(bytes) = bundle.asset(FONT_PATH) {
        match load_ttf_font_from_bytes(bytes) {
            Ok(font) => return Ok(font),
            Err(error) => {
                eprintln!("bundle font `{FONT_PATH}` failed to load ({error}); using built-in");
            }
        }
    }
    load_ttf_font_from_bytes(FONT_BYTES)
        .map_err(|error| format!("The built-in font could not be loaded: {error}"))
}

fn dialogue_width(sw: f32) -> f32 {
    sw - BOX_MARGIN * 2.0 - TEXT_LEFT_PAD * 2.0
}

// ---------------------------------------------------------------------------
// UI state
// ---------------------------------------------------------------------------

struct Ui {
    story_screen: StoryScreen,
    menu: Option<Menu>,
    sprite_order: Vec<String>,
    textures: Textures,
    toast: Option<(String, f64)>,
    last_width: f32,
    auto_wait: f64,
    dirty_persistent: bool,
}

impl Ui {
    fn new(width: f32) -> Self {
        Ui {
            story_screen: StoryScreen::Blank,
            menu: None,
            sprite_order: Vec::new(),
            textures: Textures::default(),
            toast: None,
            last_width: width,
            auto_wait: 0.0,
            dirty_persistent: false,
        }
    }

    fn say(&mut self, message: impl Into<String>) {
        self.toast = Some((message.into(), get_time() + TOAST_SECONDS));
    }
}

#[derive(Default)]
enum StoryScreen {
    #[default]
    Blank,
    Line(Dialogue),
    Choice {
        options: Vec<ChoiceView>,
        selected: usize,
    },
    End {
        stuck: Option<String>,
    },
}

/// A menu drawn over the game (or the title screen when there is no game yet).
enum Menu {
    Title {
        selected: usize,
        has_continue: bool,
        has_load: bool,
    },
    Pause {
        selected: usize,
    },
    Save {
        selected: usize,
        slots: Vec<Option<SaveSlot>>,
    },
    Load {
        selected: usize,
        slots: Vec<Option<SaveSlot>>,
        back: Back,
    },
    Backlog {
        scroll: usize,
    },
    Settings {
        selected: usize,
        back: Back,
    },
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Back {
    Pause,
    Title,
}

enum Intent {
    None,
    Advance,
    Choose(usize),
    NewGame,
    Continue,
    OpenPause,
    OpenSave,
    OpenLoad(Back),
    OpenBacklog,
    OpenSettings(Back),
    Resume,
    GoTitle,
    Quit,
    PickSlot(usize),
    AdjustSetting(usize, i32),
    ToggleSetting(usize),
    CloseMenu,
}

fn open_title(store: &Store) -> Menu {
    let has_any = !store.list_slots().is_empty();
    Menu::Title {
        selected: 0,
        has_continue: has_any,
        has_load: has_any,
    }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

fn story_input(
    screen: &mut StoryScreen,
    settings: &Settings,
    dt: f32,
    auto_wait: &mut f64,
) -> Intent {
    if is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right) {
        return Intent::OpenPause;
    }

    let confirm = is_mouse_button_pressed(MouseButton::Left)
        || is_key_pressed(KeyCode::Space)
        || is_key_pressed(KeyCode::Enter)
        || is_key_pressed(KeyCode::KpEnter);
    let ctrl = is_key_down(KeyCode::LeftControl) || is_key_down(KeyCode::RightControl);

    match screen {
        StoryScreen::Line(dialogue) => {
            if should_skip(ctrl, settings.skip_unread, dialogue.was_seen) {
                return Intent::Advance;
            }
            dialogue.tick(dt, settings.text_speed);
            if confirm {
                return Intent::Advance;
            }
            if settings.auto_advance && dialogue.page_fully_revealed() {
                *auto_wait += dt as f64;
                if *auto_wait >= settings.auto_delay as f64 {
                    return Intent::Advance;
                }
            } else {
                *auto_wait = 0.0;
            }
            Intent::None
        }
        StoryScreen::Choice { options, selected } => {
            if options.is_empty() {
                return Intent::None;
            }
            if is_key_pressed(KeyCode::Down) {
                *selected = (*selected + 1) % options.len();
            }
            if is_key_pressed(KeyCode::Up) {
                *selected = (*selected + options.len() - 1) % options.len();
            }
            let rects = choice_rects(options.len(), screen_width());
            if let Some(index) = hovered(&rects) {
                *selected = index;
            }
            if let Some(index) = clicked(&rects) {
                return Intent::Choose(index);
            }
            if is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter)
            {
                return Intent::Choose(*selected);
            }
            Intent::None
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
fn should_skip(ctrl_held: bool, skip_unread: bool, was_seen: bool) -> bool {
    ctrl_held && (skip_unread || was_seen)
}

fn menu_input(menu: &mut Menu, backlog_len: usize) -> Intent {
    let back_pressed =
        is_key_pressed(KeyCode::Escape) || is_mouse_button_pressed(MouseButton::Right);

    match menu {
        Menu::Title {
            selected,
            has_continue,
            has_load,
        } => {
            let items = title_items(*has_continue, *has_load);
            if back_pressed {
                return Intent::None;
            }
            match list_input(selected, &items) {
                Intent::Choose(0) => Intent::NewGame,
                Intent::Choose(1) => Intent::Continue,
                Intent::Choose(2) => Intent::OpenLoad(Back::Title),
                Intent::Choose(3) => Intent::OpenSettings(Back::Title),
                Intent::Choose(4) => Intent::Quit,
                _ => Intent::None,
            }
        }
        Menu::Pause { selected } => {
            if back_pressed {
                return Intent::Resume;
            }
            match list_input(selected, &pause_items()) {
                Intent::Choose(0) => Intent::Resume,
                Intent::Choose(1) => Intent::OpenSave,
                Intent::Choose(2) => Intent::OpenLoad(Back::Pause),
                Intent::Choose(3) => Intent::OpenBacklog,
                Intent::Choose(4) => Intent::OpenSettings(Back::Pause),
                Intent::Choose(5) => Intent::GoTitle,
                _ => Intent::None,
            }
        }
        Menu::Save { selected, slots } => {
            if back_pressed {
                return Intent::CloseMenu;
            }
            let items = slot_items(slots, false);
            match list_input(selected, &items) {
                Intent::Choose(i) => Intent::PickSlot(i + 1),
                _ => Intent::None,
            }
        }
        Menu::Load {
            selected,
            slots,
            back: _,
        } => {
            if back_pressed {
                return Intent::CloseMenu;
            }
            let items = slot_items(slots, true);
            match list_input(selected, &items) {
                Intent::Choose(i) if slots.get(i).is_some_and(Option::is_some) => {
                    Intent::PickSlot(i + 1)
                }
                Intent::Choose(_) => Intent::None,
                _ => Intent::None,
            }
        }
        Menu::Backlog { scroll } => {
            if back_pressed
                || is_key_pressed(KeyCode::Space)
                || is_key_pressed(KeyCode::Enter)
                || is_key_pressed(KeyCode::KpEnter)
            {
                return Intent::CloseMenu;
            }
            let visible = backlog_visible_lines(screen_height());
            let max_scroll = backlog_len.saturating_sub(visible);
            let mut delta = 0;
            if is_key_pressed(KeyCode::Up) {
                delta -= 1;
            }
            if is_key_pressed(KeyCode::Down) {
                delta += 1;
            }
            if is_key_pressed(KeyCode::PageUp) {
                delta -= visible as i32;
            }
            if is_key_pressed(KeyCode::PageDown) {
                delta += visible as i32;
            }
            let (_, wheel) = mouse_wheel();
            if wheel.abs() > 0.0 {
                delta -= wheel as i32;
            }
            if delta != 0 {
                let next = (*scroll as i32 + delta).clamp(0, max_scroll as i32) as usize;
                *scroll = next;
            }
            Intent::None
        }
        Menu::Settings { selected, .. } => {
            let count = 7;
            if back_pressed {
                return Intent::CloseMenu;
            }
            if is_key_pressed(KeyCode::Down) {
                *selected = (*selected + 1) % count;
            }
            if is_key_pressed(KeyCode::Up) {
                *selected = (*selected + count - 1) % count;
            }
            let rects = centered_rects(count, screen_width(), screen_height());
            if let Some(index) = hovered(&rects) {
                *selected = index;
            }
            if *selected == 6 {
                if is_key_pressed(KeyCode::Enter)
                    || is_key_pressed(KeyCode::Space)
                    || clicked(&rects).is_some()
                {
                    return Intent::CloseMenu;
                }
                return Intent::None;
            }
            let is_bool = matches!(*selected, 1 | 3);
            if is_bool {
                if is_key_pressed(KeyCode::Enter) || is_key_pressed(KeyCode::Space) {
                    return Intent::ToggleSetting(*selected);
                }
                if let Some(index) = clicked(&rects) {
                    if index == *selected {
                        return Intent::ToggleSetting(*selected);
                    }
                }
                return Intent::None;
            }
            let mut direction = 0;
            if is_key_pressed(KeyCode::Right) || is_key_pressed(KeyCode::D) {
                direction = 1;
            }
            if is_key_pressed(KeyCode::Left) || is_key_pressed(KeyCode::A) {
                direction = -1;
            }
            if let Some((x, _)) = mouse_position_opt() {
                if is_mouse_button_pressed(MouseButton::Left) {
                    if let Some(index) = hovered(&rects) {
                        if index == *selected {
                            let rect = rects[index];
                            direction = if x >= rect.x + rect.w * 0.5 { 1 } else { -1 };
                        }
                    }
                }
            }
            if direction != 0 {
                return Intent::AdjustSetting(*selected, direction);
            }
            Intent::None
        }
    }
}

fn title_items(has_continue: bool, has_load: bool) -> Vec<(String, bool)> {
    let mut items = vec![
        ("New Game".to_string(), true),
        ("Continue".to_string(), has_continue),
        ("Load".to_string(), has_load),
        ("Settings".to_string(), true),
    ];
    if cfg!(not(target_arch = "wasm32")) {
        items.push(("Quit".to_string(), true));
    }
    items
}

fn pause_items() -> Vec<(String, bool)> {
    ["Resume", "Save", "Load", "Backlog", "Settings", "Title"]
        .iter()
        .map(|item| (item.to_string(), true))
        .collect()
}

fn slot_items(slots: &[Option<SaveSlot>], load: bool) -> Vec<(String, bool)> {
    slots
        .iter()
        .enumerate()
        .map(|(i, slot)| match slot {
            Some(slot) => (
                format!(
                    "{}. {} — {} ({})",
                    i + 1,
                    clip(&slot.scene_title, 28),
                    clip(slot.line_preview.as_deref().unwrap_or(""), 36),
                    storage::format_timestamp(slot.timestamp),
                ),
                true,
            ),
            None => (format!("{}. — empty —", i + 1), !load),
        })
        .collect()
}

fn settings_items(settings: &Settings) -> Vec<(String, bool)> {
    vec![
        (format!("Text speed: {:.0} cps", settings.text_speed), true),
        (
            format!("Auto-advance: {}", on_off(settings.auto_advance)),
            true,
        ),
        (format!("Auto delay: {:.1} s", settings.auto_delay), true),
        (
            format!("Skip unread: {}", yes_no(settings.skip_unread)),
            true,
        ),
        (
            format!("Music volume: {:.0}%", settings.music_volume * 100.0),
            true,
        ),
        (
            format!("Sound volume: {:.0}%", settings.sound_volume * 100.0),
            true,
        ),
        ("Back".to_string(), true),
    ]
}

/// Shared list navigation: Up/Down, mouse hover and click. Returns
/// `Intent::Choose(index)` on a confirmed enabled item.
fn list_input(selected: &mut usize, items: &[(String, bool)]) -> Intent {
    if items.is_empty() {
        return Intent::None;
    }
    if is_key_pressed(KeyCode::Down) {
        *selected = (*selected + 1) % items.len();
    }
    if is_key_pressed(KeyCode::Up) {
        *selected = (*selected + items.len() - 1) % items.len();
    }
    let rects = centered_rects(items.len(), screen_width(), screen_height());
    if let Some(index) = hovered(&rects) {
        *selected = index;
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
    font: &Font,
) {
    match intent {
        Intent::None => {}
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
                    &mut ui.sprite_order,
                    audio,
                    persistent,
                    &mut ui.dirty_persistent,
                    font,
                );
            }
        }
        Intent::Choose(index) => {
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
                        &mut ui.sprite_order,
                        audio,
                        persistent,
                        &mut ui.dirty_persistent,
                        font,
                    );
                }
            }
        }
        Intent::NewGame => match Story::new(bundle.project()) {
            Ok(fresh) => {
                *story = fresh;
                ui.sprite_order.clear();
                ui.story_screen = StoryScreen::Blank;
                ui.menu = None;
                ui.auto_wait = 0.0;
                audio.stop_music();
                pump(
                    story,
                    bundle,
                    &mut ui.story_screen,
                    &mut ui.sprite_order,
                    audio,
                    persistent,
                    &mut ui.dirty_persistent,
                    font,
                );
            }
            Err(error) => ui.say(format!("cannot start a new game: {error}")),
        },
        Intent::Continue => {
            if let Some((_, slot)) = store.latest_slot() {
                load_slot(story, bundle, ui, audio, persistent, &slot, font);
            } else {
                ui.say("no saved game yet");
            }
        }
        Intent::OpenPause => ui.menu = Some(Menu::Pause { selected: 0 }),
        Intent::OpenSave => {
            let slots = read_slots(store);
            ui.menu = Some(Menu::Save { selected: 0, slots });
        }
        Intent::OpenLoad(back) => {
            let slots = read_slots(store);
            ui.menu = Some(Menu::Load {
                selected: 0,
                slots,
                back,
            });
        }
        Intent::OpenBacklog => {
            let visible = backlog_visible_lines(screen_height());
            let len = story.backlog().len();
            ui.menu = Some(Menu::Backlog {
                scroll: len.saturating_sub(visible),
            });
        }
        Intent::OpenSettings(back) => {
            ui.menu = Some(Menu::Settings { selected: 0, back });
        }
        Intent::Resume => ui.menu = None,
        Intent::GoTitle => {
            if let Err(error) = store.save_persistent(persistent) {
                ui.say(error.to_string());
            }
            audio.stop_music();
            ui.story_screen = StoryScreen::Blank;
            ui.sprite_order.clear();
            ui.menu = Some(open_title(store));
        }
        Intent::Quit => {
            let _ = store.save_persistent(persistent);
            std::process::exit(0);
        }
        Intent::PickSlot(index) => {
            let is_save = matches!(ui.menu, Some(Menu::Save { .. }));
            if is_save {
                let slot = story.to_save(storage::now_seconds());
                match store.save_slot(index, &slot) {
                    Ok(()) => {
                        ui.say(format!("saved to slot {index}"));
                        let slots = read_slots(store);
                        if let Some(Menu::Save {
                            selected,
                            slots: current,
                        }) = &mut ui.menu
                        {
                            *current = slots;
                            *selected = (index - 1).min(SLOT_COUNT - 1);
                        }
                    }
                    Err(error) => ui.say(error.to_string()),
                }
            } else if let Some(slot) = store.load_slot(index) {
                load_slot(story, bundle, ui, audio, persistent, &slot, font);
            } else {
                ui.say(format!("slot {index} is empty"));
            }
        }
        Intent::AdjustSetting(index, direction) => {
            adjust_setting(&mut persistent.settings, index, direction);
            audio.set_music_volume(persistent.settings.music_volume);
            if let Err(error) = store.save_persistent(persistent) {
                ui.say(error.to_string());
            }
        }
        Intent::ToggleSetting(index) => {
            toggle_setting(&mut persistent.settings, index);
            if let Err(error) = store.save_persistent(persistent) {
                ui.say(error.to_string());
            }
        }
        Intent::CloseMenu => {
            ui.menu = match ui.menu.take() {
                Some(Menu::Load { back, .. }) | Some(Menu::Settings { back, .. }) => match back {
                    Back::Pause => Some(Menu::Pause { selected: 0 }),
                    Back::Title => Some(open_title(store)),
                },
                Some(Menu::Save { .. }) | Some(Menu::Backlog { .. }) => {
                    Some(Menu::Pause { selected: 0 })
                }
                other => other,
            };
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn load_slot<'a>(
    story: &mut Story<'a>,
    bundle: &'a Bundle,
    ui: &mut Ui,
    audio: &mut Audio,
    persistent: &mut Persistent,
    slot: &SaveSlot,
    font: &Font,
) {
    match Story::from_save(bundle.project(), slot) {
        Ok(restored) => {
            *story = restored;
            ui.menu = None;
            ui.sprite_order.clear();
            ui.auto_wait = 0.0;
            if let Some(music) = story.visual().music.as_ref() {
                audio.set_music(
                    Some(&music.asset),
                    music.looping,
                    persistent.settings.music_volume,
                );
            } else {
                audio.stop_music();
            }
            let width = dialogue_width(screen_width());
            if let Some(line) = story.visual().current_line.clone() {
                let max_lines = text_max_lines(line.speaker_name.is_some());
                ui.story_screen =
                    StoryScreen::Line(Dialogue::from_backlog(line, font, width, max_lines));
            } else {
                ui.story_screen = StoryScreen::Blank;
                pump(
                    story,
                    bundle,
                    &mut ui.story_screen,
                    &mut ui.sprite_order,
                    audio,
                    persistent,
                    &mut ui.dirty_persistent,
                    font,
                );
            }
        }
        Err(error) => ui.say(format!("cannot load: {error}")),
    }
}

fn read_slots(store: &Store) -> Vec<Option<SaveSlot>> {
    (1..=SLOT_COUNT)
        .map(|index| store.load_slot(index))
        .collect()
}

fn adjust_setting(settings: &mut Settings, index: usize, direction: i32) {
    let step = direction as f32;
    match index {
        0 => {
            settings.text_speed = (settings.text_speed + step * 5.0)
                .clamp(Settings::TEXT_SPEED_MIN, Settings::TEXT_SPEED_MAX)
        }
        2 => settings.auto_delay = (settings.auto_delay + step * 0.25).max(0.0),
        4 => settings.music_volume = (settings.music_volume + step * 0.05).clamp(0.0, 1.0),
        5 => settings.sound_volume = (settings.sound_volume + step * 0.05).clamp(0.0, 1.0),
        _ => {}
    }
}

fn toggle_setting(settings: &mut Settings, index: usize) {
    match index {
        1 => settings.auto_advance = !settings.auto_advance,
        3 => settings.skip_unread = !settings.skip_unread,
        _ => {}
    }
}

/// Consume events until a screen worth showing is reached.
#[allow(clippy::too_many_arguments)]
fn pump(
    story: &mut Story,
    _bundle: &Bundle,
    screen: &mut StoryScreen,
    sprite_order: &mut Vec<String>,
    audio: &mut Audio,
    persistent: &mut Persistent,
    dirty: &mut bool,
    font: &Font,
) {
    let max_width = dialogue_width(screen_width());
    let music_volume = persistent.settings.music_volume;
    let sound_volume = persistent.settings.sound_volume;

    loop {
        match story.advance() {
            Event::Background { .. } => {}
            Event::Show { character, .. } => raise_sprite(sprite_order, &character),
            Event::Hide { character } => hide_sprite(sprite_order, &character),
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
                ..
            } => {
                // Capture whether the line was read before this showing. `insert`
                // returns true when it was newly added (so it was *not* seen).
                let was_seen = !persistent.seen_lines.insert(key.clone());
                if !was_seen {
                    *dirty = true;
                }
                let max_lines = text_max_lines(speaker_name.is_some());
                let mut dialogue = Dialogue::new(
                    speaker_name,
                    name_color.as_deref().and_then(parse_hex_color),
                    text,
                    font,
                    max_width,
                    max_lines,
                );
                dialogue.was_seen = was_seen;
                *screen = StoryScreen::Line(dialogue);
                return;
            }
            Event::Choice { options } => {
                *screen = StoryScreen::Choice {
                    options,
                    selected: 0,
                };
                return;
            }
            Event::End => {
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
    text: String,
    pages: Vec<String>,
    starts: Vec<usize>,
    page: usize,
    revealed: f32,
    /// Whether this line was already in `seen` *before* it was shown here. Skip
    /// must use this, not the current seen set (showing the line adds it).
    was_seen: bool,
}

impl Dialogue {
    fn new(
        speaker: Option<String>,
        name_color: Option<Color>,
        text: String,
        font: &Font,
        max_width: f32,
        max_lines: usize,
    ) -> Self {
        let mut dialogue = Dialogue {
            speaker,
            name_color,
            text,
            pages: Vec::new(),
            starts: Vec::new(),
            page: 0,
            revealed: 0.0,
            was_seen: false,
        };
        dialogue.relayout(font, max_width, max_lines);
        dialogue
    }

    fn from_backlog(line: BacklogLine, font: &Font, max_width: f32, max_lines: usize) -> Self {
        let name_color = line.name_color.as_deref().and_then(parse_hex_color);
        let mut dialogue = Dialogue::new(
            line.speaker_name,
            name_color,
            line.text,
            font,
            max_width,
            max_lines,
        );
        let first = dialogue.page_len(0);
        dialogue.revealed = first as f32;
        dialogue.was_seen = true;
        dialogue
    }

    fn has_speaker(&self) -> bool {
        self.speaker.is_some()
    }

    fn page_len(&self, page: usize) -> usize {
        self.pages
            .get(page)
            .map(|page| page.chars().count())
            .unwrap_or(0)
    }

    fn page_fully_revealed(&self) -> bool {
        self.revealed >= self.page_len(self.page) as f32
    }

    fn relayout(&mut self, font: &Font, max_width: f32, max_lines: usize) {
        let absolute = self.starts.get(self.page).copied().unwrap_or(0) + self.revealed as usize;
        let wrapped = wrap(&self.text, Some(font), TEXT_SIZE, max_width);
        let max_lines = max_lines.max(1);
        self.pages = wrapped
            .chunks(max_lines)
            .map(|chunk| chunk.join("\n"))
            .collect();
        if self.pages.is_empty() {
            self.pages.push(String::new());
        }
        self.starts.clear();
        let mut acc = 0;
        for page in &self.pages {
            self.starts.push(acc);
            acc += page.chars().count();
        }
        let total = acc;
        let absolute = absolute.min(total);
        let mut page = 0;
        for index in 0..self.pages.len() {
            let start = self.starts[index];
            let end = start + self.page_len(index);
            if absolute < end || index + 1 == self.pages.len() {
                page = index;
                break;
            }
        }
        self.page = page;
        self.revealed = (absolute - self.starts[page]).min(self.page_len(page)) as f32;
    }

    fn tick(&mut self, dt: f32, chars_per_second: f32) {
        let target = self.page_len(self.page) as f32;
        if self.revealed < target {
            self.revealed = (self.revealed + chars_per_second * dt).min(target);
        }
    }

    /// Advance the reveal/page. Returns true when the whole line has been shown
    /// and the story should move on.
    fn advance(&mut self) -> bool {
        if !self.page_fully_revealed() {
            self.revealed = self.page_len(self.page) as f32;
            return false;
        }
        if self.page + 1 < self.pages.len() {
            self.page += 1;
            self.revealed = 0.0;
            return false;
        }
        true
    }

    fn visible_text(&self) -> String {
        let count = self.revealed.floor().max(0.0) as usize;
        self.pages
            .get(self.page)
            .map(|page| page.chars().take(count).collect())
            .unwrap_or_default()
    }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

#[allow(clippy::too_many_arguments)]
fn draw_all(
    story: &Story,
    story_screen: &StoryScreen,
    sprite_order: &[String],
    menu: Option<&Menu>,
    persistent: &Persistent,
    toast: Option<&(String, f64)>,
    font: &Font,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    let title_only = matches!(menu, Some(Menu::Title { .. }));
    if !title_only {
        draw_world(
            story,
            story_screen,
            sprite_order,
            font,
            bundle,
            textures,
            sw,
            sh,
        );
    }
    match menu {
        Some(Menu::Title {
            selected,
            has_continue,
            has_load,
        }) => draw_title(
            &story.project().meta.title,
            *selected,
            &title_items(*has_continue, *has_load),
            font,
            sw,
            sh,
        ),
        Some(Menu::Pause { selected }) => {
            draw_menu_overlay("Paused", *selected, &pause_items(), None, font, sw, sh)
        }
        Some(Menu::Save { selected, slots }) => draw_menu_overlay(
            "Save game",
            *selected,
            &slot_items(slots, false),
            Some("Click a slot; Esc/right-click to go back"),
            font,
            sw,
            sh,
        ),
        Some(Menu::Load {
            selected, slots, ..
        }) => draw_menu_overlay(
            "Load game",
            *selected,
            &slot_items(slots, true),
            Some("Click a saved slot; Esc/right-click to go back"),
            font,
            sw,
            sh,
        ),
        Some(Menu::Backlog { scroll }) => {
            draw_backlog(story, *scroll, font, sw, sh);
        }
        Some(Menu::Settings { selected, .. }) => draw_menu_overlay(
            "Settings",
            *selected,
            &settings_items(&persistent.settings),
            Some("Left/Right or click a row's halves to change; Esc to go back"),
            font,
            sw,
            sh,
        ),
        None => {}
    }

    if let Some((message, _)) = toast {
        draw_toast(message, font, sw, sh);
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_world(
    story: &Story,
    screen: &StoryScreen,
    sprite_order: &[String],
    font: &Font,
    bundle: &Bundle,
    textures: &mut Textures,
    sw: f32,
    sh: f32,
) {
    clear_background(Color::from_rgba(8, 10, 16, 255));
    let visual = story.visual();
    if let Some(asset) = &visual.background {
        if let Some(texture) = textures.get(bundle, asset) {
            draw_cover(&texture, sw, sh);
        }
    }
    draw_sprites(visual, sprite_order, sw, sh, bundle, textures);

    match screen {
        StoryScreen::Line(dialogue) => draw_dialogue(dialogue, font, sw, sh),
        StoryScreen::Choice { options, selected } => draw_choice(options, *selected, font, sw, sh),
        StoryScreen::End { stuck } => draw_end(stuck.as_deref(), font, sw, sh),
        StoryScreen::Blank => {}
    }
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

/// Move `id` to the top of the draw order (a later `show` draws on top). A
/// re-shown character also comes to the front.
fn raise_sprite(order: &mut Vec<String>, id: &str) {
    order.retain(|existing| existing != id);
    order.push(id.to_string());
}

fn hide_sprite(order: &mut Vec<String>, id: &str) {
    order.retain(|existing| existing != id);
}

fn draw_sprites(
    visual: &vn_core::story::VisualState,
    sprite_order: &[String],
    sw: f32,
    sh: f32,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    for id in sprite_order {
        if let Some(sprite) = visual.sprites.get(id) {
            draw_sprite(sprite, sw, sh, bundle, textures);
        }
    }
    for (id, sprite) in &visual.sprites {
        if !sprite_order.iter().any(|ordered| ordered == id) {
            draw_sprite(sprite, sw, sh, bundle, textures);
        }
    }
}

fn draw_sprite(
    sprite: &vn_core::story::SpriteState,
    sw: f32,
    sh: f32,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let Some(asset) = &sprite.asset else {
        return;
    };
    let Some(texture) = textures.get(bundle, asset) else {
        return;
    };
    let height = sh * 0.8;
    let width = height * (texture.width() / texture.height());
    let x = match sprite.position {
        Position::Preset(PositionPreset::Left) => sw * 0.18 - width / 2.0,
        Position::Preset(PositionPreset::Center) => sw * 0.5 - width / 2.0,
        Position::Preset(PositionPreset::Right) => sw * 0.82 - width / 2.0,
        Position::Free { x } => sw * x as f32 - width / 2.0,
    };
    let y = sh * 0.92 - height;
    draw_texture_ex(
        &texture,
        x,
        y,
        Color::new(1.0, 1.0, 1.0, 0.98),
        DrawTextureParams {
            dest_size: Some(vec2(width, height)),
            ..Default::default()
        },
    );
}

fn draw_dialogue(dialogue: &Dialogue, font: &Font, sw: f32, sh: f32) {
    let box_x = BOX_MARGIN;
    let box_y = sh - BOX_HEIGHT - BOX_MARGIN;
    let box_w = sw - BOX_MARGIN * 2.0;

    draw_rectangle(
        box_x,
        box_y,
        box_w,
        BOX_HEIGHT,
        Color::from_rgba(8, 10, 18, 225),
    );
    draw_rectangle_lines(
        box_x,
        box_y,
        box_w,
        BOX_HEIGHT,
        2.0,
        Color::from_rgba(120, 150, 210, 255),
    );

    let mut text_y = box_y + TEXT_TOP_PAD + SPEAKER_SIZE as f32;
    if let Some(speaker) = &dialogue.speaker {
        draw_text_ex(
            speaker,
            box_x + TEXT_LEFT_PAD,
            box_y + TEXT_TOP_PAD + SPEAKER_SIZE as f32,
            TextParams {
                font: Some(font),
                font_size: SPEAKER_SIZE,
                color: dialogue
                    .name_color
                    .unwrap_or(Color::from_rgba(150, 190, 255, 255)),
                ..Default::default()
            },
        );
        text_y += LINE_HEIGHT;
    } else {
        text_y += LINE_HEIGHT * 0.2;
    }

    for line in dialogue.visible_text().split('\n') {
        draw_text_ex(
            line,
            box_x + TEXT_LEFT_PAD,
            text_y,
            TextParams {
                font: Some(font),
                font_size: TEXT_SIZE,
                color: WHITE,
                ..Default::default()
            },
        );
        text_y += LINE_HEIGHT;
    }

    if dialogue.page_fully_revealed() {
        let cx = box_x + box_w - 30.0;
        let cy = box_y + BOX_HEIGHT - 20.0;
        draw_triangle(
            vec2(cx - 8.0, cy - 5.0),
            vec2(cx + 8.0, cy - 5.0),
            vec2(cx, cy + 5.0),
            Color::from_rgba(180, 200, 240, 255),
        );
    }
}

fn draw_choice(options: &[ChoiceView], selected: usize, font: &Font, sw: f32, sh: f32) {
    draw_rectangle(0.0, 0.0, sw, sh, Color::from_rgba(4, 6, 12, 170));
    let rects = choice_rects(options.len(), sw);
    for (index, option) in options.iter().enumerate() {
        let rect = rects[index];
        let is_selected = index == selected;
        draw_rectangle(
            rect.x,
            rect.y,
            rect.w,
            rect.h,
            if is_selected {
                Color::from_rgba(60, 90, 150, 240)
            } else {
                Color::from_rgba(20, 26, 40, 235)
            },
        );
        draw_rectangle_lines(
            rect.x,
            rect.y,
            rect.w,
            rect.h,
            2.0,
            if is_selected {
                Color::from_rgba(170, 200, 255, 255)
            } else {
                Color::from_rgba(80, 100, 140, 255)
            },
        );
        let font_size = 26;
        let width = measure_text(&option.text, Some(font), font_size, 1.0).width;
        draw_text_ex(
            &option.text,
            rect.x + (rect.w - width) / 2.0,
            rect.y + rect.h / 2.0 + font_size as f32 / 3.0,
            TextParams {
                font: Some(font),
                font_size,
                color: WHITE,
                ..Default::default()
            },
        );
    }
}

fn draw_end(stuck: Option<&str>, font: &Font, sw: f32, sh: f32) {
    draw_rectangle(0.0, 0.0, sw, sh, Color::from_rgba(4, 6, 12, 210));
    let title = "The End";
    let size = 64;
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

    if let Some(scene) = stuck {
        let message = format!(
            "The story got stuck in scene \"{scene}\": it loops forever \
             without any dialogue or choice. Fix this scene in the editor."
        );
        let lines = wrap(&message, Some(font), 26, sw - 160.0);
        let mut y = sh * 0.52;
        for line in lines {
            let width = measure_text(&line, Some(font), 26, 1.0).width;
            draw_text_ex(
                &line,
                (sw - width) / 2.0,
                y,
                TextParams {
                    font: Some(font),
                    font_size: 26,
                    color: Color::from_rgba(255, 200, 160, 255),
                    ..Default::default()
                },
            );
            y += 34.0;
        }
    }

    let hint = "Click or press Enter to return to the title";
    let hint_width = measure_text(hint, Some(font), 22, 1.0).width;
    draw_text_ex(
        hint,
        (sw - hint_width) / 2.0,
        sh * 0.82,
        TextParams {
            font: Some(font),
            font_size: 22,
            color: Color::from_rgba(180, 200, 240, 255),
            ..Default::default()
        },
    );
}

fn draw_title(
    project_title: &str,
    selected: usize,
    items: &[(String, bool)],
    font: &Font,
    sw: f32,
    sh: f32,
) {
    clear_background(Color::from_rgba(10, 14, 26, 255));
    draw_rectangle(0.0, sh * 0.28, sw, 2.0, Color::from_rgba(70, 100, 160, 255));

    let size = 64;
    let width = measure_text(project_title, Some(font), size, 1.0).width;
    draw_text_ex(
        project_title,
        (sw - width) / 2.0,
        sh * 0.2,
        TextParams {
            font: Some(font),
            font_size: size,
            color: WHITE,
            ..Default::default()
        },
    );
    let subtitle = "VN-Maker";
    let sub_width = measure_text(subtitle, Some(font), 24, 1.0).width;
    draw_text_ex(
        subtitle,
        (sw - sub_width) / 2.0,
        sh * 0.25,
        TextParams {
            font: Some(font),
            font_size: 24,
            color: Color::from_rgba(150, 180, 230, 255),
            ..Default::default()
        },
    );

    draw_item_list(items, selected, font, sw, sh);
}

fn draw_menu_overlay(
    heading: &str,
    selected: usize,
    items: &[(String, bool)],
    hint: Option<&str>,
    font: &Font,
    sw: f32,
    sh: f32,
) {
    draw_rectangle(0.0, 0.0, sw, sh, Color::from_rgba(4, 6, 12, 200));
    draw_rectangle(0.0, sh * 0.12, sw, 1.0, Color::from_rgba(60, 90, 150, 255));
    let width = measure_text(heading, Some(font), 34, 1.0).width;
    draw_text_ex(
        heading,
        (sw - width) / 2.0,
        sh * 0.1,
        TextParams {
            font: Some(font),
            font_size: 34,
            color: WHITE,
            ..Default::default()
        },
    );
    draw_item_list(items, selected, font, sw, sh);
    if let Some(hint) = hint {
        let width = measure_text(hint, Some(font), 18, 1.0).width;
        draw_text_ex(
            hint,
            (sw - width) / 2.0,
            sh - 28.0,
            TextParams {
                font: Some(font),
                font_size: 18,
                color: Color::from_rgba(150, 170, 210, 255),
                ..Default::default()
            },
        );
    }
}

fn draw_item_list(items: &[(String, bool)], selected: usize, font: &Font, _sw: f32, _sh: f32) {
    let rects = centered_rects(items.len(), screen_width(), screen_height());
    for (index, (label, enabled)) in items.iter().enumerate() {
        let rect = rects[index];
        let is_selected = index == selected && *enabled;
        let background = if is_selected {
            Color::from_rgba(60, 90, 150, 240)
        } else if *enabled {
            Color::from_rgba(20, 26, 40, 225)
        } else {
            Color::from_rgba(16, 18, 26, 200)
        };
        draw_rectangle(rect.x, rect.y, rect.w, rect.h, background);
        draw_rectangle_lines(
            rect.x,
            rect.y,
            rect.w,
            rect.h,
            2.0,
            if is_selected {
                Color::from_rgba(170, 200, 255, 255)
            } else {
                Color::from_rgba(70, 90, 130, 255)
            },
        );
        let color = if *enabled {
            WHITE
        } else {
            Color::from_rgba(110, 120, 140, 255)
        };
        let font_size = 24;
        let width = measure_text(label, Some(font), font_size, 1.0).width;
        draw_text_ex(
            label,
            rect.x + (rect.w - width) / 2.0,
            rect.y + rect.h / 2.0 + font_size as f32 / 3.0,
            TextParams {
                font: Some(font),
                font_size,
                color,
                ..Default::default()
            },
        );
    }
}

fn draw_backlog(story: &Story, scroll: usize, font: &Font, sw: f32, sh: f32) {
    draw_rectangle(0.0, 0.0, sw, sh, Color::from_rgba(4, 6, 12, 235));
    let heading = "Backlog";
    let width = measure_text(heading, Some(font), 34, 1.0).width;
    draw_text_ex(
        heading,
        (sw - width) / 2.0,
        sh * 0.1,
        TextParams {
            font: Some(font),
            font_size: 34,
            color: WHITE,
            ..Default::default()
        },
    );

    let visible = backlog_visible_lines(sh);
    let lines = story.backlog();
    let start = scroll.min(lines.len().saturating_sub(visible));
    let mut y = sh * 0.18;
    for line in lines.iter().skip(start).take(visible) {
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
                BOX_MARGIN + 8.0,
                y,
                TextParams {
                    font: Some(font),
                    font_size: 22,
                    color,
                    ..Default::default()
                },
            );
        }
        let text = clip(&line.text, 90);
        draw_text_ex(
            &text,
            BOX_MARGIN + 8.0,
            y + 26.0,
            TextParams {
                font: Some(font),
                font_size: 22,
                color: WHITE,
                ..Default::default()
            },
        );
        y += 62.0;
    }

    let hint = "Up/Down or wheel to scroll; Esc/right-click to go back";
    let hint_width = measure_text(hint, Some(font), 18, 1.0).width;
    draw_text_ex(
        hint,
        (sw - hint_width) / 2.0,
        sh - 24.0,
        TextParams {
            font: Some(font),
            font_size: 18,
            color: Color::from_rgba(150, 170, 210, 255),
            ..Default::default()
        },
    );
}

fn draw_toast(message: &str, font: &Font, sw: f32, sh: f32) {
    let text = clip(message, 80);
    let width = measure_text(&text, Some(font), 22, 1.0).width;
    let pad = 18.0;
    let x = (sw - width) / 2.0 - pad;
    let y = sh * 0.86;
    draw_rectangle(
        x,
        y - 26.0,
        width + pad * 2.0,
        40.0,
        Color::from_rgba(20, 30, 50, 235),
    );
    draw_text_ex(
        &text,
        (sw - width) / 2.0,
        y,
        TextParams {
            font: Some(font),
            font_size: 22,
            color: Color::from_rgba(220, 235, 255, 255),
            ..Default::default()
        },
    );
}

fn choice_rects(count: usize, sw: f32) -> Vec<Rect> {
    let w = (sw * 0.62).min(760.0);
    let h = 58.0;
    let gap = 14.0;
    let total = count as f32 * h + (count.saturating_sub(1)) as f32 * gap;
    let x = (sw - w) / 2.0;
    let mut y = (screen_height() - total) / 2.0;
    let mut rects = Vec::with_capacity(count);
    for _ in 0..count {
        rects.push(Rect { x, y, w, h });
        y += h + gap;
    }
    rects
}

/// Vertically centred list of menu items.
fn centered_rects(count: usize, sw: f32, sh: f32) -> Vec<Rect> {
    let w = (sw * 0.7).min(820.0);
    let total = count as f32 * MENU_ITEM_H + count.saturating_sub(1) as f32 * MENU_GAP;
    let x = (sw - w) / 2.0;
    let mut y = (sh - total) / 2.0;
    let mut rects = Vec::with_capacity(count);
    for _ in 0..count {
        rects.push(Rect {
            x,
            y,
            w,
            h: MENU_ITEM_H,
        });
        y += MENU_ITEM_H + MENU_GAP;
    }
    rects
}

fn hovered(rects: &[Rect]) -> Option<usize> {
    let (x, y) = mouse_position_opt()?;
    rects.iter().position(|rect| point_in_rect(x, y, *rect))
}

fn clicked(rects: &[Rect]) -> Option<usize> {
    if !is_mouse_button_pressed(MouseButton::Left) {
        return None;
    }
    hovered(rects)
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

fn backlog_visible_lines(sh: f32) -> usize {
    (((sh * 0.72) / 62.0).floor() as usize).max(1)
}

// ---------------------------------------------------------------------------
// Word wrap
// ---------------------------------------------------------------------------

/// Greedy word wrap: breaks at spaces for Latin/Cyrillic and hard-breaks CJK
/// (which has no spaces). macroquad has no built-in wrapping.
fn wrap(text: &str, font: Option<&Font>, size: u16, max_width: f32) -> Vec<String> {
    let mut lines = Vec::new();
    let mut current = String::new();
    for ch in text.chars() {
        if ch == '\n' {
            lines.push(std::mem::take(&mut current));
            continue;
        }
        let mut trial = current.clone();
        trial.push(ch);
        let width = measure_text(&trial, font, size, 1.0).width;
        if width <= max_width || current.is_empty() {
            current = trial;
        } else if let Some(position) = current.rfind(' ') {
            lines.push(current[..position].to_string());
            current = current[position + 1..].to_string();
            current.push(ch);
        } else {
            lines.push(std::mem::take(&mut current));
            current.push(ch);
        }
    }
    if !current.trim().is_empty() {
        lines.push(current);
    }
    if lines.is_empty() {
        lines.push(String::new());
    }
    lines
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

fn clip(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let mut clipped: String = text.chars().take(max_chars.saturating_sub(1)).collect();
    clipped.push('…');
    clipped
}

fn on_off(value: bool) -> &'static str {
    if value {
        "on"
    } else {
        "off"
    }
}

fn yes_no(value: bool) -> &'static str {
    if value {
        "yes"
    } else {
        "no"
    }
}

// ---------------------------------------------------------------------------
// Assets: textures and audio
// ---------------------------------------------------------------------------

#[derive(Default)]
struct Textures {
    cache: HashMap<String, Option<Texture2D>>,
}

impl Textures {
    fn get(&mut self, bundle: &Bundle, path: &str) -> Option<Texture2D> {
        if let Some(cached) = self.cache.get(path) {
            return cached.clone();
        }
        let loaded = match bundle.asset(path) {
            Some(bytes) => match Image::from_file_with_format(bytes, None) {
                Ok(image) => Some(Texture2D::from_image(&image)),
                Err(error) => {
                    eprintln!("could not decode image `{path}`: {error}");
                    None
                }
            },
            None => {
                eprintln!("missing image `{path}` in the game bundle");
                None
            }
        };
        self.cache.insert(path.to_string(), loaded.clone());
        loaded
    }
}

struct Audio {
    sounds: HashMap<String, Sound>,
    wanted_music: Option<(String, bool)>,
    playing_music: Option<Sound>,
    unlocked: bool,
}

impl Audio {
    fn new(sounds: HashMap<String, Sound>) -> Self {
        Audio {
            sounds,
            wanted_music: None,
            playing_music: None,
            unlocked: !cfg!(target_arch = "wasm32"),
        }
    }

    fn unlock(&mut self, volume: f32) {
        if !self.unlocked {
            self.unlocked = true;
            self.start_wanted_music(volume);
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

async fn load_audio(bundle: &Bundle) -> HashMap<String, Sound> {
    let mut sounds = HashMap::new();
    let paths: Vec<String> = bundle
        .paths()
        .filter(|path| crate::audio::extension(path).is_some())
        .map(str::to_string)
        .collect();

    for path in paths {
        if !is_supported(&path) {
            eprintln!("unsupported audio format `{path}`: this platform cannot play it");
            continue;
        }
        let Some(bytes) = bundle.asset(&path) else {
            continue;
        };
        #[cfg(not(target_arch = "wasm32"))]
        if let Err(reason) = crate::audio_probe::probe(&path, bytes) {
            eprintln!("could not load audio `{path}`: {reason}");
            continue;
        }
        match load_sound_from_bytes(bytes).await {
            Ok(sound) => {
                sounds.insert(path, sound);
            }
            Err(error) => {
                eprintln!("could not load audio `{path}`: {error}");
            }
        }
    }
    sounds
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raise_moves_a_re_shown_sprite_to_the_top() {
        let mut order = vec!["anna".to_string(), "bob".to_string()];
        raise_sprite(&mut order, "anna");
        assert_eq!(order, ["bob", "anna"]);
    }

    #[test]
    fn raise_appends_a_new_sprite() {
        let mut order = vec!["anna".to_string()];
        raise_sprite(&mut order, "bob");
        assert_eq!(order, ["anna", "bob"]);
    }

    #[test]
    fn hide_removes_the_sprite() {
        let mut order = vec!["anna".to_string(), "bob".to_string()];
        hide_sprite(&mut order, "anna");
        assert_eq!(order, ["bob"]);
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
    fn clip_shortens_with_an_ellipsis() {
        assert_eq!(clip("hello", 10), "hello");
        assert_eq!(clip("hello world", 6), "hello…");
    }
}
