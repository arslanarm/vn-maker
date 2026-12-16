//! Native baseline for the wasm smoke: validate a project folder and print the
//! same JSON arrays the wasm exports return.

use std::collections::BTreeMap;
use std::path::Path;

use vn_core::screens::Screens;
use vn_core::theme;
use vn_core::{validate, AssetIndex, Project};

fn main() {
    let mut args = std::env::args().skip(1);
    let root = args.next().expect("usage: validate_demo <project-dir>");
    let root = Path::new(&root);

    let mut files = BTreeMap::new();
    for (name, path) in [
        ("project.json", root.join("project.json")),
        ("theme.json", root.join("theme.json")),
    ] {
        if let Ok(text) = std::fs::read_to_string(&path) {
            files.insert(name.to_string(), text);
        }
    }
    for folder in ["characters", "scenes"] {
        let dir = root.join(folder);
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("json") {
                let text = std::fs::read_to_string(&path).unwrap();
                files.insert(
                    format!(
                        "{folder}/{}.json",
                        path.file_stem().unwrap().to_string_lossy()
                    ),
                    text,
                );
            }
        }
    }

    let project = Project::from_files(&files).unwrap();
    let mut assets = Vec::new();
    walk(&root.join("assets"), "assets", &mut assets);
    assets.sort();
    let index = AssetIndex::from_paths(assets);

    println!(
        "{}",
        serde_json::to_string(&validate(&project, &index)).unwrap()
    );
    let theme = match std::fs::read_to_string(root.join("theme.json")) {
        Ok(text) => match theme::Theme::from_json(&text) {
            Ok(theme) => theme::validate(&theme, &index),
            Err(error) => {
                println!(
                    "{}",
                    serde_json::to_string(&[theme::parse_error_issue(&error.to_string())]).unwrap()
                );
                return;
            }
        },
        Err(_) => Vec::new(),
    };
    println!("{}", serde_json::to_string(&theme).unwrap());
    let screens_text = std::fs::read_to_string(root.join("screens.json")).ok();
    let screens = match screens_text.as_deref() {
        Some(text) if !text.trim().is_empty() => match Screens::from_json(text) {
            Ok(screens) => vn_core::screens::validate(&screens, &project, &index),
            Err(error) => {
                println!("{}", serde_json::json!({"error": error.to_string()}));
                return;
            }
        },
        _ => Vec::new(),
    };
    println!("{}", serde_json::to_string(&screens).unwrap());
}

fn walk(dir: &Path, relative: &str, paths: &mut Vec<String>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let next = format!("{relative}/{name}");
        if path.is_dir() {
            walk(&path, &next, paths);
        } else {
            paths.push(next);
        }
    }
}
