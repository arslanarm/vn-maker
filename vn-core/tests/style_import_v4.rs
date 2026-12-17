use vn_core::style::{bundled_presets, StylePreset};
use vn_core::theme::{Align, CaptionStyle, TextOutline, TextShadow, Theme};
use vn_core::validate::AssetIndex;

const REMOVED: &str = include_str!("fixtures/style-v3-removed.vnstyle.json");
const CAPTIONS: &str = include_str!("fixtures/style-v3-captions.vnstyle.json");
const SLIDER: &str = include_str!("fixtures/style-v3-slider-art.vnstyle.json");

fn assets() -> AssetIndex {
    AssetIndex::from_paths(["assets/images/theme_panel.png"])
}

#[test]
fn legacy_style_with_removed_fields_imports_cleanly() {
    let preset = StylePreset::from_json(REMOVED).unwrap();
    let patch = preset.theme.to_string();
    for removed in ["hover_style", "items", "align"] {
        assert!(
            !patch.contains(&format!("\"{removed}\"")),
            "{removed}: {patch}"
        );
    }
    assert_eq!(preset.theme["dialogue"]["box"]["color"], "#112233");
    assert_eq!(preset.theme["save_slots"]["grid"]["columns"], 3);
    let applied = preset.apply(&Theme::default(), &assets()).unwrap();
    assert_eq!(applied.theme.dialogue.r#box.color, "#112233");
    assert_eq!(applied.theme.save_slots.grid.columns, 3);
    assert!(applied.issues.is_empty(), "{:?}", applied.issues);
}

#[test]
fn legacy_style_resets_never_visible_values_and_frame_knobs() {
    let preset = StylePreset::from_json(CAPTIONS).unwrap();
    let patch = preset.theme.to_string();
    let caption = preset.theme["captions"]["styles"]["default"]
        .as_object()
        .unwrap();
    for key in [
        "outline",
        "shadow",
        "letter_spacing",
        "line_spacing",
        "align",
    ] {
        assert!(!caption.contains_key(key), "{key}: {patch}");
    }
    for key in [
        "frame_image",
        "frame_slice",
        "max_width",
        "background",
        "opacity",
    ] {
        assert!(!patch.contains(&format!("\"{key}\"")), "{key}: {patch}");
    }
    assert!(preset.theme["hotspots"]["tooltip"]["style"]
        .as_object()
        .unwrap()
        .get("font")
        .is_none());
    assert!(preset.theme["hotspots"]["tooltip"]["style"]
        .as_object()
        .unwrap()
        .get("line_spacing")
        .is_none());
    let applied = preset.apply(&Theme::default(), &assets()).unwrap();
    let theme = applied.theme;
    assert_eq!(theme.captions.styles["default"].size, 44.0);
    assert_eq!(theme.captions.styles["default"].outline, None);
    assert_eq!(theme.captions.styles["default"].shadow, None);
    assert_eq!(theme.captions.styles["default"].align, Align::Center);
    assert_eq!(theme.captions.styles["default"].letter_spacing, 0.0);
    assert_eq!(theme.hotspots.outline.opacity, 1.0);
    assert_eq!(theme.hotspots.tooltip.max_width, 320.0);
    assert_eq!(theme.hotspots.tooltip.style.line_spacing, 0.0);
    assert!(theme.hotspots.progress.background.is_none());
    assert_eq!(theme.hotspots.progress.opacity, 0.85);
    assert_eq!(theme.extras.credits.heading_style.line_spacing, 0.0);
    assert_eq!(theme.extras.credits.body_style.line_spacing, 0.0);
    assert!(theme.extras.achievements.card.thumb.frame_image.is_none());
    assert!(applied.issues.is_empty(), "{:?}", applied.issues);
}

#[test]
fn legacy_style_with_slider_art_keeps_pictures_and_writes_opt_out() {
    let preset = StylePreset::from_json(SLIDER).unwrap();
    assert_eq!(preset.theme["menus"]["slider"]["settings_art"], false);
    assert!(preset.theme["menus"]["checkbox"]
        .get("knob_on_image")
        .is_none());
    assert_eq!(
        preset.theme["menus"]["slider"]["fill_image"],
        "assets/images/theme_panel.png"
    );
    let applied = preset.apply(&Theme::default(), &assets()).unwrap();
    let slider = applied.theme.menus.slider;
    assert!(!slider.settings_art);
    assert_eq!(
        slider.fill_image.as_deref(),
        Some("assets/images/theme_panel.png")
    );
    assert_eq!(
        slider.knob_hover_image.as_deref(),
        Some("assets/images/theme_panel.png")
    );
    assert_eq!(
        slider.knob_active_image.as_deref(),
        Some("assets/images/theme_panel.png")
    );
    assert!(applied.theme.menus.checkbox.knob_on_image.is_none());
    assert!(applied.issues.is_empty(), "{:?}", applied.issues);
}

#[test]
fn bundled_presets_are_unchanged() {
    let bundled = bundled_presets();
    assert_eq!(bundled.len(), 6);
    let files = [
        (
            "classic_night",
            include_str!("../../presets/classic_night.vnstyle.json"),
        ),
        ("paper", include_str!("../../presets/paper.vnstyle.json")),
        (
            "high_contrast",
            include_str!("../../presets/high_contrast.vnstyle.json"),
        ),
        (
            "warm_ink",
            include_str!("../../presets/warm_ink.vnstyle.json"),
        ),
        ("mono", include_str!("../../presets/mono.vnstyle.json")),
        (
            "arcade_blue",
            include_str!("../../presets/arcade_blue.vnstyle.json"),
        ),
    ];
    for (id, text) in files {
        let raw: serde_json::Value = serde_json::from_str(text).unwrap();
        let preset = StylePreset::from_json(text).unwrap();
        assert_eq!(preset.id, id);
        assert!(bundled.iter().any(|item| item == &preset));
        assert_eq!(preset.theme, raw["theme"], "bundled preset {id} changed");
        assert!(!preset.theme.to_string().contains("settings_art"));
    }
}

#[test]
fn v4_export_import_roundtrip_keeps_the_theme_unchanged() {
    let base = Theme::default();
    let mut theme = base.clone();
    theme
        .captions
        .styles
        .insert("default".into(), CaptionStyle::default());
    let caption = theme.captions.styles.get_mut("default").unwrap();
    caption.outline = Some(TextOutline {
        color: "#ffffff".into(),
        width: 6.0,
    });
    caption.shadow = Some(TextShadow {
        color: "#ff4040".into(),
        offset_x: 4.0,
        offset_y: 5.0,
        blur: 8.0,
    });
    caption.align = Align::Left;
    caption.letter_spacing = 3.0;
    caption.line_spacing = 4.0;
    theme.menus.slider.fill_image = Some("assets/images/theme_panel.png".into());
    theme.menus.slider.knob_hover_image = Some("assets/images/theme_panel.png".into());
    theme.menus.slider.knob_active_image = Some("assets/images/theme_panel.png".into());
    theme.extras.achievements.card.thumb.frame_image = Some("assets/images/theme_panel.png".into());
    theme.hotspots.outline.opacity = 0.4;
    theme.hotspots.tooltip.max_width = 400.0;
    theme.extras.credits.heading_style.line_spacing = 5.0;

    for settings_art in [true, false] {
        theme.menus.slider.settings_art = settings_art;
        let preset =
            StylePreset::from_theme(&theme, "v4_roundtrip", "V4 roundtrip", None, None, "MIT")
                .unwrap();
        assert_eq!(
            preset.theme["menus"]["slider"]["settings_art"],
            serde_json::json!(settings_art)
        );
        let text = preset.to_json().unwrap();
        let imported = StylePreset::from_json(&text).unwrap();
        let applied = imported.apply(&base, &assets()).unwrap();
        assert_eq!(applied.theme, theme, "settings_art={settings_art}");
        assert!(applied.issues.is_empty(), "{:?}", applied.issues);
    }
}
