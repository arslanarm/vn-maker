//! Filesystem-side project operations for the editor host.
//!
//! `vn-core` stays I/O-free; this module reads/writes a project folder, keeps the
//! canonical JSON from `vn_core::Project::to_files` and validates paths.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use vn_core::theme::Theme;
use vn_core::validate::{AssetIndex, Issue};
use vn_core::{Character, Exit, GraphPos, Project, ProjectMeta, Scene, FORMAT_VERSION};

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
    pub theme: Option<Theme>,
    pub assets: Vec<AssetEntry>,
    pub issues: Vec<Issue>,
}

/// Read a project folder plus `theme.json` and the asset index.
pub fn read_project_dir(root: &Path) -> Result<(Project, Option<Theme>, Vec<AssetEntry>), String> {
    let mut text_files: BTreeMap<String, String> = BTreeMap::new();
    let project_file = root.join("project.json");
    let project_text = std::fs::read_to_string(&project_file)
        .map_err(|error| format!("cannot read {}: {error}", project_file.display()))?;
    text_files.insert("project.json".to_string(), project_text);
    for dir in ["characters", "scenes"] {
        let path = root.join(dir);
        if path.is_dir() {
            for entry in std::fs::read_dir(&path)
                .map_err(|error| format!("cannot read {}: {error}", path.display()))?
            {
                let entry = entry.map_err(|error| error.to_string())?;
                let file = entry.path();
                if file.extension().and_then(|ext| ext.to_str()) == Some("json") {
                    let relative = format!(
                        "{dir}/{}",
                        file.file_name()
                            .and_then(|name| name.to_str())
                            .ok_or("invalid file name")?
                    );
                    let text = std::fs::read_to_string(&file)
                        .map_err(|error| format!("cannot read {}: {error}", file.display()))?;
                    text_files.insert(relative, text);
                }
            }
        }
    }
    let project =
        Project::from_files(text_files).map_err(|error| format!("{}: {error}", root.display()))?;

    let theme_file = root.join("theme.json");
    let theme = if theme_file.is_file() {
        let text = std::fs::read_to_string(&theme_file)
            .map_err(|error| format!("cannot read {}: {error}", theme_file.display()))?;
        Some(Theme::from_json(&text).map_err(|error| format!("theme.json: {error}"))?)
    } else {
        None
    };
    let assets = list_assets(root)?;
    Ok((project, theme, assets))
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
            out.push(AssetEntry {
                kind: asset_kind(&relative).to_string(),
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
    let mut paths: Vec<String> = list_assets(root)?
        .into_iter()
        .map(|asset| asset.path)
        .collect();
    for credits in ["CREDITS.md", "ASSETS.md"] {
        if root.join(credits).is_file() {
            paths.push(credits.to_string());
        }
    }
    Ok(AssetIndex::from_paths(paths))
}

pub fn validate_project(
    root: &Path,
    project: &Project,
    theme: &Option<Theme>,
) -> Result<ValidationReport, String> {
    let assets = asset_paths(root)?;
    let mut anim_texts = BTreeMap::new();
    for asset in list_assets(root)? {
        if asset.path.ends_with(".anim.json") {
            if let Ok(text) = std::fs::read_to_string(root.join(&asset.path)) {
                anim_texts.insert(asset.path, text);
            }
        }
    }
    let anim_sources = vn_core::animation::AnimationSources {
        texts: anim_texts,
        dims: Default::default(),
    };
    let issues = vn_core::validate::validate_with_animations(project, &assets, None, &anim_sources);
    let theme_issues = theme
        .as_ref()
        .map(|theme| vn_core::theme::validate(theme, &assets))
        .unwrap_or_default();
    Ok(ValidationReport {
        issues,
        theme_issues,
        runtime_stuck: None,
    })
}

pub fn snapshot(
    root: &Path,
    project: Project,
    theme: Option<Theme>,
    assets: Vec<AssetEntry>,
) -> Result<ProjectSnapshot, String> {
    let report = validate_project(root, &project, &theme)?;
    Ok(ProjectSnapshot {
        project,
        theme,
        assets,
        issues: report
            .issues
            .into_iter()
            .chain(report.theme_issues)
            .collect(),
    })
}

fn slug(title: &str) -> String {
    let mut slug = String::new();
    for character in title.chars() {
        if character.is_ascii_alphanumeric() {
            slug.push(character.to_ascii_lowercase());
        } else if !slug.ends_with('_') {
            slug.push('_');
        }
        if slug.len() >= 48 {
            break;
        }
    }
    let slug = slug.trim_matches('_').to_string();
    if slug.is_empty() {
        "game".to_string()
    } else {
        slug
    }
}

/// Create a minimal v2 project in `<parent>/<slug(title)>`.
pub fn create_project(
    parent: &Path,
    title: &str,
    base_width: u32,
    base_height: u32,
) -> Result<(PathBuf, ProjectSnapshot), String> {
    if title.trim().is_empty() {
        return Err("Give the project a title.".into());
    }
    if !parent.is_dir() {
        return Err(format!("`{}` is not a folder.", parent.display()));
    }
    let root = parent.join(slug(title));
    if root.exists() {
        return Err(format!(
            "`{}` already exists; choose another title or folder.",
            root.display()
        ));
    }
    std::fs::create_dir_all(root.join("characters")).map_err(|error| error.to_string())?;
    std::fs::create_dir_all(root.join("scenes")).map_err(|error| error.to_string())?;
    for dir in ["images", "audio", "fonts"] {
        std::fs::create_dir_all(root.join("assets").join(dir))
            .map_err(|error| error.to_string())?;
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
        },
        characters: BTreeMap::<String, Character>::new(),
        scenes: BTreeMap::from([(
            "start".to_string(),
            Scene {
                id: "start".into(),
                title: "Start".into(),
                graph_pos: GraphPos { x: 0.0, y: 0.0 },
                steps: Vec::new(),
                exit: Exit::End,
                enter_transition: None,
                exit_transition: None,
            },
        )]),
    };
    let theme = if base_width != 1280 || base_height != 720 {
        let mut theme = Theme::default();
        theme.screen.base_width = base_width;
        theme.screen.base_height = base_height;
        Some(theme)
    } else {
        None
    };
    write_project(&root, &project, &theme)?;
    let assets = list_assets(&root)?;
    let snapshot = snapshot(&root, project, theme, assets)?;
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
        let (root, snapshot) = create_project(&parent, "My Novel", 1920, 1080).unwrap();
        assert_eq!(snapshot.project.meta.title, "My Novel");
        assert_eq!(snapshot.project.meta.start_scene, "start");
        assert!(snapshot.project.meta.game_id.is_some());
        assert!(root.join("project.json").is_file());
        assert!(root.join("theme.json").is_file());

        let (project, theme, _assets) = read_project_dir(&root).unwrap();
        assert_eq!(project, snapshot.project);
        assert_eq!(theme.unwrap().screen.base_width, 1920);
        std::fs::remove_dir_all(&parent).ok();
    }

    #[test]
    fn save_removes_only_stale_entity_files_and_theme() {
        let parent = temp_dir("save");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "Save Test", 1280, 720).unwrap();
        std::fs::write(root.join("characters/old.json"), b"{}").unwrap();
        std::fs::write(root.join("assets/keep.txt"), b"keep").unwrap();
        assert!(!root.join("theme.json").is_file());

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
        let result = write_project(&root, &project, &None).unwrap();
        assert!(result.written.contains(&"scenes/start.json".to_string()));
        assert!(result.removed.contains(&"characters/old.json".to_string()));
        assert!(root.join("assets/keep.txt").is_file());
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
        let (project, theme, assets) = read_project_dir(&root).unwrap();
        let snapshot = snapshot(&root, project, theme, assets).unwrap();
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
    fn existing_folder_is_refused() {
        let parent = temp_dir("exists");
        std::fs::create_dir_all(parent.join("taken")).unwrap();
        let error = create_project(&parent, "Taken", 1280, 720).unwrap_err();
        assert!(error.contains("already exists"), "{error}");
        std::fs::remove_dir_all(&parent).ok();
    }

    #[test]
    fn nested_animation_sidecar_is_read_recursively() {
        let parent = temp_dir("nested-anim");
        std::fs::create_dir_all(&parent).unwrap();
        let (root, snapshot) = create_project(&parent, "Nested Anim", 1280, 720).unwrap();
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
        let report = validate_project(&root, &project, &None).unwrap();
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
}
