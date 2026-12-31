use vn_core::theme::{Theme, TitleDivider};

fn theme(json: &str) -> Theme {
    Theme::from_json(json).unwrap()
}

fn fields(theme: &Theme) -> Vec<String> {
    vn_core::theme::validate(theme, &vn_core::AssetIndex::default())
        .into_iter()
        .map(|issue| issue.field)
        .collect()
}

#[test]
fn old_themes_keep_the_old_line_and_need_no_gate() {
    let old = theme(r#"{"theme_version":4}"#);
    assert_eq!(old.title.divider, TitleDivider::default());
    assert_eq!(old.title.divider.color, "#4664a0");
    assert_eq!(old.title.divider.thickness_px, 2.0);
    assert_eq!(old.title.divider.y_pct, 28.0);
    assert!(!old.has_title_divider());
    assert!(!old.to_json().unwrap().contains("divider"));

    let mirrored = theme(r#"{"theme_version":4,"title":{"logo_reflection":{"enabled":true}}}"#);
    assert!(!mirrored.has_title_divider());
    assert!(!mirrored.to_json().unwrap().contains("divider"));
}

#[test]
fn draw_or_not_covers_the_four_cases() {
    let unset = TitleDivider::default();
    // 1. No choice, reflection off: drawn (as before).
    assert!(unset.visible(false));
    // 2. No choice, reflection on: not drawn (as before).
    assert!(!unset.visible(true));
    // 3. Shown on purpose: drawn even with the reflection on.
    let on = TitleDivider {
        enabled: Some(true),
        ..TitleDivider::default()
    };
    assert!(on.visible(true));
    assert!(on.visible(false));
    // 4. Hidden on purpose: never drawn.
    let off = TitleDivider {
        enabled: Some(false),
        ..TitleDivider::default()
    };
    assert!(!off.visible(false));
    assert!(!off.visible(true));
}

#[test]
fn explicit_choices_round_trip_and_need_the_gate() {
    for json in [
        r#"{"theme_version":4,"title":{"divider":{"enabled":false}}}"#,
        r#"{"theme_version":4,"title":{"divider":{"enabled":true}}}"#,
        r##"{"theme_version":4,"title":{"divider":{"color":"#ff0000"}}}"##,
        r#"{"theme_version":4,"title":{"divider":{"thickness_px":6}}}"#,
        r#"{"theme_version":4,"title":{"divider":{"y_pct":50}}}"#,
    ] {
        let t = theme(json);
        assert!(t.has_title_divider(), "{json}");
        let text = t.to_json().unwrap();
        assert_eq!(theme(&text), t, "{json}");
        assert!(fields(&t).is_empty(), "{json}: {:?}", fields(&t));
    }
}

#[test]
fn writer_omits_defaults_and_keeps_only_the_changed_field() {
    let t = theme(
        r##"{"theme_version":4,"title":{"divider":{"enabled":false,"color":"#4664a0","thickness_px":2,"y_pct":28}}}"##,
    );
    let text = t.to_json().unwrap();
    assert!(text.contains(r#""enabled": false"#), "{text}");
    assert!(!text.contains("thickness_px"), "{text}");
    assert!(!text.contains("y_pct"), "{text}");
    assert!(!text.contains("#4664a0"), "{text}");
}

#[test]
fn validation_checks_colour_thickness_and_position() {
    let bad = theme(
        r#"{"theme_version":4,"title":{"divider":{"color":"blue","thickness_px":0,"y_pct":120}}}"#,
    );
    let found = fields(&bad);
    for field in [
        "title.divider.color",
        "title.divider.thickness_px",
        "title.divider.y_pct",
    ] {
        assert!(found.iter().any(|f| f == field), "{field}: {found:?}");
    }
    assert!(Theme::from_json(r#"{"theme_version":4,"title":{"divider":{"width":3}}}"#).is_err());
    assert!(
        Theme::from_json(r#"{"theme_version":4,"title":{"divider":{"enabled":"yes"}}}"#).is_err()
    );
}

/// The line of a style is as its buttons' borders (#mnxgnegh); the default blue
/// stays in games without a style.
#[test]
fn the_demo_keeps_the_old_line_and_styles_colour_it() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let demo = std::fs::read_to_string(root.join("examples/demo/theme.json")).unwrap();
    let demo = theme(&demo);
    assert!(!demo.has_title_divider() && !demo.has_menu_line_color());
    for preset in vn_core::style::bundled_presets() {
        let look = preset
            .apply(&Theme::default(), &vn_core::AssetIndex::new())
            .unwrap()
            .theme;
        let border = &look.menus.button.normal.border.color;
        assert_eq!(
            Some(&look.title.divider.color),
            border.as_ref(),
            "{}",
            preset.id
        );
        assert_eq!(
            Some(&look.menus.line_color),
            border.as_ref(),
            "{}",
            preset.id
        );
        // The colour alone: where the line is and how thick stays.
        let rest = vn_core::theme::TitleDivider {
            color: "#4664a0".into(),
            ..look.title.divider.clone()
        };
        assert_eq!(rest, vn_core::theme::TitleDivider::default());
        for button in [
            &look.title.button,
            &look.menus.button,
            &look.quick_bar.button,
            &look.save_slots.pages.page_arrows,
            &look.extras.tabs.style,
            &look.extras.jukebox.transport_style,
            &look.help.tabs.style,
            &look.options.as_ref().unwrap().tabs.style,
        ] {
            let (usual, unavailable) = (&button.normal.border, &button.disabled.border);
            assert_eq!(unavailable, usual, "{}", preset.id);
        }
    }
}

#[test]
fn title_divider_fixture_is_canonical() {
    let text = include_str!("fixtures/theme-v4-title-divider.json");
    let t = theme(text);
    assert!(t.has_title_divider());
    assert_eq!(t.title.divider.enabled, Some(true));
    assert!(t.title.divider.visible(true));
    assert_eq!(t.to_json().unwrap(), text);
}
