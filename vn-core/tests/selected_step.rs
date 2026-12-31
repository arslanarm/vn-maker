//! The stage shows the selected step (#29ztwput, QA D8): when replaying with
//! the first answer at every earlier choice never reaches it, a second replay
//! stays in the scene, and the shown choice is the selected one.
use std::collections::BTreeMap;

use vn_core::story::{reaches_step, visual_state_at, StateAt};
use vn_core::validate::validate;
use vn_core::{AssetIndex, Project, FORMAT_VERSION};

fn project(steps: &str) -> Project {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        format!(
            r#"{{"format_version":{},"title":"D8","start_scene":"s","variables":[{{"id":"met","kind":"bool","default":false}}]}}"#,
            FORMAT_VERSION
        ),
    );
    files.insert(
        "scenes/s.json".into(),
        format!(
            r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{steps}],"exit":{{"type":"end"}}}}"#
        ),
    );
    files.insert(
        "scenes/other.json".into(),
        r#"{"id":"other","title":"Other","graph_pos":{"x":1.0,"y":0.0},"steps":[{"type":"line","id":"o1","text":"Elsewhere"}],"exit":{"type":"end"}}"#.into(),
    );
    let project = Project::from_files(files).unwrap();
    assert!(
        validate(&project, &AssetIndex::default())
            .iter()
            .all(|issue| issue.severity != vn_core::validate::Severity::Error),
        "the fixture is a valid project"
    );
    project
}

fn labels(at: &StateAt) -> Vec<String> {
    at.choice
        .as_ref()
        .map(|options| options.iter().map(|option| option.text.clone()).collect())
        .unwrap_or_default()
}

const LATER: &str = r#"{"type":"line","id":"l2","text":"Later"},
    {"type":"choice","id":"c2","options":[{"label":"Stay","then":"continue"},{"label":"Go","then":"continue"}]}"#;

#[test]
fn a_later_choice_reached_with_the_first_answers_shows_itself_as_before() {
    let p = project(&format!(
        r#"{{"type":"choice","id":"c1","options":[{{"label":"Ask","then":"continue"}},{{"label":"Leave","then":{{"goto":"other"}}}}]}},
           {LATER}"#
    ));
    let at = visual_state_at(&p, "s", 2).unwrap();
    assert_eq!(labels(&at), ["Stay", "Go"]);
    assert_eq!(at.assumed, ["step 0: took the first visible choice option"]);
}

#[test]
fn when_the_first_answer_leaves_the_scene_an_answer_that_stays_is_taken() {
    let p = project(&format!(
        r#"{{"type":"choice","id":"c1","options":[{{"label":"Leave","then":{{"goto":"other"}}}},{{"label":"Ask","then":"continue"}}]}},
           {LATER}"#
    ));
    let at = visual_state_at(&p, "s", 2).unwrap();
    assert_eq!(at.scene, "s");
    assert_eq!(
        labels(&at),
        ["Stay", "Go"],
        "the selected choice, not the earlier one"
    );
    assert_eq!(at.assumed, ["step 0: took answer 2 to stay in this scene"]);
}

#[test]
fn a_jump_after_a_set_does_not_take_the_stage_away_from_the_selected_choice() {
    // The demo's case: the first answer sets a variable, and a jump on it
    // right after leaves the scene before the later choice.
    let p = project(&format!(
        r#"{{"type":"choice","id":"c1","options":[{{"label":"Ask","then":"continue","effects":[{{"type":"set","variable":"met","value":true}}]}}]}},
           {{"type":"set","id":"st","variable":"met","value":true}},
           {{"type":"jump","id":"j","to":"other","when":{{"all":[{{"variable":"met","op":"eq","value":true}}]}}}},
           {LATER}"#
    ));
    let at = visual_state_at(&p, "s", 4).unwrap();
    assert_eq!(at.scene, "s");
    assert_eq!(labels(&at), ["Stay", "Go"]);
    assert_eq!(
        at.assumed,
        [
            "stayed in this scene: no jump before the selected step was taken",
            "step 0: took answer 1 to stay in this scene",
        ]
    );
    // A line after the jump is shown too, not the other scene's.
    let line = visual_state_at(&p, "s", 3).unwrap();
    assert_eq!(
        line.line.as_ref().map(|line| line.text.as_str()),
        Some("Later")
    );
}

#[test]
fn an_earlier_choice_whose_answers_all_leave_is_passed_over() {
    let p = project(&format!(
        r#"{{"type":"choice","id":"c1","options":[{{"label":"Leave","then":{{"goto":"other"}}}}]}},
           {LATER}"#
    ));
    let at = visual_state_at(&p, "s", 2).unwrap();
    assert_eq!(labels(&at), ["Stay", "Go"]);
    assert_eq!(
        at.assumed,
        ["step 0: passed over the choice to stay in this scene"]
    );
}

