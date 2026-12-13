//! Wave-1 macroquad spike (task #zm6scrfk).
//!
//! Proves that macroquad meets the VN player requirements before real player
//! work starts: background + alpha sprite (PNG/JPEG/WebP), Cyrillic + CJK text
//! with a bundled SIL OFL font in a word-wrapped dialogue box, OGG/WAV audio
//! (MP3 on the web only), and a JSON save on native (per-user file) and on the
//! web (localStorage). This is throwaway code; the findings live in
//! `reports/macroquad-spike`.
//!
//! Run natively (needs the ALSA link workaround, see `how-to-run`):
//!   RUSTFLAGS="-L $HOME/.local/lib/alsa-link" \
//!     cargo run -p vn-player --features runtime --example spike
//! Headless screenshot (for CI / the task thread):
//!   ... --example spike -- --frames 30 --out /tmp/spike.png
//! Web:
//!   cargo build -p vn-player --features runtime --example spike \
//!     --target wasm32-unknown-unknown --release
//!   then serve `vn-player/web` with `spike.wasm` next to `index.html`.

use macroquad::prelude::*;

const FONT_BYTES: &[u8] = include_bytes!("../assets/spike/NotoSansCJKsc-spike-subset.otf");
const BG_PNG: &[u8] = include_bytes!("../assets/spike/bg.png");
const BG_JPG: &[u8] = include_bytes!("../assets/spike/bg.jpg");
const BG_WEBP: &[u8] = include_bytes!("../assets/spike/bg.webp");
const SPRITE_PNG: &[u8] = include_bytes!("../assets/spike/sprite.png");
const SFX_WAV: &[u8] = include_bytes!("../assets/spike/tone.wav");
const SFX_OGG: &[u8] = include_bytes!("../assets/spike/tone.ogg");
// Only the web build decodes MP3 (native audrey has no MP3 support).
#[cfg(target_arch = "wasm32")]
const SFX_MP3: &[u8] = include_bytes!("../assets/spike/tone.mp3");

const DIALOGUE: &str = "Привет, мир! 你好，世界 こんにちは\n\
     Добро пожаловать в визуальную новеллу. Это пример диалогового окна с \
     переносом слов. 欢迎来到视觉小说。这是一个带有自动换行的对话框示例。";

/// Version exported for `web/vn_localstorage.js` so miniquad's plugin version
/// check matches (see the plugin's `version` field).
#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn vn_save_crate_version() -> u32 {
    1
}

/// Save payload. Kept as JSON on native (a file) and on the web (localStorage)
/// so this proves the serialisation path, not just an ad-hoc format.
#[derive(serde::Serialize, serde::Deserialize, Default)]
struct SaveData {
    launches: u32,
}

mod save {
    use super::SaveData;

    #[cfg(not(target_arch = "wasm32"))]
    fn dir() -> std::path::PathBuf {
        dirs::data_dir()
            .unwrap_or_else(|| std::path::PathBuf::from("."))
            .join("vn-player-spike")
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn label() -> &'static str {
        "native file (~/.local/share/vn-player-spike)"
    }

    #[cfg(target_arch = "wasm32")]
    pub fn label() -> &'static str {
        "web localStorage"
    }

    #[cfg(target_arch = "wasm32")]
    mod local_storage {
        //! Thin binding to the tiny `vn_localstorage.js` miniquad plugin loaded
        //! by `web/index.html`. Strings cross as raw UTF-8 pointers into wasm
        //! memory; no extra JS-object crate is needed.

        extern "C" {
            fn vn_local_get(
                key_ptr: *const u8,
                key_len: u32,
                out_ptr: *mut u8,
                out_cap: u32,
            ) -> i32;
            fn vn_local_set(key_ptr: *const u8, key_len: u32, val_ptr: *const u8, val_len: u32);
        }

        pub fn get(key: &str) -> Option<String> {
            let mut buf = vec![0u8; 8192];
            let n = unsafe {
                vn_local_get(
                    key.as_ptr(),
                    key.len() as u32,
                    buf.as_mut_ptr(),
                    buf.len() as u32,
                )
            };
            if n < 0 {
                return None;
            }
            buf.truncate(n as usize);
            String::from_utf8(buf).ok()
        }

        pub fn set(key: &str, val: &str) {
            unsafe {
                vn_local_set(
                    key.as_ptr(),
                    key.len() as u32,
                    val.as_ptr(),
                    val.len() as u32,
                );
            }
        }
    }

    pub fn load() -> SaveData {
        let raw = {
            #[cfg(not(target_arch = "wasm32"))]
            {
                std::fs::read_to_string(dir().join("save.json")).ok()
            }
            #[cfg(target_arch = "wasm32")]
            {
                local_storage::get("vn-player-spike-save")
            }
        };
        raw.and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn store(data: &SaveData) {
        let Ok(raw) = serde_json::to_string(data) else {
            return;
        };
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = std::fs::create_dir_all(dir());
            let _ = std::fs::write(dir().join("save.json"), raw);
        }
        #[cfg(target_arch = "wasm32")]
        {
            local_storage::set("vn-player-spike-save", &raw);
        }
    }
}

