//! `vn-export` packing tests: the bundled demo opens with `vn-core`'s reader.

use std::collections::BTreeMap;
use std::path::PathBuf;

use vn_export::{pack_project, pack_project_dir, Bundle};

fn demo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo")
}

#[test]
fn pack_project_dir_bundles_the_demo() {
    let root = demo_root();
    let bytes = pack_project_dir(&root).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();

    assert_eq!(bundle.project().meta.title, "Крыша");
    assert_eq!(bundle.project().scenes.len(), 3);

    let image = std::fs::read(root.join("assets/images/bg_rooftop.png")).unwrap();
    assert_eq!(
        bundle.asset("assets/images/bg_rooftop.png").unwrap(),
        Some(image)
    );
    // The credits file is packed so exports can ship licenses/CREDITS.md.
    assert!(bundle.asset("ASSETS.md").unwrap().is_some());
}

#[test]
fn pack_project_accepts_an_in_memory_map() {
    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        br#"{"format_version":1,"title":"Tiny","start_scene":"s"}"#.to_vec(),
    );
    files.insert(
        "scenes/s.json".into(),
        br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#
            .to_vec(),
    );
    files.insert("assets/images/x.png".into(), vec![0x89, 0x50, 0x4e, 0x47]);

    let bytes = pack_project(files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();
    assert_eq!(bundle.project().meta.title, "Tiny");
    assert_eq!(
        bundle.asset("assets/images/x.png").unwrap(),
        Some(vec![0x89, 0x50, 0x4e, 0x47])
    );
}