#[test]
fn reaching_the_step_means_still_in_the_scene_and_waiting_on_that_step() {
    let p = project(&format!(
        r#"{{"type":"choice","id":"c1","options":[{{"label":"Ask","then":"continue"}}]}},
           {LATER}"#
    ));
    let at = visual_state_at(&p, "s", 2).unwrap();
    assert!(reaches_step(&p, "s", 2, &at, Some(2)));
    // The earlier choice still waiting is not the selected one.
    assert!(!reaches_step(&p, "s", 2, &at, Some(0)));
    // Another scene is not this one.
    let elsewhere = StateAt {
        scene: "other".into(),
        ..at.clone()
    };
    assert!(!reaches_step(&p, "s", 2, &elsewhere, Some(2)));
    // A line is reached while it is shown.
    let line = visual_state_at(&p, "s", 1).unwrap();
    assert!(reaches_step(&p, "s", 1, &line, None));
}

#[test]
fn the_game_itself_still_follows_the_jump() {
    // Only the editor's still stays in the scene: playing the same scene,
    // which is what saves and rollback record, still leaves it at the jump.
    let p = project(&format!(
        r#"{{"type":"choice","id":"c1","options":[{{"label":"Ask","then":"continue","effects":[{{"type":"set","variable":"met","value":true}}]}}]}},
           {{"type":"jump","id":"j","to":"other","when":{{"all":[{{"variable":"met","op":"eq","value":true}}]}}}},
           {LATER}"#
    ));
    let mut story = vn_core::Story::start_at(&p, "s").unwrap();
    assert!(matches!(
        story.advance(),
        vn_core::story::Event::Choice { .. }
    ));
    story.choose(0).unwrap();
    let mut lines = Vec::new();
    loop {
        match story.advance() {
            vn_core::story::Event::Line { text, .. } => lines.push(text),
            vn_core::story::Event::End => break,
            vn_core::story::Event::Choice { .. } => {
                panic!("the game never reaches the later choice")
            }
            _ => {}
        }
    }
    assert_eq!(lines, ["Elsewhere"]);
    // The still of the later choice stays in the scene all the same.
    assert_eq!(
        labels(&visual_state_at(&p, "s", 3).unwrap()),
        ["Stay", "Go"]
    );
}

#[test]
fn an_empty_hotspots_step_is_shown_as_its_own_frame_without_later_assumptions() {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        format!(
            r#"{{"format_version":{},"title":"F6","start_scene":"s","variables":[]}}"#,
            FORMAT_VERSION
        ),
    );
    files.insert(
        "scenes/s.json".into(),
        r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"background","id":"bg","asset":"assets/bg.png"},
            {"type":"line","id":"l1","text":"Before"},
            {"type":"hotspots","id":"h","complete":"manual"}
        ],"exit":{"type":"choice","options":[{"text":"Go","target":"other"}]}}"#
            .into(),
    );
    files.insert(
        "scenes/other.json".into(),
        r#"{"id":"other","title":"Other","graph_pos":{"x":1.0,"y":0.0},"steps":[{"type":"line","id":"o1","text":"Elsewhere"}],"exit":{"type":"end"}}"#.into(),
    );
    let p = Project::from_files(files).unwrap();
    let at = visual_state_at(&p, "s", 2).unwrap();
    assert_eq!(at.step, 2);
    assert!(at.line.is_none(), "the previous line is cleared at zones");
    assert!(at.choice.is_none(), "the closing choice is not shown yet");
    assert!(
        at.assumed.is_empty(),
        "no note about a later choice on this frame: {:?}",
        at.assumed
    );
    assert_eq!(at.visual.background.as_deref(), Some("assets/bg.png"));
    assert!(reaches_step(&p, "s", 2, &at, None));
}

#[test]
fn a_jump_back_to_its_own_scene_stops_the_replay_there() {
    // The QA walk's scene: an answer that stays, a line, then the scene again.
    let p = project(
        r#"{"type":"line","id":"l1","text":"First"},
           {"type":"choice","id":"c1","options":[{"label":"Leave","then":{"goto":"other"}},{"label":"Look","then":"continue"}]},
           {"type":"line","id":"l2","text":"Found it"},
           {"type":"jump","id":"j","to":"s"}"#,
    );
    let at = visual_state_at(&p, "s", 3).unwrap();
    assert_eq!(at.scene, "s");
    assert_eq!(at.assumed, ["step 1: took answer 2 to stay in this scene"]);
    assert_eq!(
        at.line.as_ref().map(|line| line.text.as_str()),
        Some("Found it"),
        "the stage stays as the jump finds it"
    );
    assert!(!at.finished);
}

/// The number is the step of this scene the story left it from, not a count in
/// the scene it went to (#8w93cge4).
#[test]
fn the_step_that_left_the_scene_is_named() {
    let p = project(
        r#"{"type":"line","id":"l1","text":"One"},{"type":"line","id":"l2","text":"Two"},
           {"type":"jump","id":"j","to":"other"}"#,
    );
    let at = visual_state_at(&p, "s", 2).unwrap();
    assert_eq!(at.assumed, ["step 2 jumped to scene \"other\""]);
}
