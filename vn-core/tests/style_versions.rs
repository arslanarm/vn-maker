//! An earlier version of a built-in style in a project (#82baaisc).

use serde_json::{json, Value};
use vn_core::style::{bundled_presets, merge_theme_patch, StylePreset};
use vn_core::style_versions::{previous_presets, style_origin};
use vn_core::theme::Theme;

/// Styles in each version of `previous_presets`.
const STYLES: usize = 6;

fn wear(theme: &Theme, preset: &StylePreset) -> Theme {
    merge_theme_patch(theme, &preset.theme).unwrap()
}

/// The theme with one field changed, as an artist's edit.
fn edit(theme: &Theme, path: &str, value: Value) -> Theme {
    let mut json = serde_json::to_value(theme).unwrap();
    let mut node = &mut json;
    for key in path.split('.') {
        node = &mut node[key];
    }
    *node = value;
    serde_json::from_value(json).unwrap()
}

/// A game of its own: words, pictures, music, screen.
fn game() -> Theme {
    serde_json::from_value(json!({
        "theme_version": 4,
        "title": { "background": "assets/images/mine.png", "music": "assets/audio/mine.ogg" },
        "strings": { "menu": { "new_game": "Поехали" } },
        "fonts": { "dialogue": { "path": "assets/fonts/a.ttf", "license": "assets/fonts/a_LICENSE.txt" } }
    }))
    .unwrap()
}

