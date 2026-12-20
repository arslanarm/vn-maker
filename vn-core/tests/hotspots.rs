use std::collections::BTreeMap;

use vn_core::model::{find_step, StepPath};
use vn_core::save::SaveSlot;
use vn_core::story::HotspotKey;
use vn_core::{Event, Project, Story};

fn make_project(scenes: &[(&str, &str)]) -> Project {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    let start_scene = scenes.first().map(|(id, _)| *id).unwrap_or("start");
    files.insert(
        "project.json".into(),
        format!(r#"{{"format_version":7,"title":"Hot","start_scene":"{start_scene}","variables":[{{"id":"v","kind":"bool","default":false}}]}}"#),
    );
    for (id, scene) in scenes {
        files.insert(format!("scenes/{id}.json"), (*scene).to_string());
    }
    Project::from_files(files).unwrap()
}

#[test]
fn examine_runs_inline_camera_restores_and_save_continues_mid_examine() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"h1","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":{"examine":{"steps":[
                {"type":"line","id":"sub1","text":"Examined"},
                {"type":"camera","id":"cam","zoom":2,"x":0.3,"y":0.7,"duration_ms":0},
                {"type":"set","id":"set","variable":"v","value":true}
            ]}}},
            {"id":"b","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"then":"continue"}
        ]},
        {"type":"line","id":"l2","text":"After"}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    assert_eq!(
        find_step(project.scene("start").unwrap(), "sub1"),
        Some(StepPath::Examine {
            view_id: None,
            hotspot_step: 0,
            hotspot_id: "a".into(),
            substep: 0
        })
    );
    let mut story = Story::new(&project).unwrap();
    let event = story.advance();
    let Event::Hotspots { hotspots, .. } = &event else {
        panic!("{event:?}")
    };
    assert_eq!(hotspots.len(), 2);
    story.choose_hotspot(0).unwrap();
    let event = story.advance();
    let Event::Line { key, text, .. } = &event else {
        panic!("{event:?}")
    };
    assert_eq!(text, "Examined");
    let line_key = key.clone();

    // Save mid-examine and load: line stays, seen key resolves, examine continues.
    let slot = story.to_save(5);
    assert!(slot.story_state.examine.is_some());
    let json = slot.to_json().unwrap();
    let loaded = SaveSlot::from_json(&json).unwrap();
    let mut resumed = Story::from_save(&project, &loaded).unwrap();
    let current = resumed.state().visual.current_line.as_ref().unwrap();
    assert_eq!(current.text, "Examined");
    assert_eq!(current.key, line_key);
    assert_eq!(resumed.state().examine.as_ref().unwrap().substep, 1);
    assert!(matches!(resumed.advance(), Event::Camera { zoom, .. } if zoom == 2.0));
    // Set is silent, then examine returns to hotspots with camera restored.
    let event = resumed.advance();
    assert!(matches!(event, Event::Hotspots { .. }), "{event:?}");
    assert_eq!(resumed.variable("v"), Some(&vn_core::Value::Bool(true)));
    assert_eq!(resumed.visual().camera.zoom, 1.0);
    resumed.choose_hotspot(1).unwrap();
    assert!(matches!(resumed.advance(), Event::Line { text, .. } if text == "After"));
}

