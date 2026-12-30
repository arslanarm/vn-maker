//! Play-from-here preview: pack the active project, copy the web player
//! template into the cache preview dir, and serve it through the `vnprev://`
//! custom scheme (no localhost server).

use serde::Deserialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use vn_core::error::AppError;
use vn_core::issues::FixTarget;

static PREPARE_LOCK: Mutex<()> = Mutex::new(());

const TEMPLATE_FILES: [&str; 7] = [
    "mq_js_bundle.js",
    "vn_localstorage.js",
    "vn_screenshot.js",
    "vn-player.wasm",
    "vn_preview.js",
    "vn_loader.js",
    "vn_bundle.js",
];

/// Validate the scene/step a preview asks to start at; returns a structured
/// `preview.start` error pointing at Project → Start scene or the step.
pub fn check_preview_target(
    project: &vn_core::Project,
    scene: &str,
    step_id: Option<&str>,
) -> Result<(), AppError> {
    if !project.scenes.contains_key(scene) {
        let raw = format!("unknown scene `{scene}`");
        let message = format!("Could not start the story: {raw}");
        return Err(AppError::new("preview.start", message)
            .with_target(FixTarget::project_field("start_scene"))
            .with_details(raw));
    }
    if let Some(step_id) = step_id {
        let has_step = project
            .scenes
            .get(scene)
            .is_some_and(|scene_ref| scene_ref.steps.iter().any(|step| step.id() == step_id));
        if !has_step {
            let raw = format!("unknown step `{step_id}` in scene `{scene}`");
            let message = format!("Could not start the story: {raw}");
            return Err(AppError::new("preview.start", message)
                .with_target(FixTarget::story_field(
                    scene,
                    None,
                    Some(step_id.to_string()),
                    "step_id",
                ))
                .with_details(raw));
        }
    }
    Ok(())
}

/// Pack the project and prepare `<cache>/preview` for the custom scheme.
pub fn prepare(
    project_root: &Path,
    templates_dir: &Path,
    cache_dir: &Path,
) -> Result<PathBuf, AppError> {
    prepare_from_snapshot(project_root, templates_dir, cache_dir, &BTreeMap::new())
}

/// Pack failure as a structured `preview.validation` error; the first issue's
/// target lets the editor jump directly to the first problem.
fn pack_error_app(error: vn_export::BundleError) -> AppError {
    let (count, target) = match &error {
        vn_export::BundleError::Invalid { issues } => (
            Some(issues.len()),
            issues.first().map(|issue| issue.target.clone()),
        ),
        _ => (None, None),
    };
    let raw = pack_error_message(error);
    let mut app = AppError::new("preview.validation", raw.clone()).with_details(raw);
    if let Some(count) = count {
        app = app.with_param("count", count.to_string());
    }
    if let Some(target) = target {
        app = app.with_target(target);
    }
    app
}

/// Keep the validation source in the pack failure so the editor can say
/// "theme/screens/project has problems" and offer the Problems tab.
fn pack_error_message(error: vn_export::BundleError) -> String {
    if let vn_export::BundleError::Invalid { issues } = &error {
        let has_theme = issues
            .iter()
            .any(|issue| issue.kind.as_str().starts_with("theme_"));
        let has_screens = issues
            .iter()
            .any(|issue| issue.kind.as_str().starts_with("screens_"));
        let source = if has_theme && !has_screens {
            "theme"
        } else if has_screens && !has_theme {
            "screens"
        } else {
            "project"
        };
        let first = issues
            .first()
            .map(|issue| issue.message.as_str())
            .unwrap_or("");
        return format!("{source} has {} blocking problem(s): {first}", issues.len());
    }
    format!("cannot pack the preview: {error}")
}

