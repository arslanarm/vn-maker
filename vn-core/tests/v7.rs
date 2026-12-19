use std::collections::BTreeMap;
use vn_core::model::{Transition, TransitionKind};
use vn_core::transitions::{resolve_scene_change, TransitionContext};
use vn_core::{validate, AssetIndex, IssueKind, Project};

#[test]
fn v6_to_v7_keeps_data_and_validates_transition_policy() {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"T","start_scene":"start","variables":[]}"#.into(),
    );
    files.insert("scenes/start.json".into(), r##"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"background","id":"b","asset":"assets/images/bg.png","transition":{"kind":"push","direction":"left","duration_ms":5000,"skippable":false}},
        {"type":"show","id":"s","character":"anna","expression":"sad","position":"center","move_transition":{"kind":"dissolve"},"transition":{"kind":"fade","wait":true}},
        {"type":"jump","id":"j","to":"next","transition":{"kind":"slide","direction":"up","duration_ms":6000,"scale_from":5}},
        {"type":"hotspots","id":"h","complete":"all_required","views":[
          {"id":"front","nav":{"right":"side"},"hotspots":[
            {"id":"door","area":{"kind":"rect","x":0.6,"y":0.1,"w":0.4,"h":0.5},"required":true,"then":{"goto":"next"}},
            {"id":"both","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.1,"h":0.1},"target":{"kind":"sprite","character":"nope"},"then":"continue"}
          ]},
          {"id":"side","hotspots":[{"id":"door","area":{"kind":"polygon","points":[{"x":0.0,"y":0.0},{"x":0.5,"y":0.5},{"x":0.0,"y":0.5}]},"then":"continue"}]}
        ]}
    ],"exit":{"type":"end"}}"##.into());
    files.insert("assets/images/bg.png".into(), String::new());
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"sad":"assets/images/bg.png"}}"#
            .into(),
    );
    let project = Project::from_files(files).unwrap();
    assert_eq!(project.meta.format_version, vn_core::FORMAT_VERSION);
    let assets = AssetIndex::from_paths(["assets/images/bg.png"]);
    let issues = validate(&project, &assets);
    assert!(
        issues.iter().any(|i| i.kind == IssueKind::TransitionInvalid
            && i.params.get("reason").map(String::as_str) == Some("kind")),
        "{issues:?}"
    );
    assert!(
        issues.iter().any(|i| i.kind == IssueKind::TransitionInvalid
            && i.params.get("reason").map(String::as_str) == Some("duration")),
        "{issues:?}"
    );
    assert!(
        issues.iter().any(|i| i.kind == IssueKind::HotspotInvalid
            && i.params.get("reason").map(String::as_str) == Some("duplicate_hotspot")),
        "{issues:?}"
    );
    assert!(
        issues.iter().any(|i| i.kind == IssueKind::HotspotInvalid
            && i.params.get("reason").map(String::as_str) == Some("area_target_xor")),
        "{issues:?}"
    );
    assert!(
        issues.iter().any(|i| i.kind == IssueKind::HotspotInvalid
            && i.params.get("reason").map(String::as_str) == Some("required_goto")),
        "{issues:?}"
    );
    assert!(TransitionContext::Expression.allows(TransitionKind::Dissolve));
    assert!(!TransitionContext::Move.allows(TransitionKind::Fade));

    let explicit = Transition {
        kind: Some(TransitionKind::Slide),
        ..Transition::default()
    };
    let exit = Transition {
        kind: Some(TransitionKind::Fade),
        ..Transition::default()
    };
    let enter = Transition {
        kind: Some(TransitionKind::Dissolve),
        ..Transition::default()
    };
    let theme = Transition {
        kind: Some(TransitionKind::Fade),
        duration_ms: Some(400.0),
        easing: Some(vn_core::model::Easing::Linear),
        ..Transition::default()
    };
    let merged = resolve_scene_change(Some(&explicit), Some(&exit), Some(&enter), Some(&theme));
    assert_eq!(merged.kind, TransitionKind::Slide);
    assert_eq!(merged.duration_ms, 400.0, "absent fields inherit theme");
    assert_eq!(merged.easing, vn_core::model::Easing::Linear);
    assert_eq!(
        resolve_scene_change(None, Some(&exit), Some(&enter), Some(&theme)).kind,
        TransitionKind::Fade
    );
    assert_eq!(
        resolve_scene_change(None, None, Some(&enter), Some(&theme)).kind,
        TransitionKind::Dissolve
    );
    assert_eq!(
        resolve_scene_change(
            None,
            None,
            None,
            Some(&Transition {
                kind: Some(TransitionKind::Zoom),
                ..Transition::default()
            })
        )
        .kind,
        TransitionKind::Zoom
    );
    let none = Transition {
        kind: Some(TransitionKind::None),
        ..Transition::default()
    };
    assert_eq!(
        resolve_scene_change(Some(&none), Some(&exit), None, Some(&theme)).kind,
        TransitionKind::None
    );

    // v6 insert fallback: theme transitions.show, else fade 200.
    let fallback = vn_core::transitions::insert_fallback(None);
    assert_eq!(fallback.kind, Some(TransitionKind::Fade));
    assert_eq!(fallback.duration_ms, Some(200.0));
    let from_theme = vn_core::transitions::insert_fallback(Some(&Transition {
        kind: Some(TransitionKind::Dissolve),
        ..Transition::default()
    }));
    assert_eq!(from_theme.kind, Some(TransitionKind::Dissolve));
    assert_eq!(from_theme.duration_ms, Some(200.0));

    // Partial transition round-trips without adding absent fields.
    let project_json = vn_core::Project::from_files({
        let mut f: BTreeMap<String, String> = BTreeMap::new();
        f.insert("project.json".into(), r#"{"format_version":6,"title":"T","start_scene":"s","variables":[]}"#.into());
        f.insert("scenes/s.json".into(), r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"jump","id":"j","to":"s","transition":{"kind":"slide"}}],"exit":{"type":"end"}}"#.into());
        f
    }).unwrap().to_files().unwrap();
    assert!(
        project_json["scenes/s.json"]
            .contains("\"transition\": {\n        \"kind\": \"slide\"\n      }"),
        "{}",
        project_json["scenes/s.json"]
    );
}

