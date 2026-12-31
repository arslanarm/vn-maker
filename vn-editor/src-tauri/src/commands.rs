//! Tauri commands. This is the only place with filesystem access.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State};
use vn_core::error::{AppError, FormatError};
use vn_core::screens::Screens;
use vn_core::theme::Theme;
use vn_core::{FixTarget, Project};

use crate::assets::{self, AssetSource, DeleteReport, ImportReport, RenameReport};
use crate::export::{self, ExportReportDto, FontStatus, TargetInfo};
use crate::project::{self, AssetEntry, ProjectSnapshot, SaveResult, ValidationReport};
use crate::recovery::{
    self, RecoveryError, RecoveryReadResult, RecoveryWriteInput, RecoveryWriteResult,
};

#[derive(Clone, Debug, Serialize)]
pub struct AudioSupportDto {
    pub available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Whether WebKitGTK can build an audio pipeline on this Linux system. The UI
/// must ask before creating any media element (missing GStreamer sinks can crash
/// the web process, not just fail playback).
#[tauri::command(rename_all = "snake_case")]
pub fn audio_preview_support() -> AudioSupportDto {
    let support = crate::audio_probe::audio_support();
    AudioSupportDto {
        available: support.available,
        reason: support.reason,
    }
}

pub struct AppState {
    active: Mutex<Option<ActiveProject>>,
    exporting: Mutex<()>,
    last_export: Mutex<Option<PathBuf>>,
    building_templates: Mutex<()>,
    pub(crate) editor_instance_id: String,
}

impl Default for AppState {
    fn default() -> Self {
        AppState {
            active: Mutex::new(None),
            exporting: Mutex::new(()),
            last_export: Mutex::new(None),
            building_templates: Mutex::new(()),
            editor_instance_id: recovery::new_editor_instance_id(),
        }
    }
}

struct ActiveProject {
    root: PathBuf,
    project: Project,
    theme: Option<Theme>,
    screens: Option<Screens>,
    disk_hash: String,
}

impl AppState {
    pub fn active_project_root(&self) -> Option<PathBuf> {
        self.active
            .lock()
            .unwrap()
            .as_ref()
            .map(|active| active.root.clone())
    }

    fn recovery_context(&self) -> CommandResult<(PathBuf, String, String)> {
        let active = self.active.lock().unwrap();
        let active = active.as_ref().ok_or_else(|| {
            CommandError::from(
                AppError::new("project.open_first", "Open or create a project first.")
                    .with_target(FixTarget::none("global")),
            )
        })?;
        Ok((
            active.root.clone(),
            active.disk_hash.clone(),
            self.editor_instance_id.clone(),
        ))
    }

    fn read_recovery(&self, data_dir: &Path) -> CommandResult<Option<RecoveryReadResult>> {
        let (root, disk_hash, instance_id) = self.recovery_context()?;
        Ok(recovery::read_recovery(
            data_dir,
            &root,
            &disk_hash,
            &instance_id,
        ))
    }

    fn write_recovery(
        &self,
        data_dir: &Path,
        project: &Project,
        theme: Option<&Theme>,
        screens: Option<&Screens>,
        credits: Option<&project::CreditsText>,
        saved_at_ms: u64,
    ) -> CommandResult<RecoveryWriteResult> {
        let (root, disk_hash, instance_id) = self.recovery_context()?;
        recovery::write_recovery(RecoveryWriteInput {
            data_dir,
            project_root: &root,
            project,
            theme,
            screens,
            credits,
            base_hash: &disk_hash,
            editor_instance_id: &instance_id,
            pid: Some(std::process::id()),
            saved_at_ms,
        })
        .map_err(recovery_error)
    }

    /// Of the open project, or of `left`, which was open a moment ago.
    fn clear_recovery(&self, data_dir: &Path, left: Option<PathBuf>) -> CommandResult<()> {
        let root = match left {
            Some(root) => canonical_project_root(root)?,
            None => active_root_from(&self.active)?,
        };
        recovery::clear_recovery(data_dir, &root, &self.editor_instance_id).map_err(|raw| {
            CommandError::from(
                AppError::new("recovery.clear_failed", raw.clone())
                    .with_target(FixTarget::none("global"))
                    .with_details(raw),
            )
        })
    }

    fn set_recovery_aside(&self, data_dir: &Path) -> CommandResult<()> {
        let root = active_root_from(&self.active)?;
        recovery::set_recovery_aside(data_dir, &root, &self.editor_instance_id)
            .map_err(|raw| recovery_error(RecoveryError::Io(raw)))
    }

    fn save_project(
        &self,
        data_dir: &Path,
        project: Project,
        theme: Option<Theme>,
        screens: Option<Screens>,
        credits: Option<project::CreditsText>,
    ) -> CommandResult<SaveResult> {
        let root = active_root_from(&self.active)?;
        let title = project.meta.title.clone();
        let mut result = project::write_project(&root, &project, &theme, &screens)
            .map_err(|raw| CommandError::from(io_app_error("io.save", raw)))?;
        if let Some(credits) = credits.as_ref() {
            project::write_credits(&root, credits, &mut result)
                .map_err(|raw| CommandError::from(io_app_error("io.save", raw)))?;
        }
        let disk_hash = recovery::snapshot_hash(&project, theme.as_ref(), screens.as_ref())
            .map_err(|raw| CommandError::from(io_app_error("io.save", raw)))?;
        let mut active = self.active.lock().unwrap();
        if let Some(active) = active.as_mut() {
            active.project = project;
            active.theme = theme;
            active.screens = screens;
            active.disk_hash = disk_hash;
        }
        drop(active);
        let _ = recovery::clear_recovery(data_dir, &root, &self.editor_instance_id);
        remember(&root, &title);
        Ok(result)
    }
}

fn io_app_error(code: &str, raw: impl Into<String>) -> AppError {
    let raw = raw.into();
    AppError::new(code, raw.clone())
        .with_target(FixTarget::ProjectFolder)
        .with_details(raw)
}

fn recovery_error(error: RecoveryError) -> CommandError {
    CommandError::from(error.to_app_error())
}

fn structured_command_error(
    code: &str,
    raw: impl Into<String>,
    target: Option<FixTarget>,
) -> CommandError {
    let raw = raw.into();
    let mut app = AppError::new(code, raw.clone()).with_details(raw);
    if let Some(target) = target {
        app = app.with_target(target);
    }
    CommandError::from(app)
}

fn template_build_action() -> &'static str {
    if cfg!(debug_assertions) {
        "build_templates"
    } else {
        "reinstall"
    }
}

fn begin_export<'a>(slot: &'a std::sync::Mutex<()>) -> CommandResult<ExportGuard<'a>> {
    let guard = slot.try_lock().map_err(|_| {
        structured_command_error(
            "export.busy",
            "An export is already running.",
            Some(FixTarget::none("global")),
        )
    })?;
    Ok(ExportGuard(guard))
}

