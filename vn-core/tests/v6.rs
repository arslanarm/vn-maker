//! Project format v6: `{` escaping migration, new steps, visual state, save v2.

use std::collections::BTreeMap;

use vn_core::model::LinePresentation;
use vn_core::save::{SaveSlot, SAVE_FORMAT_VERSION};
use vn_core::{AssetIndex, IssueKind, Project, Step, Story};

fn project_files(version: u32, scene: &str) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        format!(
            r#"{{"format_version":{version},"title":"Test","start_scene":"start","variables":[]}}"#
        ),
    );
    files.insert("scenes/start.json".into(), scene.into());
    files
}

#[test]
fn v5_to_v6_escapes_texts_and_v1_save_round_trips_without_double_escape() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"Hi {sigh}"},
        {"type":"choice","id":"c1","options":[
            {"label":"A {x}","then":"continue"},
            {"label":"B","then":{"goto":"start"}}
        ]}
    ],"exit":{"type":"choice","options":[{"text":"Exit {y}","target":"start"}]}}"#;
    let project = Project::from_files(project_files(4, scene)).unwrap();
    assert_eq!(project.meta.format_version, vn_core::FORMAT_VERSION);
    let Step::Line { text, .. } = &project.scenes["start"].steps[0] else {
        panic!()
    };
    assert_eq!(text, "Hi {{sigh}");
    let Step::Choice { options, .. } = &project.scenes["start"].steps[1] else {
        panic!()
    };
    assert_eq!(options[0].label, "A {{x}");
    let vn_core::Exit::Choice { options } = &project.scenes["start"].exit else {
        panic!()
    };
    assert_eq!(options[0].text, "Exit {{y}");

    // Save v2 at the line, then pretend it is a v1 save with literal `{`.
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), vn_core::Event::Line { .. }));
    let slot = story.to_save(42);
    assert_eq!(slot.format_version, SAVE_FORMAT_VERSION);
    let mut value = serde_json::to_value(&slot).unwrap();
    value["format_version"] = serde_json::json!(1);
    value["story_state"]["backlog"][0]["text"] = serde_json::json!("Hi {sigh}");
    value["story_state"]["visual"]["current_line"]["text"] = serde_json::json!("Hi {sigh}");
    let v1 = serde_json::to_string(&value).unwrap();
    let loaded = SaveSlot::from_json(&v1).unwrap();
    assert_eq!(loaded.format_version, SAVE_FORMAT_VERSION);
    let backlog_text = &loaded.story_state.backlog[0].text;
    let current_text = &loaded
        .story_state
        .visual
        .current_line
        .as_ref()
        .unwrap()
        .text;
    assert_eq!(backlog_text, "Hi {{sigh}");
    assert_eq!(current_text, "Hi {{sigh}");
    assert!(!backlog_text.contains("{{{{"));
    let resumed = Story::from_save(&project, &loaded).unwrap();
    assert_eq!(
        resumed.state().visual.current_line.as_ref().unwrap().text,
        "Hi {{sigh}"
    );
    assert_eq!(resumed.state().backlog[0].text, "Hi {{sigh}");
}

