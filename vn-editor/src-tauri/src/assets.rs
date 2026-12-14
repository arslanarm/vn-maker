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
        let inside = opened.file(licence).expect("licence is in the bundle");
        assert!(String::from_utf8_lossy(inside).contains("licence-one"));
        assert!(String::from_utf8_lossy(inside).contains("licence-two"));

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
}
