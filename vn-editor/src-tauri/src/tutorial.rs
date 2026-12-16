//! Pure host helpers for the first-run tutorial and bundled example copy.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const TUTORIAL_STATE_VERSION: u32 = 1;
pub const TUTORIAL_STEPS: [&str; 8] = [
    "change_line",
    "add_choice",
    "swap_background",
    "change_box_colour",
    "move_quick_bar",
    "apply_style",
    "press_play",
    "export_web",
];
pub const TUTORIAL_VARIANTS: [&str; 2] = ["en", "ru"];

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TutorialError {
    MissingResource(String),
    Io(String),
    Validation(String),
}

impl TutorialError {
    pub fn code(&self) -> &'static str {
        match self {
            TutorialError::MissingResource(_) => "not_found",
            TutorialError::Io(_) => "io",
            TutorialError::Validation(_) => "validation",
        }
    }
    pub fn message(&self) -> &str {
        match self {
            TutorialError::MissingResource(message)
            | TutorialError::Io(message)
            | TutorialError::Validation(message) => message,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TutorialQuickBarPlacement {
    #[serde(default)]
    pub positioning: Value,
    #[serde(default)]
    pub position: Value,
    #[serde(default)]
    pub align: Value,
    #[serde(default)]
    pub margin: Value,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TutorialBaseline {
    pub change_line: TutorialBaselineLine,
    pub add_choice: TutorialBaselineChoice,
    pub swap_background: TutorialBaselineBackground,
    pub change_box_colour: TutorialBaselineBoxColour,
    pub move_quick_bar: TutorialQuickBarPlacement,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TutorialBaselineLine {
    pub text: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TutorialBaselineChoice {
    pub options: usize,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TutorialBaselineBackground {
    pub asset: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TutorialBaselineBoxColour {
    pub color: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TutorialStyleFloor {
    #[serde(default)]
    pub box_color: Option<String>,
    #[serde(default)]
    pub quick_bar: Option<TutorialQuickBarPlacement>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TutorialState {
    pub tutorial_state_version: u32,
    pub locale_variant: String,
    pub source_hash: String,
    pub completed: Vec<String>,
    pub style_floor: TutorialStyleFloor,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TutorialInfo {
    pub available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub source_hash: String,
    pub working_project: Option<String>,
    pub baseline: Option<TutorialBaseline>,
    pub completed: Vec<String>,
    pub locale_variant: String,
    pub style_floor: TutorialStyleFloor,
}

pub fn normalize_locale(locale: Option<&str>) -> &'static str {
    match locale {
        Some("ru") | Some("ru-RU") | Some("ru_RU") => "ru",
        _ => "en",
    }
}

pub fn tutorial_root(data_dir: &Path) -> PathBuf {
    data_dir.join("tutorial")
}
pub fn working_copy(data_dir: &Path) -> PathBuf {
    tutorial_root(data_dir).join("project")
}
pub fn state_path(data_dir: &Path) -> PathBuf {
    data_dir.join("tutorial.json")
}
pub fn example_root(data_dir: &Path) -> PathBuf {
    data_dir.join("example")
}
pub fn example_copy(data_dir: &Path) -> PathBuf {
    example_root(data_dir).join("project")
}

pub fn tutorial_source_dir(
    resource_dir: &Path,
    repo_root: Option<&Path>,
    variant: &str,
) -> Option<PathBuf> {
    let installed = resource_dir.join("tutorial").join(variant);
    if installed.is_dir() {
        return Some(installed);
    }
    repo_root
        .map(|root| root.join("examples/tutorial").join(variant))
        .filter(|path| path.is_dir())
}

pub fn example_source_dir(resource_dir: &Path, repo_root: Option<&Path>) -> Option<PathBuf> {
    let installed = resource_dir.join("example");
    if installed.is_dir() {
        return Some(installed);
    }
    repo_root
        .map(|root| root.join("examples/demo"))
        .filter(|path| path.is_dir())
}

fn fnv1a_update(hash: &mut u64, bytes: &[u8]) {
    for byte in bytes {
        *hash ^= u64::from(*byte);
        *hash = hash.wrapping_mul(0x100000001b3);
    }
}

fn collect_files(
    root: &Path,
    dir: &Path,
    out: &mut BTreeMap<String, PathBuf>,
) -> Result<(), TutorialError> {
    let entries = std::fs::read_dir(dir)
        .map_err(|error| TutorialError::Io(format!("Cannot read tutorial source: {error}")))?;
    for entry in entries {
        let entry = entry.map_err(|error| TutorialError::Io(error.to_string()))?;
        let path = entry.path();
        let file_type = entry
            .file_type()
            .map_err(|error| TutorialError::Io(error.to_string()))?;
        if file_type.is_dir() {
            collect_files(root, &path, out)?;
        } else if file_type.is_file() {
            let relative = path
                .strip_prefix(root)
                .map_err(|error| TutorialError::Io(error.to_string()))?
                .components()
                .map(|part| part.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            out.insert(relative, path);
        }
    }
    Ok(())
}

/// Deterministic hash over the sorted relative path + content of every file.
pub fn tree_hash(root: &Path) -> Result<String, TutorialError> {
    let mut files = BTreeMap::new();
    collect_files(root, root, &mut files)?;
    let mut hash = 0xcbf29ce484222325u64;
    for (relative, path) in files {
        fnv1a_update(&mut hash, relative.as_bytes());
        fnv1a_update(&mut hash, &[0]);
        let bytes = std::fs::read(&path).map_err(|error| {
            TutorialError::Io(format!("Cannot read {}: {error}", path.display()))
        })?;
        fnv1a_update(&mut hash, &bytes);
        fnv1a_update(&mut hash, &[0]);
    }
    Ok(format!("fnv1a64:{hash:016x}"))
}

fn copy_dir_contents(src: &Path, dst: &Path) -> Result<(), TutorialError> {
    std::fs::create_dir_all(dst)
        .map_err(|error| TutorialError::Io(format!("Cannot create {}: {error}", dst.display())))?;
    let entries = std::fs::read_dir(src)
        .map_err(|error| TutorialError::Io(format!("Cannot read {}: {error}", src.display())))?;
    for entry in entries {
        let entry = entry.map_err(|error| TutorialError::Io(error.to_string()))?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if entry
            .file_type()
            .map_err(|error| TutorialError::Io(error.to_string()))?
            .is_dir()
        {
            copy_dir_contents(&from, &to)?;
        } else {
            std::fs::copy(&from, &to).map_err(|error| {
                TutorialError::Io(format!("Cannot copy {}: {error}", from.display()))
            })?;
        }
    }
    Ok(())
}

/// Copy source into a fresh temp sibling, then rename into place. Never
/// overwrites an existing destination. Returns true when a copy was made.
pub fn copy_once(source: &Path, target: &Path) -> Result<bool, TutorialError> {
    if target.exists() {
        return Ok(false);
    }
    let parent = target
        .parent()
        .ok_or_else(|| TutorialError::Io("Tutorial target has no parent folder.".into()))?;
    std::fs::create_dir_all(parent)
        .map_err(|error| TutorialError::Io(format!("Cannot create tutorial folder: {error}")))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let temp = parent.join(format!(".tutorial-copy-{stamp}-{}", std::process::id()));
    if temp.exists() {
        let _ = std::fs::remove_dir_all(&temp);
    }
    let result = copy_dir_contents(source, &temp).and_then(|_| {
        if target.exists() {
            return Err(TutorialError::Io(
                "Tutorial working copy already exists.".into(),
            ));
        }
        std::fs::rename(&temp, target).map_err(|error| {
            TutorialError::Io(format!("Cannot finish copying the tutorial: {error}"))
        })
    });
    if result.is_err() {
        let _ = std::fs::remove_dir_all(&temp);
    }
    result.map(|_| true)
}

fn remove_working_guarded(data_dir: &Path) -> Result<(), TutorialError> {
    let root = tutorial_root(data_dir);
    let working = working_copy(data_dir);
    if working.parent() != Some(root.as_path())
        || working.file_name().and_then(|n| n.to_str()) != Some("project")
    {
        return Err(TutorialError::Validation(
            "Refusing to remove a folder outside the tutorial area.".into(),
        ));
    }
    if working.exists() {
        std::fs::remove_dir_all(&working).map_err(|error| {
            TutorialError::Io(format!("Cannot remove the tutorial copy: {error}"))
        })?;
    }
    Ok(())
}

pub fn read_state(data_dir: &Path) -> Result<Option<TutorialState>, TutorialError> {
    let path = state_path(data_dir);
    if !path.is_file() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(&path)
        .map_err(|error| TutorialError::Io(format!("Cannot read tutorial progress: {error}")))?;
    parse_state(&text).map(Some)
}

pub fn parse_state(text: &str) -> Result<TutorialState, TutorialError> {
    let state: TutorialState = serde_json::from_str(text).map_err(|error| {
        TutorialError::Validation(format!("Tutorial progress is invalid: {error}"))
    })?;
    if state.tutorial_state_version != TUTORIAL_STATE_VERSION {
        return Err(TutorialError::Validation(
            "Unsupported tutorial state version.".into(),
        ));
    }
    if !TUTORIAL_VARIANTS.contains(&state.locale_variant.as_str()) {
        return Err(TutorialError::Validation(
            "Unknown tutorial locale variant.".into(),
        ));
    }
    validate_completed(&state.completed)?;
    Ok(state)
}

pub fn validate_completed(completed: &[String]) -> Result<(), TutorialError> {
    let mut seen = std::collections::BTreeSet::new();
    for id in completed {
        if !TUTORIAL_STEPS.contains(&id.as_str()) {
            return Err(TutorialError::Validation(format!(
                "Unknown tutorial step id `{id}`."
            )));
        }
        if !seen.insert(id) {
            return Err(TutorialError::Validation(format!(
                "Duplicate tutorial step id `{id}`."
            )));
        }
    }
    Ok(())
}

pub fn write_state(data_dir: &Path, state: &TutorialState) -> Result<(), TutorialError> {
    if state.tutorial_state_version != TUTORIAL_STATE_VERSION {
        return Err(TutorialError::Validation(
            "Unsupported tutorial state version.".into(),
        ));
    }
    if !TUTORIAL_VARIANTS.contains(&state.locale_variant.as_str()) {
        return Err(TutorialError::Validation(
            "Unknown tutorial locale variant.".into(),
        ));
    }
    validate_completed(&state.completed)?;
    std::fs::create_dir_all(data_dir)
        .map_err(|error| TutorialError::Io(format!("Cannot create editor data folder: {error}")))?;
    let path = state_path(data_dir);
    let temp = data_dir.join(format!(".tutorial-{}.tmp", std::process::id()));
    let text = serde_json::to_string_pretty(state)
        .map_err(|error| TutorialError::Validation(error.to_string()))?;
    std::fs::write(&temp, text + "\n")
        .map_err(|error| TutorialError::Io(format!("Cannot write tutorial progress: {error}")))?;
    std::fs::rename(&temp, &path).map_err(|error| {
        let _ = std::fs::remove_file(&temp);
        TutorialError::Io(format!("Cannot save tutorial progress: {error}"))
    })
}

fn placement_from_theme(theme: &Value) -> TutorialQuickBarPlacement {
    let qb = theme.get("quick_bar").cloned().unwrap_or(Value::Null);
    TutorialQuickBarPlacement {
        positioning: qb.get("positioning").cloned().unwrap_or(Value::Null),
        position: qb.get("position").cloned().unwrap_or(Value::Null),
        align: qb.get("align").cloned().unwrap_or(Value::Null),
        margin: qb.get("margin").cloned().unwrap_or(Value::Null),
    }
}

pub fn read_baseline(source: &Path) -> Result<TutorialBaseline, TutorialError> {
    let (project, theme, _screens, _assets) =
        crate::project::read_project_dir(source).map_err(|error| {
            TutorialError::Validation(format!("Tutorial source is invalid: {error}"))
        })?;
    let project = serde_json::to_value(&project)
        .map_err(|error| TutorialError::Validation(error.to_string()))?;
    let theme_value = serde_json::to_value(theme.unwrap_or_default())
        .map_err(|error| TutorialError::Validation(error.to_string()))?;
    let steps = |scene: &str| -> Result<Vec<Value>, TutorialError> {
        project
            .get("scenes")
            .and_then(|scenes| scenes.get(scene))
            .and_then(|scene| scene.get("steps"))
            .and_then(|steps| steps.as_array())
            .cloned()
            .ok_or_else(|| {
                TutorialError::Validation(format!("Tutorial scene `{scene}` is missing steps."))
            })
    };
    let find = |steps: &[Value], kind: &str, id: &str| -> Result<Value, TutorialError> {
        steps
            .iter()
            .find(|step| {
                step.get("type").and_then(|v| v.as_str()) == Some(kind)
                    && step.get("id").and_then(|v| v.as_str()) == Some(id)
            })
            .cloned()
            .ok_or_else(|| {
                TutorialError::Validation(format!("Tutorial step `{kind}`/`{id}` is missing."))
            })
    };
    let welcome = steps("welcome")?;
    let text = find(&welcome, "line", "intro_line")?
        .get("text")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let asset = find(&welcome, "background", "bg")?
        .get("asset")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let workshop = steps("workshop")?;
    let options = find(&workshop, "choice", "branch")?
        .get("options")
        .and_then(|v| v.as_array())
        .map(|items| items.len())
        .unwrap_or(0);
    let color = theme_value
        .get("dialogue")
        .and_then(|d| d.get("box"))
        .and_then(|b| b.get("color"))
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    Ok(TutorialBaseline {
        change_line: TutorialBaselineLine { text },
        add_choice: TutorialBaselineChoice { options },
        swap_background: TutorialBaselineBackground { asset },
        change_box_colour: TutorialBaselineBoxColour { color },
        move_quick_bar: placement_from_theme(&theme_value),
    })
}

pub fn tutorial_info(
    data_dir: &Path,
    resource_dir: &Path,
    repo_root: Option<&Path>,
    locale: Option<&str>,
) -> TutorialInfo {
    let working = working_copy(data_dir);
    let existing = if working.is_dir() {
        read_state(data_dir).ok().flatten()
    } else {
        None
    };
    let variant = existing
        .as_ref()
        .map(|state| state.locale_variant.clone())
        .unwrap_or_else(|| normalize_locale(locale).to_string());
    let fallback_state = TutorialState {
        tutorial_state_version: TUTORIAL_STATE_VERSION,
        locale_variant: variant.clone(),
        source_hash: String::new(),
        completed: Vec::new(),
        style_floor: TutorialStyleFloor::default(),
    };
    let state = existing.unwrap_or(fallback_state);
    let Some(source) = tutorial_source_dir(resource_dir, repo_root, &variant) else {
        return TutorialInfo {
            available: false,
            reason: Some("The tutorial files are missing from this installation.".into()),
            source_hash: String::new(),
            working_project: working
                .is_dir()
                .then(|| working.to_string_lossy().to_string()),
            baseline: None,
            completed: state.completed,
            locale_variant: variant,
            style_floor: state.style_floor,
        };
    };
    let source_hash = tree_hash(&source).unwrap_or_default();
    let baseline = read_baseline(&source).ok();
    TutorialInfo {
        available: baseline.is_some(),
        reason: baseline
            .is_none()
            .then(|| "The tutorial project is invalid or incomplete.".into()),
        source_hash,
        working_project: working
            .is_dir()
            .then(|| working.to_string_lossy().to_string()),
        baseline,
        completed: state.completed,
        locale_variant: variant,
        style_floor: state.style_floor,
    }
}

/// Ensure a working copy/state exists for `locale`; returns the openable path.
pub fn tutorial_start(
    data_dir: &Path,
    resource_dir: &Path,
    repo_root: Option<&Path>,
    locale: Option<&str>,
) -> Result<PathBuf, TutorialError> {
    let working = working_copy(data_dir);
    if working.is_dir() {
        if read_state(data_dir)?.is_none() {
            let variant = normalize_locale(locale).to_string();
            let source =
                tutorial_source_dir(resource_dir, repo_root, &variant).ok_or_else(|| {
                    TutorialError::MissingResource(
                        "The tutorial files are missing from this installation.".into(),
                    )
                })?;
            let state = TutorialState {
                tutorial_state_version: TUTORIAL_STATE_VERSION,
                locale_variant: variant,
                source_hash: tree_hash(&source)?,
                completed: Vec::new(),
                style_floor: TutorialStyleFloor::default(),
            };
            write_state(data_dir, &state)?;
        }
        return Ok(working);
    }
    let variant = normalize_locale(locale).to_string();
    let source = tutorial_source_dir(resource_dir, repo_root, &variant).ok_or_else(|| {
        TutorialError::MissingResource(
            "The tutorial files are missing from this installation.".into(),
        )
    })?;
    let source_hash = tree_hash(&source)?;
    read_baseline(&source)?;
    copy_once(&source, &working)?;
    let state = TutorialState {
        tutorial_state_version: TUTORIAL_STATE_VERSION,
        locale_variant: variant,
        source_hash,
        completed: Vec::new(),
        style_floor: TutorialStyleFloor::default(),
    };
    write_state(data_dir, &state)?;
    Ok(working)
}

pub fn tutorial_reset(
    data_dir: &Path,
    resource_dir: &Path,
    repo_root: Option<&Path>,
    locale: Option<&str>,
) -> Result<PathBuf, TutorialError> {
    let variant = normalize_locale(locale).to_string();
    let source = tutorial_source_dir(resource_dir, repo_root, &variant).ok_or_else(|| {
        TutorialError::MissingResource(
            "The tutorial files are missing from this installation.".into(),
        )
    })?;
    let source_hash = tree_hash(&source)?;
    read_baseline(&source)?;
    remove_working_guarded(data_dir)?;
    let working = working_copy(data_dir);
    copy_once(&source, &working)?;
    let state = TutorialState {
        tutorial_state_version: TUTORIAL_STATE_VERSION,
        locale_variant: variant,
        source_hash,
        completed: Vec::new(),
        style_floor: TutorialStyleFloor::default(),
    };
    write_state(data_dir, &state)?;
    Ok(working)
}

pub fn tutorial_set_progress(
    data_dir: &Path,
    completed: Vec<String>,
    style_floor: TutorialStyleFloor,
) -> Result<(), TutorialError> {
    validate_completed(&completed)?;
    let mut state = read_state(data_dir)?.ok_or_else(|| {
        TutorialError::Validation("Start the tutorial before saving progress.".into())
    })?;
    state.completed = completed;
    state.style_floor = style_floor;
    write_state(data_dir, &state)
}

pub fn example_ensure(
    data_dir: &Path,
    resource_dir: &Path,
    repo_root: Option<&Path>,
) -> Result<PathBuf, TutorialError> {
    let source = example_source_dir(resource_dir, repo_root).ok_or_else(|| {
        TutorialError::MissingResource(
            "The example project is missing from this installation.".into(),
        )
    })?;
    let target = example_copy(data_dir);
    copy_once(&source, &target)?;
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "vn-tutorial-test-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_source(root: &Path, text: &str) {
        std::fs::create_dir_all(root.join("scenes")).unwrap();
        std::fs::write(root.join("project.json"), r#"{"format_version":7,"title":"Tutorial","game_id":"tutorial","start_scene":"welcome","variables":[]}"#).unwrap();
        std::fs::write(root.join("scenes/welcome.json"), format!(r#"{{"id":"welcome","title":"Welcome","graph_pos":{{"x":0,"y":0}},"steps":[{{"type":"background","id":"bg","asset":"assets/images/bg_rooftop.png"}},{{"type":"line","id":"intro_line","speaker":"anna","text":{}}}],"exit":{{"type":"goto","scene":"workshop"}}}}"#, serde_json::to_string(text).unwrap())).unwrap();
        std::fs::write(root.join("scenes/workshop.json"), r#"{"id":"workshop","title":"Workshop","graph_pos":{"x":0,"y":0},"steps":[{"type":"choice","id":"branch","options":[{"label":"A","then":{"goto":"gallery"}},{"label":"B","then":{"goto":"finale"}}]}],"exit":{"type":"goto","scene":"gallery"}}"#).unwrap();
        std::fs::write(
            root.join("theme.json"),
            serde_json::to_string(&vn_core::theme::Theme::default()).unwrap(),
        )
        .unwrap();
    }

    fn setup() -> (PathBuf, PathBuf, PathBuf) {
        let root = temp("ctor");
        let resource = root.join("resources");
        let data = root.join("data");
        write_source(&resource.join("tutorial/en"), "Hello EN");
        write_source(&resource.join("tutorial/ru"), "Привет RU");
        std::fs::create_dir_all(root.join("repo")).unwrap();
        (root, resource, data)
    }

    #[test]
    fn copy_once_never_overwrites_user_copy_and_reset_restores_pristine() {
        let (_root, resource, data) = setup();
        let source = resource.join("tutorial/en");
        let before = tree_hash(&source).unwrap();
        let working = tutorial_start(&data, &resource, None, Some("en")).unwrap();
        std::fs::write(working.join("project.json"), "edited").unwrap();
        let hash_after_edit = tree_hash(&working).unwrap();
        assert!(!copy_once(&source, &working).unwrap());
        assert_eq!(tree_hash(&working).unwrap(), hash_after_edit);
        assert_eq!(tree_hash(&source).unwrap(), before);
        let reset = tutorial_reset(&data, &resource, None, Some("en")).unwrap();
        assert_eq!(tree_hash(&reset).unwrap(), before);
        assert_eq!(tree_hash(&source).unwrap(), before);
    }

    #[test]
    fn variant_selection_and_recorded_variant_baseline() {
        let (_root, resource, data) = setup();
        tutorial_start(&data, &resource, None, Some("en")).unwrap();
        let info = tutorial_info(&data, &resource, None, Some("ru"));
        assert_eq!(info.locale_variant, "en");
        assert_eq!(info.baseline.as_ref().unwrap().change_line.text, "Hello EN");
        assert_eq!(info.baseline.as_ref().unwrap().add_choice.options, 2);
        // Reset after a language change copies the current locale variant.
        tutorial_reset(&data, &resource, None, Some("ru")).unwrap();
        let info = tutorial_info(&data, &resource, None, Some("en"));
        assert_eq!(info.locale_variant, "ru");
        assert_eq!(
            info.baseline.as_ref().unwrap().change_line.text,
            "Привет RU"
        );
    }

    #[test]
    fn progress_and_style_floor_are_atomic_and_validated() {
        let (_root, resource, data) = setup();
        tutorial_start(&data, &resource, None, Some("en")).unwrap();
        let floor = TutorialStyleFloor {
            box_color: Some("#112233".into()),
            quick_bar: Some(TutorialQuickBarPlacement {
                positioning: Value::Null,
                position: Value::String("bottom".into()),
                align: Value::String("center".into()),
                margin: Value::from(12.0),
            }),
        };
        tutorial_set_progress(
            &data,
            vec!["change_line".into(), "apply_style".into()],
            floor.clone(),
        )
        .unwrap();
        let state = read_state(&data).unwrap().unwrap();
        assert_eq!(state.completed, vec!["change_line", "apply_style"]);
        assert_eq!(state.style_floor, floor);
        assert_eq!(state.tutorial_state_version, 1);
        let err = tutorial_set_progress(&data, vec!["bogus".into()], TutorialStyleFloor::default())
            .unwrap_err();
        assert_eq!(err.code(), "validation");
        assert!(parse_state(r#"{"tutorial_state_version":1,"locale_variant":"en","source_hash":"x","completed":[],"style_floor":{},"extra":1}"#).is_err());
        assert!(parse_state(r#"{"tutorial_state_version":1,"locale_variant":"fr","source_hash":"x","completed":[],"style_floor":{}}"#).is_err());
    }

    #[test]
    fn reset_is_guarded_to_tutorial_area_and_missing_resource_is_plain() {
        let (_root, resource, data) = setup();
        let keep = data.join("other.txt");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::write(&keep, "keep").unwrap();
        tutorial_start(&data, &resource, None, Some("en")).unwrap();
        tutorial_reset(&data, &resource, None, Some("en")).unwrap();
        assert!(keep.is_file());
        let empty_data = data.join("fresh");
        let err =
            tutorial_start(&empty_data, &resource.join("missing"), None, Some("en")).unwrap_err();
        assert_eq!(err.code(), "not_found");
        assert!(err.message().contains("missing"));
        let info = tutorial_info(&empty_data, &resource.join("missing"), None, Some("en"));
        assert!(!info.available);
        assert!(info.reason.is_some());
    }

    #[test]
    fn shipped_tutorial_variants_provide_a_complete_baseline() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../examples/tutorial");
        for variant in TUTORIAL_VARIANTS {
            let source = root.join(variant);
            let baseline =
                read_baseline(&source).unwrap_or_else(|error| panic!("{variant}: {error:?}"));
            assert!(!baseline.change_line.text.trim().is_empty(), "{variant}");
            assert_eq!(baseline.add_choice.options, 2, "{variant}");
            assert!(
                !baseline.swap_background.asset.trim().is_empty(),
                "{variant}"
            );
            assert!(
                baseline.change_box_colour.color.starts_with('#'),
                "{variant}"
            );
            assert!(tree_hash(&source).unwrap().starts_with("fnv1a64:"));
        }
        let en = read_baseline(&root.join("en")).unwrap();
        let ru = read_baseline(&root.join("ru")).unwrap();
        assert_ne!(en.change_line.text, ru.change_line.text);
        assert_eq!(en.swap_background.asset, ru.swap_background.asset);
    }

    #[test]
    fn example_copy_uses_temp_and_never_overwrites() {
        let (root, resource, data) = setup();
        let example = root.join("repo/examples/demo");
        std::fs::create_dir_all(&example).unwrap();
        std::fs::write(example.join("project.json"), "{}").unwrap();
        let target = example_ensure(&data, &resource, Some(&root.join("repo"))).unwrap();
        std::fs::write(target.join("project.json"), "user").unwrap();
        example_ensure(&data, &resource, Some(&root.join("repo"))).unwrap();
        assert_eq!(
            std::fs::read_to_string(target.join("project.json")).unwrap(),
            "user"
        );
    }
}
