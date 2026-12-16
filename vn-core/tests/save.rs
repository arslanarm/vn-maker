//! Save slot / persistent data tests: versioned JSON round-trips, migrations,
//! and the project-change fallback policy when loading.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::{
    BacklogLine, Event, LineKey, Persistent, Project, SaveError, SaveSlot, Settings, Story, Value,
};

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

fn story_at_first_line(project: &Project) -> Story<'_> {
    let mut story = Story::new(project).unwrap();
    for _ in 0..100 {
        if matches!(story.advance(), Event::Line { .. }) {
            return story;
        }
    }
    panic!("no line");
}

fn story_at_choice(project: &Project) -> Story<'_> {
    let mut story = Story::new(project).unwrap();
    for _ in 0..100 {
        if matches!(story.advance(), Event::Choice { .. }) {
            return story;
        }
    }
    panic!("no choice");
}

#[test]
fn v3_save_fixture_is_migrated_to_v4_and_round_trips() {
    let text = include_str!("fixtures/save-v3.json");
    let slot = SaveSlot::from_json(text).unwrap();
    assert_eq!(slot.format_version, 4);
    let canonical = slot.to_json().unwrap();
    assert!(canonical.starts_with("{\n  \"format_version\": 4,"));
    assert_eq!(SaveSlot::from_json(&canonical).unwrap(), slot);

    // The migrated fixture also loads against the current demo project with
    // its sprites, placement, scale and draw order intact.
    let project = demo_project();
    let resumed = Story::from_save(&project, &slot).unwrap();
    let sprites: Vec<_> = resumed
        .visual()
        .sprites_in_draw_order()
        .into_iter()
        .collect();
    let ids: Vec<&str> = sprites.iter().map(|(id, _)| *id).collect();
    assert_eq!(ids, ["mira", "anna"]);
    for (_, sprite) in sprites {
        assert_eq!(sprite.scale, 1.0);
        assert!(matches!(sprite.position, vn_core::Position::Free { .. }));
    }
}

#[test]
fn v3_unknown_preset_falls_back_explicitly_to_center() {
    let text = include_str!("fixtures/save-v3.json")
        .replace("\"position\": \"left\"", "\"position\": \"diagonal\"");
    let slot = SaveSlot::from_json(&text).unwrap();
    assert_eq!(slot.format_version, 4);
    let sprites = slot.story_state.visual.sprites_in_draw_order();
    let (_, sprite) = sprites.iter().find(|(id, _)| *id == "anna").unwrap();
    assert_eq!(
        sprite.position.point(),
        (0.5, vn_core::model::DEFAULT_SPRITE_Y)
    );
    assert_eq!(sprite.position, vn_core::Position::Free { x: 0.5 });
    assert_eq!(sprite.scale, 1.0);
}

#[test]
fn save_json_round_trip_is_byte_identical() {
    let project = demo_project();
    let story = story_at_first_line(&project);
    let slot = story.to_save(1_700_000_000);

    assert_eq!(slot.scene_title, "Rooftop");
    assert_eq!(slot.line_preview.as_deref(), Some("Nice view, isn't it?"));
    assert_eq!(slot.timestamp, 1_700_000_000);

    let json = slot.to_json().unwrap();
    let back = SaveSlot::from_json(&json).unwrap();
    assert_eq!(back, slot);
    assert_eq!(back.to_json().unwrap(), json);
}

#[test]
fn from_save_restores_position_screen_and_continues() {
    let project = demo_project();
    let story = story_at_first_line(&project);
    let slot = story.to_save(0);

    let mut resumed = Story::from_save(&project, &slot).unwrap();
    assert_eq!(resumed.state(), &slot.story_state);
    assert_eq!(resumed.current_scene(), "rooftop");
    assert_eq!(
        resumed.visual().current_line.as_ref().unwrap().text,
        "Nice view, isn't it?"
    );

    // Continues with the next line (the Unicode one), not from the start.
    assert!(matches!(
        resumed.advance(),
        Event::Line { ref text, .. } if text.starts_with("Привет!") && text.contains("你好，世界")
    ));
}

