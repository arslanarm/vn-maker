//! Format v8: free character placement (`position.y`) and `scale`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::model::{
    Position, Step, DEFAULT_SPRITE_SCALE, DEFAULT_SPRITE_Y, SPRITE_SCALE_MAX, SPRITE_SCALE_MIN,
    SPRITE_X_MAX, SPRITE_X_MIN, SPRITE_Y_MAX, SPRITE_Y_MIN,
};
use vn_core::{validate, AssetIndex, FormatError, IssueKind, Project};

fn v7_demo() -> BTreeMap<String, String> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/v7-demo");
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        std::fs::read_to_string(root.join("project.json")).unwrap(),
    );
    for dir in ["scenes", "characters"] {
        for entry in std::fs::read_dir(root.join(dir)).unwrap() {
            let path = entry.unwrap().path();
            let rel = format!("{dir}/{}", path.file_name().unwrap().to_string_lossy());
            files.insert(rel, std::fs::read_to_string(path).unwrap());
        }
    }
    files
}

fn scene_with_steps(steps: &str) -> String {
    format!(
        r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{steps}],"exit":{{"type":"end"}}}}"#
    )
}

fn base_files(steps: &str) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":8,"title":"Placement","start_scene":"s","variables":[]}"#.into(),
    );
    files.insert("scenes/s.json".into(), scene_with_steps(steps));
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/anna.png"}}"#
            .into(),
    );
    files
}

#[test]
fn v7_demo_load_to_v9_only_changes_format_version() {
    let v7 = v7_demo();
    let project = Project::from_files(v7.clone()).unwrap();
    assert_eq!(project.meta.format_version, vn_core::FORMAT_VERSION);
    let saved = project.to_files().unwrap();
    // Every scene/character document is untouched; project.json only bumps the version.
    for (path, text) in &v7 {
        if path == "project.json" {
            assert_eq!(
                text.replace(
                    "\"format_version\": 7",
                    &format!("\"format_version\": {}", vn_core::FORMAT_VERSION),
                ),
                saved[path]
            );
        } else {
            assert_eq!(text, &saved[path], "{path} must be unchanged");
        }
    }
    // The old demo still validates (credits file is only checked with the docs path).
    let mut assets = Vec::new();
    fn walk(dir: &Path, root: &Path, out: &mut Vec<String>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, root, out);
            } else {
                out.push(
                    path.strip_prefix(root)
                        .unwrap()
                        .to_string_lossy()
                        .replace('\\', "/"),
                );
            }
        }
    }
    let demo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
    walk(&demo_root.join("assets"), &demo_root, &mut assets);
    assets.push("ASSETS.md".into());
    let issues = validate(&project, &AssetIndex::from_paths(assets));
    assert!(issues.is_empty(), "{issues:?}");
    // Legacy load keeps the old JSON position forms, unchanged.
    let talk = project.scene("talk").unwrap();
    let Step::Show {
        position, scale, ..
    } = &talk.steps[0]
    else {
        panic!("expected show");
    };
    assert!(matches!(position, Position::Free { x } if (*x - 0.23).abs() < 1e-9));
    assert_eq!(*scale, DEFAULT_SPRITE_SCALE);
}

#[test]
fn v8_show_position_and_scale_are_canonical_and_round_trip() {
    let steps = concat!(
        r#"{"type":"show","id":"legacy_slot","character":"anna","expression":"neutral","position":"center"},"#,
        r#"{"type":"show","id":"free_x_default_y","character":"anna","expression":"neutral","position":{"x":0.3,"y":0.92}},"#,
        r#"{"type":"show","id":"free_xy","character":"anna","expression":"neutral","position":{"x":0.35,"y":0.55},"scale":1.5},"#,
        r#"{"type":"show","id":"scaled_default","character":"anna","expression":"neutral","position":{"x":-0.5,"y":2.2},"scale":4.0}"#,
    );
    let files = base_files(steps);
    let project = Project::from_files(files).unwrap();
    let saved = project.to_files().unwrap();
    let text = &saved["scenes/s.json"];
    assert!(text.contains("\"position\": \"center\""), "{text}");
    // Explicit default y canonicalizes to the existing {x} form.
    assert!(
        text.contains("\"position\": {\n        \"x\": 0.3\n      }"),
        "{text}"
    );
    assert!(!text.contains("\"y\": 0.92"), "{text}");
    assert!(text.contains("\"y\": 0.55"), "{text}");
    assert!(text.contains("\"scale\": 1.5"), "{text}");
    assert!(text.contains("\"scale\": 4.0"), "{text}");
    // Default scale 1.0 is omitted.
    let default_scale = base_files(
        r#"{"type":"show","id":"s1","character":"anna","expression":"neutral","position":"center","scale":1.0}"#,
    );
    let saved_default = Project::from_files(default_scale)
        .unwrap()
        .to_files()
        .unwrap();
    assert!(!saved_default["scenes/s.json"].contains("\"scale\""));

    let reparsed = Project::from_files(saved.clone()).unwrap();
    assert_eq!(project, reparsed);
    assert_eq!(saved, reparsed.to_files().unwrap());
    let Step::Show {
        position, scale, ..
    } = &project.scene("s").unwrap().steps[0]
    else {
        panic!();
    };
    assert_eq!(*position, Position::Preset(vn_core::PositionPreset::Center));
    assert_eq!(*scale, 1.0);
    let Step::Show { position, .. } = &project.scene("s").unwrap().steps[1] else {
        panic!();
    };
    assert_eq!(*position, Position::Free { x: 0.3 });
    let Step::Show {
        position, scale, ..
    } = &project.scene("s").unwrap().steps[2]
    else {
        panic!();
    };
    assert_eq!(*position, Position::Point { x: 0.35, y: 0.55 });
    assert_eq!(*scale, 1.5);
}