#[test]
fn new_steps_update_visual_state_events_and_visual_state_at() {
    let scene = r##"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"scene_effect","id":"e1","blur":8,"dim":0.25,"tint":"#204060","tint_strength":0.15,"desaturate":0.2,"duration_ms":600,"easing":"ease_in_out"},
        {"type":"insert_show","id":"i1","insert":"mug","asset":"assets/images/mug.png","position":{"x":0.5,"y":0.43},"width":0.24,"style":"default","z":2,"transition":{"kind":"fade_zoom","duration_ms":300,"easing":"ease_out","scale_from":0.92,"scale_to":1.0}},
        {"type":"insert_show","id":"i2","insert":"portrait","character":"anna","expression":"sad","style":"plain","z":1},
        {"type":"insert_hide","id":"i3","insert":"mug","transition":{"kind":"fade","duration_ms":200}},
        {"type":"line","id":"l1","text":"Caption {b}text{/b}","presentation":"caption","caption_style":"promise"}
    ],"exit":{"type":"end"}}"##;
    let mut files = project_files(6, scene);
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"sad":"assets/images/anna_sad.png"}}"#
            .into(),
    );
    let project = Project::from_files(files).unwrap();
    assert!(matches!(project.characters["anna"].talk.len(), 0));
    let mut story = Story::new(&project).unwrap();
    let mut seen = Vec::new();
    loop {
        let event = story.advance();
        seen.push(format!("{event:?}"));
        if matches!(event, vn_core::Event::Line { .. }) {
            match event {
                vn_core::Event::Line {
                    presentation,
                    caption_style,
                    ..
                } => {
                    assert_eq!(presentation, LinePresentation::Caption);
                    assert_eq!(caption_style.as_deref(), Some("promise"));
                }
                _ => unreachable!(),
            }
            break;
        }
    }
    let joined = seen.join("\n");
    assert!(joined.contains("SceneEffect"), "{joined}");
    assert!(joined.contains("FadeZoom"), "{joined}");
    let visual = story.visual();
    assert_eq!(visual.effects.blur, 8.0);
    assert_eq!(visual.effects.tint.as_deref(), Some("#204060"));
    assert_eq!(visual.effects.desaturate, 0.2);
    assert!(!visual.inserts.contains_key("mug"));
    let portrait = &visual.inserts["portrait"];
    assert_eq!(
        portrait.asset.as_deref(),
        Some("assets/images/anna_sad.png")
    );
    assert_eq!(portrait.style, "plain");
    assert_eq!(portrait.z, 1);

    let at = vn_core::story::visual_state_at(&project, "start", 4).unwrap();
    let line = at.line.unwrap();
    assert_eq!(line.presentation, LinePresentation::Caption);
    assert_eq!(line.caption_style.as_deref(), Some("promise"));
    assert!(!at.visual.inserts.contains_key("mug"));
    assert_eq!(at.visual.effects.blur, 8.0);

    // Saves carry settled state, not transition/caption metadata.
    let slot = story.to_save(7);
    let json = slot.to_json().unwrap();
    assert!(!json.contains("transition"), "{json}");
    assert!(!json.contains("presentation"), "{json}");
    assert!(!json.contains("caption_style"), "{json}");
    let loaded = SaveSlot::from_json(&json).unwrap();
    let resumed = Story::from_save(&project, &loaded).unwrap();
    let current = resumed.state().visual.current_line.as_ref().unwrap();
    assert_eq!(current.presentation, LinePresentation::Caption);
    assert_eq!(current.caption_style.as_deref(), Some("promise"));
    assert_eq!(resumed.visual().effects.blur, 8.0);
    assert_eq!(resumed.visual().inserts["portrait"].style, "plain");
}

#[test]
fn effects_and_inserts_reset_at_scene_start() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"scene_effect","id":"e1","blur":5,"dim":0.4},
        {"type":"insert_show","id":"i1","insert":"mug","asset":"assets/images/mug.png"},
        {"type":"jump","id":"j1","to":"next"}
    ],"exit":{"type":"end"}}"#;
    let next = r#"{"id":"next","title":"Next","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"After"}
    ],"exit":{"type":"end"}}"#;
    let mut files = project_files(6, scene);
    files.insert("scenes/next.json".into(), next.into());
    let project = Project::from_files(files).unwrap();
    let mut story = Story::new(&project).unwrap();
    loop {
        if matches!(story.advance(), vn_core::Event::Line { .. }) {
            break;
        }
    }
    assert_eq!(story.visual().effects.blur, 0.0);
    assert!(story.visual().inserts.is_empty());
    assert_eq!(story.current_scene(), "next");
}

