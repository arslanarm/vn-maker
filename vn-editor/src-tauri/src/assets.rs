//! Asset import/delete/rename with reference reports and path safety.

use std::path::Path;

use serde::{Deserialize, Serialize};
use vn_core::{AppError, FixTarget, Project, Step};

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
    pub errors: Vec<AppError>,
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

fn app_error(code: &str, raw: impl Into<String>, target: FixTarget) -> AppError {
    let raw = raw.into();
    AppError::new(code, raw.clone())
        .with_target(target)
        .with_details(raw)
}

fn classify_import_error(raw: String) -> AppError {
    let lower = raw.to_lowercase();
    let none = FixTarget::none("global");
    let code = if lower.contains("symlink")
        || lower.contains("safe asset path")
        || lower.contains("bare file name")
        || lower.contains("outside the project")
        || lower.contains("unsafe")
    {
        "asset.import.unsafe_path"
    } else if lower.contains("cannot read")
        || lower.contains("not a file")
        || lower.contains("no file name")
    {
        "asset.import.source_unreadable"
    } else if lower.contains("cannot write")
        || lower.contains("cannot create")
        || lower.contains("cannot inspect")
        || lower.contains("not a folder")
    {
        return app_error("io.write", raw, FixTarget::ProjectFolder);
    } else {
        "asset.import.failed"
    };
    app_error(code, raw, none)
}

fn asset_target_error(code: &str, raw: String, asset: &str) -> AppError {
    app_error(code, raw, FixTarget::asset(asset))
}

fn classify_asset_target_error(raw: String, asset: &str, base_code: &str) -> AppError {
    let lower = raw.to_lowercase();
    let code = if lower.contains("symlink")
        || lower.contains("safe asset path")
        || lower.contains("outside")
        || lower.contains("unsafe")
    {
        match base_code {
            "asset.rename" => "asset.rename.unsafe_path",
            "asset.delete" => "asset.delete.unsafe_path",
            _ => "asset.import.unsafe_path",
        }
    } else {
        match base_code {
            "asset.rename" => "asset.rename.invalid_name",
            "asset.delete" => "asset.delete.failed",
            "asset.read" => "asset.read.failed",
            _ => "asset.import.failed",
        }
    };
    asset_target_error(code, raw, asset)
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

/// Bigger than any real font: the full Chinese, Japanese and Korean ones are
/// about 20 MB.
const MAX_FONT_BYTES: usize = 64 * 1024 * 1024;
const MAX_LICENCE_BYTES: usize = 1024 * 1024;

fn font_error(code: &str, raw: String, name: &str) -> AppError {
    app_error(code, raw, FixTarget::none("global")).with_param("name", name)
}

/// Says why a file can't be the game's font, before anything is written.
fn check_font(name: &str, bytes: &[u8]) -> Result<(), AppError> {
    if !kind_accepts("font", name) {
        return Err(font_error(
            "asset.import.not_font",
            format!("`{name}` is not a .ttf or .otf file"),
            name,
        ));
    }
    if bytes.len() > MAX_FONT_BYTES {
        return Err(font_too_big(name));
    }
    if vn_export::font_letters(bytes).is_none_or(|letters| letters.is_empty()) {
        return Err(font_error(
            "asset.import.font_broken",
            format!("`{name}` has no letters a font reader understands"),
            name,
        ));
    }
    Ok(())
}

fn font_too_big(name: &str) -> AppError {
    font_error(
        "asset.import.font_too_big",
        format!("`{name}` is bigger than {MAX_FONT_BYTES} bytes"),
        name,
    )
    .with_param("size", (MAX_FONT_BYTES / 1024 / 1024).to_string())
}

/// A font by its name or, when it was renamed, by its first bytes.
fn is_font_file(name: &str, bytes: &[u8]) -> bool {
    const STARTS: [&[u8]; 6] = [b"\0\x01\0\0", b"OTTO", b"true", b"ttcf", b"wOFF", b"wOF2"];
    ["ttf", "otf", "ttc", "woff", "woff2"].contains(&extension(name).as_str())
        || (bytes.contains(&0) && STARTS.iter().any(|start| bytes.starts_with(start)))
}

fn check_licence(name: &str, bytes: &[u8]) -> Result<(), AppError> {
    if is_font_file(name, bytes) {
        return Err(font_error(
            "asset.import.licence_is_font",
            format!("`{name}` is a font file, not a licence"),
            name,
        ));
    }
    let text = bytes.len() <= MAX_LICENCE_BYTES
        && !bytes.contains(&0)
        && bytes.iter().any(|byte| !byte.is_ascii_whitespace());
    if text {
        return Ok(());
    }
    Err(font_error(
        "asset.import.licence_not_text",
        format!("`{name}` is not a text file"),
        name,
    ))
}

/// A font in the project and the licence that belongs to it.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct AddedFont {
    pub font: String,
    pub licence: String,
}