#[test]
fn hotspot_aspect_tiny_and_overlap_warnings_through_validate() {
    let scene = r##"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"left","hotspots":[{"id":"a","area":{"kind":"rect","x":0.0,"y":0.4,"w":0.1,"h":0.2},"then":"continue"}]},
        {"type":"hotspots","id":"top","hotspots":[{"id":"a","area":{"kind":"rect","x":0.4,"y":0.0,"w":0.2,"h":0.1},"then":"continue"}]},
        {"type":"hotspots","id":"center","hotspots":[{"id":"a","area":{"kind":"rect","x":0.45,"y":0.45,"w":0.1,"h":0.1},"then":"continue"}]},
        {"type":"hotspots","id":"poly","hotspots":[{"id":"a","area":{"kind":"polygon","points":[{"x":0.0,"y":0.4},{"x":0.1,"y":0.4},{"x":0.05,"y":0.5}]},"then":"continue"}]},
        {"type":"hotspots","id":"tiny","hotspots":[{"id":"a","area":{"kind":"rect","x":0.5,"y":0.5,"w":0.01,"h":0.01},"then":"continue"}]},
        {"type":"hotspots","id":"overlap","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"then":"continue"},
            {"id":"b","area":{"kind":"rect","x":0.45,"y":0.45,"w":0.2,"h":0.2},"then":"continue"}
        ]}
    ],"exit":{"type":"end"}}"##;
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":7,"title":"T","start_scene":"start","variables":[]}"#.into(),
    );
    files.insert("scenes/start.json".into(), scene.into());
    let project = Project::from_files(files).unwrap();
    let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
    let issues = validate(&project, &assets);
    let reasons = |step_id: &str| -> Vec<String> {
        let index = project.scenes["start"]
            .steps
            .iter()
            .position(|s| s.id() == step_id)
            .unwrap();
        issues
            .iter()
            .filter(|i| i.kind == IssueKind::HotspotInvalid && i.step == Some(index))
            .filter_map(|i| i.params.get("reason").cloned())
            .collect()
    };
    assert!(
        reasons("left").contains(&"aspect_outside".to_string()),
        "{:?}",
        reasons("left")
    );
    assert!(
        reasons("top").contains(&"aspect_outside".to_string()),
        "{:?}",
        reasons("top")
    );
    assert!(
        !reasons("center").contains(&"aspect_outside".to_string()),
        "{:?}",
        reasons("center")
    );
    assert!(
        reasons("poly").contains(&"aspect_outside".to_string()),
        "{:?}",
        reasons("poly")
    );
    assert!(
        reasons("tiny").contains(&"tiny_target".to_string()),
        "{:?}",
        reasons("tiny")
    );
    assert!(
        reasons("overlap").contains(&"overlap".to_string()),
        "{:?}",
        reasons("overlap")
    );
}

