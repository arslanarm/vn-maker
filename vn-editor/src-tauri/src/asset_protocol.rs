//! `vnasset://` — asset bytes for the editor UI without JSON arrays.

use std::collections::HashMap;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::SystemTime;

use tauri::Manager;

use crate::assets::safe_existing_file;
use crate::commands::AppState;

type Response = tauri::http::Response<Vec<u8>>;

static THUMBNAILS: OnceLock<Mutex<HashMap<ThumbKey, Vec<u8>>>> = OnceLock::new();
static DECODE_GATE: OnceLock<DecodeGate> = OnceLock::new();

struct DecodeGate {
    active: Mutex<usize>,
    available: Condvar,
    limit: usize,
}

struct DecodePermit<'a> {
    gate: &'a DecodeGate,
}

impl Drop for DecodePermit<'_> {
    fn drop(&mut self) {
        *self.gate.active.lock().unwrap() -= 1;
        self.gate.available.notify_one();
    }
}

impl DecodeGate {
    fn new(limit: usize) -> Self {
        Self {
            active: Mutex::new(0),
            available: Condvar::new(),
            limit,
        }
    }

    fn acquire(&self) -> DecodePermit<'_> {
        let mut active = self.active.lock().unwrap();
        while *active >= self.limit {
            active = self.available.wait(active).unwrap();
        }
        *active += 1;
        DecodePermit { gate: self }
    }
}

fn decode_gate() -> &'static DecodeGate {
    DECODE_GATE.get_or_init(|| DecodeGate::new(4))
}

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
struct ThumbKey {
    path: PathBuf,
    modified: Option<SystemTime>,
    len: u64,
    px: u32,
}

pub fn spawn_response(
    app: &tauri::AppHandle,
    request: tauri::http::Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    let root = app.state::<AppState>().active_project_root();
    let path = request.uri().path().trim_start_matches('/').to_string();
    let query = request.uri().query().map(str::to_string);
    std::thread::spawn(move || {
        responder.respond(response(root, &path, query.as_deref()));
    });
}

fn response(root: Option<PathBuf>, path: &str, query: Option<&str>) -> Response {
    let Some(root) = root else {
        return reply(404, "no active project", "text/plain");
    };
    let path = percent_decode(path);
    let thumb = query
        .and_then(|query| query_value(query, "thumb"))
        .and_then(|value| value.parse::<u32>().ok())
        .map(|value| value.clamp(16, 1024));
    let file = match safe_existing_file(&root, &path) {
        Ok(file) => file,
        Err(error) => return reply(400, error, "text/plain"),
    };
    let mime = content_type(&path);
    if let Some(px) = thumb.filter(|_| mime.starts_with("image/")) {
        if let Some(bytes) = cached_thumbnail(&file, px) {
            return reply(200, bytes, "image/png");
        }
        let _permit = decode_gate().acquire();
        match thumbnail(&file, px) {
            Ok(bytes) => reply(200, bytes, "image/png"),
            Err(error) => reply(415, error, "text/plain"),
        }
    } else {
        match std::fs::read(&file) {
            Ok(bytes) => reply(200, bytes, mime),
            Err(error) => reply(404, error.to_string(), "text/plain"),
        }
    }
}

fn thumbnail_key(file: &Path, px: u32) -> Result<ThumbKey, String> {
    let meta = std::fs::metadata(file).map_err(|error| error.to_string())?;
    Ok(ThumbKey {
        path: file.to_path_buf(),
        modified: meta.modified().ok(),
        len: meta.len(),
        px,
    })
}

fn cached_thumbnail(file: &Path, px: u32) -> Option<Vec<u8>> {
    let key = thumbnail_key(file, px).ok()?;
    THUMBNAILS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap()
        .get(&key)
        .cloned()
}

fn thumbnail(file: &Path, px: u32) -> Result<Vec<u8>, String> {
    let key = thumbnail_key(file, px)?;
    let cache = THUMBNAILS.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(bytes) = cache.lock().unwrap().get(&key) {
        return Ok(bytes.clone());
    }
    let bytes = std::fs::read(file).map_err(|error| error.to_string())?;
    let image = image::load_from_memory(&bytes).map_err(|error| error.to_string())?;
    let resized = image.thumbnail(px, px);
    let mut out = Cursor::new(Vec::new());
    resized
        .write_to(&mut out, image::ImageFormat::Png)
        .map_err(|error| error.to_string())?;
    let bytes = out.into_inner();
    let mut cache = cache.lock().unwrap();
    cache.retain(|cached, _| !(cached.path == key.path && cached.px == key.px));
    if cache.len() >= 256 {
        cache.clear();
    }
    cache.insert(key, bytes.clone());
    Ok(bytes)
}

