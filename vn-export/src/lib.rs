//! VN-Maker export: packs a project into a game bundle.
//!
//! Wave 3 provides the bundle itself ([`pack_project`] / [`pack_project_dir`]);
//! combining it with a prebuilt player per target (Linux/Windows/macOS/web) and
//! the MP3/font pipeline land in wave 4.
//!
//! The archive mechanics (and the reader used by the player) live in
//! `vn_core::bundle`, so `vn-player` depends only on `vn-core` and never on this
//! crate's export toolchain.

use std::collections::BTreeMap;
use std::path::Path;

pub use vn_core::bundle::{
    Bundle, BundleEntry, BundleError, BundleManifest, BUNDLE_VERSION, MANIFEST_PATH,
};

/// Pack a project's files (relative path → bytes) into a `game.vnb` bundle.
/// The project is loaded first, so an invalid project is refused.
pub fn pack_project(files: BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>, BundleError> {
    vn_core::bundle::pack(&files)
}

/// Read a project folder from disk and pack it. Only `project.json`,
/// `characters/`, `scenes/` and `assets/` are included (READMEs, ASSETS.md etc.
/// are not part of the game).
pub fn pack_project_dir(root: impl AsRef<Path>) -> Result<Vec<u8>, BundleError> {
    let root = root.as_ref();
    let mut files = BTreeMap::new();
    collect_files(root, root, &mut files)?;
    pack_project(files)
}

fn collect_files(
    root: &Path,
    dir: &Path,
    out: &mut BTreeMap<String, Vec<u8>>,
) -> Result<(), BundleError> {
    let entries = std::fs::read_dir(dir).map_err(|error| BundleError::Io {
        message: format!("{}: {error}", dir.display()),
    })?;
    for entry in entries {
        let entry = entry.map_err(|error| BundleError::Io {
            message: format!("{}: {error}", dir.display()),
        })?;
        let path = entry.path();
        let file_type = entry.file_type().map_err(|error| BundleError::Io {
            message: format!("{}: {error}", path.display()),
        })?;
        if file_type.is_dir() {
            collect_files(root, &path, out)?;
        } else if file_type.is_file() {
            if is_os_junk(path.file_name().and_then(|name| name.to_str())) {
                continue;
            }
            let relative = relative_path(root, &path)?;
            if !should_pack(&relative) {
                continue;
            }
            let bytes = std::fs::read(&path).map_err(|error| BundleError::Io {
                message: format!("{}: {error}", path.display()),
            })?;
            out.insert(relative, bytes);
        }
    }
    Ok(())
}

fn relative_path(root: &Path, path: &Path) -> Result<String, BundleError> {
    let relative = path.strip_prefix(root).map_err(|_| BundleError::Io {
        message: format!("{} is outside {}", path.display(), root.display()),
    })?;
    let parts: Vec<String> = relative
        .components()
        .map(|component| component.as_os_str().to_string_lossy().into_owned())
        .collect();
    Ok(parts.join("/"))
}

fn should_pack(path: &str) -> bool {
    path == "project.json"
        || path.starts_with("characters/")
        || path.starts_with("scenes/")
        || path.starts_with("assets/")
}

/// OS metadata that artists' machines drop into asset folders.
fn is_os_junk(name: Option<&str>) -> bool {
    match name {
        None => true,
        Some(name) => {
            name.starts_with('.')
                || name.eq_ignore_ascii_case("Thumbs.db")
                || name.eq_ignore_ascii_case("desktop.ini")
        }
    }
}

/// Crate version.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn exposes_version() {
        assert!(!VERSION.is_empty());
    }

    #[test]
    fn pack_project_dir_skips_os_junk() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root =
            std::env::temp_dir().join(format!("vn-export-junk-{}-{unique}", std::process::id()));
        let assets = root.join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        std::fs::create_dir_all(root.join("scenes")).unwrap();
        std::fs::write(
            root.join("project.json"),
            r#"{"format_version":1,"title":"T","start_scene":"s"}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("scenes/s.json"),
            r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#,
        )
        .unwrap();
        std::fs::write(assets.join("bg.png"), b"png").unwrap();
        std::fs::write(assets.join(".DS_Store"), b"junk").unwrap();
        std::fs::write(assets.join("Thumbs.db"), b"junk").unwrap();
        std::fs::write(assets.join("._bg.png"), b"junk").unwrap();

        let bytes = pack_project_dir(&root).unwrap();
        let bundle = Bundle::open(&bytes).unwrap();
        assert_eq!(bundle.asset("assets/bg.png"), Some(&b"png"[..]));
        assert_eq!(bundle.asset("assets/.DS_Store"), None);
        assert_eq!(bundle.asset("assets/Thumbs.db"), None);
        assert_eq!(bundle.asset("assets/._bg.png"), None);

        std::fs::remove_dir_all(&root).unwrap();
    }
}
