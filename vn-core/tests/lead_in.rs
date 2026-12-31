//! Strip stills carry over the scene that leads in (#9xu2ziyg): a scene opens
//! on the stage its lead-in scenes left, as in play.
use std::collections::BTreeMap;

use vn_core::story::{
    carried_visual, lead_ins_differ, visual_state_at, visual_state_from, Event, LeadIn, Story,
    VisualState,
};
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

// Leaving from the middle of a scene (#wwv3udgy). Each way out is checked
// against a story that is really played up to the same scene.

const DAY: &str = r#"{"type":"background","id":"a1","asset":"assets/images/day.png"},
    {"type":"show","id":"a2","character":"anna","expression":"neutral","position":"center"}"#;
/// What only the scene's end shows, never the step it is left from.
const LATER: &str = r#"{"type":"background","id":"z1","asset":"assets/images/night.png"},
    {"type":"hide","id":"z2","character":"anna"},
    {"type":"show","id":"z3","character":"mira","expression":"neutral","position":"left"},
    {"type":"line","id":"z4","text":"The end of A"}"#;

/// Plays from the start until `scene` opens: `answer` picks at a choice,
/// `view` is opened at zones and `zone` is clicked there.
fn played_into(
    p: &Project,
    scene: &str,
    answer: usize,
    view: Option<&str>,
    zone: usize,
) -> VisualState {
    let mut story = Story::start_at(p, "a").unwrap();
    for _ in 0..50 {
        let event = story.advance();
        if story.state().scene == scene {
            return story.state().visual.clone();
        }
        match event {
            Event::Choice { .. } => story.choose(answer).unwrap(),
            Event::Hotspots { .. } => {
                if let Some(view) = view {
                    story.switch_view(view).unwrap();
                }
                story.choose_hotspot(zone).unwrap();
            }
            _ => {}
        }
    }
    panic!("the story never reached `{scene}`");
}

/// The still of `b`'s first line, opened after `lead_in`, shows the stage the
/// played story has there.
fn assert_as_played(p: &Project, lead_in: &[&str], played: &VisualState) {
    let start = carried_visual(p, lead_in).unwrap();
    let still = visual_state_from(p, "b", 0, start.as_ref()).unwrap().visual;
    assert_eq!(still.background, played.background);
    assert_eq!(
        still.sprites_in_draw_order(),
        played.sprites_in_draw_order()
    );
    assert_eq!(still.camera, played.camera);
}

#[test]
fn a_lead_in_entry_names_the_scene_the_step_and_the_view() {
    let read = |entry| {
        let lead = LeadIn::parse(entry);
        (lead.scene, lead.step, lead.view)
    };
    assert_eq!(read("a"), ("a", None, None));
    assert_eq!(read("a:s1"), ("a", Some("s1"), None));
    assert_eq!(read("a:s1:v2"), ("a", Some("s1"), Some("v2")));
    assert_eq!(read("a:"), ("a", None, None));
}