#[test]
fn views_switch_save_current_view_and_hint_is_deterministic() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"hall","complete":"all_required","views":[
            {"id":"front","background":"assets/images/front.png","camera":{"zoom":1.5,"x":0.4,"y":0.5},"nav":{"right":"side"},"hotspots":[
                {"id":"a","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"required":true,"then":"continue"}
            ]},
            {"id":"side","background":"assets/images/side.png","nav":{"left":"front"},"hotspots":[
                {"id":"b","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"required":true,"then":"continue"}
            ]}
        ]},
        {"type":"line","id":"done","text":"Done"}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    let mut story = Story::new(&project).unwrap();
    let Event::Hotspots {
        hotspots, view_id, ..
    } = story.advance()
    else {
        panic!()
    };
    assert_eq!(view_id.as_deref(), Some("front"));
    assert_eq!(hotspots[0].id, "a");
    assert_eq!(
        story.visual().background.as_deref(),
        Some("assets/images/front.png")
    );
    assert_eq!(story.visual().camera.zoom, 1.5);
    assert_eq!(story.hint_target().unwrap().hotspot_id, "a");
    story.switch_view("side").unwrap();
    let Event::Hotspots {
        view_id, hotspots, ..
    } = story.advance()
    else {
        panic!()
    };
    assert_eq!(view_id.as_deref(), Some("side"));
    assert_eq!(hotspots[0].id, "b");
    assert_eq!(
        story.visual().background.as_deref(),
        Some("assets/images/side.png")
    );
    assert_eq!(story.hint_target().unwrap().hotspot_id, "b");
    let slot = story.to_save(9);
    let json = slot.to_json().unwrap();
    assert!(json.contains("\"current_view\": \"side\""), "{json}");
    let loaded = SaveSlot::from_json(&json).unwrap();
    let resumed = Story::from_save(&project, &loaded).unwrap();
    assert_eq!(
        resumed
            .state()
            .pending_hotspots
            .as_ref()
            .unwrap()
            .current_view
            .as_deref(),
        Some("side")
    );
    let mut resumed = resumed;
    let Event::Hotspots {
        view_id, hotspots, ..
    } = resumed.advance()
    else {
        panic!()
    };
    assert_eq!(view_id.as_deref(), Some("side"));
    assert_eq!(hotspots[0].id, "b");

    // Complete both required across views; last view stays after completion.
    resumed.switch_view("front").unwrap();
    assert!(matches!(resumed.advance(), Event::Hotspots { .. }));
    resumed.choose_hotspot(0).unwrap();
    // Not complete yet (b remains) -> hotspots again.
    let Event::Hotspots { hint, .. } = resumed.advance() else {
        panic!()
    };
    let hint_key: HotspotKey = hint.expect("hint for remaining required");
    assert_eq!(hint_key.hotspot_id, "b");
    assert_eq!(hint_key.view_id.as_deref(), Some("side"));
}

#[test]
fn all_required_examine_completes_after_return_and_goto_wins() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"req","complete":"all_required","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"required":true,"then":"continue"},
            {"id":"b","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"required":true,"then":{"examine":{"steps":[{"type":"line","id":"ex","text":"See"}]}}}
        ]},
        {"type":"line","id":"done","text":"Done"}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Hotspots { .. }));
    story.choose_hotspot(0).unwrap();
    assert!(matches!(story.advance(), Event::Hotspots { .. }));
    // choose b (second visible, a still visible non-once)
    let visible = story.current_hotspots();
    let _ = visible;
    story.choose_hotspot(1).unwrap();
    assert!(matches!(story.advance(), Event::Line { text, .. } if text == "See"));
    // All required visited; after examine return step completes to next line.
    let event = story.advance();
    assert!(
        matches!(&event, Event::Line { text, .. } if text == "Done"),
        "{event:?}"
    );

    let goto_scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"req","complete":"all_required","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"required":true,"then":{"goto":"next"}},
            {"id":"b","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"required":true,"then":"continue"}
        ]}
    ],"exit":{"type":"end"}}"#;
    let next = r#"{"id":"next","title":"Next","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"n","text":"Next line"}],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", goto_scene), ("next", next)]);
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Hotspots { .. }));
    story.choose_hotspot(0).unwrap();
    assert_eq!(story.current_scene(), "next");
    let event = story.advance();
    assert!(
        matches!(&event, Event::SceneChange { from, to, .. } if from == "start" && to == "next"),
        "{event:?}"
    );
    assert!(matches!(story.advance(), Event::Line { text, .. } if text == "Next line"));
}

#[test]
fn hotspots_are_skipped_when_all_hidden() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"h","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"condition":{"all":[{"variable":"v","op":"eq","value":true}]},"then":"continue"}
        ]},
        {"type":"line","id":"l","text":"Skipped"}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Line { text, .. } if text == "Skipped"));
}