/// What the web player says it can read. A template without readable metadata
/// is an old one.
fn player_meta(templates_dir: &Path) -> Option<vn_export::TemplateMeta> {
    let path = templates_dir
        .join("web")
        .join(vn_export::TEMPLATE_META_FILE);
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

/// The theme gates the web player is behind on: the preview's copy goes without
/// their fields. Empty for current templates.
pub fn theme_gates_behind(templates_dir: &Path) -> BTreeMap<String, u32> {
    match player_meta(templates_dir) {
        Some(meta) => meta.theme_gates_behind(),
        None => vn_core::theme_gates::gates_behind(|_| 0),
    }
}

/// The scene file without its `keep_layer` marks, which an older player can't
/// read; `None` when it has none.
fn without_layer_marks(scene: &[u8]) -> Option<Vec<u8>> {
    let mut scene: serde_json::Value = serde_json::from_slice(scene).ok()?;
    let mut dropped = false;
    for step in scene.get_mut("steps")?.as_array_mut()? {
        if let Some(step) = step.as_object_mut() {
            dropped |= step.remove("keep_layer").is_some();
        }
    }
    dropped.then(|| serde_json::to_vec(&scene).ok()).flatten()
}

/// The scenes and the theme on disk that the bundle takes because `overrides`
/// has no project of its own (with one, the packer leaves them out).
fn add_files_from_disk(project_root: &Path, overrides: &mut BTreeMap<String, Vec<u8>>) {
    if overrides.contains_key("project.json") {
        return;
    }
    let scenes = std::fs::read_dir(project_root.join("scenes"));
    let scenes = scenes.into_iter().flatten().flatten().map(|entry| {
        let name = entry.file_name();
        format!("scenes/{}", name.to_string_lossy())
    });
    let scenes = scenes.filter(|path| path.ends_with(".json"));
    for path in scenes.chain([vn_core::theme::THEME_FILE.to_string()]) {
        if let Ok(bytes) = std::fs::read(project_root.join(&path)) {
            overrides.entry(path).or_insert(bytes);
        }
    }
}

/// Like [`prepare`], but replaces project/theme JSON files with unsaved bytes
/// from the editor snapshot. Assets stay on disk; the project is not written.
/// For an older player the preview's copy goes without `keep_layer` and without
/// the theme fields it can't read, so there is a picture; the editor says what
/// differs.
pub fn prepare_from_snapshot(
    project_root: &Path,
    templates_dir: &Path,
    cache_dir: &Path,
    overrides: &BTreeMap<String, Vec<u8>>,
) -> Result<PathBuf, AppError> {
    let _guard = PREPARE_LOCK
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    let tmp = cache_dir.with_file_name(format!(
        "{}.tmp",
        cache_dir.file_name().unwrap_or_default().to_string_lossy()
    ));
    let start_error = |raw: String| AppError::new("preview.start", raw.clone()).with_details(raw);
    if tmp.exists() {
        std::fs::remove_dir_all(&tmp).map_err(|error| start_error(error.to_string()))?;
    }
    std::fs::create_dir_all(&tmp).map_err(|error| start_error(error.to_string()))?;

    let mut overrides = overrides.clone();
    let behind = theme_gates_behind(templates_dir);
    let forgets_layers =
        player_meta(templates_dir).is_none_or(|meta| meta.sprite_layer_version < 1);
    if forgets_layers || !behind.is_empty() {
        add_files_from_disk(project_root, &mut overrides);
    }
    if forgets_layers {
        for (path, bytes) in &mut overrides {
            if path.starts_with("scenes/") {
                if let Some(plain) = without_layer_marks(bytes) {
                    *bytes = plain;
                }
            }
        }
    }
    if !behind.is_empty() {
        if let Some(theme) = overrides.get_mut(vn_core::theme::THEME_FILE) {
            if let Ok(text) = std::str::from_utf8(theme) {
                *theme = vn_core::theme_gates::theme_for_player(text, &behind)
                    .theme
                    .into_bytes();
            }
        }
    }

    let fonts = crate::fonts::bytes();
    let bundle = vn_export::pack_project_dir_with_overrides(
        project_root,
        &overrides,
        vn_export::PackOptions {
            font: fonts.font.as_deref(),
            font_license: fonts.license.as_deref(),
            second_font: fonts.second.as_deref(),
            second_font_license: fonts.second_license.as_deref(),
            preview: true,
        },
    )
    .map_err(pack_error_app)?;
    std::fs::write(tmp.join("game.vnb"), bundle).map_err(|error| start_error(error.to_string()))?;

    let web = templates_dir.join("web");
    let template_missing = |raw: String| {
        AppError::new("preview.template_missing", raw.clone())
            .with_target(FixTarget::export_target(
                "web",
                Some(if cfg!(debug_assertions) {
                    "build_templates"
                } else {
                    "reinstall"
                }),
            ))
            .with_details(raw)
    };
    if !web.join("vn-player.wasm").is_file() {
        return Err(template_missing(format!(
            "Preview template is missing `{}`. Run scripts/build-player.sh web.",
            web.join("vn-player.wasm").display()
        )));
    }
    let index = std::fs::read_to_string(web.join("index.html"))
        .map_err(|error| template_missing(format!("cannot read the web template: {error}")))?;
    std::fs::write(tmp.join("player.html"), index)
        .map_err(|error| start_error(error.to_string()))?;
    for name in TEMPLATE_FILES {
        let source = web.join(name);
        if !source.is_file() {
            return Err(template_missing(format!(
                "Web template is missing `{name}`. Run scripts/build-player.sh web."
            )));
        }
        std::fs::copy(&source, tmp.join(name)).map_err(|error| start_error(error.to_string()))?;
    }
    if cache_dir.exists() {
        std::fs::remove_dir_all(cache_dir).map_err(|error| start_error(error.to_string()))?;
    }
    std::fs::rename(&tmp, cache_dir).map_err(|error| start_error(error.to_string()))?;
    Ok(cache_dir.to_path_buf())
}

/// Build the in-memory override map for a preview bundle from the editor's
/// current (possibly unsaved) snapshot. `screens_json` follows the same rule as
/// the editor save: empty/null screens content inserts no override, so the pack
/// drops any stale on-disk `screens.json` and the bundle has none.
pub fn snapshot_overrides(
    project: &vn_core::Project,
    theme_json: Option<&str>,
    screens_json: Option<&str>,
) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let mut overrides = BTreeMap::new();
    let files = project.to_files().map_err(|error| error.to_string())?;
    for (path, text) in files {
        overrides.insert(path, text.into_bytes());
    }
    if let Some(theme) = theme_json {
        if !theme.trim().is_empty() && theme.trim() != "null" {
            let parsed =
                vn_core::theme::Theme::from_json(theme).map_err(|error| error.to_string())?;
            let canonical = parsed.to_json().map_err(|error| error.to_string())?;
            overrides.insert(
                vn_core::theme::THEME_FILE.to_string(),
                canonical.into_bytes(),
            );
        }
    }
    if let Some(screens) = screens_json {
        if !screens.trim().is_empty() && screens.trim() != "null" {
            let parsed =
                vn_core::screens::Screens::from_json(screens).map_err(|error| error.to_string())?;
            if !parsed.is_empty() {
                let canonical = parsed.to_json().map_err(|error| error.to_string())?;
                overrides.insert(
                    vn_core::screens::SCREENS_FILE.to_string(),
                    canonical.into_bytes(),
                );
            }
        }
    }
    Ok(overrides)
}

/// Numeric ordering key for editor generation ids `g<timestamp>-<counter>`.
/// Anything else is garbage/in-flight and is never treated as a generation.
fn generation_key(name: &str) -> Option<(u64, u64)> {
    let rest = name.strip_prefix('g')?;
    let (timestamp, counter) = rest.split_once('-')?;
    if timestamp.is_empty()
        || counter.is_empty()
        || !timestamp.bytes().all(|byte| byte.is_ascii_digit())
        || !counter.bytes().all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    Some((timestamp.parse().ok()?, counter.parse().ok()?))
}

/// Remove still-preview generations strictly older than the oldest `keep`
/// generation (numeric `(timestamp, counter)` order). Newer built or in-flight
/// generations, `.tmp` builds, and invalid names are left alone.
pub fn clean_preview_still(data_dir: &Path, keep: &[String]) -> Result<(), String> {
    let Some(min_keep) = keep.iter().filter_map(|name| generation_key(name)).min() else {
        return Ok(());
    };
    let _guard = PREPARE_LOCK
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    let root = data_dir.join("preview-still");
    if !root.is_dir() {
        return Ok(());
    }
    let entries = std::fs::read_dir(&root).map_err(|error| error.to_string())?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(key) = generation_key(&name) else {
            continue;
        };
        if key >= min_keep {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            let _ = std::fs::remove_dir_all(path);
        } else {
            let _ = std::fs::remove_file(path);
        }
    }
    Ok(())
}