#[test]
fn missing_scene_is_a_clear_error() {
    let project = demo_project();
    let mut slot = story_at_first_line(&project).to_save(0);
    slot.story_state.scene = "deleted".into();

    assert_eq!(
        Story::from_save(&project, &slot).unwrap_err(),
        SaveError::SceneMissing {
            scene: "deleted".into()
        }
    );
}

#[test]
fn step_past_shrunk_scene_falls_back_to_scene_start() {
    let project = demo_project();
    let mut slot = story_at_choice(&project).to_save(0);
    slot.story_state.step = 999;

    let resumed = Story::from_save(&project, &slot).unwrap();
    assert_eq!(resumed.state().step, 0);
    assert_eq!(resumed.current_scene(), "rooftop");
    assert!(resumed.state().pending.is_none());
    assert!(resumed.visual().current_line.is_none());
}

#[test]
fn stale_current_line_is_cleared() {
    let project = demo_project();
    let mut slot = story_at_first_line(&project).to_save(0);
    if let Some(line) = slot.story_state.visual.current_line.as_mut() {
        line.text = "text that is no longer in the project".into();
    }

    let resumed = Story::from_save(&project, &slot).unwrap();
    assert!(resumed.visual().current_line.is_none());
}

#[test]
fn pending_options_are_reconciled_with_the_project() {
    let project = demo_project();

    // A valid option plus one that index no longer exists.
    let mut slot = story_at_choice(&project).to_save(0);
    slot.story_state.pending.as_mut().unwrap().options = vec![0, 99];
    let resumed = Story::from_save(&project, &slot).unwrap();
    assert_eq!(resumed.state().pending.as_ref().unwrap().options, vec![0]);

    // No valid options left: the pending choice is dropped and the exit is
    // re-evaluated on the next advance.
    let mut slot = story_at_choice(&project).to_save(0);
    slot.story_state.pending.as_mut().unwrap().options = vec![99];
    let mut resumed = Story::from_save(&project, &slot).unwrap();
    assert!(resumed.state().pending.is_none());
    assert!(matches!(resumed.advance(), Event::Choice { options } if options.len() == 2));
}

#[test]
fn new_variables_get_their_defaults_on_load() {
    let project = demo_project();
    let mut slot = story_at_first_line(&project).to_save(0);
    slot.story_state.variables.remove("met_anna");

    let resumed = Story::from_save(&project, &slot).unwrap();
    assert_eq!(resumed.variable("met_anna"), Some(&Value::Bool(false)));
}

#[test]
fn backlog_is_capped_on_load() {
    let project = demo_project();
    let mut slot = story_at_first_line(&project).to_save(0);
    for i in 0..250 {
        slot.story_state.backlog.push(BacklogLine {
            speaker: None,
            speaker_name: None,
            name_color: None,
            text: format!("old {i}"),
            key: LineKey::new("old", i),
            presentation: Default::default(),
            caption_style: None,
        });
    }

    let resumed = Story::from_save(&project, &slot).unwrap();
    assert_eq!(resumed.backlog().len(), 200);
    assert_eq!(resumed.backlog().last().unwrap().text, "old 249");
}

#[test]
fn newer_versions_are_refused() {
    let project = demo_project();
    let mut slot = story_at_first_line(&project).to_save(0);
    slot.format_version = 99;
    assert_eq!(
        Story::from_save(&project, &slot).unwrap_err(),
        SaveError::UnsupportedVersion {
            found: 99,
            supported: 4
        }
    );

    let json = r#"{"format_version":5,"story_state":{},"timestamp":0}"#;
    assert!(matches!(
        SaveSlot::from_json(json).unwrap_err(),
        SaveError::UnsupportedVersion {
            found: 5,
            supported: 4
        }
    ));
}

