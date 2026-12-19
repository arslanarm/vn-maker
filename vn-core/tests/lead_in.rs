//! Strip stills carry over the scene that leads in (#9xu2ziyg): a scene opens
//! on the stage its lead-in scenes left, as in play.
use std::collections::BTreeMap;

use vn_core::story::{carried_visual, visual_state_at, visual_state_from};
use vn_core::{Project, FORMAT_VERSION};

/// `scenes`: (id, steps, exit) with `a` the start scene.
fn project(scenes: &[(&str, &str, &str)]) -> Project {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        format!(
            r#"{{"format_version":{},"title":"Lead-in","start_scene":"a","variables":[{{"id":"met","kind":"bool","default":false}}]}}"#,
            FORMAT_VERSION
        ),
    );
    for (index, (id, steps, exit)) in scenes.iter().enumerate() {
        files.insert(
            format!("scenes/{id}.json"),
            format!(
                r#"{{"id":"{id}","title":"{id}","graph_pos":{{"x":{index}.0,"y":0.0}},"steps":[{steps}],"exit":{exit}}}"#
            ),
        );
    }
    Project::from_files(files).unwrap()
}

const BG_A: &str = r#"{"type":"background","id":"a1","asset":"assets/images/a.png"},
    {"type":"show","id":"a2","character":"anna","expression":"neutral","position":"center"},
    {"type":"camera","id":"a3","zoom":2.0},
    {"type":"line","id":"a4","text":"In A"}"#;
const TO_B: &str = r#"{"type":"goto","scene":"b"}"#;
const TO_C: &str = r#"{"type":"goto","scene":"c"}"#;
const END: &str = r#"{"type":"end"}"#;
const LINE_B: &str = r#"{"type":"line","id":"b1","text":"In B"}"#;

#[test]
fn a_scene_without_its_own_background_opens_on_the_lead_in_scenes_stage() {
    let p = project(&[("a", BG_A, TO_B), ("b", LINE_B, END)]);
    let start = carried_visual(&p, &["a"])
        .unwrap()
        .expect("a stage to carry");
    assert_eq!(start.background.as_deref(), Some("assets/images/a.png"));
    assert!(start.sprite("anna").is_some());
    // A scene change resets the camera and leaves no line, as a jump does.
    assert_eq!(start.camera, Default::default());
    assert!(start.current_line.is_none());

    let at = visual_state_from(&p, "b", 0, Some(&start)).unwrap();
    assert_eq!(at.visual.background.as_deref(), Some("assets/images/a.png"));
    assert!(at.visual.sprite("anna").is_some());
    assert_eq!(
        at.line.as_ref().map(|line| line.text.as_str()),
        Some("In B")
    );

    // Without the lead-in the scene opens on a clean stage, as before.
    let alone = visual_state_at(&p, "b", 0).unwrap();
    assert_eq!(alone.visual.background, None);
    assert!(alone.visual.sprites_in_draw_order().is_empty());
}

#[test]
fn a_scene_that_sets_its_own_background_and_hides_a_character_keeps_its_still() {
    let own = r#"{"type":"background","id":"b0","asset":"assets/images/b.png"},
        {"type":"hide","id":"bh","character":"anna"},
        {"type":"line","id":"b1","text":"In B"}"#;
    let p = project(&[("a", BG_A, TO_B), ("b", own, END)]);
    let start = carried_visual(&p, &["a"]).unwrap();
    let carried = visual_state_from(&p, "b", 2, start.as_ref()).unwrap();
    let alone = visual_state_at(&p, "b", 2).unwrap();
    assert_eq!(
        carried.visual.background.as_deref(),
        Some("assets/images/b.png")
    );
    assert_eq!(carried.visual.background, alone.visual.background);
    assert_eq!(
        carried.visual.sprites_in_draw_order(),
        alone.visual.sprites_in_draw_order()
    );
}

#[test]
fn a_chain_carries_through_a_scene_that_sets_nothing() {
    let p = project(&[
        ("a", BG_A, TO_B),
        ("b", LINE_B, TO_C),
        ("c", r#"{"type":"line","id":"c1","text":"In C"}"#, END),
    ]);
    let start = carried_visual(&p, &["a", "b"]).unwrap();
    let at = visual_state_from(&p, "c", 0, start.as_ref()).unwrap();
    assert_eq!(at.visual.background.as_deref(), Some("assets/images/a.png"));
    assert!(at.visual.sprite("anna").is_some());
    assert_eq!(carried_visual(&p, &[]).unwrap(), None);
}

#[test]
fn a_branching_lead_in_scene_ends_the_way_its_end_still_does() {
    // A's choice: the first answer goes on in A and sets the night background;
    // the second would leave. Its settled end is the path its end still shows.
    let branching = r#"{"type":"background","id":"a1","asset":"assets/images/day.png"},
        {"type":"choice","id":"ac","options":[{"label":"Wait","then":"continue"},{"label":"Leave","then":{"goto":"b"}}]},
        {"type":"background","id":"a2","asset":"assets/images/night.png"},
        {"type":"jump","id":"aj","to":"b","when":{"all":[{"variable":"met","op":"eq","value":true}]}},
        {"type":"line","id":"a3","text":"Late"}"#;
    let p = project(&[("a", branching, TO_B), ("b", LINE_B, END)]);
    let end_of_a = visual_state_at(&p, "a", 5).unwrap();
    let start = carried_visual(&p, &["a"]).unwrap().unwrap();
    assert_eq!(start.background, end_of_a.visual.background);
    assert_eq!(start.background.as_deref(), Some("assets/images/night.png"));
}

#[test]
fn the_held_jump_is_an_explicit_flag_and_the_project_is_untouched() {
    // An unconditional jump before the selected line: the second replay stays
    // in the scene without rewriting the jump's condition.
    let steps = r#"{"type":"background","id":"a1","asset":"assets/images/a.png"},
        {"type":"jump","id":"aj","to":"b"},
        {"type":"line","id":"a2","text":"After the jump"}"#;
    let p = project(&[("a", steps, END), ("b", LINE_B, END)]);
    let before = p.clone();
    let at = visual_state_at(&p, "a", 2).unwrap();
    assert_eq!(at.scene, "a");
    assert_eq!(
        at.line.as_ref().map(|line| line.text.as_str()),
        Some("After the jump")
    );
    assert_eq!(
        at.assumed.first().map(String::as_str),
        Some("stayed in this scene: no jump before the selected step was taken")
    );
    assert_eq!(p, before);
    // A replay with a carried stage holds the jump the same way.
    let start = carried_visual(&p, &["b"]).unwrap();
    let carried = visual_state_from(&p, "a", 2, start.as_ref()).unwrap();
    assert_eq!(carried.scene, "a");
}
