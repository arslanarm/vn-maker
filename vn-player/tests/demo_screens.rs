//! Pack `examples/demo` with its full screens content swapped in and verify the
//! player-facing bundle exposes it. The live demo keeps only achievements in
//! `screens.json` (exportable); splash/help/credits/extras_order live in
//! `screens.full.json` until the jukebox task raises screens_version.
//!
//! Manual equivalent:
//!   cp -r examples/demo /tmp/demo-screens
//!   cp /tmp/demo-screens/screens.full.json /tmp/demo-screens/screens.json
//!   cargo run -p vn-export --example pack -- /tmp/demo-screens dist/screens-demo.vnb

use std::path::{Path, PathBuf};

fn demo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo")
}

fn copy_dir(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for entry in std::fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let src = entry.path();
        let dst = to.join(entry.file_name());
        if src.is_dir() {
            copy_dir(&src, &dst);
        } else {
            std::fs::copy(&src, &dst).unwrap();
        }
    }
}

#[test]
fn demo_with_full_screens_json_packs_for_the_player() {
    let root = demo_root();
    let full = std::fs::read_to_string(root.join("screens.full.json"))
        .expect("demo carries screens.full.json");
    let live = std::fs::read_to_string(root.join("screens.json")).unwrap();
    let live_screens = vn_core::screens::Screens::from_json(&live).unwrap();
    assert!(live_screens.splash.is_empty());
    assert!(live_screens.help.is_empty());
    assert!(live_screens.credits.is_empty());
    assert!(live_screens.extras_order.is_none());
    assert!(
        !live_screens.achievements.is_empty(),
        "live demo keeps achievements"
    );

    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let temp = std::env::temp_dir().join(format!("vn-demo-screens-{}-{nanos}", std::process::id()));
    let project_dir = temp.join("demo");
    copy_dir(&root, &project_dir);
    std::fs::write(project_dir.join("screens.json"), full).unwrap();

    let packed = vn_export::pack_project_dir(&project_dir).expect("full demo packs");
    let bundle = vn_core::bundle::Bundle::open(&packed).expect("bundle opens");
    let screens = bundle.screens().expect("bundle carries screens.json");
    assert!(!screens.splash.is_empty());
    assert_eq!(screens.help.len(), 2);
    assert!(!screens.credits.is_empty());
    assert!(screens.extras_order.is_some());
    assert_eq!(screens.achievements.len(), 3);
    assert_eq!(
        vn_player::SUPPORTED_SCREENS_VERSION,
        0,
        "export stays gated"
    );

    // The live demo's achievements-only screens.json needs no screens v1 gate.
    let live_packed = vn_export::pack_project_dir(&root).expect("live demo packs");
    let live_bundle = vn_core::bundle::Bundle::open(&live_packed).unwrap();
    let live_bundle_screens = live_bundle.screens().expect("live achievements screens");
    assert!(live_bundle_screens.splash.is_empty());
    assert!(!live_bundle_screens.achievements.is_empty());
    std::fs::remove_dir_all(&temp).ok();
}
