//! Theme v3 → v4 migration: drop the 26 dead fields, reset fields that were
//! never visible, and write the Settings slider-art opt-out only for themes
//! that already showed slider art on the Music tab.
use vn_core::theme::{validate, Align, Theme, THEME_VERSION};
use vn_core::AssetIndex;

fn fixture(name: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name)
}

fn update(name: &str, text: &str) {
    if std::env::var_os("UPDATE_FIXTURES").is_some() {
        std::fs::write(fixture(name), text).unwrap();
    }
}

#[test]
fn v3_theme_migrates_to_v4_dropping_dead_fields_and_resetting_unseen_values() {
    assert_eq!(THEME_VERSION, 4);
    let before = std::fs::read_to_string(fixture("theme-v4-migration-before.json")).unwrap();
    let theme = Theme::from_json(&before).unwrap();
    assert_eq!(theme.theme_version, 4);

    let caption = theme.captions.styles.get("default").unwrap();
    assert_eq!(caption.size, 40.0);
    assert_eq!(caption.color, "#ffeeaa");
    assert_eq!(caption.letter_spacing, 0.0);
    assert_eq!(caption.line_spacing, 0.0);
    assert_eq!(caption.align, Align::Center);
    assert!(caption.outline.is_none());
    assert!(caption.shadow.is_none());
    assert!(caption.frame.is_some(), "an active caption frame stays");

    let thumb = &theme.extras.achievements.card.thumb;
    assert!(thumb.frame_image.is_none());
    assert!(thumb.frame_slice.is_none());
    let checkbox = &theme.menus.checkbox;
    assert!(checkbox.knob_on_image.is_none());
    assert!(checkbox.knob_off_image.is_none());
    assert!(checkbox.knob_hover_image.is_none());
    assert!(!theme.menus.slider.settings_art, "old slider art opts out");
    assert_eq!(
        theme.menus.slider.fill_image.as_deref(),
        Some("assets/images/fill.png")
    );
    assert_eq!(
        theme.menus.slider.knob_hover_image.as_deref(),
        Some("assets/images/hover.png")
    );
    assert_eq!(
        theme.menus.slider.knob_active_image.as_deref(),
        Some("assets/images/active.png")
    );

    let defaults = Theme::default();
    let hotspots = &theme.hotspots;
    assert_eq!(
        hotspots.tooltip.style.font,
        defaults.hotspots.tooltip.style.font
    );
    assert_eq!(hotspots.tooltip.style.line_spacing, 0.0);
    assert_eq!(
        hotspots.tooltip.max_width,
        defaults.hotspots.tooltip.max_width
    );
    assert!(hotspots.progress.background.is_none());
    assert_eq!(
        hotspots.progress.opacity,
        defaults.hotspots.progress.opacity
    );
    assert_eq!(
        hotspots.progress.style.font,
        defaults.hotspots.progress.style.font
    );
    assert_eq!(hotspots.outline.opacity, 1.0);
    assert_eq!(theme.extras.credits.heading_style.line_spacing, 0.0);
    assert_eq!(theme.extras.credits.body_style.line_spacing, 0.0);

    let arrow = hotspots.nav_arrows.left.as_ref().unwrap();
    assert_eq!(arrow.image.as_deref(), Some("assets/images/arrow.png"));

    let out = theme.to_json().unwrap();
    update("theme-v4-migration-after.json", &out);
    assert_eq!(
        out,
        std::fs::read_to_string(fixture("theme-v4-migration-after.json")).unwrap()
    );
    assert_eq!(Theme::from_json(&out).unwrap().to_json().unwrap(), out);
    assert!(!out.contains("hover_style"));
    assert!(!out.contains("knob_on_image"));
    assert!(!out.contains("frame_image"));
    assert!(out.contains("\"settings_art\": false"));
}

#[test]
fn v4_theme_keeps_settings_art_default_and_rejects_jukebox_flag() {
    let theme = Theme::from_json(
        r#"{"theme_version":4,"menus":{"slider":{"track_image":"assets/images/track.png","knob_image":"assets/images/knob.png"}}}"#,
    )
    .unwrap();
    assert!(theme.menus.slider.settings_art);
    let out = theme.to_json().unwrap();
    assert!(!out.contains("settings_art"), "{out}");
    assert!(out.contains("track.png"));

    assert!(Theme::from_json(
        r#"{"theme_version":4,"extras":{"jukebox":{"progress":{"settings_art":false}}}}"#
    )
    .is_err());
    assert!(Theme::from_json(r#"{"theme_version":4,"menus":{"slider":{"bogus":1}}}"#).is_err());
    // Extras/Help tab items and grid alignment are gone from the format.
    assert!(Theme::from_json(r#"{"theme_version":4,"extras":{"tabs":{"items":[]}}}"#).is_err());
    assert!(
        Theme::from_json(r#"{"theme_version":4,"save_slots":{"grid":{"align":"left"}}}"#).is_err()
    );
    assert!(Theme::from_json(
        r#"{"theme_version":4,"hotspots":{"nav_arrows":{"left":{"hover_style":{}}}}}"#
    )
    .is_err());
}

#[test]
fn v3_theme_with_only_track_or_knob_images_gets_no_opt_out() {
    let theme = Theme::from_json(
        r#"{"theme_version":3,"menus":{"slider":{"track_image":"assets/images/t.png","knob_image":"assets/images/k.png"}}}"#,
    )
    .unwrap();
    assert!(theme.menus.slider.settings_art);
    let out = theme.to_json().unwrap();
    assert!(!out.contains("settings_art"), "{out}");
    assert_eq!(
        theme.menus.slider.track_image.as_deref(),
        Some("assets/images/t.png")
    );
    assert_eq!(
        theme.menus.slider.knob_image.as_deref(),
        Some("assets/images/k.png")
    );
    // v4 still validates; migrated art paths are kept, not reset.
    let assets = AssetIndex::from_paths([
        "assets/images/fill.png",
        "assets/images/hover.png",
        "assets/images/active.png",
        "assets/images/frame.png",
        "assets/images/knob_on.png",
        "assets/images/knob_off.png",
        "assets/images/knob_hover.png",
        "assets/images/cf.png",
        "assets/images/arrow.png",
        "assets/images/t.png",
        "assets/images/k.png",
    ]);
    let issues = validate(&theme, &assets);
    assert!(
        !issues
            .iter()
            .any(|issue| issue.severity == vn_core::Severity::Error),
        "{issues:?}"
    );
}
