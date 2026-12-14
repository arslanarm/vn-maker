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
    assert_eq!(project.meta.format_version, 7);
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
        kind: TransitionKind::Slide,
        duration_ms: 100.0,
        ..Transition::default()
    };
    let exit = Transition {
        kind: TransitionKind::Fade,
        ..Transition::default()
    };
    let enter = Transition {
        kind: TransitionKind::Dissolve,
        ..Transition::default()
    };
    let theme = Transition {
        kind: TransitionKind::Zoom,
        ..Transition::default()
    };
    assert_eq!(
        resolve_scene_change(Some(&explicit), Some(&exit), Some(&enter), Some(&theme)).kind,
        TransitionKind::Slide
    );
    assert_eq!(
        resolve_scene_change(None, Some(&exit), Some(&enter), Some(&theme)).kind,
        TransitionKind::Fade
    );
    assert_eq!(
        resolve_scene_change(None, None, Some(&enter), Some(&theme)).kind,
        TransitionKind::Dissolve
    );
    assert_eq!(
        resolve_scene_change(None, None, None, Some(&theme)).kind,
        TransitionKind::Zoom
    );
    assert_eq!(
        resolve_scene_change(Some(&Transition::default()), Some(&exit), None, None).kind,
        TransitionKind::None
    );
}
