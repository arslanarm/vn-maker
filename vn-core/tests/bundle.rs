//! Bundle format tests: pack `examples/demo`, open it, and every corruption /
//! version path reports a clear error.

use std::collections::BTreeMap;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

use vn_core::bundle::{
    pack, read_manifest, write_archive, Bundle, BundleEntry, BundleError, BundleManifest,
    BUNDLE_VERSION,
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
        // The demo stays at its own (older) format version; the manifest
        // records the version of the packed project.json.
        format_version: files
            .get("project.json")
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(bytes).ok())
            .and_then(|value| value.get("format_version")?.as_u64())
            .map_or(vn_core::FORMAT_VERSION, |version| version as u32),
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
    assert_eq!(bundle.manifest().format_version, 9);
    assert_eq!(bundle.manifest().project_title, "Крыша");
    assert_eq!(bundle.manifest().game_id.as_deref(), Some("krysha_demo"));
    assert_eq!(bundle.manifest().entries.len(), files.len());

    for (path, contents) in &files {
        assert_eq!(
            bundle.read(path).unwrap().as_deref(),
            Some(contents.as_slice()),
            "lazy read {path}"
        );
        if !(path == "project.json"
            || path.starts_with("characters/")
            || path.starts_with("scenes/")
            || path == "theme.json"
            || path == "screens.json"
            || path == "animations.json")
        {
            assert_eq!(bundle.file(path), None, "asset {path} must not be cached");
        }
    }
    assert_eq!(bundle.asset("characters/anna.json").unwrap(), None);
    assert_eq!(
        bundle.asset("assets/images/bg_rooftop.png").unwrap(),
        Some(files["assets/images/bg_rooftop.png"].clone())
    );
    assert!(bundle.paths().any(|p| p == "assets/images/bg_rooftop.png"));
}