#[test]
fn v8_rejects_unknown_keys_in_position_and_show() {
    let bad_position = base_files(
        r#"{"type":"show","id":"s1","character":"anna","expression":"neutral","position":{"x":0.3,"z":1}}"#,
    );
    assert!(Project::from_files(bad_position).is_err());
    let bad_show = base_files(
        r#"{"type":"show","id":"s1","character":"anna","expression":"neutral","position":"center","bogus":1}"#,
    );
    assert!(Project::from_files(bad_show).is_err());
    let bad_scale = base_files(
        r#"{"type":"show","id":"s1","character":"anna","expression":"neutral","position":"center","scale":"big"}"#,
    );
    assert!(matches!(
        Project::from_files(bad_scale).unwrap_err(),
        FormatError::Parse { .. }
    ));
}

#[test]
fn v8_character_placement_validation_uses_widened_ranges_and_plain_fields() {
    let make = |x: f64, y: Option<f64>, scale: Option<f64>, id: &str| {
        let position = match y {
            Some(y) => format!(r#"{{"x":{x},"y":{y}}}"#),
            None => format!(r#"{{"x":{x}}}"#),
        };
        let scale = scale
            .map(|s| format!(r#","scale":{s}"#))
            .unwrap_or_default();
        format!(
            r#"{{"type":"show","id":"{id}","character":"anna","expression":"neutral","position":{position}{scale}}}"#
        )
    };
    let valid_steps = [
        make(-0.5, Some(0.0), Some(0.1), "min_bound"),
        make(1.5, Some(3.0), Some(4.0), "max_bound"),
        make(0.35, Some(2.2), Some(2.5), "close_up"),
        make(0.3, None, None, "free_x"),
    ]
    .join(",");
    let valid = Project::from_files(base_files(&valid_steps)).unwrap();
    let index = AssetIndex::from_paths(["assets/images/anna.png"]);
    let issues = validate(&valid, &index);
    assert!(
        !issues
            .iter()
            .any(|issue| issue.kind == IssueKind::CharacterPlacement),
        "{issues:?}"
    );

    let invalid_steps = [
        make(-0.51, Some(3.01), Some(0.09), "low"),
        make(1.51, Some(-0.1), Some(4.01), "high"),
    ]
    .join(",");
    let invalid = Project::from_files(base_files(&invalid_steps)).unwrap();
    let issues = validate(&invalid, &index);
    let placement: Vec<_> = issues
        .iter()
        .filter(|issue| issue.kind == IssueKind::CharacterPlacement)
        .collect();
    assert_eq!(placement.len(), 6, "{placement:?}");
    let issue = |step: usize, field: &str| {
        placement
            .iter()
            .find(|issue| issue.step == Some(step) && issue.field == field)
            .unwrap_or_else(|| panic!("missing {field} at {step}: {placement:?}"))
    };
    assert_eq!(issue(0, "position.x").params["min"], "-0.5");
    assert_eq!(issue(0, "position.x").params["max"], "1.5");
    assert_eq!(issue(0, "position.y").params["min"], "0");
    assert_eq!(issue(0, "position.y").params["max"], "3.0");
    assert_eq!(issue(0, "scale").params["min"], "0.1");
    assert_eq!(issue(0, "scale").params["max"], "4.0");
    assert_eq!(issue(0, "position.x").params["value"], "-0.51");
    assert_eq!(issue(0, "position.x").params["character"], "anna");
    assert_eq!(issue(1, "position.x").params["value"], "1.51");
    assert_eq!(issue(1, "position.y").params["value"], "-0.1");
    assert_eq!(issue(1, "scale").params["value"], "4.01");
    // The constants match the validation ranges.
    assert_eq!((SPRITE_X_MIN, SPRITE_X_MAX), (-0.5, 1.5));
    assert_eq!((SPRITE_Y_MIN, SPRITE_Y_MAX), (0.0, 3.0));
    assert_eq!((SPRITE_SCALE_MIN, SPRITE_SCALE_MAX), (0.1, 4.0));
    assert_eq!(DEFAULT_SPRITE_Y, 0.92);
}