pub fn content_type(path: &str) -> &'static str {
    match path
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "ogg" => "audio/ogg",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        _ => "application/octet-stream",
    }
}

fn query_value(query: &str, name: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (key, value) = pair.split_once('=')?;
        (key == name).then(|| percent_decode(value))
    })
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(&value[index + 1..index + 3], 16) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn reply(status: u16, body: impl Into<Vec<u8>>, mime: &str) -> Response {
    tauri::http::Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .body(body.into())
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let path =
            std::env::temp_dir().join(format!("vn-asset-protocol-{name}-{}", std::process::id()));
        std::fs::remove_dir_all(&path).ok();
        std::fs::create_dir_all(path.join("assets/images")).unwrap();
        path
    }

    fn png(width: u32, height: u32) -> Vec<u8> {
        let image = image::RgbaImage::from_pixel(width, height, image::Rgba([1, 2, 3, 255]));
        let mut out = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut out, image::ImageFormat::Png)
            .unwrap();
        out.into_inner()
    }

    #[test]
    fn decodes_percent_escaped_paths() {
        assert_eq!(
            percent_decode("assets/images/a%20b.png"),
            "assets/images/a b.png"
        );
        assert_eq!(
            percent_decode("assets/images/a+b.png"),
            "assets/images/a+b.png"
        );
    }

    #[test]
    fn serves_correct_content_types() {
        assert_eq!(content_type("assets/images/bg.png"), "image/png");
        assert_eq!(content_type("assets/audio/theme.ogg"), "audio/ogg");
        assert_eq!(
            content_type("assets/fonts/f.otf"),
            "application/octet-stream"
        );
    }

    #[test]
    fn thumbnails_downscale_and_stay_within_bounds() {
        let root = temp("thumb");
        let file = root.join("assets/images/big.png");
        std::fs::write(&file, png(200, 100)).unwrap();
        let bytes = thumbnail(&file, 32).unwrap();
        let image = image::load_from_memory(&bytes).unwrap();
        assert!(image.width() <= 32 && image.height() <= 32);
        assert_eq!(image.width(), 32);
        assert_eq!(image.height(), 16);
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn rejects_escapes_and_symlinks() {
        let root = temp("safe");
        assert!(safe_existing_file(&root, "../secret").is_err());
        let outside = root.join("outside.png");
        std::fs::write(&outside, png(1, 1)).unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&outside, root.join("assets/images/link.png")).unwrap();
            assert!(safe_existing_file(&root, "assets/images/link.png")
                .unwrap_err()
                .contains("symlink"));
        }
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn thumbnail_cache_invalidates_on_size_or_time_change() {
        let root = temp("cache");
        let file = root.join("assets/images/c.png");
        std::fs::write(&file, png(40, 40)).unwrap();
        let first = image::load_from_memory(&thumbnail(&file, 20).unwrap()).unwrap();
        assert_eq!(first.width(), 20);
        assert_eq!(first.height(), 20);
        std::fs::write(&file, png(80, 20)).unwrap();
        let second = image::load_from_memory(&thumbnail(&file, 20).unwrap()).unwrap();
        assert_eq!(second.width(), 20);
        assert_eq!(second.height(), 5);
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn decode_gate_allows_at_most_four_parallel_workers() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;

        let gate = Arc::new(DecodeGate::new(4));
        let running = Arc::new(AtomicUsize::new(0));
        let peak = Arc::new(AtomicUsize::new(0));
        let mut handles = Vec::new();
        for _ in 0..8 {
            let gate = gate.clone();
            let running = running.clone();
            let peak = peak.clone();
            handles.push(std::thread::spawn(move || {
                let _permit = gate.acquire();
                let now = running.fetch_add(1, Ordering::SeqCst) + 1;
                peak.fetch_max(now, Ordering::SeqCst);
                std::thread::sleep(std::time::Duration::from_millis(40));
                running.fetch_sub(1, Ordering::SeqCst);
            }));
        }
        for handle in handles {
            handle.join().unwrap();
        }
        assert!(peak.load(Ordering::SeqCst) <= 4);
    }
}
