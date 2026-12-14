//! Story state machine tests: every exit kind, conditions, choices, start_at,
//! visual state, backlog and a scripted walk through `examples/demo`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::{
    ChoiceView, Event, LineKey, Project, SeenLines, Step, Story, StoryError, Value, VisualState,
};

/// Mirrors the backlog cap documented in `spec/story-runtime`.
const MAX_BACKLOG_TEST: usize = 200;

fn fixture_files() -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{
            "format_version": 1,
            "title": "Story Test",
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
        r##"{"id":"anna","display_name":"Anna","name_color":"#abcde","expressions":{"neutral":"a.png"}}"##.into(),
    );
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start", "title": "Start", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [
                {"type": "background", "asset": "bg.png"},
                {"type": "music", "asset": "theme.ogg", "loop": true},
                {"type": "show", "character": "anna", "expression": "neutral", "position": "center"},
                {"type": "line", "speaker": "anna", "text": "Hello"},
                {"type": "line", "text": "Wind."},
                {"type": "set", "variable": "flag", "value": true},
                {"type": "sound", "asset": "blip.wav"}
            ],
            "exit": {"type": "goto", "scene": "middle"}
        }"#
        .into(),
    );
    files.insert(
        "scenes/middle.json".into(),
        r#"{
            "id": "middle", "title": "Middle", "graph_pos": {"x": 1.0, "y": 0.0},
            "steps": [
                {"type": "hide", "character": "anna"},
                {"type": "line", "text": "Middle"},
                {"type": "set", "variable": "score", "value": 2}
            ],
            "exit": {"type": "goto", "scene": "branch"}
        }"#
        .into(),
    );
    files.insert(
        "scenes/branch.json".into(),
        r#"{
            "id": "branch", "title": "Branch", "graph_pos": {"x": 2.0, "y": 0.0},
            "steps": [],
            "exit": {
                "type": "branch",
                "cases": [
                    {"condition": {"all": [{"variable": "score", "op": "ge", "value": 2}]}, "target": "choose"}
                ],
                "default": "sad"
            }
        }"#
        .into(),
    );
    files.insert(
        "scenes/choose.json".into(),
        r#"{
            "id": "choose", "title": "Choose", "graph_pos": {"x": 3.0, "y": 0.0},
            "steps": [{"type": "line", "text": "Pick"}],
            "exit": {
                "type": "choice",
                "options": [
                    {"text": "Greet", "target": "happy",
                     "condition": {"all": [{"variable": "flag", "op": "eq", "value": true}]},
                     "effects": [{"type": "set", "variable": "score", "value": 5}]},
                    {"text": "Leave", "target": "sad"},
                    {"text": "Secret", "target": "happy",
                     "condition": {"all": [{"variable": "flag", "op": "eq", "value": false}]}}
                ]
            }
        }"#
        .into(),
    );
    files.insert(
        "scenes/happy.json".into(),
        r#"{
            "id": "happy", "title": "Happy", "graph_pos": {"x": 4.0, "y": 0.0},
            "steps": [{"type": "line", "text": "Happy"}],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    files.insert(
        "scenes/sad.json".into(),
        r#"{
            "id": "sad", "title": "Sad", "graph_pos": {"x": 4.0, "y": -1.0},
            "steps": [{"type": "line", "text": "Sad"}],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    files
}

fn project() -> Project {
    Project::from_files(fixture_files()).unwrap()
}

fn advance_to_choice(story: &mut Story<'_>) -> Vec<Event> {
    let mut events = Vec::new();
    for _ in 0..100 {
        match story.advance() {
            Event::Choice { options } => {
                events.push(Event::Choice { options });
                return events;
            }
            Event::End => panic!("reached the end before a choice: {events:?}"),
            Event::SceneChange { .. } => {}
            event => events.push(event),
        }
    }
    panic!("no choice after 100 events");
}

#[test]
fn walks_start_to_choice_and_applies_silent_steps() {
    let project = project();
    let mut story = Story::new(&project).unwrap();

    let events = advance_to_choice(&mut story);

    assert!(matches!(events[0], Event::Background { .. }));
    assert!(matches!(events[1], Event::Music { looping: true, .. }));
    assert!(matches!(events[2], Event::Show { .. }));
    assert!(matches!(&events[3], Event::Line { text, .. } if text == "Hello"));
    assert!(matches!(&events[4], Event::Line { text, .. } if text == "Wind."));
    assert!(matches!(events[5], Event::Sound { .. }));
    assert!(matches!(&events[6], Event::Hide { .. }));
    assert!(matches!(&events[7], Event::Line { text, .. } if text == "Middle"));
    assert!(matches!(&events[8], Event::Line { text, .. } if text == "Pick"));

    // `set flag true` and `set score 2` ran silently.
    assert_eq!(story.variable("flag"), Some(&Value::Bool(true)));
    assert_eq!(story.variable("score"), Some(&Value::Int(2)));
    assert_eq!(story.variable("name"), Some(&Value::Text("Ann".into())));

    // Visual state is derivable at this point.
    assert_eq!(story.visual().background.as_deref(), Some("bg.png"));
    assert!(story.visual().sprites.is_empty(), "anna was hidden");
    let music = story.visual().music.as_ref().unwrap();
    assert_eq!(music.asset, "theme.ogg");
    assert!(music.looping);

    // Only two of three options are visible (`Secret` needs flag == false).
    let options = match events.last() {
        Some(Event::Choice { options }) => options.clone(),
        other => panic!("expected a choice last, got {other:?}"),
    };
    assert_eq!(
        options,
        vec![
            ChoiceView {
                text: "Greet".into(),
                target: "happy".into()
            },
            ChoiceView {
                text: "Leave".into(),
                target: "sad".into()
            },
        ]
    );
}

#[test]
fn advancing_while_a_choice_is_pending_repeats_it() {
    let project = project();
    let mut story = Story::new(&project).unwrap();
    advance_to_choice(&mut story);
    assert!(story.awaiting_choice());
    let again = story.advance();
    assert!(matches!(again, Event::Choice { options } if options.len() == 2));
}

#[test]
fn choose_applies_effects_and_moves_to_target() {
    let project = project();
    let mut story = Story::new(&project).unwrap();
    advance_to_choice(&mut story);

    story.choose(0).unwrap();
    assert!(!story.awaiting_choice());
    assert_eq!(story.current_scene(), "happy");
    assert_eq!(story.variable("score"), Some(&Value::Int(5)));

    assert!(matches!(story.advance(), Event::SceneChange { .. }));
    assert!(matches!(story.advance(), Event::Line { ref text, .. } if text == "Happy"));
    assert!(matches!(story.advance(), Event::End));
    assert!(story.is_finished());
    assert!(matches!(story.advance(), Event::End));
}

#[test]
fn choose_second_option_takes_the_other_branch() {
    let project = project();
    let mut story = Story::new(&project).unwrap();
    advance_to_choice(&mut story);

    story.choose(1).unwrap();
    assert_eq!(story.current_scene(), "sad");
    assert_eq!(story.variable("score"), Some(&Value::Int(2)));
    assert!(matches!(story.advance(), Event::SceneChange { .. }));
    assert!(matches!(story.advance(), Event::Line { ref text, .. } if text == "Sad"));
    assert!(matches!(story.advance(), Event::End));
}

#[test]
fn invalid_or_missing_choice_is_an_error() {
    let project = project();
    let mut story = Story::new(&project).unwrap();
    assert_eq!(story.choose(0), Err(StoryError::NoPendingChoice));

    advance_to_choice(&mut story);
    assert_eq!(
        story.choose(2),
        Err(StoryError::InvalidChoice { index: 2, count: 2 })
    );
    // The pending choice is untouched by the failed call.
    assert!(story.awaiting_choice());
}

#[test]
fn start_at_uses_defaults_and_reaches_branch_default() {
    let project = project();
    let mut story = Story::start_at(&project, "branch").unwrap();
    assert_eq!(story.variable("score"), Some(&Value::Int(0)));
    assert_eq!(story.variable("flag"), Some(&Value::Bool(false)));
    assert!(story.visual().background.is_none());

    // score is 0, so the `ge 2` case fails and `default` (sad) runs.
    assert_eq!(story.current_scene(), "branch");
    assert!(matches!(story.advance(), Event::SceneChange { .. }));
    assert!(matches!(story.advance(), Event::Line { ref text, .. } if text == "Sad"));
    assert!(matches!(story.advance(), Event::End));
}

#[test]
fn start_at_unknown_scene_is_an_error() {
    let project = project();
    assert_eq!(
        Story::start_at(&project, "nope").unwrap_err(),
        StoryError::UnknownScene { id: "nope".into() }
    );
}

#[test]
fn broken_link_is_refused_at_construction() {
    let mut files = fixture_files();
    files.insert(
        "scenes/sad.json".into(),
        r#"{
            "id": "sad", "title": "Sad", "graph_pos": {"x": 4.0, "y": -1.0},
            "steps": [],
            "exit": {"type": "goto", "scene": "missing"}
        }"#
        .into(),
    );
    let project = Project::from_files(files).unwrap();
    let err = Story::new(&project).unwrap_err();
    assert_eq!(
        err,
        StoryError::UnknownTarget {
            scene: "sad".into(),
            target: "missing".into()
        }
    );
}