#[test]
fn v0_save_is_migrated() {
    let project = demo_project();
    let slot = story_at_first_line(&project).to_save(42);

    // Pretend an old save: `state` instead of `story_state`, no version/metadata.
    let mut value = serde_json::to_value(&slot).unwrap();
    let object = value.as_object_mut().unwrap();
    object.remove("format_version");
    let state = object.remove("story_state").unwrap();
    object.insert("state".into(), state);
    object.remove("scene_title");
    object.remove("line_preview");
    object.remove("thumbnail");
    let text = serde_json::to_string(&value).unwrap();

    let loaded = SaveSlot::from_json(&text).unwrap();
    assert_eq!(loaded.format_version, 4);
    // Placement is normalized to the v8 point form; everything else matches.
    let slots_sprites = slot.story_state.visual.sprites_in_draw_order();
    let loaded_sprites = loaded.story_state.visual.sprites_in_draw_order();
    assert_eq!(slots_sprites.len(), loaded_sprites.len());
    for ((id_a, a), (id_b, b)) in slots_sprites.iter().zip(loaded_sprites.iter()) {
        assert_eq!(id_a, id_b);
        assert_eq!(a.expression, b.expression);
        assert_eq!(a.asset, b.asset);
        assert_eq!(a.position.point(), b.position.point());
        assert_eq!(a.scale, b.scale);
    }
    assert_eq!(loaded.scene_title, "");
    assert_eq!(loaded.line_preview, None);
    assert_eq!(loaded.timestamp, 42);
    // And it still loads into a story.
    assert!(Story::from_save(&project, &loaded).is_ok());
}

#[test]
fn settings_have_defaults() {
    let settings = vn_core::Settings::default();
    assert_eq!(settings.text_speed, 40.0);
    assert!(!settings.auto_advance);
    assert_eq!(settings.auto_delay, 2.0);
    assert!(!settings.skip_unread, "skip-read-text defaults to off");
    assert_eq!(settings.music_volume, 0.8);
    assert_eq!(settings.sound_volume, 0.8);
}

#[test]
fn persistent_round_trips_and_tracks_seen_lines() {
    let mut persistent = Persistent::default();
    let key = LineKey::new("rooftop", 3);
    assert!(!persistent.is_seen(&key));
    persistent.mark_seen(key.clone());
    assert!(persistent.is_seen(&key));

    let json = persistent.to_json().unwrap();
    let back = Persistent::from_json(&json).unwrap();
    assert_eq!(back, persistent);
    assert_eq!(back.to_json().unwrap(), json);
}

#[test]
fn v0_persistent_is_migrated() {
    let v0 = r#"{
        "seen": [{"scene": "s", "step": 1}],
        "settings": {
            "text_speed": 30.0,
            "auto_advance": true,
            "auto_delay": 1.5,
            "music_volume": 0.5,
            "sound_volume": 0.6
        }
    }"#;

    let persistent = Persistent::from_json(v0).unwrap();
    assert_eq!(persistent.format_version, 2);
    assert_eq!(persistent.settings.master_volume, 1.0);
    assert_eq!(persistent.settings.voice_volume, 1.0);
    assert!(!persistent.settings.mute_all);
    assert_eq!(persistent.settings.text_scale, 1.0);
    assert!(persistent.achievements.is_empty());
    assert!(persistent.seen_lines.contains(&LineKey::new("s", 1)));
    assert_eq!(persistent.settings.text_speed, 30.0);
    assert!(
        !persistent.settings.skip_unread,
        "missing field uses default"
    );
}

#[test]
fn saved_state_carries_resolved_drawing_data() {
    let project = demo_project();
    let story = story_at_first_line(&project);
    let slot = story.to_save(0);

    let sprite = slot.story_state.visual.sprite("anna").unwrap();
    assert_eq!(
        sprite.asset.as_deref(),
        Some("assets/images/anna_neutral.png")
    );

    let line = slot.story_state.visual.current_line.as_ref().unwrap();
    assert_eq!(line.speaker_name.as_deref(), Some("Анна"));
    assert_eq!(line.name_color.as_deref(), Some("#ff88aa"));
    let backlog_line = slot.story_state.backlog.last().unwrap();
    assert_eq!(backlog_line.speaker_name.as_deref(), Some("Анна"));
    assert_eq!(backlog_line.name_color.as_deref(), Some("#ff88aa"));
}

#[test]
fn old_saves_get_resolved_data_backfilled_on_load() {
    let project = demo_project();
    let mut slot = story_at_first_line(&project).to_save(0);

    // Pretend a save from before resolved data was stored.
    slot.story_state.visual.set_sprite_asset("anna", None);
    for line in &mut slot.story_state.backlog {
        line.speaker_name = None;
        line.name_color = None;
    }
    if let Some(line) = slot.story_state.visual.current_line.as_mut() {
        line.speaker_name = None;
        line.name_color = None;
    }

    let resumed = Story::from_save(&project, &slot).unwrap();
    assert_eq!(
        resumed.visual().sprite("anna").unwrap().asset.as_deref(),
        Some("assets/images/anna_neutral.png")
    );
    assert_eq!(
        resumed
            .visual()
            .current_line
            .as_ref()
            .unwrap()
            .speaker_name
            .as_deref(),
        Some("Анна")
    );
    assert_eq!(
        resumed.backlog().last().unwrap().name_color.as_deref(),
        Some("#ff88aa")
    );
}

