//! `menus.control_sounds`: tabs and small controls play their own sounds only
//! when a theme turns it on, so older games keep the sounds they had.

use std::path::{Path, PathBuf};

use vn_core::theme::Theme;

fn theme(json: &str) -> Theme {
    Theme::from_json(json).unwrap()
}

#[test]
fn control_sounds_are_optional_and_omitted_when_off() {
    // A theme made before the switch, holding sounds it never heard.
    let old = theme(
        r#"{"theme_version":4,"options":{"tabs":{"style":{"sounds":{"click":"a.wav"}}}},"extras":{"jukebox":{"transport_style":{"sounds":{"hover":"b.wav","click":"a.wav"}}}}}"#,
    );
    assert!(!old.menus.control_sounds);
    assert!(!old.has_control_sounds());
    assert!(!old.to_json().unwrap().contains("control_sounds"));

    let off = theme(r#"{"theme_version":4,"menus":{"control_sounds":false}}"#);
    assert_eq!(off, Theme::default());
    assert!(!off.to_json().unwrap().contains("control_sounds"));

    let on = theme(r#"{"theme_version":4,"menus":{"control_sounds":true}}"#);
    assert!(on.has_control_sounds());
    let text = on.to_json().unwrap();
    assert!(text.contains(r#""control_sounds": true"#), "{text}");
    assert_eq!(theme(&text), on);
    assert!(vn_core::theme::validate(&on, &vn_core::AssetIndex::default()).is_empty());

    assert!(Theme::from_json(r#"{"theme_version":4,"menus":{"control_sounds":1}}"#).is_err());
}

#[test]
fn control_sounds_fixture_is_canonical() {
    let text = include_str!("fixtures/theme-v4-control-sounds.json");
    let on = theme(text);
    assert!(on.has_control_sounds());
    assert_eq!(on.to_json().unwrap(), text);
}

fn themes_under(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            themes_under(&path, out);
        } else if path.file_name().is_some_and(|name| name == "theme.json") {
            out.push(path);
        }
    }
}

#[test]
fn every_example_and_preset_keeps_its_controls_silent() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let mut themes = Vec::new();
    themes_under(&root.join("examples"), &mut themes);
    themes_under(&root.join("vn-editor/ui/public"), &mut themes);
    assert!(themes.len() >= 4, "{themes:?}");
    for path in themes {
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!theme(&text).has_control_sounds(), "{}", path.display());
    }
    let presets = vn_core::style::bundled_presets();
    assert!(!presets.is_empty());
    for preset in presets {
        assert!(
            !preset.theme.to_string().contains("control_sounds"),
            "{}",
            preset.id
        );
    }
}
