//! Asset import/delete/rename with reference reports and path safety.

use std::path::Path;

use serde::{Deserialize, Serialize};
use vn_core::{Project, Step};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct AssetSource {
    /// `"path"` or `"bytes"`.
    pub kind: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub bytes: Option<Vec<u8>>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AnimationImportRequest {
    pub name: String,
    /// `"file"` or `"sequence"`.
    pub kind: String,
    pub sources: Vec<AssetSource>,
    #[serde(default)]
    pub fps: Option<u32>,
    #[serde(default)]
    pub delays_ms: Option<Vec<u32>>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub loop_start: u32,
    #[serde(default)]
    pub rest_frame: Option<u32>,
    #[serde(default = "default_anim_scale")]
    pub scale: f64,
}

fn default_anim_scale() -> f64 {
    1.0
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AnimationImportResult {
    pub asset: String,
    pub frame_count: u32,
    pub width: u32,
    pub height: u32,
    pub frames: Vec<String>,
    pub issues: Vec<vn_core::validate::Issue>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImportReport {
    pub imported: Vec<String>,
    pub skipped: Vec<String>,
    pub errors: Vec<String>,
    /// Number of licence files merged into `assets/fonts/<stem>_LICENSE.txt`.
    #[serde(default)]
    pub licences: usize,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct DeleteReport {
    pub removed: bool,
    pub references: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct RenameReport {
    pub asset: String,
    pub references: Vec<String>,
}

fn extension(path: &str) -> String {
    path.rsplit('.').next().unwrap_or("").to_ascii_lowercase()
}

fn kind_accepts(kind: &str, path: &str) -> bool {
    let ext = extension(path);
    match kind {
        "image" => ["png", "jpg", "jpeg", "webp", "gif"].contains(&ext.as_str()),
        "audio" => ["ogg", "mp3", "wav"].contains(&ext.as_str()),
        "font" => ["ttf", "otf"].contains(&ext.as_str()),
        _ => false,
    }
}

fn asset_path_ok(path: &str) -> bool {
    path.starts_with("assets/") && vn_core::bundle::validate_entry_path(path).is_ok()
}

fn folder_for(kind: &str) -> &'static str {
    match kind {
        "image" => "assets/images",
        "audio" => "assets/audio",
        "font" => "assets/fonts",
        _ => "assets",
    }
}

fn bare_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains(':')
}

fn canonical_root(root: &Path) -> Result<std::path::PathBuf, String> {
    std::fs::canonicalize(root)
        .map_err(|error| format!("cannot open project folder `{}`: {error}", root.display()))
}

/// Create `relative` (e.g. `assets/images`) below the project without following
/// any symlink along the way. Existing components must be real directories.
fn safe_dir(root: &Path, relative: &str) -> Result<std::path::PathBuf, String> {
    let mut current = root.to_path_buf();
    for component in relative.split('/') {
        current.push(component);
        match std::fs::symlink_metadata(&current) {
            Ok(meta) if meta.file_type().is_symlink() => {
                return Err(format!(
                    "`{}` is a symlink; refusing to write through it",
                    current.display()
                ));
            }
            Ok(meta) if !meta.is_dir() => {
                return Err(format!("`{}` is not a folder", current.display()));
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                std::fs::create_dir(&current)
                    .map_err(|error| format!("cannot create `{}`: {error}", current.display()))?;
            }
            Err(error) => {
                return Err(format!("cannot inspect `{}`: {error}", current.display()));
            }
        }
    }
    Ok(current)
}

/// Reject symlinks in the parent folders and the file itself, and ensure the
/// resolved file still lives inside the project.
pub(crate) fn safe_existing_file(root: &Path, asset: &str) -> Result<std::path::PathBuf, String> {
    if !asset_path_ok(asset) {
        return Err(format!("`{asset}` is not a safe asset path"));
    }
    let parent = Path::new(asset)
        .parent()
        .and_then(|path| path.to_str())
        .ok_or_else(|| format!("`{asset}` has no folder"))?;
    let dir = safe_dir(root, parent)?;
    let path = dir.join(
        Path::new(asset)
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| format!("`{asset}` has no file name"))?,
    );
    let meta = std::fs::symlink_metadata(&path)
        .map_err(|error| format!("cannot find `{asset}`: {error}"))?;
    if meta.file_type().is_symlink() {
        return Err(format!("`{asset}` is a symlink; refusing to touch it"));
    }
    if !meta.is_file() {
        return Err(format!("`{asset}` is not a file"));
    }
    let resolved = std::fs::canonicalize(&path)
        .map_err(|error| format!("cannot resolve `{asset}`: {error}"))?;
    if !resolved.starts_with(root) {
        return Err(format!("`{asset}` resolves outside the project"));
    }
    Ok(path)
}

/// References to `asset` in characters/scenes, with scene/step or character/expression.
pub fn references(project: &Project, asset: &str) -> Vec<String> {
    let mut out = Vec::new();
    for (character_id, character) in &project.characters {
        for (expression, path) in &character.expressions {
            if path == asset {
                out.push(format!(
                    "character `{character_id}`, expression `{expression}`"
                ));
            }
        }
        for (expression, path) in &character.talk {
            if path == asset {
                out.push(format!("character `{character_id}`, talk `{expression}`"));
            }
        }
    }
    for (scene_id, scene) in &project.scenes {
        for (index, step) in scene.steps.iter().enumerate() {
            let field = match step {
                Step::Background { asset: path, .. } if path == asset => Some("background"),
                Step::InsertShow {
                    asset: Some(path), ..
                } if path == asset => Some("insert"),
                Step::Music {
                    asset: Some(path), ..
                } if path == asset => Some("music"),
                Step::Sound { asset: path, .. } if path == asset => Some("sound"),
                Step::Show {
                    character,
                    expression,
                    ..
                } => {
                    let path = project
                        .character(character)
                        .and_then(|character| character.expressions.get(expression));
                    (path == Some(&asset.to_string())).then_some("show")
                }
                _ => None,
            };
            if let Some(field) = field {
                out.push(format!("scene `{scene_id}`, step {} ({field})", index + 1));
            }
        }
    }
    out
}

fn numbered_name(name: &str, index: u32) -> String {
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("asset");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
    if ext.is_empty() {
        format!("{stem}_{index}")
    } else {
        format!("{stem}_{index}.{ext}")
    }
}

fn write_new(dir: &Path, name: &str, bytes: &[u8]) -> Result<String, String> {
    use std::io::Write;
    for index in 1.. {
        let candidate = if index == 1 {
            name.to_string()
        } else {
            numbered_name(name, index)
        };
        let path = dir.join(&candidate);
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(mut file) => {
                file.write_all(bytes)
                    .map_err(|error| format!("cannot write `{}`: {error}", path.display()))?;
                return Ok(candidate);
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => {
                return Err(format!("cannot create `{}`: {error}", path.display()));
            }
        }
    }
    unreachable!("the collision-name loop always returns or errors")
}

fn write_one(
    root: &Path,
    folder: &str,
    name: &str,
    bytes: &[u8],
    report: &mut ImportReport,
) -> Result<String, String> {
    if !bare_name(name) {
        return Err(format!("`{name}` is not a bare file name"));
    }
    let dir = safe_dir(root, folder)?;
    let name = write_new(&dir, name, bytes)?;
    let relative = format!("{folder}/{name}");
    if !asset_path_ok(&relative) {
        return Err(format!("`{relative}` is not a safe asset path"));
    }
    report.imported.push(relative.clone());
    Ok(relative)
}

fn safe_stem(name: &str) -> String {
    let stem = Path::new(name)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("font");
    let value: String = stem
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    let value = value.trim_matches('_');
    if value.is_empty() {
        "font".to_string()
    } else {
        value.to_string()
    }
}

fn write_licences(
    root: &Path,
    stem: &str,
    licences: &[(String, Vec<u8>)],
) -> Result<String, String> {
    let dir = safe_dir(root, "assets/fonts")?;
    let mut merged = Vec::new();
    for (name, bytes) in licences {
        merged.extend_from_slice(format!("==== {name} ====\n").as_bytes());
        merged.extend_from_slice(bytes);
        if !bytes.ends_with(b"\n") {
            merged.push(b'\n');
        }
    }
    let name = write_new(&dir, &format!("{stem}_LICENSE.txt"), &merged)?;
    Ok(format!("assets/fonts/{name}"))
}

fn source_bytes(source: &AssetSource) -> Result<(String, Vec<u8>), String> {
    match source.kind.as_str() {
        "bytes" => {
            let name = source
                .name
                .clone()
                .ok_or_else(|| "bytes source needs a name".to_string())?;
            let bytes = source
                .bytes
                .clone()
                .ok_or_else(|| "bytes source needs bytes".to_string())?;
            Ok((name, bytes))
        }
        "path" => {
            let path = source
                .path
                .as_ref()
                .ok_or_else(|| "path source needs a path".to_string())?;
            let meta = std::fs::symlink_metadata(path)
                .map_err(|error| format!("cannot read `{path}`: {error}"))?;
            if meta.file_type().is_symlink() {
                return Err(format!("`{path}` is a symlink; import a real file"));
            }
            if !meta.is_file() {
                return Err(format!("`{path}` is not a file"));
            }
            let bytes =
                std::fs::read(path).map_err(|error| format!("cannot read `{path}`: {error}"))?;
            let name = Path::new(path)
                .file_name()
                .and_then(|name| name.to_str())
                .ok_or_else(|| format!("`{path}` has no file name"))?
                .to_string();
            Ok((name, bytes))
        }
        other => Err(format!("unknown source kind `{other}`")),
    }
}

pub fn import(root: &Path, kind: &str, sources: &[AssetSource]) -> Result<ImportReport, String> {
    let root = canonical_root(root)?;
    let root = root.as_path();
    let folder = folder_for(kind);
    let mut report = ImportReport::default();
    if sources.is_empty() {
        return Err("Choose at least one file to import.".into());
    }

    let mut fonts = Vec::new();
    let mut licences = Vec::new();
    for source in sources {
        let (name, bytes) = source_bytes(source)?;
        if kind == "font" {
            let ext = extension(&name);
            if ["ttf", "otf"].contains(&ext.as_str()) {
                fonts.push((name, bytes));
            } else if ["txt", "md"].contains(&ext.as_str()) {
                licences.push((name, bytes));
            } else {
                report
                    .errors
                    .push(format!("`{name}` is not a font or licence file"));
            }
        } else if !kind_accepts(kind, &name) {
            report.errors.push(format!("`{name}` is not a {kind} file"));
        } else {
            match write_one(root, folder, &name, &bytes, &mut report) {
                Ok(_) => {}
                Err(error) => report.errors.push(error),
            }
        }
    }

    if kind == "font" {
        if fonts.is_empty() {
            return Err("A font import needs a .ttf/.otf file.".into());
        }
        if licences.is_empty() {
            return Err("A font import needs its licence file (.txt/.md).".into());
        }
        report.licences = licences.len();
        for (name, bytes) in fonts {
            let stem = safe_stem(&name);
            if let Err(error) = write_licences(root, &stem, &licences) {
                report.errors.push(error);
                continue;
            }
            if let Err(error) = write_one(root, folder, &name, &bytes, &mut report) {
                report.errors.push(error);
            }
        }
    }

    Ok(report)
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AnimationInfo {
    pub asset: String,
    pub source: serde_json::Value,
    #[serde(default)]
    pub fps: Option<u32>,
    #[serde(default)]
    pub delays_ms: Option<Vec<u32>>,
    pub mode: String,
    pub loop_start: u32,
    #[serde(default)]
    pub rest_frame: Option<u32>,
    pub scale: f64,
    pub frames: Vec<String>,
    pub frame_count: u32,
    pub width: u32,
    pub height: u32,
}

/// Read an animation sidecar and resolve its source frames + dimensions.
pub fn animation_info(root: &Path, asset: &str) -> Result<AnimationInfo, String> {
    let root = canonical_root(root)?;
    let root = root.as_path();
    let path = safe_existing_file(root, asset)?;
    let text = std::fs::read_to_string(&path).map_err(|e| format!("cannot read `{asset}`: {e}"))?;
    let sidecar = vn_core::animation::parse_sidecar(asset, &text).map_err(|e| e.to_string())?;
    let (frames, width, height, frame_count) = match &sidecar.source {
        vn_core::animation::AnimationSource::File { path: source } => {
            let source_path = safe_existing_file(root, source)?;
            let bytes = std::fs::read(&source_path).map_err(|e| e.to_string())?;
            let (w, h, count) = vn_export::animation_info(source, &bytes)?;
            (vec![source.clone()], w, h, count)
        }
        vn_core::animation::AnimationSource::Sequence { frames, .. } => {
            let mut width = 0;
            let mut height = 0;
            for frame in frames {
                let frame_path = safe_existing_file(root, frame)?;
                let bytes = std::fs::read(&frame_path).map_err(|e| e.to_string())?;
                let (w, h) = image_dims(&bytes)?;
                if width == 0 {
                    width = w;
                    height = h;
                }
            }
            (frames.clone(), width, height, frames.len() as u32)
        }
    };
    Ok(AnimationInfo {
        asset: asset.to_string(),
        source: serde_json::to_value(&sidecar.source).map_err(|e| e.to_string())?,
        fps: sidecar.fps,
        delays_ms: sidecar.delays_ms,
        mode: sidecar.mode.to_string(),
        loop_start: sidecar.loop_start,
        rest_frame: sidecar.rest_frame,
        scale: sidecar.scale,
        frames,
        frame_count,
        width,
        height,
    })
}

fn image_dims(bytes: &[u8]) -> Result<(u32, u32), String> {
    let image = image::load_from_memory(bytes)
        .map_err(|error| format!("cannot read image frame: {error}"))?;
    Ok((image.width(), image.height()))
}

fn write_bytes_exact(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("cannot create `{}`: {error}", parent.display()))?;
    }
    std::fs::write(path, bytes)
        .map_err(|error| format!("cannot write `{}`: {error}", path.display()))
}

/// Decode/validate an animation source or frame sequence and write the source
/// group plus its `.anim.json` sidecar under `assets/images/`.
pub fn import_animation(
    root: &Path,
    req: &AnimationImportRequest,
) -> Result<AnimationImportResult, String> {
    let root = canonical_root(root)?;
    let root = root.as_path();
    let name = req.name.trim();
    if !bare_name(name) || name.contains('.') {
        return Err("Animation name must be a bare name without dots or folders.".into());
    }
    if !["file", "sequence"].contains(&req.kind.as_str()) {
        return Err(format!("Unknown animation import kind `{}`.", req.kind));
    }
    if req.sources.is_empty() {
        return Err("Choose an animation file or frame sequence.".into());
    }
    let asset = format!("assets/images/{name}.anim.json");
    if root.join(&asset).exists() || root.join(format!("assets/images/{name}")).exists() {
        return Err(format!("Animation `{name}` already exists."));
    }
    let mut decoded_sources: Vec<(String, Vec<u8>)> = Vec::new();
    for source in &req.sources {
        decoded_sources.push(source_bytes(source)?);
    }
    let mut written_files: Vec<std::path::PathBuf> = Vec::new();
    let mut written_dirs: Vec<std::path::PathBuf> = Vec::new();
    let result = (|| -> Result<AnimationImportResult, String> {
        let (
            source_json,
            _logical_sources,
            frame_paths,
            width,
            height,
            frame_count,
            dims,
            bytes_by_path,
        ) = if req.kind == "file" {
            if decoded_sources.len() != 1 {
                return Err("An animated file import needs exactly one file.".into());
            }
            let (filename, bytes) = &decoded_sources[0];
            let ext = extension(filename);
            if !["gif", "png", "apng", "webp"].contains(&ext.as_str()) {
                return Err(format!(
                        "`{filename}` is not a GIF/APNG/WebP animation or PNG/WebP sequence frame (video is not supported)."
                    ));
            }
            let (w, h, count) = vn_export::animation_info(filename, bytes)?;
            let dir = safe_dir(root, "assets/images")?;
            let stored = format!("{name}.{ext}");
            let stored_path = dir.join(&stored);
            if stored_path.exists() {
                return Err(format!("`assets/images/{stored}` already exists."));
            }
            write_bytes_exact(&stored_path, bytes)?;
            written_files.push(stored_path);
            let source_path = format!("assets/images/{stored}");
            let dims = vec![(w, h)];
            (
                serde_json::json!({"kind": "file", "path": source_path}),
                vec![source_path.clone()],
                vec![source_path.clone()],
                w,
                h,
                count,
                dims,
                vec![(source_path, bytes.clone())],
            )
        } else {
            let folder = format!("assets/images/{name}");
            let dir = safe_dir(root, &folder)?;
            written_dirs.push(dir.clone());
            let mut frames = Vec::new();
            let mut bytes_by_path = Vec::new();
            let mut dims = Vec::new();
            let mut expected: Option<(u32, u32)> = None;
            for (index, (filename, bytes)) in decoded_sources.iter().enumerate() {
                let ext = extension(filename);
                if !["png", "webp"].contains(&ext.as_str()) {
                    return Err(format!(
                        "Frame `{filename}` must be a PNG or WebP image (video is not supported)."
                    ));
                }
                let (w, h) = image_dims(bytes)?;
                if let Some((ew, eh)) = expected {
                    if (ew, eh) != (w, h) {
                        return Err(format!(
                                "Frame `{filename}` is {w}×{h}; all frames must be the same size ({ew}×{eh})."
                            ));
                    }
                } else {
                    expected = Some((w, h));
                }
                let stored = format!("{:04}.{}", index + 1, ext);
                let path = dir.join(&stored);
                write_bytes_exact(&path, bytes)?;
                written_files.push(path);
                let relative = format!("{folder}/{stored}");
                frames.push(relative.clone());
                bytes_by_path.push((relative, bytes.clone()));
                dims.push((w, h));
            }
            let (w, h) = expected.ok_or_else(|| "Frame sequence is empty.".to_string())?;
            let fps = req.fps.unwrap_or(vn_core::animation::DEFAULT_FPS);
            (
                serde_json::json!({"kind": "sequence", "frames": frames, "fps": fps}),
                frames.clone(),
                frames,
                w,
                h,
                dims.len() as u32,
                dims,
                bytes_by_path,
            )
        };
        let mut sidecar = serde_json::Map::new();
        sidecar.insert("animation_version".into(), serde_json::json!(1));
        sidecar.insert("source".into(), source_json);
        if let Some(fps) = req.fps {
            sidecar.insert("fps".into(), serde_json::json!(fps));
        }
        if let Some(delays) = &req.delays_ms {
            if !delays.is_empty() {
                sidecar.insert("delays_ms".into(), serde_json::json!(delays));
            }
        }
        sidecar.insert(
            "mode".into(),
            serde_json::json!(req.mode.as_deref().unwrap_or("once")),
        );
        sidecar.insert("loop_start".into(), serde_json::json!(req.loop_start));
        if let Some(rest) = req.rest_frame {
            sidecar.insert("rest_frame".into(), serde_json::json!(rest));
        }
        sidecar.insert("scale".into(), serde_json::json!(req.scale));
        let text = format!(
            "{}\n",
            serde_json::to_string_pretty(&serde_json::Value::Object(sidecar))
                .map_err(|e| e.to_string())?
        );
        std::fs::write(root.join(&asset), &text)
            .map_err(|e| format!("cannot write `{asset}`: {e}"))?;
        written_files.push(root.join(&asset));
        let issues = vn_core::animation::validate_animation_with_dims(&asset, &text, Some(&dims));
        if let Some(error) = issues
            .iter()
            .find(|i| i.severity == vn_core::validate::Severity::Error)
        {
            return Err(error.message.clone());
        }
        let mut issues = issues;
        if req.kind == "file" {
            if let Some((source_path, bytes)) = bytes_by_path.first() {
                if extension(source_path) == "gif" && frame_count > 1 {
                    issues.push(vn_core::animation::animated_gif_hint(
                        source_path,
                        frame_count,
                    ));
                }
                let _ = bytes;
            }
        }
        Ok(AnimationImportResult {
            asset,
            frame_count,
            width,
            height,
            frames: frame_paths,
            issues,
        })
    })();
    if result.is_err() {
        for path in written_files.iter().rev() {
            let _ = std::fs::remove_file(path);
        }
        for dir in written_dirs.iter().rev() {
            let _ = std::fs::remove_dir(dir);
        }
    }
    result
}

fn animation_sources_from_text(text: &str) -> Vec<String> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let Some(source) = value.get("source") else {
        return Vec::new();
    };
    let mut out = Vec::new();
    if let Some(path) = source.get("path").and_then(|v| v.as_str()) {
        out.push(path.to_string());
    }
    if let Some(frames) = source.get("frames").and_then(|v| v.as_array()) {
        for frame in frames {
            if let Some(path) = frame.as_str() {
                out.push(path.to_string());
            }
        }
    }
    out
}
fn other_animation_sources(root: &Path, except_asset: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut stack = vec![root.join("assets/images")];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            let relative = path
                .strip_prefix(root)
                .ok()
                .and_then(|p| p.to_str())
                .map(|p| p.replace('\\', "/"));
            let Some(relative) = relative else {
                continue;
            };
            if relative.ends_with(".anim.json") && relative != except_asset {
                if let Ok(text) = std::fs::read_to_string(&path) {
                    out.extend(animation_sources_from_text(&text));
                }
            }
        }
    }
    out
}
fn source_kept_reason(
    root: &Path,
    project: &Project,
    path: &str,
    except_asset: &str,
) -> Option<String> {
    if !references(project, path).is_empty() {
        return Some(format!("kept `{path}` (referenced by project)"));
    }
    if other_animation_sources(root, except_asset)
        .iter()
        .any(|owned| owned == path)
    {
        return Some(format!("kept `{path}` (owned by another animation)"));
    }
    None
}
/// Decode one frame of an animation to PNG for editor previews (rest_frame).
pub fn animation_frame_png(
    root: &Path,
    asset: &str,
    frame: Option<u32>,
) -> Result<Vec<u8>, String> {
    let root = canonical_root(root)?;
    let root = root.as_path();
    let path = safe_existing_file(root, asset)?;
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let sidecar = vn_core::animation::parse_sidecar(asset, &text).map_err(|e| e.to_string())?;
    let index = frame.or(sidecar.rest_frame).unwrap_or(0);
    match &sidecar.source {
        vn_core::animation::AnimationSource::File { path: source } => {
            let source_path = safe_existing_file(root, source)?;
            let bytes = std::fs::read(&source_path).map_err(|e| e.to_string())?;
            vn_export::animation_frame_png(source, &bytes, index)
        }
        vn_core::animation::AnimationSource::Sequence { frames, .. } => {
            let frame_path = frames
                .get(index as usize)
                .ok_or("rest_frame is out of range")?;
            let path = safe_existing_file(root, frame_path)?;
            std::fs::read(path).map_err(|e| e.to_string())
        }
    }
}