#[test]
fn backlog_and_line_keys_track_presented_lines() {
    let project = project();
    let mut story = Story::new(&project).unwrap();
    let events = advance_to_choice(&mut story);

    let keys: Vec<LineKey> = events
        .iter()
        .filter_map(|event| match event {
            Event::Line { key, .. } => Some(key.clone()),
            _ => None,
        })
        .collect();
    assert_eq!(
        keys,
        vec![
            LineKey::with_id("start", "s4", 3),
            LineKey::with_id("start", "s5", 4),
            LineKey::with_id("middle", "s2", 1),
            LineKey::with_id("choose", "s1", 0),
        ]
    );

    let backlog = story.backlog();
    assert_eq!(backlog.len(), 4);
    assert_eq!(backlog[0].speaker.as_deref(), Some("anna"));
    assert_eq!(backlog[0].text, "Hello");
    assert_eq!(backlog[1].speaker, None);
    assert_eq!(backlog[1].text, "Wind.");
    assert_eq!(backlog[3].key, keys[3]);
}

#[test]
fn state_can_be_saved_and_resumed() {
    let project = project();
    let mut story = Story::new(&project).unwrap();
    // Background and show, then stop.
    assert!(matches!(story.advance(), Event::Background { .. }));
    assert!(matches!(story.advance(), Event::Music { .. }));
    assert!(matches!(story.advance(), Event::Show { .. }));

    let saved = story.state().clone();
    let mut resumed = Story::from_state(&project, saved).unwrap();
    let visual: VisualState = resumed.visual().clone();
    assert_eq!(visual.background.as_deref(), Some("bg.png"));
    assert!(visual.sprites.contains_key("anna"));

    // Resume continues with the next line, not from the start.
    assert!(matches!(resumed.advance(), Event::Line { ref text, .. } if text == "Hello"));
}

