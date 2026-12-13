//! The editor's TS `DEFAULT_THEME` must stay identical to `vn_core::Theme::default()`.
//! Regenerate after an intentional theme-default change:
//!   UPDATE_THEME_FIXTURE=1 cargo test -p vn-editor --test theme_fixture

use std::path::Path;

#[test]
fn default_theme_fixture_matches_vn_core() {
    let actual = serde_json::to_string_pretty(&vn_core::theme::Theme::default()).unwrap() + "\n";
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../ui/src/theme/default-theme.json");
    if std::env::var_os("UPDATE_THEME_FIXTURE").is_some() {
        std::fs::write(&path, &actual).unwrap();
    }
    let expected = std::fs::read_to_string(&path).unwrap_or_default();
    assert_eq!(
        expected, actual,
        "DEFAULT_THEME fixture is stale; regenerate with UPDATE_THEME_FIXTURE=1 cargo test -p vn-editor --test theme_fixture"
    );
}
