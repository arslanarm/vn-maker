//! Quick-menu tooltips are theme strings (#42n8iv8k): `strings.quick.*_tooltip`.

use vn_core::theme::{QuickStrings, Theme};
use vn_core::AssetIndex;

#[test]
fn defaults_are_the_texts_the_player_had_built_in_and_are_not_written() {
    let quick = QuickStrings::default();
    assert_eq!(quick.back_tooltip, "Back (PageUp)");
    assert_eq!(quick.backlog_tooltip, "Backlog");
    assert_eq!(quick.skip_tooltip, "Skip read text (hold Ctrl)");
    assert_eq!(quick.auto_tooltip, "Auto-advance");
    assert_eq!(quick.save_tooltip, "Save game");
    assert_eq!(quick.load_tooltip, "Load game");
    assert_eq!(quick.quicksave_tooltip, "Quick save (F5)");
    assert_eq!(quick.quickload_tooltip, "Quick load (F9)");
    assert_eq!(quick.settings_tooltip, "Settings (Esc)");
    assert_eq!(quick.show_hotspots_tooltip, "Show hotspots");
    assert_eq!(quick.hint_tooltip, "Hint");

    let theme = Theme::default();
    assert!(!theme.has_quick_tooltip_strings());
    let text = theme.to_json().unwrap();
    assert!(!text.contains("_tooltip"), "{text}");
}

#[test]
fn a_changed_tooltip_is_written_alone_and_round_trips() {
    let mut theme = Theme::default();
    theme.strings.quick.quicksave_tooltip = "Быстрое сохранение (F5)".into();
    assert!(theme.has_quick_tooltip_strings());

    let text = theme.to_json().unwrap();
    assert!(
        text.contains("\"quicksave_tooltip\": \"Быстрое сохранение (F5)\""),
        "{text}"
    );
    assert_eq!(text.matches("_tooltip").count(), 1, "{text}");

    let back = Theme::from_json(&text).unwrap();
    assert_eq!(back, theme);
    assert_eq!(back.to_json().unwrap(), text);
}

#[test]
fn an_older_theme_reads_and_writes_unchanged() {
    let old = r#"{"theme_version": 4, "strings": {"quick": {"quicksave": "Б.сохр."}}}"#;
    let theme = Theme::from_json(old).unwrap();
    assert_eq!(theme.strings.quick.quicksave_tooltip, "Quick save (F5)");
    assert!(!theme.has_quick_tooltip_strings());
    assert!(!theme.to_json().unwrap().contains("_tooltip"));
}

#[test]
fn tooltips_are_limited_like_the_other_game_words() {
    let mut theme = Theme::default();
    theme.strings.quick.skip_tooltip = "x".repeat(201);
    let issues = vn_core::theme::validate(&theme, &AssetIndex::new());
    assert!(
        issues
            .iter()
            .any(|issue| issue.field == "strings.quick.skip_tooltip"),
        "{issues:?}"
    );

    theme.strings.quick.skip_tooltip = "x".repeat(200);
    assert!(vn_core::theme::validate(&theme, &AssetIndex::new()).is_empty());
}