#[test]
fn renamed_assets_and_speakers_are_reresolved_on_load() {
    let project = demo_project();
    let slot = {
        let story = story_at_first_line(&project);
        story.to_save(0)
    };

    // The artist changed the expression image and the character between save and load.
    let mut project = project;
    let anna = project.characters.get_mut("anna").unwrap();
    anna.expressions
        .insert("neutral".into(), "assets/images/anna_v2.png".into());
    anna.display_name = "Anne".into();
    anna.name_color = Some("#123456".into());

    let resumed = Story::from_save(&project, &slot).unwrap();
    assert_eq!(
        resumed.visual().sprite("anna").unwrap().asset.as_deref(),
        Some("assets/images/anna_v2.png")
    );
    let line = resumed.visual().current_line.as_ref().unwrap();
    assert_eq!(line.speaker_name.as_deref(), Some("Anne"));
    assert_eq!(line.name_color.as_deref(), Some("#123456"));
    assert_eq!(
        resumed.backlog().last().unwrap().speaker_name.as_deref(),
        Some("Anne")
    );
}

#[test]
fn save_without_resolved_fields_still_loads() {
    let project = demo_project();
    let slot = {
        let story = story_at_first_line(&project);
        story.to_save(0)
    };

    // Simulate an older v1 save written before the resolved fields existed.
    let mut value = serde_json::to_value(&slot).unwrap();
    let state = value.get_mut("story_state").unwrap();
    let visual = state.get_mut("visual").unwrap();
    if let Some(sprites) = visual.get_mut("sprites").and_then(|v| v.as_object_mut()) {
        for sprite in sprites.values_mut() {
            sprite.as_object_mut().unwrap().remove("asset");
        }
    }
    if let Some(line) = visual
        .get_mut("current_line")
        .and_then(|v| v.as_object_mut())
    {
        line.remove("speaker_name");
        line.remove("name_color");
    }
    if let Some(backlog) = state.get_mut("backlog").and_then(|v| v.as_array_mut()) {
        for line in backlog {
            let object = line.as_object_mut().unwrap();
            object.remove("speaker_name");
            object.remove("name_color");
        }
    }
    let text = serde_json::to_string(&value).unwrap();

    let loaded = SaveSlot::from_json(&text).unwrap();
    let resumed = Story::from_save(&project, &loaded).unwrap();
    assert_eq!(
        resumed.visual().sprite("anna").unwrap().asset.as_deref(),
        Some("assets/images/anna_neutral.png")
    );
    assert_eq!(
        resumed
            .visual()
            .current_line
            .as_ref()
            .unwrap()
            .speaker_name
            .as_deref(),
        Some("Анна")
    );
}

#[test]
fn settings_are_sanitised() {
    let bad = Settings {
        text_speed: 0.0,
        auto_advance: true,
        auto_delay: -3.0,
        skip_unread: true,
        music_volume: 5.0,
        sound_volume: f32::NAN,
        reduce_motion: true,
        ..Default::default()
    };
    let safe = bad.sanitized();
    assert_eq!(safe.text_speed, Settings::TEXT_SPEED_MIN);
    assert_eq!(safe.auto_delay, 0.0);
    assert!(safe.auto_advance && safe.skip_unread);
    assert_eq!(safe.music_volume, 1.0);
    assert_eq!(safe.sound_volume, Settings::default().sound_volume);
    assert!(safe.reduce_motion);

    // Parsing user-editable JSON applies the same clamping.
    let json = r#"{
        "format_version": 1,
        "seen_lines": [],
        "settings": {
            "text_speed": 0.0, "auto_advance": false, "auto_delay": -1.0,
            "skip_unread": false, "music_volume": 9.0, "sound_volume": -2.0
        }
    }"#;
    let persistent = Persistent::from_json(json).unwrap();
    assert_eq!(persistent.settings.text_speed, Settings::TEXT_SPEED_MIN);
    assert_eq!(persistent.settings.auto_delay, 0.0);
    assert_eq!(persistent.settings.music_volume, 1.0);
    assert_eq!(persistent.settings.sound_volume, 0.0);
}

