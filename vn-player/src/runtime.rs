//! The macroquad player: draws the story driven by [`vn_core::Story`].
//!
//! Everything the player shows comes from [`vn_core::story::Event`] plus
//! [`vn_core::Story::visual`]; the player never interprets the project format
//! itself. This module is behind the `runtime` cargo feature.

use std::collections::HashMap;

use macroquad::audio::{load_sound_from_bytes, play_sound, stop_sound, PlaySoundParams, Sound};
use macroquad::prelude::*;
use vn_core::bundle::Bundle;
use vn_core::story::{ChoiceView, Event, Story};
use vn_core::{Position, PositionPreset, Settings};

use crate::audio::is_supported;
use crate::layout::{text_max_lines, BOX_HEIGHT, LINE_HEIGHT, TEXT_TOP_PAD};

/// Bundled default font: Noto Sans CJK SC (SIL OFL 1.1) subset covering the
/// demo's Latin/Cyrillic/CJK text. Full per-project subsetting is wave 4.
const FONT_BYTES: &[u8] = include_bytes!("../assets/font/NotoSansCJKsc-subset.otf");

const TEXT_SIZE: u16 = 30;
const SPEAKER_SIZE: u16 = 28;
const BOX_MARGIN: f32 = 24.0;
const TEXT_LEFT_PAD: f32 = 24.0;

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

    let font = match load_ttf_font_from_bytes(FONT_BYTES) {
        Ok(font) => font,
        Err(error) => {
            eprintln!("bundled font failed to load: {error}");
            error_screen("The bundled font could not be loaded.").await;
            return;
        }
    };

    let settings = Settings::default();
    let mut textures = Textures::default();
    let sounds = load_audio(&bundle).await;
    let mut audio = Audio::new(sounds);

    let project = bundle.project();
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

    let mut screen = Screen::default();
    let mut sprite_order: Vec<String> = Vec::new();
    pump(
        &mut story,
        &bundle,
        &mut screen,
        &mut sprite_order,
        &mut audio,
        &settings,
        &font,
    );

    loop {
        let dt = get_frame_time();

        if let Screen::Line(dialogue) = &mut screen {
            dialogue.tick(dt, settings.text_speed);
        }

        draw(
            &story,
            &screen,
            &sprite_order,
            &settings,
            &font,
            &bundle,
            &mut textures,
        );

        let action = handle_input(&mut screen, &mut audio, &settings, &font, screen_width());
        match action {
            Action::None => {}
            Action::Advance => pump(
                &mut story,
                &bundle,
                &mut screen,
                &mut sprite_order,
                &mut audio,
                &settings,
                &font,
            ),
            Action::Choose(index) => {
                if let Err(error) = story.choose(index) {
                    eprintln!("could not take choice {index}: {error}");
                }
                pump(
                    &mut story,
                    &bundle,
                    &mut screen,
                    &mut sprite_order,
                    &mut audio,
                    &settings,
                    &font,
                );
            }
        }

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

/// The currently presented screen.
#[derive(Default)]
enum Screen {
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

enum Action {
    None,
    Advance,
    Choose(usize),
}

/// One dialogue line split into pages that fit the box, with a typewriter
/// reveal. Text is never silently dropped: overflow becomes another page.
struct Dialogue {
    speaker: Option<String>,
    name_color: Option<Color>,
    pages: Vec<String>,
    page: usize,
    revealed: f32,
}

impl Dialogue {
    fn new(
        speaker: Option<String>,
        name_color: Option<Color>,
        text: &str,
        font: &Font,
        max_width: f32,
        max_lines: usize,
    ) -> Self {
        Dialogue {
            speaker,
            name_color,
            pages: paginate(text, font, max_width, max_lines),
            page: 0,
            revealed: 0.0,
        }
    }

    fn page_len(&self) -> usize {
        self.pages
            .get(self.page)
            .map(|page| page.chars().count())
            .unwrap_or(0)
    }

    fn fully_revealed(&self) -> bool {
        self.revealed >= self.page_len() as f32
    }

    fn tick(&mut self, dt: f32, chars_per_second: f32) {
        let target = self.page_len() as f32;
        if self.revealed < target {
            self.revealed = (self.revealed + chars_per_second * dt).min(target);
        }
    }

    /// Advance the reveal/page. Returns true when the whole line has been shown
    /// and the story should move on.
    fn advance(&mut self) -> bool {
        if !self.fully_revealed() {
            self.revealed = self.page_len() as f32;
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

/// Consume events until a screen worth showing is reached.
fn pump(
    story: &mut Story,
    _bundle: &Bundle,
    screen: &mut Screen,
    sprite_order: &mut Vec<String>,
    audio: &mut Audio,
    settings: &Settings,
    font: &Font,
) {
    let max_width = screen_width() - BOX_MARGIN * 2.0 - TEXT_LEFT_PAD * 2.0;

    loop {
        match story.advance() {
            Event::Background { .. } => {}
            Event::Show { character, .. } => raise_sprite(sprite_order, &character),
            Event::Hide { character } => hide_sprite(sprite_order, &character),
            Event::Music { asset, looping } => {
                audio.set_music(asset.as_deref(), looping, settings.music_volume);
            }
            Event::Sound { asset } => {
                audio.play_effect(&asset, settings.sound_volume);
            }
            Event::Line {
                speaker_name,
                name_color,
                text,
                ..
            } => {
                let max_lines = text_max_lines(speaker_name.is_some());
                *screen = Screen::Line(Dialogue::new(
                    speaker_name,
                    name_color.as_deref().and_then(parse_hex_color),
                    &text,
                    font,
                    max_width,
                    max_lines,
                ));
                return;
            }
            Event::Choice { options } => {
                *screen = Screen::Choice {
                    options,
                    selected: 0,
                };
                return;
            }
            Event::End => {
                *screen = Screen::End {
                    stuck: story.stuck_at().map(str::to_string),
                };
                return;
            }
        }
    }
}

fn handle_input(
    screen: &mut Screen,
    audio: &mut Audio,
    settings: &Settings,
    _font: &Font,
    screen_width: f32,
) -> Action {
    let clicked = is_mouse_button_pressed(MouseButton::Left);
    let key_confirm = is_key_pressed(KeyCode::Space)
        || is_key_pressed(KeyCode::Enter)
        || is_key_pressed(KeyCode::KpEnter);
    let confirm = clicked || key_confirm;

    if clicked || confirm || is_key_pressed(KeyCode::Escape) {
        audio.unlock(settings.music_volume);
    }

    match screen {
        Screen::Line(dialogue) => {
            if confirm && dialogue.advance() {
                Action::Advance
            } else {
                Action::None
            }
        }
        Screen::Choice { options, selected } => {
            if options.is_empty() {
                return Action::None;
            }
            if is_key_pressed(KeyCode::Down) {
                *selected = (*selected + 1) % options.len();
            }
            if is_key_pressed(KeyCode::Up) {
                *selected = (*selected + options.len() - 1) % options.len();
            }

            let rects = choice_rects(options.len(), screen_width);
            if let Some((x, y)) = mouse_position_opt() {
                for (index, rect) in rects.iter().enumerate() {
                    if point_in_rect(x, y, *rect) {
                        *selected = index;
                    }
                }
            }

            let mut picked = None;
            if key_confirm {
                picked = Some(*selected);
            }
            if clicked {
                if let Some((x, y)) = mouse_position_opt() {
                    for (index, rect) in rects.iter().enumerate() {
                        if point_in_rect(x, y, *rect) {
                            picked = Some(index);
                        }
                    }
                }
            }
            match picked {
                Some(index) if index < options.len() => Action::Choose(index),
                _ => Action::None,
            }
        }
        Screen::End { .. } | Screen::Blank => Action::None,
    }
}

fn mouse_position_opt() -> Option<(f32, f32)> {
    let (x, y) = mouse_position();
    if x.is_finite() && y.is_finite() {
        Some((x, y))
    } else {
        None
    }
}

fn point_in_rect(x: f32, y: f32, rect: Rect) -> bool {
    x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

fn draw(
    story: &Story,
    screen: &Screen,
    sprite_order: &[String],
    _settings: &Settings,
    font: &Font,
    bundle: &Bundle,
    textures: &mut Textures,
) {
    let sw = screen_width();
    let sh = screen_height();

    clear_background(Color::from_rgba(8, 10, 16, 255));

    let visual = story.visual();
    if let Some(asset) = &visual.background {
        if let Some(texture) = textures.get(bundle, asset) {
            draw_cover(&texture, sw, sh);
        }
    }

    draw_sprites(visual, sprite_order, sw, sh, bundle, textures);

    match screen {
        Screen::Line(dialogue) => {
            draw_dialogue(dialogue, font, sw, sh);
        }
        Screen::Choice { options, selected } => {
            draw_choice(options, *selected, font, sw, sh);
        }
        Screen::End { stuck } => {
            draw_end(stuck.as_deref(), font, sw, sh);
        }
        Screen::Blank => {}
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
    // Draw in `show` order so the last shown sprite is on top. Sprites missing
    // from the tracked order (e.g. a restored state) are drawn afterwards so
    // nothing disappears.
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

    // A small "more" marker while the line is fully shown. Drawn as a shape so
    // it does not depend on the font subset covering a triangle glyph.
    if dialogue.fully_revealed() {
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

// ---------------------------------------------------------------------------
// Word wrap + pagination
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

/// Wrap `text` and split it into pages of at most `max_lines` lines, so no text
/// is ever cut off.
fn paginate(text: &str, font: &Font, max_width: f32, max_lines: usize) -> Vec<String> {
    let lines = wrap(text, Some(font), TEXT_SIZE, max_width);
    let max_lines = max_lines.max(1);
    lines
        .chunks(max_lines)
        .map(|chunk| chunk.join("\n"))
        .collect()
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
            // Native audio needs no user gesture; the web build suspends the
            // AudioContext until the first click/key press.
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
        // quad-snd/audrey panics on an unrecognised or corrupt file, so fully
        // decode-check native audio before handing the bytes over.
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
}