fn demo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo")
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

fn demo_project() -> Project {
    let root = demo_root();
    let mut files = BTreeMap::new();
    collect_json(&root, &root, &mut files);
    Project::from_files(files).unwrap()
}

#[test]
fn demo_walk_say_hello() {
    let project = demo_project();
    let mut story = Story::new(&project).unwrap();
    advance_to_choice(&mut story);
    assert_eq!(story.variable("met_anna"), Some(&Value::Bool(false)));

    story.choose(0).unwrap();
    assert_eq!(story.variable("met_anna"), Some(&Value::Bool(true)));

    let mut saw_music_stop = false;
    let end = loop {
        match story.advance() {
            Event::Music { asset, looping } => {
                assert_eq!(asset, None);
                assert!(!looping);
                saw_music_stop = true;
            }
            Event::Choice { .. } => story.choose(0).unwrap(),
            Event::End => break true,
            _ => {}
        }
    };
    assert!(end);
    assert!(saw_music_stop);
    assert_eq!(story.current_scene(), "hallway");
    assert!(
        !story
            .backlog()
            .iter()
            .any(|line| line.text == "Привет, Анна."),
        "the conditional jump skipped the rest of talk"
    );
    assert_eq!(
        story.backlog().last().unwrap().text,
        "The bell rings. Time for class."
    );
}

