//! Automated pump-stall flow test: a blocking background transition stalls
//! the story pump and hides the story UI/typewriter until it finishes.
//!
//! Unlike the pure decision-table tests in `player_transitions`, this drives a
//! real `vn_core::Story` from a packed bundle through `pump_action`,
//! `Playback` and `transition_hides_story_ui`, in the same order as the runtime
//! pump: start transition -> stall -> click/tick -> finished -> next event.

use std::collections::BTreeMap;

use vn_core::bundle::Bundle;
use vn_core::model::TransitionKind;
use vn_core::story::{Event, Story};
use vn_player::player_transitions::{
    pump_action, transition_hides_story_ui, Playback, PumpAction, PumpEvent,
};

fn scene_with_background_transition(transition: &str) -> String {
    format!(
        r##"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[
            {{"type":"background","id":"b1","asset":"assets/images/a.png"}},
            {{"type":"line","id":"l1","text":"Ready"}},
            {{"type":"background","id":"b2","asset":"assets/images/b.png","transition":{transition}}},
            {{"type":"line","id":"l2","text":"After"}}
        ],"exit":{{"type":"end"}}}}"##
    )
}

fn bundle_with_scene(scene_json: &str) -> Bundle {
    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        br#"{"format_version":7,"title":"Pump stall","game_id":"pump_stall","start_scene":"s","variables":[]}"#.to_vec(),
    );
    files.insert("scenes/s.json".into(), scene_json.as_bytes().to_vec());
    files.insert("assets/images/a.png".into(), b"a".to_vec());
    files.insert("assets/images/b.png".into(), b"b".to_vec());
    let packed = vn_core::bundle::pack(&files).expect("project packs");
    Bundle::open(&packed).expect("bundle opens")
}

fn expect_line(story: &mut Story, expected: &str) {
    match story.advance() {
        Event::Line { text, .. } => assert_eq!(text, expected),
        other => panic!("expected line {expected:?}, got {other:?}"),
    }
}

#[test]
fn skippable_background_dissolve_stalls_the_pump_and_hides_story_ui() {
    let bundle = bundle_with_scene(&scene_with_background_transition(
        r##"{"kind":"dissolve","duration_ms":1000,"easing":"linear"}"##,
    ));
    let mut story = Story::new(bundle.project()).expect("story starts");

    let Event::Background { transition, .. } = story.advance() else {
        panic!("first event is the first background");
    };
    assert_eq!(transition.kind, TransitionKind::None);
    assert_eq!(
        pump_action(PumpEvent::Background, false, false),
        PumpAction::Continue
    );

    // The pump stops on the first line with the story UI visible.
    expect_line(&mut story, "Ready");
    assert_eq!(pump_action(PumpEvent::Line, false, false), PumpAction::Stop);
    assert!(!transition_hides_story_ui(false, false));

    // Advancing into the in-scene background change starts a blocking transition:
    // the pump must stall (not call Story::advance again) and hide the UI.
    let Event::Background { transition, .. } = story.advance() else {
        panic!("second event is the transitioned background");
    };
    let has_bg_transition = transition.kind != TransitionKind::None && transition.duration_ms > 0.0;
    assert_eq!(
        pump_action(PumpEvent::Background, false, has_bg_transition),
        PumpAction::BackgroundStartStall
    );
    let mut playback = Playback::start(transition, false);
    assert!(has_bg_transition && !playback.finished);
    assert!(transition_hides_story_ui(false, !playback.finished));

    // While stalled, the transition advances and still hides the UI; the story
    // has not advanced to the next line.
    playback.tick(400.0, false);
    assert!(!playback.finished);
    assert!(transition_hides_story_ui(false, true));

    // A click finishes the skippable transition (and consumes the click, it
    // does not advance the story): the pump resumes and reaches the next line.
    assert!(playback.click(), "skippable transition consumes the click");
    assert!(playback.finished);
    assert!(!transition_hides_story_ui(false, !playback.finished));
    expect_line(&mut story, "After");
    assert!(matches!(story.advance(), Event::End));
}

#[test]
fn non_skippable_background_wipe_ignores_clicks_until_it_finishes() {
    let bundle = bundle_with_scene(&scene_with_background_transition(
        r##"{"kind":"wipe","direction":"right","duration_ms":1000,"easing":"linear","skippable":false}"##,
    ));
    let mut story = Story::new(bundle.project()).expect("story starts");
    match story.advance() {
        Event::Background { .. } => {}
        other => panic!("expected background, got {other:?}"),
    }
    expect_line(&mut story, "Ready");
    let Event::Background { transition, .. } = story.advance() else {
        panic!("expected transitioned background");
    };
    assert!(!transition.skippable);
    assert_eq!(
        pump_action(
            PumpEvent::Background,
            false,
            transition.kind != TransitionKind::None && transition.duration_ms > 0.0
        ),
        PumpAction::BackgroundStartStall
    );
    let mut playback = Playback::start(transition, false);
    assert!(transition_hides_story_ui(false, true));

    // Clicks are ignored while a non-skippable transition is running.
    assert!(!playback.click());
    assert!(!playback.finished);
    assert!(transition_hides_story_ui(false, !playback.finished));

    playback.tick(500.0, false);
    assert!(!playback.finished);
    playback.tick(500.0, false);
    assert!(playback.finished);
    assert!(!transition_hides_story_ui(false, !playback.finished));

    expect_line(&mut story, "After");
    assert!(matches!(story.advance(), Event::End));
}

#[test]
fn instant_playback_does_not_stall_the_pump() {
    let bundle = bundle_with_scene(&scene_with_background_transition(
        r##"{"kind":"dissolve","duration_ms":1000,"easing":"linear"}"##,
    ));
    let mut story = Story::new(bundle.project()).expect("story starts");
    match story.advance() {
        Event::Background { .. } => {}
        other => panic!("expected background, got {other:?}"),
    }
    expect_line(&mut story, "Ready");
    let Event::Background { transition, .. } = story.advance() else {
        panic!("expected transitioned background");
    };

    // Reduce motion / skip: the playback starts finished, the pump never stalls
    // and the story UI stays visible.
    let playback = Playback::start(transition, true);
    assert!(playback.finished);
    assert!(!transition_hides_story_ui(false, !playback.finished));
    expect_line(&mut story, "After");
}

#[test]
fn pending_hotspots_are_an_interactive_stop_not_a_transition_stall() {
    let scene = r##"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
        {"type":"background","id":"b1","asset":"assets/images/a.png"},
        {"type":"hotspots","id":"h","hotspots":[
            {"id":"go","area":{"kind":"rect","x":0.2,"y":0.2,"w":0.2,"h":0.2},"tooltip":"Go","then":"continue"}
        ]},
        {"type":"line","id":"l1","text":"After hotspots"}
    ],"exit":{"type":"end"}}"##;
    let bundle = bundle_with_scene(scene);
    let mut story = Story::new(bundle.project()).expect("story starts");
    match story.advance() {
        Event::Background { .. } => {}
        other => panic!("expected background, got {other:?}"),
    }
    let Event::Hotspots { hotspots, .. } = story.advance() else {
        panic!("expected pending hotspots");
    };
    assert_eq!(hotspots.len(), 1);
    // Hotspots are an interactive stop, not a transition stall: no scene or
    // background transition is active, so the story UI is not hidden by a
    // transition and the pump resumes after choose_hotspot.
    assert!(story.current_hotspots().is_some());
    assert!(!transition_hides_story_ui(false, false));
    story.choose_hotspot(0).expect("hotspot activates");
    expect_line(&mut story, "After hotspots");
}