#[test]
fn aspect_outside_accounts_for_step_and_view_camera() {
    let scene = r##"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"flat","hotspots":[{"id":"a","area":{"kind":"rect","x":0.2,"y":0.4,"w":0.1,"h":0.2},"then":"continue"}]},
        {"type":"camera","id":"cam","zoom":2,"x":0.5,"y":0.5,"duration_ms":0},
        {"type":"hotspots","id":"zoomed","hotspots":[{"id":"a","area":{"kind":"rect","x":0.2,"y":0.4,"w":0.1,"h":0.2},"then":"continue"}]},
        {"type":"hotspots","id":"viewcam","views":[{"id":"v","camera":{"zoom":2,"x":0.5,"y":0.5},"hotspots":[{"id":"a","area":{"kind":"rect","x":0.2,"y":0.4,"w":0.1,"h":0.2},"then":"continue"}]}]}
    ],"exit":{"type":"end"}}"##;
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":7,"title":"T","start_scene":"start","variables":[]}"#.into(),
    );
    files.insert("scenes/start.json".into(), scene.into());
    let project = Project::from_files(files).unwrap();
    let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
    let issues = validate(&project, &assets);
    let reasons = |step_id: &str| -> Vec<String> {
        let index = project.scenes["start"]
            .steps
            .iter()
            .position(|s| s.id() == step_id)
            .unwrap();
        issues
            .iter()
            .filter(|i| i.kind == IssueKind::HotspotInvalid && i.step == Some(index))
            .filter_map(|i| i.params.get("reason").cloned())
            .collect()
    };
    assert!(
        !reasons("flat").contains(&"aspect_outside".to_string()),
        "{:?}",
        reasons("flat")
    );
    assert!(
        reasons("zoomed").contains(&"aspect_outside".to_string()),
        "{:?}",
        reasons("zoomed")
    );
    assert!(
        reasons("viewcam").contains(&"aspect_outside".to_string()),
        "{:?}",
        reasons("viewcam")
    );
}

