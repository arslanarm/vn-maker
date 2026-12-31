//! Filesystem-side project operations for the editor host.
//!
//! `vn-core` stays I/O-free; this module reads/writes a project folder, keeps the
//! canonical JSON from `vn_core::Project::to_files` and validates paths.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use vn_core::error::{AppError, FormatError};
use vn_core::screens::{Screens, SCREENS_FILE};
use vn_core::theme::Theme;
use vn_core::validate::{AssetIndex, Issue};
use vn_core::{Character, Exit, FixTarget, GraphPos, Project, ProjectMeta, Scene, FORMAT_VERSION};

/// A file under `assets/`, as exposed to the UI.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct AssetEntry {
    pub path: String,
    pub kind: String,
    pub bytes: u64,
    /// Modification time in milliseconds since the Unix epoch, when available.
    #[serde(default)]
    pub modified_ms: Option<u64>,
    /// True for source files/frames owned by an `.anim.json` animation group
    /// (hidden from image pickers; still visible in the Assets screen).
    #[serde(default)]
    pub animation_source: bool,
    /// How long a sound plays. The shelf offers long ones as music. `None` for
    /// other files and for a sound whose length can't be read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub length_ms: Option<u64>,
    /// What a licence file says about its font: author and licence. The
    /// preview of the credits page needs it, as export does.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub says: Option<vn_core::model::AssetCredit>,
}

/// The start of a licence file: the author and the licence stand there.
fn licence_says(path: &Path) -> Option<vn_core::model::AssetCredit> {
    use std::io::Read;
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .ok()?
        .take(1024 * 1024)
        .read_to_end(&mut bytes)
        .ok()?;
    let says = vn_core::credits::font_licence_credit(&String::from_utf8_lossy(&bytes));
    (!says.is_empty()).then_some(says)
}

/// The length of a sound, read once for each version of the file: the list is
/// made again after every import.
fn sound_length(path: &Path, bytes: u64, modified_ms: Option<u64>) -> Option<u64> {
    type Known = HashMap<(PathBuf, u64, Option<u64>), Option<u64>>;
    static KNOWN: Mutex<Option<Known>> = Mutex::new(None);
    let key = (path.to_path_buf(), bytes, modified_ms);
    let read = |known: &mut Option<Known>| known.get_or_insert_default().get(&key).copied();
    if let Some(length) = read(&mut KNOWN.lock().unwrap_or_else(|gone| gone.into_inner())) {
        return length;
    }
    let extension = path.extension().and_then(|value| value.to_str());
    let length = std::fs::read(path)
        .ok()
        .and_then(|bytes| vn_core::audio_length::audio_duration_ms(&bytes, extension))
        .map(|ms| ms.round() as u64);
    KNOWN
        .lock()
        .unwrap_or_else(|gone| gone.into_inner())
        .get_or_insert_default()
        .insert(key, length);
    length
}

/// Result of one save.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct SaveResult {
    pub written: Vec<String>,
    pub removed: Vec<String>,
}

/// Validation result returned by the command layer.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ValidationReport {
    pub issues: Vec<Issue>,
    pub theme_issues: Vec<Issue>,
    #[serde(default)]
    pub screens_issues: Vec<Issue>,
    #[serde(default)]
    pub runtime_stuck: Option<StuckInfo>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct StuckInfo {
    pub scene: String,
    pub at: u64,
}

/// Everything the UI needs after opening/creating a project.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct ProjectSnapshot {
    pub project: Project,
    #[serde(default)]
    pub theme: Option<Theme>,
    #[serde(default)]
    pub screens: Option<Screens>,
    pub assets: Vec<AssetEntry>,
    pub issues: Vec<Issue>,
    /// Canonical hash of the disk snapshot this snapshot was opened/saved from.
    #[serde(default)]
    pub disk_hash: String,
    /// The project's own folder.
    #[serde(default)]
    pub path: String,
    /// The project's credits file (`CREDITS.md`, or `ASSETS.md` when only that
    /// one exists), edited as plain text in Project → Credits and licences.
    #[serde(default)]
    pub credits: Option<CreditsText>,
}

/// The plain text of the project's credits file. An empty text means "no file".
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct CreditsText {
    pub file: String,
    pub text: String,
}

/// The two credits file names vn-core accepts, in the order the editor prefers.
pub const CREDITS_FILES: [&str; 2] = ["CREDITS.md", "ASSETS.md"];

/// Read the credits file the editor edits: `CREDITS.md`, else `ASSETS.md`,
/// else an empty `CREDITS.md` (created only once it has text).
pub fn read_credits(root: &Path) -> CreditsText {
    for file in CREDITS_FILES {
        let path = root.join(file);
        if path.is_file() {
            let text = std::fs::read_to_string(&path).unwrap_or_default();
            return CreditsText {
                file: file.to_string(),
                text,
            };
        }
    }
    CreditsText {
        file: CREDITS_FILES[0].to_string(),
        text: String::new(),
    }
}

/// Write the credits text: a non-blank text writes the file, a blank one
/// removes it (the field was cleared). Only the two known names are allowed.
pub fn write_credits(
    root: &Path,
    credits: &CreditsText,
    out: &mut SaveResult,
) -> Result<(), String> {
    if !CREDITS_FILES.contains(&credits.file.as_str()) {
        return Err(format!("`{}` is not a credits file name", credits.file));
    }
    let path = root.join(&credits.file);
    if credits.text.trim().is_empty() {
        if path.is_file() {
            std::fs::remove_file(&path).map_err(|error| format!("{}: {error}", credits.file))?;
            out.removed.push(credits.file.clone());
        }
        return Ok(());
    }
    if std::fs::read_to_string(&path).ok().as_deref() != Some(credits.text.as_str()) {
        std::fs::write(&path, &credits.text)
            .map_err(|error| format!("{}: {error}", credits.file))?;
    }
    out.written.push(credits.file.clone());
    Ok(())
}

