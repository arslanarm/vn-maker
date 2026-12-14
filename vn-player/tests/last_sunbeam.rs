//! `examples/last-sunbeam`: valid v4 project and both scripted endings.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::bundle::Bundle;
use vn_core::theme::Theme;
use vn_player::headless::{run, Outcome};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/last-sunbeam")
}

fn collect(root: &Path, dir: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let entry = entry.unwrap();
        let path = entry.path();
        if path.is_dir() {
            collect(root, &path, out);
        } else {
            let relative = path
                .strip_prefix(root)
                .unwrap()
                .components()
                .map(|component| component.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            out.insert(relative, std::fs::read(&path).unwrap());
        }
    }
}

fn files() -> BTreeMap<String, Vec<u8>> {
    let root = root();
    let mut files = BTreeMap::new();
    collect(&root, &root, &mut files);
    files
}

fn bundle() -> Bundle {
    let files = files();
    let bytes = vn_export::pack_project(files).expect("last-sunbeam packs");
    Bundle::open(&bytes).expect("last-sunbeam bundle opens")
}

#[test]
fn project_and_theme_validate_without_issues() {
    let root = root();
    let files = files();
    let text: BTreeMap<String, String> = files
        .iter()
        .filter(|(path, _)| path.ends_with(".json"))
        .map(|(path, bytes)| (path.clone(), String::from_utf8(bytes.clone()).unwrap()))
        .collect();
    let project = vn_core::Project::from_files(text).unwrap();
    let assets = vn_core::AssetIndex::from_paths(
        files
            .keys()
            .filter(|path| {
                path.starts_with("assets/") || *path == "CREDITS.md" || *path == "ASSETS.md"
            })
            .cloned(),
    );
    let issues = vn_core::validate::validate(&project, &assets);
    assert!(issues.is_empty(), "project issues: {issues:#?}");
    let theme =
        Theme::from_json(std::str::from_utf8(files.get("theme.json").unwrap()).unwrap()).unwrap();
    let theme_issues = vn_core::theme::validate(&theme, &assets);
    assert!(theme_issues.is_empty(), "theme issues: {theme_issues:#?}");
    assert!(root.join("ASSETS.md").is_file());
}

#[test]
fn both_ending_paths_are_reachable() {
    let bundle = bundle();
    for (choices, ending) in [
        (&[0usize][..], "Концовка 1: Вечный полдень"),
        (&[1, 0], "Концовка 2: Покоритель порогов"),
        (&[1, 1], "Концовка 1: Вечный полдень"),
    ] {
        let report = run(&bundle, None, choices).expect("headless run");
        assert_eq!(report.outcome, Outcome::End, "{choices:?}");
        assert!(
            report.text().contains(ending),
            "{choices:?}: {}",
            report.text()
        );
    }
}