#[test]
fn demo_walk_leave_quietly() {
    let project = demo_project();
    let mut story = Story::new(&project).unwrap();
    advance_to_choice(&mut story);

    story.choose(1).unwrap();
    assert_eq!(story.variable("met_anna"), Some(&Value::Bool(false)));
    assert_eq!(story.current_scene(), "hallway");
    // hallway now sets its own background and hides both sprites first.
    let mut saw_line = false;
    loop {
        match story.advance() {
            Event::Line { .. } => saw_line = true,
            Event::End => break,
            Event::Choice { .. } => panic!("unexpected choice"),
            _ => {}
        }
    }
    assert!(saw_line);
}

#[test]
fn show_and_line_carry_resolved_character_data() {
    let project = project();
    let mut story = Story::new(&project).unwrap();

    let mut show_asset = None;
    let mut first_line = None;
    let mut narration = None;
    for _ in 0..20 {
        match story.advance() {
            Event::Show { asset, .. } => show_asset = Some(asset),
            Event::Line {
                speaker,
                speaker_name,
                name_color,
                text,
                ..
            } => {
                if text == "Hello" {
                    first_line = Some((speaker, speaker_name, name_color));
                } else if text == "Wind." {
                    narration = Some((speaker, speaker_name, name_color));
                }
            }
            Event::Choice { .. } => break,
            _ => {}
        }
    }

    assert_eq!(show_asset, Some(Some("a.png".to_string())));
    assert_eq!(
        first_line,
        Some((
            Some("anna".into()),
            Some("Anna".into()),
            Some("#abcde".into())
        ))
    );
    assert_eq!(narration, Some((None, None, None)));
}

#[test]
fn free_form_speaker_is_used_as_name() {
    let mut files = fixture_files();
    files.insert(
        "scenes/start.json".into(),
        r#"{
            "id": "start", "title": "Start", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [{"type": "line", "speaker": "Narrator", "text": "Hi"}],
            "exit": {"type": "end"}
        }"#
        .into(),
    );
    let project = Project::from_files(files).unwrap();
    let mut story = Story::new(&project).unwrap();
    match story.advance() {
        Event::Line {
            speaker,
            speaker_name,
            name_color,
            ..
        } => {
            assert_eq!(speaker.as_deref(), Some("Narrator"));
            assert_eq!(speaker_name.as_deref(), Some("Narrator"));
            assert_eq!(name_color, None);
        }
        other => panic!("expected a line, got {other:?}"),
    }
}

#[test]
fn cycle_without_presentable_steps_ends_instead_of_hanging() {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":1,"title":"Cycle","start_scene":"a"}"#.into(),
    );
    files.insert(
        "scenes/a.json".into(),
        r#"{
            "id": "a", "title": "A", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": [],
            "exit": {"type": "goto", "scene": "b"}
        }"#
        .into(),
    );
    files.insert(
        "scenes/b.json".into(),
        r#"{
            "id": "b", "title": "B", "graph_pos": {"x": 1.0, "y": 0.0},
            "steps": [{"type": "set", "variable": "x", "value": 1}],
            "exit": {"type": "goto", "scene": "a"}
        }"#
        .into(),
    );

    let project = Project::from_files(files).unwrap();
    let mut story = Story::new(&project).unwrap();
    let mut first = story.advance();
    while matches!(first, Event::SceneChange { .. }) {
        first = story.advance();
    }
    assert!(matches!(first, Event::End));
    assert!(story.is_finished());
    assert!(story.stuck_at().is_some(), "the stuck scene is reported");
}

#[test]
fn unreachable_broken_scene_does_not_block_start() {
    let mut files = fixture_files();
    // Not linked from anywhere: must not break Story::new.
    files.insert(
        "scenes/island.json".into(),
        r#"{
            "id": "island", "title": "Island", "graph_pos": {"x": 9.0, "y": 9.0},
            "steps": [],
            "exit": {"type": "goto", "scene": "missing"}
        }"#
        .into(),
    );
    let project = Project::from_files(files).unwrap();
    assert!(Story::new(&project).is_ok());

    // But starting there does validate its reachable links.
    assert_eq!(
        Story::start_at(&project, "island").unwrap_err(),
        StoryError::UnknownTarget {
            scene: "island".into(),
            target: "missing".into()
        }
    );
}