#[test]
fn scene_change_event_resolves_theme_and_explicit_transition() {
    let start = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"jump","id":"j","to":"next","transition":{"kind":"slide","direction":"left"}}
    ],"exit":{"type":"end"}}"#;
    let next = r#"{"id":"next","title":"Next","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"l","text":"Hi"}],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", start), ("next", next)]);
    let theme = vn_core::theme::Theme::from_json(
        r##"{"theme_version":3,"transitions":{"color":"#112233","scene":{"kind":"fade","duration_ms":400,"easing":"linear","phase":"in","skippable":true}}}"##,
    )
    .unwrap();
    let mut story = Story::new(&project)
        .unwrap()
        .with_transition_defaults(&theme.transitions);
    let event = story.advance();
    let Event::SceneChange {
        from,
        to,
        transition,
    } = event
    else {
        panic!("{event:?}")
    };
    assert_eq!((from.as_str(), to.as_str()), ("start", "next"));
    assert_eq!(transition.kind, vn_core::model::TransitionKind::Slide);
    assert_eq!(
        transition.duration_ms, 400.0,
        "absent duration inherits theme"
    );
    assert_eq!(transition.easing, vn_core::model::Easing::Linear);
    assert_eq!(transition.color, "#112233");

    // Without explicit transition, theme scene default applies.
    let start2 = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"jump","id":"j","to":"next"}],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", start2), ("next", next)]);
    let mut story = Story::new(&project)
        .unwrap()
        .with_transition_defaults(&theme.transitions);
    let Event::SceneChange { transition, .. } = story.advance() else {
        panic!()
    };
    assert_eq!(transition.kind, vn_core::model::TransitionKind::Fade);
    assert_eq!(transition.duration_ms, 400.0);
}

