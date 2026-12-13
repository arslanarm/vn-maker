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

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImportReport {
    pub imported: Vec<String>,
    pub skipped: Vec<String>,
    pub errors: Vec<String>,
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
    }
    for (scene_id, scene) in &project.scenes {
        for (index, step) in scene.steps.iter().enumerate() {
            let field = match step {
                Step::Background { asset: path, .. } if path == asset => Some("background"),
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

fn collision_name(dir: &Path, name: &str) -> String {
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("asset");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
    let mut candidate = name.to_string();
    let mut index = 2;
    while dir.join(&candidate).exists() {
        candidate = if ext.is_empty() {
            format!("{stem}_{index}")
        } else {
            format!("{stem}_{index}.{ext}")
        };
        index += 1;
    }
    candidate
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
    let dir = root.join(folder);
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let name = collision_name(&dir, name);
    let relative = format!("{folder}/{name}");
    if !asset_path_ok(&relative) {
        return Err(format!("`{relative}` is not a safe asset path"));
    }
    let target = root.join(&relative);
    std::fs::write(&target, bytes)
        .map_err(|error| format!("cannot write `{}`: {error}", target.display()))?;
    report.imported.push(relative.clone());
    Ok(relative)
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
        for (name, bytes) in fonts {
            match write_one(root, folder, &name, &bytes, &mut report) {
                Ok(font_path) => {
                    let stem = Path::new(&font_path)
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("font");
                    let licence_name = format!("{stem}_LICENSE.txt");
                    let licence_bytes = licences[0].1.clone();
                    if let Err(error) =
                        write_one(root, folder, &licence_name, &licence_bytes, &mut report)
                    {
                        report.errors.push(error);
                    }
                }
                Err(error) => report.errors.push(error),
            }
        }
    }

    Ok(report)
}

pub fn delete(
    root: &Path,
    project: &Project,
    asset: &str,
    force: bool,
) -> Result<DeleteReport, String> {
    if !asset_path_ok(asset) {
        return Err(format!("`{asset}` is not a safe asset path"));
    }
    let references = references(project, asset);
    if !references.is_empty() && !force {
        return Ok(DeleteReport {
            removed: false,
            references,
        });
    }
    let path = root.join(asset);
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            Err(format!("`{asset}` is a symlink; refusing to delete it"))
        }
        Ok(meta) if meta.is_file() => {
            std::fs::remove_file(&path)
                .map_err(|error| format!("cannot delete `{asset}`: {error}"))?;
            Ok(DeleteReport {
                removed: true,
                references,
            })
        }
        Ok(_) => Err(format!("`{asset}` is not a file")),
        Err(error) => Err(format!("cannot find `{asset}`: {error}")),
    }
}

pub fn rename(
    root: &Path,
    project: &Project,
    asset: &str,
    new_name: &str,
) -> Result<RenameReport, String> {
    if !asset_path_ok(asset) {
        return Err(format!("`{asset}` is not a safe asset path"));
    }
    if !bare_name(new_name) {
        return Err("The new name must be a bare file name (no folders).".into());
    }
    let old = root.join(asset);
    let meta = std::fs::symlink_metadata(&old)
        .map_err(|error| format!("cannot find `{asset}`: {error}"))?;
    if meta.file_type().is_symlink() {
        return Err("Refusing to rename a symlink.".into());
    }
    let parent = Path::new(asset)
        .parent()
        .and_then(|path| path.to_str())
        .ok_or_else(|| format!("`{asset}` has no folder"))?;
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
    if target.exists() {
        return Err(format!("`{new_asset}` already exists"));
    }
    std::fs::rename(&old, &target).map_err(|error| format!("cannot rename `{asset}`: {error}"))?;
    Ok(RenameReport {
        asset: new_asset,
        references: references(project, asset),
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
            ],
        )
        .unwrap();
        assert_eq!(report.imported[0], "assets/fonts/game.otf");
        assert!(report
            .imported
            .iter()
            .any(|path| path.ends_with("game_LICENSE.txt")));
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
                    }],
                    exit: vn_core::Exit::End,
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
                    }],
                    exit: vn_core::Exit::End,
                },
            )]
            .into(),
            ..empty_project()
        };
        let refs = references(&project, "assets/images/bg.png");
        assert_eq!(refs, vec!["scene `start`, step 1 (background)"]);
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
}
