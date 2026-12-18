//! One template search order for the editor.
//!
//! Production builds carry `templates/` as a Tauri resource; developers use
//! `VN_EDITOR_TEMPLATES` or a checkout's `dist/templates`. The pure `find`
//! function is unit-tested; `for_app` only supplies the real paths.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use tauri::Manager;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SearchResult {
    pub path: Option<PathBuf>,
    /// Every candidate checked, in order (including those after a match).
    pub checked: Vec<PathBuf>,
}

fn push_dist_templates(out: &mut Vec<PathBuf>, cwd: &Path) {
    let mut here = Some(cwd);
    while let Some(dir) = here {
        out.push(dir.join("dist/templates"));
        // A checkout boundary: don't search outside the repository.
        if dir.join(".git").exists() {
            break;
        }
        here = dir.parent();
    }
}

fn candidates(
    resource_dir: Option<&Path>,
    env: Option<&OsStr>,
    cwd: &Path,
    manifest_dir: &Path,
    debug: bool,
) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if debug {
        // `target/debug/templates` is a copied resource and goes stale when
        // `scripts/build-player.sh` rebuilds the checkout's `dist/templates`.
        if let Some(env) = env {
            out.push(PathBuf::from(env));
        }
        push_dist_templates(&mut out, cwd);
        out.push(manifest_dir.join("../../dist/templates"));
        if let Some(resources) = resource_dir {
            out.push(resources.join("templates"));
        }
    } else {
        if let Some(resources) = resource_dir {
            out.push(resources.join("templates"));
        }
        if let Some(env) = env {
            out.push(PathBuf::from(env));
        }
        push_dist_templates(&mut out, cwd);
    }
    out
}

fn find_in(
    resource_dir: Option<&Path>,
    env: Option<&OsStr>,
    cwd: &Path,
    manifest_dir: &Path,
    debug: bool,
) -> SearchResult {
    let checked = candidates(resource_dir, env, cwd, manifest_dir, debug);
    let path = checked.iter().find(|path| path.is_dir()).cloned();
    SearchResult { path, checked }
}

/// Search order. Release: resources → `VN_EDITOR_TEMPLATES` → `dist/templates`
/// in the current directory and its ancestors. Debug: `VN_EDITOR_TEMPLATES` →
/// checkout `dist/templates` (cwd ancestors, then manifest) → copied resources.
pub fn find(
    resource_dir: Option<&Path>,
    env: Option<&OsStr>,
    cwd: &Path,
    manifest_dir: &Path,
) -> SearchResult {
    find_in(resource_dir, env, cwd, manifest_dir, cfg!(debug_assertions))
}

pub fn for_app(app: &tauri::AppHandle) -> SearchResult {
    let resources = app.path().resource_dir().ok();
    let env = std::env::var_os("VN_EDITOR_TEMPLATES");
    let cwd = std::env::current_dir().unwrap_or_default();
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    find(resources.as_deref(), env.as_deref(), &cwd, &manifest)
}