/// Both files or neither. The licence is named after the font as it was
/// written, so that `vn_core::credits::licence_beside_font` finds it again.
fn write_font(
    root: &Path,
    name: &str,
    bytes: &[u8],
    licences: &[(String, Vec<u8>)],
) -> Result<AddedFont, AppError> {
    let mut report = ImportReport::default();
    let font =
        write_one(root, "assets/fonts", name, bytes, &mut report).map_err(classify_import_error)?;
    match write_licence(root, &font, licences) {
        Ok(licence) => Ok(AddedFont { font, licence }),
        Err(error) => {
            let _ = std::fs::remove_file(root.join(&font));
            Err(classify_import_error(error))
        }
    }
}

fn write_licence(
    root: &Path,
    font: &str,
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
    let stem = Path::new(font)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("font");
    let name = write_new(&dir, &format!("{stem}_LICENSE.txt"), &merged)?;
    Ok(format!("assets/fonts/{name}"))
}

/// The licence among the files of the font's folder: named after the font,
/// then the usual names, then the only one that sounds like a licence.
fn licence_among<'a>(font: &str, names: &'a [String]) -> Option<&'a str> {
    let stem_of = |name: &str| {
        let name = name.to_lowercase();
        let (stem, extension) = name.rsplit_once('.').unwrap_or((&name, "txt"));
        ["txt", "md"]
            .contains(&extension)
            .then(|| stem.replace(['-', ' '], "_"))
    };
    let texts: Vec<(&'a str, String)> = names
        .iter()
        .filter_map(|name| Some((name.as_str(), stem_of(name)?)))
        .collect();
    let font = Path::new(font).file_stem()?.to_str()?.to_lowercase();
    let font = font.replace(['-', ' '], "_");
    let named = ["license", "licence", "ofl"].map(|word| format!("{font}_{word}"));
    let usual = ["ofl", "license", "licence", "copying"].map(str::to_string);
    for wanted in named.iter().chain(&usual) {
        if let Some((name, _)) = texts.iter().find(|(_, stem)| stem == wanted) {
            return Some(name);
        }
    }
    let mut like = texts.iter().filter(|(_, stem)| {
        ["license", "licence", "ofl"]
            .iter()
            .any(|word| stem.contains(word))
    });
    match (like.next(), like.next()) {
        (Some((name, _)), None) => Some(name),
        _ => None,
    }
}

fn licence_near(font: &Path) -> Option<std::path::PathBuf> {
    let folder = font.parent()?;
    let look = |folder: &Path| {
        let mut names: Vec<String> = std::fs::read_dir(folder)
            .ok()?
            .flatten()
            .filter(|entry| entry.path().is_file())
            .filter_map(|entry| entry.file_name().into_string().ok())
            .collect();
        names.sort();
        let name = licence_among(font.file_name()?.to_str()?, &names)?;
        let path = folder.join(name);
        let bytes = read_up_to(&path, MAX_LICENCE_BYTES).ok()??;
        check_licence(name, &bytes).is_ok().then_some(path)
    };
    // Font archives keep the plain files in `static/`, the licence above it.
    look(folder).or_else(|| {
        folder
            .file_name()
            .is_some_and(|name| name.eq_ignore_ascii_case("static"))
            .then(|| look(folder.parent()?))
            .flatten()
    })
}

/// `None` when the file is bigger than `most`.
fn read_up_to(path: &Path, most: usize) -> std::io::Result<Option<Vec<u8>>> {
    use std::io::Read;
    let mut bytes = Vec::new();
    std::fs::File::open(path)?
        .take(most as u64 + 1)
        .read_to_end(&mut bytes)?;
    Ok((bytes.len() <= most).then_some(bytes))
}