fn example(path: &str) -> Theme {
    let path = format!("{}/../examples/{path}", env!("CARGO_MANIFEST_DIR"));
    Theme::from_json(&std::fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn an_earlier_version_is_known_and_becomes_the_new_one() {
    for (old, new) in previous_presets().iter().zip(bundled_in_order()) {
        let worn = wear(&Theme::default(), old);
        let found = style_origin(&worn).unwrap();
        assert_eq!((&found.id, found.edited), (&old.id, false));
        let update = found.update.unwrap();
        assert!(update.kept.is_empty(), "{}: {:?}", old.id, update.kept);
        assert_eq!(update.theme, wear(&worn, &new), "{}", old.id);
        // The new version is the style itself, not something based on it.
        assert_eq!(style_origin(&update.theme), None);
    }
}

fn bundled_in_order() -> Vec<StylePreset> {
    let new = bundled_presets();
    previous_presets()
        .iter()
        .map(|old| new.iter().find(|new| new.id == old.id).unwrap().clone())
        .collect()
}

#[test]
fn the_games_own_things_stay() {
    for (old, new) in previous_presets().into_iter().zip(bundled_in_order()) {
        let worn = wear(&game(), &old);
        let found = style_origin(&worn).unwrap();
        assert_eq!((&found.id, found.edited), (&old.id, false));
        let next = found.update.unwrap();
        assert_eq!(next.theme.strings, worn.strings);
        assert_eq!(next.theme.fonts, worn.fonts);
        assert_eq!(next.theme.screen, worn.screen);
        assert_eq!(next.theme.title.background, worn.title.background);
        assert_eq!(next.theme.title.music, worn.title.music);
        assert_eq!(next.kept, Vec::<&str>::new());
        assert_eq!(style_origin(&next.theme), None);

        // Words shown right on the game's own picture are left, but the artist
        // is not told so: they never touched them.
        let shown = edit(&worn, "title.version_label.show", json!(true));
        let next = style_origin(&shown).unwrap().update.unwrap();
        assert_eq!(next.theme.title.version_label, shown.title.version_label);
        assert_eq!(next.theme.title.button, wear(&shown, &new).title.button);
        assert_eq!(next.kept, Vec::<&str>::new());
    }
}

/// Borders and slices a style does not set are left from the look before it:
/// not the artist's changes, and the new version leaves them as they are.
#[test]
fn an_earlier_style_over_a_look_of_its_own_is_not_edited() {
    for path in [
        "demo/theme.json",
        "demo/theme-adv.json",
        "last-sunbeam/theme.json",
        "tutorial/en/theme.json",
        "tutorial/ru/theme.json",
    ] {
        for (old, new) in previous_presets().iter().zip(bundled_in_order()) {
            let worn = wear(&example(path), old);
            let found = style_origin(&worn).unwrap();
            assert_eq!(
                (&found.id, found.edited),
                (&old.id, false),
                "{path} {}",
                old.id
            );
            let next = found.update.unwrap();
            assert!(next.kept.is_empty(), "{path} {}: {:?}", old.id, next.kept);
            let (now, fresh) = (next.theme, wear(&worn, &new));
            assert_eq!(now.title.button, fresh.title.button, "{path} {}", old.id);
            assert_eq!(now.menus, fresh.menus, "{path} {}", old.id);
            assert_eq!(now.choices, fresh.choices, "{path} {}", old.id);
            assert_eq!(now.extras.tabs, fresh.extras.tabs, "{path} {}", old.id);
            // What was left makes it no edited look, and there is nothing more to take.
            if let Some(after) = style_origin(&now) {
                assert_eq!((&after.id, after.edited), (&old.id, false), "{path}");
                assert_eq!(after.update, None, "{path} {}", old.id);
            }
        }
    }
}

#[test]
fn the_last_style_put_on_is_the_one_that_is_known() {
    // In the order they shipped: an earlier version never goes on a later one.
    for (index, first) in previous_presets().into_iter().enumerate() {
        for second in previous_presets().into_iter().skip(index / STYLES * STYLES) {
            let worn = wear(&wear(&Theme::default(), &first), &second);
            let found = style_origin(&worn).unwrap();
            assert_eq!((found.id, found.edited), (second.id, false));
        }
    }
    for first in previous_presets().iter().chain(&bundled_presets()) {
        for second in bundled_presets() {
            let worn = wear(&wear(&Theme::default(), first), &second);
            assert_eq!(style_origin(&worn), None, "{} is worn", second.id);
        }
    }
}

#[test]
fn a_look_of_no_style_gets_no_name() {
    assert_eq!(style_origin(&Theme::default()), None);
    assert_eq!(style_origin(&game()), None);
    for path in [
        "demo/theme.json",
        "demo/theme-adv.json",
        "last-sunbeam/theme.json",
        "tutorial/en/theme.json",
        "tutorial/ru/theme.json",
    ] {
        assert_eq!(style_origin(&example(path)), None, "{path}");
    }
}

#[test]
fn the_new_version_with_changes_keeps_its_name_and_offers_nothing() {
    for new in bundled_presets() {
        let worn = edit(
            &wear(&Theme::default(), &new),
            "dialogue.name.text.color",
            json!("#ff00ff"),
        );
        let found = style_origin(&worn).unwrap();
        assert_eq!((found.id, found.edited), (new.id, true));
        assert_eq!(found.update, None);
    }
}

#[test]
fn taking_the_new_version_over_changes_leaves_the_name() {
    let paper = &previous_presets()
        .into_iter()
        .find(|preset| preset.id == "paper")
        .unwrap();
    let worn = edit(
        &wear(&Theme::default(), paper),
        "dialogue.name.text.color",
        json!("#7a2e8e"),
    );
    let found = style_origin(&worn).unwrap();
    assert!(found.edited);
    let update = found.update.unwrap();
    assert_eq!(update.kept, ["speaker_name"]);
    assert_eq!(update.theme.dialogue.name.text.color, "#7a2e8e");
    assert_ne!(update.theme.menus.hint.color, worn.menus.hint.color);
    let after = style_origin(&update.theme).unwrap();
    assert_eq!((after.id.as_str(), after.edited), ("paper", true));
    assert_eq!(after.update, None);
}

#[test]
fn a_button_state_is_kept_with_all_that_is_under_its_words() {
    for (old, new) in previous_presets().into_iter().zip(bundled_in_order()) {
        let hover = |preset| wear(&Theme::default(), preset).choices.button.hover;
        let worn = edit(
            &wear(&Theme::default(), &old),
            "choices.button.hover.color",
            json!("#123456"),
        );
        let update = style_origin(&worn).unwrap().update.unwrap();
        // Named only where the new version had something to change.
        let named: &[&str] = if hover(&old) == hover(&new) {
            &[]
        } else {
            &["answers"]
        };
        assert_eq!(update.kept, named, "{}", old.id);
        let (was, now) = (&worn.choices.button, &update.theme.choices.button);
        assert_eq!(now.hover, was.hover);
        assert_eq!(now.text_colors.hover, was.text_colors.hover);
        // The state beside it takes the new version.
        let fresh = wear(&worn, &new).choices.button;
        assert_eq!(now.disabled, fresh.disabled, "{}", old.id);
        assert_eq!(now.text_colors.disabled, fresh.text_colors.disabled);
    }
}

/// Something changed in every group: nothing is left to take (@lead).
#[test]
fn nothing_is_offered_when_the_artist_changed_every_group() {
    for old in previous_presets() {
        let mut worn = wear(&Theme::default(), &old);
        for path in [
            "title.background_color",
            "menus.background_color",
            "dialogue.box.color",
        ] {
            worn = edit(&worn, path, json!("#445566"));
        }
        worn = edit(&worn, "choices.button.text.color", json!("#445566"));
        let found = style_origin(&worn).unwrap();
        assert!(found.edited);
        assert_eq!(found.id, old.id);
        assert_eq!(found.update, None, "{}", old.id);
    }
}

/// What the present version sets for the first time was the game's before.
#[test]
fn a_border_and_a_line_of_the_games_own_stay_and_stop_nothing() {
    for (old, new) in previous_presets().into_iter().zip(bundled_in_order()) {
        let mut worn = wear(&Theme::default(), &old);
        for (path, value) in [
            ("menus.button.disabled.border.color", "#123456"),
            ("title.divider.color", "#234567"),
            ("menus.line_color", "#345678"),
        ] {
            worn = edit(&worn, path, json!(value));
        }
        let found = style_origin(&worn).unwrap();
        assert_eq!((&found.id, found.edited), (&old.id, false));
        let update = found.update.unwrap();
        assert_eq!(update.kept, Vec::<&str>::new());
        let mut fresh = wear(&worn, &new);
        fresh.menus.button.disabled.border = worn.menus.button.disabled.border.clone();
        fresh.title.divider = worn.title.divider.clone();
        fresh.menus.line_color = worn.menus.line_color.clone();
        assert_eq!(update.theme, fresh, "{}", old.id);
        let after = style_origin(&update.theme);
        assert!(
            after.is_none_or(|after| after.update.is_none()),
            "{}",
            old.id
        );
    }
}
