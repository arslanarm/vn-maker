//! Generates the editor's real validator fixture. `UPDATE_FIXTURES=1 cargo test -p vn-core --test issues_fixture` rewrites it.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

use vn_core::animation::{animated_gif_hint, validate_animation_with_dims};
use vn_core::issues::FixTarget;
use vn_core::{validate, validate_with_coverage, AssetIndex, Issue, IssueKind, Project, Severity};

fn fixture_issues() -> Vec<Issue> {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":5,"title":"Test","game_id":"CON","start_scene":"start","variables":[
        {"id":"Bad","kind":"bool","default":false},
        {"id":"flag","kind":"bool","default":"oops"},
        {"id":"flag","kind":"int","default":1}
    ]}"#
        .to_string(),
    );
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{
        "smile":"assets/images/missing.png","bad":"../bad.png"}}"#
            .to_string(),
    );
    files.insert("scenes/start.json".into(), r#"{"id":"start","title":"Утро","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"background","id":"s1","asset":"assets/images/bg.png"},
        {"type":"background","id":"s1","asset":"assets/images/gone.png"},
        {"type":"show","id":"s2","character":"bob","expression":"smile","position":"center"},
        {"type":"show","id":"s3","character":"anna","expression":"sad","position":"center"},
        {"type":"set","id":"s4","variable":"ghost","value":true},
        {"type":"jump","id":"s5","to":"nowhere"},
        {"type":"line","id":"s6","speaker":"anna","text":"Привет"},
        {"type":"choice","id":"s7","options":[]},
        {"type":"choice","id":"s8","options":[{"label":"only","condition":{"all":[{"variable":"flag","op":"eq","value":true}]},"then":"continue"}]},
        {"type":"jump","id":"s9","to":"start","when":{"all":[{"variable":"flag","op":"lt","value":1}]}},
        {"type":"camera","id":"cam1","zoom":9.0,"x":1.5},
        {"type":"camera","id":"cam2","zoom":4.0,"x":0.05},
        {"type":"camera_shake","id":"shake","strength":2.0,"duration_ms":0}
    ],"exit":{"type":"end"}}"#.to_string());
    files.insert(
        "scenes/loop.json".into(),
        r#"{"id":"loop","title":"Петля","graph_pos":{"x":1.0,"y":0.0},"steps":[
        {"type":"jump","id":"j","to":"loop"},
        {"type":"line","id":"never","text":"never"},
        {"type":"set","id":"badval","variable":"flag","value":1}
    ],"exit":{"type":"end"}}"#
            .to_string(),
    );
    let project = Project::from_files(files).unwrap();
    let assets = AssetIndex::from_paths(["assets/images/bg.png"]);
    let empty: BTreeSet<u32> = BTreeSet::new();
    let mut issues = validate_with_coverage(&project, &assets, Some(&empty));
    // Invalid ids cannot be loaded from files (from_files rejects them), so
    // construct them in memory for the remaining reason variants.
    let mut bad = project.clone();
    bad.meta.start_scene = "Bad Start".into();
    bad.characters.insert(
        "Bad".into(),
        vn_core::Character {
            id: "Bad".into(),
            display_name: "Bad".into(),
            name_color: None,
            expressions: Default::default(),
            talk: Default::default(),
        },
    );
    let mut bad_scene = bad.scenes.get("loop").unwrap().clone();
    bad_scene.id = "Bad Scene".into();
    bad.scenes.insert("Bad Scene".into(), bad_scene);
    for step in &mut bad.scenes.get_mut("start").unwrap().steps {
        if let vn_core::Step::Show { id, .. } = step {
            *id = "Bad Id".into();
            break;
        }
    }
    issues.extend(
        validate_with_coverage(&bad, &assets, Some(&empty))
            .into_iter()
            .filter(|issue| {
                matches!(
                    issue.kind,
                    IssueKind::InvalidId | IssueKind::MissingStartScene
                )
            }),
    );
    let theme = vn_core::theme::Theme::from_json(
        r##"{"dialogue":{"box":{"color":"red","image":"assets/images/missing.png"}},
        "title":{"background":"../bad.png"},
        "fonts":{"ui":{"path":"assets/fonts/missing.otf","license":"assets/fonts/nope.txt"}}}"##,
    )
    .unwrap();
    issues.extend(vn_core::theme::validate(&theme, &assets));
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::FontFallback,
        reason: Some("detail".into()),
        scene: None,
        step: None,
        field: "font".into(),
        message: "No font is available.".into(),
        params: [("field".to_string(), "font".to_string())].into(),
        target: FixTarget::theme_field("font"),
    });
    let mut faux_params = BTreeMap::new();
    faux_params.insert("field".to_string(), "fonts".to_string());
    faux_params.insert("value".to_string(), "assets/fonts/MyFont.otf".to_string());
    faux_params.insert("reason".to_string(), "faux".to_string());
    faux_params.insert("style".to_string(), "bold".to_string());
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::FontFallback,
        reason: Some("faux".into()),
        scene: None,
        step: None,
        field: "fonts".into(),
        message: "Custom font `assets/fonts/MyFont.otf` has no bold face; faux bold will be used."
            .into(),
        params: faux_params,
        target: FixTarget::theme_field("fonts"),
    });
    let mut builtin_params = BTreeMap::new();
    builtin_params.insert("field".to_string(), "fonts".to_string());
    builtin_params.insert("value".to_string(), "dialogue".to_string());
    builtin_params.insert("reason".to_string(), "faux_builtin".to_string());
    builtin_params.insert("style".to_string(), "italic".to_string());
    issues.push(Issue {
        severity: Severity::Warning,
        kind: IssueKind::FontFallback,
        reason: Some("faux_builtin".into()),
        scene: None,
        step: None,
        field: "fonts".into(),
        message: "Built-in dialogue font has no italic face; faux italic will be used.".into(),
        params: builtin_params,
        target: FixTarget::theme_field("fonts"),
    });
    issues.push(animated_gif_hint("assets/images/raw.gif", 12));
    issues.extend(validate_animation_with_dims(
        "assets/images/broken.anim.json",
        "{",
        None,
    ));
    issues.extend(validate_animation_with_dims(
        "assets/images/anim.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/other/a.webp"},"scale":0.1,"fps":0}"#,
        Some(&[(3000, 10), (3000, 10)]),
    ));
    let warn_frames = vec![(4, 4); 129];
    issues.extend(validate_animation_with_dims(
        "assets/images/anim2.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/anim2.webp"},"scale":0.25}"#,
        Some(&warn_frames),
    ));
    let error_frames = vec![(4, 4); 513];
    issues.extend(validate_animation_with_dims(
        "assets/images/anim3.anim.json",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/anim3.webp"},"scale":0.25}"#,
        Some(&error_frames),
    ));
    for reason in vn_core::screens::SCREENS_REASONS {
        let mut params = std::collections::BTreeMap::new();
        params.insert("field".to_string(), "screens".to_string());
        params.insert("reason".to_string(), (*reason).to_string());
        match *reason {
            "invalid_id" | "duplicate_id" | "empty_section" | "unlocks_immediately" => {
                params.insert("id".to_string(), "sample_id".to_string());
            }
            "unknown_achievement" | "unknown_extra" => {
                params.insert("value".to_string(), "sample_value".to_string());
            }
            "version" | "text_too_long" | "range" => {
                params.insert("actual".to_string(), "1".to_string());
            }
            "unknown_variable" | "bool_ordering" | "value_type" => {
                params.insert("variable".to_string(), "sample_var".to_string());
            }
            "invalid_path" | "missing_asset" => {
                params.insert("asset".to_string(), "assets/images/sample.png".to_string());
            }
            _ => {}
        }
        issues.push(Issue {
            severity: if *reason == "empty_section" || *reason == "unlocks_immediately" {
                Severity::Warning
            } else {
                Severity::Error
            },
            kind: IssueKind::ScreensInvalid,
            reason: Some((*reason).to_string()),
            scene: None,
            step: None,
            field: "screens".into(),
            message: format!("screens fixture issue `{reason}`"),
            params,
            target: FixTarget::screens_field("screens", None),
        });
    }
    let mut rich_files: BTreeMap<String, String> = BTreeMap::new();
    rich_files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"Rich","start_scene":"start","variables":[]}"#.into(),
    );
    let mut texts = vec![
        "open {".to_string(),
        "{b}{/b}".repeat(129),
        "{}".into(),
        "{b}x{/b=1}".into(),
        "{/b}".into(),
        "{b}{i}x{/b}".into(),
        format!("{}x{}", "{b}".repeat(17), "{/b}".repeat(17)),
        "{shake}{shake}x{/shake}{/shake}".into(),
        "{b}x".into(),
        "{b=1}x{/b}".into(),
        "{color=red}x{/color}".into(),
        "{size=201%}x{/size}".into(),
        "{font=!}x{/font}".into(),
        "{font=nope}x{/font}".into(),
        "{w=11}".into(),
        "{speed=5}x{/speed}".into(),
        "{shake=0}x{/shake}".into(),
        "{wave=51}x{/wave}".into(),
    ];
    let steps: Vec<serde_json::Value> = texts
        .drain(..)
        .enumerate()
        .map(|(i, text)| serde_json::json!({"type":"line","id":format!("l{i}"),"text":text}))
        .collect();
    let scene = serde_json::json!({
        "id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},
        "steps":steps,
        "exit":{"type":"choice","options":[
            {"text":"Exit {w=1}x","target":"start"},
            {"text":"Exit {speed=2}x{/speed}","target":"start"}
        ]}
    });
    rich_files.insert("scenes/start.json".into(), scene.to_string());
    let rich_project = Project::from_files(rich_files).unwrap();
    let rich_assets = AssetIndex::from_paths(std::iter::empty::<&str>());
    issues.extend(
        validate(&rich_project, &rich_assets)
            .into_iter()
            .filter(|i| {
                matches!(
                    i.kind,
                    IssueKind::RichTextSyntax
                        | IssueKind::RichTextUnknownTag
                        | IssueKind::RichTextBadValue
                        | IssueKind::TextControlInChoice
                )
            }),
    );
    for (kind, reasons) in [
        (
            IssueKind::TransitionInvalid,
            vn_core::transitions::TRANSITION_REASONS,
        ),
        (
            IssueKind::HotspotInvalid,
            vn_core::validate::HOTSPOT_REASONS,
        ),
    ] {
        for reason in reasons {
            let mut params = BTreeMap::new();
            params.insert("field".to_string(), "v7".to_string());
            params.insert("reason".to_string(), (*reason).to_string());
            issues.push(Issue {
                severity: if matches!(
                    *reason,
                    "continue_transition"
                        | "unknown_target"
                        | "required_goto"
                        | "empty_examine"
                        | "conditional_required"
                        | "all_conditional"
                        | "all_hidden"
                        | "tiny_target"
                        | "overlap"
                        | "aspect_outside"
                ) {
                    Severity::Warning
                } else {
                    Severity::Error
                },
                kind,
                reason: Some((*reason).to_string()),
                scene: None,
                step: None,
                field: "v7".into(),
                message: format!("v7 fixture issue `{reason}`"),
                params,
                target: FixTarget::story_field("start", Some(0), Some("s1".into()), "v7"),
            });
        }
    }
    issues
}