pub fn delete(
    root: &Path,
    project: &Project,
    asset: &str,
    force: bool,
) -> Result<DeleteReport, String> {
    let root = canonical_root(root)?;
    let path = safe_existing_file(&root, asset)?;
    let references = references(project, asset);
    if !references.is_empty() && !force {
        return Ok(DeleteReport {
            removed: false,
            references,
        });
    }
    let mut references = references;
    if asset.ends_with(".anim.json") {
        let text =
            std::fs::read_to_string(&path).map_err(|e| format!("cannot read `{asset}`: {e}"))?;
        let value: serde_json::Value =
            serde_json::from_str(&text).map_err(|e| format!("cannot parse `{asset}`: {e}"))?;
        let stem = asset.strip_suffix(".anim.json").unwrap_or(asset);
        let sources = animation_sources_from_text(&text);
        let _ = value;
        for source_path in &sources {
            if !asset_path_ok(source_path) || !source_path.starts_with("assets/images/") {
                return Err(format!("Animation `{asset}` references an unsafe source path `{source_path}`; refusing to delete."));
            }
        }
        for source_path in &sources {
            if let Some(note) = source_kept_reason(&root, project, source_path, asset) {
                references.push(note);
                continue;
            }
            if let Ok(source_file) = safe_existing_file(&root, source_path) {
                let _ = std::fs::remove_file(source_file);
            }
        }
        let folder = format!("{stem}/");
        if !sources.is_empty() && sources.iter().all(|source| source.starts_with(&folder)) {
            if let Ok(dir) = safe_dir(&root, stem) {
                let _ = std::fs::remove_dir(dir);
            }
        }
    }
    std::fs::remove_file(&path).map_err(|error| format!("cannot delete `{asset}`: {error}"))?;
    Ok(DeleteReport {
        removed: true,
        references,
    })
}