#[test]
fn save_resume_preserves_sprite_draw_order() {
    let project = demo_project();
    let mut story = story_at_choice(&project);
    story.choose(0).unwrap(); // talk: Mira shown first, Anna second (overlapping)

    for _ in 0..10 {
        let visual = story.visual();
        if visual.sprite_count() == 2
            && visual
                .sprites_in_draw_order()
                .last()
                .is_some_and(|(id, _)| *id == "anna")
        {
            break;
        }
        story.advance();
    }
    let story_ids: Vec<String> = story
        .state()
        .visual
        .sprites_in_draw_order()
        .iter()
        .map(|(id, _)| id.to_string())
        .collect();
    assert_eq!(story_ids, ["mira", "anna"]);

    let slot = story.to_save(0);
    let slot_ids: Vec<String> = slot
        .story_state
        .visual
        .sprites_in_draw_order()
        .iter()
        .map(|(id, _)| id.to_string())
        .collect();
    assert_eq!(slot_ids, ["mira", "anna"]);

    let resumed = Story::from_save(&project, &slot).unwrap();
    let ids: Vec<String> = resumed
        .visual()
        .sprites_in_draw_order()
        .iter()
        .map(|(id, _)| id.to_string())
        .collect();
    assert_eq!(ids, ["mira", "anna"], "Anna stays on top after Load");
}

#[test]
fn old_save_without_draw_order_falls_back_to_id_order() {
    let project = demo_project();
    let mut story = story_at_choice(&project);
    story.choose(0).unwrap();
    for _ in 0..10 {
        let visual = story.visual();
        if visual.sprite_count() == 2
            && visual
                .sprites_in_draw_order()
                .last()
                .is_some_and(|(id, _)| *id == "anna")
        {
            break;
        }
        story.advance();
    }

    // Simulate a save written before the draw-order field existed.
    let slot = story.to_save(0);
    let mut value = serde_json::to_value(&slot).unwrap();
    value["story_state"]["visual"]
        .as_object_mut()
        .unwrap()
        .remove("sprite_order");
    let text = serde_json::to_string(&value).unwrap();
    let loaded = SaveSlot::from_json(&text).unwrap();
    let raw_ids: Vec<String> = loaded
        .story_state
        .visual
        .sprites_in_draw_order()
        .iter()
        .map(|(id, _)| id.to_string())
        .collect();
    assert_eq!(
        raw_ids,
        ["anna", "mira"],
        "missing order falls back to id order"
    );

    let resumed = Story::from_save(&project, &loaded).unwrap();
    let ids: Vec<String> = resumed
        .visual()
        .sprites_in_draw_order()
        .iter()
        .map(|(id, _)| id.to_string())
        .collect();
    assert_eq!(ids, ["anna", "mira"], "fallback is id order");
}

#[test]
fn v1_save_maps_step_index_to_stable_id() {
    let project = demo_project();
    let mut slot = story_at_first_line(&project).to_save(0);
    // Simulate a v1 save: no stable step id anywhere.
    slot.story_state.step_id = None;
    for line in &mut slot.story_state.backlog {
        line.key.id.clear();
    }
    if let Some(line) = slot.story_state.visual.current_line.as_mut() {
        line.key.id.clear();
    }

    let mut resumed = Story::from_save(&project, &slot).unwrap();
    assert!(resumed
        .state()
        .step_id
        .as_deref()
        .is_some_and(|id| !id.is_empty()));
    assert_eq!(
        resumed.backlog().last().unwrap().key.id,
        "s4",
        "index 3 in rooftop is step s4"
    );
    assert!(matches!(
        resumed.advance(),
        Event::Line { ref text, .. } if text.starts_with("Привет!")
    ));
}

