//! `save_slots.back_button`, `menus.line_color`, `strings.hints.choice` and
//! `quick_bar.word_margin` (#mnxgnegh), `choices.keep_last_line` (#6urume4n): off or as before in older themes, and then not written.

use vn_core::theme::{validate, Theme};
use vn_core::AssetIndex;

fn theme(json: &str) -> Theme {
    Theme::from_json(json).unwrap()
}

#[test]
fn defaults_are_the_old_look_and_are_not_written() {
    let old = theme(r#"{"theme_version":4}"#);
    assert!(!old.save_slots.back_button);
    // The blue the player drew before the field.
    assert_eq!(old.menus.line_color, "#3c5a96");
    let mirrored = theme(
        r##"{"theme_version":4,"save_slots":{"back_button":false},"menus":{"line_color":"#3c5a96"},"strings":{"hints":{"choice":"↑ ↓ · Enter"}},"quick_bar":{"word_margin":0},"choices":{"keep_last_line":false}}"##,
    );
    assert_eq!(mirrored, old);
    assert!(!mirrored.has_save_back_button());
    assert!(!mirrored.has_menu_line_color());
    assert!(!mirrored.has_choice_hint());
    assert!(!mirrored.has_quick_word_margin());
    assert!(!mirrored.has_choice_last_line());
    let text = mirrored.to_json().unwrap();
    for field in [
        "back_button",
        "line_color",
        "hints",
        "word_margin",
        "keep_last_line",
    ] {
        assert!(!text.contains(field), "{field}: {text}");
    }
}

#[test]
fn the_fixture_is_canonical_and_uses_all_of_them() {
    let text = include_str!("fixtures/theme-v4-screen-words.json");
    let set = theme(text);
    assert!(set.has_save_back_button() && set.has_menu_line_color() && set.has_choice_hint());
    assert!(set.has_quick_word_margin() && set.has_choice_last_line());
    assert_eq!(set.to_json().unwrap(), text);
    assert!(validate(&set, &AssetIndex::default()).is_empty());
}

#[test]
fn wrong_values_are_reported() {
    for wrong in [
        r#"{"theme_version":4,"save_slots":{"back_button":"yes"}}"#,
        r#"{"theme_version":4,"menus":{"line_color":7}}"#,
        r#"{"theme_version":4,"choices":{"keep_last_line":"yes"}}"#,
    ] {
        assert!(Theme::from_json(wrong).is_err(), "{wrong}");
    }
    for (wrong, field) in [
        (
            r#"{"theme_version":4,"menus":{"line_color":"blue"}}"#,
            "menus.line_color",
        ),
        (
            r#"{"theme_version":4,"quick_bar":{"word_margin":41}}"#,
            "quick_bar.word_margin",
        ),
    ] {
        let issues = validate(&theme(wrong), &AssetIndex::default());
        assert!(
            issues.iter().any(|issue| issue.message.contains(field)),
            "{issues:?}"
        );
    }
}