/// Project pieces read from disk: project, theme, screens and asset index.
pub type ProjectParts = (Project, Option<Theme>, Option<Screens>, Vec<AssetEntry>);

/// Read a project folder plus `theme.json`, `screens.json` and the asset index.
pub fn read_project_dir(root: &Path) -> Result<ProjectParts, FormatError> {
    let mut text_files: BTreeMap<String, String> = BTreeMap::new();
    let project_file = root.join("project.json");
    if !project_file.is_file() {
        return Err(FormatError::MissingProject);
    }
    let project_text = std::fs::read_to_string(&project_file).map_err(|error| FormatError::Io {
        path: "project.json".into(),
        message: error.to_string(),
    })?;
    text_files.insert("project.json".to_string(), project_text);
    for dir in ["characters", "scenes"] {
        let path = root.join(dir);
        if path.is_dir() {
            for entry in std::fs::read_dir(&path).map_err(|error| FormatError::Io {
                path: dir.to_string(),
                message: error.to_string(),
            })? {
                let entry = entry.map_err(|error| FormatError::Io {
                    path: dir.to_string(),
                    message: error.to_string(),
                })?;
                let file = entry.path();
                if file.extension().and_then(|ext| ext.to_str()) == Some("json") {
                    let name =
                        file.file_name()
                            .and_then(|name| name.to_str())
                            .ok_or_else(|| FormatError::Io {
                                path: dir.to_string(),
                                message: "invalid file name".into(),
                            })?;
                    let relative = format!("{dir}/{name}");
                    let text = std::fs::read_to_string(&file).map_err(|error| FormatError::Io {
                        path: relative.clone(),
                        message: error.to_string(),
                    })?;
                    text_files.insert(relative, text);
                }
            }
        }
    }
    let project = Project::from_files(text_files)?;

    let theme_file = root.join("theme.json");
    let theme = if theme_file.is_file() {
        let text = std::fs::read_to_string(&theme_file).map_err(|error| FormatError::Io {
            path: "theme.json".into(),
            message: error.to_string(),
        })?;
        Some(Theme::from_json(&text).map_err(|error| FormatError::Parse {
            path: "theme.json".into(),
            message: error.to_string(),
        })?)
    } else {
        None
    };
    let screens_file = root.join(SCREENS_FILE);
    let screens = if screens_file.is_file() {
        let text = std::fs::read_to_string(&screens_file).map_err(|error| FormatError::Io {
            path: SCREENS_FILE.into(),
            message: error.to_string(),
        })?;
        Some(
            Screens::from_json(&text).map_err(|error| FormatError::Parse {
                path: SCREENS_FILE.into(),
                message: error.to_string(),
            })?,
        )
    } else {
        None
    };
    let assets = list_assets(root).map_err(|message| FormatError::Io {
        path: "assets".into(),
        message,
    })?;
    Ok((project, theme, screens, assets))
}

fn asset_kind(path: &str) -> &'static str {
    if path.ends_with(".anim.json") {
        return "animation";
    }
    let extension = path
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    match extension.as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" => "image",
        "ogg" | "mp3" | "wav" => "audio",
        "ttf" | "otf" => "font",
        "txt" | "md" => "licence",
        _ => "other",
    }
}

