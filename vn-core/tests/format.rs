//! Format v1 tests: round-trip, stable output, errors and the migration hook.

use std::collections::BTreeMap;

use vn_core::{Project, Value};

fn base_files() -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{
            "format_version": 1,
            "title": "Test Novel",
            "start_scene": "start",
            "variables": [
                {"id": "met_anna", "kind": "bool", "default": false},
                {"id": "score", "kind": "int", "default": 0},
                {"id": "name", "kind": "text", "default": "Ann"}
            ],
            "ui": {"text_speed": 40}
        }"#
        .into(),
    );
    files.insert(
        "characters/anna.json".into(),
        r##"{
            "id": "anna",
            "display_name": "Anna",
            "name_color": "#ff88aa",
            "expressions": {"smile": "assets/images/anna_smile.png"}
        }"##
        .into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start",
            "title": "Start",
            "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [
                {"type": "background", "asset": "assets/images/bg.png"},
                {"type": "show", "character": "anna", "expression": "smile", "position": "center"},
                {"type": "show", "character": "anna", "expression": "smile", "position": {"x": 0.25}},
                {"type": "hide", "character": "anna"},
                {"type": "line", "speaker": "anna", "text": "Hello."},
                {"type": "line", "text": "Narration."},
                {"type": "music", "asset": "assets/audio/theme.ogg", "loop": true},
                {"type": "music", "asset": null},
                {"type": "sound", "asset": "assets/audio/blip.wav"},
                {"type": "set", "variable": "met_anna", "value": true}
            ],
            "exit": {"type": "goto", "scene": "choice"}
        }"#
        .into(),
    );
    files.insert(
        "scenes/choice.json".into(),
        r#"{
            "id": "choice",
            "title": "Choice",
            "graph_pos": {"x": 300.0, "y": 0.0},
            "steps": [],
            "exit": {
                "type": "choice",
                "options": [
                    {
                        "text": "Greet her",
                        "target": "branch",
                        "condition": {"all": [{"variable": "met_anna", "op": "eq", "value": true}]},
                        "effects": [{"type": "set", "variable": "score", "value": 1}]
                    },
                    {"text": "Leave", "target": "end"}
                ]
            }
        }"#
        .into(),
    );
    files.insert(
        "scenes/branch.json".into(),
        r#"{
            "id": "branch",
            "title": "Branch",
            "graph_pos": {"x": 600.0, "y": 0.0},
            "steps": [],
            "exit": {
                "type": "branch",
                "cases": [
                    {"condition": {"all": [{"variable": "score", "op": "ge", "value": 1}]}, "target": "end"}
                ],
                "default": "end"
            }
        }"#
        .into(),
    );
    files.insert(
        "scenes/end.json".into(),
        r#"{
            "id": "end",
            "title": "End",
            "graph_pos": {"x": 900.0, "y": 0.0},
            "steps": [],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    files
}

#[test]
fn round_trip_is_byte_identical() {
    let project = Project::from_files(base_files()).unwrap();
    let first = project.to_files().unwrap();
    let reparsed = Project::from_files(first.clone()).unwrap();
    let second = reparsed.to_files().unwrap();

    assert_eq!(project, reparsed);
    assert_eq!(first, second);
}

#[test]
fn output_is_stable_and_sorted() {
    let project = Project::from_files(base_files()).unwrap();
    let files = project.to_files().unwrap();

    let paths: Vec<_> = files.keys().cloned().collect();
    assert_eq!(
        paths,
        vec![
            "characters/anna.json",
            "project.json",
            "scenes/branch.json",
            "scenes/choice.json",
            "scenes/end.json",
            "scenes/start.json",
        ]
    );

    let project_json = &files["project.json"];
    assert!(project_json.starts_with("{\n  \"format_version\": 10,\n  \"title\":"));
    let title = project_json.find("\"title\"").unwrap();
    let start = project_json.find("\"start_scene\"").unwrap();
    assert!(title < start, "declaration order is preserved");
    assert!(files["characters/anna.json"].ends_with("}\n"));
}