#[test]
fn a_jump_step_carries_the_stage_it_leaves_from() {
    for when in [
        "",
        r#","when":{"all":[{"variable":"met","op":"eq","value":false}]}"#,
    ] {
        let steps = format!(r#"{DAY},{{"type":"jump","id":"aj","to":"b"{when}}},{LATER}"#);
        let p = project(&[("a", &steps, END), ("b", LINE_B, END)]);
        let played = played_into(&p, "b", 0, None, 0);
        assert_eq!(played.background.as_deref(), Some("assets/images/day.png"));
        assert!(played.sprite("anna").is_some() && played.sprite("mira").is_none());
        assert_as_played(&p, &["a:aj"], &played);
    }
}

#[test]
fn an_answer_carries_the_stage_of_its_choice() {
    let steps = format!(
        r#"{DAY},{{"type":"choice","id":"ac","options":[{{"label":"Wait","then":"continue"}},{{"label":"Go","then":{{"goto":"b"}}}}]}},{LATER}"#
    );
    let p = project(&[("a", &steps, END), ("b", LINE_B, END)]);
    assert_as_played(&p, &["a:ac"], &played_into(&p, "b", 1, None, 0));
}

#[test]
fn an_answer_the_defaults_hide_still_leaves_from_its_choice() {
    // `met` is false by default: the replay alone would pass the choice over.
    let steps = format!(
        r#"{DAY},{{"type":"choice","id":"ac","options":[{{"label":"Go","then":{{"goto":"b"}},"condition":{{"all":[{{"variable":"met","op":"eq","value":true}}]}}}}]}},{LATER}"#
    );
    let p = project(&[("a", &steps, END), ("b", LINE_B, END)]);
    let start = carried_visual(&p, &["a:ac"]).unwrap().unwrap();
    assert_eq!(start.background.as_deref(), Some("assets/images/day.png"));
    assert!(start.sprite("anna").is_some());
}

const ZONE: &str =
    r#"{"id":"go","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":{"goto":"b"}}"#;

#[test]
fn a_zone_carries_the_stage_of_its_step() {
    let steps = format!(r#"{DAY},{{"type":"hotspots","id":"ah","hotspots":[{ZONE}]}},{LATER}"#);
    let p = project(&[("a", &steps, END), ("b", LINE_B, END)]);
    assert_as_played(&p, &["a:ah"], &played_into(&p, "b", 0, None, 0));
}

#[test]
fn a_zone_in_a_view_carries_that_views_background() {
    let steps = format!(
        r#"{DAY},{{"type":"hotspots","id":"ah","views":[
            {{"id":"desk","background":"assets/images/desk.png","hotspots":[{ZONE}]}},
            {{"id":"door","background":"assets/images/door.png","camera":{{"zoom":1.5}},"hotspots":[{ZONE}]}}]}},{LATER}"#
    );
    let p = project(&[("a", &steps, END), ("b", LINE_B, END)]);
    for view in ["desk", "door"] {
        let played = played_into(&p, "b", 0, Some(view), 0);
        assert_eq!(played.background, Some(format!("assets/images/{view}.png")));
        assert_as_played(&p, &[&format!("a:ah:{view}")], &played);
    }
}