#[test]
fn v1_persistent_seen_keys_are_reconciled_to_ids() {
    let project = demo_project();
    let mut persistent = Persistent::default();
    // v1 saw "Nice view…", step index 3 in rooftop (now stable id s4).
    persistent.mark_seen(LineKey::new("rooftop", 3));
    persistent.reconcile(&project);

    assert!(persistent.is_seen(&LineKey::with_id("rooftop", "s4", 3)));
}

#[test]
fn v2_save_keeps_current_line_when_an_earlier_step_was_inserted() {
    let project = demo_project();
    let slot = story_at_first_line(&project).to_save(0);

    let mut modified = project.clone();
    modified.scenes.get_mut("rooftop").unwrap().steps.insert(
        0,
        vn_core::Step::Sound {
            id: "s0".into(),
            asset: "assets/audio/chime.mp3".into(),
        },
    );

    let resumed = Story::from_save(&modified, &slot).unwrap();
    let line = resumed
        .visual()
        .current_line
        .as_ref()
        .expect("text box restored by step id");
    assert_eq!(line.text, "Nice view, isn't it?");
    assert_eq!(line.key.id, "s4");
    assert_eq!(line.key.step, 4, "index cache updated after the insert");
}

#[test]
fn persistent_v1_migrates_with_v2_defaults_and_achievements() {
    let v1 = r#"{
        "format_version": 1,
        "seen_lines": [],
        "settings": {"text_speed": 25.0, "music_volume": 0.7, "sound_volume": 0.6}
    }"#;
    let mut p = Persistent::from_json(v1).unwrap();
    assert_eq!(p.format_version, 2);
    assert_eq!(p.settings.text_speed, 25.0);
    assert_eq!(p.settings.master_volume, 1.0);
    assert_eq!(p.settings.voice_volume, 1.0);
    assert!(!p.settings.mute_all && !p.settings.fullscreen && !p.settings.skip_after_choices);
    assert!(!p.settings.reduce_motion);
    assert_eq!(p.settings.text_scale, 1.0);
    assert_eq!(p.settings.player_font, None);
    assert!(p.unlock_achievement("reached_door"));
    assert!(p.is_achievement_unlocked("reached_door"));
    let json = p.to_json().unwrap();
    let back = Persistent::from_json(&json).unwrap();
    assert_eq!(back, p);

    let bad = Settings {
        master_volume: 9.0,
        voice_volume: -2.0,
        text_scale: 1.4,
        player_font: Some("  reader  ".into()),
        ..Default::default()
    }
    .sanitized();
    assert_eq!(bad.master_volume, 1.0);
    assert_eq!(bad.voice_volume, 0.0);
    assert_eq!(bad.text_scale, 1.5);
    assert_eq!(bad.player_font.as_deref(), Some("reader"));
}

#[test]
fn v4_save_round_trips_character_position_y_and_scale() {
    use vn_core::model::Position;
    let mut project = demo_project();
    let rooftop = project.scenes.get_mut("rooftop").unwrap();
    let show = rooftop
        .steps
        .iter_mut()
        .find(|step| matches!(step, vn_core::Step::Show { .. }))
        .unwrap();
    if let vn_core::Step::Show {
        position, scale, ..
    } = show
    {
        *position = Position::Point { x: 0.35, y: 0.55 };
        *scale = 1.5;
    }
    let mut story = Story::new(&project).unwrap();
    for _ in 0..20 {
        match story.advance() {
            vn_core::Event::Line { .. } => break,
            vn_core::Event::End => panic!("no line"),
            _ => {}
        }
    }
    let slot = story.to_save(123);
    assert_eq!(slot.format_version, vn_core::save::SAVE_FORMAT_VERSION);
    let json = slot.to_json().unwrap();
    assert!(json.contains("\"x\": 0.35"), "{json}");
    assert!(json.contains("\"y\": 0.55"), "{json}");
    assert!(json.contains("\"scale\": 1.5"), "{json}");
    let loaded = SaveSlot::from_json(&json).unwrap();
    assert_eq!(loaded, slot);
    let resumed = Story::from_save(&project, &loaded).unwrap();
    let (_, sprite) = resumed
        .visual()
        .sprites_in_draw_order()
        .into_iter()
        .find(|(id, _)| *id == "anna")
        .unwrap();
    assert_eq!(sprite.position, Position::Point { x: 0.35, y: 0.55 });
    assert_eq!(sprite.scale, 1.5);
}