#[test]
fn zoom_out_default_scale_from_only_when_unset() {
    use vn_core::model::{Easing, Transition, TransitionDirection, TransitionKind};
    let resolve = |scale_from: Option<f64>, direction: TransitionDirection| {
        vn_core::transitions::resolve(
            &[Some(&Transition {
                kind: Some(TransitionKind::Zoom),
                direction: Some(direction),
                scale_from,
                ..Default::default()
            })],
            None,
        )
        .scale_from
    };
    assert!((resolve(None, TransitionDirection::Out) - 1.08).abs() < 1e-9);
    assert!((resolve(Some(1.0), TransitionDirection::Out) - 1.0).abs() < 1e-9);
    assert!((resolve(None, TransitionDirection::In) - 0.92).abs() < 1e-9);
    let resolve_kind =
        |kind: TransitionKind, scale_from: Option<f64>, direction: TransitionDirection| {
            vn_core::transitions::resolve(
                &[Some(&Transition {
                    kind: Some(kind),
                    direction: Some(direction),
                    scale_from,
                    ..Default::default()
                })],
                None,
            )
            .scale_from
        };
    for kind in [TransitionKind::Zoom, TransitionKind::FadeZoom] {
        assert!((resolve_kind(kind, None, TransitionDirection::Out) - 1.08).abs() < 1e-9);
        assert!((resolve_kind(kind, Some(1.0), TransitionDirection::Out) - 1.0).abs() < 1e-9);
        assert!((resolve_kind(kind, None, TransitionDirection::In) - 0.92).abs() < 1e-9);
    }
    let _ = Easing::Linear;
}

#[test]
fn scene_change_then_background_then_line_has_new_scene_visuals() {
    use vn_core::story::{Event, Story};
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":7,"title":"T","start_scene":"start","variables":[]}"#.into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r##"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"background","id":"b1","asset":"assets/images/old.png"},
        {"type":"jump","id":"j","to":"next","transition":{"kind":"slide","duration_ms":500}}
    ],"exit":{"type":"end"}}"##
            .into(),
    );
    files.insert(
        "scenes/next.json".into(),
        r##"{"id":"next","title":"Next","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"background","id":"b2","asset":"assets/images/new.png"},
        {"type":"line","id":"l","text":"new scene line"}
    ],"exit":{"type":"end"}}"##
            .into(),
    );
    files.insert("assets/images/old.png".into(), String::new());
    files.insert("assets/images/new.png".into(), String::new());
    let project = Project::from_files(files).unwrap();
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Background { .. }));
    assert!(matches!(story.advance(), Event::SceneChange { .. }));
    let Event::Background { asset, .. } = story.advance() else {
        panic!("expected next scene background");
    };
    assert_eq!(asset, "assets/images/new.png");
    assert_eq!(
        story.visual().background.as_deref(),
        Some("assets/images/new.png")
    );
    let Event::Line { text, .. } = story.advance() else {
        panic!("expected Line");
    };
    assert_eq!(text, "new scene line");
    assert_eq!(
        story.visual().background.as_deref(),
        Some("assets/images/new.png")
    );
}

#[test]
fn show_step_move_and_expression_inherit_theme_categories_not_show_transition() {
    use vn_core::story::Event;
    use vn_core::story::Story;
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        format!(
            r#"{{"format_version":{},"title":"T","start_scene":"start"}}"#,
            vn_core::FORMAT_VERSION
        ),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"show","id":"s","character":"anna","expression":"neutral","position":"center",
             "transition":{"kind":"fade","duration_ms":100,"skippable":false}}
        ],"exit":{"type":"end"}}"#
            .into(),
    );
    files.insert("assets/images/bg.png".into(), String::new());
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/bg.png"}}"#
            .into(),
    );
    let project = Project::from_files(files).unwrap();
    let mut theme = vn_core::theme::Theme::default();
    theme.transitions.r#move = vn_core::theme::Transition {
        kind: vn_core::theme::TransitionKind::Slide,
        duration_ms: 250.0,
        ..Default::default()
    };
    theme.transitions.expression = vn_core::theme::Transition {
        kind: vn_core::theme::TransitionKind::Dissolve,
        duration_ms: 180.0,
        ..Default::default()
    };
    let mut story = Story::new(&project)
        .unwrap()
        .with_transition_defaults(&theme.transitions);
    let Event::Show {
        transition,
        move_transition,
        expression_transition,
        ..
    } = story.advance()
    else {
        panic!("expected Show event");
    };
    assert_eq!(transition.kind, TransitionKind::Fade);
    assert_eq!(transition.duration_ms, 100.0);
    assert!(!transition.skippable);
    assert_eq!(move_transition.kind, TransitionKind::Slide);
    assert_eq!(move_transition.duration_ms, 250.0);
    assert_eq!(expression_transition.kind, TransitionKind::Dissolve);
    assert_eq!(expression_transition.duration_ms, 180.0);
}

