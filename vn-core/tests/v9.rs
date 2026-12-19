//! Format v9: optional readable variable names (editor-only display data).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::model::VariableKind;
use vn_core::validate::Severity;
use vn_core::{validate, AssetIndex, FixTarget, FormatError, IssueKind, Project};

fn v8_demo() -> BTreeMap<String, String> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/v8-demo");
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

fn project_with_variables(variables: &str) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        format!(
            r#"{{"format_version":9,"title":"Names","start_scene":"s","variables":[{variables}]}}"#
        ),
    );
    files.insert(
        "scenes/s.json".into(),
        r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#
            .into(),
    );
    files
}

#[test]
fn v8_demo_load_to_v9_only_changes_format_version() {
    let v8 = v8_demo();
    let project = Project::from_files(v8.clone()).unwrap();
    assert_eq!(project.meta.format_version, vn_core::FORMAT_VERSION);
    let saved = project.to_files().unwrap();
    for (path, text) in &v8 {
        if path == "project.json" {
            assert_eq!(
                text.replace(
                    "\"format_version\": 8",
                    &format!("\"format_version\": {}", vn_core::FORMAT_VERSION),
                ),
                saved[path]
            );
            assert!(!saved[path].contains("\"name\""));
        } else {
            assert_eq!(text, &saved[path], "{path} must be unchanged");
        }
    }
    let demo_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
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
    walk(&demo_root.join("assets"), &demo_root, &mut assets);
    assets.push("ASSETS.md".into());
    let issues = validate(&project, &AssetIndex::from_paths(assets));
    assert!(issues.is_empty(), "{issues:?}");
}

#[test]
fn v9_variable_names_are_optional_trimmed_and_round_trip() {
    let project = Project::from_files(project_with_variables(
        r#"{"id":"met_anna","name":"  Познакомились с Анной  ","kind":"bool","default":false},
           {"id":"trust","kind":"int","default":0}"#,
    ))
    .unwrap();
    assert_eq!(project.meta.format_version, vn_core::FORMAT_VERSION);
    let variable = &project.meta.variables[0];
    assert_eq!(variable.name.as_deref(), Some("  Познакомились с Анной  "));
    assert_eq!(variable.kind, VariableKind::Bool);
    let saved = project.to_files().unwrap();
    let text = &saved["project.json"];
    assert!(
        text.contains("\"name\": \"  Познакомились с Анной  \""),
        "{text}"
    );
    let trust = &project.meta.variables[1];
    assert_eq!(trust.name, None);
    let reparsed = Project::from_files(saved.clone()).unwrap();
    assert_eq!(project, reparsed);
    assert_eq!(saved, reparsed.to_files().unwrap());
    // Canonical writer omits absent names: only the first variable has a name key.
    assert_eq!(text.matches("\"name\"").count(), 1, "{text}");

    let unknown = Project::from_files(project_with_variables(
        r#"{"id":"x","label":"oops","kind":"bool","default":false}"#,
    ))
    .unwrap_err();
    assert!(matches!(unknown, FormatError::Parse { .. }), "{unknown:?}");
}

#[test]
fn v9_variable_name_validation_reports_plain_codes_targets_and_duplicate_warning() {
    let long = "x".repeat(61);
    let project = Project::from_files(project_with_variables(&format!(
        r#"{{"id":"empty","name":"   ","kind":"bool","default":false}},
           {{"id":"long","name":"{long}","kind":"bool","default":false}},
           {{"id":"first","name":"Trust","kind":"bool","default":false}},
           {{"id":"second","name":"  Trust  ","kind":"int","default":0}},
           {{"id":"ok","name":"Honour","kind":"text","default":""}}"#
    )))
    .unwrap();
    let issues = validate(
        &project,
        &AssetIndex::from_paths(std::iter::empty::<&str>()),
    );
    let by_code = |code: &str| {
        issues
            .iter()
            .find(|issue| issue.code() == code)
            .unwrap_or_else(|| panic!("missing {code}: {issues:#?}"))
    };
    let empty = by_code("variable_name.empty");
    assert_eq!(empty.severity, Severity::Error);
    assert_eq!(empty.field, "variables[0].name");
    assert_eq!(empty.target, FixTarget::project_field("variables[0].name"));
    assert_eq!(
        empty.params.get("variable").map(String::as_str),
        Some("empty")
    );
    assert_eq!(
        empty.params.get("variable_name").map(String::as_str),
        Some("empty")
    );

    let too_long = by_code("variable_name.too_long");
    assert_eq!(too_long.severity, Severity::Error);
    assert_eq!(too_long.field, "variables[1].name");
    assert_eq!(
        too_long.params.get("length").map(String::as_str),
        Some("61")
    );
    assert_eq!(too_long.params.get("max").map(String::as_str), Some("60"));
    assert_eq!(
        too_long.params.get("name").map(String::as_str),
        Some(long.as_str())
    );
    assert_eq!(
        too_long.target,
        FixTarget::project_field("variables[1].name")
    );

    let duplicate = by_code("variable_name.duplicate");
    assert_eq!(duplicate.severity, Severity::Warning);
    assert_eq!(duplicate.field, "variables[3].name");
    assert_eq!(
        duplicate.params.get("name").map(String::as_str),
        Some("Trust")
    );
    assert_eq!(
        duplicate.params.get("variable_name").map(String::as_str),
        Some("Trust")
    );
    assert_eq!(
        duplicate.target,
        FixTarget::project_field("variables[3].name")
    );
    assert!(
        !issues
            .iter()
            .any(|issue| issue.field.starts_with("variables[4]")),
        "unique name is valid: {issues:#?}"
    );
    // Existing variable issues use the display name in params for P2 text.
    let second = issues.iter().find(|issue| {
        issue.kind == IssueKind::VariableName
            && issue.params.get("variable").map(String::as_str) == Some("second")
    });
    assert!(second.is_some());
}
