use std::collections::BTreeMap;

use vn_core::{Event, Project, Story};

fn next_visible(story: &mut Story) -> Event {
    loop {
        let event = story.advance();
        if !matches!(event, Event::SceneChange { .. }) {
            return event;
        }
    }
}

fn project(scene: &str) -> Project {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":7,"title":"Rollback","start_scene":"start","variables":[{"id":"v","kind":"bool","default":false}]}"#.into(),
    );
    files.insert("scenes/start.json".into(), scene.into());
    Project::from_files(files).unwrap()
}

#[test]
fn rollback_across_line_choice_line_and_discards_future_choices() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"One"},
        {"type":"choice","id":"c","options":[
            {"label":"A","effects":[{"type":"set","variable":"v","value":true}],"then":{"goto":"a"}},
            {"label":"B","effects":[{"type":"set","variable":"v","value":false}],"then":{"goto":"b"}}
        ]}
    ],"exit":{"type":"end"}}"#;
    // Two branches in one scene via exits is awkward; use two scenes instead.
    let _ = scene;
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":7,"title":"Rollback","start_scene":"start","variables":[{"id":"v","kind":"bool","default":false}]}"#.into(),
    );
    files.insert("scenes/start.json".into(), r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"One"},
        {"type":"choice","id":"c","options":[
            {"label":"A","effects":[{"type":"set","variable":"v","value":true}],"then":{"goto":"a"}},
            {"label":"B","effects":[{"type":"set","variable":"v","value":false}],"then":{"goto":"b"}}
        ]}
    ],"exit":{"type":"end"}}"#.into());
    files.insert("scenes/a.json".into(), r#"{"id":"a","title":"A","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"la","text":"Branch A"}],"exit":{"type":"end"}}"#.into());
    files.insert("scenes/b.json".into(), r#"{"id":"b","title":"B","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"lb","text":"Branch B"}],"exit":{"type":"end"}}"#.into());
    let project = Project::from_files(files).unwrap();
    let mut story = Story::new(&project).unwrap();
    assert!(!story.can_rollback());
    assert!(matches!(next_visible(&mut story), Event::Line { ref text, .. } if text == "One"));
    assert!(matches!(next_visible(&mut story), Event::Choice { .. }));
    assert_eq!(story.variable("v"), Some(&vn_core::Value::Bool(false)));
    story.choose(0).unwrap();
    assert!(matches!(next_visible(&mut story), Event::Line { ref text, .. } if text == "Branch A"));
    assert_eq!(story.variable("v"), Some(&vn_core::Value::Bool(true)));
    assert!(story.can_rollback());

    // Roll back to the choice: the chosen effect and branch are gone.
    assert!(matches!(story.rollback(), Some(Event::Choice { .. })));
    assert_eq!(story.variable("v"), Some(&vn_core::Value::Bool(false)));
    assert!(story.can_rollback_forward());
    assert!(
        matches!(story.rollback_forward(), Some(Event::Line { ref text, .. }) if text == "Branch A")
    );
    assert_eq!(story.variable("v"), Some(&vn_core::Value::Bool(true)));

    // Roll back to the first line and pick the other branch.
    assert!(matches!(story.rollback(), Some(Event::Choice { .. })));
    assert!(matches!(story.rollback(), Some(Event::Line { ref text, .. }) if text == "One"));
    assert!(!story.can_rollback());
    assert!(story.rollback().is_none());
    assert!(matches!(next_visible(&mut story), Event::Choice { .. }));
    story.choose(1).unwrap();
    assert!(matches!(next_visible(&mut story), Event::Line { ref text, .. } if text == "Branch B"));
    assert_eq!(story.variable("v"), Some(&vn_core::Value::Bool(false)));
    assert!(
        !story.can_rollback_forward(),
        "old Branch A future is discarded"
    );
    assert!(matches!(story.rollback(), Some(Event::Choice { .. })));
    assert!(
        matches!(story.rollback_forward(), Some(Event::Line { ref text, .. }) if text == "Branch B")
    );
}

#[test]
fn rollback_across_hotspot_examine_restores_pending_hotspots() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"Before"},
        {"type":"hotspots","id":"h","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":{"examine":{"steps":[
                {"type":"line","id":"sub","text":"Examined"}
            ]}}},
            {"id":"b","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"then":"continue"}
        ],"complete":"manual"},
        {"type":"line","id":"l2","text":"After"}
    ],"exit":{"type":"end"}}"#;
    let project = project(scene);
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(next_visible(&mut story), Event::Line { ref text, .. } if text == "Before"));
    assert!(matches!(next_visible(&mut story), Event::Hotspots { .. }));
    story.choose_hotspot(0).unwrap();
    assert!(matches!(next_visible(&mut story), Event::Line { ref text, .. } if text == "Examined"));
    assert!(story.state().examine.is_some());

    // Back from the examine line returns to the hotspot prompt with examine cleared.
    assert!(matches!(story.rollback(), Some(Event::Hotspots { .. })));
    assert!(story.state().examine.is_none());
    assert!(story.state().pending_hotspots.is_some());
    // Forward replay reaches the same examine line and state.
    assert!(
        matches!(story.rollback_forward(), Some(Event::Line { ref text, .. }) if text == "Examined")
    );
    assert!(story.state().examine.is_some());
    // Back past the hotspot prompt reaches the line before it.
    story.rollback();
    assert!(matches!(story.rollback(), Some(Event::Line { ref text, .. }) if text == "Before"));
    assert!(story.state().pending_hotspots.is_none());
    assert!(story.state().examine.is_none());
}