/// The bytes of a font file of the project, and of nothing else.
pub fn project_font(root: &Path, asset: &str) -> Result<Vec<u8>, AppError> {
    let shown = asset.rsplit('/').next().unwrap_or(asset);
    let lower = asset.to_ascii_lowercase();
    if vn_core::bundle::validate_entry_path(asset).is_err()
        || !asset.starts_with("assets/")
        || !(lower.ends_with(".ttf") || lower.ends_with(".otf"))
    {
        return Err(classify_import_error(format!(
            "`{asset}` is not a font of the project"
        )));
    }
    let root =
        canonical_root(root).map_err(|raw| app_error("io.open", raw, FixTarget::ProjectFolder))?;
    let path = safe_existing_file(&root, asset).map_err(classify_import_error)?;
    read_up_to(&path, MAX_FONT_BYTES)
        .map_err(|error| classify_import_error(format!("cannot read `{asset}`: {error}")))?
        .ok_or_else(|| font_too_big(shown))
}

/// The font's bytes, checked.
fn font_bytes(source: &AssetSource) -> Result<(String, Vec<u8>), AppError> {
    let (name, bytes) = match (&*source.kind, &source.path) {
        ("path", Some(path)) => {
            let shown = Path::new(path)
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or(path)
                .to_string();
            let bytes = read_up_to(Path::new(path), MAX_FONT_BYTES)
                .map_err(|error| classify_import_error(format!("cannot read `{path}`: {error}")))?
                .ok_or_else(|| font_too_big(&shown))?;
            (shown, bytes)
        }
        _ => source_bytes(source).map_err(classify_import_error)?,
    };
    check_font(&name, &bytes)?;
    Ok((name, bytes))
}

/// A font the artist has picked but not added yet.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct PickedFont {
    pub name: String,
    /// The path of the licence found next to it.
    pub licence: Option<String>,
}

pub fn check_picked_font(source: &AssetSource) -> Result<PickedFont, AppError> {
    let (name, _) = font_bytes(source)?;
    let licence = source
        .path
        .as_deref()
        .and_then(|path| licence_near(Path::new(path)))
        .map(|path| path.to_string_lossy().to_string());
    Ok(PickedFont { name, licence })
}

