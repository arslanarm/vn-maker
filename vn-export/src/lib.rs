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

/// Crate version.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_version() {
        assert!(!VERSION.is_empty());
    }
}