#[test]
fn save_resume_restores_the_current_line() {
    let project = project();
    let mut story = Story::new(&project).unwrap();
    while !matches!(story.advance(), Event::Line { .. }) {}

    let saved = story.state().clone();
    let mut resumed = Story::from_state(&project, saved).unwrap();
    let current = resumed.visual().current_line.as_ref().unwrap();
    assert_eq!(current.text, "Hello");
    assert_eq!(current.speaker.as_deref(), Some("anna"));

    assert!(matches!(resumed.advance(), Event::Line { ref text, .. } if text == "Wind."));
    assert_eq!(
        resumed.visual().current_line.as_ref().unwrap().text,
        "Wind."
    );

    // A non-line event clears the text box.
    assert!(matches!(resumed.advance(), Event::Sound { .. }));
    assert!(resumed.visual().current_line.is_none());
}

#[test]
fn backlog_is_capped() {
    let mut steps = Vec::new();
    for i in 0..(MAX_BACKLOG_TEST + 50) {
        steps.push(format!(r#"{{"type":"line","text":"line {i}"}}"#));
    }
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        r#"{"format_version":1,"title":"Long","start_scene":"s"}"#.into(),
    );
    files.insert(
        "scenes/s.json".into(),
        format!(
            r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{}],"exit":{{"type":"end"}}}}"#,
            steps.join(",")
        ),
    );

    let project = Project::from_files(files).unwrap();
    let mut story = Story::new(&project).unwrap();
    for _ in 0..(MAX_BACKLOG_TEST + 50) {
        assert!(matches!(story.advance(), Event::Line { .. }));
    }
    assert_eq!(story.backlog().len(), 200);
    assert_eq!(story.backlog().first().unwrap().text, "line 50");
    assert_eq!(
        story.backlog().last().unwrap().text,
        format!("line {}", MAX_BACKLOG_TEST + 49)
    );
}

#[test]
fn seen_line_survives_inserting_a_step_before_it() {
    let project = demo_project();
    let mut story = Story::new(&project).unwrap();
    let key = loop {
        match story.advance() {
            Event::Line { key, text, .. } if text == "Nice view, isn't it?" => break key,
            Event::End => panic!("no line"),
            _ => {}
        }
    };

    let mut modified = project.clone();
    let rooftop = modified.scenes.get_mut("rooftop").unwrap();
    rooftop.steps.insert(
        0,
        Step::Line {
            id: "s0".into(),
            speaker: None,
            text: "A new line, inserted before the seen one.".into(),
            presentation: Default::default(),
            caption_style: None,
        },
    );

    let mut seen = SeenLines::new();
    seen.insert(key.clone());
    let mut shifted = Story::new(&modified).unwrap();
    let new_key = loop {
        match shifted.advance() {
            Event::Line {
                key: shifted_key,
                text,
                ..
            } if text == "Nice view, isn't it?" => break shifted_key,
            Event::End => panic!("no line"),
            _ => {}
        }
    };
    assert_eq!(
        new_key, key,
        "step id is stable when an earlier step is inserted"
    );
    assert!(seen.contains(&new_key));
}

#[test]
fn step_id_tracks_the_next_step_during_advance() {
    let project = demo_project();
    let mut story = Story::new(&project).unwrap();
    assert_eq!(story.state().step_id.as_deref(), Some("s1"));
    assert!(matches!(story.advance(), Event::Background { .. }));
    assert_eq!(story.state().step_id.as_deref(), Some("s2"));
    assert!(matches!(story.advance(), Event::Music { .. }));
    assert_eq!(story.state().step_id.as_deref(), Some("s3"));
}

#[test]
fn conditional_jump_leaves_the_scene_mid_steps() {
    use vn_core::{CompareOp, Comparison, Condition};
    let mut project = Project::from_files(fixture_files()).unwrap();
    let start = project.scenes.get_mut("start").unwrap();
    let insert_at = start
        .steps
        .iter()
        .position(|step| matches!(step, Step::Set { .. }))
        .unwrap()
        + 1;
    start.steps.insert(
        insert_at,
        Step::Jump {
            id: "jump".into(),
            to: "middle".into(),
            when: Some(Condition {
                all: vec![Comparison {
                    variable: "flag".into(),
                    op: CompareOp::Eq,
                    value: Value::Bool(true),
                }],
            }),
            transition: None,
        },
    );
    let mut story = Story::new(&project).unwrap();
    loop {
        match story.advance() {
            Event::Hide { character, .. } => {
                assert_eq!(character, "anna");
                break;
            }
            Event::End => panic!("jump did not enter middle"),
            _ => {}
        }
    }
    assert_eq!(story.current_scene(), "middle");
}