/// Copies a font and its licence into the project. A `font` of the kind
/// `"asset"` is in the project already and only gets the licence.
pub fn add_font(
    root: &Path,
    font: &AssetSource,
    licence: &AssetSource,
) -> Result<AddedFont, AppError> {
    let root =
        canonical_root(root).map_err(|raw| app_error("io.open", raw, FixTarget::ProjectFolder))?;
    let (licence_name, licence_bytes) = source_bytes(licence).map_err(classify_import_error)?;
    check_licence(&licence_name, &licence_bytes)?;
    let licences = [(licence_name, licence_bytes)];
    if font.kind == "asset" {
        let asset = font.path.clone().unwrap_or_default();
        safe_existing_file(&root, &asset).map_err(classify_import_error)?;
        let licence = write_licence(&root, &asset, &licences).map_err(classify_import_error)?;
        return Ok(AddedFont {
            font: asset,
            licence,
        });
    }
    let (name, bytes) = font_bytes(font)?;
    write_font(&root, &name, &bytes, &licences)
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

pub fn import(root: &Path, kind: &str, sources: &[AssetSource]) -> Result<ImportReport, AppError> {
    let root =
        canonical_root(root).map_err(|raw| app_error("io.open", raw, FixTarget::ProjectFolder))?;
    let root = root.as_path();
    let folder = folder_for(kind);
    let mut report = ImportReport::default();
    if sources.is_empty() {
        return Err(app_error(
            "asset.import.empty",
            "Choose at least one file to import.",
            FixTarget::none("global"),
        ));
    }

    let mut fonts = Vec::new();
    let mut licences = Vec::new();
    for source in sources {
        let (name, bytes) = source_bytes(source).map_err(classify_import_error)?;
        if kind == "font" {
            let ext = extension(&name);
            if ["ttf", "otf"].contains(&ext.as_str()) {
                fonts.push((name, bytes));
            } else if ["txt", "md"].contains(&ext.as_str()) {
                licences.push((name, bytes));
            } else {
                let raw = format!("`{name}` is not a font or licence file");
                report.errors.push(
                    app_error(
                        "asset.import.not_font_or_licence",
                        raw,
                        FixTarget::none("global"),
                    )
                    .with_param("name", &name),
                );
            }
        } else if !kind_accepts(kind, &name) {
            let raw = format!("`{name}` is not a {kind} file");
            report.errors.push(
                app_error("asset.import.not_kind", raw, FixTarget::none("global"))
                    .with_param("name", &name)
                    .with_param("kind", kind),
            );
        } else {
            match write_one(root, folder, &name, &bytes, &mut report) {
                Ok(_) => {}
                Err(error) => report.errors.push(classify_import_error(error)),
            }
        }
    }

    if kind == "font" {
        if fonts.is_empty() {
            return Err(app_error(
                "asset.import.font_required",
                "A font import needs a .ttf/.otf file.",
                FixTarget::none("global"),
            ));
        }
        if licences.is_empty() {
            let name = fonts[0].0.clone();
            return Err(app_error(
                "asset.import.licence_required",
                format!("A font import needs its licence file (.txt/.md) for `{name}`."),
                FixTarget::none("global"),
            )
            .with_param("name", name));
        }
        for (name, bytes) in &licences {
            check_licence(name, bytes)?;
        }
        report.licences = licences.len();
        for (name, bytes) in fonts {
            let added =
                check_font(&name, &bytes).and_then(|()| write_font(root, &name, &bytes, &licences));
            match added {
                Ok(added) => report.imported.push(added.font),
                Err(error) => report.errors.push(error),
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
pub fn animation_info(root: &Path, asset: &str) -> Result<AnimationInfo, AppError> {
    let root =
        canonical_root(root).map_err(|raw| app_error("io.open", raw, FixTarget::ProjectFolder))?;
    let root = root.as_path();
    let read_err = |raw: String| classify_asset_target_error(raw, asset, "asset.read");
    let invalid = |raw: String| asset_target_error("asset.delete.failed", raw, asset);
    let path = safe_existing_file(root, asset).map_err(read_err)?;
    let text = std::fs::read_to_string(&path)
        .map_err(|e| read_err(format!("cannot read `{asset}`: {e}")))?;
    let sidecar =
        vn_core::animation::parse_sidecar(asset, &text).map_err(|e| invalid(e.to_string()))?;
    let (frames, width, height, frame_count) = match &sidecar.source {
        vn_core::animation::AnimationSource::File { path: source } => {
            let source_path = safe_existing_file(root, source).map_err(read_err)?;
            let bytes = std::fs::read(&source_path)
                .map_err(|e| read_err(format!("cannot read `{source}`: {e}")))?;
            let (w, h, count) = vn_export::animation_info(source, &bytes).map_err(invalid)?;
            (vec![source.clone()], w, h, count)
        }
        vn_core::animation::AnimationSource::Sequence { frames, .. } => {
            let mut width = 0;
            let mut height = 0;
            for frame in frames {
                let frame_path = safe_existing_file(root, frame).map_err(read_err)?;
                let bytes = std::fs::read(&frame_path)
                    .map_err(|e| read_err(format!("cannot read `{frame}`: {e}")))?;
                let (w, h) = image_dims(&bytes).map_err(invalid)?;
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
        source: serde_json::to_value(&sidecar.source)
            .map_err(|e| asset_target_error("asset.delete.failed", e.to_string(), asset))?,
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
) -> Result<AnimationImportResult, AppError> {
    let root =
        canonical_root(root).map_err(|raw| app_error("io.open", raw, FixTarget::ProjectFolder))?;
    let root = root.as_path();
    let none = || FixTarget::none("global");
    let name = req.name.trim();
    if !bare_name(name) || name.contains('.') {
        return Err(app_error(
            "asset.import.invalid_name",
            "Animation name must be a bare name without dots or folders.",
            none(),
        ));
    }
    if !["file", "sequence"].contains(&req.kind.as_str()) {
        return Err(app_error(
            "asset.import.invalid_animation",
            format!("Unknown animation import kind `{}`.", req.kind),
            none(),
        ));
    }
    if req.sources.is_empty() {
        return Err(app_error(
            "asset.import.empty",
            "Choose an animation file or frame sequence.",
            none(),
        ));
    }
    let asset = format!("assets/images/{name}.anim.json");
    if root.join(&asset).exists() || root.join(format!("assets/images/{name}")).exists() {
        let raw = format!("Animation `{name}` already exists.");
        return Err(
            app_error("asset.import.exists", raw, FixTarget::asset(&asset))
                .with_param("name", format!("{name}.anim.json")),
        );
    }
    let mut decoded_sources: Vec<(String, Vec<u8>)> = Vec::new();
    for source in &req.sources {
        decoded_sources.push(source_bytes(source).map_err(classify_import_error)?);
    }
    let mut written_files: Vec<std::path::PathBuf> = Vec::new();
    let mut written_dirs: Vec<std::path::PathBuf> = Vec::new();
    let result = (|| -> Result<AnimationImportResult, AppError> {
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
                return Err(app_error(
                    "asset.import.too_many_files",
                    "An animated file import needs exactly one file.",
                    none(),
                ));
            }
            let (filename, bytes) = &decoded_sources[0];
            let ext = extension(filename);
            if !["gif", "png", "apng", "webp"].contains(&ext.as_str()) {
                let raw = format!(
                        "`{filename}` is not a GIF/APNG/WebP animation or PNG/WebP sequence frame (video is not supported)."
                    );
                return Err(app_error("asset.import.unsupported_source", raw, none())
                    .with_param("name", filename));
            }
            let (w, h, count) = vn_export::animation_info(filename, bytes)
                .map_err(|raw| app_error("asset.import.invalid_animation", raw, none()))?;
            let dir = safe_dir(root, "assets/images").map_err(classify_import_error)?;
            let stored = format!("{name}.{ext}");
            let stored_path = dir.join(&stored);
            if stored_path.exists() {
                let raw = format!("`assets/images/{stored}` already exists.");
                return Err(app_error(
                    "asset.import.exists",
                    raw,
                    FixTarget::asset(format!("assets/images/{stored}")),
                )
                .with_param("name", &stored));
            }
            write_bytes_exact(&stored_path, bytes).map_err(classify_import_error)?;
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
            let dir = safe_dir(root, &folder).map_err(classify_import_error)?;
            written_dirs.push(dir.clone());
            let mut frames = Vec::new();
            let mut bytes_by_path = Vec::new();
            let mut dims = Vec::new();
            let mut expected: Option<(u32, u32)> = None;
            for (index, (filename, bytes)) in decoded_sources.iter().enumerate() {
                let ext = extension(filename);
                if !["png", "webp"].contains(&ext.as_str()) {
                    let raw = format!(
                        "Frame `{filename}` must be a PNG or WebP image (video is not supported)."
                    );
                    return Err(app_error("asset.import.bad_frame", raw, none())
                        .with_param("name", filename));
                }
                let (w, h) = image_dims(bytes).map_err(|raw| {
                    app_error("asset.import.bad_frame", raw, none()).with_param("name", filename)
                })?;
                if let Some((ew, eh)) = expected {
                    if (ew, eh) != (w, h) {
                        let raw = format!(
                                "Frame `{filename}` is {w}×{h}; all frames must be the same size ({ew}×{eh})."
                            );
                        return Err(app_error("asset.import.mixed_frames", raw, none())
                            .with_param("name", filename));
                    }
                } else {
                    expected = Some((w, h));
                }
                let stored = format!("{:04}.{}", index + 1, ext);
                let path = dir.join(&stored);
                write_bytes_exact(&path, bytes).map_err(classify_import_error)?;
                written_files.push(path);
                let relative = format!("{folder}/{stored}");
                frames.push(relative.clone());
                bytes_by_path.push((relative, bytes.clone()));
                dims.push((w, h));
            }
            let (w, h) = expected.ok_or_else(|| {
                app_error(
                    "asset.import.invalid_animation",
                    "Frame sequence is empty.",
                    none(),
                )
            })?;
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
                .map_err(|e| app_error("asset.import.failed", e.to_string(), none()))?
        );
        std::fs::write(root.join(&asset), &text)
            .map_err(|e| classify_import_error(format!("cannot write `{asset}`: {e}")))?;
        written_files.push(root.join(&asset));
        let issues = vn_core::animation::validate_animation_with_dims(&asset, &text, Some(&dims));
        if let Some(error) = issues
            .iter()
            .find(|i| i.severity == vn_core::validate::Severity::Error)
        {
            return Err(app_error(
                "asset.import.invalid_animation",
                error.message.clone(),
                none(),
            ));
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
) -> Result<Vec<u8>, AppError> {
    let root =
        canonical_root(root).map_err(|raw| app_error("io.open", raw, FixTarget::ProjectFolder))?;
    let root = root.as_path();
    let read_err = |raw: String| classify_asset_target_error(raw, asset, "asset.read");
    let invalid = |raw: String| asset_target_error("asset.delete.failed", raw, asset);
    let path = safe_existing_file(root, asset).map_err(read_err)?;
    let text = std::fs::read_to_string(&path)
        .map_err(|e| read_err(format!("cannot read `{asset}`: {e}")))?;
    let sidecar =
        vn_core::animation::parse_sidecar(asset, &text).map_err(|e| invalid(e.to_string()))?;
    let index = frame.or(sidecar.rest_frame).unwrap_or(0);
    match &sidecar.source {
        vn_core::animation::AnimationSource::File { path: source } => {
            let source_path = safe_existing_file(root, source).map_err(read_err)?;
            let bytes = std::fs::read(&source_path)
                .map_err(|e| read_err(format!("cannot read `{source}`: {e}")))?;
            vn_export::animation_frame_png(source, &bytes, index).map_err(invalid)
        }
        vn_core::animation::AnimationSource::Sequence { frames, .. } => {
            let frame_path = frames
                .get(index as usize)
                .ok_or_else(|| invalid("rest_frame is out of range".into()))?;
            let path = safe_existing_file(root, frame_path).map_err(read_err)?;
            std::fs::read(path).map_err(|e| read_err(format!("cannot read `{frame_path}`: {e}")))
        }
    }
}

pub fn delete(
    root: &Path,
    project: &Project,
    asset: &str,
    force: bool,
) -> Result<DeleteReport, AppError> {
    let root =
        canonical_root(root).map_err(|raw| app_error("io.open", raw, FixTarget::ProjectFolder))?;
    let err = |raw: String| classify_asset_target_error(raw, asset, "asset.delete");
    let path = safe_existing_file(&root, asset).map_err(err)?;
    let references = references(project, asset);
    if !references.is_empty() && !force {
        return Ok(DeleteReport {
            removed: false,
            references,
        });
    }
    let mut references = references;
    if asset.ends_with(".anim.json") {
        let text = std::fs::read_to_string(&path)
            .map_err(|e| err(format!("cannot read `{asset}`: {e}")))?;
        let value: serde_json::Value =
            serde_json::from_str(&text).map_err(|e| err(format!("cannot parse `{asset}`: {e}")))?;
        let stem = asset.strip_suffix(".anim.json").unwrap_or(asset);
        let sources = animation_sources_from_text(&text);
        let _ = value;
        for source_path in &sources {
            if !asset_path_ok(source_path) || !source_path.starts_with("assets/images/") {
                return Err(asset_target_error(
                    "asset.delete.unsafe_path",
                    format!("Animation `{asset}` references an unsafe source path `{source_path}`; refusing to delete."),
                    asset,
                ));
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
    std::fs::remove_file(&path)
        .map_err(|error| err(format!("cannot delete `{asset}`: {error}")))?;
    Ok(DeleteReport {
        removed: true,
        references,
    })
}

fn rename_raw(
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
pub fn preview(root: &Path, asset: &str) -> Result<Vec<u8>, AppError> {
    let root =
        canonical_root(root).map_err(|raw| app_error("io.open", raw, FixTarget::ProjectFolder))?;
    let path = safe_existing_file(&root, asset)
        .map_err(|raw| classify_asset_target_error(raw, asset, "asset.read"))?;
    std::fs::read(path).map_err(|error| {
        asset_target_error(
            "asset.read.failed",
            format!("cannot read `{asset}`: {error}"),
            asset,
        )
    })
}

pub fn rename(
    root: &Path,
    project: &Project,
    asset: &str,
    new_name: &str,
) -> Result<RenameReport, AppError> {
    rename_raw(root, project, asset, new_name).map_err(|raw| {
        let lower = raw.to_lowercase();
        let target = if lower.contains("already exists") {
            let folder = Path::new(asset)
                .parent()
                .and_then(|path| path.to_str())
                .unwrap_or("");
            if folder.is_empty() {
                FixTarget::asset(asset)
            } else {
                FixTarget::asset(format!("{folder}/{new_name}"))
            }
        } else {
            FixTarget::asset(asset)
        };
        if lower.contains("already exists") {
            app_error("asset.rename.exists", raw, target).with_param("name", new_name)
        } else if lower.contains("does not look like") {
            app_error("asset.rename.not_kind", raw, target).with_param("name", new_name)
        } else {
            app_error("asset.rename.invalid_name", raw, target)
        }
    })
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
                assets: Default::default(),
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

    fn real_font() -> Vec<u8> {
        std::fs::read(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../examples/demo/assets/fonts/LiberationSerif-Regular.ttf"
        ))
        .unwrap()
    }

    fn path_source(path: &Path) -> AssetSource {
        AssetSource {
            kind: "path".into(),
            path: Some(path.to_string_lossy().to_string()),
            name: None,
            bytes: None,
        }
    }

    #[test]
    fn a_licence_is_found_next_to_its_font() {
        let find = |font: &str, names: &[&str]| {
            let names: Vec<String> = names.iter().map(|name| name.to_string()).collect();
            licence_among(font, &names).map(str::to_string)
        };
        let some = |name: &str| Some(name.to_string());
        assert_eq!(
            find("My Font.ttf", &["LICENSE.txt", "My-Font-License.txt"]),
            some("My-Font-License.txt")
        );
        assert_eq!(
            find("a.ttf", &["LICENSE", "OFL.txt", "readme.txt"]),
            some("OFL.txt")
        );
        assert_eq!(find("a.ttf", &["LICENSE"]), some("LICENSE"));
        assert_eq!(
            find("a.ttf", &["Font licence.md", "a.ttf"]),
            some("Font licence.md")
        );
        // Two that could be it, or none: the artist chooses.
        assert_eq!(find("a.ttf", &["b_LICENSE.txt", "c_LICENSE.txt"]), None);
        assert_eq!(find("a.ttf", &["readme.txt", "OFL.pdf"]), None);
    }

    #[test]
    fn a_font_and_its_licence_are_added_together() {
        let root = root();
        let shop = root.join("downloads/static");
        std::fs::create_dir_all(&shop).unwrap();
        let file = shop.join("Мой шрифт.ttf");
        std::fs::write(&file, real_font()).unwrap();
        let picked = check_picked_font(&path_source(&file)).unwrap();
        assert_eq!(
            (picked.name.as_str(), &picked.licence),
            ("Мой шрифт.ttf", &None)
        );
        // In the folder above `static/`, as font archives have it.
        let licence = root.join("downloads/OFL.txt");
        std::fs::write(&licence, "SIL OFL 1.1").unwrap();
        let picked = check_picked_font(&path_source(&file)).unwrap();
        assert_eq!(picked.licence.as_deref(), licence.to_str());

        let first = add_font(&root, &path_source(&file), &path_source(&licence)).unwrap();
        assert_eq!(first.font, "assets/fonts/Мой шрифт.ttf");
        assert_eq!(first.licence, "assets/fonts/Мой шрифт_LICENSE.txt");
        let second = add_font(&root, &path_source(&file), &path_source(&licence)).unwrap();
        assert_eq!(second.font, "assets/fonts/Мой шрифт_2.ttf");
        assert_eq!(second.licence, "assets/fonts/Мой шрифт_2_LICENSE.txt");
        for added in [&first, &second] {
            let paths = [added.font.as_str(), added.licence.as_str()];
            assert_eq!(
                vn_core::credits::licence_beside_font(&added.font, paths),
                Some(added.licence.as_str())
            );
        }

        // A font that is in the project gets the licence only.
        std::fs::remove_file(root.join(&first.licence)).unwrap();
        let there = AssetSource {
            kind: "asset".into(),
            ..path_source(Path::new(&first.font))
        };
        assert_eq!(
            add_font(&root, &there, &path_source(&licence)).unwrap(),
            first
        );
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn only_the_projects_own_fonts_are_read_for_the_menu() {
        let root = root();
        let licence = byte_source("OFL.txt", b"licence");
        let added = add_font(&root, &byte_source("a.ttf", &real_font()), &licence).unwrap();
        assert_eq!(project_font(&root, &added.font).unwrap(), real_font());
        std::fs::write(root.join("outside.ttf"), b"font").unwrap();
        for path in [
            added.licence.as_str(),
            "project.json",
            "outside.ttf",
            "assets/../outside.ttf",
            "assets/fonts/missing.ttf",
        ] {
            assert!(project_font(&root, path).is_err(), "{path}");
        }
    }

    #[test]
    fn a_font_that_cannot_be_used_is_refused_and_nothing_is_written() {
        let root = root();
        let licence = byte_source("OFL.txt", b"licence");
        let mut cut = real_font();
        cut.truncate(300);
        for (font, code) in [
            (byte_source("notes.txt", b"hello"), "asset.import.not_font"),
            (byte_source("a.ttf", b"hello"), "asset.import.font_broken"),
            (byte_source("a.ttf", &cut), "asset.import.font_broken"),
            (byte_source("a.ttf", b""), "asset.import.font_broken"),
        ] {
            let error = add_font(&root, &font, &licence).unwrap_err();
            assert_eq!(error.code, code);
            assert_eq!(error.params.get("name"), font.name.as_ref());
            assert_eq!(check_picked_font(&font).unwrap_err().code, code);
        }
        let big = root.join("big.ttf");
        let file = std::fs::File::create(&big).unwrap();
        file.set_len(MAX_FONT_BYTES as u64 + 1).unwrap();
        let error = add_font(&root, &path_source(&big), &licence).unwrap_err();
        assert_eq!(error.code, "asset.import.font_too_big");
        assert_eq!(error.params["size"], "64");
        let font = byte_source("a.ttf", &real_font());
        for bad in [&b"  \n"[..], b"%PDF\0"] {
            let error = add_font(&root, &font, &byte_source("OFL.txt", bad)).unwrap_err();
            assert_eq!(error.code, "asset.import.licence_not_text");
        }
        // A font in the place of the licence, also a renamed one (#9efjegsa).
        for name in ["OFL.ttf", "OFL.txt"] {
            let taken = byte_source(name, &real_font());
            let error = add_font(&root, &font, &taken).unwrap_err();
            assert_eq!(error.code, "asset.import.licence_is_font", "{name}");
        }
        let renamed = byte_source("OFL.txt", &real_font());
        let error = import(&root, "font", &[font.clone(), renamed]).unwrap_err();
        assert_eq!(error.code, "asset.import.licence_is_font");
        let written = || std::fs::read_dir(root.join("assets/fonts")).map_or(0, |dir| dir.count());
        assert_eq!(written(), 0);
        // The Library's import says the same.
        let report = import(&root, "font", &[byte_source("a.ttf", b"hello"), licence]).unwrap();
        assert_eq!(report.errors[0].code, "asset.import.font_broken");
        assert_eq!((report.imported.len(), written()), (0, 0));
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn font_import_requires_a_licence() {
        let root = root();
        let error = import(&root, "font", &[byte_source("game.otf", b"font")]).unwrap_err();
        assert!(error.to_string().contains("licence"), "{error}");
        let report = import(
            &root,
            "font",
            &[
                byte_source("game.otf", &real_font()),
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
        assert!(bad.to_string().contains("safe"));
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
                byte_source("game.otf", &real_font()),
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
            report
                .errors
                .iter()
                .any(|error| error.to_string().contains("symlink")),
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
            .to_string()
            .contains("symlink"));
        assert!(rename(&root, &project, asset, "b.png")
            .unwrap_err()
            .to_string()
            .contains("symlink"));
        assert!(preview(&root, asset)
            .unwrap_err()
            .to_string()
            .contains("symlink"));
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
            .to_string()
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
        assert!(error.to_string().contains("symlink"), "{error}");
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
    #[test]
    fn p5_cases_have_stable_codes_params_and_targets() {
        let root = root();
        // Wrong asset kind.
        let report = import(&root, "audio", &[byte_source("cover.png", b"x")]).unwrap();
        let error = &report.errors[0];
        assert_eq!(error.code, "asset.import.not_kind");
        assert_eq!(
            error.params.get("name").map(String::as_str),
            Some("cover.png")
        );
        assert_eq!(error.params.get("kind").map(String::as_str), Some("audio"));
        assert!(matches!(
            error.target.as_deref(),
            Some(FixTarget::None { .. })
        ));

        // Missing font licence.
        let error = import(&root, "font", &[byte_source("game.otf", b"font")]).unwrap_err();
        assert_eq!(error.code, "asset.import.licence_required");
        assert_eq!(
            error.params.get("name").map(String::as_str),
            Some("game.otf")
        );
        assert!(matches!(
            error.target.as_deref(),
            Some(FixTarget::None { .. })
        ));

        // Duplicate asset (rename target exists), same code/text shape as mock.
        std::fs::write(root.join("assets/images/a.png"), b"a").unwrap();
        std::fs::write(root.join("assets/images/b.png"), b"b").unwrap();
        let project = empty_project();
        let error = rename(&root, &project, "assets/images/a.png", "b.png").unwrap_err();
        assert_eq!(error.code, "asset.rename.exists");
        assert_eq!(error.params.get("name").map(String::as_str), Some("b.png"));
        assert_eq!(
            error.target.as_deref(),
            Some(&FixTarget::asset("assets/images/b.png"))
        );

        // Animation duplicate.
        let request = AnimationImportRequest {
            name: "dup".into(),
            kind: "file".into(),
            sources: vec![byte_source("frame.png", b"x")],
            ..Default::default()
        };
        assert!(import_animation(&root, &request).is_err());
        std::fs::write(root.join("assets/images/dup.anim.json"), "{}").unwrap();
        let error = import_animation(&root, &request).unwrap_err();
        assert_eq!(error.code, "asset.import.exists");
        assert_eq!(
            error.params.get("name").map(String::as_str),
            Some("dup.anim.json")
        );
        assert_eq!(
            error.target.as_deref(),
            Some(&FixTarget::asset("assets/images/dup.anim.json"))
        );
        std::fs::remove_dir_all(root).ok();
    }
}
