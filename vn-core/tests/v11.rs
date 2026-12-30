//! Format v11: a `show` step with `keep_layer` leaves a character who is on
//! the stage in their layer; without it they come to the front, as in every
//! older project (#xnci4j2b).

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use vn_core::save::SaveSlot;
use vn_core::story::visual_state_at;
use vn_core::{Event, Project, Step, Story, FORMAT_VERSION};

fn read_project(root: &Path) -> BTreeMap<String, String> {
    let mut files = BTreeMap::from([(
        "project.json".to_string(),
        std::fs::read_to_string(root.join("project.json")).unwrap(),
    )]);
    for dir in ["scenes", "characters"] {
        for entry in std::fs::read_dir(root.join(dir)).unwrap() {
            let path = entry.unwrap().path();
            let rel = format!("{dir}/{}", path.file_name().unwrap().to_string_lossy());
            files.insert(rel, std::fs::read_to_string(path).unwrap());
        }
    }
    files
}

fn fixture() -> BTreeMap<String, String> {
    read_project(&PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/v11-keep-layer"))
}

fn scene(id: &str, steps: &str, exit: &str) -> (String, String) {
    (
        format!("scenes/{id}.json"),
        format!(
            r#"{{"id":"{id}","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{steps}],"exit":{exit}}}"#
        ),
    )
}

/// The fixture's cast with other scenes.
fn project(scenes: impl IntoIterator<Item = (String, String)>) -> Project {
    let mut files = fixture();
    files.remove("scenes/s.json");
    files.extend(scenes);
    Project::from_files(files).unwrap()
}

const END: &str = r#"{"type":"end"}"#;

fn show(id: &str, who: &str, expression: &str, more: &str) -> String {
    format!(
        r#"{{"type":"show","id":"{id}","character":"{who}","expression":"{expression}","position":"center"{more}}}"#
    )
}

const KEEP: &str = r#","keep_layer":true"#;

fn order(story: &Story) -> Vec<String> {
    let shown = story.visual().sprites_in_draw_order();
    shown.iter().map(|(id, _)| id.to_string()).collect()
}

fn to_line(story: &mut Story, words: &str) {
    for _ in 0..100 {
        if matches!(story.advance(), Event::Line { text, .. } if text == words) {
            return;
        }
    }
    panic!("no line {words:?}");
}

#[test]
fn the_v11_fixture_is_canonical_and_round_trips() {
    let files = fixture();
    let project = Project::from_files(files.clone()).unwrap();
    assert_eq!(project.to_files().unwrap(), files);
}

#[test]
fn a_v10_project_gains_no_marker_and_false_is_not_written() {
    let mut files = fixture();
    let version = files.get_mut("project.json").unwrap();
    *version = version.replace("11", "10");
    let steps = files.get_mut("scenes/s.json").unwrap();
    let unmarked = steps.replace(",\n      \"keep_layer\": true", "");
    assert_ne!(*steps, unmarked);
    *steps = unmarked.clone();
    let project = Project::from_files(files.clone()).unwrap();
    assert_eq!(project.meta.format_version, FORMAT_VERSION);
    assert_eq!(project.to_files().unwrap()["scenes/s.json"], unmarked);

    files.insert(
        "scenes/s.json".into(),
        unmarked.replacen(
            "\"position\": \"center\"",
            "\"position\": \"center\",\n      \"keep_layer\": false",
            1,
        ),
    );
    let project = Project::from_files(files).unwrap();
    assert_eq!(project.to_files().unwrap()["scenes/s.json"], unmarked);
}

#[test]
fn a_marked_show_keeps_the_layer_and_an_unmarked_one_comes_to_the_front() {
    let project = Project::from_files(fixture()).unwrap();
    let mut story = Story::new(&project).unwrap();
    to_line(&mut story, "Both are here");
    assert_eq!(order(&story), ["anna", "mira"]);
    to_line(&mut story, "Anna smiles behind Mira");
    assert_eq!(order(&story), ["anna", "mira"]);
    assert_eq!(story.visual().sprite("anna").unwrap().expression, "smile");
    to_line(&mut story, "Anna comes to the front");
    assert_eq!(order(&story), ["mira", "anna"]);
}

#[test]
fn a_marked_move_or_size_change_keeps_the_layer_too() {
    let moved = r#"{"type":"show","id":"a2","character":"anna","expression":"neutral","position":{"x":0.4,"y":0.8},"scale":1.5,"keep_layer":true}"#;
    let steps = [
        show("a1", "anna", "neutral", ""),
        show("m1", "mira", "neutral", ""),
        moved.into(),
    ];
    let project = project([scene("s", &steps.join(","), END)]);
    let mut story = Story::new(&project).unwrap();
    while !matches!(story.advance(), Event::End) {}
    assert_eq!(order(&story), ["anna", "mira"]);
    assert_eq!(story.visual().sprite("anna").unwrap().scale, 1.5);
}

#[test]
fn a_marked_show_of_someone_not_on_the_stage_comes_to_the_front() {
    let steps = [
        show("a1", "anna", "neutral", ""),
        show("m1", "mira", "neutral", ""),
        r#"{"type":"hide","id":"h","character":"anna"}"#.into(),
        show("a2", "anna", "smile", KEEP),
    ];
    let hidden = project([scene("s", &steps.join(","), END)]);
    let mut story = Story::new(&hidden).unwrap();
    while !matches!(story.advance(), Event::End) {}
    assert_eq!(order(&story), ["mira", "anna"]);

    // The step that brought her in was deleted: the marked one is her entrance.
    let steps = [
        show("m1", "mira", "neutral", ""),
        show("a2", "anna", "smile", KEEP),
    ];
    let entrance = project([scene("s", &steps.join(","), END)]);
    let mut story = Story::new(&entrance).unwrap();
    while !matches!(story.advance(), Event::End) {}
    assert_eq!(order(&story), ["mira", "anna"]);
}

#[test]
fn a_character_from_the_scene_before_keeps_the_layer() {
    let first = [
        show("a1", "anna", "neutral", ""),
        show("m1", "mira", "neutral", ""),
    ];
    let next = [
        show("a2", "anna", "smile", KEEP),
        r#"{"type":"line","id":"l","text":"Next"}"#.into(),
    ];
    let project = project([
        scene("s", &first.join(","), r#"{"type":"goto","scene":"next"}"#),
        scene("next", &next.join(","), END),
    ]);
    let mut story = Story::new(&project).unwrap();
    to_line(&mut story, "Next");
    assert_eq!(order(&story), ["anna", "mira"]);
}

#[test]
fn the_event_tells_the_player_whether_the_layer_stays() {
    let project = Project::from_files(fixture()).unwrap();
    let mut story = Story::new(&project).unwrap();
    let mut told = Vec::new();
    loop {
        match story.advance() {
            Event::Show { keep_layer, .. } => told.push(keep_layer),
            Event::End => break,
            _ => {}
        }
    }
    assert_eq!(told, [false, false, true, false]);
}

#[test]
fn save_rollback_and_play_from_here_give_the_same_order() {
    let project = Project::from_files(fixture()).unwrap();
    let mut story = Story::new(&project).unwrap();
    to_line(&mut story, "Anna smiles behind Mira");

    let slot = story.to_save(0);
    let text = serde_json::to_string(&slot).unwrap();
    let mut loaded = Story::from_save(&project, &SaveSlot::from_json(&text).unwrap()).unwrap();
    assert_eq!(order(&loaded), ["anna", "mira"]);
    to_line(&mut loaded, "Anna comes to the front");
    assert_eq!(order(&loaded), ["mira", "anna"]);

    to_line(&mut story, "Anna comes to the front");
    story.rollback().unwrap();
    assert_eq!(order(&story), ["anna", "mira"]);
    assert_eq!(story.visual().sprite("anna").unwrap().expression, "smile");

    let steps = &project.scene("s").unwrap().steps;
    for (words, expected) in [
        ("Anna smiles behind Mira", ["anna", "mira"]),
        ("Anna comes to the front", ["mira", "anna"]),
    ] {
        let index = steps
            .iter()
            .position(|step| matches!(step, Step::Line { text, .. } if text == words))
            .unwrap();
        let at = visual_state_at(&project, "s", index).unwrap();
        let shown = at.visual.sprites_in_draw_order();
        let ids: Vec<&str> = shown.iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, expected, "{words}");
    }
}

/// Lead's check on old projects: opening and saving the examples leaves every
/// scene as it was, and each `show` still brings its character to the front.
#[test]
fn the_examples_keep_their_scenes_and_who_covers_whom() {
    let examples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples");
    let mut checked = 0;
    for name in ["demo", "last-sunbeam", "tutorial/en", "tutorial/ru"] {
        let on_disk = read_project(&examples.join(name));
        let project = Project::from_files(on_disk.clone()).unwrap();
        let saved = project.to_files().unwrap();
        for (path, text) in on_disk
            .iter()
            .filter(|(path, _)| path.starts_with("scenes/"))
        {
            // last-sunbeam is laid out by hand, so its data is compared.
            if name == "last-sunbeam" {
                let read = |text: &str| serde_json::from_str::<serde_json::Value>(text).unwrap();
                assert_eq!(read(&saved[path]), read(text), "{name}/{path}");
            } else {
                assert_eq!(&saved[path], text, "{name}/{path}");
            }
        }
        for (id, scene) in &project.scenes {
            // The rule of every version so far, played by hand.
            let mut expected: Vec<String> = Vec::new();
            let mut story = Story::start_at(&project, id).unwrap();
            let mut seen = BTreeSet::new();
            loop {
                let event = story.advance();
                if story.current_scene() != id {
                    break;
                }
                match event {
                    Event::Show { character, .. } => {
                        expected.retain(|other| *other != character);
                        expected.push(character.clone());
                        seen.insert(character);
                        checked += 1;
                    }
                    Event::Hide { character, .. } => expected.retain(|other| *other != character),
                    Event::Choice { .. } => {
                        if story.choose(0).is_err() {
                            break;
                        }
                    }
                    Event::Hotspots { .. } | Event::End => break,
                    _ => {}
                }
                assert_eq!(order(&story), expected, "{name}/{id}");
            }
            assert!(!scene.steps.iter().any(|step| matches!(
                step,
                Step::Show {
                    keep_layer: true,
                    ..
                }
            )));
        }
    }
    assert!(checked > 10, "the examples show characters: {checked}");
}
