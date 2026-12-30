//! Validation tests: one per issue kind, plus `examples/demo` must be clean.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use vn_core::{
    validate, validate_with_coverage, AssetIndex, ChoiceOption, CompareOp, Comparison, Condition,
    Exit, Issue, IssueKind, Project, Severity, Value,
};

fn base_files() -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{
            "format_version": 1,
            "title": "Test",
            "start_scene": "start",
            "variables": [
                {"id": "flag", "kind": "bool", "default": false},
                {"id": "score", "kind": "int", "default": 0},
                {"id": "name", "kind": "text", "default": "Ann"}
            ]
        }"#
        .into(),
    );
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/anna.png"}}"#
            .into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start", "title": "Start", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [
                {"type": "background", "asset": "assets/images/bg.png"},
                {"type": "show", "character": "anna", "expression": "neutral", "position": "center"},
                {"type": "line", "speaker": "anna", "text": "Hi"},
                {"type": "sound", "asset": "assets/audio/blip.wav"},
                {"type": "set", "variable": "flag", "value": true}
            ],
            "exit": {"type": "goto", "scene": "end"}
        }"#
        .into(),
    );
    files.insert(
        "scenes/end.json".into(),
        r#"{
            "id": "end", "title": "End", "graph_pos": {"x": 1.0, "y": 0.0},
            "steps": [{"type": "line", "text": "Bye"}],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    files
}

fn base_project() -> Project {
    Project::from_files(base_files()).unwrap()
}

fn base_assets() -> AssetIndex {
    AssetIndex::from_paths([
        "assets/images/bg.png",
        "assets/images/anna.png",
        "assets/audio/blip.wav",
        "ASSETS.md",
    ])
}

fn check_issues(project: &Project) -> Vec<Issue> {
    validate(project, &base_assets())
}

fn has(issues: &[Issue], kind: IssueKind, scene: Option<&str>, field: &str) -> bool {
    issues
        .iter()
        .any(|issue| issue.kind == kind && issue.scene.as_deref() == scene && issue.field == field)
}

#[test]
fn clean_project_has_no_issues() {
    assert!(check_issues(&base_project()).is_empty());
}

#[test]
fn missing_start_scene_is_an_error() {
    let mut project = base_project();
    project.meta.start_scene = "ghost".into();
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::MissingStartScene,
        None,
        "start_scene"
    ));
    assert!(issues
        .iter()
        .any(|i| i.severity == Severity::Error && i.kind == IssueKind::MissingStartScene));
    // No noisy unreachable warnings while the start scene is broken.
    assert!(!issues.iter().any(|i| i.kind == IssueKind::UnreachableScene));
}

#[test]
fn unreachable_scene_is_a_warning() {
    let mut project = base_project();
    let mut orphan = project.scene("end").unwrap().clone();
    orphan.id = "orphan".into();
    orphan.title = "Orphan".into();
    project.scenes.insert("orphan".into(), orphan);

    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::UnreachableScene,
        Some("orphan"),
        "scene"
    ));
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::UnreachableScene && i.severity == Severity::Warning));
}

#[test]
fn missing_goto_target_is_a_dead_end_with_a_stable_message() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().exit = Exit::Goto {
        scene: "ghost".into(),
    };

    let issues = check_issues(&project);
    assert!(has(&issues, IssueKind::DeadEnd, Some("start"), "target"));
    let issue = issues
        .iter()
        .find(|i| i.kind == IssueKind::DeadEnd && i.field == "target")
        .unwrap();
    assert_eq!(issue.severity, Severity::Error);
    assert_eq!(
        issue.message,
        "Scene \"Start\" jumps to \"ghost\", which does not exist. Fix the target or add that scene."
    );
}

#[test]
fn choice_with_no_options_is_an_error() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().exit = Exit::Choice { options: vec![] };
    let issues = check_issues(&project);
    assert!(has(&issues, IssueKind::DeadEnd, Some("start"), "options"));
    assert!(issues.iter().any(|i| i.kind == IssueKind::DeadEnd
        && i.field == "options"
        && i.severity == Severity::Error));
}

