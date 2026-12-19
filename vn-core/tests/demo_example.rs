//! `examples/demo` must always load as a valid v1 project and reference real
//! asset files. Guards the format against silent breakage.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::theme::{Theme, THEME_FILE};
use vn_core::{Exit, Project, Step};

fn demo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo")
}

fn collect_json(dir: &Path, root: &Path, out: &mut BTreeMap<String, String>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            collect_json(&path, root, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("json") {
            let relative = path.strip_prefix(root).unwrap();
            let key = relative
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            out.insert(key, std::fs::read_to_string(&path).unwrap());
        }
    }
}

fn demo_files() -> BTreeMap<String, String> {
    let root = demo_root();
    let mut files = BTreeMap::new();
    collect_json(&root, &root, &mut files);
    files
}

#[test]
fn demo_loads_and_round_trips() {
    let on_disk = demo_files();
    let project = Project::from_files(on_disk.clone()).unwrap();

    assert_eq!(project.meta.title, "Крыша");
    assert_eq!(project.meta.game_id.as_deref(), Some("krysha_demo"));
    assert_eq!(project.characters.len(), 2);
    assert_eq!(project.scenes.len(), 3);
    assert!(project.scene(&project.meta.start_scene).is_some());

    let rooftop = project.scene("rooftop").unwrap();
    assert!(matches!(rooftop.exit, Exit::Choice { .. }));
    assert!(matches!(project.scene("hallway").unwrap().exit, Exit::End));

    // Opening and saving an untouched project must not create a git diff.
    // `theme.json` is a separate document (not part of `Project`), checked below.
    let project_only: BTreeMap<_, _> = on_disk
        .iter()
        .filter(|(path, _)| {
            path.as_str() != THEME_FILE
                && path.as_str() != vn_core::screens::SCREENS_FILE
                && path.as_str() != "screens.full.json"
                && path.as_str() != "theme-adv.json"
        })
        .map(|(path, text)| (path.clone(), text.clone()))
        .collect();
    let files = project.to_files().unwrap();
    // The demo stays a v9 project (#itrtuxc5): saving it changes only the
    // version line of project.json.
    let mut expected = project_only.clone();
    let meta = expected.get_mut("project.json").unwrap();
    assert!(meta.contains("\"format_version\": 9,"), "{meta}");
    *meta = meta.replace(
        "\"format_version\": 9,",
        &format!("\"format_version\": {},", vn_core::FORMAT_VERSION),
    );
    assert_eq!(files, expected);

    let reparsed = Project::from_files(files.clone()).unwrap();
    assert_eq!(project, reparsed);
    assert_eq!(files, reparsed.to_files().unwrap());
}

#[test]
fn demo_theme_parses_is_canonical_and_validates() {
    let on_disk = demo_files();
    let text = on_disk.get(THEME_FILE).expect("demo has a theme.json");
    let theme = Theme::from_json(text).unwrap();
    let canonical = theme.to_json().unwrap();
    let reparsed = Theme::from_json(&canonical).unwrap();
    assert_eq!(theme, reparsed);
    assert_eq!(canonical, reparsed.to_json().unwrap());

    let root = demo_root();
    let mut assets = Vec::new();
    fn walk(dir: &Path, root: &Path, out: &mut Vec<String>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, root, out);
            } else if path.is_file() {
                out.push(
                    path.strip_prefix(root)
                        .unwrap()
                        .components()
                        .map(|c| c.as_os_str().to_string_lossy().into_owned())
                        .collect::<Vec<_>>()
                        .join("/"),
                );
            }
        }
    }
    walk(&root.join("assets"), &root, &mut assets);
    let issues = vn_core::theme::validate(&theme, &vn_core::AssetIndex::from_paths(assets));
    assert!(issues.is_empty(), "theme issues: {issues:?}");
}

#[test]
fn demo_assets_exist() {
    let root = demo_root();
    let project = Project::from_files(demo_files()).unwrap();

    let mut assets = Vec::new();
    for character in project.characters.values() {
        assets.extend(character.expressions.values().cloned());
    }
    for scene in project.scenes.values() {
        for step in &scene.steps {
            match step {
                Step::Background { asset, .. }
                | Step::Sound { asset, .. }
                | Step::Music {
                    asset: Some(asset), ..
                } => assets.push(asset.clone()),
                _ => {}
            }
        }
    }

    assert!(!assets.is_empty());
    for asset in assets {
        let path = root.join(&asset);
        assert!(path.is_file(), "missing asset `{asset}` at {path:?}");
    }
}

#[test]
fn demo_adv_theme_parses_validates_and_uses_adv_drawer() {
    use vn_core::theme::{DialogueMode, QuickMode};
    let root = demo_root();
    let text = std::fs::read_to_string(root.join("theme-adv.json")).unwrap();
    let theme = Theme::from_json(&text).unwrap();
    assert_eq!(theme.dialogue.mode, DialogueMode::Adv);
    assert_eq!(theme.quick_bar.mode, QuickMode::Drawer);
    assert!(theme.dialogue.adv.continue_indicator.pulse);
    let canonical = theme.to_json().unwrap();
    assert_eq!(Theme::from_json(&canonical).unwrap(), theme);

    let mut assets = Vec::new();
    fn walk(dir: &Path, root: &Path, out: &mut Vec<String>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, root, out);
            } else if path.is_file() {
                out.push(
                    path.strip_prefix(root)
                        .unwrap()
                        .components()
                        .map(|c| c.as_os_str().to_string_lossy().into_owned())
                        .collect::<Vec<_>>()
                        .join("/"),
                );
            }
        }
    }
    walk(&root.join("assets"), &root, &mut assets);
    let issues = vn_core::theme::validate(&theme, &vn_core::AssetIndex::from_paths(assets));
    assert!(issues.is_empty(), "theme-adv issues: {issues:?}");
}