#[test]
fn rollback_snapshot_restores_hotspots_state() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"hall","views":[
            {"id":"front","nav":{"right":"side"},"hotspots":[{"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"required":true,"then":{"examine":{"steps":[{"type":"line","id":"ex","text":"Examine"}]}}}]},
            {"id":"side","hotspots":[{"id":"b","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"then":"continue"}]}
        ]},
        {"type":"line","id":"after","text":"After"}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Hotspots { .. }));
    let snapshot = story.state().clone();
    story.switch_view("side").unwrap();
    story.choose_hotspot(0).unwrap();
    // Roll back to the snapshot: pending hotspots front, no examine, no visited.
    let restored = Story::from_state(&project, snapshot.clone()).unwrap();
    let pending = restored.state().pending_hotspots.as_ref().unwrap();
    assert_eq!(pending.current_view.as_deref(), Some("front"));
    assert!(restored.state().examine.is_none());
    assert!(restored.state().visited_hotspots.is_empty());
    assert_eq!(restored.state(), &snapshot);

    // Snapshot after starting examine + switching view; restore keeps examine state.
    let mut story = Story::from_state(&project, snapshot).unwrap();
    story.choose_hotspot(0).unwrap();
    assert!(matches!(story.advance(), Event::Line { text, .. } if text == "Examine"));
    let mid = story.state().clone();
    story.switch_view("side").unwrap();
    let restored = Story::from_state(&project, mid.clone()).unwrap();
    assert_eq!(restored.state(), &mid);
    assert_eq!(
        restored.state().visual.current_line.as_ref().unwrap().text,
        "Examine"
    );
    assert!(restored.state().examine.is_some());
}

#[test]
fn scene_change_streak_resets_on_real_events_but_empty_cycles_stick() {
    let a = r#"{"id":"a","title":"A","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"la","text":"A"}],"exit":{"type":"goto","scene":"b"}}"#;
    let b = r#"{"id":"b","title":"B","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"lb","text":"B"}],"exit":{"type":"goto","scene":"a"}}"#;
    let project = make_project(&[("a", a), ("b", b)]);
    let mut story = Story::new(&project).unwrap();
    let mut scene_changes = 0;
    while scene_changes < 1100 {
        match story.advance() {
            Event::SceneChange { .. } => scene_changes += 1,
            Event::Line { .. } => {}
            other => panic!("unexpected {other:?}"),
        }
        assert!(story.stuck_at().is_none());
    }
    assert_eq!(scene_changes, 1100);

    // Empty cycle still ends stuck (no real event resets the streak).
    let a_empty = r#"{"id":"a","title":"A","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"goto","scene":"b"}}"#;
    let b_empty = r#"{"id":"b","title":"B","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"goto","scene":"a"}}"#;
    let project = make_project(&[("a", a_empty), ("b", b_empty)]);
    let mut story = Story::new(&project).unwrap();
    let mut last = story.advance();
    for _ in 0..2000 {
        if matches!(last, Event::End) {
            break;
        }
        last = story.advance();
    }
    assert!(matches!(last, Event::End));
    assert!(story.stuck_at().is_some());
}

#[test]
fn scene_change_priority_exit_enter_explicit_and_choice_hotspot_gotos() {
    let theme = vn_core::theme::Theme::from_json(
        r##"{"theme_version":3,"transitions":{"color":"#010203","scene":{"kind":"fade","duration_ms":300,"easing":"linear","skippable":true}}}"##,
    )
    .unwrap();
    // 1) source exit > target enter > theme; field-wise duration from theme.
    let start = r##"{"id":"start","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"goto","scene":"next"},"exit_transition":{"kind":"wipe","direction":"left"}}"##;
    let next = r##"{"id":"next","title":"N","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"l","text":"N"}],"exit":{"type":"end"},"enter_transition":{"kind":"slide","direction":"left"}}"##;
    let project = make_project(&[("start", start), ("next", next)]);
    let mut story = Story::new(&project)
        .unwrap()
        .with_transition_defaults(&theme.transitions);
    let Event::SceneChange { transition, .. } = story.advance() else {
        panic!()
    };
    assert_eq!(transition.kind, vn_core::model::TransitionKind::Wipe);
    assert_eq!(transition.duration_ms, 300.0);
    assert_eq!(transition.color, "#010203");
    assert_eq!(transition.easing, vn_core::model::Easing::Linear);

    // 2) no exit transition -> target enter wins.
    let start = r##"{"id":"start","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"goto","scene":"next"}}"##;
    let project = make_project(&[("start", start), ("next", next)]);
    let mut story = Story::new(&project)
        .unwrap()
        .with_transition_defaults(&theme.transitions);
    let Event::SceneChange { transition, .. } = story.advance() else {
        panic!()
    };
    assert_eq!(transition.kind, vn_core::model::TransitionKind::Slide);
    assert_eq!(transition.duration_ms, 300.0);

    // 3) choice-option transition explicit wins, kind none disables.
    let choice_scene = r##"{"id":"start","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"choice","id":"c","options":[{"label":"go","then":{"goto":"next"},"transition":{"kind":"zoom","direction":"in"}}]}
    ],"exit":{"type":"end"}}"##;
    let project = make_project(&[("start", choice_scene), ("next", next)]);
    let mut story = Story::new(&project)
        .unwrap()
        .with_transition_defaults(&theme.transitions);
    assert!(matches!(story.advance(), Event::Choice { .. }));
    story.choose(0).unwrap();
    let Event::SceneChange { transition, .. } = story.advance() else {
        panic!()
    };
    assert_eq!(transition.kind, vn_core::model::TransitionKind::Zoom);
    assert_eq!(transition.duration_ms, 300.0);

    let none_scene = r##"{"id":"start","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"goto","scene":"next"},"exit_transition":{"kind":"none"}}"##;
    let project = make_project(&[("start", none_scene), ("next", next)]);
    let mut story = Story::new(&project)
        .unwrap()
        .with_transition_defaults(&theme.transitions);
    let Event::SceneChange { transition, .. } = story.advance() else {
        panic!()
    };
    assert_eq!(transition.kind, vn_core::model::TransitionKind::None);

    // 4) hotspot goto -> target enter transition.
    let hotspot_scene = r##"{"id":"start","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"h","hotspots":[{"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":{"goto":"next"}}]}
    ],"exit":{"type":"end"}}"##;
    let enter_scene = r##"{"id":"next","title":"N","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"l","text":"N"}],"exit":{"type":"end"},"enter_transition":{"kind":"dissolve"}}"##;
    let project = make_project(&[("start", hotspot_scene), ("next", enter_scene)]);
    let mut story = Story::new(&project)
        .unwrap()
        .with_transition_defaults(&theme.transitions);
    assert!(matches!(story.advance(), Event::Hotspots { .. }));
    story.choose_hotspot(0).unwrap();
    let Event::SceneChange { transition, .. } = story.advance() else {
        panic!()
    };
    assert_eq!(transition.kind, vn_core::model::TransitionKind::Dissolve);
}