#[test]
fn choice_with_only_conditions_is_a_warning() {
    let mut project = base_project();
    let condition = condition("flag", CompareOp::Eq, Value::Bool(true));
    project.scenes.get_mut("start").unwrap().exit = Exit::Choice {
        options: vec![ChoiceOption {
            text: "Go".into(),
            target: "end".into(),
            condition: Some(condition),
            effects: vec![],
            transition: None,
        }],
    };
    let issues = check_issues(&project);
    assert!(issues.iter().any(|i| i.kind == IssueKind::DeadEnd
        && i.field == "options"
        && i.severity == Severity::Warning));
}

#[test]
fn silent_cycle_is_flagged() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start", "title": "Start", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [{"type": "set", "variable": "flag", "value": true}],
            "exit": {"type": "goto", "scene": "end"}
        }"#
        .into(),
    );
    files.insert(
        "scenes/end.json".into(),
        r#"{
            "id": "end", "title": "End", "graph_pos": {"x": 1.0, "y": 0.0},
            "steps": [],
            "exit": {"type": "goto", "scene": "start"}
        }"#
        .into(),
    );
    let project = Project::from_files(files).unwrap();
    let issues = check_issues(&project);
    assert!(has(&issues, IssueKind::Cycle, Some("start"), "exit"));
    assert!(has(&issues, IssueKind::Cycle, Some("end"), "exit"));
}

#[test]
fn missing_step_asset_is_an_error() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().steps[0] = vn_core::Step::Background {
        id: "x".into(),
        asset: "assets/images/gone.png".into(),
        transition: None,
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::MissingAsset,
        Some("start"),
        "asset"
    ));
    assert!(issues.iter().any(|i| i.kind == IssueKind::MissingAsset
        && i.step == Some(0)
        && i.severity == Severity::Error));
}

#[test]
fn examine_line_with_unknown_speaker_is_an_error() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start", "title": "Start", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [
                {"type": "hotspots", "id": "h", "complete": "manual", "hotspots": [
                    {"id": "a", "area": {"kind": "rect", "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2},
                     "then": {"examine": {"steps": [{"type": "line", "id": "sub", "speaker": "ghost", "text": "Hi"}]}}}
                ]}
            ],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    let issues = check_issues(&Project::from_files(files).unwrap());
    assert!(has(
        &issues,
        IssueKind::UnknownCharacter,
        Some("start"),
        "steps[0].hotspots[0].then.examine.steps[0].speaker"
    ));
}

#[test]
fn unknown_character_and_expression_are_errors() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().steps[1] = vn_core::Step::Show {
        id: "x".into(),
        character: "bob".into(),
        expression: "neutral".into(),
        position: vn_core::Position::Preset(vn_core::PositionPreset::Center),
        scale: 1.0,
        keep_layer: false,
        transition: None,
        move_transition: None,
        expression_transition: None,
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::UnknownCharacter,
        Some("start"),
        "character"
    ));

    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().steps[1] = vn_core::Step::Show {
        id: "x".into(),
        character: "anna".into(),
        expression: "sad".into(),
        position: vn_core::Position::Preset(vn_core::PositionPreset::Center),
        scale: 1.0,
        keep_layer: false,
        transition: None,
        move_transition: None,
        expression_transition: None,
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::UnknownExpression,
        Some("start"),
        "expression"
    ));
}

#[test]
fn missing_character_expression_asset_is_flagged() {
    let project = base_project();
    let assets = AssetIndex::from_paths(["assets/images/bg.png", "assets/audio/blip.wav"]);
    let issues = validate(&project, &assets);
    assert!(issues.iter().any(|i| i.kind == IssueKind::MissingAsset
        && i.scene.is_none()
        && i.field == "characters/anna.expressions.neutral"));
}

#[test]
fn unknown_variable_and_type_mismatch_in_set() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().steps[4] = vn_core::Step::Set {
        id: "x".into(),
        variable: "nope".into(),
        value: Value::Bool(true),
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::UnknownVariable,
        Some("start"),
        "variable"
    ));

    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().steps[4] = vn_core::Step::Set {
        id: "x".into(),
        variable: "flag".into(),
        value: Value::Text("yes".into()),
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::TypeMismatch,
        Some("start"),
        "value"
    ));
}

