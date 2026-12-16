//! Additive placement fields on theme v3: byte-identical old themes, canonical
//! positioning/toasts round-trip, and structured broken-placement validation.
use vn_core::theme::{parse_error_issue_for, validate, Positioning, Theme, THEME_VERSION};
use vn_core::{AssetIndex, IssueKind, Severity};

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
fn theme_v3_without_placement_is_byte_identical_after_load_and_save() {
    assert_eq!(THEME_VERSION, 3);
    let input = std::fs::read_to_string(fixture("theme-v3-input.json")).unwrap();
    let theme = Theme::from_json(&input).unwrap();
    assert_eq!(theme.theme_version, 3);
    assert!(theme.dialogue.r#box.positioning.is_none());
    assert_eq!(theme.toasts, Default::default());
    assert!(!theme.has_placement());
    let out = theme.to_json().unwrap();
    update("theme-v3-input.json", &out);
    assert_eq!(out, input);
    assert!(out.starts_with("{\n  \"theme_version\": 3,"), "{out}");
    assert!(!out.contains("positioning"));
    assert!(!out.contains("toasts"));
}

#[test]
fn theme_v3_positioning_and_toasts_round_trip_canonically() {
    let input = std::fs::read_to_string(fixture("theme-v3-positioning.json")).unwrap();
    let theme = Theme::from_json(&input).unwrap();
    assert_eq!(theme.theme_version, 3);
    assert!(theme.has_placement());
    let out = theme.to_json().unwrap();
    update("theme-v3-positioning-canonical.json", &out);
    assert_eq!(
        out,
        std::fs::read_to_string(fixture("theme-v3-positioning-canonical.json")).unwrap()
    );
    let reparsed = Theme::from_json(&out).unwrap();
    assert_eq!(reparsed.to_json().unwrap(), out);
    assert_eq!(
        reparsed.dialogue.r#box.positioning,
        Some(Positioning {
            anchor: vn_core::theme::DecorationAnchor::BottomCenter,
            offset: vn_core::theme::Point { x: 0.0, y: 24.0 },
        })
    );
    assert!(out.contains("\"positioning\""));
    assert!(out.contains("\"toasts\""));
    // Default-equal toast fields are omitted from canonical output.
    assert!(!out.contains("\"border_width\": 0"));
}

#[test]
fn broken_positioning_and_toasts_report_structured_reasons() {
    let theme = Theme::from_json(
        &std::fs::read_to_string(fixture("theme-v3-broken-positioning.json")).unwrap(),
    )
    .unwrap();
    let issues = validate(&theme, &AssetIndex::default());
    let find = |field: &str, reason: &str| {
        issues
            .iter()
            .find(|i| {
                i.kind == IssueKind::ThemeValue
                    && i.field == field
                    && i.params.get("reason").map(String::as_str) == Some(reason)
            })
            .unwrap_or_else(|| panic!("missing {field} {reason}: {issues:#?}"))
    };
    let offset = find("dialogue.box.positioning.offset.x", "range");
    assert_eq!(offset.params.get("value").unwrap(), "20000");
    assert_eq!(offset.params.get("min").unwrap(), "-10000");
    assert_eq!(offset.params.get("max").unwrap(), "10000");
    assert_eq!(find("toasts.size", "range").params.get("min").unwrap(), "8");
    assert_eq!(
        find("toasts.radius", "range").params.get("max").unwrap(),
        "200"
    );
    assert_eq!(
        find("toasts.padding", "range").params.get("min").unwrap(),
        "0"
    );
    assert_eq!(
        find("toasts.icon_size", "range").params.get("max").unwrap(),
        "200"
    );
    assert_eq!(
        find("toasts.border_width", "range")
            .params
            .get("max")
            .unwrap(),
        "100"
    );
    assert_eq!(
        find("toasts.color", "color").params.get("value").unwrap(),
        "red"
    );
    assert!(issues.iter().any(|i| i.severity == Severity::Error));

    let error = Theme::from_json(
        r#"{"theme_version":3,"title":{"logo_positioning":{"anchor":"left","offset":{"x":0,"y":0}}}}"#,
    )
    .unwrap_err();
    let issue = parse_error_issue_for(&error);
    assert_eq!(issue.params.get("reason").unwrap(), "enum");
    assert_eq!(issue.params.get("value").unwrap(), "left");
    let allowed = issue.params.get("allowed").unwrap();
    assert!(allowed.contains("top_left"), "{allowed}");
    assert!(allowed.contains("bottom_right"), "{allowed}");
}
