//! `save_slots.empty_align`: where an empty slot's label stands in the save
//! list. Themes without the field keep it centred and stay as they were.

use vn_core::theme::{EmptySlotAlign, SaveLayout, Theme};

fn theme(json: &str) -> Theme {
    Theme::from_json(json).unwrap()
}

#[test]
fn an_old_theme_stays_centred_and_is_saved_without_the_field() {
    let old = theme(r#"{"theme_version":4,"save_slots":{"thumbnail":"small"}}"#);
    assert_eq!(old.save_slots.empty_align, EmptySlotAlign::Center);
    assert!(!old.has_empty_slot_align());
    assert!(!old.to_json().unwrap().contains("empty_align"));

    let centred = theme(r#"{"theme_version":4,"save_slots":{"empty_align":"center"}}"#);
    assert_eq!(centred, Theme::default());
    assert!(!centred.to_json().unwrap().contains("empty_align"));
}

#[test]
fn left_round_trips_and_nothing_else_is_accepted() {
    let left = theme(r#"{"theme_version":4,"save_slots":{"empty_align":"left"}}"#);
    assert_eq!(left.save_slots.empty_align, EmptySlotAlign::Left);
    let text = left.to_json().unwrap();
    assert!(text.contains(r#""empty_align": "left""#), "{text}");
    assert_eq!(theme(&text), left);
    assert!(vn_core::theme::validate(&left, &vn_core::AssetIndex::default()).is_empty());

    for wrong in [r#""right""#, "1", "null"] {
        let text = format!(r#"{{"theme_version":4,"save_slots":{{"empty_align":{wrong}}}}}"#);
        assert!(Theme::from_json(&text).is_err(), "{wrong}");
    }
}

/// An older player refuses the key whatever the layout, so the gate does too.
#[test]
fn the_gate_asks_for_the_field_not_for_the_list() {
    let mut left = theme(r#"{"theme_version":4,"save_slots":{"empty_align":"left"}}"#);
    assert!(left.has_empty_slot_align());
    left.save_slots.layout = SaveLayout::Grid;
    assert!(left.has_empty_slot_align());
    left.save_slots.pages.enabled = true;
    assert!(left.has_empty_slot_align());
}

#[test]
fn the_fixture_is_canonical() {
    let text = include_str!("fixtures/theme-v4-empty-slot-align.json");
    let left = theme(text);
    assert!(left.has_empty_slot_align());
    assert_eq!(left.to_json().unwrap(), text);
}