#[test]
fn reconcile_uses_stable_ids_when_a_step_is_inserted_before_hotspots() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"h","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":{"examine":{"steps":[{"type":"line","id":"sub1","text":"Examined"}]}}}
        ]},
        {"type":"line","id":"after","text":"After"}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Hotspots { .. }));
    story.choose_hotspot(0).unwrap();
    assert!(matches!(story.advance(), Event::Line { text, .. } if text == "Examined"));
    let slot = story.to_save(1);

    let scene2 = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"set","id":"inserted","variable":"v","value":true},
        {"type":"hotspots","id":"h","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":{"examine":{"steps":[{"type":"line","id":"sub1","text":"Examined"}]}}}
        ]},
        {"type":"line","id":"after","text":"After"}
    ],"exit":{"type":"end"}}"#;
    let project2 = make_project(&[("start", scene2)]);
    let resumed = Story::from_save(&project2, &slot).unwrap();
    let current = resumed
        .state()
        .visual
        .current_line
        .as_ref()
        .expect("current line restored");
    assert_eq!(current.text, "Examined");
    let examine = resumed.state().examine.as_ref().expect("examine restored");
    assert_eq!(examine.hotspot_step, 1, "step index updated via stable id");
    assert_eq!(examine.hotspot_step_id, "h");
    let pending = resumed.state().pending_hotspots.as_ref().unwrap();
    assert_eq!(
        pending.step, 1,
        "pending hotspots step index updated via step_id"
    );
}

#[test]
fn choose_hotspot_is_rejected_while_examine_is_active() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"h1","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":{"examine":{"steps":[
                {"type":"line","id":"sub1","text":"Examined"}
            ]}}},
            {"id":"b","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"then":"continue"}
        ]}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), vn_core::Event::Hotspots { .. }));
    story.choose_hotspot(0).unwrap();
    assert!(matches!(story.advance(), vn_core::Event::Line { .. }));
    assert!(story.state().examine.is_some());
    assert!(
        story.choose_hotspot(1).is_err(),
        "cannot activate a hotspot during examine"
    );
}

/// The editor's «Как видит игрок» (#hmr64dus): a click only marks the zone
/// visited. Its effects and `then` don't run, so the preview stays on its step;
/// `once` hides it like in play, and a real choice still works afterwards.
#[test]
fn preview_visit_marks_visited_without_effects_or_then() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"hotspots","id":"h1","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},
             "effects":[{"type":"set","variable":"v","value":true}],"then":{"goto":"other"}},
            {"id":"b","once":true,"area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"then":"continue"}
        ]},
        {"type":"line","id":"l2","text":"After"}
    ],"exit":{"type":"end"}}"#;
    let other = r#"{"id":"other","title":"Other","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"o1","text":"Elsewhere"}],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene), ("other", other)]);
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Hotspots { .. }));

    story.preview_visit_hotspot(0).unwrap();
    let list = story
        .current_hotspots()
        .expect("still on the hotspots step");
    assert!(list[0].visited, "{list:?}");
    assert!(!list[1].visited);
    assert_eq!(
        story.variable("v"),
        Some(&vn_core::Value::Bool(false)),
        "effects don't run"
    );
    assert_eq!(story.state().scene, "start", "goto doesn't run");

    story.preview_visit_hotspot(1).unwrap();
    let list = story.current_hotspots().unwrap();
    assert_eq!(
        list.len(),
        1,
        "a visited `once` zone hides, as in play: {list:?}"
    );
    assert!(story.preview_visit_hotspot(5).is_err());

    // Nothing else moved: a real click still goes where the zone says.
    story.choose_hotspot(0).unwrap();
    assert_eq!(story.state().scene, "other");
    assert_eq!(story.variable("v"), Some(&vn_core::Value::Bool(true)));
}

