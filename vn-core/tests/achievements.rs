use std::collections::{BTreeMap, BTreeSet};

use vn_core::screens::{newly_unlocked, Screens};
use vn_core::story::StoryState;
use vn_core::{Project, Story, Value};

fn screens(json: &str) -> Screens {
    Screens::from_json(json).unwrap()
}

fn state(variables: &[(&str, Value)]) -> StoryState {
    let mut s = StoryState {
        scene: "start".into(),
        step: 0,
        step_id: None,
        variables: BTreeMap::new(),
        visual: Default::default(),
        backlog: Vec::new(),
        pending: None,
        pending_hotspots: None,
        examine: None,
        visited_hotspots: BTreeSet::new(),
        finished: false,
        stuck: None,
    };
    for (k, v) in variables {
        s.variables.insert((*k).to_string(), v.clone());
    }
    s
}

#[test]
fn newly_unlocked_checks_all_conditions_and_skips_unlocked() {
    let s = screens(
        r#"{"screens_version":1,"achievements":[
        {"id":"both","title":"Both","condition":{"all":[
            {"variable":"met","op":"eq","value":true},
            {"variable":"score","op":"ge","value":3}
        ]}},
        {"id":"hidden","title":"Secret","hidden":true,"condition":{"all":[
            {"variable":"met","op":"eq","value":true}
        ]}},
        {"id":"locked","title":"Locked","condition":{"all":[
            {"variable":"score","op":"gt","value":10}
        ]}}
    ]}"#,
    );
    let state = state(&[("met", Value::Bool(true)), ("score", Value::Int(5))]);
    assert_eq!(
        newly_unlocked(&s, &state, &BTreeSet::new()),
        vec!["both".to_string(), "hidden".to_string()],
        "hidden still unlocks; failing all-condition does not"
    );
    let mut unlocked = BTreeSet::new();
    unlocked.insert("both".to_string());
    assert_eq!(
        newly_unlocked(&s, &state, &unlocked),
        vec!["hidden".to_string()],
        "already-unlocked id is not re-evaluated"
    );
}

#[test]
fn playing_through_sets_variable_unlocks_once_and_save_load_keeps_global_unlock() {
    let start = r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"choice","id":"c","options":[
            {"label":"Yes","effects":[{"type":"set","variable":"met","value":true}],"then":{"goto":"next"}},
            {"label":"No","then":{"goto":"next"}}
        ]}
    ],"exit":{"type":"end"}}"#;
    let next = r#"{"id":"next","title":"Next","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"set","id":"s2","variable":"score","value":5},
        {"type":"line","id":"l","text":"Done"}
    ],"exit":{"type":"end"}}"#;
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":7,"title":"Ach","start_scene":"start","variables":[{"id":"met","kind":"bool","default":false},{"id":"score","kind":"int","default":0}]}"#.into(),
    );
    files.insert("scenes/start.json".into(), start.into());
    files.insert("scenes/next.json".into(), next.into());
    let project = Project::from_files(files).unwrap();
    let s = screens(
        r#"{"screens_version":1,"achievements":[
        {"id":"met","title":"Met","condition":{"all":[
            {"variable":"met","op":"eq","value":true}
        ]}},
        {"id":"five","title":"Five","condition":{"all":[
            {"variable":"score","op":"ge","value":5}
        ]}}
    ]}"#,
    );
    let mut story = Story::new(&project).unwrap();
    let mut unlocked = BTreeSet::new();
    let mut pending = Vec::new();
    let collect = |story: &Story, unlocked: &mut BTreeSet<String>, pending: &mut Vec<String>| {
        let newly = newly_unlocked(&s, story.state(), unlocked);
        for id in newly {
            unlocked.insert(id.clone());
            pending.push(id);
        }
    };
    loop {
        let event = story.advance();
        collect(&story, &mut unlocked, &mut pending);
        match event {
            vn_core::Event::Choice { .. } => {
                story.choose(0).unwrap();
                collect(&story, &mut unlocked, &mut pending);
            }
            vn_core::Event::Line { .. } => break,
            _ => {}
        }
    }
    assert_eq!(pending, vec!["met".to_string(), "five".to_string()]);
    let slot = story.to_save(1);
    let loaded = vn_core::save::SaveSlot::from_json(&slot.to_json().unwrap()).unwrap();
    let mut resumed = Story::from_save(&project, &loaded).unwrap();
    assert!(newly_unlocked(&s, resumed.state(), &unlocked).is_empty());
    let fresh = Story::new(&project).unwrap();
    assert!(newly_unlocked(&s, fresh.state(), &unlocked).is_empty());
    assert_eq!(resumed.advance(), vn_core::Event::End);
}

#[test]
fn achievement_toast_string_requires_title_placeholder() {
    let theme = vn_core::theme::Theme {
        strings: vn_core::theme::Strings {
            toasts: vn_core::theme::ToastStrings {
                achievement: "Achievement unlocked".into(),
                ..Default::default()
            },
            ..Default::default()
        },
        ..Default::default()
    };
    let assets = vn_core::AssetIndex::default();
    let issues = vn_core::theme::validate(&theme, &assets);
    assert!(issues.iter().any(|i| {
        i.field == "strings.toasts.achievement" && i.severity == vn_core::Severity::Error
    }));
    let ok = vn_core::theme::Theme::default();
    assert!(!vn_core::theme::validate(&ok, &assets)
        .iter()
        .any(|i| i.field == "strings.toasts.achievement"));
}