#[test]
fn conditions_report_precise_fields() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().exit = Exit::Choice {
        options: vec![
            ChoiceOption {
                text: "A".into(),
                target: "end".into(),
                condition: Some(condition("nope", CompareOp::Eq, Value::Bool(true))),
                effects: vec![],
                transition: None,
            },
            ChoiceOption {
                text: "B".into(),
                target: "end".into(),
                condition: Some(condition("score", CompareOp::Eq, Value::Bool(true))),
                effects: vec![vn_core::Effect::Set {
                    variable: "flag".into(),
                    value: Value::Text("x".into()),
                }],
                transition: None,
            },
        ],
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::UnknownVariable,
        Some("start"),
        "options[0].condition.all[0].variable"
    ));
    assert!(has(
        &issues,
        IssueKind::TypeMismatch,
        Some("start"),
        "options[1].condition.all[0].value"
    ));
    assert!(has(
        &issues,
        IssueKind::TypeMismatch,
        Some("start"),
        "options[1].effects[0].value"
    ));
}

#[test]
fn duplicate_and_invalid_ids_are_errors() {
    let mut project = base_project();
    let mut duplicate = project.meta.variables[0].clone();
    duplicate.id = "flag".into();
    project.meta.variables.push(duplicate);
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::DuplicateId,
        None,
        "variables[3].id"
    ));

    let mut project = base_project();
    let scene = project.scene("end").unwrap().clone();
    let mut bad = scene.clone();
    bad.id = "Bad".into();
    project.scenes.insert("Bad".into(), bad);
    let issues = check_issues(&project);
    assert!(has(&issues, IssueKind::InvalidId, Some("Bad"), "id"));
}

#[test]
fn unrenderable_characters_are_a_warning_with_coverage() {
    let project = base_project();
    let assets = base_assets();
    assert!(!validate(&project, &assets)
        .iter()
        .any(|i| i.kind == IssueKind::UnrenderableCharacters));

    let mut coverable = BTreeSet::new();
    coverable.insert(u32::from('H'));
    let issues = validate_with_coverage(&project, &assets, Some(&coverable));
    let issue = issues
        .iter()
        .find(|i| {
            i.kind == IssueKind::UnrenderableCharacters && i.scene.as_deref() == Some("start")
        })
        .expect("warning for the missing 'i'");
    assert_eq!(issue.severity, Severity::Warning);
    assert_eq!(issue.scene.as_deref(), Some("start"));
    assert_eq!(issue.step, Some(2));
    assert_eq!(issue.field, "text");
    assert!(issue.message.contains("\"i\""), "{}", issue.message);
}

#[test]
fn branch_targets_are_checked() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().exit = Exit::Branch {
        cases: vec![vn_core::BranchCase {
            condition: condition("flag", CompareOp::Eq, Value::Bool(true)),
            target: "ghost".into(),
        }],
        default: "end".into(),
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::DeadEnd,
        Some("start"),
        "cases[0].target"
    ));
}

fn condition(variable: &str, op: CompareOp, value: Value) -> Condition {
    Condition {
        all: vec![Comparison {
            variable: variable.into(),
            op,
            value,
        }],
    }
}

fn demo_files() -> BTreeMap<String, String> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
    let mut files = BTreeMap::new();
    collect_json(&root, &root, &mut files);
    files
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

fn demo_assets() -> AssetIndex {
    let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo/assets");
    let mut paths = Vec::new();
    collect_files(&assets, &assets, &mut paths);
    paths.push("ASSETS.md".to_string());
    AssetIndex::from_paths(paths)
}

fn collect_files(dir: &Path, root: &Path, out: &mut Vec<String>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            collect_files(&path, root, out);
        } else {
            let relative = path.strip_prefix(root.parent().unwrap()).unwrap();
            out.push(
                relative
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect::<Vec<_>>()
                    .join("/"),
            );
        }
    }
}

#[test]
fn demo_has_no_issues() {
    let project = Project::from_files(demo_files()).unwrap();
    let issues = validate(&project, &demo_assets());
    assert!(issues.is_empty(), "demo issues: {issues:#?}");
}

#[test]
fn variable_default_type_is_checked() {
    let mut project = base_project();
    project.meta.variables[0].default = Value::Text("yes".into());
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::TypeMismatch,
        None,
        "variables[0].default"
    ));
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::TypeMismatch && i.severity == Severity::Error));
}