pub fn rename(
    root: &Path,
    project: &Project,
    asset: &str,
    new_name: &str,
) -> Result<RenameReport, String> {
    let root = canonical_root(root)?;
    if asset.ends_with(".anim.json") {
        let old = safe_existing_file(&root, asset)?;
        if !bare_name(new_name) || !new_name.ends_with(".anim.json") {
            return Err("Animation names must be bare names ending in .anim.json.".into());
        }
        let parent = Path::new(asset)
            .parent()
            .and_then(|p| p.to_str())
            .ok_or("animation has no folder")?;
        let new_asset = format!("{parent}/{new_name}");
        if !asset_path_ok(&new_asset) {
            return Err(format!("`{new_asset}` is not a safe asset path"));
        }
        if root.join(&new_asset).exists() {
            return Err(format!("`{new_asset}` already exists"));
        }
        let old_stem = asset.strip_suffix(".anim.json").unwrap_or(asset);
        let new_stem = new_asset.strip_suffix(".anim.json").unwrap_or(&new_asset);
        let text = std::fs::read_to_string(&old).map_err(|e| e.to_string())?;
        let mut value: serde_json::Value =
            serde_json::from_str(&text).map_err(|e| e.to_string())?;
        let old_name = Path::new(old_stem)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("");
        let mut source_plan: Option<(String, String)> = None;
        let mut folder_plan: Option<(String, String)> = None;
        if let Some(source) = value.get("source") {
            if let Some(path) = source.get("path").and_then(|v| v.as_str()) {
                if !asset_path_ok(path) {
                    return Err(format!(
                        "Animation source `{path}` is unsafe; refusing to rename."
                    ));
                }
                if Path::new(path).file_stem().and_then(|s| s.to_str()) == Some(old_name) {
                    let new_source = format!("{new_stem}.{}", extension(path));
                    if root.join(&new_source).exists() && new_source != path {
                        return Err(format!(
                            "`{new_source}` already exists; refusing to rename animation."
                        ));
                    }
                    source_plan = Some((path.to_string(), new_source));
                }
            }
            if let Some(frames) = source.get("frames").and_then(|v| v.as_array()) {
                let old_dir = format!("{old_stem}/");
                let all_owned = !frames.is_empty()
                    && frames.iter().all(|f| {
                        f.as_str()
                            .is_some_and(|p| asset_path_ok(p) && p.starts_with(&old_dir))
                    });
                if all_owned {
                    let new_dir = format!("{new_stem}/");
                    if root.join(&new_dir).exists() {
                        return Err(format!(
                            "`{new_dir}` already exists; refusing to rename animation."
                        ));
                    }
                    folder_plan = Some((old_dir, new_dir));
                }
            }
        }
        if let Some((old_source, new_source)) = &source_plan {
            std::fs::rename(root.join(old_source), root.join(new_source))
                .map_err(|e| e.to_string())?;
            if let Some(source) = value.get_mut("source") {
                source["path"] = serde_json::json!(new_source);
            }
        }
        if let Some((old_dir, new_dir)) = &folder_plan {
            std::fs::rename(
                root.join(old_dir.trim_end_matches('/')),
                root.join(new_dir.trim_end_matches('/')),
            )
            .map_err(|e| e.to_string())?;
            if let Some(frames) = value
                .get_mut("source")
                .and_then(|s| s.get_mut("frames"))
                .and_then(|v| v.as_array_mut())
            {
                for frame in frames.iter_mut() {
                    if let Some(path) = frame.as_str() {
                        if let Some(rest) = path.strip_prefix(old_dir.as_str()) {
                            *frame = serde_json::json!(format!("{new_dir}{rest}"));
                        }
                    }
                }
            }
        }
        let new_text = format!(
            "{}\n",
            serde_json::to_string_pretty(&value).map_err(|e| e.to_string())?
        );
        std::fs::write(root.join(&new_asset), new_text).map_err(|e| e.to_string())?;
        std::fs::remove_file(&old).map_err(|e| e.to_string())?;
        return Ok(RenameReport {
            asset: new_asset,
            references: references(project, asset),
        });
    }
    let old = safe_existing_file(&root, asset)?;
    if !bare_name(new_name) {
        return Err("The new name must be a bare file name (no folders).".into());
    }
    let parent = Path::new(asset)
        .parent()
        .and_then(|path| path.to_str())
        .ok_or_else(|| format!("`{asset}` has no folder"))?;
    safe_dir(&root, parent)?;
    let new_asset = format!("{parent}/{new_name}");
    if !asset_path_ok(&new_asset) {
        return Err(format!("`{new_asset}` is not a safe asset path"));
    }
    let kind = asset.split('/').nth(1).unwrap_or("images");
    let expected = match kind {
        "images" => "image",
        "audio" => "audio",
        "fonts" => "font",
        _ => "other",
    };
    if expected != "other" && !kind_accepts(expected, new_name) {
        return Err(format!("`{new_name}` does not look like a {expected} file"));
    }
    let target = root.join(&new_asset);
    if std::fs::symlink_metadata(&target).is_ok() {
        return Err(format!("`{new_asset}` already exists"));
    }
    std::fs::rename(&old, &target).map_err(|error| format!("cannot rename `{asset}`: {error}"))?;
    Ok(RenameReport {
        asset: new_asset,
        references: references(project, asset),
    })
}