/// A still of a zones moment «Как видит игрок» (#hmr64dus): the step under the
/// still becomes pending as in play; other steps are refused.
#[test]
fn preview_pending_hotspots_makes_the_still_step_pending() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"Before"},
        {"type":"hotspots","id":"h1","hotspots":[
            {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":"continue"}
        ]},
        {"type":"line","id":"l2","text":"After"}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    let mut story = Story::new(&project).unwrap();
    assert!(story.current_hotspots().is_none());
    assert!(
        !story.preview_pending_hotspots(0),
        "a line is not a zones step"
    );
    assert!(!story.preview_pending_hotspots(9));
    assert!(story.preview_pending_hotspots(1));
    let list = story.current_hotspots().expect("pending");
    assert_eq!(
        list.iter().map(|h| h.id.as_str()).collect::<Vec<_>>(),
        ["a"]
    );
    story.preview_visit_hotspot(0).unwrap();
    assert!(story.current_hotspots().unwrap()[0].visited);
}

/// The editor says what the game would do after a preview click (#zaukrwkt):
/// the report names the zone and applies the game's completion rule, counting
/// required zones in every view.
#[test]
fn preview_visit_reports_the_zone_and_what_is_left_of_the_step() {
    let scene = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"line","id":"l1","text":"Before"},
        {"type":"hotspots","id":"hall","complete":"all_required","views":[
            {"id":"front","background":"assets/images/front.png","nav":{"right":"side"},"hotspots":[
                {"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"required":true},
                {"id":"extra","area":{"kind":"rect","x":0.5,"y":0.1,"w":0.2,"h":0.2}}
            ]},
            {"id":"side","background":"assets/images/side.png","nav":{"left":"front"},"hotspots":[
                {"id":"b","area":{"kind":"rect","x":0.4,"y":0.4,"w":0.2,"h":0.2},"required":true}
            ]}
        ]},
        {"type":"hotspots","id":"desk","hotspots":[
            {"id":"lamp","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2}}
        ]}
    ],"exit":{"type":"end"}}"#;
    let project = make_project(&[("start", scene)]);
    let mut story = Story::new(&project).unwrap();
    assert!(story.preview_pending_hotspots(1));

    let extra = story.preview_visit_hotspot(1).unwrap();
    assert_eq!(
        extra,
        vn_core::story::PreviewHotspotVisit {
            scene: "start".into(),
            step: 1,
            view_id: Some("front".into()),
            hotspot_id: "extra".into(),
            step_complete: false,
            required_left: 2,
        },
        "a zone that isn't required leaves both required zones"
    );
    let a = story.preview_visit_hotspot(0).unwrap();
    assert_eq!(
        (a.hotspot_id.as_str(), a.step_complete, a.required_left),
        ("a", false, 1)
    );
    // The other view's zone is the last required one.
    story.switch_view("side").unwrap();
    let b = story.preview_visit_hotspot(0).unwrap();
    assert_eq!(b.view_id.as_deref(), Some("side"));
    assert_eq!((b.step_complete, b.required_left), (true, 0));

    // Manual completion: any click completes the step.
    let mut story = Story::new(&project).unwrap();
    assert!(story.preview_pending_hotspots(2));
    let lamp = story.preview_visit_hotspot(0).unwrap();
    assert_eq!(lamp.view_id, None);
    assert_eq!(
        (lamp.step, lamp.step_complete, lamp.required_left),
        (2, true, 0)
    );
}