#[test]
fn cycle_of_scenes_without_lines_is_flagged() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start", "title": "Start", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [{"type": "background", "asset": "assets/images/bg.png"}],
            "exit": {"type": "goto", "scene": "end"}
        }"#
        .into(),
    );
    files.insert(
        "scenes/end.json".into(),
        r#"{
            "id": "end", "title": "End", "graph_pos": {"x": 1.0, "y": 0.0},
            "steps": [{"type": "background", "asset": "assets/images/bg.png"}],
            "exit": {"type": "goto", "scene": "start"}
        }"#
        .into(),
    );
    let project = Project::from_files(files).unwrap();
    let issues = check_issues(&project);
    assert!(has(&issues, IssueKind::Cycle, Some("start"), "exit"));
    assert!(has(&issues, IssueKind::Cycle, Some("end"), "exit"));
}

#[test]
fn ordering_comparison_on_bool_is_flagged() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().exit = Exit::Choice {
        options: vec![ChoiceOption {
            text: "A".into(),
            target: "end".into(),
            condition: Some(condition("flag", CompareOp::Lt, Value::Bool(false))),
            effects: vec![],
            transition: None,
        }],
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::TypeMismatch,
        Some("start"),
        "options[0].condition.all[0].op"
    ));
}

#[test]
fn unsafe_asset_paths_are_flagged() {
    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().steps[0] = vn_core::Step::Background {
        id: "x".into(),
        asset: "..\\x.png".into(),
        transition: None,
    };
    let issues = check_issues(&project);
    assert!(has(
        &issues,
        IssueKind::InvalidAssetPath,
        Some("start"),
        "asset"
    ));
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::InvalidAssetPath && i.severity == Severity::Error));
}

#[test]
fn invalid_game_id_is_an_error_but_empty_is_fine() {
    let mut project = base_project();
    project.meta.game_id = Some("Bad Game Id".into());
    let issues = check_issues(&project);
    assert!(has(&issues, IssueKind::InvalidGameId, None, "game_id"));
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::InvalidGameId && i.severity == Severity::Error));

    project.meta.game_id = Some("valid_game_id".into());
    assert!(!check_issues(&project)
        .iter()
        .any(|i| i.kind == IssueKind::InvalidGameId));

    // Windows device names are not safe file names either.
    project.meta.game_id = Some("con".into());
    let issues = check_issues(&project);
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::InvalidGameId && i.severity == Severity::Error));

    // Empty behaves like absent: the player falls back to the title id.
    project.meta.game_id = Some(String::new());
    assert!(!check_issues(&project)
        .iter()
        .any(|i| i.kind == IssueKind::InvalidGameId));
}

#[test]
fn unrenderable_characters_cover_choice_options_and_titles() {
    let mut project = base_project();
    project.meta.title = "Крыша".into();
    project.scenes.get_mut("start").unwrap().exit = Exit::Choice {
        options: vec![ChoiceOption {
            text: "龍".into(),
            target: "end".into(),
            condition: None,
            effects: vec![],
            transition: None,
        }],
    };
    let mut coverable = BTreeSet::new();
    for c in "КрыаHelloBye".chars() {
        coverable.insert(u32::from(c));
    }
    let issues = validate_with_coverage(&project, &base_assets(), Some(&coverable));
    assert!(has(
        &issues,
        IssueKind::UnrenderableCharacters,
        None,
        "title"
    ));
    assert!(has(
        &issues,
        IssueKind::UnrenderableCharacters,
        Some("start"),
        "options[0].text"
    ));
}

#[test]
fn duplicate_or_empty_step_ids_are_errors() {
    let mut project = base_project();
    // ids are s1..; duplicate s2 on the first step.
    project.scenes.get_mut("start").unwrap().steps[0] = vn_core::Step::Background {
        id: "s2".into(),
        asset: "assets/images/bg.png".into(),
        transition: None,
    };
    let issues = check_issues(&project);
    assert!(has(&issues, IssueKind::DuplicateId, Some("start"), "id"));
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::DuplicateId && i.severity == Severity::Error));

    let mut project = base_project();
    project.scenes.get_mut("start").unwrap().steps[0] = vn_core::Step::Background {
        id: String::new(),
        asset: "assets/images/bg.png".into(),
        transition: None,
    };
    let issues = check_issues(&project);
    assert!(has(&issues, IssueKind::InvalidId, Some("start"), "id"));
}