/// The URL the preview window loads. On Windows and Android custom protocols
/// are served as `http://<scheme>.localhost`; Linux/macOS keep `vnprev://`.
pub fn url() -> &'static str {
    #[cfg(any(windows, target_os = "android"))]
    {
        "http://vnprev.localhost/index.html"
    }
    #[cfg(not(any(windows, target_os = "android")))]
    {
        "vnprev://localhost/index.html"
    }
}

/// The player page inside the dedicated still-preview cache.
pub fn player_url() -> &'static str {
    #[cfg(any(windows, target_os = "android"))]
    {
        "http://vnprev.localhost/still/player.html"
    }
    #[cfg(not(any(windows, target_os = "android")))]
    {
        "vnprev://localhost/still/player.html"
    }
}

/// Percent-encode one URL query value (slugs are normally safe, but never trust
/// arbitrary editor text in a URL).
pub fn encode_query(value: &str) -> String {
    let mut out = String::new();
    for byte in value.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Build the still/play player URL for a generation directory + `scene`/`step`.
pub fn still_url(
    generation: &str,
    scene: &str,
    step: Option<&str>,
    play: bool,
    stamp: u128,
) -> String {
    let encoded_gen = encode_query(generation);
    let base = player_url().replace(
        "/still/player.html",
        &format!("/still/{encoded_gen}/player.html"),
    );
    let mut query = format!("scene={}&audio=0", encode_query(scene));
    if let Some(step) = step.filter(|step| !step.is_empty()) {
        query.push_str(&format!("&step={}", encode_query(step)));
    }
    if !play {
        query.push_str("&still=1");
    }
    format!("{base}?{query}&v={stamp}")
}

/// Safe generation directory name (no path traversal).
pub fn valid_generation(generation: &str) -> bool {
    !generation.is_empty()
        && generation.len() <= 80
        && generation
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

/// Serve a request from either the full-preview cache (`/...`) or the dedicated
/// still-preview cache (`/still/...`).
pub fn response_for(data_dir: &Path, path: &str) -> tauri::http::Response<Vec<u8>> {
    if let Some(rest) = path.strip_prefix("/still/") {
        let (generation, file) = rest.split_once('/').unwrap_or((rest, ""));
        if !valid_generation(generation) {
            return reply(400, "bad request", "text/plain");
        }
        response(&data_dir.join("preview-still").join(generation), file)
    } else {
        response(&data_dir.join("preview"), path)
    }
}

/// What the "Play from here" window says itself, in the editor's language.
#[derive(Clone, Debug, Deserialize)]
pub struct PreviewWords {
    /// The language of the loading screen (`?lang=`).
    pub lang: String,
    pub title: String,
    pub ended: String,
    pub stuck: String,
    /// With `{message}` in it.
    pub failed: String,
}

impl Default for PreviewWords {
    fn default() -> Self {
        PreviewWords {
            lang: "en".into(),
            title: "Preview".into(),
            ended: "The End".into(),
            stuck: "The story has stopped: nothing leads on from this scene.".into(),
            failed: "Preview failed: {message}".into(),
        }
    }
}

/// Write the wrapper page with the preview iframe and bridge forwarding.
/// The preview page. `step` starts the story at that step of the scene (the
/// player's `?step=`); without it the scene plays from its start.
/// `lead_in`: the scenes leading into `scene`, oldest first (the chain its
/// still gets): the player starts on the stage they left (#f7na4bzp).
pub fn write_wrapper(
    cache_dir: &Path,
    scene: &str,
    step: Option<&str>,
    lead_in: &[String],
    audio: bool,
    words: &PreviewWords,
) -> Result<(), String> {
    let scene_json = serde_json::to_string(scene).map_err(|error| error.to_string())?;
    let step_json = serde_json::to_string(&step).map_err(|error| error.to_string())?;
    let lead_in_json = serde_json::to_string(lead_in).map_err(|error| error.to_string())?;
    let lang = encode_query(&words.lang);
    let json = |text: &String| serde_json::to_string(text).map_err(|error| error.to_string());
    let (ended, stuck, failed) = (
        json(&words.ended)?,
        json(&words.stuck)?,
        json(&words.failed)?,
    );
    let audio_query = if audio { "" } else { " + \"&audio=0\"" };
    let html = format!(
        r#"<!doctype html><html><head><meta charset="utf-8"><title>Preview</title>
<style>html,body,iframe{{margin:0;padding:0;width:100%;height:100%;border:0;background:#000;overflow:hidden}}#status{{position:fixed;left:8px;bottom:8px;color:#ddd;background:rgba(0,0,0,.6);font:14px sans-serif;padding:4px 8px;border-radius:6px;display:none}}</style>
</head><body>
<iframe id="player" title="Preview"></iframe><div id="status"></div>
<script>
const scene = {scene_json};
const step = {step_json};
const leadIn = {lead_in_json};
const frame = document.getElementById("player");
const status = document.getElementById("status");
frame.src = "player.html?scene=" + encodeURIComponent(scene) + (step ? "&step=" + encodeURIComponent(step) : "") + (leadIn.length ? "&lead_in=" + leadIn.map(encodeURIComponent).join(",") : "") + "&lang={lang}"{audio_query};
function show(text) {{ status.textContent = text; status.style.display = "block"; }}
window.addEventListener("message", (event) => {{
  const data = event.data || {{}};
  if (data.type === "vn-preview-stuck") {{
    show({stuck});
    if (window.__TAURI__?.core?.invoke) {{
      window.__TAURI__.core.invoke("preview_stuck", {{ scene: data.scene }}).catch(() => {{}});
    }}
  }} else if (data.type === "vn-preview-ended") {{
    show({ended});
  }} else if (data.type === "vn-preview-audio-warning") {{
    show(data.message);
    if (window.__TAURI__?.core?.invoke) {{
      window.__TAURI__.core.invoke("preview_warning", {{ message: data.message, code: data.code || null, asset_path: data.assetPath || null }}).catch(() => {{}});
    }}
  }} else if (data.type === "vn-preview-error") {{
    show({failed}.replace("{{message}}", () => data.message));
    if (window.__TAURI__?.core?.invoke) {{
      window.__TAURI__.core.invoke("preview_error", {{ message: data.message }}).catch(() => {{}});
    }}
  }}
}});
</script></body></html>"#
    );
    std::fs::write(cache_dir.join("index.html"), html).map_err(|error| error.to_string())
}

/// Serve one `vnprev://` request from the preview cache, safely.
pub fn response(cache_dir: &Path, path: &str) -> tauri::http::Response<Vec<u8>> {
    let name = path.trim_start_matches('/');
    let name = if name.is_empty() { "index.html" } else { name };
    if name.contains("..") || name.contains('\\') || name.starts_with('/') {
        return reply(400, "bad request", "text/plain");
    }
    match std::fs::read(cache_dir.join(name)) {
        Ok(bytes) => {
            let mime = match name.rsplit('.').next().unwrap_or_default() {
                "html" => "text/html; charset=utf-8",
                "js" => "text/javascript",
                "wasm" => "application/wasm",
                "json" => "application/json",
                "png" => "image/png",
                _ => "application/octet-stream",
            };
            reply(200, bytes, mime)
        }
        Err(_) => reply(404, "not found", "text/plain"),
    }
}

fn reply(status: u16, body: impl Into<Vec<u8>>, mime: &str) -> tauri::http::Response<Vec<u8>> {
    tauri::http::Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .body(body.into())
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepares_preview_files_and_serves_them_safely() {
        let dir = std::env::temp_dir().join(format!("vn-preview-ok-{}", std::process::id()));
        let project = dir.join("project");
        let templates = dir.join("templates");
        let web = templates.join("web");
        let cache = dir.join("cache");
        std::fs::create_dir_all(web.join("assets")).unwrap();
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(
            project.join("project.json"),
            br#"{"format_version":2,"title":"P","start_scene":"s"}"#,
        )
        .unwrap();
        std::fs::create_dir_all(project.join("scenes")).unwrap();
        std::fs::write(
            project.join("scenes/s.json"),
            br#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#,
        )
        .unwrap();
        for name in [
            "vn-player.wasm",
            "mq_js_bundle.js",
            "vn_localstorage.js",
            "vn_screenshot.js",
            "vn_preview.js",
            "vn_loader.js",
            "vn_bundle.js",
        ] {
            std::fs::write(web.join(name), b"stub").unwrap();
        }
        std::fs::write(web.join("index.html"), "<title>x</title>").unwrap();

        prepare(&project, &templates, &cache).unwrap();
        write_wrapper(&cache, "s", None, &[], true, &PreviewWords::default()).unwrap();
        assert!(cache.join("game.vnb").is_file());
        let index_html = std::fs::read_to_string(cache.join("index.html")).unwrap();
        assert!(index_html.contains("vn-preview-stuck"));
        assert!(index_html.contains("vn-preview-error"));
        assert!(index_html.contains("preview_error"));
        assert!(index_html.contains("preview_warning"));
        assert!(index_html.contains("vn-preview-audio-warning"));
        assert!(cache.join("player.html").is_file());
        assert!(index_html.contains("const step = null;"));
        write_wrapper(&cache, "s", None, &[], false, &PreviewWords::default()).unwrap();
        let muted = std::fs::read_to_string(cache.join("index.html")).unwrap();
        assert!(muted.contains("&audio=0"));
        assert!(muted.contains(r#"+ "&lang=en""#) && muted.contains(r#"show("The End")"#));
        let words = PreviewWords {
            lang: "ru".into(),
            title: "Превью".into(),
            ended: "Конец".into(),
            stuck: "Дальше \"некуда\"".into(),
            failed: "Сбой: {message}".into(),
        };
        write_wrapper(&cache, "s", None, &[], true, &words).unwrap();
        let russian = std::fs::read_to_string(cache.join("index.html")).unwrap();
        assert!(russian.contains(r#"+ "&lang=ru""#));
        assert!(russian.contains(r#"show("Конец")"#));
        assert!(russian.contains(r#"show("Дальше \"некуда\"")"#));
        assert!(
            russian.contains(r#"show("Сбой: {message}".replace("{message}", () => data.message))"#)
        );
        assert!(!russian.contains("The End"));
        // Play from a moment: the player gets `&step=` with the step id, quoted for JS.
        write_wrapper(
            &cache,
            "s",
            Some("step \"2\""),
            &[],
            true,
            &PreviewWords::default(),
        )
        .unwrap();
        let from_step = std::fs::read_to_string(cache.join("index.html")).unwrap();
        assert!(from_step.contains(r#"const step = "step \"2\"";"#));
        assert!(from_step.contains("const leadIn = [];"));
        // A scene with a lead-in: the player gets `&lead_in=` with each id
        // encoded on its own, as the still does (#f7na4bzp).
        write_wrapper(
            &cache,
            "s",
            None,
            &["a".into(), "b,c".into()],
            true,
            &PreviewWords::default(),
        )
        .unwrap();
        let led = std::fs::read_to_string(cache.join("index.html")).unwrap();
        assert!(led.contains(r#"const leadIn = ["a","b,c"];"#));
        assert!(led.contains(r#""&lead_in=" + leadIn.map(encodeURIComponent).join(",")"#));
        assert!(from_step.contains(r#"(step ? "&step=" + encodeURIComponent(step) : "")"#));
        let index = response(&cache, "/index.html");
        assert_eq!(index.status(), 200);
        let traversal = response(&cache, "/../secret");
        assert_eq!(traversal.status(), 400);
        assert_eq!(response(&cache, "/missing.js").status(), 404);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn snapshot_preview_uses_its_own_cache_and_never_touches_project_or_full_preview() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("vn-preview-still-{}-{unique}", std::process::id()));
        let project = dir.join("project");
        let templates = dir.join("templates");
        let full_cache = dir.join("preview");
        let still_cache = dir.join("preview-still").join("gen1");
        std::fs::create_dir_all(project.join("scenes")).unwrap();
        std::fs::create_dir_all(project.join("assets")).unwrap();
        std::fs::create_dir_all(templates.join("web")).unwrap();
        std::fs::write(
            project.join("project.json"),
            br#"{"format_version":5,"title":"Disk","start_scene":"s"}"#,
        )
        .unwrap();
        std::fs::write(
            project.join("scenes/s.json"),
            br#"{"id":"s","title":"DiskScene","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#,
        )
        .unwrap();
        std::fs::write(project.join("assets/a.bin"), b"asset").unwrap();
        std::fs::write(templates.join("web/vn-player.wasm"), b"stub").unwrap();
        for name in [
            "mq_js_bundle.js",
            "vn_localstorage.js",
            "vn_screenshot.js",
            "vn_preview.js",
            "vn_loader.js",
            "vn_bundle.js",
        ] {
            std::fs::write(templates.join("web").join(name), b"stub").unwrap();
        }
        std::fs::write(templates.join("web/index.html"), "<title>x</title>").unwrap();
        prepare(&project, &templates, &full_cache).unwrap();
        let full_bundle = std::fs::read(full_cache.join("game.vnb")).unwrap();
        let disk_project = std::fs::read(project.join("project.json")).unwrap();

        let mut overrides = BTreeMap::new();
        overrides.insert(
            "project.json".into(),
            br#"{"format_version":5,"title":"Memory","start_scene":"s"}"#.to_vec(),
        );
        overrides.insert(
            "scenes/s.json".into(),
            br#"{"id":"s","title":"MemoryScene","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#.to_vec(),
        );
        prepare_from_snapshot(&project, &templates, &still_cache, &overrides).unwrap();
        assert!(still_cache.join("player.html").is_file());
        let still_bundle = std::fs::read(still_cache.join("game.vnb")).unwrap();
        assert_ne!(still_bundle, full_bundle);
        let packed = vn_core::bundle::Bundle::open(&still_bundle).unwrap();
        assert_eq!(packed.project().meta.title, "Memory");
        assert_eq!(packed.project().scenes["s"].title, "MemoryScene");
        assert_eq!(
            packed.asset("assets/a.bin").unwrap(),
            Some(b"asset".to_vec())
        );
        // Project files and the full preview cache are untouched.
        assert_eq!(
            std::fs::read(project.join("project.json")).unwrap(),
            disk_project
        );
        assert_eq!(
            std::fs::read(full_cache.join("game.vnb")).unwrap(),
            full_bundle
        );

        let data_dir = dir.clone();
        let still = response_for(&data_dir, "/still/gen1/player.html");
        assert_eq!(still.status(), 200);
        let still_missing = response_for(&data_dir, "/still/gen1/index.html");
        assert_eq!(still_missing.status(), 404);
        let full = response_for(&data_dir, "/player.html");
        assert_eq!(full.status(), 200);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Without a snapshot the bundle is made of the files on disk; they go to
    /// an older player like the snapshot's, and stay as they are themselves.
    #[test]
    fn an_older_player_gets_the_files_on_disk_without_what_it_cannot_read() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("vn-preview-disk-{}-{unique}", std::process::id()));
        let root = dir.join("project");
        let templates = dir.join("templates");
        for folder in ["assets/images", "characters", "scenes"] {
            std::fs::create_dir_all(root.join(folder)).unwrap();
        }
        std::fs::create_dir_all(templates.join("web")).unwrap();
        for name in TEMPLATE_FILES {
            std::fs::write(templates.join("web").join(name), b"stub").unwrap();
        }
        std::fs::write(templates.join("web/index.html"), "<title>x</title>").unwrap();
        std::fs::copy(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../examples/demo/assets/images/anna_neutral.png"),
            root.join("assets/images/anna.png"),
        )
        .unwrap();
        let scene = r#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[{"type":"show","id":"a","character":"anna","expression":"neutral","position":"center","keep_layer":true}],"exit":{"type":"end"}}"#;
        let theme = r#"{"theme_version":4,"save_slots":{"empty_align":"left","columns":2}}"#;
        let files = [
            (
                "project.json",
                r#"{"format_version":11,"title":"P","start_scene":"s"}"#,
            ),
            (
                "characters/anna.json",
                r#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/anna.png"}}"#,
            ),
            ("scenes/s.json", scene),
            ("theme.json", theme),
        ];
        for (path, text) in files {
            std::fs::write(root.join(path), text).unwrap();
        }
        let pack = |name: &str, missing: &[&str], overrides: &BTreeMap<String, Vec<u8>>| {
            let mut meta = serde_json::to_value(vn_export::TemplateMeta::current()).unwrap();
            for gate in missing {
                meta.as_object_mut().unwrap().remove(*gate);
            }
            std::fs::write(templates.join("web/template.json"), meta.to_string()).unwrap();
            let cache = dir.join(name);
            prepare_from_snapshot(&root, &templates, &cache, overrides).unwrap();
            std::fs::read(cache.join("game.vnb")).unwrap()
        };
        let read = |packed: &[u8], path: &str| {
            let bundle = vn_core::bundle::Bundle::open(packed).unwrap();
            let bytes = bundle.read(path).unwrap();
            bytes.map(|bytes| String::from_utf8(bytes).unwrap())
        };
        let none = BTreeMap::new();
        for (name, missing, fields, marks) in [
            ("theme", &["empty_slot_align_version"][..], false, true),
            ("layers", &["sprite_layer_version"][..], true, false),
            (
                "both",
                &["empty_slot_align_version", "sprite_layer_version"][..],
                false,
                false,
            ),
        ] {
            let packed = pack(name, missing, &none);
            let theme = read(&packed, "theme.json").unwrap();
            assert!(theme.contains("columns"), "{name}");
            assert_eq!(theme.contains("empty_align"), fields, "{name}");
            let scene = read(&packed, "scenes/s.json").unwrap();
            assert!(scene.contains("anna"), "{name}");
            assert_eq!(scene.contains("keep_layer"), marks, "{name}");
        }
        // Current templates: what the packer makes of the folder by itself.
        let fonts = crate::fonts::bytes();
        let plain = vn_export::pack_project_dir_with(
            &root,
            vn_export::PackOptions {
                font: fonts.font.as_deref(),
                font_license: fonts.license.as_deref(),
                second_font: fonts.second.as_deref(),
                second_font_license: fonts.second_license.as_deref(),
                preview: true,
            },
        )
        .unwrap();
        assert!(pack("current", &[], &none) == plain);
        assert_eq!(read(&plain, "theme.json").unwrap(), theme);
        // A snapshot of a project without a theme: the old one on disk stays out.
        let project = vn_core::files::from_files(files[..3].iter().copied()).unwrap();
        let overrides = snapshot_overrides(&project, None, None).unwrap();
        for (name, missing) in [("own", &[][..]), ("own-old", &["empty_slot_align_version"])] {
            assert_eq!(read(&pack(name, missing, &overrides), "theme.json"), None);
        }
        for (path, text) in files {
            assert_eq!(std::fs::read_to_string(root.join(path)).unwrap(), text);
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_older_player_gets_the_preview_without_what_it_cannot_read() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("vn-preview-layers-{}-{unique}", std::process::id()));
        let project_root = dir.join("project");
        let templates = dir.join("templates");
        std::fs::create_dir_all(project_root.join("assets/images")).unwrap();
        std::fs::create_dir_all(templates.join("web")).unwrap();
        std::fs::copy(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../examples/demo/assets/images/anna_neutral.png"),
            project_root.join("assets/images/anna.png"),
        )
        .unwrap();
        for name in TEMPLATE_FILES {
            std::fs::write(templates.join("web").join(name), b"stub").unwrap();
        }
        std::fs::write(templates.join("web/index.html"), "<title>x</title>").unwrap();
        let project = vn_core::files::from_files([
            (
                "project.json",
                r#"{"format_version":11,"title":"P","start_scene":"s"}"#,
            ),
            (
                "characters/anna.json",
                r#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/anna.png"}}"#,
            ),
            (
                "scenes/s.json",
                r#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[{"type":"show","id":"a","character":"anna","expression":"neutral","position":"center","keep_layer":true}],"exit":{"type":"end"}}"#,
            ),
        ])
        .unwrap();
        let theme = r#"{"theme_version":4,"save_slots":{"empty_align":"left","columns":2},"menus":{"control_sounds":true}}"#;
        let overrides = snapshot_overrides(&project, Some(theme), None).unwrap();
        let given = overrides[vn_core::theme::THEME_FILE].clone();
        // The theme: with current templates as it is, else without the fields
        // of the gates they miss; without readable metadata, of every gate.
        let gates = ["empty_slot_align_version", "control_sounds_version"];
        for (name, missing) in [("current", 0), ("one", 1), ("both", 2), ("none", 2)] {
            let mut meta = serde_json::to_value(vn_export::TemplateMeta::current()).unwrap();
            for gate in &gates[..missing] {
                meta.as_object_mut().unwrap().remove(*gate);
            }
            let path = templates.join("web/template.json");
            match name {
                "none" => std::fs::write(path, "not json").unwrap(),
                _ => std::fs::write(path, meta.to_string()).unwrap(),
            }
            let cache = dir.join(format!("cache-{name}"));
            prepare_from_snapshot(&project_root, &templates, &cache, &overrides).unwrap();
            let packed = std::fs::read(cache.join("game.vnb")).unwrap();
            let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
            let packed = bundle.read("theme.json").unwrap().unwrap();
            assert_eq!(packed == given, missing == 0, "{name}");
            let packed = String::from_utf8(packed).unwrap();
            assert!(packed.contains("columns"), "{name}");
            assert_eq!(packed.contains("empty_align"), missing < 1, "{name}");
            assert_eq!(packed.contains("control_sounds"), missing < 2, "{name}");
        }
        let mut meta = serde_json::to_value(vn_export::TemplateMeta::current()).unwrap();
        for (version, kept) in [(Some(1), true), (Some(0), false), (None, false)] {
            let fields = meta.as_object_mut().unwrap();
            match version {
                Some(version) => fields.insert("sprite_layer_version".into(), version.into()),
                None => fields.remove("sprite_layer_version"),
            };
            std::fs::write(templates.join("web/template.json"), meta.to_string()).unwrap();
            let cache = dir.join(format!("cache-{version:?}"));
            prepare_from_snapshot(&project_root, &templates, &cache, &overrides).unwrap();
            let packed = std::fs::read(cache.join("game.vnb")).unwrap();
            let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
            let scene = String::from_utf8(bundle.read("scenes/s.json").unwrap().unwrap()).unwrap();
            assert!(scene.contains("anna"));
            assert_eq!(scene.contains("keep_layer"), kept, "{version:?}");
        }
        assert!(project.keeps_layers(), "the project keeps its mark");
        assert_eq!(overrides[vn_core::theme::THEME_FILE], given);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn preview_theme_snapshot_is_canonical_without_default_toasts_or_positioning() {
        let project_json = r#"{"format_version":7,"title":"P","start_scene":"s"}"#;
        let scene_json =
            r#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#;
        let project = vn_core::files::from_files([
            ("project.json", project_json),
            ("scenes/s.json", scene_json),
        ])
        .unwrap();
        let mut theme = vn_core::theme::Theme::default();
        theme.screen.base_width = 1024;
        let merged = serde_json::to_string(&theme).unwrap();
        assert!(merged.contains("\"toasts\""));
        let overrides = snapshot_overrides(&project, Some(&merged), None).unwrap();
        let text = String::from_utf8(
            overrides
                .get(vn_core::theme::THEME_FILE)
                .expect("theme override")
                .clone(),
        )
        .unwrap();
        assert_eq!(
            text,
            vn_core::theme::Theme::from_json(&text)
                .unwrap()
                .to_json()
                .unwrap()
        );
        assert!(!text.contains("\"toasts\""));
        assert!(!text.contains("\"positioning\""));
    }

    #[test]
    fn preview_still_overrides_include_current_screens_and_drop_empty_content() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "vn-preview-still-screens-{}-{unique}",
            std::process::id()
        ));
        let project_root = dir.join("project");
        let templates = dir.join("templates");
        let cache = dir.join("preview-still").join("g1");
        std::fs::create_dir_all(project_root.join("scenes")).unwrap();
        std::fs::create_dir_all(templates.join("web")).unwrap();
        let project_json = r#"{"format_version":7,"title":"P","start_scene":"s"}"#;
        let scene_json =
            r#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#;
        std::fs::write(project_root.join("project.json"), project_json).unwrap();
        std::fs::write(project_root.join("scenes/s.json"), scene_json).unwrap();
        for name in [
            "vn-player.wasm",
            "mq_js_bundle.js",
            "vn_localstorage.js",
            "vn_screenshot.js",
            "vn_preview.js",
            "vn_loader.js",
            "vn_bundle.js",
        ] {
            std::fs::write(templates.join("web").join(name), b"stub").unwrap();
        }
        std::fs::write(templates.join("web/index.html"), "<title>x</title>").unwrap();
        let project = vn_core::files::from_files([
            ("project.json", project_json),
            ("scenes/s.json", scene_json),
        ])
        .unwrap();
        let screens_json = r#"{"screens_version":1,"help":[{"id":"keys","title":"Keys","rows":[{"keys":"H","action":"Hide"}]}]}"#;
        let overrides = snapshot_overrides(&project, None, Some(screens_json)).unwrap();
        prepare_from_snapshot(&project_root, &templates, &cache, &overrides).unwrap();
        let packed = std::fs::read(cache.join("game.vnb")).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
        let screens = bundle.screens().expect("screens override is packed");
        assert_eq!(screens.help[0].title, "Keys");
        assert!(!project_root.join("screens.json").exists());

        // Empty collections with extras_order alone: no screens override, no bundle file.
        let order_only = r#"{"screens_version":1,"extras_order":["jukebox","credits"]}"#;
        let overrides = snapshot_overrides(&project, None, Some(order_only)).unwrap();
        let cache2 = dir.join("preview-still").join("g2");
        prepare_from_snapshot(&project_root, &templates, &cache2, &overrides).unwrap();
        let packed = std::fs::read(cache2.join("game.vnb")).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
        assert!(bundle.screens().is_none());

        // Missing/null screens snapshot behaves the same as no content.
        let overrides = snapshot_overrides(&project, None, None).unwrap();
        let cache3 = dir.join("preview-still").join("g3");
        prepare_from_snapshot(&project_root, &templates, &cache3, &overrides).unwrap();
        let packed = std::fs::read(cache3.join("game.vnb")).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
        assert!(bundle.screens().is_none());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn preview_start_overrides_use_unsaved_scene_theme_and_screens_without_writing_disk() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "vn-preview-start-snapshot-{}-{unique}",
            std::process::id()
        ));
        let project_root = dir.join("project");
        let templates = dir.join("templates");
        let cache = dir.join("preview");
        std::fs::create_dir_all(project_root.join("scenes")).unwrap();
        std::fs::create_dir_all(templates.join("web")).unwrap();
        let disk_project = r#"{"format_version":7,"title":"Disk title","start_scene":"s"}"#;
        let disk_scene = r#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[{"type":"line","id":"l1","text":"Disk line"}],"exit":{"type":"end"}}"#;
        let disk_theme = vn_core::theme::Theme::default().to_json().unwrap();
        let disk_screens = r#"{"screens_version":1,"help":[{"id":"keys","title":"Keys","rows":[{"keys":"H","action":"Disk help"}]}]}"#;
        std::fs::write(project_root.join("project.json"), disk_project).unwrap();
        std::fs::write(project_root.join("scenes/s.json"), disk_scene).unwrap();
        std::fs::write(project_root.join("theme.json"), &disk_theme).unwrap();
        std::fs::write(project_root.join("screens.json"), disk_screens).unwrap();
        for name in [
            "vn-player.wasm",
            "mq_js_bundle.js",
            "vn_localstorage.js",
            "vn_screenshot.js",
            "vn_preview.js",
            "vn_loader.js",
            "vn_bundle.js",
        ] {
            std::fs::write(templates.join("web").join(name), b"stub").unwrap();
        }
        std::fs::write(templates.join("web/index.html"), "<title>x</title>").unwrap();

        let unsaved_project_json =
            r#"{"format_version":7,"title":"Unsaved title","start_scene":"s"}"#;
        let unsaved_scene = r#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[{"type":"line","id":"l1","text":"Unsaved line"}],"exit":{"type":"end"}}"#;
        let project = vn_core::files::from_files([
            ("project.json", unsaved_project_json),
            ("scenes/s.json", unsaved_scene),
        ])
        .unwrap();
        let mut theme = vn_core::theme::Theme::default();
        theme.screen.base_width = 1024;
        let theme_json = theme.to_json().unwrap();
        let screens_json = r#"{"screens_version":1,"help":[{"id":"keys","title":"Keys","rows":[{"keys":"H","action":"Unsaved help"}]}]}"#;
        let overrides =
            snapshot_overrides(&project, Some(&theme_json), Some(screens_json)).unwrap();
        prepare_from_snapshot(&project_root, &templates, &cache, &overrides).unwrap();
        let packed = std::fs::read(cache.join("game.vnb")).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
        assert_eq!(bundle.project().meta.title, "Unsaved title");
        let scene = bundle.project().scene("s").unwrap();
        match &scene.steps[0] {
            vn_core::model::Step::Line { text, .. } => assert_eq!(text, "Unsaved line"),
            other => panic!("unexpected step: {other:?}"),
        }
        assert_eq!(bundle.theme().unwrap().screen.base_width, 1024);
        assert_eq!(
            bundle.screens().unwrap().help[0].rows[0].action,
            "Unsaved help"
        );
        // Nothing was written to the project folder.
        assert_eq!(
            std::fs::read_to_string(project_root.join("project.json")).unwrap(),
            disk_project
        );
        assert_eq!(
            std::fs::read_to_string(project_root.join("scenes/s.json")).unwrap(),
            disk_scene
        );
        assert_eq!(
            std::fs::read_to_string(project_root.join("theme.json")).unwrap(),
            disk_theme
        );
        assert_eq!(
            std::fs::read_to_string(project_root.join("screens.json")).unwrap(),
            disk_screens
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn still_url_encodes_scene_and_step_and_drops_still_for_play() {
        let still = still_url("gen1", "scene/one", Some("step two"), false, 42);
        assert!(still.contains("scene=scene%2Fone"), "{still}");
        assert!(still.contains("step=step%20two"), "{still}");
        assert!(still.contains("still=1"), "{still}");
        assert!(still.contains("/still/gen1/player.html?"), "{still}");
        let play = still_url("gen2", "s", Some("s1"), true, 42);
        assert!(!play.contains("still=1"), "{play}");
        assert!(play.contains("audio=0"), "{play}");
        assert!(play.contains("/still/gen2/player.html?"), "{play}");
    }
    #[test]
    fn still_generations_are_isolated_and_cleanup_keeps_the_active_one() {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("vn-preview-gen-{}-{unique}", std::process::id()));
        let project = dir.join("project");
        let templates = dir.join("templates");
        let still_root = dir.join("preview-still");
        std::fs::create_dir_all(project.join("scenes")).unwrap();
        std::fs::create_dir_all(templates.join("web")).unwrap();
        std::fs::write(
            project.join("project.json"),
            br#"{"format_version":5,"title":"S","start_scene":"s"}"#,
        )
        .unwrap();
        std::fs::write(
            project.join("scenes/s.json"),
            br#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#,
        )
        .unwrap();
        for name in [
            "vn-player.wasm",
            "mq_js_bundle.js",
            "vn_localstorage.js",
            "vn_screenshot.js",
            "vn_preview.js",
            "vn_loader.js",
            "vn_bundle.js",
        ] {
            std::fs::write(templates.join("web").join(name), b"stub").unwrap();
        }
        std::fs::write(templates.join("web/index.html"), "<title>x</title>").unwrap();
        prepare_from_snapshot(
            &project,
            &templates,
            &still_root.join("g100-1"),
            &BTreeMap::new(),
        )
        .unwrap();
        let first = response_for(&dir, "/still/g100-1/player.html");
        assert_eq!(first.status(), 200);
        let first_bundle = std::fs::read(still_root.join("g100-1/game.vnb")).unwrap();
        prepare_from_snapshot(
            &project,
            &templates,
            &still_root.join("g200-1"),
            &BTreeMap::new(),
        )
        .unwrap();
        // Building g200-1 must not clobber g100-1; both stay readable until cleanup.
        assert_eq!(
            first_bundle,
            std::fs::read(still_root.join("g100-1/game.vnb")).unwrap()
        );
        assert_eq!(
            response_for(&dir, "/still/g100-1/player.html").status(),
            200
        );
        assert_eq!(
            response_for(&dir, "/still/g200-1/player.html").status(),
            200
        );
        assert_eq!(response_for(&dir, "/still/../project.json").status(), 400);
        clean_preview_still(&dir, &["g200-1".into()]).unwrap();
        assert_eq!(
            response_for(&dir, "/still/g100-1/player.html").status(),
            404
        );
        assert_eq!(
            response_for(&dir, "/still/g200-1/player.html").status(),
            200
        );
        // A newer generation may be built while an older one is still kept:
        // cleanup(keep=[g300-1]) must not touch g400-1, newer than keep.
        prepare_from_snapshot(
            &project,
            &templates,
            &still_root.join("g300-1"),
            &BTreeMap::new(),
        )
        .unwrap();
        prepare_from_snapshot(
            &project,
            &templates,
            &still_root.join("g400-2"),
            &BTreeMap::new(),
        )
        .unwrap();
        // Garbage, invalid names, and in-flight .tmp builds are ignored.
        std::fs::create_dir_all(still_root.join("garbage")).unwrap();
        std::fs::create_dir_all(still_root.join("g400-1.tmp")).unwrap();
        std::fs::write(still_root.join("g500-abc"), b"x").unwrap();
        clean_preview_still(&dir, &["g300-1".into()]).unwrap();
        assert_eq!(
            response_for(&dir, "/still/g200-1/player.html").status(),
            404
        );
        assert_eq!(
            response_for(&dir, "/still/g300-1/player.html").status(),
            200
        );
        assert_eq!(
            response_for(&dir, "/still/g400-2/player.html").status(),
            200
        );
        assert!(still_root.join("garbage").is_dir());
        assert!(still_root.join("g400-1.tmp").is_dir());
        assert!(still_root.join("g500-abc").is_file());
        // Numeric order: g1000-1 is newer than g999-99 (string order would differ).
        prepare_from_snapshot(
            &project,
            &templates,
            &still_root.join("g999-99"),
            &BTreeMap::new(),
        )
        .unwrap();
        prepare_from_snapshot(
            &project,
            &templates,
            &still_root.join("g1000-1"),
            &BTreeMap::new(),
        )
        .unwrap();
        clean_preview_still(&dir, &["g1000-1".into()]).unwrap();
        assert_eq!(
            response_for(&dir, "/still/g999-99/player.html").status(),
            404
        );
        assert_eq!(
            response_for(&dir, "/still/g1000-1/player.html").status(),
            200
        );
        // No valid keep => nothing is deleted.
        clean_preview_still(&dir, &["garbage".into()]).unwrap();
        assert_eq!(
            response_for(&dir, "/still/g1000-1/player.html").status(),
            200
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn pack_errors_keep_the_validation_source() {
        use vn_core::validate::{Issue, IssueKind, Severity};
        let theme = Issue {
            severity: Severity::Error,
            kind: IssueKind::ThemeValue,
            reason: Some("range".into()),
            scene: None,
            step: None,
            field: "title.decorations[0].position.y".into(),
            message: "must be between 0 and 1".into(),
            params: Default::default(),
            target: vn_core::issues::FixTarget::theme_field("title.decorations[0].position.y"),
        };
        let app = pack_error_app(vn_export::BundleError::Invalid {
            issues: vec![theme],
        });
        assert_eq!(app.code, "preview.validation");
        assert_eq!(app.params.get("count").map(String::as_str), Some("1"));
        assert_eq!(
            app.target.as_deref(),
            Some(&vn_core::issues::FixTarget::theme_field(
                "title.decorations[0].position.y"
            ))
        );
        assert!(app
            .details
            .as_deref()
            .unwrap()
            .starts_with("theme has 1 blocking problem(s):"));
    }

    #[test]
    fn unknown_start_scene_is_a_structured_preview_error() {
        let mut files: BTreeMap<String, String> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            r#"{"format_version":5,"title":"P","start_scene":"s","variables":[]}"#.to_string(),
        );
        files.insert(
            "scenes/s.json".into(),
            r#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#
                .to_string(),
        );
        let project = vn_core::Project::from_files(files).unwrap();
        let error = check_preview_target(&project, "missing", None).unwrap_err();
        assert_eq!(error.code, "preview.start");
        assert_eq!(
            error.target.as_deref(),
            Some(&FixTarget::project_field("start_scene"))
        );
        assert!(error.details.as_deref().unwrap().contains("missing"));
        let step = check_preview_target(&project, "s", Some("nope")).unwrap_err();
        assert_eq!(step.code, "preview.start");
        assert!(matches!(
            step.target.as_deref(),
            Some(FixTarget::StoryField { .. })
        ));
    }

    #[test]
    fn missing_template_is_a_clear_error() {
        let dir = std::env::temp_dir().join(format!("vn-preview-test-{}", std::process::id()));
        let project = dir.join("project");
        let templates = dir.join("templates");
        let cache = dir.join("cache");
        std::fs::create_dir_all(project.join("scenes")).unwrap();
        std::fs::write(
            project.join("project.json"),
            br#"{"format_version":2,"title":"P","start_scene":"s"}"#,
        )
        .unwrap();
        std::fs::write(
            project.join("scenes/s.json"),
            br#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#,
        )
        .unwrap();
        let error = prepare(&project, &templates, &cache).unwrap_err();
        assert_eq!(error.code, "preview.template_missing");
        assert!(
            error
                .details
                .as_deref()
                .unwrap_or("")
                .contains("vn-player.wasm"),
            "{error:?}"
        );
        std::fs::remove_dir_all(&dir).ok();
    }
}