pub fn list_assets(root: &Path) -> Result<Vec<AssetEntry>, String> {
    let assets = root.join("assets");
    if !assets.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    collect_assets(&assets, &assets, &mut out)?;
    out.sort_by(|a, b| a.path.cmp(&b.path));
    let mut owned_sources = Vec::new();
    for asset in &out {
        if asset.path.ends_with(".anim.json") {
            if let Ok(text) = std::fs::read_to_string(root.join(&asset.path)) {
                if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
                    if let Some(source) = value.get("source") {
                        if let Some(path) = source.get("path").and_then(|v| v.as_str()) {
                            owned_sources.push(path.to_string());
                        }
                        if let Some(frames) = source.get("frames").and_then(|v| v.as_array()) {
                            for frame in frames {
                                if let Some(path) = frame.as_str() {
                                    owned_sources.push(path.to_string());
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    for asset in &mut out {
        if owned_sources.contains(&asset.path) {
            asset.animation_source = true;
        }
    }
    Ok(out)
}

fn collect_assets(root: &Path, dir: &Path, out: &mut Vec<AssetEntry>) -> Result<(), String> {
    for entry in std::fs::read_dir(dir).map_err(|error| format!("{}: {error}", dir.display()))? {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        if file_type.is_dir() {
            collect_assets(root, &path, out)?;
        } else if file_type.is_file() {
            let relative = path
                .strip_prefix(root)
                .map_err(|error| error.to_string())?
                .components()
                .map(|component| component.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            let relative = format!("assets/{relative}");
            if vn_core::bundle::validate_entry_path(&relative).is_err() {
                continue;
            }
            let metadata = entry.metadata().ok();
            let bytes = metadata.as_ref().map(|meta| meta.len()).unwrap_or(0);
            let modified_ms = metadata
                .and_then(|meta| meta.modified().ok())
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis() as u64);
            let kind = asset_kind(&relative);
            out.push(AssetEntry {
                length_ms: (kind == "audio")
                    .then(|| sound_length(&path, bytes, modified_ms))
                    .flatten(),
                says: (kind == "licence").then(|| licence_says(&path)).flatten(),
                kind: kind.to_string(),
                path: relative,
                bytes,
                modified_ms,
                animation_source: false,
            });
        }
    }
    Ok(())
}

pub fn asset_paths(root: &Path) -> Result<AssetIndex, String> {
    asset_paths_with_credits(root, None)
}

/// The asset index for validation. `credits` is the live (maybe unsaved)
/// credits text: its file counts while it has text, whatever is on disk, so
/// `asset_missing_licence` follows the editor field before a save.
pub fn asset_paths_with_credits(
    root: &Path,
    credits: Option<&CreditsText>,
) -> Result<AssetIndex, String> {
    let mut paths: Vec<String> = list_assets(root)?
        .into_iter()
        .map(|asset| asset.path)
        .collect();
    for file in CREDITS_FILES {
        let present = match credits {
            Some(live) if live.file == file => !live.text.trim().is_empty(),
            _ => root.join(file).is_file(),
        };
        if present {
            paths.push(file.to_string());
        }
    }
    Ok(AssetIndex::from_paths(paths))
}

pub fn validate_project(
    root: &Path,
    project: &Project,
    theme: &Option<Theme>,
    screens: Option<&Screens>,
) -> Result<ValidationReport, String> {
    validate_project_with_credits(root, project, theme, screens, None)
}

pub fn validate_project_with_credits(
    root: &Path,
    project: &Project,
    theme: &Option<Theme>,
    screens: Option<&Screens>,
    credits: Option<&CreditsText>,
) -> Result<ValidationReport, String> {
    let mut assets = asset_paths_with_credits(root, credits)?;
    let mut anim_texts = BTreeMap::new();
    for asset in list_assets(root)? {
        if asset.path.ends_with(".anim.json") {
            if let Ok(text) = std::fs::read_to_string(root.join(&asset.path)) {
                anim_texts.insert(asset.path, text);
            }
        }
    }
    // Theme fonts with a licence file and animation parts need no credit entry.
    vn_core::credits::add_credit_context(&mut assets, theme.as_ref(), &anim_texts);
    if let Some(screens) = screens {
        assets.mark_used(vn_core::screens::screens_asset_paths(screens));
    }
    let anim_sources = vn_core::animation::AnimationSources {
        texts: anim_texts,
        dims: Default::default(),
    };
    let mut issues = vn_core::validate::validate_with_animations(project, &assets, &anim_sources);
    let theme_issues = theme
        .as_ref()
        .map(|theme| vn_core::theme::validate(theme, &assets))
        .unwrap_or_default();
    let screens_issues = screens
        .map(|screens| vn_core::screens::validate(screens, project, &assets))
        .unwrap_or_default();
    let letters = crate::fonts::game_letters(root, theme.as_ref());
    // The authors page names the fonts too: its letters count as well.
    let credited = vn_export::credited_project_with(project, theme.as_ref(), |path| {
        let file = crate::assets::safe_existing_file(&root.canonicalize().ok()?, path).ok()?;
        std::fs::read(file).ok()
    });
    issues.extend(vn_export::check_letters(&credited, theme.as_ref(), screens, &letters).issues);
    Ok(ValidationReport {
        issues,
        theme_issues,
        screens_issues,
        runtime_stuck: None,
    })
}

pub fn snapshot(
    root: &Path,
    project: Project,
    theme: Option<Theme>,
    screens: Option<Screens>,
    assets: Vec<AssetEntry>,
) -> Result<ProjectSnapshot, String> {
    let report = validate_project(root, &project, &theme, screens.as_ref())?;
    let disk_hash = crate::recovery::snapshot_hash(&project, theme.as_ref(), screens.as_ref())
        .map_err(|error| format!("cannot hash the project snapshot: {error}"))?;
    Ok(ProjectSnapshot {
        project,
        theme,
        screens,
        assets,
        issues: report
            .issues
            .into_iter()
            .chain(report.theme_issues)
            .chain(report.screens_issues)
            .collect(),
        disk_hash,
        path: std::fs::canonicalize(root)
            .unwrap_or_else(|_| root.to_path_buf())
            .to_string_lossy()
            .to_string(),
        credits: Some(read_credits(root)),
    })
}

/// The project's folder name: the title's letters and digits in any script
/// (a Cyrillic title keeps its words, QA D4), lowercase, with `_` between words.
fn slug(title: &str) -> String {
    let mut slug = String::new();
    let mut letters = 0;
    for character in title.chars() {
        if character.is_alphanumeric() {
            slug.extend(character.to_lowercase());
            letters += 1;
        } else if !slug.ends_with('_') {
            slug.push('_');
        }
        if letters >= 48 {
            break;
        }
    }
    let slug = slug.trim_matches('_').to_string();
    // Names Windows keeps for devices can't be folders there.
    const RESERVED: [&str; 22] = [
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
        "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];
    if slug.is_empty() {
        "game".to_string()
    } else if RESERVED.contains(&slug.as_str()) {
        format!("{slug}_game")
    } else {
        slug
    }
}

/// Where new projects go by default: `VN-Maker` in the user's Documents, or in
/// their home folder when the system has no Documents folder (QA M6).
pub fn projects_dir(documents: Option<PathBuf>, home: Option<PathBuf>) -> PathBuf {
    documents
        .filter(|dir| !dir.as_os_str().is_empty())
        .or(home.filter(|dir| !dir.as_os_str().is_empty()))
        .unwrap_or_else(std::env::temp_dir)
        .join("VN-Maker")
}

/// Create a minimal v2 project in `<parent>/<slug(title)>`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CreateProjectError {
    InvalidTitle,
    ParentMissing(String),
    AlreadyExists(String),
    Io(String),
}

impl std::fmt::Display for CreateProjectError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CreateProjectError::InvalidTitle => write!(formatter, "Give the project a title."),
            CreateProjectError::ParentMissing(message) | CreateProjectError::Io(message) => {
                write!(formatter, "{message}")
            }
            CreateProjectError::AlreadyExists(message) => write!(formatter, "{message}"),
        }
    }
}

impl CreateProjectError {
    pub fn to_app_error(&self) -> AppError {
        let raw = self.to_string();
        let code = match self {
            CreateProjectError::InvalidTitle => "project.create.invalid_title",
            CreateProjectError::ParentMissing(_) => "io.open",
            CreateProjectError::AlreadyExists(_) => "project.create.exists",
            CreateProjectError::Io(_) => "io.save",
        };
        AppError::new(code, &raw)
            .with_target(FixTarget::ProjectFolder)
            .with_details(&raw)
    }
}

pub fn create_project(
    parent: &Path,
    title: &str,
    base_width: u32,
    base_height: u32,
    lang: &str,
) -> Result<(PathBuf, ProjectSnapshot), CreateProjectError> {
    if title.trim().is_empty() {
        return Err(CreateProjectError::InvalidTitle);
    }
    // The default `Documents/VN-Maker` is made on first use; a folder further
    // away that doesn't exist is still an error.
    if !parent.exists() && parent.parent().is_some_and(Path::is_dir) {
        std::fs::create_dir(parent).map_err(|error| CreateProjectError::Io(error.to_string()))?;
    }
    if !parent.is_dir() {
        return Err(CreateProjectError::ParentMissing(format!(
            "`{}` is not a folder.",
            parent.display()
        )));
    }
    let root = parent.join(slug(title));
    if root.exists() {
        return Err(CreateProjectError::AlreadyExists(format!(
            "`{}` already exists; choose another title or folder.",
            root.display()
        )));
    }
    std::fs::create_dir_all(root.join("characters"))
        .map_err(|error| CreateProjectError::Io(error.to_string()))?;
    std::fs::create_dir_all(root.join("scenes"))
        .map_err(|error| CreateProjectError::Io(error.to_string()))?;
    for dir in ["images", "audio", "fonts"] {
        std::fs::create_dir_all(root.join("assets").join(dir))
            .map_err(|error| CreateProjectError::Io(error.to_string()))?;
    }

    let seed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos().to_string())
        .unwrap_or_else(|_| title.to_string());
    let project = Project {
        meta: ProjectMeta {
            format_version: FORMAT_VERSION,
            title: title.trim().to_string(),
            game_id: Some(vn_core::generate_game_id(title, seed.as_bytes())),
            start_scene: "start".into(),
            variables: Vec::new(),
            ui: None,
            assets: Default::default(),
        },
        characters: BTreeMap::<String, Character>::new(),
        scenes: BTreeMap::from([(
            "start".to_string(),
            Scene {
                id: "start".into(),
                title: vn_core::starter::starter_scene_title(lang).into(),
                graph_pos: GraphPos { x: 0.0, y: 0.0 },
                steps: Vec::new(),
                exit: Exit::End,
                enter_transition: None,
                exit_transition: None,
            },
        )]),
    };
    // The game's words start in the editor's language (QA D1).
    let theme = Some(vn_core::starter::starter_theme(
        lang,
        base_width,
        base_height,
    ));
    write_project(&root, &project, &theme, &None).map_err(CreateProjectError::Io)?;
    let assets = list_assets(&root).map_err(CreateProjectError::Io)?;
    let snapshot = snapshot(&root, project, theme, None, assets).map_err(CreateProjectError::Io)?;
    Ok((root, snapshot))
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let tmp = path.with_extension(format!(
        "{}.tmp",
        path.extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("tmp")
    ));
    std::fs::write(&tmp, bytes)
        .map_err(|error| format!("cannot write {}: {error}", tmp.display()))?;
    std::fs::rename(&tmp, path)
        .map_err(|error| format!("cannot replace {}: {error}", path.display()))?;
    Ok(())
}

/// Write the canonical project files and remove stale entity files/theme.
pub fn write_project(
    root: &Path,
    project: &Project,
    theme: &Option<Theme>,
    screens: &Option<Screens>,
) -> Result<SaveResult, String> {
    let files = project
        .to_files()
        .map_err(|error| format!("cannot serialise the project: {error}"))?;
    let mut written = Vec::new();
    for (relative, text) in &files {
        if vn_core::bundle::validate_entry_path(relative).is_err() {
            return Err(format!("refusing unsafe project path `{relative}`"));
        }
        write_atomic(&root.join(relative), text.as_bytes())?;
        written.push(relative.clone());
    }
    let mut removed = Vec::new();
    if let Some(theme) = theme {
        let text = theme
            .to_json()
            .map_err(|error| format!("cannot serialise theme.json: {error}"))?;
        write_atomic(&root.join("theme.json"), text.as_bytes())?;
        written.push("theme.json".into());
    } else {
        let path = root.join("theme.json");
        if path.is_file() {
            std::fs::remove_file(&path).map_err(|error| error.to_string())?;
            removed.push("theme.json".into());
        }
    }
    if let Some(screens) = screens {
        if !screens.is_empty() {
            if vn_core::bundle::validate_entry_path(SCREENS_FILE).is_err() {
                return Err(format!("refusing unsafe project path `{SCREENS_FILE}`"));
            }
            let text = screens
                .to_json()
                .map_err(|error| format!("cannot serialise screens.json: {error}"))?;
            write_atomic(&root.join(SCREENS_FILE), text.as_bytes())?;
            written.push(SCREENS_FILE.into());
        } else {
            let path = root.join(SCREENS_FILE);
            if path.is_file() {
                std::fs::remove_file(&path).map_err(|error| error.to_string())?;
                removed.push(SCREENS_FILE.into());
            }
        }
    } else {
        // The store has no screens content: remove only the owned screens file.
        let path = root.join(SCREENS_FILE);
        if path.is_file() {
            std::fs::remove_file(&path).map_err(|error| error.to_string())?;
            removed.push(SCREENS_FILE.into());
        }
    }

    // Only entity JSON files owned by the project are removed; assets and other
    // files are never touched.
    for dir in ["characters", "scenes"] {
        let path = root.join(dir);
        if !path.is_dir() {
            continue;
        }
        for entry in std::fs::read_dir(&path).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            let file = entry.path();
            if !file.is_file() || file.extension().and_then(|ext| ext.to_str()) != Some("json") {
                continue;
            }
            let Some(name) = file.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let relative = format!("{dir}/{name}");
            if !files.contains_key(&relative) {
                std::fs::remove_file(&file).map_err(|error| error.to_string())?;
                removed.push(relative);
            }
        }
    }
    removed.sort();
    Ok(SaveResult { written, removed })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("vn-editor-{name}-{}-{nanos}", std::process::id()))
    }

    #[test]
    fn create_writes_canonical_project_and_reopens() {
        let parent = temp_dir("create");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "My Novel", 1920, 1080, "en").unwrap();
        assert_eq!(snapshot.project.meta.title, "My Novel");
        assert_eq!(snapshot.project.meta.start_scene, "start");
        assert!(snapshot.project.meta.game_id.is_some());
        assert!(root.join("project.json").is_file());
        assert!(root.join("theme.json").is_file());

        let (project, theme, _screens, _assets) = read_project_dir(&root).unwrap();
        assert_eq!(project, snapshot.project);
        assert_eq!(theme.unwrap().screen.base_width, 1920);
        std::fs::remove_dir_all(&parent).ok();
    }

    #[test]
    fn save_removes_only_stale_entity_files_and_theme() {
        let parent = temp_dir("save");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "Save Test", 1280, 720, "en").unwrap();
        std::fs::write(root.join("characters/old.json"), b"{}").unwrap();
        std::fs::write(root.join("assets/keep.txt"), b"keep").unwrap();
        assert!(root.join("theme.json").is_file());

        let mut project = snapshot.project.clone();
        project.scenes.insert(
            "start".into(),
            Scene {
                id: "start".into(),
                title: "Start".into(),
                graph_pos: GraphPos { x: 0.0, y: 0.0 },
                steps: Vec::new(),
                exit: Exit::End,
                enter_transition: None,
                exit_transition: None,
            },
        );
        let result = write_project(&root, &project, &None, &None).unwrap();
        assert!(result.written.contains(&"scenes/start.json".to_string()));
        assert!(result.removed.contains(&"characters/old.json".to_string()));
        assert!(result.removed.contains(&"theme.json".to_string()));
        assert!(root.join("assets/keep.txt").is_file());
        std::fs::remove_dir_all(&parent).ok();
    }

    #[test]
    fn a_sound_is_listed_with_its_length_and_a_broken_one_without() {
        let root = temp_dir("sound-length");
        let audio = root.join("assets/audio");
        std::fs::create_dir_all(&audio).unwrap();
        // 100 bytes a second: 25 seconds, then 1.
        let wav = |seconds: u32| {
            let mut out = b"RIFF\0\0\0\0WAVEfmt ".to_vec();
            out.extend(16u32.to_le_bytes());
            out.extend([1, 0, 1, 0]);
            out.extend(100u32.to_le_bytes());
            out.extend(100u32.to_le_bytes());
            out.extend([1, 0, 8, 0]);
            out.extend(b"data");
            out.extend((seconds * 100).to_le_bytes());
            out.resize(out.len() + seconds as usize * 100, 0);
            out
        };
        std::fs::write(audio.join("long.wav"), wav(25)).unwrap();
        std::fs::write(audio.join("odd.ogg"), b"not a sound").unwrap();
        let lengths = || -> Vec<_> {
            let list = list_assets(&root).unwrap();
            list.into_iter().map(|a| (a.path, a.length_ms)).collect()
        };
        let odd = ("assets/audio/odd.ogg".to_string(), None);
        let long = "assets/audio/long.wav".to_string();
        assert_eq!(lengths(), [(long.clone(), Some(25_000)), odd.clone()]);
        // Another file under the same name is read again.
        std::fs::write(audio.join("long.wav"), wav(1)).unwrap();
        assert_eq!(lengths(), [(long, Some(1_000)), odd]);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_project_made_in_russian_starts_with_russian_game_words() {
        let parent = temp_dir("create-ru");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "Моя новелла", 1280, 720, "ru").unwrap();
        assert_eq!(snapshot.project.scenes["start"].title, "Начало");
        let (_project, theme, _screens, _assets) = read_project_dir(&root).unwrap();
        let theme = theme.unwrap();
        assert_eq!(theme.strings.menu.new_game, "Новая игра");
        assert_eq!(theme.strings.headings.the_end, "Конец");
        assert_eq!(theme.strings.title.subtitle, "");
        assert_eq!(theme.screen.base_width, 1280);
        // The empty subtitle is written explicitly (the vn-core default is
        // "VN-Maker"), and stays empty after a save and a reopen.
        let text = std::fs::read_to_string(root.join("theme.json")).unwrap();
        assert!(text.contains(r#""subtitle": """#), "{text}");
        write_project(&root, &snapshot.project, &Some(theme.clone()), &None).unwrap();
        let (_, reopened, _, _) = read_project_dir(&root).unwrap();
        assert_eq!(reopened.unwrap().strings.title.subtitle, "");

        let (root_en, snapshot_en) = create_project(&parent, "My Novel", 1280, 720, "en").unwrap();
        assert_eq!(snapshot_en.project.scenes["start"].title, "Start");
        let (_, theme_en, _, _) = read_project_dir(&root_en).unwrap();
        assert_eq!(theme_en.unwrap().strings.menu.new_game, "New Game");
        std::fs::remove_dir_all(&parent).ok();
    }

    fn has_licence_warning(report: &ValidationReport) -> bool {
        report
            .issues
            .iter()
            .any(|issue| issue.kind == vn_core::IssueKind::AssetMissingLicence)
    }

    #[test]
    fn credits_text_in_project_keeps_used_files_without_a_licence_quiet() {
        let count = |report: &ValidationReport, kind: vn_core::IssueKind| {
            report
                .issues
                .iter()
                .filter(|issue| issue.kind == kind)
                .count()
        };
        let parent = temp_dir("credits-licence");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "Credits", 1280, 720, "en").unwrap();
        // A fresh project: no warning about empty scenes or licences.
        let fresh = validate_project(&root, &snapshot.project, &None, None).unwrap();
        assert_eq!(count(&fresh, vn_core::IssueKind::EmptyScene), 0);
        assert_eq!(count(&fresh, vn_core::IssueKind::AssetMissingLicence), 0);
        std::fs::create_dir_all(root.join("assets/images")).unwrap();
        std::fs::write(root.join("assets/images/bg.png"), b"png").unwrap();
        let mut project = snapshot.project.clone();
        let start = project.meta.start_scene.clone();
        project.scenes.get_mut(&start).unwrap().steps.push(
            serde_json::from_str(
                r#"{"type":"background","id":"bg","asset":"assets/images/bg.png"}"#,
            )
            .unwrap(),
        );
        // No credits text: one warning that names the file, not two.
        let none = validate_project(&root, &project, &None, None).unwrap();
        assert_eq!(count(&none, vn_core::IssueKind::AssetMissingLicence), 1);
        assert_eq!(count(&none, vn_core::IssueKind::MissingCredits), 0);
        // Text typed in Project → Credits and licences: no warning.
        let typed = CreditsText {
            file: "CREDITS.md".into(),
            text: "bg.png — me\n".into(),
        };
        let live =
            validate_project_with_credits(&root, &project, &None, None, Some(&typed)).unwrap();
        assert_eq!(count(&live, vn_core::IssueKind::AssetMissingLicence), 0);
        // The text cleared again: the warning is back.
        let cleared = CreditsText {
            file: "CREDITS.md".into(),
            text: "  ".into(),
        };
        let back =
            validate_project_with_credits(&root, &project, &None, None, Some(&cleared)).unwrap();
        assert_eq!(count(&back, vn_core::IssueKind::AssetMissingLicence), 1);
    }

    #[test]
    fn credits_text_is_read_written_and_counts_live_for_the_licence_warning() {
        let parent = temp_dir("credits");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "Credits", 1280, 720, "en").unwrap();
        std::fs::create_dir_all(root.join("assets/images")).unwrap();
        std::fs::write(root.join("assets/images/bg.png"), b"png").unwrap();
        // No file yet: an empty CREDITS.md text, and the warning stays.
        let empty = read_credits(&root);
        assert_eq!(
            empty,
            CreditsText {
                file: "CREDITS.md".into(),
                text: String::new()
            }
        );
        // The story shows bg.png, so it needs a credit.
        let mut project = snapshot.project.clone();
        let start = project.meta.start_scene.clone();
        project.scenes.get_mut(&start).unwrap().steps.push(
            serde_json::from_str(
                r#"{"type":"background","id":"bg","asset":"assets/images/bg.png"}"#,
            )
            .unwrap(),
        );
        let project = &project;
        assert!(has_licence_warning(
            &validate_project(&root, project, &None, None).unwrap()
        ));
        // Live text clears the warning before any save.
        let typed = CreditsText {
            file: "CREDITS.md".into(),
            text: "bg.png — me, CC0\n".into(),
        };
        let live =
            validate_project_with_credits(&root, project, &None, None, Some(&typed)).unwrap();
        assert!(!has_licence_warning(&live));
        // A blank text writes nothing.
        let mut result = SaveResult::default();
        write_credits(
            &root,
            &CreditsText {
                file: "CREDITS.md".into(),
                text: "  \n".into(),
            },
            &mut result,
        )
        .unwrap();
        assert!(!root.join("CREDITS.md").exists());
        assert!(result.written.is_empty() && result.removed.is_empty());
        // Text writes the file; reading it back gives the same text.
        write_credits(&root, &typed, &mut result).unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("CREDITS.md")).unwrap(),
            typed.text
        );
        assert_eq!(read_credits(&root), typed);
        // A live cleared field brings the warning back even with the file on disk.
        let cleared = CreditsText {
            file: "CREDITS.md".into(),
            text: String::new(),
        };
        assert!(has_licence_warning(
            &validate_project_with_credits(&root, project, &None, None, Some(&cleared)).unwrap()
        ));
        // Saving the cleared field removes the file.
        let mut result = SaveResult::default();
        write_credits(&root, &cleared, &mut result).unwrap();
        assert_eq!(result.removed, vec!["CREDITS.md".to_string()]);
        assert!(!root.join("CREDITS.md").exists());
        // Only ASSETS.md: that file is edited, no second file is created.
        std::fs::write(root.join("ASSETS.md"), "old\n").unwrap();
        let assets_md = read_credits(&root);
        assert_eq!(assets_md.file, "ASSETS.md");
        let mut result = SaveResult::default();
        write_credits(
            &root,
            &CreditsText {
                file: "ASSETS.md".into(),
                text: "old\nnew\n".into(),
            },
            &mut result,
        )
        .unwrap();
        assert!(!root.join("CREDITS.md").exists());
        assert_eq!(
            std::fs::read_to_string(root.join("ASSETS.md")).unwrap(),
            "old\nnew\n"
        );
        // Other names are refused.
        let bad = CreditsText {
            file: "../x.md".into(),
            text: "x".into(),
        };
        assert!(write_credits(&root, &bad, &mut SaveResult::default()).is_err());
        std::fs::remove_dir_all(&parent).ok();
    }

    #[test]
    fn unsafe_asset_paths_are_rejected_by_the_shared_validator() {
        assert!(vn_core::bundle::validate_entry_path("assets/../secret.png").is_err());
        assert!(vn_core::bundle::validate_entry_path("/abs.png").is_err());
        assert!(vn_core::bundle::validate_entry_path("assets/images/a.png").is_ok());
    }

    #[test]
    fn demo_project_opens_with_no_issues_and_correct_asset_paths() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join("examples/demo");
        let (project, theme, screens, assets) = read_project_dir(&root).unwrap();
        assert!(screens.is_some(), "demo has screens.json");
        let snapshot = snapshot(&root, project, theme, screens, assets).unwrap();
        assert!(snapshot.issues.is_empty(), "{:?}", snapshot.issues);
        assert!(snapshot
            .assets
            .iter()
            .any(|asset| asset.path.starts_with("assets/images/")));
        assert!(snapshot
            .assets
            .iter()
            .any(|asset| asset.path.starts_with("assets/audio/")));
        assert!(
            snapshot
                .assets
                .iter()
                .all(|asset| !asset.path.starts_with("assets/assets/")),
            "asset paths must not be doubled"
        );
    }

    #[test]
    fn folder_name_keeps_the_title_in_any_script() {
        assert_eq!(slug("My Novel"), "my_novel");
        assert_eq!(slug("Моя новелла!"), "моя_новелла");
        assert_eq!(slug("  Ёлка 2 "), "ёлка_2");
        assert_eq!(slug("!!!"), "game");
        assert_eq!(slug("CON"), "con_game");
        assert_eq!(slug(&"я".repeat(60)).chars().count(), 48);
    }

    #[test]
    fn new_projects_go_to_documents_then_home() {
        let docs = PathBuf::from("docs");
        let home = PathBuf::from("home");
        assert_eq!(
            projects_dir(Some(docs.clone()), Some(home.clone())),
            docs.join("VN-Maker")
        );
        assert_eq!(
            projects_dir(None, Some(home.clone())),
            home.join("VN-Maker")
        );
        assert_eq!(
            projects_dir(Some(PathBuf::new()), Some(home.clone())),
            home.join("VN-Maker")
        );
        assert_eq!(
            projects_dir(None, None),
            std::env::temp_dir().join("VN-Maker")
        );
    }

    #[test]
    fn the_default_folder_is_made_but_a_far_missing_one_is_refused() {
        let base = temp_dir("default-parent");
        std::fs::create_dir_all(&base).unwrap();
        let (root, _) =
            create_project(&base.join("VN-Maker"), "Моя новелла", 1280, 720, "en").unwrap();
        assert!(root.ends_with("VN-Maker/моя_новелла"), "{}", root.display());
        assert!(root.join("project.json").is_file());
        let far = base.join("missing").join("VN-Maker");
        assert!(matches!(
            create_project(&far, "Far", 1280, 720, "en"),
            Err(CreateProjectError::ParentMissing(_))
        ));
        std::fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn existing_folder_is_refused() {
        let parent = temp_dir("exists");
        std::fs::create_dir_all(parent.join("taken")).unwrap();
        let error = create_project(&parent, "Taken", 1280, 720, "en").unwrap_err();
        assert_eq!(
            error,
            CreateProjectError::AlreadyExists(format!(
                "`{}` already exists; choose another title or folder.",
                std::fs::canonicalize(&parent)
                    .unwrap_or(parent.clone())
                    .join("taken")
                    .display()
            ))
        );
        assert!(error.to_string().contains("already exists"), "{error}");
        assert_eq!(error.to_app_error().code, "project.create.exists");
        assert_eq!(
            create_project(&parent, "  ", 1280, 720, "en")
                .unwrap_err()
                .to_app_error()
                .code,
            "project.create.invalid_title"
        );
        std::fs::remove_dir_all(&parent).ok();
    }

    #[test]
    fn demo_screens_load_and_save_without_changes_byte_identical() {
        let demo = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join("examples/demo");
        let original = std::fs::read_to_string(demo.join("screens.json")).unwrap();
        let parsed = Screens::from_json(&original).unwrap();
        assert_eq!(
            parsed.to_json().unwrap(),
            original,
            "examples/demo/screens.json must be canonical"
        );
        let (project, theme, screens, assets) = read_project_dir(&demo).unwrap();
        assert_eq!(screens.as_ref(), Some(&parsed));
        let snapshot = snapshot(
            &demo,
            project.clone(),
            theme.clone(),
            screens.clone(),
            assets,
        )
        .unwrap();
        assert!(snapshot.issues.is_empty(), "{:?}", snapshot.issues);

        let parent = temp_dir("screens-roundtrip");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, _) = create_project(&parent, "Screens RT", 1280, 720, "en").unwrap();
        std::fs::write(root.join("screens.json"), &original).unwrap();
        let mut project = project;
        project.meta.title = "Screens RT".into();
        let result = write_project(&root, &project, &theme, &screens).unwrap();
        assert!(result.written.contains(&"screens.json".to_string()));
        assert_eq!(
            std::fs::read_to_string(root.join("screens.json")).unwrap(),
            original
        );
        std::fs::remove_dir_all(&parent).ok();
    }

    #[test]
    fn screens_absent_invalid_canonical_and_deleted_only_when_empty() {
        let parent = temp_dir("screens-files");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "Screens Files", 1280, 720, "en").unwrap();
        assert!(snapshot.screens.is_none());
        assert!(!root.join("screens.json").is_file());
        let (project, theme, screens, _) = read_project_dir(&root).unwrap();
        assert!(screens.is_none());
        write_project(&root, &project, &theme, &None).unwrap();
        assert!(!root.join("screens.json").is_file());

        // Invalid file is a plain error and leaves other files untouched.
        std::fs::write(root.join("assets/keep.txt"), b"keep").unwrap();
        std::fs::write(root.join("screens.json"), b"{ not json").unwrap();
        let error = read_project_dir(&root).unwrap_err();
        assert!(error.to_string().contains("screens.json"), "{error}");
        assert!(root.join("assets/keep.txt").is_file());
        assert!(root.join("project.json").is_file());

        // Editing the store and saving writes canonical JSON.
        let edited = Screens::from_json(
            r#"{"screens_version":1,"splash":[{"id":"intro","text":"Hello"}],"jukebox":{"tracks":[{"id":"theme","title":"Theme","asset":"assets/audio/theme.ogg"}]}}"#,
        )
        .unwrap();
        let result = write_project(&root, &project, &theme, &Some(edited.clone())).unwrap();
        assert!(result.written.contains(&"screens.json".to_string()));
        let saved = std::fs::read_to_string(root.join("screens.json")).unwrap();
        assert_eq!(saved, edited.to_json().unwrap());
        assert!(root.join("assets/keep.txt").is_file());
        let (_, _, loaded, _) = read_project_dir(&root).unwrap();
        assert_eq!(loaded, Some(edited));

        // Empty/None content deletes screens.json, never other files.
        let empty = Screens::default();
        let result = write_project(&root, &project, &theme, &Some(empty)).unwrap();
        assert!(result.removed.contains(&"screens.json".to_string()));
        assert!(!root.join("screens.json").is_file());
        assert!(root.join("assets/keep.txt").is_file());
        std::fs::write(root.join("screens.json"), b"{}").unwrap();
        write_project(&root, &project, &theme, &None).unwrap();
        assert!(!root.join("screens.json").is_file());
        assert!(root.join("assets/keep.txt").is_file());
        assert!(root.join("scenes/start.json").is_file());
        std::fs::remove_dir_all(&parent).ok();
    }

    #[test]
    fn nested_animation_sidecar_is_read_recursively() {
        let parent = temp_dir("nested-anim");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "Nested Anim", 1280, 720, "en").unwrap();
        let sidecar = root.join("assets/images/sub/x.anim.json");
        std::fs::create_dir_all(sidecar.parent().unwrap()).unwrap();
        std::fs::write(
            &sidecar,
            r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/sub/x.webp"}}"#,
        )
        .unwrap();
        std::fs::write(root.join("assets/images/sub/x.webp"), b"stub").unwrap();
        let mut project = snapshot.project.clone();
        project
            .scenes
            .get_mut("start")
            .unwrap()
            .steps
            .push(vn_core::Step::Background {
                id: "bg".into(),
                asset: "assets/images/sub/x.anim.json".into(),
                transition: None,
            });
        let report = validate_project(&root, &project, &None, None).unwrap();
        assert!(
            !report
                .issues
                .iter()
                .any(|i| i.kind == vn_core::IssueKind::AnimationInvalid),
            "{:?}",
            report.issues
        );
        std::fs::remove_dir_all(&parent).ok();
    }
    #[test]
    fn corrupted_project_and_newer_version_map_to_plain_error_codes() {
        let parent = temp_dir("format-errors");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, _) = create_project(&parent, "Broken", 1280, 720, "en").unwrap();
        std::fs::write(root.join("project.json"), "{ not json").unwrap();
        let error = read_project_dir(&root).unwrap_err().to_app_error();
        assert_eq!(error.code, "format.parse");
        assert_eq!(
            error.target.as_deref(),
            Some(&vn_core::FixTarget::ProjectFolder)
        );
        assert!(error.details.unwrap_or_default().contains("project.json"));

        let future = vn_core::FORMAT_VERSION + 1;
        std::fs::write(
            root.join("project.json"),
            format!(
                r#"{{"format_version":{future},"title":"Future","start_scene":"start","variables":[]}}"#
            ),
        )
        .unwrap();
        let error = read_project_dir(&root).unwrap_err().to_app_error();
        assert_eq!(error.code, "format.unsupported_version");
        let found = future.to_string();
        assert_eq!(
            error.params.get("found").map(String::as_str),
            Some(found.as_str())
        );
        assert_eq!(
            error.target.as_deref(),
            Some(&vn_core::FixTarget::ProjectFolder)
        );
        std::fs::remove_dir_all(&parent).ok();
    }
}
