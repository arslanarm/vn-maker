//! Tauri commands. This is the only place with filesystem access.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::State;
use vn_core::theme::Theme;
use vn_core::Project;

use crate::project::{self, AssetEntry, ProjectSnapshot, SaveResult, ValidationReport};

#[derive(Default)]
pub struct AppState {
    active: Mutex<Option<ActiveProject>>,
}

struct ActiveProject {
    root: PathBuf,
    project: Project,
    theme: Option<Theme>,
}

#[derive(Clone, Debug, Serialize)]
pub struct CommandError {
    pub code: String,
    pub message: String,
}

impl CommandError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        CommandError {
            code: code.into(),
            message: message.into(),
        }
    }
}

impl From<String> for CommandError {
    fn from(message: String) -> Self {
        CommandError::new("internal", message)
    }
}

type CommandResult<T> = Result<T, CommandError>;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EditorInfo {
    pub version: String,
    pub data_dir: String,
    pub templates_dir: String,
    pub mock: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecentProject {
    pub path: String,
    pub title: String,
    pub last_opened: i64,
}

fn data_dir() -> PathBuf {
    if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
        if !xdg.is_empty() {
            return PathBuf::from(xdg).join("vn-maker-editor");
        }
    }
    if cfg!(target_os = "windows") {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            return PathBuf::from(appdata).join("vn-maker-editor");
        }
    }
    if cfg!(target_os = "macos") {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("vn-maker-editor");
        }
    }
    std::env::var_os("HOME")
        .map(|home| PathBuf::from(home).join(".local/share/vn-maker-editor"))
        .unwrap_or_else(|| std::env::temp_dir().join("vn-maker-editor"))
}

fn templates_dir() -> PathBuf {
    std::env::var_os("VN_EDITOR_TEMPLATES")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            std::env::current_dir()
                .unwrap_or_default()
                .join("dist/templates")
        })
}

fn now_seconds() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0)
}

fn recent_path() -> PathBuf {
    data_dir().join("recent.json")
}

