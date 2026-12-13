//! Headless trace reports scene fades from the theme (no window).

use std::collections::BTreeMap;

use vn_core::bundle::Bundle;
use vn_player::headless::run;

fn bundle_with_theme(theme: &str) -> Bundle {
    let mut files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    files.insert(
        "project.json".into(),
        br#"{"format_version":1,"title":"Fade","start_scene":"s"}"#.to_vec(),
    );
    files.insert(
        "scenes/s.json".into(),
        br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"type":"background","asset":"assets/images/bg.png"},
            {"type":"line","text":"hi"}
        ],"exit":{"type":"end"}}"#
            .to_vec(),
    );
    files.insert("assets/images/bg.png".into(), b"png".to_vec());
    files.insert("theme.json".into(), theme.as_bytes().to_vec());
    let packed = vn_core::bundle::pack(&files).expect("project packs");
    Bundle::open(&packed).expect("bundle opens")
}

#[test]
fn theme_fade_appears_in_the_headless_trace() {
    let bundle = bundle_with_theme(
        r##"{"theme_version":1,"transitions":{"scene_fade_ms":500,"color":"#112233"}}"##,
    );
    let report = run(&bundle, None, &[]).expect("run");
    let text = report.text();
    assert!(text.contains("fade 500ms #112233"), "{text}");
}

#[test]
fn no_fade_when_the_theme_disables_it() {
    let bundle = bundle_with_theme(r#"{"theme_version":1}"#);
    let report = run(&bundle, None, &[]).expect("run");
    assert!(!report.text().contains("fade"), "{}", report.text());
}
