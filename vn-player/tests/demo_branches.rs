//! Integration test: pack `examples/demo` and walk every branch headless.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::bundle::Bundle;
use vn_player::headless::{run, walk_all, Outcome};

fn demo_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo")
}

/// Collect the game files from the demo project (same selection the exporter
/// uses: project.json, characters/, scenes/, assets/).
fn demo_files() -> BTreeMap<String, Vec<u8>> {
    let root = demo_dir();
    let mut files = BTreeMap::new();
    collect(&root, &root, &mut files);
    files
}

fn collect(root: &Path, dir: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
    for entry in std::fs::read_dir(dir).expect("read demo directory") {
        let entry = entry.expect("read demo entry");
        let path = entry.path();
        if path.is_dir() {
            collect(root, &path, out);
            continue;
        }
        let relative = path
            .strip_prefix(root)
            .unwrap()
            .components()
            .map(|component| component.as_os_str().to_string_lossy().into_owned())
            .collect::<Vec<_>>()
            .join("/");
        let packed = relative == "project.json"
            || relative == "theme.json"
            || relative.starts_with("characters/")
            || relative.starts_with("scenes/")
            || relative.starts_with("assets/");
        if packed {
            out.insert(relative, std::fs::read(&path).expect("read demo file"));
        }
    }
}

fn demo_bundle() -> Bundle {
    // Pack through the exporter so MP3 assets are transcoded like a real build.
    let bytes = vn_export::pack_project(demo_files()).expect("demo project packs");
    Bundle::open(&bytes).expect("packed demo bundle opens")
}

#[test]
fn every_branch_of_the_demo_reaches_an_end() {
    let bundle = demo_bundle();
    let report = walk_all(&bundle).expect("walking every branch succeeds");

    // The demo has one two-way choice, so both paths must be explored.
    assert!(
        report.paths >= 2,
        "expected at least 2 endings, got {}",
        report.paths
    );
    assert!(
        report.stuck.is_empty(),
        "no branch should get stuck, got {:?}",
        report.stuck
    );
}

#[test]
fn headless_plays_each_choice() {
    let bundle = demo_bundle();

    let greeting = run(&bundle, None, &[0]).expect("play greeting branch");
    assert_eq!(greeting.outcome, Outcome::End);
    let text = greeting.text();
    assert!(text.contains("line Анна: Nice view, isn't it?"), "{text}");
    assert!(text.contains("show anna smile"), "{text}");
    assert!(text.contains("music assets/audio/theme.ogg loop"), "{text}");
    assert!(!text.contains("stuck"), "{text}");

    let leaving = run(&bundle, None, &[1]).expect("play leaving branch");
    assert_eq!(leaving.outcome, Outcome::End);
    assert!(leaving.text().contains("The bell rings. Time for class."));
}

#[test]
fn headless_can_start_at_a_scene() {
    let bundle = demo_bundle();
    let report = run(&bundle, Some("talk"), &[]).expect("play from the talk scene");
    assert_eq!(report.outcome, Outcome::End);
    assert!(report.text().contains("You came up here too?"));
}