pub fn read_recent() -> Vec<RecentProject> {
    std::fs::read_to_string(recent_path())
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn write_recent(entries: &[RecentProject]) -> Result<(), String> {
    let dir = data_dir();
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let text = serde_json::to_string_pretty(entries).map_err(|error| error.to_string())?;
    std::fs::write(recent_path(), text + "\n").map_err(|error| error.to_string())
}

fn remember(path: &Path, title: &str) {
    let mut entries = read_recent();
    let path = path.to_string_lossy().to_string();
    entries.retain(|entry| entry.path != path);
    entries.insert(
        0,
        RecentProject {
            path,
            title: title.to_string(),
            last_opened: now_seconds(),
        },
    );
    entries.truncate(10);
    let _ = write_recent(&entries);
}

fn active_root(state: &State<'_, AppState>) -> CommandResult<PathBuf> {
    state
        .active
        .lock()
        .unwrap()
        .as_ref()
        .map(|active| active.root.clone())
        .ok_or_else(|| CommandError::new("not_found", "Open or create a project first."))
}

#[tauri::command(rename_all = "snake_case")]
pub fn editor_info() -> EditorInfo {
    EditorInfo {
        version: vn_core::VERSION.to_string(),
        data_dir: data_dir().to_string_lossy().to_string(),
        templates_dir: templates_dir().to_string_lossy().to_string(),
        mock: false,
    }
}

#[tauri::command(rename_all = "snake_case")]
pub fn recent_projects() -> Vec<RecentProject> {
    read_recent()
}

#[tauri::command(rename_all = "snake_case")]
pub fn recent_remove(path: String) -> CommandResult<()> {
    let mut entries = read_recent();
    entries.retain(|entry| entry.path != path);
    write_recent(&entries).map_err(CommandError::from)
}

#[tauri::command(rename_all = "snake_case")]
pub fn project_create(
    state: State<'_, AppState>,
    parent_dir: String,
    title: String,
    base_width: u32,
    base_height: u32,
) -> CommandResult<ProjectSnapshot> {
    let (root, snapshot) =
        project::create_project(Path::new(&parent_dir), &title, base_width, base_height)
            .map_err(CommandError::from)?;
    let root = std::fs::canonicalize(&root)
        .map_err(|error| CommandError::new("io", format!("Cannot open the folder: {error}")))?;
    *state.active.lock().unwrap() = Some(ActiveProject {
        root: root.clone(),
        project: snapshot.project.clone(),
        theme: snapshot.theme.clone(),
    });
    remember(&root, &snapshot.project.meta.title);
    Ok(snapshot)
}

#[tauri::command(rename_all = "snake_case")]
pub fn project_open(state: State<'_, AppState>, path: String) -> CommandResult<ProjectSnapshot> {
    let root = std::fs::canonicalize(&path).map_err(|error| {
        CommandError::new("not_found", format!("Cannot open `{path}`: {error}"))
    })?;
    if !root.is_dir() {
        return Err(CommandError::new(
            "not_found",
            format!("`{path}` is not a project folder."),
        ));
    }
    let (project, theme, assets) = project::read_project_dir(&root).map_err(CommandError::from)?;
    let snapshot = project::snapshot(&root, project.clone(), theme.clone(), assets)
        .map_err(CommandError::from)?;
    *state.active.lock().unwrap() = Some(ActiveProject {
        root: root.clone(),
        project,
        theme,
    });
    remember(&root, &snapshot.project.meta.title);
    Ok(snapshot)
}

#[tauri::command(rename_all = "snake_case")]
pub fn project_save(
    state: State<'_, AppState>,
    project: Project,
    theme: Option<Theme>,
) -> CommandResult<SaveResult> {
    let root = active_root(&state)?;
    let result = project::write_project(&root, &project, &theme).map_err(CommandError::from)?;
    let mut active = state.active.lock().unwrap();
    if let Some(active) = active.as_mut() {
        active.project = project;
        active.theme = theme;
    }
    remember(&root, &result_title(&root));
    Ok(result)
}

fn result_title(root: &Path) -> String {
    project::read_project_dir(root)
        .map(|(project, _, _)| project.meta.title)
        .unwrap_or_else(|_| "VN-Maker".into())
}

#[tauri::command(rename_all = "snake_case")]
pub fn project_reveal(state: State<'_, AppState>) -> CommandResult<()> {
    let root = active_root(&state)?;
    #[cfg(target_os = "windows")]
    let mut command = std::process::Command::new("explorer");
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let mut command = std::process::Command::new("xdg-open");
    command
        .arg(&root)
        .spawn()
        .map(|_| ())
        .map_err(|error| CommandError::new("io", format!("Cannot open the folder: {error}")))
}

#[tauri::command(rename_all = "snake_case")]
pub fn assets_list(state: State<'_, AppState>) -> CommandResult<Vec<AssetEntry>> {
    let root = active_root(&state)?;
    project::list_assets(&root).map_err(CommandError::from)
}

#[tauri::command(rename_all = "snake_case")]
pub fn validate_project(
    state: State<'_, AppState>,
    project: Project,
    theme: Option<Theme>,
) -> CommandResult<ValidationReport> {
    let root = active_root(&state)?;
    project::validate_project(&root, &project, &theme).map_err(CommandError::from)
}

#[tauri::command(rename_all = "snake_case")]
pub fn dialog_pick_folder(app: tauri::AppHandle, title: String) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    app.dialog()
        .file()
        .set_title(title)
        .blocking_pick_folder()
        .and_then(|path| path.into_path().ok())
        .map(|path| path.to_string_lossy().to_string())
}

#[tauri::command(rename_all = "snake_case")]
pub fn dialog_pick_import_files(app: tauri::AppHandle, kind: String) -> Vec<String> {
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = app.dialog().file().set_title(format!("Import {kind}s"));
    dialog = match kind.as_str() {
        "image" => dialog.add_filter("Images", &["png", "jpg", "jpeg", "webp"]),
        "audio" => dialog.add_filter("Audio", &["ogg", "mp3", "wav"]),
        "font" => dialog.add_filter("Fonts", &["ttf", "otf"]),
        _ => dialog,
    };
    dialog
        .blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|path| path.into_path().ok())
        .map(|path| path.to_string_lossy().to_string())
        .collect()
}

#[tauri::command(rename_all = "snake_case")]
pub fn dialog_pick_save_folder(app: tauri::AppHandle, title: String) -> Option<String> {
    dialog_pick_folder(app, title)
}