#[test]
fn history_ring_is_bounded() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"1"},
        {"type":"line","id":"l2","text":"2"},
        {"type":"line","id":"l3","text":"3"},
        {"type":"line","id":"l4","text":"4"}
    ],"exit":{"type":"end"}}"#;
    let project = project(scene);
    let mut story = Story::new(&project).unwrap().with_history_limit(2);
    for _ in 0..4 {
        assert!(matches!(next_visible(&mut story), Event::Line { .. }));
    }
    assert!(matches!(story.rollback(), Some(Event::Line { ref text, .. }) if text == "3"));
    assert!(!story.can_rollback(), "only the last two stops are kept");
    assert!(!story.can_rollback(), "only the last two stops are kept");
}

#[test]
fn an_edited_project_keeps_where_the_story_stands_and_its_way_back() {
    let scene = |second: &str| {
        format!(
            r#"{{"id":"start","title":"Start","graph_pos":{{"x":0.0,"y":0.0}},"steps":[
                {{"type":"background","id":"bg","asset":"bg.png"}},
                {{"type":"line","id":"l1","text":"One"}},
                {{"type":"line","id":"l2","text":"{second}"}},
                {{"type":"line","id":"l3","text":"Three"}}
            ],"exit":{{"type":"end"}}}}"#
        )
    };
    let (before, after) = (project(&scene("Two")), project(&scene("2")));
    let next_line = |story: &mut Story| loop {
        if let Event::Line { text, .. } = story.advance() {
            return text;
        }
    };
    let mut story = Story::new(&before).unwrap();
    assert_eq!(next_line(&mut story), "One");
    assert_eq!(next_line(&mut story), "Two");
    let mut next = story.with_project(&after).unwrap();
    assert_eq!(next.state(), story.state());
    assert_eq!(next.visual().background.as_deref(), Some("bg.png"));
    // It goes on and back as the story it was made from.
    let mut ahead = story.with_project(&after).unwrap();
    assert_eq!(next_line(&mut ahead), "Three");
    assert_eq!(next.rollback(), story.rollback());

    let mut gone = after.clone();
    gone.scenes.clear();
    assert!(story.with_project(&gone).is_err());
}
