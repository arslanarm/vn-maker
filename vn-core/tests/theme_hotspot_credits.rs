use vn_core::theme::Theme;

fn theme(json: &str) -> Theme {
    Theme::from_json(json).unwrap()
}

#[test]
fn hotspot_styling_gate_matches_wired_fields_only() {
    let plain = theme(r#"{"theme_version":4}"#);
    assert!(!plain.has_hotspot_styling());

    for json in [
        r#"{"theme_version":4,"hotspots":{"tooltip":{"max_width":400}}}"#,
        r#"{"theme_version":4,"hotspots":{"tooltip":{"style":{"font":"name"}}}}"#,
        r#"{"theme_version":4,"hotspots":{"tooltip":{"style":{"line_spacing":4}}}}"#,
        r##"{"theme_version":4,"hotspots":{"progress":{"background":"#123456"}}}"##,
        r#"{"theme_version":4,"hotspots":{"progress":{"opacity":0.5}}}"#,
        r#"{"theme_version":4,"hotspots":{"progress":{"style":{"font":"name"}}}}"#,
        r#"{"theme_version":4,"hotspots":{"outline":{"opacity":0.5}}}"#,
    ] {
        assert!(theme(json).has_hotspot_styling(), "{json}");
    }

    let split: Theme = theme(
        r##"{"theme_version":4,"hotspots":{"tooltip":{"background":"#123456","opacity":0.4},"progress":{"style":{"line_spacing":3}}}}"##,
    );
    assert!(!split.has_hotspot_styling());
}

#[test]
fn credits_styling_gate_matches_line_spacing_only() {
    let plain = theme(r#"{"theme_version":4}"#);
    assert!(!plain.has_credits_styling());
    assert!(theme(
        r#"{"theme_version":4,"extras":{"credits":{"heading_style":{"line_spacing":5}}}}"#
    )
    .has_credits_styling());
    assert!(
        theme(r#"{"theme_version":4,"extras":{"credits":{"body_style":{"line_spacing":5}}}}"#)
            .has_credits_styling()
    );
    assert!(
        !theme(r#"{"theme_version":4,"extras":{"credits":{"heading_style":{"size":40}}}}"#)
            .has_credits_styling()
    );
}

#[test]
fn credits_auto_scroll_is_optional_and_omitted_when_off() {
    // Every project made before the toggle has a speed but no toggle.
    let old = theme(r#"{"theme_version":4,"extras":{"credits":{"scroll_speed":60}}}"#);
    assert!(!old.extras.credits.auto_scroll);
    assert!(!old.has_credits_autoscroll());
    assert!(!old.to_json().unwrap().contains("auto_scroll"));

    let off = theme(r#"{"theme_version":4,"extras":{"credits":{"auto_scroll":false}}}"#);
    assert_eq!(off, Theme::default());
    assert!(!off.to_json().unwrap().contains("auto_scroll"));

    let on =
        theme(r#"{"theme_version":4,"extras":{"credits":{"auto_scroll":true,"scroll_speed":60}}}"#);
    assert!(on.has_credits_autoscroll());
    assert!(!on.has_credits_styling());
    let text = on.to_json().unwrap();
    assert!(text.contains(r#""auto_scroll": true"#), "{text}");
    assert_eq!(theme(&text), on);
    assert!(vn_core::theme::validate(&on, &vn_core::AssetIndex::default()).is_empty());

    assert!(
        Theme::from_json(r#"{"theme_version":4,"extras":{"credits":{"auto_scroll":"yes"}}}"#)
            .is_err()
    );
}

#[test]
fn presets_and_the_demo_keep_still_credits() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let demo = std::fs::read_to_string(root.join("examples/demo/theme.json")).unwrap();
    assert!(!theme(&demo).has_credits_autoscroll());
    let presets = vn_core::style::bundled_presets();
    assert!(!presets.is_empty());
    for preset in presets {
        assert!(
            !preset.theme.to_string().contains("auto_scroll"),
            "{}",
            preset.id
        );
    }
}

#[test]
fn credits_auto_scroll_fixture_is_canonical() {
    let text = include_str!("fixtures/theme-v4-credits-autoscroll.json");
    let on = theme(text);
    assert!(on.has_credits_autoscroll());
    assert_eq!(on.to_json().unwrap(), text);
}