/// Path plus a plain-language error naming every checked location.
pub fn for_app_or_error(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let result = for_app(app);
    if let Some(path) = result.path {
        return Ok(path);
    }
    let locations: Vec<String> = result
        .checked
        .iter()
        .map(|path| format!("  - {}", path.display()))
        .collect();
    let fix = if cfg!(debug_assertions) {
        "Run scripts/build-player.sh linux web windows from the repository root."
    } else {
        "Reinstall the editor; the bundled templates are missing."
    };
    Err(format!(
        "Player export templates were not found. Checked:\n{}\n{fix}",
        locations.join("\n")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "vn-templates-{name}-{}-{nanos}",
            std::process::id()
        ))
    }

    #[test]
    fn release_keeps_resources_first_and_debug_prefers_checkout_dist() {
        let root = temp("order");
        let resource = root.join("resource");
        let env = root.join("env");
        let manifest = root.join("manifest");
        let repo = root.join("repo");
        for dir in [
            &resource,
            &env,
            &manifest.join("../../dist/templates"),
            &repo.join("dist/templates"),
        ] {
            std::fs::create_dir_all(dir.join("templates")).ok();
        }
        std::fs::create_dir_all(resource.join("templates")).unwrap();
        std::fs::create_dir_all(repo.join(".git")).unwrap();
        std::fs::create_dir_all(repo.join("dist/templates")).unwrap();

        let release = find_in(
            Some(&resource),
            Some(env.as_os_str()),
            &repo,
            &manifest,
            false,
        );
        assert_eq!(release.path, Some(resource.join("templates")));
        assert_eq!(release.checked[0], resource.join("templates"));

        let debug = find_in(Some(&resource), None, &repo, &manifest, true);
        assert_eq!(debug.path, Some(repo.join("dist/templates")));
        assert!(debug.checked.contains(&resource.join("templates")));

        let env_wins = find_in(
            Some(&resource),
            Some(env.as_os_str()),
            &repo,
            &manifest,
            true,
        );
        assert_eq!(env_wins.path, Some(env));
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn debug_uses_manifest_dist_when_cwd_is_outside_the_checkout() {
        let root = temp("manifest-priority");
        let resource = root.join("resource");
        let manifest_root = temp("manifest");
        let manifest = manifest_root.join("m/deep");
        let outside = root.join("outside");
        std::fs::create_dir_all(resource.join("templates")).unwrap();
        std::fs::create_dir_all(outside.join(".git")).unwrap();
        std::fs::create_dir_all(&manifest).unwrap();
        std::fs::create_dir_all(manifest_root.join("dist/templates")).unwrap();

        let debug = find_in(Some(&resource), None, &outside, &manifest, true);
        assert_eq!(
            debug.path.map(|path| std::fs::canonicalize(path).unwrap()),
            Some(std::fs::canonicalize(manifest_root.join("dist/templates")).unwrap())
        );
        let release = find_in(Some(&resource), None, &outside, &manifest, false);
        assert_eq!(release.path, Some(resource.join("templates")));
        std::fs::remove_dir_all(root).ok();
        std::fs::remove_dir_all(manifest_root).ok();
    }

    #[test]
    fn env_then_cwd_ancestors_then_manifest() {
        let root = temp("fallback");
        let env = root.join("env-templates");
        let repo = root.join("repo");
        let nested = repo.join("vn-editor/ui");
        let manifest_root = temp("manifest");
        let manifest = manifest_root.join("m/deep");
        std::fs::create_dir_all(&env).unwrap();
        std::fs::create_dir_all(repo.join(".git")).unwrap();
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::create_dir_all(repo.join("dist/templates")).unwrap();
        std::fs::create_dir_all(&manifest).unwrap();
        std::fs::create_dir_all(manifest_root.join("dist/templates")).unwrap();

        assert_eq!(
            find(None, Some(env.as_os_str()), &nested, &manifest).path,
            Some(env.clone())
        );
        assert_eq!(
            find(None, None, &nested, &manifest).path,
            Some(repo.join("dist/templates"))
        );

        std::fs::remove_dir_all(&env).ok();
        std::fs::remove_dir_all(repo.join("dist/templates")).ok();
        #[cfg(debug_assertions)]
        assert_eq!(
            find(None, None, &nested, &manifest)
                .path
                .map(|path| std::fs::canonicalize(path).unwrap()),
            Some(std::fs::canonicalize(manifest_root.join("dist/templates")).unwrap())
        );
        std::fs::remove_dir_all(root).ok();
        std::fs::remove_dir_all(manifest_root).ok();
    }

    #[test]
    fn missing_templates_report_every_checked_path() {
        let root = temp("missing");
        let result = find(None, None, &root, &root);
        assert!(result.checked.len() >= 2);
        assert!(result
            .checked
            .iter()
            .any(|path| path == &root.join("dist/templates")));
        std::fs::remove_dir_all(root).ok();
    }
}