#[test]
fn a_chain_of_middles_keeps_carrying() {
    // The shape of the fourth walk: C is entered from the middle of B, which
    // was itself entered from the middle of A.
    let a = format!(r#"{DAY},{{"type":"jump","id":"aj","to":"c"}}"#);
    let c = r#"{"type":"show","id":"c1","character":"mira","expression":"neutral","position":"left"},
        {"type":"jump","id":"cj","to":"b"},
        {"type":"hide","id":"c2","character":"mira"}"#;
    let p = project(&[("a", &a, END), ("b", LINE_B, END), ("c", c, END)]);
    let played = played_into(&p, "b", 0, None, 0);
    assert!(played.sprite("anna").is_some() && played.sprite("mira").is_some());
    assert_as_played(&p, &["a:aj", "c:cj"], &played);
}

#[test]
fn a_lead_in_from_a_step_or_view_that_is_gone_means_the_scenes_end() {
    let zones = format!(r#"{BG_A},{{"type":"hotspots","id":"ah","hotspots":[{ZONE}]}},{LATER}"#);
    let p = project(&[("a", &zones, TO_B), ("b", LINE_B, END)]);
    let end = carried_visual(&p, &["a"]).unwrap();
    assert_eq!(carried_visual(&p, &["a:nope"]).unwrap(), end);
    // A view that is gone: the zones step itself.
    assert_eq!(
        carried_visual(&p, &["a:ah:nope"]).unwrap(),
        carried_visual(&p, &["a:ah"]).unwrap()
    );
    assert_ne!(carried_visual(&p, &["a:ah"]).unwrap(), end);
    assert!(carried_visual(&p, &["nope"]).is_err());
}

#[test]
fn a_scenes_end_is_its_end_even_when_its_first_zone_or_answer_leaves_earlier() {
    // The first zone (or answer) leaves for `c`, the second goes on; the end
    // then leads to `b`, on the stage the scene has by then.
    let away = ZONE.replace(r#""goto":"b""#, r#""goto":"c""#);
    let on = ZONE
        .replace(r#""id":"go""#, r#""id":"on""#)
        .replace(r#"{"goto":"b"}"#, r#""continue""#);
    let zones = format!(r#"{{"type":"hotspots","id":"way","hotspots":[{away},{on}]}}"#);
    let answers = r#"{"type":"choice","id":"way","options":[
        {"label":"Leave","then":{"goto":"c"}},{"label":"Stay","then":"continue"}]}"#;
    for way in [zones.as_str(), answers] {
        let steps = format!("{DAY},{way},{LATER}");
        let p = project(&[("a", &steps, TO_B), ("b", LINE_B, END), ("c", LINE_B, END)]);
        let played = played_into(&p, "b", 1, None, 1);
        assert_eq!(
            played.background.as_deref(),
            Some("assets/images/night.png")
        );
        assert_as_played(&p, &["a"], &played);
        // The way that leaves earlier still carries its own moment.
        let early = carried_visual(&p, &["a:way"]).unwrap().unwrap();
        assert_eq!(early.background.as_deref(), Some("assets/images/day.png"));
    }
}

#[test]
fn ways_in_differ_only_while_their_pictures_do() {
    let a = format!(
        r#"{DAY},{{"type":"jump","id":"aj","to":"b","when":{{"all":[{{"variable":"met","op":"eq","value":true}}]}}}},{LATER}"#
    );
    let own = r#"{"type":"line","id":"b1","text":"In B"},
        {"type":"hide","id":"bh","character":"anna"},
        {"type":"background","id":"b2","asset":"assets/images/own.png"}"#;
    let p = project(&[("a", &a, TO_B), ("b", own, END)]);
    let differ = |step, chains: &[Vec<&str>]| lead_ins_differ(&p, "b", step, chains).unwrap();
    let two = [vec!["a"], vec!["a:aj"]];
    assert!(differ(0, &two));
    assert!(!differ(0, &two[..1]));
    assert!(!differ(0, &[vec!["a"], vec!["a"]]));
    assert!(lead_ins_differ(&p, "b", 0, &[vec!["gone"]]).is_err());
}

#[test]
fn a_way_its_condition_closes_now_still_leaves_from_its_own_step() {
    // The defaults pass the jump and the zones over; the way in is the one
    // taken once the condition holds (`met` set by an answer).
    const MET: &str = r#"{"all":[{"variable":"met","op":"eq","value":true}]}"#;
    const ASK: &str = r#"{"type":"choice","id":"ask","options":[
        {"label":"No","then":"continue"},
        {"label":"Yes","then":"continue","effects":[{"type":"set","variable":"met","value":true}]}]}"#;
    let zone = ZONE.replacen('{', &format!(r#"{{"condition":{MET},"#), 1);
    let steps = [
        format!(r#"{{"type":"jump","id":"way","to":"b","when":{MET}}}"#),
        format!(r#"{{"type":"hotspots","id":"way","hotspots":[{zone}]}}"#),
    ];
    for way in steps {
        let a = format!(
            r#"{DAY},{ASK},{{"type":"set","id":"st","variable":"met","value":false}},{way},{LATER}"#
        );
        let set = r#"{"type":"set","id":"st","variable":"met","value":false},"#;
        let played = project(&[("a", &a.replace(set, ""), END), ("b", LINE_B, END)]);
        let played = played_into(&played, "b", 1, None, 0);
        assert_eq!(played.background.as_deref(), Some("assets/images/day.png"));
        let p = project(&[("a", &a, END), ("b", LINE_B, END)]);
        assert_as_played(&p, &["a:way"], &played);
    }
}

#[test]
fn a_way_behind_an_earlier_jump_leaves_from_its_own_step() {
    let a = format!(
        r#"{DAY},{{"type":"jump","id":"first","to":"c","when":{{"all":[{{"variable":"met","op":"eq","value":false}}]}}}},
        {{"type":"hide","id":"gone","character":"anna"}},{{"type":"jump","id":"way","to":"b"}},{LATER}"#
    );
    let p = project(&[("a", &a, END), ("b", LINE_B, END), ("c", LINE_B, END)]);
    let start = carried_visual(&p, &["a:way"]).unwrap().unwrap();
    assert_eq!(start.background.as_deref(), Some("assets/images/day.png"));
    assert!(start.sprites_in_draw_order().is_empty());
}

#[test]
fn hiding_somebody_who_is_not_there_changes_nothing_and_is_no_problem() {
    // "Remove from the stage" adds such a step: on another way in the
    // character may not have come at all.
    let hide = r#"{"type":"hide","id":"h","character":"anna"},"#;
    let cast = |p: &mut Project| {
        let anna = serde_json::json!({"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/anna.png"}});
        p.characters
            .insert("anna".into(), serde_json::from_value(anna).unwrap());
    };
    let mut without = project(&[("a", LINE_B, END)]);
    let mut with = project(&[("a", &format!("{hide}{LINE_B}"), END)]);
    cast(&mut without);
    cast(&mut with);
    let shown = visual_state_at(&with, "a", 1).unwrap();
    assert_eq!(
        shown.visual,
        visual_state_at(&without, "a", 0).unwrap().visual
    );
    let issues = |p: &Project| vn_core::validate(p, &vn_core::AssetIndex::default()).len();
    assert_eq!(issues(&with), issues(&without));
}