#[test]
fn jump_cycles_are_flagged_even_when_lines_follow_the_jumps() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"jump","id":"j1","to":"end"},{"type":"line","id":"s2","text":"never"}],"exit":{"type":"end"}}"#.into(),
    );
    files.insert(
        "scenes/end.json".into(),
        r#"{"id":"end","title":"End","graph_pos":{"x":1.0,"y":0.0},"steps":[{"type":"jump","id":"j1","to":"start"},{"type":"line","id":"s2","text":"never"}],"exit":{"type":"end"}}"#.into(),
    );
    let project = Project::from_files(files).unwrap();
    let issues = validate(&project, &base_assets());
    assert!(has(&issues, IssueKind::Cycle, Some("start"), "exit"));
    assert!(has(&issues, IssueKind::Cycle, Some("end"), "exit"));
}

#[test]
fn steps_after_an_unconditional_jump_warn() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"jump","id":"j1","to":"end"},{"type":"line","id":"s2","text":"never"}],"exit":{"type":"end"}}"#.into(),
    );
    let project = Project::from_files(files).unwrap();
    let issues = validate(&project, &base_assets());
    assert!(issues.iter().any(|issue| issue.kind == IssueKind::DeadEnd
        && issue.severity == Severity::Warning
        && issue.field == "steps"
        && issue.step == Some(1)));
}

#[test]
fn mid_scene_choice_options_are_validated_and_reachable() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"choice","id":"c1","options":[{"label":"go","then":{"goto":"end"}},{"label":"stay","then":"continue"}]}],"exit":{"type":"end"}}"#.into(),
    );
    let issues = validate(&Project::from_files(files.clone()).unwrap(), &base_assets());
    assert!(!issues.iter().any(|i| i.kind == IssueKind::UnreachableScene));

    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"choice","id":"c1","options":[{"label":"bad","then":{"goto":"missing"}},{"label":"noop","then":"continue","effects":[{"type":"set","variable":"missing","value":1}]}]}],"exit":{"type":"end"}}"#.into(),
    );
    let issues = validate(&Project::from_files(files.clone()).unwrap(), &base_assets());
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::DeadEnd && i.field == "options[0].then.goto"));
    assert!(issues.iter().any(|i| i.kind == IssueKind::UnknownVariable));

    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"choice","id":"c1","options":[]}],"exit":{"type":"end"}}"#.into(),
    );
    let issues = validate(&Project::from_files(files).unwrap(), &base_assets());
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::DeadEnd && i.severity == Severity::Error));
}

#[test]
fn missing_credits_warns_only_when_assets_exist() {
    let project = base_project();
    let no_credits = AssetIndex::from_paths(["assets/images/bg.png"]);
    let issues = validate(&project, &no_credits);
    // The story uses bg.png: the warning that names it, not a second one (#34vvptaa).
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::AssetMissingLicence
            && i.severity == Severity::Warning
            && i.field == "assets"));
    assert!(!issues.iter().any(|i| i.kind == IssueKind::MissingCredits));
    // Only an unused file lacks a licence: no warning (#34vvptaa).
    let unused = AssetIndex::from_paths(["assets/images/bg.png", "assets/images/other.png"]);
    let mut licensed = project.clone();
    licensed.meta.assets.insert(
        "assets/images/bg.png".into(),
        serde_json::from_str(r#"{"licence":"cc0"}"#).unwrap(),
    );
    let issues = validate(&licensed, &unused);
    assert!(!issues.iter().any(|i| i.kind == IssueKind::MissingCredits));
    assert!(!issues
        .iter()
        .any(|i| i.kind == IssueKind::AssetMissingLicence));

    let no_assets = validate(&project, &AssetIndex::new());
    assert!(!no_assets
        .iter()
        .any(|i| i.kind == IssueKind::MissingCredits));

    let with_credits = validate(&base_project(), &base_assets());
    assert!(!with_credits
        .iter()
        .any(|i| i.kind == IssueKind::MissingCredits));
}

