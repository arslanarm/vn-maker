//! Bundle format tests: pack `examples/demo`, open it, and every corruption /
//! version path reports a clear error.

use std::collections::BTreeMap;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

use vn_core::bundle::{
    pack, write_archive, Bundle, BundleEntry, BundleError, BundleManifest, BUNDLE_VERSION,
};
use vn_core::{from_files, Project};

fn demo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo")
}

fn collect(root: &Path, dir: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            collect(root, &path, out);
        } else {
            let relative = path.strip_prefix(root).unwrap();
            let key = relative
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            if key == "project.json"
                || key.starts_with("characters/")
                || key.starts_with("scenes/")
                || key.starts_with("assets/")
            {
                out.insert(key, std::fs::read(&path).unwrap());
            }
        }
    }
}

fn demo_files() -> BTreeMap<String, Vec<u8>> {
    let root = demo_root();
    let mut files = BTreeMap::new();
    collect(&root, &root, &mut files);
    files
}

fn demo_project(files: &BTreeMap<String, Vec<u8>>) -> Project {
    let text = files
        .iter()
        .filter(|(path, _)| path.ends_with(".json") && !path.starts_with("assets/"))
        .map(|(path, bytes)| (path.clone(), String::from_utf8(bytes.clone()).unwrap()));
    from_files(text).unwrap()
}

fn manifest_for(files: &BTreeMap<String, Vec<u8>>, version: u32) -> BundleManifest {
    BundleManifest {
        bundle_version: version,
        project_title: "Крыша".into(),
        game_id: None,
        format_version: vn_core::FORMAT_VERSION,
        entries: files
            .iter()
            .map(|(path, bytes)| BundleEntry::from_bytes(path.clone(), bytes))
            .collect(),
    }
}

#[test]
fn pack_demo_round_trips_project_and_assets() {
    let files = demo_files();
    let project = demo_project(&files);

    let bytes = pack(&files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();

    assert_eq!(bundle.project(), &project);
    assert_eq!(bundle.manifest().bundle_version, BUNDLE_VERSION);
    assert_eq!(bundle.manifest().format_version, 7);
    assert_eq!(bundle.manifest().project_title, "Крыша");
    assert_eq!(bundle.manifest().game_id.as_deref(), Some("krysha_demo"));
    assert_eq!(bundle.manifest().entries.len(), files.len());

    for (path, contents) in &files {
        assert_eq!(bundle.file(path), Some(contents.as_slice()), "file {path}");
    }
    assert_eq!(bundle.asset("characters/anna.json"), None);
    assert_eq!(
        bundle.asset("assets/images/bg_rooftop.png"),
        Some(files["assets/images/bg_rooftop.png"].as_slice())
    );
    assert!(bundle.paths().any(|p| p == "assets/images/bg_rooftop.png"));
}

#[test]
fn manifest_game_id_must_match_the_project_when_both_are_present() {
    let files = demo_files();

    // Old-style manifest without game_id is still accepted.
    let mut manifest = manifest_for(&files, BUNDLE_VERSION);
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(Bundle::open(&bytes).is_ok());

    // A different explicit id is a contradiction.
    manifest.game_id = Some("other_game".into());
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::InconsistentManifest { .. }
    ));
}

#[test]
fn truncated_or_corrupted_bundle_is_refused() {
    let bytes = pack(&demo_files()).unwrap();
    assert!(Bundle::open(&[]).is_err());
    assert!(Bundle::open(&bytes[..bytes.len() / 2]).is_err());

    let mut corrupted = bytes.clone();
    let middle = corrupted.len() / 2;
    corrupted[middle] ^= 0xff;
    assert!(Bundle::open(&corrupted).is_err());
}

#[test]
fn newer_bundle_version_is_refused() {
    let files = demo_files();
    let manifest = manifest_for(&files, BUNDLE_VERSION + 1);
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::UnsupportedBundleVersion { found, supported }
            if found == BUNDLE_VERSION + 1 && supported == BUNDLE_VERSION
    ));
}

#[test]
fn hash_and_size_mismatches_are_refused() {
    let files = demo_files();

    let mut manifest = manifest_for(&files, BUNDLE_VERSION);
    manifest.entries[0].hash = "0000000000000000".into();
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::HashMismatch { .. }
    ));

    let mut manifest = manifest_for(&files, BUNDLE_VERSION);
    manifest.entries[0].size += 1;
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::SizeMismatch { .. }
    ));
}

#[test]
fn manifest_and_archive_must_agree() {
    let files = demo_files();

    // A file in the archive that the manifest does not list.
    let mut manifest = manifest_for(&files, BUNDLE_VERSION);
    manifest
        .entries
        .retain(|entry| entry.path != "project.json");
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::UnexpectedEntry { .. }
    ));

    // A manifest entry with no file in the archive.
    let mut manifest = manifest_for(&files, BUNDLE_VERSION);
    manifest
        .entries
        .push(BundleEntry::from_bytes("scenes/ghost.json", b"{}"));
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::MissingEntry { .. }
    ));
}