#[test]
fn editor_issues_fixture_is_current() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../vn-editor/ui/src/problems/__fixtures__/issues.json");
    let generated = serde_json::to_string_pretty(&fixture_issues()).unwrap() + "\n";
    if std::env::var("UPDATE_FIXTURES").ok().as_deref() == Some("1") {
        std::fs::write(&path, &generated).unwrap();
        return;
    }
    let committed = std::fs::read_to_string(&path).unwrap();
    assert_eq!(
        committed, generated,
        "run UPDATE_FIXTURES=1 cargo test -p vn-core --test issues_fixture"
    );
}

#[test]
fn fixture_issues_have_targets_and_manifest_codes() {
    let manifest: std::collections::BTreeSet<String> = vn_core::ISSUE_CODE_MANIFEST
        .iter()
        .map(|entry| entry.code.to_string())
        .collect();
    let issues = fixture_issues();
    assert!(!issues.is_empty());
    for issue in &issues {
        assert!(
            !issue.target.is_none(),
            "fixture issue `{}` has no target",
            issue.code()
        );
        assert!(
            manifest.contains(&issue.code()),
            "fixture issue code `{}` is missing from ISSUE_CODE_MANIFEST",
            issue.code()
        );
        assert!(
            issue.reason.is_some() || !issue.params.contains_key("reason"),
            "fixture issue `{}` has params.reason but no structured reason",
            issue.code()
        );
    }
}

#[test]
fn rich_reasons_are_all_in_fixture() {
    let issues = fixture_issues();
    for reason in vn_core::rich::RICH_SYNTAX_REASONS {
        assert!(
            issues.iter().any(|i| i.kind == IssueKind::RichTextSyntax
                && i.params.get("reason").map(String::as_str) == Some(*reason)),
            "missing syntax reason {reason}"
        );
    }
    for reason in vn_core::rich::RICH_BAD_VALUE_REASONS {
        assert!(
            issues.iter().any(|i| i.kind == IssueKind::RichTextBadValue
                && i.params.get("reason").map(String::as_str) == Some(*reason)),
            "missing bad value reason {reason}"
        );
    }
    assert!(issues
        .iter()
        .any(|i| i.kind == IssueKind::TextControlInChoice));
}
