use std::collections::BTreeMap;

use vn_core::validate::validate;
use vn_core::{AssetIndex, Project, FORMAT_VERSION};

fn project(steps: &str) -> Project {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        format!(
            r#"{{"format_version":{},"title":"Cam","start_scene":"s","variables":[]}}"#,
            FORMAT_VERSION
        ),
    );
    files.insert(
        "scenes/s.json".into(),
        format!(
            r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{steps}],"exit":{{"type":"end"}}}}"#
        ),
    );
    Project::from_files(files).unwrap()
}

#[test]
fn camera_step_validates_ranges_and_focus_clamp() {
    let ok = project(
        r#"{"type":"camera","id":"c1","zoom":2.0,"x":0.4,"y":0.6,"duration_ms":300,"easing":"ease_in_out"}"#,
    );
    assert!(validate(&ok, &AssetIndex::default()).is_empty());

    let bad = project(r#"{"type":"camera","id":"c1","zoom":9.0,"x":1.5}"#);
    let issues = validate(&bad, &AssetIndex::default());
    assert!(issues
        .iter()
        .any(|issue| issue.field == "zoom" && issue.message.contains("1.0")));
    assert!(issues.iter().any(|issue| issue.field == "x"));

    let clamped = project(r#"{"type":"camera","id":"c1","zoom":4.0,"x":0.05}"#);
    let issues = validate(&clamped, &AssetIndex::default());
    assert!(issues.iter().any(
        |issue| issue.severity == vn_core::validate::Severity::Warning
            && issue.message.contains("clamped")
    ));
}

#[test]
fn visual_state_at_replays_to_a_step() {
    let p = project(
        r#"{"type":"background","id":"b","asset":"assets/bg.png"},
           {"type":"camera","id":"c","zoom":2.0,"x":0.4,"y":0.6},
           {"type":"line","id":"l","text":"hello"},
           {"type":"show","id":"sh","character":"anna","expression":"neutral","position":"center"}"#,
    );
    let at_line = vn_core::story::visual_state_at(&p, "s", 2).unwrap();
    assert_eq!(at_line.visual.camera.zoom, 2.0);
    assert_eq!(at_line.visual.background.as_deref(), Some("assets/bg.png"));
    assert_eq!(
        at_line.line.as_ref().map(|line| line.text.as_str()),
        Some("hello")
    );
    let last = vn_core::story::visual_state_at(&p, "s", 3).unwrap();
    assert!(last.visual.sprites.contains_key("anna"));
    assert_eq!(last.visual.camera.x, 0.4);
}

#[test]
fn camera_survives_background_and_resets_on_scene_jump() {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":5,"title":"Cam","start_scene":"a","variables":[]}"#.into(),
    );
    files.insert(
        "scenes/a.json".into(),
        r#"{"id":"a","title":"A","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"camera","id":"c","zoom":1.5,"x":0.4,"y":0.7},
            {"type":"background","id":"bg","asset":"assets/bg.png"},
            {"type":"line","id":"l","text":"still zoomed"},
            {"type":"jump","id":"j","to":"b"}
        ],"exit":{"type":"end"}}"#
            .into(),
    );
    files.insert(
        "scenes/b.json".into(),
        r#"{"id":"b","title":"B","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"line","id":"l2","text":"fresh scene"}
        ],"exit":{"type":"end"}}"#
            .into(),
    );
    let p = Project::from_files(files).unwrap();
    let mut story = vn_core::Story::start_at(&p, "a").unwrap();
    let _ = story.advance(); // camera
    assert_eq!(story.visual().camera.zoom, 1.5);
    let _ = story.advance(); // background
    let _ = story.advance(); // line
    assert_eq!(
        story.visual().camera.x,
        0.4,
        "camera persists across background"
    );
    let state = story.state().clone();
    let restored = vn_core::Story::from_state(&p, state).unwrap();
    assert_eq!(restored.visual().camera.zoom, 1.5);
    let mut story = vn_core::Story::start_at(&p, "a").unwrap();
    for _ in 0..5 {
        let _ = story.advance();
        if story.current_scene() == "b" {
            break;
        }
    }
    assert_eq!(story.current_scene(), "b");
    assert_eq!(
        story.visual().camera.zoom,
        1.0,
        "camera resets at scene start"
    );
    assert_eq!(story.visual().camera.x, 0.5);
    assert_eq!(story.visual().camera.y, 0.5);
}