/// Greedy word wrap: breaks at spaces for Latin/Cyrillic, and falls back to a
/// hard break between characters for CJK (which has no spaces). macroquad has
/// no built-in wrapping.
fn wrap(text: &str, font: &Font, size: u16, max_w: f32) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut cur = String::new();
    for ch in text.chars() {
        if ch == '\n' {
            lines.push(std::mem::take(&mut cur));
            continue;
        }
        let mut trial = cur.clone();
        trial.push(ch);
        let width = measure_text(&trial, Some(font), size, 1.0).width;
        if width <= max_w || cur.is_empty() {
            cur = trial;
        } else if let Some(pos) = cur.rfind(' ') {
            lines.push(cur[..pos].to_string());
            cur = cur[pos + 1..].to_string();
            cur.push(ch);
        } else {
            lines.push(std::mem::take(&mut cur));
            cur.push(ch);
        }
    }
    if !cur.trim().is_empty() {
        lines.push(cur);
    }
    lines
}

#[cfg(not(target_arch = "wasm32"))]
fn screenshot(path: &str) {
    get_screen_data().export_png(path);
    println!("wrote screenshot to {path}");
}

#[cfg(target_arch = "wasm32")]
fn screenshot(_path: &str) {
    println!("screenshots are taken by the browser (Playwright) on the web");
}

fn arg_value(name: &str) -> Option<String> {
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        if a == name {
            return args.next();
        }
    }
    None
}

fn load_texture(bytes: &[u8], format: Option<ImageFormat>) -> Result<Texture2D, String> {
    let image = Image::from_file_with_format(bytes, format).map_err(|e| e.to_string())?;
    Ok(Texture2D::from_image(&image))
}

struct Assets {
    font: Font,
    bg: Option<Texture2D>,
    sprite: Option<Texture2D>,
    status: Vec<String>,
    wav: Option<macroquad::audio::Sound>,
    ogg: Option<macroquad::audio::Sound>,
    mp3: Option<macroquad::audio::Sound>,
}

async fn load_assets() -> Assets {
    use macroquad::audio::load_sound_from_bytes;

    let mut status = Vec::new();
    let font = match load_ttf_font_from_bytes(FONT_BYTES) {
        Ok(f) => f,
        Err(e) => panic!("bundled font failed to load: {e}"),
    };
    status.push("font: Cyrillic + CJK ok (SIL OFL subset)".to_string());

    let png = load_texture(BG_PNG, Some(ImageFormat::Png));
    let jpg = load_texture(BG_JPG, None);
    let webp = load_texture(BG_WEBP, None);
    status.push(format!(
        "images: png={} jpeg={} webp={}",
        ok(&png),
        ok(&jpg),
        ok(&webp)
    ));
    let bg = png.or(jpg).or(webp).ok();
    let sprite = load_texture(SPRITE_PNG, Some(ImageFormat::Png)).ok();
    status.push(format!(
        "alpha sprite (png): {}",
        if sprite.is_some() { "ok" } else { "fail" }
    ));

    let wav = load_sound_from_bytes(SFX_WAV).await.ok();
    let ogg = load_sound_from_bytes(SFX_OGG).await.ok();
    // Native audrey (quad-snd) has no MP3 decoder and *panics* on it, so only
    // try MP3 on the web where decodeAudioData handles it.
    #[cfg(target_arch = "wasm32")]
    let mp3 = load_sound_from_bytes(SFX_MP3).await.ok();
    #[cfg(not(target_arch = "wasm32"))]
    let mp3: Option<macroquad::audio::Sound> = None;
    status.push(format!(
        "audio: wav={} ogg={} mp3={}",
        flag(wav.is_some()),
        flag(ogg.is_some()),
        if mp3.is_some() {
            "ok"
        } else if cfg!(target_arch = "wasm32") {
            "fail"
        } else {
            "n/a (native decoder has no mp3)"
        }
    ));

    Assets {
        font,
        bg,
        sprite,
        status,
        wav,
        ogg,
        mp3,
    }
}

fn ok<T>(v: &Result<T, String>) -> &'static str {
    flag(v.is_ok())
}

fn flag(v: bool) -> &'static str {
    if v {
        "ok"
    } else {
        "fail"
    }
}

