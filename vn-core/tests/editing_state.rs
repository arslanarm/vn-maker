//! The editor's editing frame (#chg7frkn): a selected choice shows every answer
//! in its own place and says which ones the player would not see there.

use vn_core::story::{editing_state_from, visual_state_from, StateAt};
use vn_core::Project;

fn needs_key(mut option: serde_json::Value) -> serde_json::Value {
    option["condition"] =
        serde_json::json!({"all": [{"variable": "key", "op": "eq", "value": true}]});
    option
}

/// A line, an optional "found the key" step, a choice, a line; the scene ends
/// with a choice. `hidden`: which of the two answers of each choice need the key.
fn project(found: bool, hidden: [bool; 2]) -> Project {
    let mark = |at: usize, option: serde_json::Value| {
        if hidden[at] {
            needs_key(option)
        } else {
            option
        }
    };
    let mut steps = vec![serde_json::json!({"type": "background", "id": "b", "asset": "a.png"})];
    steps.push(if found {
        serde_json::json!({"type": "set", "id": "k", "variable": "key", "value": true})
    } else {
        serde_json::json!({"type": "line", "id": "k", "text": "Hi"})
    });
    steps.push(serde_json::json!({"type": "choice", "id": "c", "options": [
        mark(0, serde_json::json!({"label": "A", "then": "continue"})),
        mark(1, serde_json::json!({"label": "B", "then": "continue"}))]}));
    steps.push(serde_json::json!({"type": "background", "id": "after", "asset": "z.png"}));
    steps.push(serde_json::json!({"type": "line", "id": "l", "text": "Bye"}));
    serde_json::from_value(serde_json::json!({
        "meta": {"format_version": 10, "title": "T", "start_scene": "s",
            "variables": [{"id": "key", "name": "Key", "kind": "bool", "default": false}]},
        "characters": {},
        "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0},
            "steps": steps,
            "exit": {"type": "choice", "options": [
                mark(0, serde_json::json!({"text": "X", "target": "s"})),
                mark(1, serde_json::json!({"text": "Y", "target": "s"}))]}}}
    }))
    .unwrap()
}

const STEP: usize = 2;
const EXIT: usize = 5;

fn texts(at: &StateAt) -> Vec<&str> {
    at.choice
        .iter()
        .flatten()
        .map(|option| option.text.as_str())
        .collect()
}

#[test]
fn a_hidden_first_answer_stays_in_its_place() {
    let project = project(false, [true, false]);
    for (step, all, seen) in [(STEP, ["A", "B"], "B"), (EXIT, ["X", "Y"], "Y")] {
        let editing = editing_state_from(&project, "s", step, None).unwrap();
        assert_eq!(texts(&editing), all);
        assert_eq!(editing.choice_options, [0, 1]);
        assert_eq!(editing.hidden_options, [0]);

        let game = visual_state_from(&project, "s", step, None).unwrap();
        assert_eq!(texts(&game), [seen], "the game still hides it");
        assert_eq!(game.choice_options, [1]);
        assert!(game.hidden_options.is_empty());
        assert_eq!(editing.visual, game.visual);
    }
}

#[test]
fn with_every_answer_hidden_all_are_shown_on_the_choice_s_own_stage() {
    let project = project(false, [true, true]);
    for (step, all) in [(STEP, ["A", "B"]), (EXIT, ["X", "Y"])] {
        let editing = editing_state_from(&project, "s", step, None).unwrap();
        assert_eq!(texts(&editing), all);
        assert_eq!(editing.hidden_options, [0, 1]);
        assert!(!editing.finished);
        let shown = if step == STEP { "a.png" } else { "z.png" };
        assert_eq!(editing.visual.background.as_deref(), Some(shown));
    }
}

#[test]
fn a_condition_met_by_the_steps_before_hides_nothing() {
    let project = project(true, [true, false]);
    let editing = editing_state_from(&project, "s", STEP, None).unwrap();
    assert!(editing.hidden_options.is_empty());
    assert_eq!(
        editing,
        visual_state_from(&project, "s", STEP, None).unwrap()
    );
}

#[test]
fn other_moments_are_the_same_as_in_the_game() {
    let project = project(false, [true, false]);
    for step in [0, 1, 3, 4] {
        assert_eq!(
            editing_state_from(&project, "s", step, None).unwrap(),
            visual_state_from(&project, "s", step, None).unwrap(),
            "step {step}"
        );
    }
}
