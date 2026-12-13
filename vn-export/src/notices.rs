//! Generate `THIRD_PARTY.txt` for a player template from `cargo metadata` and
//! `cargo tree` (see the wave-4 export task). Run at template build time by
//! `scripts/build-player.sh`, so it is not needed on an artist's machine.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::process::Command;

const MIT_TEXT: &str = include_str!("notices/mit.txt");
const APACHE_TEXT: &str = include_str!("notices/apache-2.0.txt");

/// Write third-party notices for the `vn-player` dependency graph built for
/// `target_triple` (e.g. `x86_64-unknown-linux-gnu`) to `out`.
pub fn generate(target_triple: &str, out: &Path) -> Result<(), String> {
    generate_for("vn-player", &["runtime"], target_triple, out)
}

/// Write notices for an arbitrary workspace package's normal dependency graph.
/// Used for the editor (`vn-editor`, no features), whose Tauri tree contains
/// MPL-2.0 crates (allowed only there, with these notices).
pub fn generate_for(
    package: &str,
    features: &[&str],
    target_triple: &str,
    out: &Path,
) -> Result<(), String> {
    let root = workspace_root();
    let mut args = vec!["tree".to_string(), "-p".to_string(), package.to_string()];
    if !features.is_empty() {
        args.push("--features".into());
        args.push(features.join(","));
    }
    args.extend(
        [
            "--target",
            target_triple,
            "-e",
            "normal",
            "--prefix",
            "none",
        ]
        .into_iter()
        .map(str::to_string),
    );
    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let tree = cargo(&root, &arg_refs)?;

    let mut wanted: BTreeSet<(String, String)> = BTreeSet::new();
    for line in tree.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('[') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let Some(name) = parts.next() else { continue };
        let Some(version) = parts.next() else {
            continue;
        };
        let version = version.strip_prefix('v').unwrap_or(version);
        if name.starts_with("vn-") || name == "vn-player" {
            continue;
        }
        wanted.insert((name.to_string(), version.to_string()));
    }

    let metadata_json = cargo(&root, &["metadata", "--format-version", "1"])?;
    let metadata: serde_json::Value = serde_json::from_str(&metadata_json)
        .map_err(|e| format!("cannot parse cargo metadata: {e}"))?;
    let packages = metadata
        .get("packages")
        .and_then(|value| value.as_array())
        .ok_or("cargo metadata has no packages")?;

    struct Info {
        license: String,
        texts: Vec<String>,
        repository: Option<String>,
    }
    let mut infos: BTreeMap<(String, String), Info> = BTreeMap::new();
    for package in packages {
        let name = package.get("name").and_then(|v| v.as_str()).unwrap_or("");
        let version = package
            .get("version")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let key = (name.to_string(), version.to_string());
        if !wanted.contains(&key) {
            continue;
        }
        let license = package
            .get("license")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown")
            .to_string();
        let repository = package
            .get("repository")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let manifest = PathBuf::from(
            package
                .get("manifest_path")
                .and_then(|v| v.as_str())
                .unwrap_or(""),
        );
        let dir = manifest.parent().unwrap_or(Path::new("."));
        let texts = license_texts(dir, package.get("license_file").and_then(|v| v.as_str()));
        infos.insert(
            key,
            Info {
                license,
                texts,
                repository,
            },
        );
    }

    // Deduplicate identical licence texts (many crates share Apache-2.0).
    let mut text_by_hash: BTreeMap<String, usize> = BTreeMap::new();
    let mut unique_texts: Vec<(Vec<String>, String)> = Vec::new();
    let mut list = String::new();
    let _ = writeln!(
        list,
        "Third-party notices for {package} ({target_triple})\n\
         Generated from `cargo tree -p {package} --target {target_triple}` \
         and `cargo metadata`.\n"
    );

    for ((name, version), info) in &infos {
        let _ = writeln!(list, "{name} {version} — {}", info.license);
        if info.texts.is_empty() {
            match &info.repository {
                Some(url) => {
                    let _ = writeln!(
                        list,
                        "  (no licence file in the crate; see {url} or crates.io)"
                    );
                }
                None => {
                    let _ = writeln!(list, "  (no licence file in the crate)");
                }
            }
        }
        for text in &info.texts {
            let hash = vn_core::bundle::content_hash(text.as_bytes());
            let label = format!("{name} {version}");
            match text_by_hash.get(&hash).copied() {
                Some(index) => unique_texts[index].0.push(label),
                None => {
                    text_by_hash.insert(hash, unique_texts.len());
                    unique_texts.push((vec![label], text.clone()));
                }
            }
        }
    }

    let mut body = String::new();
    body.push_str(&list);
    body.push_str("\nThird-party licence texts\n=========================\n");
    for (names, text) in &unique_texts {
        let _ = writeln!(body, "\n----- {} -----\n", names.join(", "));
        body.push_str(text.trim_end());
        body.push('\n');
    }
    let _ = writeln!(
        body,
        "\n----- Standard MIT License -----\n{}",
        MIT_TEXT.trim_end()
    );
    let _ = writeln!(
        body,
        "\n----- Standard Apache License 2.0 -----\n{}",
        APACHE_TEXT.trim_end()
    );

    if let Some(parent) = out.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("cannot create {}: {e}", parent.display()))?;
    }
    std::fs::write(out, body).map_err(|e| format!("cannot write {}: {e}", out.display()))
}

fn license_texts(dir: &Path, declared: Option<&str>) -> Vec<String> {
    let mut paths = Vec::new();
    if let Some(declared) = declared {
        let path = dir.join(declared);
        if path.is_file() {
            paths.push(path);
        }
    }
    if paths.is_empty() {
        if let Ok(entries) = std::fs::read_dir(dir) {
            let mut found: Vec<PathBuf> = entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| path.is_file())
                .filter(|path| {
                    let name = path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_ascii_uppercase();
                    name.starts_with("LICENSE")
                        || name.starts_with("LICENCE")
                        || name.starts_with("COPYING")
                        || name == "UNLICENSE"
                })
                .collect();
            found.sort();
            paths.extend(found);
        }
    }
    paths
        .into_iter()
        .filter_map(|path| std::fs::read(&path).ok())
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .collect()
}

fn workspace_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn cargo(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new(std::env::var("CARGO").unwrap_or_else(|_| "cargo".to_string()))
        .current_dir(root)
        .args(args)
        .output()
        .map_err(|e| format!("cannot run cargo {}: {e}", args.join(" ")))?;
    if !output.status.success() {
        return Err(format!(
            "cargo {} failed: {}",
            args.join(" "),
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    String::from_utf8(output.stdout).map_err(|e| format!("cargo output is not UTF-8: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn licence_texts_are_embedded() {
        assert!(MIT_TEXT.contains("MIT License"));
        assert!(APACHE_TEXT.contains("Apache License"));
    }
}