#[test]
fn issue_params_name_the_actual_object_not_the_scene() {
    let mut files = base_files();
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"smile":"assets/images/missing.png"}}"#.into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Утро","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"background","id":"s1","asset":"assets/images/bg.png"},
            {"type":"show","id":"s1","character":"bob","expression":"smile","position":"center"},
            {"type":"show","id":"s2","character":"anna","expression":"sad","position":"center"},
            {"type":"jump","id":"s3","to":"missing"},
            {"type":"line","id":"s4","text":"hi"}
        ],"exit":{"type":"end"}}"#
            .into(),
    );
    let issues = validate(&Project::from_files(files).unwrap(), &base_assets());
    let missing = issues
        .iter()
        .find(|i| i.kind == IssueKind::MissingAsset)
        .unwrap();
    assert_eq!(
        missing.params.get("asset").map(String::as_str),
        Some("assets/images/missing.png")
    );
    let unknown = issues
        .iter()
        .find(|i| i.kind == IssueKind::UnknownCharacter)
        .unwrap();
    assert_eq!(
        unknown.params.get("character").map(String::as_str),
        Some("bob")
    );
    let expr = issues
        .iter()
        .find(|i| i.kind == IssueKind::UnknownExpression)
        .unwrap();
    assert_eq!(
        expr.params.get("expression").map(String::as_str),
        Some("sad")
    );
    let dup = issues
        .iter()
        .find(|i| i.kind == IssueKind::DuplicateId)
        .unwrap();
    assert_eq!(dup.params.get("id").map(String::as_str), Some("s1"));
    let dead = issues
        .iter()
        .find(|i| i.kind == IssueKind::DeadEnd && i.field == "to")
        .unwrap();
    assert_eq!(
        dead.params.get("target").map(String::as_str),
        Some("missing")
    );
    assert_eq!(
        dead.params.get("scene_title").map(String::as_str),
        Some("Утро")
    );
}

#[test]
fn issue_params_cover_reasons_theme_and_unrenderable_text() {
    let mut files = base_files();
    files.insert(
        "project.json".into(),
        r#"{"format_version":4,"title":"Test","game_id":"CON","start_scene":"missing","variables":[
            {"id":"Bad","kind":"bool","default":false},
            {"id":"flag","kind":"bool","default":"oops"},
            {"id":"flag","kind":"int","default":1}
        ]}"#
        .into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Утро","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"jump","id":"j","to":"nowhere"},
            {"type":"set","id":"set","variable":"ghost","value":true},
            {"type":"line","id":"line","speaker":"anna","text":"Привет"}
        ],"exit":{"type":"end"}}"#
            .into(),
    );
    let project = Project::from_files(files).unwrap();
    let no_cover = BTreeSet::new();
    let issues = validate_with_coverage(&project, &base_assets(), Some(&no_cover));

    let dead = issues
        .iter()
        .find(|i| i.kind == IssueKind::DeadEnd && i.field == "to")
        .unwrap();
    assert_eq!(
        dead.params.get("reason").map(String::as_str),
        Some("missing_target")
    );
    assert_eq!(
        dead.params.get("target").map(String::as_str),
        Some("nowhere")
    );

    let invalid = issues
        .iter()
        .find(|i| i.kind == IssueKind::InvalidId && i.field == "variables[0].id")
        .unwrap();
    assert_eq!(invalid.params.get("id").map(String::as_str), Some("Bad"));
    assert_eq!(
        invalid.params.get("reason").map(String::as_str),
        Some("variable_id")
    );

    let mismatch = issues
        .iter()
        .find(|i| i.kind == IssueKind::TypeMismatch && i.field == "variables[1].default")
        .unwrap();
    assert_eq!(
        mismatch.params.get("reason").map(String::as_str),
        Some("default")
    );
    assert_eq!(
        mismatch.params.get("variable").map(String::as_str),
        Some("flag")
    );

    let unknown_var = issues
        .iter()
        .find(|i| i.kind == IssueKind::UnknownVariable)
        .unwrap();
    assert_eq!(
        unknown_var.params.get("variable").map(String::as_str),
        Some("ghost")
    );

    let unrenderable = issues
        .iter()
        .find(|i| {
            i.kind == IssueKind::UnrenderableCharacters
                && i.field == "text"
                && i.scene.as_deref() == Some("start")
        })
        .unwrap();
    assert!(
        unrenderable
            .params
            .get("chars")
            .is_some_and(|c| c.contains("П")),
        "{:?}",
        unrenderable.params
    );
    assert_eq!(
        unrenderable.params.get("field").map(String::as_str),
        Some("text")
    );

    let theme = vn_core::theme::Theme::from_json(
        r##"{"dialogue":{"box":{"color":"red","image":"assets/images/missing.png"}},
             "fonts":{"ui":{"path":"assets/fonts/missing.otf","license":"assets/fonts/nope.txt"}}}"##,
    )
    .unwrap();
    let theme_issues = vn_core::theme::validate(&theme, &base_assets());
    assert!(theme_issues.iter().any(|i| i.kind == IssueKind::ThemeValue
        && i.params.get("value").map(String::as_str) == Some("red")));
    assert!(theme_issues
        .iter()
        .any(|i| i.kind == IssueKind::ThemeMissingAsset
            && i.params.get("asset").map(String::as_str) == Some("assets/images/missing.png")));
    assert!(theme_issues
        .iter()
        .any(|i| i.kind == IssueKind::ThemeMissingFontLicense && i.params.contains_key("value")));
}