/// Read an asset for a UI thumbnail, refusing symlinks and escapes.
pub fn preview(root: &Path, asset: &str) -> Result<Vec<u8>, String> {
    let root = canonical_root(root)?;
    let path = safe_existing_file(&root, asset)?;
    std::fs::read(path).map_err(|error| format!("cannot read `{asset}`: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use vn_core::{Character, ProjectMeta, Scene};

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("vn-assets-{name}-{}-{nanos}", std::process::id()))
    }

    fn root() -> PathBuf {
        let root = temp_dir("root");
        std::fs::create_dir_all(root.join("assets/images")).unwrap();
        std::fs::create_dir_all(root.join("assets/fonts")).unwrap();
        root
    }

    fn empty_project() -> Project {
        Project {
            meta: ProjectMeta {
                format_version: 2,
                title: "T".into(),
                game_id: None,
                start_scene: "start".into(),
                variables: vec![],
                ui: None,
            },
            characters: Default::default(),
            scenes: Default::default(),
        }
    }

    fn byte_source(name: &str, bytes: &[u8]) -> AssetSource {
        AssetSource {
            kind: "bytes".into(),
            path: None,
            name: Some(name.into()),
            bytes: Some(bytes.to_vec()),
        }
    }

    #[test]
    fn import_is_collision_safe_and_rejects_unsafe_names() {
        let root = root();
        let first = import(&root, "image", &[byte_source("bg.png", b"a")]).unwrap();
        assert_eq!(first.imported, vec!["assets/images/bg.png"]);
        let second = import(&root, "image", &[byte_source("bg.png", b"b")]).unwrap();
        assert_eq!(second.imported, vec!["assets/images/bg_2.png"]);
        let bad = import(&root, "image", &[byte_source("../evil.png", b"x")]).unwrap();
        assert!(!bad.errors.is_empty());
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn font_import_requires_a_licence() {
        let root = root();
        let error = import(&root, "font", &[byte_source("game.otf", b"font")]).unwrap_err();
        assert!(error.contains("licence"), "{error}");
        let report = import(
            &root,
            "font",
            &[
                byte_source("game.otf", b"font"),
                byte_source("OFL.txt", b"licence"),
                byte_source("FONT-NOTICE.md", b"more"),
            ],
        )
        .unwrap();
        assert_eq!(report.imported[0], "assets/fonts/game.otf");
        assert_eq!(report.licences, 2);
        assert!(root.join("assets/fonts/game_LICENSE.txt").is_file());
        let merged = std::fs::read_to_string(root.join("assets/fonts/game_LICENSE.txt")).unwrap();
        assert!(merged.contains("==== OFL.txt ===="));
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn delete_refuses_referenced_assets_unless_forced_and_reports_where() {
        let root = root();
        let project = Project {
            characters: [(
                "anna".to_string(),
                Character {
                    id: "anna".into(),
                    display_name: "Anna".into(),
                    name_color: None,
                    expressions: [("smile".to_string(), "assets/images/anna.png".to_string())]
                        .into(),
                    talk: Default::default(),
                },
            )]
            .into(),
            scenes: [(
                "start".to_string(),
                Scene {
                    id: "start".into(),
                    title: "Start".into(),
                    graph_pos: vn_core::GraphPos { x: 0.0, y: 0.0 },
                    steps: vec![Step::Line {
                        id: "s1".into(),
                        speaker: None,
                        text: "Hi".into(),
                        presentation: Default::default(),
                        caption_style: None,
                    }],
                    exit: vn_core::Exit::End,
                    enter_transition: None,
                    exit_transition: None,
                },
            )]
            .into(),
            ..empty_project()
        };
        std::fs::write(root.join("assets/images/anna.png"), b"x").unwrap();
        let report = delete(&root, &project, "assets/images/anna.png", false).unwrap();
        assert!(!report.removed);
        assert!(report.references.iter().any(|r| r.contains("anna")));
        assert!(root.join("assets/images/anna.png").is_file());
        let report = delete(&root, &project, "assets/images/anna.png", true).unwrap();
        assert!(report.removed);
        assert!(!root.join("assets/images/anna.png").exists());

        let bad = delete(&root, &project, "assets/../secret.png", true).unwrap_err();
        assert!(bad.contains("safe"));
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn references_point_at_scene_steps() {
        let project = Project {
            scenes: [(
                "start".to_string(),
                Scene {
                    id: "start".into(),
                    title: "Start".into(),
                    graph_pos: vn_core::GraphPos { x: 0.0, y: 0.0 },
                    steps: vec![Step::Background {
                        id: "s1".into(),
                        asset: "assets/images/bg.png".into(),
                        transition: None,
                    }],
                    exit: vn_core::Exit::End,
                    enter_transition: None,
                    exit_transition: None,
                },
            )]
            .into(),
            ..empty_project()
        };
        let refs = references(&project, "assets/images/bg.png");
        assert_eq!(refs, vec!["scene `start`, step 1 (background)"]);
    }

    #[test]
    fn imported_licence_is_visible_to_theme_validation_and_the_bundle() {
        use std::collections::BTreeMap;
        let root = root();
        let report = import(
            &root,
            "font",
            &[
                byte_source("game.otf", b"font-bytes"),
                byte_source("OFL.txt", b"licence-one"),
                byte_source("NOTICE.md", b"licence-two"),
            ],
        )
        .unwrap();
        assert_eq!(report.licences, 2);
        let font = "assets/fonts/game.otf";
        let licence = "assets/fonts/game_LICENSE.txt";
        let merged = std::fs::read(root.join(licence)).unwrap();
        let text = String::from_utf8(merged.clone()).unwrap();
        assert!(text.contains("==== OFL.txt ===="));
        assert!(text.contains("==== NOTICE.md ===="));
        assert!(text.contains("licence-one") && text.contains("licence-two"));

        let theme = vn_core::theme::Theme::from_json(
            r#"{"fonts":{"dialogue":{"path":"assets/fonts/game.otf","license":"assets/fonts/game_LICENSE.txt"}}}"#,
        )
        .unwrap();
        let assets = vn_core::AssetIndex::from_paths([font, licence]);
        assert!(
            vn_core::theme::validate(&theme, &assets).is_empty(),
            "theme validation must find the licence inside assets/"
        );

        let project = Project {
            scenes: [(
                "start".to_string(),
                Scene {
                    id: "start".into(),
                    title: "Start".into(),
                    graph_pos: vn_core::GraphPos { x: 0.0, y: 0.0 },
                    steps: vec![],
                    exit: vn_core::Exit::End,
                    enter_transition: None,
                    exit_transition: None,
                },
            )]
            .into(),
            ..empty_project()
        };
        let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        for (path, text) in project.to_files().unwrap() {
            files.insert(path, text.into_bytes());
        }
        files.insert("theme.json".into(), theme.to_json().unwrap().into_bytes());
        files.insert(font.into(), b"font-bytes".to_vec());
        files.insert(licence.into(), merged);
        let bundle =
            vn_export::pack_project_with(files, vn_export::PackOptions::default()).unwrap();
        let opened = vn_core::bundle::Bundle::open(&bundle).unwrap();
        let inside = opened
            .read(licence)
            .unwrap()
            .expect("licence is in the bundle");
        assert!(String::from_utf8_lossy(&inside).contains("licence-one"));
        assert!(String::from_utf8_lossy(&inside).contains("licence-two"));

        std::fs::remove_dir_all(root).ok();
    }

    #[cfg(unix)]
    #[test]
    fn import_refuses_a_symlinked_asset_folder() {
        let root = temp_dir("symlink-dir");
        let outside = temp_dir("outside");
        std::fs::create_dir_all(root.join("assets")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("assets/images")).unwrap();
        let report = import(&root, "image", &[byte_source("x.png", b"x")]).unwrap();
        assert!(report.imported.is_empty());
        assert!(
            report.errors.iter().any(|error| error.contains("symlink")),
            "{report:?}"
        );
        assert_eq!(std::fs::read_dir(&outside).unwrap().count(), 0);
        std::fs::remove_dir_all(root).ok();
        std::fs::remove_dir_all(outside).ok();
    }

    #[cfg(unix)]
    #[test]
    fn import_does_not_follow_a_dangling_symlink_file() {
        let root = root();
        let outside = temp_dir("victim");
        std::fs::create_dir_all(&outside).unwrap();
        let victim = outside.join("victim.txt");
        std::os::unix::fs::symlink(&victim, root.join("assets/images/bg.png")).unwrap();
        let report = import(&root, "image", &[byte_source("bg.png", b"x")]).unwrap();
        assert_eq!(report.imported, vec!["assets/images/bg_2.png"]);
        assert!(!victim.exists());
        std::fs::remove_dir_all(root).ok();
        std::fs::remove_dir_all(outside).ok();
    }

    #[cfg(unix)]
    #[test]
    fn delete_rename_and_preview_refuse_symlinked_paths() {
        let root = temp_dir("symlink-ops");
        let outside = temp_dir("outside-ops");
        std::fs::create_dir_all(root.join("assets")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("anna.png"), b"secret").unwrap();
        std::os::unix::fs::symlink(&outside, root.join("assets/images")).unwrap();
        let project = empty_project();
        let asset = "assets/images/anna.png";
        assert!(delete(&root, &project, asset, true)
            .unwrap_err()
            .contains("symlink"));
        assert!(rename(&root, &project, asset, "b.png")
            .unwrap_err()
            .contains("symlink"));
        assert!(preview(&root, asset).unwrap_err().contains("symlink"));
        assert!(outside.join("anna.png").is_file());

        std::fs::remove_file(root.join("assets/images")).unwrap();
        std::fs::create_dir_all(root.join("assets/images")).unwrap();
        std::fs::write(root.join("assets/images/real.png"), b"x").unwrap();
        std::os::unix::fs::symlink(
            root.join("assets/images/real.png"),
            root.join("assets/images/link.png"),
        )
        .unwrap();
        assert!(preview(&root, "assets/images/link.png")
            .unwrap_err()
            .contains("symlink"));
        std::fs::remove_dir_all(root).ok();
        std::fs::remove_dir_all(outside).ok();
    }

    #[test]
    fn symlink_sources_are_rejected() {
        let root = root();
        let real = root.join("real.png");
        std::fs::write(&real, b"x").unwrap();
        let link = root.join("link.png");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&real, &link).unwrap();
        #[cfg(not(unix))]
        return;
        let error = import(
            &root,
            "image",
            &[AssetSource {
                kind: "path".into(),
                path: Some(link.to_string_lossy().to_string()),
                name: None,
                bytes: None,
            }],
        )
        .unwrap_err();
        assert!(error.contains("symlink"), "{error}");
        std::fs::remove_dir_all(root).ok();
    }
    #[test]
    fn animation_sequence_imports_validates_and_deletes_as_a_group() {
        let root = root();
        let frame = image::RgbaImage::from_pixel(2, 2, image::Rgba([255, 0, 0, 255]));
        let mut bytes = Vec::new();
        image::DynamicImage::ImageRgba8(frame)
            .write_to(
                &mut std::io::Cursor::new(&mut bytes),
                image::ImageOutputFormat::Png,
            )
            .unwrap();
        let sources: Vec<AssetSource> = (0..2)
            .map(|index| byte_source(&format!("frame{index}.png"), &bytes))
            .collect();
        let request = AnimationImportRequest {
            name: "talk_seq".into(),
            kind: "sequence".into(),
            sources,
            fps: Some(12),
            delays_ms: None,
            mode: Some("loop".into()),
            loop_start: 0,
            rest_frame: None,
            scale: 0.5,
        };
        let result = import_animation(&root, &request).unwrap();
        assert_eq!(result.asset, "assets/images/talk_seq.anim.json");
        assert_eq!(
            result.frames,
            vec![
                "assets/images/talk_seq/0001.png",
                "assets/images/talk_seq/0002.png"
            ]
        );
        assert!(result.issues.is_empty(), "{:?}", result.issues);
        assert!(root.join("assets/images/talk_seq.anim.json").is_file());
        assert_eq!(result.width, 2);
        let info = animation_info(&root, &result.asset).unwrap();
        assert_eq!(info.frame_count, 2);
        assert_eq!(info.mode, "loop");
        assert_eq!(info.frames.len(), 2);
        let delete_report = delete(&root, &empty_project(), &result.asset, true).unwrap();
        assert!(delete_report.removed);
        assert!(!root.join("assets/images/talk_seq.anim.json").exists());
        assert!(!root.join("assets/images/talk_seq/0001.png").exists());
        std::fs::remove_dir_all(root).ok();
    }
    #[test]
    fn delete_animation_keeps_common_folder_and_refuses_dotdot() {
        let root = root();
        std::fs::create_dir_all(root.join("assets/images")).unwrap();
        std::fs::write(root.join("assets/images/a.png"), b"a").unwrap();
        std::fs::write(root.join("assets/images/b.png"), b"b").unwrap();
        std::fs::write(root.join("assets/images/shared.anim.json"), r#"{"animation_version":1,"source":{"kind":"sequence","frames":["assets/images/a.png","assets/images/b.png"]}}"#).unwrap();
        let report = delete(
            &root,
            &empty_project(),
            "assets/images/shared.anim.json",
            true,
        )
        .unwrap();
        assert!(report.removed);
        assert!(!root.join("assets/images/shared.anim.json").exists());
        assert!(root.join("assets/images").is_dir());
        std::fs::write(root.join("assets/images/bad.anim.json"), r#"{"animation_version":1,"source":{"kind":"sequence","frames":["assets/images/../../outside.png"]}}"#).unwrap();
        std::fs::write(root.join("outside.png"), b"keep").unwrap();
        assert!(delete(&root, &empty_project(), "assets/images/bad.anim.json", true).is_err());
        assert!(root.join("outside.png").exists());
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn rename_animation_refuses_existing_target_before_changes() {
        let root = root();
        std::fs::create_dir_all(root.join("assets/images")).unwrap();
        std::fs::write(root.join("assets/images/old.png"), b"old").unwrap();
        std::fs::write(root.join("assets/images/new.png"), b"other").unwrap();
        std::fs::write(
            root.join("assets/images/old.anim.json"),
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/old.png"}}"#,
        )
        .unwrap();
        assert!(rename(
            &root,
            &empty_project(),
            "assets/images/old.anim.json",
            "new.anim.json"
        )
        .is_err());
        assert!(root.join("assets/images/old.anim.json").exists());
        assert!(root.join("assets/images/old.png").exists());
        assert_eq!(
            std::fs::read(root.join("assets/images/new.png")).unwrap(),
            b"other"
        );
        std::fs::remove_dir_all(root).ok();
    }
    #[test]
    fn delete_animation_keeps_source_used_by_scene_or_other_animation() {
        let root = root();
        std::fs::create_dir_all(root.join("assets/images")).unwrap();
        std::fs::write(root.join("assets/images/shared.png"), b"shared").unwrap();
        std::fs::write(
            root.join("assets/images/shared.anim.json"),
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/shared.png"}}"#,
        )
        .unwrap();
        let mut project = empty_project();
        project.scenes.insert(
            "s".into(),
            vn_core::Scene {
                id: "s".into(),
                title: "S".into(),
                graph_pos: vn_core::GraphPos { x: 0.0, y: 0.0 },
                steps: vec![vn_core::Step::Background {
                    id: "b".into(),
                    asset: "assets/images/shared.png".into(),
                    transition: None,
                }],
                exit: vn_core::Exit::End,
                enter_transition: None,
                exit_transition: None,
            },
        );
        let report = delete(&root, &project, "assets/images/shared.anim.json", true).unwrap();
        assert!(report.removed);
        assert!(root.join("assets/images/shared.png").exists());
        assert!(report.references.iter().any(|r| r.contains("kept")));
        // Owned by another animation sidecar: kept too.
        std::fs::write(
            root.join("assets/images/keeper.anim.json"),
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/shared.png"}}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("assets/images/second.anim.json"),
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/shared.png"}}"#,
        )
        .unwrap();
        let report = delete(
            &root,
            &empty_project(),
            "assets/images/second.anim.json",
            true,
        )
        .unwrap();
        assert!(root.join("assets/images/shared.png").exists());
        assert!(report
            .references
            .iter()
            .any(|r| r.contains("owned by another animation")));
        std::fs::remove_dir_all(root).ok();
    }
    #[test]
    fn file_animation_uses_logical_name_and_rename_moves_source() {
        let root = root();
        let bytes: Vec<u8> = vec![
            71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, 44, 0, 0, 0, 0,
            1, 0, 1, 0, 0, 2, 1, 76, 0, 59,
        ];
        let request = AnimationImportRequest {
            name: "hugo".into(),
            kind: "file".into(),
            sources: vec![byte_source("original_name.gif", &bytes)],
            fps: None,
            delays_ms: None,
            mode: Some("loop".into()),
            loop_start: 0,
            rest_frame: Some(0),
            scale: 1.0,
        };
        let result = import_animation(&root, &request).unwrap();
        assert_eq!(result.frames, vec!["assets/images/hugo.gif"]);
        assert!(root.join("assets/images/hugo.gif").is_file());
        assert!(!root.join("assets/images/original_name.gif").exists());
        let report = rename(
            &root,
            &empty_project(),
            "assets/images/hugo.anim.json",
            "renamed.anim.json",
        )
        .unwrap();
        assert_eq!(report.asset, "assets/images/renamed.anim.json");
        assert!(root.join("assets/images/renamed.gif").is_file());
        assert!(!root.join("assets/images/hugo.gif").exists());
        let info = animation_info(&root, "assets/images/renamed.anim.json").unwrap();
        assert_eq!(info.frames, vec!["assets/images/renamed.gif"]);
        let png = animation_frame_png(&root, "assets/images/renamed.anim.json", None).unwrap();
        assert!(png.starts_with(b"\x89PNG"));
        std::fs::remove_dir_all(root).ok();
    }
}
