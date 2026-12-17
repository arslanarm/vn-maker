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