fn reveal_target_path(last_export: Option<PathBuf>) -> CommandResult<PathBuf> {
    let Some(path) = last_export else {
        return Err(structured_command_error(
            "export.none_yet",
            "No export has run yet.",
            Some(FixTarget::none("global")),
        ));
    };
    let target = std::fs::canonicalize(&path).map_err(|error| {
        structured_command_error(
            "export.output_missing",
            format!("Cannot open `{}`: {error}", path.display()),
            Some(FixTarget::none("global")),
        )
    })?;
    if target.is_dir() {
        Ok(target)
    } else {
        target.parent().map(Path::to_path_buf).ok_or_else(|| {
            structured_command_error(
                "export.no_parent",
                "The export has no parent folder.",
                Some(FixTarget::none("global")),
            )
        })
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct CommandError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub params: std::collections::BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<Box<FixTarget>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

impl From<AppError> for CommandError {
    fn from(error: AppError) -> Self {
        CommandError {
            code: error.code,
            message: error
                .details
                .clone()
                .unwrap_or_else(|| error.message.clone()),
            params: error.params,
            target: error.target,
            details: error.details,
        }
    }
}

impl From<FormatError> for CommandError {
    fn from(error: FormatError) -> Self {
        CommandError::from(error.to_app_error())
    }
}

impl From<String> for CommandError {
    fn from(message: String) -> Self {
        CommandError::from(
            AppError::new("app.unknown", message.clone())
                .with_target(FixTarget::none("global"))
                .with_details(message),
        )
    }
}

type CommandResult<T> = Result<T, CommandError>;

#[derive(Clone, Debug, Serialize)]
pub struct ExportProgress {
    pub run_id: String,
    pub message: String,
}

struct ExportGuard<'a>(#[allow(dead_code)] std::sync::MutexGuard<'a, ()>);

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EditorInfo {
    pub version: String,
    pub data_dir: String,
    pub templates_dir: String,
    pub mock: bool,
    /// True only in a source checkout debug build: the UI may offer "Build templates".
    pub can_build_templates: bool,
    /// The system's language (`ru_RU.UTF-8`), when the system says it in the
    /// environment: Linux webviews don't pass it on to `navigator.language` (QA D5).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os_locale: Option<String>,
}

/// The language in the usual POSIX order: `LC_ALL`, then `LC_MESSAGES`, then
/// `LANG`. `C` and `POSIX` say nothing about a language.
pub fn locale_from_env(get: impl Fn(&str) -> Option<String>) -> Option<String> {
    ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .filter_map(|name| get(name))
        .map(|value| value.trim().to_string())
        .find(|value| !value.is_empty())
        .filter(|value| {
            let base = value.split(['.', '@']).next().unwrap_or_default();
            base != "C" && base != "POSIX"
        })
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct RecentProject {
    pub path: String,
    pub title: String,
    pub last_opened: i64,
}

pub(crate) fn data_dir() -> PathBuf {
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

/// Search result path; `None` when templates are missing (export/preview use
/// `templates::for_app_or_error` to list every checked location).
pub fn templates_dir(app: &tauri::AppHandle) -> PathBuf {
    let result = crate::templates::for_app(app);
    result
        .path
        .or_else(|| result.checked.first().cloned())
        .unwrap_or_default()
}

pub(crate) fn repo_root() -> Option<PathBuf> {
    let cwd = std::env::current_dir().ok()?;
    for candidate in [cwd.clone(), cwd.join("..")] {
        if candidate.join("scripts/build-player.sh").is_file() {
            return Some(candidate);
        }
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    manifest
        .join("scripts/build-player.sh")
        .is_file()
        .then_some(manifest)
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

fn active_project(state: &State<'_, AppState>) -> CommandResult<(PathBuf, Project)> {
    state
        .active
        .lock()
        .unwrap()
        .as_ref()
        .map(|active| (active.root.clone(), active.project.clone()))
        .ok_or_else(|| {
            CommandError::from(
                AppError::new("project.open_first", "Open or create a project first.")
                    .with_target(FixTarget::none("global")),
            )
        })
}

fn active_root(state: &State<'_, AppState>) -> CommandResult<PathBuf> {
    active_root_from(&state.active)
}

fn active_root_from(active: &Mutex<Option<ActiveProject>>) -> CommandResult<PathBuf> {
    active
        .lock()
        .unwrap()
        .as_ref()
        .map(|active| active.root.clone())
        .ok_or_else(|| {
            CommandError::from(
                AppError::new("project.open_first", "Open or create a project first.")
                    .with_target(FixTarget::none("global")),
            )
        })
}

#[tauri::command(rename_all = "snake_case")]
pub fn editor_info(app: tauri::AppHandle) -> EditorInfo {
    EditorInfo {
        version: vn_core::VERSION.to_string(),
        data_dir: data_dir().to_string_lossy().to_string(),
        templates_dir: templates_dir(&app).to_string_lossy().to_string(),
        mock: false,
        can_build_templates: cfg!(debug_assertions) && repo_root().is_some(),
        os_locale: locale_from_env(|name| std::env::var(name).ok()),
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

/// The folder a new project goes in unless the author picks another (QA M6).
#[tauri::command(rename_all = "snake_case")]
pub fn default_projects_dir(app: tauri::AppHandle) -> String {
    let path = app.path();
    let home = path.home_dir().ok();
    // Without an XDG Documents entry, an existing ~/Documents still counts.
    let documents = path.document_dir().ok().or_else(|| {
        home.as_ref()
            .map(|home| home.join("Documents"))
            .filter(|dir| dir.is_dir())
    });
    project::projects_dir(documents, home).display().to_string()
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn project_create(
    state: State<'_, AppState>,
    parent_dir: String,
    title: String,
    base_width: u32,
    base_height: u32,
    lang: Option<String>,
) -> CommandResult<ProjectSnapshot> {
    let lang = lang.unwrap_or_default();
    let (root, snapshot) = project::create_project(
        Path::new(&parent_dir),
        &title,
        base_width,
        base_height,
        &lang,
    )
    .map_err(|error| CommandError::from(error.to_app_error()))?;
    let root = std::fs::canonicalize(&root).map_err(|error| {
        CommandError::from(io_app_error(
            "io.open",
            format!("Cannot open `{}`: {error}", root.display()),
        ))
    })?;
    *state.active.lock().unwrap() = Some(ActiveProject {
        root: root.clone(),
        project: snapshot.project.clone(),
        theme: snapshot.theme.clone(),
        screens: snapshot.screens.clone(),
        disk_hash: snapshot.disk_hash.clone(),
    });
    remember(&root, &snapshot.project.meta.title);
    Ok(snapshot)
}

fn canonical_project_root(root: PathBuf) -> CommandResult<PathBuf> {
    let display = root.display().to_string();
    let root = std::fs::canonicalize(&root).map_err(|error| {
        CommandError::from(io_app_error(
            "io.open",
            format!("Cannot open `{display}`: {error}"),
        ))
    })?;
    if !root.is_dir() {
        return Err(CommandError::from(io_app_error(
            "io.open",
            format!("`{display}` is not a project folder."),
        )));
    }
    Ok(root)
}

fn open_project_root_with_path(
    state: &State<'_, AppState>,
    root: PathBuf,
) -> CommandResult<(PathBuf, ProjectSnapshot)> {
    let root = canonical_project_root(root)?;
    let (project, theme, screens, assets) =
        project::read_project_dir(&root).map_err(CommandError::from)?;
    let snapshot = project::snapshot(&root, project.clone(), theme.clone(), screens, assets)
        .map_err(|raw| CommandError::from(io_app_error("io.read", raw)))?;
    *state.active.lock().unwrap() = Some(ActiveProject {
        root: root.clone(),
        project,
        theme,
        screens: snapshot.screens.clone(),
        disk_hash: snapshot.disk_hash.clone(),
    });
    remember(&root, &snapshot.project.meta.title);
    Ok((root, snapshot))
}

fn open_project_root(state: &State<'_, AppState>, root: PathBuf) -> CommandResult<ProjectSnapshot> {
    open_project_root_with_path(state, root).map(|(_, snapshot)| snapshot)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn project_open(state: State<'_, AppState>, path: String) -> CommandResult<ProjectSnapshot> {
    open_project_root(&state, PathBuf::from(path))
}

/// The artist went back to the start screen.
#[tauri::command(async, rename_all = "snake_case")]
pub fn project_close(state: State<'_, AppState>) {
    *state.active.lock().unwrap() = None;
    *state.last_export.lock().unwrap() = None;
}

/// The "Play from here" window shows a project that is not open any more.
#[tauri::command(async, rename_all = "snake_case")]
pub fn preview_close(app: tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("preview") {
        let _ = window.close();
    }
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn project_save(
    state: State<'_, AppState>,
    project: Project,
    theme: Option<Theme>,
    screens: Option<Screens>,
    credits: Option<project::CreditsText>,
) -> CommandResult<SaveResult> {
    state.save_project(&data_dir(), project, theme, screens, credits)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn project_reveal(state: State<'_, AppState>) -> CommandResult<()> {
    let root = active_root(&state)?;
    #[cfg(target_os = "windows")]
    let mut command = std::process::Command::new("explorer");
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let mut command = crate::page_crash::outside_command("xdg-open");
    command.arg(&root).spawn().map(|_| ()).map_err(|error| {
        CommandError::from(io_app_error(
            "io.reveal",
            format!("Cannot open the folder: {error}"),
        ))
    })
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn recovery_read(state: State<'_, AppState>) -> CommandResult<Option<RecoveryReadResult>> {
    state.read_recovery(&data_dir())
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn recovery_write(
    state: State<'_, AppState>,
    project: Project,
    theme: Option<Theme>,
    screens: Option<Screens>,
    credits: Option<project::CreditsText>,
) -> CommandResult<RecoveryWriteResult> {
    state.write_recovery(
        &data_dir(),
        &project,
        theme.as_ref(),
        screens.as_ref(),
        credits.as_ref(),
        recovery::now_ms(),
    )
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn recovery_clear(state: State<'_, AppState>, path: Option<String>) -> CommandResult<()> {
    state.clear_recovery(&data_dir(), path.map(PathBuf::from))
}

/// The saved version is opened instead of the copy, which is kept.
#[tauri::command(async, rename_all = "snake_case")]
pub fn recovery_set_aside(state: State<'_, AppState>) -> CommandResult<()> {
    state.set_recovery_aside(&data_dir())
}

/// A copy set aside is declined, or restored and saved.
#[tauri::command(async, rename_all = "snake_case")]
pub fn recovery_drop_aside(state: State<'_, AppState>, aside: u64) -> CommandResult<()> {
    recovery::drop_aside(&data_dir(), &active_root(&state)?, aside)
        .map_err(|raw| recovery_error(RecoveryError::Io(raw)))
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn assets_list(state: State<'_, AppState>) -> CommandResult<Vec<AssetEntry>> {
    let root = active_root(&state)?;
    project::list_assets(&root).map_err(|raw| CommandError::from(io_app_error("io.read", raw)))
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn assets_import(
    state: State<'_, AppState>,
    kind: String,
    sources: Vec<AssetSource>,
) -> CommandResult<ImportReport> {
    let (root, _) = active_project(&state)?;
    assets::import(&root, &kind, &sources).map_err(CommandError::from)
}

/// A font of the project for the font menu: its letters and its look. As raw
/// bytes, not JSON; the page's security policy lets it read no asset address.
#[tauri::command(async, rename_all = "snake_case")]
pub fn font_file(state: State<'_, AppState>, asset: String) -> CommandResult<tauri::ipc::Response> {
    let (root, _) = active_project(&state)?;
    assets::project_font(&root, &asset)
        .map(tauri::ipc::Response::new)
        .map_err(CommandError::from)
}

/// Whether a picked file can be the game's font, and the licence next to it.
#[tauri::command(async, rename_all = "snake_case")]
pub fn font_check(font: AssetSource) -> CommandResult<assets::PickedFont> {
    assets::check_picked_font(&font).map_err(CommandError::from)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn font_add(
    state: State<'_, AppState>,
    font: AssetSource,
    licence: AssetSource,
) -> CommandResult<assets::AddedFont> {
    let (root, _) = active_project(&state)?;
    assets::add_font(&root, &font, &licence).map_err(CommandError::from)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn animation_import(
    state: State<'_, AppState>,
    request: crate::assets::AnimationImportRequest,
) -> CommandResult<crate::assets::AnimationImportResult> {
    let (root, _) = active_project(&state)?;
    crate::assets::import_animation(&root, &request).map_err(CommandError::from)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn animation_info(
    state: State<'_, AppState>,
    asset: String,
) -> CommandResult<crate::assets::AnimationInfo> {
    let (root, _) = active_project(&state)?;
    crate::assets::animation_info(&root, &asset).map_err(CommandError::from)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn animation_frame(
    state: State<'_, AppState>,
    asset: String,
    frame: Option<u32>,
) -> CommandResult<Vec<u8>> {
    let (root, _) = active_project(&state)?;
    crate::assets::animation_frame_png(&root, &asset, frame).map_err(CommandError::from)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn assets_delete(
    state: State<'_, AppState>,
    asset: String,
    force: bool,
) -> CommandResult<DeleteReport> {
    let (root, project) = active_project(&state)?;
    assets::delete(&root, &project, &asset, force).map_err(CommandError::from)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn assets_rename(
    state: State<'_, AppState>,
    asset: String,
    new_name: String,
) -> CommandResult<RenameReport> {
    let (root, project) = active_project(&state)?;
    assets::rename(&root, &project, &asset, &new_name).map_err(CommandError::from)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn asset_preview(state: State<'_, AppState>, asset: String) -> CommandResult<Vec<u8>> {
    let (root, _) = active_project(&state)?;
    if !vn_core::bundle::validate_entry_path(&asset).is_ok() || !asset.starts_with("assets/") {
        let raw = format!("`{asset}` is not a safe asset path.");
        return Err(CommandError::from(
            AppError::new("asset.import.unsafe_path", raw.clone())
                .with_target(FixTarget::none("global"))
                .with_details(raw),
        ));
    }
    assets::preview(&root, &asset).map_err(CommandError::from)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn validate_project(
    state: State<'_, AppState>,
    project: Project,
    theme: Option<Theme>,
    screens: Option<Screens>,
    credits: Option<project::CreditsText>,
) -> CommandResult<ValidationReport> {
    let root = active_root(&state)?;
    project::validate_project_with_credits(
        &root,
        &project,
        &theme,
        screens.as_ref(),
        credits.as_ref(),
    )
    .map_err(|raw| CommandError::from(io_app_error("io.read", raw)))
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn dialog_pick_folder(app: tauri::AppHandle, title: String) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    app.dialog()
        .file()
        .set_title(title)
        .blocking_pick_folder()
        .and_then(|path| path.into_path().ok())
        .map(|path| path.to_string_lossy().to_string())
}

fn tutorial_error_code(error: &crate::tutorial::TutorialError, prefix: &str) -> String {
    let suffix = match error {
        crate::tutorial::TutorialError::MissingResource(_) => "missing_resource",
        crate::tutorial::TutorialError::Io(_) => "io",
        crate::tutorial::TutorialError::Validation(_) => "validation",
    };
    format!("{prefix}.{suffix}")
}

fn tutorial_command_error(error: crate::tutorial::TutorialError) -> CommandError {
    let code = tutorial_error_code(&error, "tutorial");
    let raw = error.message().to_string();
    structured_command_error(&code, raw, Some(FixTarget::none("global")))
}

fn example_command_error(error: crate::tutorial::TutorialError) -> CommandError {
    let code = tutorial_error_code(&error, "example");
    let raw = error.message().to_string();
    structured_command_error(&code, raw, Some(FixTarget::none("global")))
}

fn app_resource_dir(app: &tauri::AppHandle) -> PathBuf {
    app.path().resource_dir().unwrap_or_default()
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn tutorial_info(
    app: tauri::AppHandle,
    locale: Option<String>,
) -> crate::tutorial::TutorialInfo {
    let resource = app_resource_dir(&app);
    let repo = repo_root();
    crate::tutorial::tutorial_info(&data_dir(), &resource, repo.as_deref(), locale.as_deref())
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn tutorial_start(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    locale: Option<String>,
) -> CommandResult<ProjectSnapshot> {
    let resource = app_resource_dir(&app);
    let repo = repo_root();
    let root =
        crate::tutorial::tutorial_start(&data_dir(), &resource, repo.as_deref(), locale.as_deref())
            .map_err(tutorial_command_error)?;
    open_project_root(&state, root)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn tutorial_reset(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    locale: Option<String>,
) -> CommandResult<ProjectSnapshot> {
    let resource = app_resource_dir(&app);
    let repo = repo_root();
    let root =
        crate::tutorial::tutorial_reset(&data_dir(), &resource, repo.as_deref(), locale.as_deref())
            .map_err(tutorial_command_error)?;
    open_project_root(&state, root)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn tutorial_set_progress(
    completed: Vec<String>,
    style_floor: crate::tutorial::TutorialStyleFloor,
) -> CommandResult<()> {
    crate::tutorial::tutorial_set_progress(&data_dir(), completed, style_floor)
        .map_err(tutorial_command_error)
}

#[derive(Clone, Debug, Serialize)]
pub struct ExampleOpenResult {
    pub path: String,
    pub snapshot: ProjectSnapshot,
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn example_open(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> CommandResult<ExampleOpenResult> {
    let resource = app_resource_dir(&app);
    let repo = repo_root();
    let root = crate::tutorial::example_ensure(&data_dir(), &resource, repo.as_deref())
        .map_err(example_command_error)?;
    let (path, snapshot) = open_project_root_with_path(&state, root)?;
    Ok(ExampleOpenResult {
        path: path.to_string_lossy().to_string(),
        snapshot,
    })
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn dialog_pick_import_files(
    app: tauri::AppHandle,
    kind: String,
    title: String,
    filter: String,
) -> Vec<String> {
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = app.dialog().file().set_title(title);
    dialog = match kind.as_str() {
        "image" => dialog.add_filter(filter, &["png", "jpg", "jpeg", "webp"]),
        "audio" => dialog.add_filter(filter, &["ogg", "mp3", "wav"]),
        "font" | "one_font" => dialog.add_filter(filter, &["ttf", "otf"]),
        "files" => dialog.add_filter(
            filter,
            &[
                "png", "jpg", "jpeg", "webp", "gif", "ogg", "mp3", "wav", "ttf", "otf", "txt", "md",
            ],
        ),
        "licence" | "one_licence" => dialog.add_filter(filter, &["txt", "md"]),
        _ => dialog,
    };
    let picked = if kind.starts_with("one_") {
        dialog.blocking_pick_file().map(|path| vec![path])
    } else {
        dialog.blocking_pick_files()
    };
    picked
        .unwrap_or_default()
        .into_iter()
        .filter_map(|path| path.into_path().ok())
        .map(|path| path.to_string_lossy().to_string())
        .collect()
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn dialog_pick_save_folder(app: tauri::AppHandle, title: String) -> Option<String> {
    dialog_pick_folder(app, title)
}

fn style_command_error(error: crate::style_host::StyleHostError) -> CommandError {
    CommandError::from(error.to_app_error())
}

/// Save a full StylePreset document (metadata plus `theme`) as a canonical
/// `.vnstyle.json` through a native dialog. Returns the chosen file name or
/// `"cancelled"`; JS never supplies a path.
#[tauri::command(async, rename_all = "snake_case")]
pub fn style_save(
    app: tauri::AppHandle,
    style_json: String,
    title: String,
    filter: String,
) -> CommandResult<String> {
    use tauri_plugin_dialog::DialogExt;
    let canonical =
        crate::style_host::prepare_style_save(&style_json).map_err(style_command_error)?;
    let preset = vn_core::style::StylePreset::from_json(&style_json)
        .map_err(|error| style_command_error(crate::style_host::classify_format_error(error)))?;
    let Some(file_path) = app
        .dialog()
        .file()
        .set_title(title)
        .add_filter(filter, crate::style_host::STYLE_FILE_FILTER)
        .set_file_name(format!("{}.vnstyle.json", preset.id))
        .blocking_save_file()
    else {
        return Ok(crate::style_host::STYLE_CANCELLED.to_string());
    };
    let path = file_path.into_path().map_err(|error| {
        CommandError::from(
            AppError::new("style.io", format!("Cannot use the chosen path: {error}"))
                .with_target(FixTarget::none("global")),
        )
    })?;
    let written =
        crate::style_host::write_style_file(&path, &canonical).map_err(style_command_error)?;
    Ok(written
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("style.vnstyle.json")
        .to_string())
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn style_import(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    title: String,
    filter: String,
) -> CommandResult<Option<crate::style_host::StyleImportResult>> {
    use tauri_plugin_dialog::DialogExt;
    let Some(file_path) = app
        .dialog()
        .file()
        .set_title(title)
        .add_filter(filter, crate::style_host::STYLE_FILE_FILTER)
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = file_path.into_path().map_err(|error| {
        CommandError::from(
            AppError::new("style.io", format!("Cannot use the chosen path: {error}"))
                .with_target(FixTarget::none("global")),
        )
    })?;
    let assets = match state.active_project_root() {
        Some(root) => project::asset_paths(&root)
            .map_err(|raw| CommandError::from(io_app_error("io.read", raw)))?,
        None => vn_core::validate::AssetIndex::from_paths(std::iter::empty::<&str>()),
    };
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    crate::style_host::read_style_file(&path, &assets)
        .map(Some)
        .map_err(|error| style_file_error(error, &file_name))
}

/// A style-file read error that names the chosen file in `params.file`
/// (shown in the editor's Details fold, never in the main message).
fn style_file_error(error: crate::style_host::StyleHostError, file_name: &str) -> CommandError {
    let mut app = error.to_app_error();
    if !file_name.is_empty() {
        app = app.with_param("file", file_name);
    }
    CommandError::from(app)
}

fn my_styles_dir() -> PathBuf {
    data_dir().join(crate::style_host::MY_STYLES_DIR)
}

/// "My styles": kept by the editor between sessions, outside any project.
#[tauri::command(async, rename_all = "snake_case")]
pub fn my_styles_list(
    state: State<'_, AppState>,
) -> CommandResult<Vec<crate::style_host::StoredStyle>> {
    let assets = match state.active_project_root() {
        Some(root) => project::asset_paths(&root)
            .map_err(|raw| CommandError::from(io_app_error("io.read", raw)))?,
        None => vn_core::validate::AssetIndex::from_paths(std::iter::empty::<&str>()),
    };
    Ok(crate::style_host::list_stored_styles(
        &my_styles_dir(),
        &assets,
    ))
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn my_styles_save(style_json: String) -> CommandResult<String> {
    crate::style_host::store_style(&my_styles_dir(), &style_json).map_err(style_command_error)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn my_styles_delete(file: String) -> CommandResult<()> {
    crate::style_host::remove_stored_style(&my_styles_dir(), &file).map_err(style_command_error)
}

#[tauri::command(rename_all = "snake_case")]
pub fn bundled_style_presets() -> Vec<vn_core::style::StylePreset> {
    vn_core::style::bundled_presets()
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn export_targets(app: tauri::AppHandle) -> Vec<TargetInfo> {
    match crate::templates::for_app_or_error(&app) {
        Ok(templates) => export::target_infos(&templates),
        Err(error) => {
            let action = template_build_action();
            export::target_infos(&templates_dir(&app))
                .into_iter()
                .map(|mut info| {
                    info.available = false;
                    info.reason = Some(error.clone());
                    info.problem = Some(
                        AppError::new("export.missing_templates", error.clone())
                            .with_target(FixTarget::export_target(&info.target, Some(action)))
                            .with_details(error.clone()),
                    );
                    info
                })
                .collect()
        }
    }
}

/// Forward one line at a time so a long cargo build shows live progress.
fn stream_lines<R: std::io::Read>(reader: R, mut emit: impl FnMut(String)) {
    use std::io::BufRead;
    for line in std::io::BufReader::new(reader)
        .lines()
        .map_while(std::result::Result::ok)
    {
        emit(line);
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct TemplatesProgress {
    pub message: String,
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn build_templates(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    targets: Vec<String>,
) -> CommandResult<()> {
    if !cfg!(debug_assertions) {
        return Err(structured_command_error(
            "template.build_unavailable",
            "Building templates is only available when running the editor from source.",
            Some(FixTarget::none("global")),
        ));
    }
    let allowed = ["linux", "windows", "web", "macos"];
    if targets.is_empty()
        || targets
            .iter()
            .any(|target| !allowed.contains(&target.as_str()))
    {
        return Err(structured_command_error(
            "template.unknown_target",
            "Unknown template target.",
            Some(FixTarget::none("global")),
        ));
    }
    if targets.iter().any(|target| target == "macos") {
        return Err(structured_command_error(
            "template.macos_ci",
            "The macOS template is built in CI (universal app), not locally.",
            Some(FixTarget::none("global")),
        ));
    }
    let root = repo_root().ok_or_else(|| {
        structured_command_error(
            "template.build_script_missing",
            "Cannot find scripts/build-player.sh next to the editor sources.",
            Some(FixTarget::none("global")),
        )
    })?;
    let _guard = state.building_templates.try_lock().map_err(|_| {
        structured_command_error(
            "export.build_busy",
            "A template build is already running.",
            Some(FixTarget::none("global")),
        )
    })?;

    let progress = |message: &str| {
        let _ = app.emit(
            "edit://templates-progress",
            TemplatesProgress {
                message: message.to_string(),
            },
        );
    };
    progress(&format!("Building templates: {}", targets.join(", ")));
    let mut child = crate::page_crash::outside_command(root.join("scripts/build-player.sh"))
        .args(&targets)
        .current_dir(&root)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|error| {
            structured_command_error(
                "export.build_start_failed",
                format!("Cannot start the build: {error}"),
                Some(FixTarget::none("global")),
            )
        })?;
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let emit = |app: &tauri::AppHandle, line: String| {
        let _ = app.emit(
            "edit://templates-progress",
            TemplatesProgress { message: line },
        );
    };
    let app_out = app.clone();
    let out = std::thread::spawn(move || stream_lines(stdout, |line| emit(&app_out, line)));
    let app_err = app.clone();
    let err = std::thread::spawn(move || stream_lines(stderr, |line| emit(&app_err, line)));
    let status = child.wait().map_err(|error| {
        structured_command_error(
            "export.build_failed",
            format!("Template build failed: {error}"),
            Some(FixTarget::none("global")),
        )
    })?;
    let _ = out.join();
    let _ = err.join();
    if !status.success() {
        return Err(structured_command_error(
            "export.build_failed",
            format!(
                "Template build failed (exit code {}). See the log above.",
                status.code().unwrap_or(-1)
            ),
            Some(FixTarget::none("global")),
        ));
    }
    progress("Templates built.");
    Ok(())
}

#[cfg(test)]
mod stream_tests {
    use super::stream_lines;
    use std::io::Cursor;

    #[test]
    fn stream_lines_emits_one_line_at_a_time() {
        let mut lines = Vec::new();
        stream_lines(Cursor::new(b"one\ntwo\nthree\n"), |line| lines.push(line));
        assert_eq!(lines, vec!["one", "two", "three"]);
    }
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn font_status() -> FontStatus {
    export::font_status()
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn export_project(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    run_id: String,
    target: String,
    out_dir: String,
) -> CommandResult<ExportReportDto> {
    let root = active_root(&state)?;
    let target_parsed = vn_export::ExportTarget::parse(&target).ok_or_else(|| {
        structured_command_error(
            "export.unknown_target",
            format!("Unknown export target `{target}`."),
            Some(FixTarget::none("global")),
        )
    })?;
    let templates = crate::templates::for_app_or_error(&app).map_err(|error| {
        structured_command_error(
            "export.missing_templates",
            error,
            Some(FixTarget::export_target(
                &target,
                Some(template_build_action()),
            )),
        )
    })?;
    let target = target_parsed;
    let _guard = begin_export(&state.exporting)?;

    let fonts = match crate::fonts::find() {
        Some(files) => files.read().map_err(|(path, error)| {
            structured_command_error(
                "export.font_unreadable",
                format!("cannot read export font `{}`: {error}", path.display()),
                Some(FixTarget::none("global")),
            )
        })?,
        None => vn_export::FontBytes::default(),
    };
    let progress = |message: &str| {
        let _ = app.emit(
            "export://progress",
            ExportProgress {
                run_id: run_id.clone(),
                message: message.to_string(),
            },
        );
    };

    let report = export::run_export(
        &root,
        target,
        &templates,
        Path::new(&out_dir),
        &fonts,
        Some(&progress),
    )
    .map_err(|error| CommandError::from(error.to_app_error()))?;
    *state.last_export.lock().unwrap() = Some(PathBuf::from(&report.output));
    Ok(report)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn export_reveal(state: State<'_, AppState>) -> CommandResult<()> {
    let target = reveal_target_path(state.last_export.lock().unwrap().clone())?;
    #[cfg(target_os = "windows")]
    let mut command = std::process::Command::new("explorer");
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let mut command = crate::page_crash::outside_command("xdg-open");
    command.arg(&target).spawn().map(|_| ()).map_err(|error| {
        structured_command_error(
            "export.open_failed",
            format!("Cannot open the folder: {error}"),
            Some(FixTarget::none("global")),
        )
    })
}

#[derive(Clone, Debug, Serialize)]
pub struct PreviewInfo {
    pub url: String,
    pub mock: bool,
    /// Theme gates its player is behind on (`vn_core::theme_gates`): an edit
    /// sent to it in place goes without their fields, as its bundle did.
    pub theme_gates_behind: BTreeMap<String, u32>,
}

// Tauri passes each argument by name, like `preview_still`.
#[allow(clippy::too_many_arguments)]
#[tauri::command(async, rename_all = "snake_case")]
pub fn preview_start(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    start_scene: String,
    start_step: Option<String>,
    lead_in: Option<Vec<String>>,
    project_json: String,
    theme_json: Option<String>,
    screens_json: Option<String>,
    words: Option<crate::preview::PreviewWords>,
) -> CommandResult<PreviewInfo> {
    let words = words.unwrap_or_default();
    let root = active_root(&state)?;
    let templates = crate::templates::for_app_or_error(&app).map_err(|raw| {
        CommandError::from(
            AppError::new("preview.template_missing", raw.clone())
                .with_target(FixTarget::export_target(
                    "web",
                    Some(template_build_action()),
                ))
                .with_details(raw),
        )
    })?;
    let cache = data_dir().join("preview");
    let existing = app.get_webview_window("preview");
    if let Some(window) = &existing {
        let _ = window.hide();
    }
    let audio = crate::audio_probe::audio_support();
    if !audio.available {
        let message = audio.reason.clone().unwrap_or_else(|| {
            "Preview audio is unavailable: install the GStreamer base and good plugins.".to_string()
        });
        let _ = app.emit(
            "preview://warning",
            PreviewWarningPayload {
                message,
                code: Some("missing_asset.runtime_audio_missing".into()),
                asset_path: None,
            },
        );
    }
    // Pack the editor's current (possibly unsaved) snapshot, exactly like the
    // Screens preview: nothing is written to the project folder.
    let project: Project = serde_json::from_str(&project_json).map_err(|error| {
        let raw = format!("invalid project snapshot: {error}");
        CommandError::from(
            AppError::new("preview.invalid_snapshot", raw.clone())
                .with_target(FixTarget::none("global"))
                .with_details(raw),
        )
    })?;
    // Play from the selected moment: the step must be in that scene.
    crate::preview::check_preview_target(&project, &start_scene, start_step.as_deref())
        .map_err(CommandError::from)?;
    let overrides = crate::preview::snapshot_overrides(
        &project,
        theme_json.as_deref(),
        screens_json.as_deref(),
    )
    .map_err(|raw| {
        CommandError::from(
            AppError::new("preview.invalid_snapshot", raw.clone())
                .with_target(FixTarget::none("global"))
                .with_details(raw),
        )
    })?;
    if let Err(error) = crate::preview::prepare_from_snapshot(&root, &templates, &cache, &overrides)
    {
        if let Some(window) = &existing {
            let _ = window.show();
        }
        return Err(CommandError::from(error));
    }
    if let Err(error) = crate::preview::write_wrapper(
        &cache,
        &start_scene,
        start_step.as_deref(),
        lead_in.as_deref().unwrap_or_default(),
        audio.available,
        &words,
    ) {
        if let Some(window) = &existing {
            let _ = window.show();
        }
        return Err(structured_command_error(
            "preview.internal",
            error,
            Some(FixTarget::none("global")),
        ));
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let url = format!("{}?v={stamp}", crate::preview::url());
    let parsed = url.parse::<tauri::Url>().map_err(|error| {
        structured_command_error(
            "preview.internal",
            format!("invalid preview url: {error}"),
            Some(FixTarget::none("global")),
        )
    })?;
    if let Some(window) = existing {
        let _ = window.set_title(&words.title);
        window.navigate(parsed).map_err(|error| {
            structured_command_error(
                "preview.internal",
                format!("Cannot reload preview: {error}"),
                Some(FixTarget::none("global")),
            )
        })?;
        window.show().map_err(|error| {
            structured_command_error(
                "preview.internal",
                format!("Cannot show preview: {error}"),
                Some(FixTarget::none("global")),
            )
        })?;
        window.set_focus().map_err(|error| {
            structured_command_error(
                "preview.internal",
                format!("Cannot focus preview: {error}"),
                Some(FixTarget::none("global")),
            )
        })?;
    } else {
        #[cfg(any(windows, target_os = "android"))]
        let target = tauri::WebviewUrl::External(parsed);
        #[cfg(not(any(windows, target_os = "android")))]
        let target = tauri::WebviewUrl::CustomProtocol(parsed);
        tauri::WebviewWindowBuilder::new(&app, "preview", target)
            .title(&words.title)
            .inner_size(1280.0, 720.0)
            .build()
            .map_err(|error| {
                structured_command_error(
                    "preview.internal",
                    format!("Cannot open preview: {error}"),
                    Some(FixTarget::none("global")),
                )
            })?;
    }
    Ok(PreviewInfo {
        url,
        mock: false,
        theme_gates_behind: crate::preview::theme_gates_behind(&templates),
    })
}

/// Prepare the preview cache and return the embedded player URL for the
/// editor's step preview panel. `play` runs the player normally from the step
/// (camera/shake motion once); otherwise it renders a still frame.
#[allow(clippy::too_many_arguments)]
#[tauri::command(async, rename_all = "snake_case")]
pub fn preview_still(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    scene: String,
    step_id: Option<String>,
    play: Option<bool>,
    project_json: String,
    theme_json: Option<String>,
    screens_json: Option<String>,
    generation: Option<String>,
) -> CommandResult<PreviewInfo> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let generation = generation.unwrap_or_else(|| format!("g{stamp}"));
    if !crate::preview::valid_generation(&generation) {
        return Err(CommandError::from(
            AppError::new(
                "preview.invalid_generation",
                "invalid preview generation id",
            )
            .with_target(FixTarget::none("global")),
        ));
    }
    let root = active_root(&state)?;
    let templates = crate::templates::for_app_or_error(&app).map_err(|raw| {
        CommandError::from(
            AppError::new("preview.template_missing", raw.clone())
                .with_target(FixTarget::export_target(
                    "web",
                    Some(template_build_action()),
                ))
                .with_details(raw),
        )
    })?;
    let project: vn_core::Project = serde_json::from_str(&project_json).map_err(|error| {
        let raw = format!("invalid project snapshot: {error}");
        CommandError::from(
            AppError::new("preview.invalid_snapshot", raw.clone())
                .with_target(FixTarget::none("global"))
                .with_details(raw),
        )
    })?;
    crate::preview::check_preview_target(&project, &scene, step_id.as_deref())
        .map_err(CommandError::from)?;
    let overrides = crate::preview::snapshot_overrides(
        &project,
        theme_json.as_deref(),
        screens_json.as_deref(),
    )
    .map_err(|raw| {
        CommandError::from(
            AppError::new("preview.invalid_snapshot", raw.clone())
                .with_target(FixTarget::none("global"))
                .with_details(raw),
        )
    })?;
    let cache = data_dir().join("preview-still").join(&generation);
    crate::preview::prepare_from_snapshot(&root, &templates, &cache, &overrides)
        .map_err(CommandError::from)?;
    let url = crate::preview::still_url(
        &generation,
        &scene,
        step_id.as_deref(),
        play == Some(true),
        stamp,
    );
    Ok(PreviewInfo {
        url,
        mock: false,
        theme_gates_behind: crate::preview::theme_gates_behind(&templates),
    })
}

/// Delete still-preview generations no longer displayed or loading.
#[tauri::command(async, rename_all = "snake_case")]
pub fn preview_still_cleanup(keep: Vec<String>) -> CommandResult<()> {
    crate::preview::clean_preview_still(&data_dir(), &keep).map_err(CommandError::from)
}

#[derive(Clone, Debug, Serialize)]
pub struct PreviewStuckPayload {
    pub scene: String,
}

#[tauri::command(rename_all = "snake_case")]
pub fn preview_stuck(app: tauri::AppHandle, scene: String) -> CommandResult<()> {
    app.emit("preview://stuck", PreviewStuckPayload { scene })
        .map_err(|error| {
            structured_command_error(
                "preview.internal",
                error.to_string(),
                Some(FixTarget::none("global")),
            )
        })
}

#[derive(Clone, Debug, Serialize)]
pub struct PreviewErrorPayload {
    pub message: String,
}

#[tauri::command(rename_all = "snake_case")]
pub fn preview_error(app: tauri::AppHandle, message: String) -> CommandResult<()> {
    app.emit("preview://error", PreviewErrorPayload { message })
        .map_err(|error| {
            structured_command_error(
                "preview.internal",
                error.to_string(),
                Some(FixTarget::none("global")),
            )
        })
}

#[derive(Clone, Debug, Serialize)]
pub struct PreviewWarningPayload {
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_path: Option<String>,
}

/// A non-fatal preview problem (for example missing system audio decoders).
/// Shown in Problems → Runtime; it never replaces the preview window.
#[tauri::command(rename_all = "snake_case")]
pub fn preview_warning(
    app: tauri::AppHandle,
    message: String,
    code: Option<String>,
    asset_path: Option<String>,
) -> CommandResult<()> {
    app.emit(
        "preview://warning",
        PreviewWarningPayload {
            message,
            code,
            asset_path,
        },
    )
    .map_err(|error| {
        structured_command_error(
            "preview.internal",
            error.to_string(),
            Some(FixTarget::none("global")),
        )
    })
}

#[cfg(test)]
mod recovery_command_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "vn-editor-commands-{name}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    fn state_with_project(root: &Path, snapshot: &ProjectSnapshot) -> AppState {
        let state = AppState::default();
        *state.active.lock().unwrap() = Some(ActiveProject {
            root: root.to_path_buf(),
            project: snapshot.project.clone(),
            theme: snapshot.theme.clone(),
            screens: snapshot.screens.clone(),
            disk_hash: snapshot.disk_hash.clone(),
        });
        state
    }

    #[test]
    fn the_copy_of_a_project_just_left_can_be_cleared() {
        let work = temp_dir("left");
        let data_dir = work.join("data");
        let create = |title: &str| {
            let (root, snapshot) = project::create_project(&work, title, 1280, 720, "en").unwrap();
            let root = std::fs::canonicalize(root).unwrap();
            assert_eq!(Path::new(&snapshot.path), root);
            (root, snapshot)
        };
        let (left, first) = create("Left");
        let (now, second) = create("Now");
        let state = state_with_project(&left, &first);
        let copy = |snapshot: &ProjectSnapshot| {
            state
                .write_recovery(&data_dir, &snapshot.project, None, None, None, 1)
                .unwrap()
        };
        copy(&first);
        state.active.lock().unwrap().as_mut().unwrap().root = now.clone();
        copy(&second);

        state.clear_recovery(&data_dir, Some(left.clone())).unwrap();
        assert!(!recovery::recovery_path(&data_dir, &left).exists());
        assert!(recovery::recovery_path(&data_dir, &now).exists());
        state.clear_recovery(&data_dir, None).unwrap();
        assert!(!recovery::recovery_path(&data_dir, &now).exists());
    }

    #[test]
    fn save_updates_active_disk_hash_and_clears_recovery() {
        let work = temp_dir("save");
        let parent = work.join("parent");
        std::fs::create_dir_all(&parent).unwrap();
        let data_dir = work.join("data");
        let (root, snapshot) =
            project::create_project(&parent, "Save Recovery", 1280, 720, "en").unwrap();
        let root = std::fs::canonicalize(root).unwrap();
        let state = state_with_project(&root, &snapshot);
        let mut edited = snapshot.project.clone();
        edited.meta.title = "Edited".into();
        state
            .write_recovery(&data_dir, &edited, None, None, None, 100)
            .unwrap();
        let path = recovery::recovery_path(&data_dir, &root);
        assert!(path.is_file());
        assert!(state.read_recovery(&data_dir).unwrap().is_some());

        let result = state
            .save_project(&data_dir, edited.clone(), None, None, None)
            .unwrap();
        assert!(result.written.contains(&"project.json".to_string()));
        assert!(!path.exists(), "successful Save removes the recovery copy");
        assert!(state.read_recovery(&data_dir).unwrap().is_none());
        let active_hash = state
            .active
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .disk_hash
            .clone();
        assert_eq!(
            active_hash,
            recovery::snapshot_hash(&edited, None, None).unwrap()
        );
        assert_ne!(active_hash, snapshot.disk_hash);
        std::fs::remove_dir_all(&work).ok();
    }

    #[test]
    fn open_and_create_snapshots_carry_disk_hash_and_active_slice_state() {
        let work = temp_dir("open");
        let parent = work.join("parent");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, created) =
            project::create_project(&parent, "Active State", 1280, 720, "en").unwrap();
        assert!(recovery::valid_hash(&created.disk_hash));
        let root = std::fs::canonicalize(root).unwrap();
        let (project, theme, screens, assets) = project::read_project_dir(&root).unwrap();
        let opened = project::snapshot(&root, project, theme, screens, assets).unwrap();
        assert_eq!(opened.disk_hash, created.disk_hash);
        let state = state_with_project(&root, &opened);
        let active = state.active.lock().unwrap();
        let active = active.as_ref().unwrap();
        assert_eq!(active.disk_hash, opened.disk_hash);
        assert_eq!(active.screens, opened.screens);
        assert!(recovery::valid_instance_id(&state.editor_instance_id));
        std::fs::remove_dir_all(&work).ok();
    }

    #[test]
    fn missing_project_folder_is_an_io_open_error_with_folder_target() {
        let work = temp_dir("missing-open");
        let missing = work.join("gone");
        let error = canonical_project_root(missing.clone()).unwrap_err();
        assert_eq!(error.code, "io.open");
        assert!(matches!(
            error.target.as_deref(),
            Some(FixTarget::ProjectFolder)
        ));
        assert!(
            error
                .details
                .as_deref()
                .is_some_and(|details| details.contains(&missing.display().to_string())),
            "raw path stays in details: {error:?}"
        );
        std::fs::remove_dir_all(&work).ok();
    }
}

#[cfg(test)]
mod p4_error_tests {
    use super::*;

    #[test]
    fn converted_export_errors_keep_their_codes_texts_and_details() {
        let busy = structured_command_error(
            "export.busy",
            "An export is already running.",
            Some(FixTarget::none("global")),
        );
        assert_eq!(busy.code, "export.busy");
        assert_eq!(busy.message, "An export is already running.");
        assert_eq!(
            busy.details.as_deref(),
            Some("An export is already running.")
        );

        let none_yet = structured_command_error(
            "export.none_yet",
            "No export has run yet.",
            Some(FixTarget::none("global")),
        );
        assert_eq!(none_yet.code, "export.none_yet");
        assert_eq!(none_yet.message, "No export has run yet.");
        assert!(none_yet.target.is_some());

        let build = structured_command_error(
            "export.build_failed",
            "Template build failed (exit code 1). See the log above.",
            Some(FixTarget::none("global")),
        );
        assert_eq!(build.code, "export.build_failed");
        assert!(build.details.as_deref().unwrap().contains("exit code 1"));
    }

    #[test]
    fn export_command_helpers_report_busy_none_yet_and_missing_templates() {
        let slot = std::sync::Mutex::new(());
        let _held = slot.lock().unwrap();
        let busy = begin_export(&slot).err().expect("slot is held");
        assert_eq!(busy.code, "export.busy");
        assert_eq!(busy.message, "An export is already running.");
        assert!(matches!(
            busy.target.as_deref(),
            Some(FixTarget::None { reason }) if reason == "global"
        ));
        drop(_held);

        let none_yet = reveal_target_path(None).unwrap_err();
        assert_eq!(none_yet.code, "export.none_yet");
        assert_eq!(none_yet.message, "No export has run yet.");
        assert!(matches!(
            none_yet.target.as_deref(),
            Some(FixTarget::None { reason }) if reason == "global"
        ));
        let missing = reveal_target_path(Some(PathBuf::from(
            "/tmp/vn-missing-export-command-test/file.zip",
        )))
        .unwrap_err();
        assert_eq!(missing.code, "export.output_missing");

        let dir = std::env::temp_dir().join(format!(
            "vn-export-missing-templates-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        let infos = crate::export::target_infos(&dir);
        let web = infos.iter().find(|info| info.target == "web").unwrap();
        assert!(!web.available);
        let problem = web.problem.as_ref().expect("missing template problem");
        assert_eq!(problem.code, "export.missing_templates");
        assert!(matches!(
            problem.target.as_deref(),
            Some(FixTarget::ExportTarget { target, action: Some(_) }) if target == "web"
        ));
    }

    #[test]
    fn tutorial_and_example_command_errors_use_catalog_codes_and_targets() {
        use crate::tutorial::TutorialError;
        let cases = [
            (
                TutorialError::MissingResource("missing".into()),
                "missing_resource",
            ),
            (TutorialError::Io("io raw".into()), "io"),
            (TutorialError::Validation("bad state".into()), "validation"),
        ];
        for (error, suffix) in cases {
            let tutorial = tutorial_command_error(error.clone());
            assert_eq!(tutorial.code, format!("tutorial.{suffix}"));
            assert_eq!(tutorial.message, error.message());
            assert!(matches!(
                tutorial.target.as_deref(),
                Some(FixTarget::None { reason }) if reason == "global"
            ));
            let example = example_command_error(error.clone());
            assert_eq!(example.code, format!("example.{suffix}"));
            assert_eq!(example.details.as_deref(), Some(error.message()));
        }
    }
}

#[cfg(test)]
mod locale_tests {
    use super::locale_from_env;

    fn env<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |name| {
            pairs
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| value.to_string())
        }
    }

    #[test]
    fn the_system_language_comes_from_lc_all_then_lc_messages_then_lang() {
        assert_eq!(
            locale_from_env(env(&[("LANG", "ru_RU.UTF-8")])).as_deref(),
            Some("ru_RU.UTF-8")
        );
        assert_eq!(
            locale_from_env(env(&[
                ("LANG", "en_US.UTF-8"),
                ("LC_MESSAGES", "ru_RU.UTF-8")
            ]))
            .as_deref(),
            Some("ru_RU.UTF-8")
        );
        assert_eq!(
            locale_from_env(env(&[("LC_ALL", "de_DE"), ("LANG", "ru_RU.UTF-8")])).as_deref(),
            Some("de_DE")
        );
        // An empty variable is skipped; C and POSIX name no language.
        assert_eq!(
            locale_from_env(env(&[("LC_ALL", ""), ("LANG", "ru_RU")])).as_deref(),
            Some("ru_RU")
        );
        assert_eq!(locale_from_env(env(&[("LANG", "C.UTF-8")])), None);
        assert_eq!(locale_from_env(env(&[("LANG", "POSIX")])), None);
        assert_eq!(locale_from_env(env(&[])), None);
    }
}
