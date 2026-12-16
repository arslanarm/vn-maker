//! Editor wire DTOs: Project and validation Issue serialise as the UI expects.

use std::collections::BTreeMap;

use serde_json::json;
use vn_core::{from_files, FormatError, Issue, IssueKind, Project, Severity};

fn project_files() -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{
            "format_version": 2,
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
                {"type": "background", "id": "s1", "asset": "assets/images/bg.png"},
                {"type": "show", "id": "s2", "character": "anna", "expression": "smile", "position": {"x": 0.25}},
                {"type": "line", "id": "s3", "speaker": "anna", "text": "Hello."},
                {"type": "set", "id": "s4", "variable": "met_anna", "value": true}
            ],
            "exit": {
                "type": "choice",
                "options": [
                    {
                        "text": "Stay",
                        "target": "start",
                        "condition": {"all": [{"variable": "met_anna", "op": "eq", "value": true}]},
                        "effects": [{"type": "set", "variable": "score", "value": 1}]
                    }
                ]
            }
        }"#
        .into(),
    );
    files
}

#[test]
fn project_wire_form_matches_the_per_file_json() {
    let project = from_files(project_files()).unwrap();
    let wire = serde_json::to_value(&project).unwrap();
    let files = project.to_files().unwrap();

    assert_eq!(
        wire,
        json!({
            "meta": serde_json::from_str::<serde_json::Value>(&files["project.json"]).unwrap(),
            "characters": {
                "anna": serde_json::from_str::<serde_json::Value>(&files["characters/anna.json"]).unwrap()
            },
            "scenes": {
                "start": serde_json::from_str::<serde_json::Value>(&files["scenes/start.json"]).unwrap()
            }
        })
    );

    let back: Project = serde_json::from_value(wire).unwrap();
    assert_eq!(back, project);
}

#[test]
fn project_wire_rejects_unsafe_or_mismatched_map_keys() {
    let base = serde_json::to_value(from_files(project_files()).unwrap()).unwrap();

    let mut evil = base.clone();
    let scenes = evil["scenes"].as_object_mut().unwrap();
    let start = scenes.remove("start").unwrap();
    scenes.insert("../evil".into(), start);
    let error = serde_json::from_value::<Project>(evil)
        .unwrap_err()
        .to_string();
    assert!(error.contains("../evil"), "error names the key: {error}");

    let mut mismatched = base;
    let scenes = mismatched["scenes"].as_object_mut().unwrap();
    let start = scenes.remove("start").unwrap();
    scenes.insert("other".into(), start);
    let error = serde_json::from_value::<Project>(mismatched)
        .unwrap_err()
        .to_string();
    assert!(error.contains("other"), "error names the key: {error}");
    assert!(error.contains("does not match"), "clear cause: {error}");
}

#[test]
fn issue_wire_shape_is_snake_case_and_omits_absent_location() {
    let issue = Issue {
        severity: Severity::Error,
        kind: IssueKind::DuplicateId,
        reason: None,
        scene: Some("start".into()),
        step: None,
        field: "steps[1].id".into(),
        message: "duplicate step id `s1`".into(),
        params: Default::default(),
        target: vn_core::issues::FixTarget::story_field("start", None, None, "steps[1].id"),
    };
    assert_eq!(
        serde_json::to_value(&issue).unwrap(),
        json!({
            "severity": "error",
            "kind": "duplicate_id",
            "scene": "start",
            "field": "steps[1].id",
            "message": "duplicate step id `s1`",
            "target": {
                "kind": "story_field",
                "sceneId": "start",
                "field": "steps[1].id"
            }
        })
    );

    for severity in [Severity::Warning, Severity::Error] {
        assert_eq!(
            serde_json::to_value(severity).unwrap(),
            json!(severity.as_str())
        );
    }
    for (kind, name) in [
        (IssueKind::MissingStartScene, "missing_start_scene"),
        (
            IssueKind::ThemeMissingFontLicense,
            "theme_missing_font_license",
        ),
        (IssueKind::UnrenderableCharacters, "unrenderable_characters"),
    ] {
        assert_eq!(serde_json::to_value(kind).unwrap(), json!(name));
        assert_eq!(kind.as_str(), name);
    }
}

#[test]
fn to_files_rechecks_in_memory_keys() {
    let project = from_files(project_files()).unwrap();

    let mut unsafe_key = project.clone();
    let anna = unsafe_key.characters.remove("anna").unwrap();
    unsafe_key.characters.insert("../evil".into(), anna);
    assert!(matches!(
        unsafe_key.to_files(),
        Err(FormatError::InvalidId { id, .. }) if id == "../evil"
    ));

    let mut mismatched = project;
    let start = mismatched.scenes.remove("start").unwrap();
    mismatched.scenes.insert("other".into(), start);
    assert!(matches!(
        mismatched.to_files(),
        Err(FormatError::IdMismatch { expected, found, .. })
            if expected == "other" && found == "start"
    ));
}