#[test]
fn v6_new_step_validation_rules() {
    let scene = r##"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"scene_effect","id":"e1","blur":30,"dim":2,"tint":"red","tint_strength":2,"desaturate":-1,"duration_ms":6000},
        {"type":"insert_show","id":"i1","insert":"Bad Id","asset":"assets/images/missing.png","position":{"x":2,"y":0.5},"width":2,"height":0,"style":"nope","transition":{"kind":"push","duration_ms":6000,"scale_from":9}},
        {"type":"insert_show","id":"i2","insert":"empty"},
        {"type":"insert_show","id":"i3","insert":"both","asset":"assets/images/mug.png","character":"anna","expression":"sad"},
        {"type":"insert_hide","id":"i4","insert":"Bad"},
        {"type":"line","id":"l1","speaker":"anna","text":"Cap","presentation":"caption","caption_style":"missing"},
        {"type":"line","id":"l2","text":"Box","presentation":"box","caption_style":"promise"}
    ],"exit":{"type":"end"}}"##;
    let mut files = project_files(6, scene);
    files.insert("assets/images/mug.png".into(), String::new());
    files.insert(
        "characters/anna.json".into(),
        r#"{"id":"anna","display_name":"Anna","expressions":{"sad":"assets/images/anna_sad.png"},"talk":{"nope":"assets/images/talk.anim.json","sad":"assets/images/missing.anim.json"}}"#.into(),
    );
    let project = Project::from_files(files).unwrap();
    let assets = AssetIndex::from_paths(["assets/images/mug.png"]);
    let mut insert_styles = std::collections::BTreeSet::new();
    insert_styles.insert("default".to_string());
    let mut caption_styles = std::collections::BTreeSet::new();
    caption_styles.insert("promise".to_string());
    let issues = vn_core::validate::validate_with_context(
        &project,
        &assets,
        None,
        None,
        None,
        Some(&insert_styles),
        Some(&caption_styles),
    );
    let kinds: std::collections::BTreeSet<_> = issues.iter().map(|i| i.kind).collect();
    for kind in [
        IssueKind::SceneEffectValue,
        IssueKind::InsertInvalidId,
        IssueKind::InsertMissingAsset,
        IssueKind::InsertUnknownStyle,
        IssueKind::InsertValue,
        IssueKind::InsertEmptyShow,
        IssueKind::CaptionUnknownStyle,
        IssueKind::CaptionSpeakerForbidden,
    ] {
        assert!(kinds.contains(&kind), "missing {kind:?}: {issues:?}");
    }
    assert!(
        issues
            .iter()
            .any(|i| i.kind == IssueKind::CaptionSpeakerForbidden
                && i.params.get("speaker").map(String::as_str) == Some("anna")),
        "{issues:?}"
    );
    assert!(
        issues
            .iter()
            .any(|i| i.kind == IssueKind::UnknownExpression),
        "{issues:?}"
    );
}

#[test]
fn visual_state_at_reaches_a_choice_after_a_silent_set_step() {
    let scene = r##"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"set","id":"s0","variable":"ready","value":true},
        {"type":"choice","id":"c1","options":[
            {"label":"Always","then":"continue"},
            {"label":"When ready","then":"continue","condition":{"all":[{"variable":"ready","op":"eq","value":true}]}}
        ]}
    ],"exit":{"type":"end"}}"##;
    let mut files = project_files(6, scene);
    files.insert(
        "project.json".into(),
        r#"{"format_version":6,"title":"Test","start_scene":"start","variables":[{"id":"ready","name":"Ready","kind":"bool","default":false}]}"#.into(),
    );
    let project = Project::from_files(files).unwrap();
    let at = vn_core::story::visual_state_at(&project, "start", 1).unwrap();
    let choice = at.choice.expect("choice at step 1");
    assert_eq!(choice.len(), 2);
    assert_eq!(at.choice_options, vec![0, 1]);
    assert_eq!(choice[0].text, "Always");
    assert_eq!(choice[1].text, "When ready");
}