#[test]
fn animation_refs_validate_missing_broken_and_spec_layout() {
    use vn_core::animation::AnimationSources;
    let mut files = base_files();
    files.insert(
        "project.json".into(),
        r#"{"format_version":5,"title":"Test","start_scene":"start","variables":[]}"#.into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"background","id":"b","asset":"assets/images/hugo.anim.json"},
            {"type":"background","id":"m","asset":"assets/images/gone.anim.json"}
        ],"exit":{"type":"end"}}"#
            .into(),
    );
    let project = Project::from_files(files).unwrap();
    let assets =
        AssetIndex::from_paths(["assets/images/hugo.webp", "assets/images/hugo.anim.json"]);
    let mut texts = BTreeMap::new();
    texts.insert(
        "assets/images/hugo.anim.json".into(),
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/hugo.webp"}}"#
            .into(),
    );
    let sources = AnimationSources {
        texts,
        dims: Default::default(),
    };
    let issues = vn_core::validate_with_animations(&project, &assets, None, &sources);
    assert!(!issues
        .iter()
        .any(|i| i.params.get("reason").map(String::as_str) == Some("collision")));
    assert!(issues
        .iter()
        .any(|i| i.params.get("path").map(String::as_str) == Some("assets/images/gone.anim.json")));

    let mut broken = sources.clone();
    broken
        .texts
        .insert("assets/images/hugo.anim.json".into(), "{".into());
    let issues = vn_core::validate_with_animations(&project, &assets, None, &broken);
    assert!(issues.iter().any(|i| i.kind == IssueKind::AnimationInvalid
        && i.params.get("reason").map(String::as_str) == Some("parse")));
}

