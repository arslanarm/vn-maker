//! `examples/demo` must always load as a valid v1 project and reference real
//! asset files. Guards the format against silent breakage.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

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
    let files = project.to_files().unwrap();
    assert_eq!(files, on_disk);

    let reparsed = Project::from_files(files.clone()).unwrap();
    assert_eq!(project, reparsed);
    assert_eq!(files, reparsed.to_files().unwrap());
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
                Step::Background { asset }
                | Step::Sound { asset }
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
