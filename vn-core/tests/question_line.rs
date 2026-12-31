//! The line a choice answers (`choices.keep_last_line`, #6urume4n).
use serde_json::{json, Value};
use vn_core::save::SaveSlot;
use vn_core::story::{Event, Story};
use vn_core::Project;

fn line(id: &str, text: &str) -> Value {
    json!({"type": "line", "id": id, "speaker": "anna", "text": text})
}

fn choice(id: &str) -> Value {
    json!({"type": "choice", "id": id, "options": [
        {"label": "Stay", "then": "continue"},
        {"label": "Go", "then": {"goto": "next"}}]})
}

fn project(steps: Value, exit: Value) -> Project {
    serde_json::from_value(json!({
        "meta": {"format_version": 11, "title": "T", "start_scene": "a",
            "variables": [{"id": "met", "kind": "bool", "default": false}]},
        "characters": {"anna": {"id": "anna", "display_name": "Anna", "name_color": "#ff8899",
            "expressions": {"neutral": "assets/images/anna.png"}}},
        "scenes": {
            "a": {"id": "a", "title": "A", "graph_pos": {"x": 0, "y": 0}, "steps": steps, "exit": exit},
            "next": {"id": "next", "title": "N", "graph_pos": {"x": 0, "y": 0},
                "steps": [choice("first")], "exit": {"type": "end"}}
        }
    }))
    .unwrap()
}

/// Runs to the next choice, taking nothing on the way.
fn to_choice(story: &mut Story) {
    for _ in 0..50 {
        match story.advance() {
            Event::Choice { .. } => return,
            Event::End => panic!("no choice"),
            _ => {}
        }
    }
    panic!("no choice in 50 events");
}

fn text(story: &Story) -> Option<String> {
    story.question_line().map(|line| line.text)
}

#[test]
fn the_line_right_before_the_choice_is_its_question() {
    let project = project(
        json!([line("l0", "Hi."), line("l1", "Stay?"), choice("c")]),
        json!({"type": "end"}),
    );
    let mut story = Story::new(&project).unwrap();
    assert_eq!(text(&story), None, "no choice yet");
    to_choice(&mut story);
    let question = story.question_line().unwrap();
    assert_eq!(question.text, "Stay?");
    assert_eq!(question.speaker_name.as_deref(), Some("Anna"));
    assert_eq!(question.name_color.as_deref(), Some("#ff8899"));
    // Answered, the question goes.
    story.choose(0).unwrap();
    assert_eq!(text(&story), None);
}

#[test]
fn silent_steps_in_between_keep_it_and_the_scenes_last_choice_has_it_too() {
    let silent = json!([
        line("l1", "Stay?"),
        {"type": "background", "id": "bg", "asset": "assets/images/bg.png"},
        {"type": "show", "id": "s", "character": "anna", "expression": "neutral", "position": "left"},
        {"type": "music", "id": "m", "asset": null},
        {"type": "set", "id": "v", "variable": "met", "value": true},
        {"type": "camera", "id": "cam", "zoom": 1.2},
        {"type": "hide", "id": "h", "character": "anna"}
    ]);
    let ending = json!({"type": "choice", "options": [{"text": "Go", "target": "next"}]});
    let ends = project(silent.clone(), ending);
    let mut story = Story::new(&ends).unwrap();
    to_choice(&mut story);
    assert_eq!(text(&story).as_deref(), Some("Stay?"));

    let mut steps = silent.as_array().unwrap().clone();
    steps.push(choice("c"));
    let inside = project(json!(steps), json!({"type": "end"}));
    let mut story = Story::new(&inside).unwrap();
    to_choice(&mut story);
    assert_eq!(text(&story).as_deref(), Some("Stay?"));
}

#[test]
fn a_choice_without_a_line_of_its_own_has_no_question() {
    // First in its scene, after a jump from a scene with lines.
    let two = project(
        json!([line("l1", "Stay?"), choice("c"), choice("again")]),
        json!({"type": "end"}),
    );
    let mut story = Story::new(&two).unwrap();
    to_choice(&mut story);
    story.choose(1).unwrap();
    to_choice(&mut story);
    assert_eq!(story.current_scene(), "next");
    assert_eq!(text(&story), None);
    // Right after another choice.
    let mut story = Story::new(&two).unwrap();
    to_choice(&mut story);
    story.choose(0).unwrap();
    to_choice(&mut story);
    assert_eq!(text(&story), None);
    // Asked by a caption, which stands where the answers do.
    let caption = project(
        json!([line("l0", "Hi."),
            {"type": "line", "id": "l1", "text": "Stay?", "presentation": "caption"},
            choice("c")]),
        json!({"type": "end"}),
    );
    let mut story = Story::new(&caption).unwrap();
    to_choice(&mut story);
    assert_eq!(text(&story), None);
}

#[test]
fn rollback_and_a_save_made_at_the_choice_have_it() {
    let project = project(
        json!([
            line("l1", "Stay?"),
            choice("c"),
            line("l2", "Fine."),
            choice("d")
        ]),
        json!({"type": "end"}),
    );
    let mut story = Story::new(&project).unwrap();
    to_choice(&mut story);
    let saved = story.to_save(1).to_json().unwrap();
    let loaded = Story::from_save(&project, &SaveSlot::from_json(&saved).unwrap()).unwrap();
    assert_eq!(text(&loaded).as_deref(), Some("Stay?"));

    story.choose(0).unwrap();
    to_choice(&mut story);
    assert_eq!(text(&story).as_deref(), Some("Fine."));
    assert!(matches!(story.rollback(), Some(Event::Line { .. })));
    assert_eq!(text(&story), None, "back on a line, nothing is asked");
    assert!(matches!(story.rollback(), Some(Event::Choice { .. })));
    assert_eq!(text(&story).as_deref(), Some("Stay?"));
}

#[test]
fn a_save_whose_backlog_has_no_line_is_no_error() {
    let project = project(
        json!([line("l1", "Stay?"), choice("c")]),
        json!({"type": "end"}),
    );
    let mut story = Story::new(&project).unwrap();
    to_choice(&mut story);
    let mut saved: Value = serde_json::from_str(&story.to_save(1).to_json().unwrap()).unwrap();
    saved["story_state"]["backlog"] = json!([]);
    let slot = SaveSlot::from_json(&saved.to_string()).unwrap();
    let loaded = Story::from_save(&project, &slot).unwrap();
    assert!(loaded.awaiting_choice());
    assert_eq!(text(&loaded), None);
}