#[test]
fn assets_and_other_files_are_ignored() {
    let mut files = base_files();
    files.insert("assets/images/bg.png".into(), "not really a png".into());
    files.insert("README.md".into(), "# notes".into());

    let project = Project::from_files(files).unwrap();
    assert_eq!(project.scenes.len(), 4);
}

#[test]
fn missing_project_file_is_reported() {
    let files = BTreeMap::from([(
        "scenes/start.json".to_string(),
        r#"{"id":"start","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.to_string(),
    )]);
    let err = Project::from_files(files).unwrap_err();
    assert!(matches!(err, vn_core::FormatError::MissingProject));
}

#[test]
fn missing_field_names_file_and_field() {
    let mut files = base_files();
    // v1 scene without graph_pos: no migration runs, deserialisation must fail.
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","steps":[],"exit":{"type":"end"}}"#.into(),
    );
    let err = Project::from_files(files).unwrap_err().to_string();
    assert!(err.contains("scenes/start.json"), "got: {err}");
    assert!(err.contains("graph_pos"), "got: {err}");
}

#[test]
fn v0_project_is_migrated() {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"title":"Old Novel","start_scene":"old","variables":[]}"#.into(),
    );
    files.insert(
        "scenes/old.json".into(),
        // v0 had no graph_pos.
        r#"{"id":"old","title":"Old Scene","steps":[{"type":"line","text":"Hi"}],"exit":{"type":"end"}}"#
            .into(),
    );

    let project = Project::from_files(files).unwrap();
    assert_eq!(project.meta.format_version, 10);
    let scene = project.scene("old").unwrap();
    assert_eq!(scene.graph_pos.x, 0.0);
    assert_eq!(scene.graph_pos.y, 0.0);
}

#[test]
fn future_version_is_refused() {
    let mut files = base_files();
    files.insert(
        "project.json".into(),
        r#"{"format_version":11,"title":"T","start_scene":"start"}"#.into(),
    );
    let err = Project::from_files(files).unwrap_err();
    assert!(matches!(
        err,
        vn_core::FormatError::UnsupportedVersion {
            found: 11,
            supported: 10
        }
    ));
}

#[test]
fn non_integer_version_is_reported() {
    let mut files = base_files();
    files.insert(
        "project.json".into(),
        r#"{"format_version":"1","title":"T","start_scene":"start"}"#.into(),
    );
    let err = Project::from_files(files).unwrap_err().to_string();
    assert!(err.contains("project.json"), "got: {err}");
    assert!(err.contains("format_version"), "got: {err}");
}

#[test]
fn filename_and_content_id_must_agree() {
    let mut files = base_files();
    let scene = files.remove("scenes/start.json").unwrap();
    files.insert("scenes/other.json".into(), scene);

    let err = Project::from_files(files).unwrap_err();
    assert!(matches!(err, vn_core::FormatError::IdMismatch { .. }));
}

#[test]
fn ids_must_be_slugs() {
    let mut files = base_files();
    files.insert(
        "project.json".into(),
        r#"{"format_version":1,"title":"T","start_scene":"Start Scene"}"#.into(),
    );
    let err = Project::from_files(files).unwrap_err();
    assert!(matches!(err, vn_core::FormatError::InvalidId { .. }));
}

#[test]
fn typed_variable_defaults_survive_round_trip() {
    let project = Project::from_files(base_files()).unwrap();
    let vars = &project.meta.variables;
    assert_eq!(vars[0].default, Value::Bool(false));
    assert_eq!(vars[1].default, Value::Int(0));
    assert_eq!(vars[2].default, Value::Text("Ann".into()));
}