#[macroquad::main("VN-Maker macroquad spike")]
async fn main() {
    let frame_limit: Option<u32> = arg_value("--frames").and_then(|v| v.parse().ok());
    let out_path = arg_value("--out");

    let assets = load_assets().await;

    let mut saved = save::load();
    saved.launches += 1;
    save::store(&saved);

    let mut volume: f32 = 0.6;
    let mut music_on = false;
    let mut last_action = String::from("click the window to play WAV + OGG");

    let mut frame: u32 = 0;
    loop {
        let sw = screen_width();
        let sh = screen_height();

        clear_background(Color::from_rgba(10, 12, 20, 255));

        if let Some(bg) = &assets.bg {
            let scale = (sw / bg.width()).max(sh / bg.height());
            let size = vec2(bg.width() * scale, bg.height() * scale);
            draw_texture_ex(
                bg,
                0.0,
                0.0,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(size),
                    ..Default::default()
                },
            );
        }
        if let Some(sprite) = &assets.sprite {
            let size = vec2(300.0, 420.0);
            draw_texture_ex(
                sprite,
                sw * 0.5 - size.x * 0.5,
                sh * 0.5 - size.y * 0.6,
                Color::new(1.0, 1.0, 1.0, 0.95),
                DrawTextureParams {
                    dest_size: Some(size),
                    ..Default::default()
                },
            );
        }

        // Top HUD: per-requirement status.
        let mut y = 28.0;
        let hud = |assets: &Assets, text: &str, y: &mut f32| {
            draw_text_ex(
                text,
                20.0,
                *y,
                TextParams {
                    font: Some(&assets.font),
                    font_size: 20,
                    color: Color::from_rgba(225, 235, 255, 255),
                    ..Default::default()
                },
            );
            *y += 26.0;
        };
        hud(&assets, "VN-Maker — macroquad spike (wave 1)", &mut y);
        for line in &assets.status {
            hud(&assets, line, &mut y);
        }
        let save_line = format!("save [{}]: launches = {}", save::label(), saved.launches);
        hud(&assets, &save_line, &mut y);
        let vol_line = format!(
            "music loop: {} | volume: {:.0}%",
            on_off(music_on),
            volume * 100.0
        );
        hud(&assets, &vol_line, &mut y);
        hud(&assets, &format!("last: {last_action}"), &mut y);

        // Dialogue box with wrapped Cyrillic + CJK.
        let box_h = 220.0;
        let box_y = sh - box_h - 24.0;
        draw_rectangle(
            24.0,
            box_y,
            sw - 48.0,
            box_h,
            Color::from_rgba(8, 10, 18, 220),
        );
        draw_rectangle_lines(
            24.0,
            box_y,
            sw - 48.0,
            box_h,
            2.0,
            Color::from_rgba(120, 150, 210, 255),
        );
        let text = wrap(DIALOGUE, &assets.font, 30, sw - 96.0);
        let mut ty = box_y + 52.0;
        for line in text.iter().take(4) {
            draw_text_ex(
                line,
                44.0,
                ty,
                TextParams {
                    font: Some(&assets.font),
                    font_size: 30,
                    color: WHITE,
                    ..Default::default()
                },
            );
            ty += 40.0;
        }

        // Input.
        if is_mouse_button_pressed(MouseButton::Left) {
            use macroquad::audio::{play_sound, PlaySoundParams};
            let mut played = Vec::new();
            if let Some(s) = &assets.wav {
                play_sound(
                    s,
                    PlaySoundParams {
                        looped: false,
                        volume,
                    },
                );
                played.push("WAV");
            }
            if let Some(s) = &assets.mp3 {
                play_sound(
                    s,
                    PlaySoundParams {
                        looped: false,
                        volume,
                    },
                );
                played.push("MP3");
            }
            if let Some(s) = &assets.ogg {
                play_sound(
                    s,
                    PlaySoundParams {
                        looped: false,
                        volume,
                    },
                );
                played.push("OGG");
            }
            last_action = if played.is_empty() {
                "no audio decoded on this platform".to_string()
            } else {
                format!("played {}", played.join(" + "))
            };
        }
        if is_key_pressed(KeyCode::M) {
            use macroquad::audio::{play_sound, stop_sound, PlaySoundParams};
            music_on = !music_on;
            if music_on {
                if let Some(s) = &assets.ogg {
                    play_sound(
                        s,
                        PlaySoundParams {
                            looped: true,
                            volume,
                        },
                    );
                }
                last_action = "music loop started".to_string();
            } else {
                if let Some(s) = &assets.ogg {
                    stop_sound(s);
                }
                last_action = "music loop stopped".to_string();
            }
        }
        if is_key_pressed(KeyCode::Up) || is_key_pressed(KeyCode::Down) {
            use macroquad::audio::set_sound_volume;
            volume = if is_key_pressed(KeyCode::Up) {
                (volume + 0.1).min(1.0)
            } else {
                (volume - 0.1).max(0.0)
            };
            for s in [assets.ogg.as_ref(), assets.wav.as_ref()]
                .into_iter()
                .flatten()
            {
                set_sound_volume(s, volume);
            }
            last_action = format!("volume {:.0}%", volume * 100.0);
        }
        if is_key_pressed(KeyCode::S) {
            saved.launches += 1;
            save::store(&saved);
            last_action = format!("saved (launches = {})", saved.launches);
        }

        if let Some(limit) = frame_limit {
            if frame >= limit {
                if let Some(path) = &out_path {
                    screenshot(path);
                }
                break;
            }
        }

        frame += 1;
        next_frame().await;
    }
}

fn on_off(v: bool) -> &'static str {
    if v {
        "on"
    } else {
        "off"
    }
}
