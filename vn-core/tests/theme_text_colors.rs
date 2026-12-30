//! `menus.slider.value_color` and `text_colors` of a button's states. Themes
//! without them stay as they were.

use serde_json::{json, Value};
use vn_core::theme::Theme;
use vn_core::theme_gates::THEME_GATES;

fn theme(value: Value) -> Theme {
    Theme::from_json(&value.to_string()).unwrap()
}

#[test]
fn an_old_theme_is_read_and_saved_without_the_fields() {
    for old in [
        json!({"theme_version":4}),
        json!({"theme_version":4,"menus":{"slider":{"settings_art":false},"button":{"pressed":{"color":"#ffff00"}}}}),
    ] {
        let old = theme(old);
        assert!(!old.has_text_colors());
        assert_eq!(old.menus.slider.value_color, None);
        assert_eq!(old.menus.button.text_colors.pressed, None);
        let text = old.to_json().unwrap();
        assert!(!text.contains("text_color") && !text.contains("value_color"));
    }
}

#[test]
fn every_state_of_every_button_needs_the_gate_and_round_trips() {
    let row = THEME_GATES
        .iter()
        .find(|row| row.gate == "text_colors")
        .unwrap();
    assert_eq!(row.fields.len(), 1 + 15);
    let fields = row.fields.iter().flat_map(|field| {
        let states: &[&str] = if field.ends_with(".text_colors") {
            &[".hover", ".pressed", ".disabled"]
        } else {
            &[""]
        };
        states.iter().map(move |state| format!("{field}{state}"))
    });
    for field in fields {
        let mut value = json!("#123456");
        for key in field.rsplit('.') {
            value = json!({ key: value });
        }
        value["theme_version"] = json!(4);
        let own = theme(value);
        assert!(own.has_text_colors(), "{field}");
        let text = own.to_json().unwrap();
        assert_eq!(text.matches("#123456").count(), 1, "{field}: {text}");
        assert_eq!(Theme::from_json(&text).unwrap(), own, "{field}");
    }
    // The usual look has one colour: the button's own.
    let twice = r##"{"theme_version":4,"menus":{"button":{"text_colors":{"normal":"#123456"}}}}"##;
    assert!(Theme::from_json(twice).is_err());
}

#[test]
fn a_wrong_colour_is_reported_at_its_field() {
    let wrong = theme(json!({"theme_version":4,
        "menus":{"slider":{"value_color":"blue"}},
        "choices":{"button":{"text_colors":{"pressed":"#12"}}}}));
    let fields: Vec<String> = vn_core::theme::validate(&wrong, &vn_core::AssetIndex::default())
        .into_iter()
        .map(|issue| issue.field)
        .collect();
    assert_eq!(
        fields,
        [
            "menus.slider.value_color",
            "choices.button.text_colors.pressed"
        ]
    );
}

#[test]
fn the_fixture_is_canonical() {
    let text = include_str!("fixtures/theme-v4-text-colors.json");
    let own = Theme::from_json(text).unwrap();
    assert!(own.has_text_colors());
    assert_eq!(own.to_json().unwrap(), text);
}