#[test]
fn canonical_fixture_is_byte_identical() {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":2,"title":"Canon","start_scene":"s"}"#.into(),
    );
    files.insert(
        "scenes/s.json".into(),
        r#"{
          "id": "s", "title": "S", "graph_pos": {"x": 1.0, "y": 2.0},
          "steps": [
            {"type": "music", "id": "s1", "asset": null},
            {"type": "music", "id": "s2", "asset": "assets/audio/a.ogg", "loop": true},
            {"type": "line", "id": "s3", "text": "hi"}
          ],
          "exit": {"type": "choice", "options": [{"text": "Go", "target": "s"}]}
        }"#
        .into(),
    );

    let project = Project::from_files(files).unwrap();
    let out = project.to_files().unwrap();

    let expected_scene = r#"{
  "id": "s",
  "title": "S",
  "graph_pos": {
    "x": 1.0,
    "y": 2.0
  },
  "steps": [
    {
      "type": "music",
      "id": "s1",
      "asset": null
    },
    {
      "type": "music",
      "id": "s2",
      "asset": "assets/audio/a.ogg",
      "loop": true
    },
    {
      "type": "line",
      "id": "s3",
      "text": "hi"
    }
  ],
  "exit": {
    "type": "choice",
    "options": [
      {
        "text": "Go",
        "target": "s"
      }
    ]
  }
}
"#;
    assert_eq!(out["scenes/s.json"], expected_scene);
}

#[test]
fn unknown_field_is_rejected_and_named() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start",
            "title": "Start",
            "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [{"type": "line", "speeker": "anna", "text": "hi"}],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    let err = Project::from_files(files).unwrap_err().to_string();
    assert!(err.contains("scenes/start.json"), "got: {err}");
    assert!(err.contains("speeker"), "got: {err}");
    assert!(err.contains("unknown field"), "got: {err}");
}

#[test]
fn invalid_position_names_file_and_field() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start",
            "title": "Start",
            "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [
                {"type": "show", "character": "anna", "expression": "smile", "position": "middle"}
            ],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    let err = Project::from_files(files).unwrap_err().to_string();
    assert!(err.contains("scenes/start.json"), "got: {err}");
    assert!(err.contains("position"), "got: {err}");
}

#[test]
fn invalid_value_names_file_and_field() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start",
            "title": "Start",
            "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [{"type": "set", "variable": "score", "value": 1.5}],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    let err = Project::from_files(files).unwrap_err().to_string();
    assert!(err.contains("scenes/start.json"), "got: {err}");
    assert!(err.contains("value"), "got: {err}");
}

#[test]
fn v0_character_gains_empty_expressions() {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"title":"Old","start_scene":"s"}"#.into(),
    );
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna"}"#.into(),
    );
    files.insert(
        "scenes/s.json".into(),
        r#"{"id":"s","title":"S","steps":[],"exit":{"type":"end"}}"#.into(),
    );

    let project = Project::from_files(files).unwrap();
    assert!(project.character("anna").unwrap().expressions.is_empty());
}

#[test]
fn unexpected_file_in_entity_folder_is_reported() {
    let mut files = base_files();
    files.insert("scenes/sub/extra.json".into(), "{}".into());
    let err = Project::from_files(files).unwrap_err();
    assert!(matches!(err, vn_core::FormatError::UnexpectedFile { .. }));
    assert!(err.to_string().contains("scenes/sub/extra.json"));
}

#[test]
fn v1_project_gains_deterministic_step_ids() {
    let files: BTreeMap<String, String> = BTreeMap::from([
        (
            "project.json".to_string(),
            r#"{"format_version":1,"title":"T","start_scene":"s"}"#.to_string(),
        ),
        (
            "scenes/s.json".to_string(),
            r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","text":"a"},{"type":"background","asset":"assets/x.png"}],"exit":{"type":"end"}}"#.to_string(),
        ),
    ]);
    let first = Project::from_files(files.clone()).unwrap();
    let second = Project::from_files(files).unwrap();
    assert_eq!(first.meta.format_version, 10);
    let steps = &first.scene("s").unwrap().steps;
    assert_eq!(steps[0].id(), "s1");
    assert_eq!(steps[1].id(), "s2");
    assert_eq!(first, second, "migration is deterministic");
    let out = first.to_files().unwrap();
    assert!(out["scenes/s.json"].contains(r#""id": "s1""#));
}
