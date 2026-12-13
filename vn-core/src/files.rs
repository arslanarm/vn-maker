//! Reading and writing a project as an in-memory map of relative path → text.
//!
//! The core never touches the filesystem: callers (export, editor, tests) load
//! the folder themselves and pass the text files in. Asset binaries are not part
//! of the map and are ignored.

use std::collections::BTreeMap;

use serde::de::{DeserializeOwned, IntoDeserializer};
use serde::Serialize;

use crate::error::{FormatError, Result};
use crate::migrate::migrate;
use crate::model::{is_valid_id, Character, Project, ProjectMeta, Scene, FORMAT_VERSION};

const PROJECT_FILE: &str = "project.json";

/// Load a [`Project`] from its text files (`project.json`, `characters/*.json`,
/// `scenes/*.json`). Paths use forward slashes and are relative to the project
/// folder. Other paths (assets) are ignored.
///
/// Migrations run automatically based on `project.json`'s `format_version`.
pub fn from_files<I, K, V>(files: I) -> Result<Project>
where
    I: IntoIterator<Item = (K, V)>,
    K: AsRef<str>,
    V: AsRef<str>,
{
    let mut project_raw = None;
    let mut character_raw = Vec::new();
    let mut scene_raw = Vec::new();

    for (path, contents) in files {
        let path = path.as_ref();
        let contents = contents.as_ref();
        if path == PROJECT_FILE {
            let value = parse_json(path, contents)?;
            project_raw = Some(value);
        } else if let Some(id) = entity_id(path, "characters") {
            character_raw.push((
                id.to_string(),
                path.to_string(),
                parse_json(path, contents)?,
            ));
        } else if let Some(id) = entity_id(path, "scenes") {
            scene_raw.push((
                id.to_string(),
                path.to_string(),
                parse_json(path, contents)?,
            ));
        } else if path.starts_with("characters/") || path.starts_with("scenes/") {
            // A file where a `<id>.json` entity belongs is almost certainly a
            // mistake; say so rather than silently dropping it.
            return Err(FormatError::UnexpectedFile {
                path: path.to_string(),
            });
        }
    }

    let project_raw = project_raw.ok_or(FormatError::MissingProject)?;

    let from = read_version(&project_raw)?;
    if from > FORMAT_VERSION {
        return Err(FormatError::UnsupportedVersion {
            found: from,
            supported: FORMAT_VERSION,
        });
    }

    let meta: ProjectMeta = deserialize(PROJECT_FILE, migrate(project_raw, from)?)?;
    check_id("project.json (start_scene)", &meta.start_scene)?;

    let mut characters = BTreeMap::new();
    for (file_id, path, value) in character_raw {
        let character: Character = deserialize(&path, migrate(value, from)?)?;
        check_file_id(&path, &file_id, &character.id)?;
        characters.insert(character.id.clone(), character);
    }

    let mut scenes = BTreeMap::new();
    for (file_id, path, value) in scene_raw {
        let scene: Scene = deserialize(&path, migrate(value, from)?)?;
        check_file_id(&path, &file_id, &scene.id)?;
        scenes.insert(scene.id.clone(), scene);
    }

    Ok(Project {
        meta,
        characters,
        scenes,
    })
}

/// Serialise a project to its text files. Deterministic: pretty JSON, struct
/// key order, sorted ids and map keys, trailing newline.
pub fn to_files(project: &Project) -> Result<BTreeMap<String, String>> {
    let mut files = BTreeMap::new();
    files.insert(
        PROJECT_FILE.to_string(),
        to_pretty(PROJECT_FILE, &project.meta)?,
    );
    for (id, character) in &project.characters {
        check_entity(id, &character.id, "characters")?;
        files.insert(
            format!("characters/{id}.json"),
            to_pretty(&format!("characters/{id}.json"), character)?,
        );
    }
    for (id, scene) in &project.scenes {
        check_entity(id, &scene.id, "scenes")?;
        files.insert(
            format!("scenes/{id}.json"),
            to_pretty(&format!("scenes/{id}.json"), scene)?,
        );
    }
    Ok(files)
}

/// Defense in depth for callers that build a [`Project`] in memory: the map
/// key becomes a path component, so it must be a safe id equal to the value's
/// own id. Deserialisation checks this too.
fn check_entity(id: &str, entity_id: &str, folder: &str) -> Result<()> {
    let path = format!("{folder}/{id}.json");
    if !is_valid_id(id) {
        return Err(FormatError::InvalidId {
            path,
            id: id.to_string(),
        });
    }
    if id != entity_id {
        return Err(FormatError::IdMismatch {
            path,
            expected: id.to_string(),
            found: entity_id.to_string(),
        });
    }
    Ok(())
}

impl Project {
    /// See [`from_files`].
    pub fn from_files<I, K, V>(files: I) -> Result<Project>
    where
        I: IntoIterator<Item = (K, V)>,
        K: AsRef<str>,
        V: AsRef<str>,
    {
        from_files(files)
    }

    /// See [`to_files`].
    pub fn to_files(&self) -> Result<BTreeMap<String, String>> {
        to_files(self)
    }
}

fn parse_json(path: &str, contents: &str) -> Result<serde_json::Value> {
    serde_json::from_str(contents).map_err(|e| FormatError::Parse {
        path: path.to_string(),
        message: e.to_string(),
    })
}

fn read_version(project: &serde_json::Value) -> Result<u32> {
    match project.get("format_version") {
        None => Ok(0),
        Some(value) => value
            .as_u64()
            .map(|n| n.min(u32::MAX as u64) as u32)
            .ok_or_else(|| FormatError::Parse {
                path: PROJECT_FILE.to_string(),
                message: format!(
                    "field `format_version` must be a non-negative integer, got {value}"
                ),
            }),
    }
}

fn deserialize<T: DeserializeOwned>(path: &str, value: serde_json::Value) -> Result<T> {
    let deserializer = value.into_deserializer();
    serde_path_to_error::deserialize(deserializer).map_err(|e| {
        let field_path = e.path().to_string();
        let inner = e.into_inner().to_string();
        let message = if field_path.is_empty() {
            inner
        } else {
            format!("{field_path}: {inner}")
        };
        FormatError::Parse {
            path: path.to_string(),
            message,
        }
    })
}

fn to_pretty<T: Serialize>(path: &str, value: &T) -> Result<String> {
    let mut text = serde_json::to_string_pretty(value).map_err(|e| FormatError::Serialize {
        path: path.to_string(),
        message: e.to_string(),
    })?;
    text.push('\n');
    Ok(text)
}

/// The id encoded in `characters/<id>.json` or `scenes/<id>.json`.
fn entity_id<'a>(path: &'a str, dir: &str) -> Option<&'a str> {
    let rest = path.strip_prefix(dir)?.strip_prefix('/')?;
    let stem = rest.strip_suffix(".json")?;
    (!stem.is_empty() && !stem.contains('/') && !stem.contains('\\')).then_some(stem)
}

fn check_id(path: &str, id: &str) -> Result<()> {
    if is_valid_id(id) {
        Ok(())
    } else {
        Err(FormatError::InvalidId {
            path: path.to_string(),
            id: id.to_string(),
        })
    }
}

fn check_file_id(path: &str, file_id: &str, content_id: &str) -> Result<()> {
    check_id(path, content_id)?;
    check_id(path, file_id)?;
    if file_id == content_id {
        Ok(())
    } else {
        Err(FormatError::IdMismatch {
            path: path.to_string(),
            expected: file_id.to_string(),
            found: content_id.to_string(),
        })
    }
}