#[test]
fn rich_text_diagnostics_are_structured_project_issues() {
    let mut files = base_files();
    files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"Test","start_scene":"start","variables":[]}"#.into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r##"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"line","id":"l1","text":"Hi {b}bold{/b} {foo} {color=red}x"},
            {"type":"choice","id":"c1","options":[
                {"label":"Go {w=1}now","then":"continue"},
                {"label":"Fine {font=nope}x{/font}","then":"continue"}
            ]}
        ],"exit":{"type":"choice","options":[{"text":"Exit {speed=2}x{/speed}","target":"start"}]}}"##.into(),
    );
    let mut project = Project::from_files(files).unwrap();
    project.meta.format_version = 6;
    let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
    let issues = validate(&project, &assets);
    let rich: Vec<_> = issues
        .iter()
        .filter(|i| {
            matches!(
                i.kind,
                IssueKind::RichTextSyntax
                    | IssueKind::RichTextUnknownTag
                    | IssueKind::RichTextBadValue
                    | IssueKind::TextControlInChoice
            )
        })
        .collect();
    assert!(
        rich.iter().any(|i| i.kind == IssueKind::RichTextUnknownTag
            && i.params.get("tag").map(String::as_str) == Some("foo")),
        "{rich:?}"
    );
    assert!(
        rich.iter().any(|i| i.kind == IssueKind::RichTextBadValue
            && i.params.get("value").map(String::as_str) == Some("red")),
        "{rich:?}"
    );
    assert!(
        rich.iter()
            .any(|i| i.kind == IssueKind::TextControlInChoice && i.field == "options[0].label"),
        "{rich:?}"
    );
    assert!(
        rich.iter().any(|i| i.kind == IssueKind::RichTextBadValue
            && i.field == "options[1].label"
            && i.params.get("reason").map(String::as_str) == Some("unknown_font")),
        "{rich:?}"
    );
    assert!(
        rich.iter()
            .any(|i| i.kind == IssueKind::TextControlInChoice && i.field == "options[0].text"),
        "{rich:?}"
    );
    // Theme player choice ids make `{font=reader}` valid.
    let extra: std::collections::BTreeSet<String> = ["reader".to_string()].into_iter().collect();
    let clean = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"Hi {font=reader}x{/font} {{braces}"}
    ],"exit":{"type":"end"}}"#;
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"Test","start_scene":"start","variables":[]}"#.into(),
    );
    files.insert("scenes/start.json".into(), clean.into());
    let project = Project::from_files(files).unwrap();
    let issues =
        vn_core::validate::validate_with_fonts(&project, &assets, None, None, Some(&extra));
    assert!(
        !issues.iter().any(|i| i.kind == IssueKind::RichTextBadValue),
        "{issues:?}"
    );
}

#[test]
fn v5_projects_do_not_get_rich_text_validation_but_v6_does() {
    let mut files = base_files();
    files.insert(
        "project.json".into(),
        r#"{"format_version":5,"title":"Test","start_scene":"start","variables":[]}"#.into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"line","id":"l1","text":"Hmm {sigh}"},
            {"type":"choice","id":"c1","options":[{"label":"Go {w=1}x","then":"continue"}]}
        ],"exit":{"type":"choice","options":[{"text":"Exit {speed=2}x","target":"start"}]}}"#
            .into(),
    );
    let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
    let is_rich = |i: &&Issue| {
        matches!(
            i.kind,
            IssueKind::RichTextSyntax
                | IssueKind::RichTextUnknownTag
                | IssueKind::RichTextBadValue
                | IssueKind::TextControlInChoice
        )
    };
    // Loaded as a v5 project from disk: literal braces are plain text.
    let project = Project::from_files(files.clone()).unwrap();
    let issues = validate(&project, &assets);
    assert_eq!(issues.iter().filter(is_rich).count(), 0, "{issues:?}");

    // A v6 project on disk (no `{` escaping migration) gets the rich-text checks.
    let mut v6_files = files.clone();
    v6_files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"Test","start_scene":"start","variables":[]}"#.into(),
    );
    let v6 = Project::from_files(v6_files).unwrap();
    let issues = validate(&v6, &assets);
    let rich: Vec<_> = issues.iter().filter(is_rich).collect();
    assert!(
        rich.iter()
            .any(|i| i.kind == IssueKind::RichTextUnknownTag && i.field == "text"),
        "{rich:?}"
    );
    assert!(
        rich.iter()
            .any(|i| i.kind == IssueKind::TextControlInChoice && i.field == "options[0].label"),
        "{rich:?}"
    );
    assert!(
        rich.iter()
            .any(|i| i.kind == IssueKind::TextControlInChoice && i.field == "options[0].text"),
        "{rich:?}"
    );
}

#[test]
fn scene_reachable_only_by_hotspot_goto_is_not_unreachable() {
    let mut files = base_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start", "title": "Start", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [{
                "type": "hotspots", "complete": "all_required",
                "hotspots": [{"id": "h1", "cursor": "pointer", "once": false, "required": false, "then": {"goto": "end"}}]
            }],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    let project = Project::from_files(files).unwrap();
    let issues = validate(&project, &base_assets());
    assert!(
        !issues.iter().any(|i| i.kind == IssueKind::UnreachableScene),
        "hotspot goto must make the target reachable: {issues:#?}"
    );
}