#[test]
fn reading_every_entry_shares_the_central_directory() {
    let mut files = demo_files();
    for index in 0..5000u32 {
        let payload = [
            0x89,
            b'P',
            b'N',
            b'G',
            (index & 0xff) as u8,
            (index >> 8) as u8,
        ];
        files.insert(
            format!("assets/images/small_{index:04}.png"),
            payload.to_vec(),
        );
    }
    let bytes = pack(&files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();
    let paths: Vec<String> = bundle.paths().map(str::to_string).collect();
    assert!(paths.len() >= 5000);
    let started = std::time::Instant::now();
    for path in &paths {
        assert_eq!(
            bundle.read(path).unwrap().as_deref(),
            Some(files[path].as_slice()),
            "entry {path}"
        );
    }
    let elapsed = started.elapsed();
    assert!(
        elapsed < std::time::Duration::from_secs(5),
        "reading {} entries took {elapsed:?}; the central directory must not be re-parsed per read",
        paths.len()
    );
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

    // A flipped byte in the container is either rejected on open, or the
    // affected entry errors when read lazily. It never silently returns bad
    // bytes for a known path.
    let mut corrupted = bytes.clone();
    let middle = corrupted.len() / 2;
    corrupted[middle] ^= 0xff;
    if let Ok(bundle) = Bundle::open(&corrupted) {
        let mut any_error = false;
        for path in bundle.paths().map(str::to_string).collect::<Vec<_>>() {
            if bundle.read(&path).is_err() {
                any_error = true;
            }
        }
        assert!(any_error, "corruption must surface on open or on read");
    }
}

#[test]
fn lazy_asset_read_matches_eager_read_of_every_entry() {
    let files = demo_files();
    let bytes = pack(&files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();
    assert_eq!(
        bundle.paths().count(),
        files.len(),
        "the index must list every payload entry"
    );
    for (path, contents) in &files {
        assert_eq!(
            bundle.read(path).unwrap().as_deref(),
            Some(contents.as_slice())
        );
        assert_eq!(
            bundle.read(path).unwrap().as_deref(),
            Some(contents.as_slice())
        );
    }
    assert!(bundle.read("does/not/exist").unwrap().is_none());
}

#[test]
fn corrupt_asset_entry_errors_only_on_access() {
    let mut files = demo_files();
    let payload = b"UNIQUE_ASSET_PAYLOAD_4IKMYA2P_0123456789";
    files.insert("assets/images/corrupt.png".into(), payload.to_vec());
    let mut bytes = pack(&files).unwrap();
    // PNG entries are stored uncompressed, so the payload is literal in the zip.
    let pos = bytes
        .windows(payload.len())
        .position(|window| window == payload)
        .expect("stored payload");
    bytes[pos + 10] ^= 0xff;

    let bundle = Bundle::open(&bytes).expect("corrupt optional asset is lazy");
    let error = bundle.asset("assets/images/corrupt.png").unwrap_err();
    assert!(
        matches!(
            error,
            BundleError::HashMismatch { .. } | BundleError::Archive { .. }
        ),
        "got {error:?}"
    );
    // Other entries still read fine; the corrupt one does not poison them.
    assert!(bundle
        .asset("assets/images/bg_rooftop.png")
        .unwrap()
        .is_some());
    assert!(bundle.read("assets/images/corrupt.png").is_err());
}

#[test]
fn truncated_or_garbage_bundles_never_panic() {
    use std::panic::{catch_unwind, AssertUnwindSafe};
    let bytes = pack(&demo_files()).unwrap();
    let mut state = 0x4f4b_1234_9abc_def1u64;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    for case in 0..120 {
        let mut mutated = bytes.clone();
        if case % 3 == 0 {
            let len = (next() as usize) % mutated.len();
            mutated.truncate(len);
        } else {
            let flips = 1 + (next() as usize % 4);
            for _ in 0..flips {
                let index = next() as usize % mutated.len();
                mutated[index] ^= (next() as u8) | 1;
            }
        }
        let result = catch_unwind(AssertUnwindSafe(|| {
            let _ = read_manifest(&mutated);
            if let Ok(bundle) = Bundle::open(&mutated) {
                let paths: Vec<String> = bundle.paths().map(str::to_string).collect();
                for path in paths {
                    let _ = bundle.read(&path);
                }
            }
        }));
        assert!(result.is_ok(), "bundle mutation case {case} panicked");
    }
    // Garbage that is not a zip at all.
    for garbage in [&b"not a zip"[..], &[0u8; 64][..], &[0xffu8; 128][..]] {
        let result = catch_unwind(AssertUnwindSafe(|| {
            let _ = read_manifest(garbage);
            if let Ok(bundle) = Bundle::open(garbage) {
                for path in bundle.paths().map(str::to_string).collect::<Vec<_>>() {
                    let _ = bundle.read(&path);
                }
            }
        }));
        assert!(result.is_ok(), "garbage bundle panicked");
    }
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

    // Required small documents are verified at open time.
    for (project, changed_hash) in [("project.json", true), ("project.json", false)] {
        let mut manifest = manifest_for(&files, BUNDLE_VERSION);
        let entry = manifest
            .entries
            .iter_mut()
            .find(|entry| entry.path == project)
            .unwrap();
        if changed_hash {
            entry.hash = "0000000000000000".into();
        } else {
            entry.size += 1;
        }
        let bytes = write_archive(&manifest, &files).unwrap();
        let error = Bundle::open(&bytes).unwrap_err();
        if changed_hash {
            assert!(
                matches!(error, BundleError::HashMismatch { .. }),
                "got {error:?}"
            );
        } else {
            assert!(
                matches!(error, BundleError::SizeMismatch { .. }),
                "got {error:?}"
            );
        }
    }

    // Assets are verified lazily: open succeeds, access refuses the entry.
    for changed_hash in [true, false] {
        let asset = "assets/images/bg_rooftop.png";
        let mut manifest = manifest_for(&files, BUNDLE_VERSION);
        let entry = manifest
            .entries
            .iter_mut()
            .find(|entry| entry.path == asset)
            .unwrap();
        if changed_hash {
            entry.hash = "0000000000000000".into();
        } else {
            entry.size += 1;
        }
        let bytes = write_archive(&manifest, &files).unwrap();
        let bundle = Bundle::open(&bytes).expect("asset mismatch is lazy");
        let error = bundle.asset(asset).unwrap_err();
        if changed_hash {
            assert!(
                matches!(error, BundleError::HashMismatch { .. }),
                "got {error:?}"
            );
        } else {
            assert!(
                matches!(error, BundleError::SizeMismatch { .. }),
                "got {error:?}"
            );
        }
    }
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

#[test]
fn old_project_manifest_uses_the_raw_project_version_inside_the_bundle() {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        br#"{"format_version":7,"title":"Old","start_scene":"s","variables":[]}"#.to_vec(),
    );
    files.insert(
        "scenes/s.json".into(),
        br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#
            .to_vec(),
    );
    let bytes = pack(&files).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();
    assert_eq!(bundle.manifest().format_version, 7);
    // The in-memory project is migrated for this reader, but the manifest and
    // the project.json actually inside the bundle keep the raw v7 format.
    assert_eq!(
        bundle.project().meta.format_version,
        vn_core::FORMAT_VERSION
    );
    let raw: serde_json::Value =
        serde_json::from_slice(&bundle.read("project.json").unwrap().unwrap()).unwrap();
    assert_eq!(raw["format_version"], 7);
}