#[test]
fn save_and_load_before_a_jump_still_takes_it() {
    let project = demo_project();
    let mut story = Story::new(&project).unwrap();
    advance_to_choice(&mut story);
    story.choose(0).unwrap();
    loop {
        match story.advance() {
            Event::Line { text, .. } if text.starts_with("You came up here too?") => break,
            Event::End => panic!("reached the end before Anna's first talk line"),
            _ => {}
        }
    }
    let slot = story.to_save(0);
    let mut resumed = Story::from_save(&project, &slot).unwrap();
    loop {
        match resumed.advance() {
            Event::Choice { .. } => resumed.choose(0).unwrap(),
            _ if resumed.current_scene() == "hallway" => break,
            Event::End => panic!("ended before the jump"),
            _ => {}
        }
    }
    assert_eq!(resumed.current_scene(), "hallway");
    while resumed.advance() != Event::End {}
    assert!(
        !resumed
            .backlog()
            .iter()
            .any(|line| line.text == "Привет, Анна."),
        "loaded jump skipped the remaining talk lines"
    );
}

#[test]
fn save_and_load_inside_a_mid_scene_choice_keeps_it() {
    let project = demo_project();
    let mut story = Story::new(&project).unwrap();
    advance_to_choice(&mut story);
    story.choose(0).unwrap();
    loop {
        match story.advance() {
            Event::Choice { options } if options.iter().any(|o| o.text == "Ask about school") => {
                break
            }
            Event::End => panic!("mid-scene choice not reached"),
            Event::Choice { .. } => panic!("unexpected earlier choice"),
            _ => {}
        }
    }
    let slot = story.to_save(0);
    let mut resumed = Story::from_save(&project, &slot).unwrap();
    match resumed.advance() {
        Event::Choice { options } => assert!(options.iter().any(|o| o.text == "Ask about school")),
        other => panic!("pending choice lost after load: {other:?}"),
    }
    resumed.choose(0).unwrap();
    let _ = resumed.advance();
    assert_eq!(resumed.current_scene(), "hallway");
}

#[test]
fn choice_with_all_options_hidden_is_skipped() {
    use vn_core::{StepChoiceOption, StepThen};
    let mut project = Project::from_files(fixture_files()).unwrap();
    let start = project.scenes.get_mut("start").unwrap();
    start.steps.insert(
        0,
        Step::Choice {
            id: "hidden".into(),
            options: vec![StepChoiceOption {
                label: "never".into(),
                condition: Some(vn_core::Condition {
                    all: vec![vn_core::Comparison {
                        variable: "flag".into(),
                        op: vn_core::CompareOp::Eq,
                        value: Value::Bool(true),
                    }],
                }),
                effects: vec![],
                then: StepThen::Continue(vn_core::ContinueWord::Continue),
                transition: None,
            }],
        },
    );
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Background { .. }));
    assert!(story.state().pending.is_none());
}

#[test]
fn mid_choice_goto_applies_effects_and_moves_scene() {
    use vn_core::{StepChoiceOption, StepThen};
    let mut project = Project::from_files(fixture_files()).unwrap();
    let start = project.scenes.get_mut("start").unwrap();
    start.steps.insert(
        0,
        Step::Choice {
            id: "go".into(),
            options: vec![StepChoiceOption {
                label: "go".into(),
                condition: None,
                effects: vec![vn_core::Effect::Set {
                    variable: "flag".into(),
                    value: Value::Bool(true),
                }],
                then: StepThen::Goto {
                    goto: "middle".into(),
                },
                transition: None,
            }],
        },
    );
    let mut story = Story::new(&project).unwrap();
    assert!(matches!(story.advance(), Event::Choice { .. }));
    story.choose(0).unwrap();
    assert_eq!(story.variable("flag"), Some(&Value::Bool(true)));
    assert_eq!(story.current_scene(), "middle");
}
