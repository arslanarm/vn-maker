//! Player-side rollback/redo: restores core history snapshots through the same
//! settled paths as `load_slot`, keeping runtime.rs call sites minimal.

use super::*;

/// Rewind (`forward == false`) or replay (`forward == true`) one visible stop.
/// Returns true when the story moved. Disabled while a non-skippable transition
/// is still waiting.
#[allow(clippy::too_many_arguments)]
pub(super) fn step<'a>(
    forward: bool,
    story: &mut Story<'a>,
    ui: &mut Ui,
    audio: &mut Audio,
    persistent: &mut Persistent,
    fonts: &FontRoles,
    theme: &Theme,
    layout: &UiLayout,
) -> bool {
    if pump_stalled() || camera_waiting() {
        return false;
    }
    let event = if forward {
        story.rollback_forward()
    } else {
        story.rollback()
    };
    let Some(event) = event else {
        return false;
    };
    settle(story, ui, audio, persistent);
    restore_screen(event, story, ui, Some(fonts), theme, Some(layout));
    true
}

/// Same settled restore as load_slot: no transitions/effects animate, and the
/// BGM returns to the restored stop's track.
fn settle<'a>(story: &Story<'a>, ui: &mut Ui, audio: &mut Audio, persistent: &Persistent) {
    camera_snap(story.visual().camera);
    inserts_reset(story.visual());
    effects_reset(&story.visual().effects);
    set_pump_stalled(false);
    anim_reset(AnimPhase::Settled);
    ui.menu = None;
    ui.game_thumbnail = None;
    ui.capture_game_frame = false;
    ui.auto_wait = 0.0;
    ui.skip_mode = false;
    if let Some(music) = story.visual().music.as_ref() {
        audio.set_music(
            Some(&music.asset),
            music.looping,
            persistent.settings.music_volume,
        );
    } else {
        audio.stop_music();
    }
}

fn restore_screen(
    event: Event,
    story: &Story<'_>,
    ui: &mut Ui,
    fonts: Option<&FontRoles>,
    theme: &Theme,
    layout: Option<&UiLayout>,
) {
    match event {
        Event::Line { .. } => {
            if let (Some(line), Some(fonts), Some(layout)) =
                (story.visual().current_line.clone(), fonts, layout)
            {
                let geometry = DialogueGeometry::new(theme, layout, line.speaker_name.is_some());
                let mut dialogue = Dialogue::from_backlog(
                    line,
                    fonts,
                    geometry.inner_w,
                    geometry.max_lines,
                    layout.font_size(theme.dialogue.text.size),
                );
                dialogue.reveal_all();
                ui.story_screen = StoryScreen::Line(dialogue);
            } else {
                ui.story_screen = StoryScreen::Blank;
            }
        }
        Event::Choice { options } => {
            ui.story_screen = StoryScreen::Choice {
                options,
                selected: 0,
            };
        }
        // Hotspot screens are driven by story state; current runtime has no
        // dedicated screen variant, so restore a blank screen there.
        Event::Hotspots { .. } | Event::End | _ => {
            ui.story_screen = StoryScreen::Blank;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use vn_core::Project;

    #[test]
    fn rollback_closes_menus_and_restores_choice_screen_settled() {
        let mut files: BTreeMap<String, String> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            r#"{"format_version":7,"title":"R","start_scene":"start","variables":[]}"#.into(),
        );
        files.insert(
            "scenes/start.json".into(),
            r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"choice","id":"c","options":[{"label":"A","then":{"goto":"a"}}]}
        ],"exit":{"type":"end"}}"#
                .into(),
        );
        files.insert("scenes/a.json".into(), r#"{"id":"a","title":"A","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"l","text":"A"}],"exit":{"type":"end"}}"#.into());
        let project = Project::from_files(files).unwrap();
        let mut story = Story::new(&project).unwrap();
        assert!(matches!(story.advance(), Event::Choice { .. }));
        story.choose(0).unwrap();
        loop {
            if matches!(story.advance(), Event::Line { .. }) {
                break;
            }
        }
        let theme = Theme::default();
        let mut ui = Ui {
            story_screen: StoryScreen::Blank,
            menu: Some(Menu::Pause { selected: 2 }),
            textures: Textures::new(),
            last_hover: None,
            toast: None,
            last_width: 1280.0,
            last_height: 720.0,
            auto_wait: 3.0,
            skip_mode: true,
            dirty_persistent: false,
            fade: Some(Fade {
                start: 1.0,
                duration: 2.0,
                color: WHITE,
            }),
            game_thumbnail: Some(vec![1]),
            capture_game_frame: true,
        };
        let mut audio = Audio::new(HashMap::new());
        audio.unlocked = true;
        let mut persistent = Persistent::default();
        set_pump_stalled(false);
        let event = story.rollback().unwrap_or(Event::End);
        settle(&story, &mut ui, &mut audio, &mut persistent);
        // Choice screens need no fonts; Line restoration uses the same helper
        // with fonts from the caller.
        restore_screen(event, &story, &mut ui, None, &theme, None);
        assert!(matches!(
            ui.story_screen,
            StoryScreen::Choice { selected: 0, .. }
        ));
        assert!(ui.menu.is_none());
        assert_eq!(ui.auto_wait, 0.0);
        assert!(!ui.skip_mode);
        assert!(ui.game_thumbnail.is_none());
        assert!(!ui.capture_game_frame);
        assert!(!pump_stalled());
        // Source construction above used a two-stop story so rollback moved.
        assert!(!story.can_rollback());
    }
}