#[test]
fn show_scale_to_warns_while_hide_scale_to_stays_exact() {
    use vn_core::validate::Severity;
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        format!(
            r#"{{"format_version":{},"title":"T","start_scene":"start"}}"#,
            vn_core::FORMAT_VERSION
        ),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"show","id":"s","character":"anna","expression":"neutral","position":"center",
             "transition":{"kind":"zoom","duration_ms":300,"scale_to":1.2}},
            {"type":"hide","id":"h","character":"anna",
             "transition":{"kind":"zoom","duration_ms":300,"scale_to":0.5}},
            {"type":"show","id":"s1","character":"anna","expression":"neutral","position":"center",
             "transition":{"kind":"zoom","duration_ms":300,"scale_to":1.0}},
            {"type":"insert_show","id":"i","insert":"mug","asset":"assets/images/bg.png",
             "transition":{"kind":"zoom","duration_ms":300,"scale_to":1.4}}
        ],"exit":{"type":"end"}}"#
            .into(),
    );
    files.insert("assets/images/bg.png".into(), String::new());
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/bg.png"}}"#
            .into(),
    );
    let project = Project::from_files(files).unwrap();
    let assets = AssetIndex::from_paths(["assets/images/bg.png"]);
    let issues = validate(&project, &assets);
    let warning = issues
        .iter()
        .find(|i| i.field == "steps[0].transition" && i.kind == IssueKind::TransitionInvalid)
        .expect("show scale_to warning");
    assert_eq!(warning.severity, Severity::Warning);
    assert!(warning.message.contains("scale_to is ignored for show"));
    assert_eq!(
        warning.params.get("reason").map(String::as_str),
        Some("show_scale_to")
    );
    assert!(
        !issues
            .iter()
            .any(|i| i.field == "steps[1].transition" && i.kind == IssueKind::TransitionInvalid),
        "hide scale_to is exact and must not warn: {issues:?}"
    );
    assert!(
        !issues
            .iter()
            .any(|i| i.field == "steps[2].transition" && i.kind == IssueKind::TransitionInvalid),
        "show scale_to 1.0 is the default and must not warn"
    );
    let insert_warning = issues
        .iter()
        .find(|i| {
            i.step == Some(3)
                && i.severity == Severity::Warning
                && i.params.get("reason").map(String::as_str) == Some("show_scale_to")
        })
        .expect("insert_show scale_to warning");
    assert!(insert_warning
        .message
        .contains("scale_to is ignored for show"));
}

#[test]
fn theme_show_scale_to_warns_while_hide_is_exact() {
    use vn_core::validate::Severity;
    let mut theme = vn_core::theme::Theme::default();
    theme.transitions.show.kind = vn_core::theme::TransitionKind::Zoom;
    theme.transitions.show.duration_ms = 300.0;
    theme.transitions.show.scale_to = Some(1.2);
    theme.transitions.hide.kind = vn_core::theme::TransitionKind::Zoom;
    theme.transitions.hide.duration_ms = 300.0;
    theme.transitions.hide.scale_to = Some(0.5);
    let issues = vn_core::theme::validate(&theme, &AssetIndex::new());
    let warning = issues
        .iter()
        .find(|i| i.field == "transitions.show" && i.severity == Severity::Warning)
        .expect("theme show scale_to warning");
    assert_eq!(warning.kind, IssueKind::TransitionInvalid);
    assert!(warning.message.contains("scale_to is ignored for show"));
    assert!(
        !issues.iter().any(|i| i.field == "transitions.hide"),
        "hide scale_to is exact and must not warn"
    );
}