#[test]
fn missing_manifest_is_reported() {
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    writer
        .start_file("project.json", zip::write::SimpleFileOptions::default())
        .unwrap();
    writer.write_all(b"{}").unwrap();
    let bytes = writer.finish().unwrap().into_inner();

    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::MissingManifest
    ));
}

#[test]
fn unsafe_paths_are_refused() {
    let mut files = demo_files();
    files.insert("../evil.txt".into(), b"x".to_vec());
    assert!(matches!(
        pack(&files).unwrap_err(),
        BundleError::InvalidPath { .. }
    ));
}

#[test]
fn broken_project_is_refused_at_pack_time() {
    let mut files = demo_files();
    // v1 scene missing graph_pos.
    files.insert(
        "scenes/rooftop.json".into(),
        br#"{"id":"rooftop","title":"Rooftop","steps":[],"exit":{"type":"end"}}"#.to_vec(),
    );
    let error = pack(&files).unwrap_err();
    assert!(matches!(error, BundleError::Project(_)), "got {error:?}");
}

#[test]
fn pack_refuses_validation_errors() {
    let mut files = demo_files();
    files.insert(
        "scenes/rooftop.json".into(),
        br#"{"id":"rooftop","title":"Rooftop","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"goto","scene":"ghost"}}"#
            .to_vec(),
    );
    match pack(&files).unwrap_err() {
        BundleError::Invalid { issues } => assert!(issues
            .iter()
            .any(|issue| issue.kind == vn_core::IssueKind::DeadEnd)),
        other => panic!("expected Invalid, got {other:?}"),
    }
}

#[test]
fn pack_refuses_missing_assets() {
    let mut files = demo_files();
    files.remove("assets/images/bg_rooftop.png");
    match pack(&files).unwrap_err() {
        BundleError::Invalid { issues } => assert!(issues
            .iter()
            .any(|issue| issue.kind == vn_core::IssueKind::MissingAsset)),
        other => panic!("expected Invalid, got {other:?}"),
    }
}

#[test]
fn unsafe_game_ids_are_refused() {
    let files = demo_files();

    // A manifest carrying a path-like id is refused on open.
    let mut manifest = manifest_for(&files, BUNDLE_VERSION);
    manifest.game_id = Some("../escape".into());
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::InvalidGameId { .. }
    ));

    // And packing refuses a project whose game_id is not a slug.
    let mut files = demo_files();
    let project = files.get_mut("project.json").unwrap();
    let text = String::from_utf8(project.clone())
        .unwrap()
        .replace("\"krysha_demo\"", "\"../escape\"");
    *project = text.into_bytes();
    assert!(matches!(
        pack(&files).unwrap_err(),
        BundleError::InvalidGameId { .. }
    ));
}

#[test]
fn windows_reserved_game_ids_are_refused() {
    let files = demo_files();
    let mut manifest = manifest_for(&files, BUNDLE_VERSION);
    manifest.game_id = Some("con".into());
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::InvalidGameId { .. }
    ));
}

#[test]
fn theme_is_packed_and_exposed() {
    let mut files = demo_files();
    assert!(
        Bundle::open(&pack(&files).unwrap())
            .unwrap()
            .theme()
            .is_none(),
        "no theme.json -> defaults"
    );

    files.insert(
        "theme.json".into(),
        br##"{"dialogue":{"box":{"color":"#112233"}}}"##.to_vec(),
    );
    let bytes = pack(&files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();
    let theme = bundle.theme().expect("parsed theme");
    assert_eq!(theme.dialogue.r#box.color, "#112233");
    assert_eq!(
        bundle.file("theme.json"),
        Some(files["theme.json"].as_slice())
    );
}

#[test]
fn broken_theme_is_refused_on_pack_and_open() {
    let mut files = demo_files();
    files.insert("theme.json".into(), b"{ not json".to_vec());
    assert!(matches!(pack(&files).unwrap_err(), BundleError::Theme(_)));

    // write_archive does not parse; open must reject it.
    let manifest = manifest_for(&files, BUNDLE_VERSION);
    let bytes = write_archive(&manifest, &files).unwrap();
    assert!(matches!(
        Bundle::open(&bytes).unwrap_err(),
        BundleError::Theme(_)
    ));
}

#[test]
fn theme_validation_errors_refuse_packing() {
    let mut files = demo_files();
    files.insert(
        "theme.json".into(),
        br##"{"dialogue":{"box":{"color":"red"}}}"##.to_vec(),
    );
    match pack(&files).unwrap_err() {
        BundleError::Invalid { issues } => assert!(issues
            .iter()
            .any(|issue| issue.kind == vn_core::IssueKind::ThemeValue)),
        other => panic!("expected Invalid, got {other:?}"),
    }
}
