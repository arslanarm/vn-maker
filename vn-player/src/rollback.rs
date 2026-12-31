//! Player-side rollback/redo: restores core history snapshots through the same
//! settled paths as `load_slot`, keeping runtime.rs call sites minimal.

use super::*;

fn blocks_rollback(scene: Option<bool>, background: Option<bool>) -> bool {
    matches!(scene, Some(false)) || matches!(background, Some(false))
}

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
    if blocks_rollback(scene_transition_skippable(), bg_transition_skippable()) {
        return false;
    }
    // Skippable transitions finish with the settled restore below.
    if scene_transition_active() || bg_transition_active() {
        scene_transition_finish();
        bg_transition_finish();
        effects_finish_if_active();
    }
    if pump_stalled() || camera_waiting() {
        camera_finish();
        set_pump_stalled(false);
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
    restore_screen(event, story, ui, |line| {
        let caption = line.presentation == vn_core::model::LinePresentation::Caption;
        let speaker_present = line.speaker_name.is_some();
        let display = ingame::adv_display_text(
            &line.text,
            speaker_present,
            caption,
            theme.dialogue.mode,
            &theme.dialogue.adv,
        );
        let (max_width, max_lines, text_size) = line_metrics(
            theme,
            layout,
            speaker_present,
            caption,
            persistent.settings.text_scale as f64,
            line.caption_style.as_deref(),
        );
        let letter_spacing = if caption {
            caption_metrics(theme, layout, line.caption_style.as_deref()).3
        } else {
            0.0
        };
        Dialogue::from_backlog(
            line,
            display,
            fonts,
            max_width,
            max_lines,
            text_size,
            letter_spacing,
        )
    });
    true
}

/// Same settled restore as load_slot: no transitions/effects animate, and the
/// BGM returns to the restored stop's track.
fn settle<'a>(story: &Story<'a>, ui: &mut Ui, audio: &mut Audio, persistent: &Persistent) {
    camera_snap(story.visual().camera);
    inserts_reset(story.visual());
    sprite_anims_reset();
    sprites_sync(story.visual());
    effects_reset(&story.visual().effects);
    set_pump_stalled(false);
    anim_reset(AnimPhase::Settled);
    ui.menu = None;
    ui.drawer.reset();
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

fn restore_screen<F>(event: Event, story: &Story<'_>, ui: &mut Ui, mut make_dialogue: F)
where
    F: FnMut(BacklogLine) -> Dialogue,
{
    match event {
        Event::Line { .. } => {
            if let Some(line) = story.visual().current_line.clone() {
                let mut dialogue = make_dialogue(line);
                dialogue.reveal_all();
                ui.story_screen = StoryScreen::Line(dialogue);
            } else {
                ui.story_screen = StoryScreen::Blank;
            }
        }
        Event::Choice { options } => {
            ui.story_screen = StoryScreen::Choice {
                options,
                hidden: Vec::new(),
                focus: Default::default(),
                question: None,
            };
        }
        // Hotspot screens are driven by story state; current runtime has no
        // dedicated screen variant, so restore a blank screen there.
        _ => {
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
        let mut ui = Ui {
            story_screen: StoryScreen::Blank,
            still_choice: Default::default(),
            still_play: false,
            menu: Some(Menu::Pause { selected: 2 }),
            textures: Textures::new(),
            last_hover: None,
            toasts: crate::toast::ToastQueue::new(),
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
            drawer: crate::ingame::DrawerState::new(),
            has_quick_save: false,
            has_any_save: false,
            ui_hidden: false,
            screenshot_flow: crate::screenshot::ScreenshotFlow::default(),
            windowed_size: None,
            retired_menus: crate::ui_blocks::DeferredDrop::new(),
            retired_textures: crate::ui_blocks::DeferredDrop::new(),
        };
        let mut audio = Audio::new(HashMap::new());
        audio.unlocked = true;
        let persistent = Persistent::default();
        set_pump_stalled(false);
        let event = story.rollback().unwrap_or(Event::End);
        settle(&story, &mut ui, &mut audio, &persistent);
        restore_screen(event, &story, &mut ui, |_| unreachable!("choice stop"));
        // No answer is highlighted: Space after going back takes none.
        assert!(matches!(
            ui.story_screen,
            StoryScreen::Choice { focus, .. } if focus.selected().is_none()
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

    #[test]
    fn rollback_to_line_shows_fully_revealed_dialogue() {
        let mut files: BTreeMap<String, String> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            r#"{"format_version":7,"title":"R","start_scene":"start","variables":[]}"#.into(),
        );
        files.insert(
            "scenes/start.json".into(),
            r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"line","id":"l1","text":"First"},
            {"type":"line","id":"l2","text":"Second"}
        ],"exit":{"type":"end"}}"#
                .into(),
        );
        let project = Project::from_files(files).unwrap();
        let mut story = Story::new(&project).unwrap();
        let mut ui = Ui {
            story_screen: StoryScreen::Blank,
            still_choice: Default::default(),
            still_play: false,
            menu: None,
            textures: Textures::new(),
            last_hover: None,
            toasts: crate::toast::ToastQueue::new(),
            last_width: 1280.0,
            last_height: 720.0,
            auto_wait: 0.0,
            skip_mode: false,
            dirty_persistent: false,
            fade: None,
            game_thumbnail: None,
            capture_game_frame: false,
            drawer: crate::ingame::DrawerState::new(),
            has_quick_save: false,
            has_any_save: false,
            ui_hidden: false,
            screenshot_flow: crate::screenshot::ScreenshotFlow::default(),
            windowed_size: None,
            retired_menus: crate::ui_blocks::DeferredDrop::new(),
            retired_textures: crate::ui_blocks::DeferredDrop::new(),
        };
        let mut audio = Audio::new(HashMap::new());
        let persistent = Persistent::default();
        loop {
            if matches!(story.advance(), Event::Line { .. }) {
                break;
            }
        }
        loop {
            if matches!(story.advance(), Event::Line { .. }) {
                break;
            }
        }
        let event = story.rollback().expect("second line rolls back");
        settle(&story, &mut ui, &mut audio, &persistent);
        restore_screen(event, &story, &mut ui, |line| {
            let controls = vn_core::rich::parse(&line.text).controls;
            let chars = vn_core::rich::plain_text(&line.text).chars().count();
            Dialogue {
                speaker: None,
                name_color: None,
                raw: line.text,
                pages: vec![vec![]],
                starts: vec![0],
                ends: vec![chars],
                typing: crate::rich_layout::Typing::new(chars, &controls),
                page: 0,
                caption: false,
                caption_style: None,
                text_size: 24,
                typed_since_sound: 0,
                last_sound_at: 0.0,
                was_seen: true,
                waits: true,
            }
        });
        let StoryScreen::Line(dialogue) = &ui.story_screen else {
            panic!("expected restored line screen");
        };
        assert_eq!(dialogue.raw, "First");
        assert!(
            dialogue.page_fully_revealed(),
            "restored line is fully revealed"
        );
        assert_eq!(dialogue.typing.revealed, 5.0);
    }

    #[test]
    fn non_skippable_transitions_block_rollback() {
        assert!(!blocks_rollback(None, None));
        assert!(!blocks_rollback(Some(true), None));
        assert!(!blocks_rollback(None, Some(true)));
        assert!(blocks_rollback(Some(false), None));
        assert!(blocks_rollback(None, Some(false)));
        assert!(blocks_rollback(Some(true), Some(false)));
    }
}
