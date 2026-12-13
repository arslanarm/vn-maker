//! Windowless check that the demo's long Unicode line really paginates, using
//! the real advance widths of the bundled outline font.

use std::collections::BTreeMap;
use std::path::PathBuf;

use read_fonts::{FontRef, TableProvider};
use vn_core::{Project, Step};
use vn_player::layout;

fn demo_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo")
}

fn demo_project() -> Project {
    let root = demo_dir();
    let mut files = BTreeMap::new();
    for path in [
        "project.json",
        "characters/anna.json",
        "scenes/rooftop.json",
        "scenes/talk.json",
        "scenes/hallway.json",
    ] {
        files.insert(
            path.to_string(),
            std::fs::read_to_string(root.join(path)).unwrap(),
        );
    }
    Project::from_files(files).unwrap()
}

#[test]
fn demo_long_unicode_line_paginates_with_the_bundled_font() {
    let project = demo_project();
    let line = project
        .scene("rooftop")
        .unwrap()
        .steps
        .iter()
        .find_map(|step| match step {
            Step::Line {
                speaker: Some(speaker),
                text,
                ..
            } if speaker == "anna" && text.contains("你好") => Some(text.clone()),
            _ => None,
        })
        .expect("demo has a long Anna line with CJK text");

    let font_bytes = include_bytes!("../assets/font/NotoSansCJKsc-subset.otf");
    let font = FontRef::new(font_bytes).unwrap();
    let units_per_em = font.head().unwrap().units_per_em() as f32;
    let cmap = font.cmap().unwrap();
    let hmtx = font.hmtx().unwrap();
    let scale = layout::TEXT_SIZE as f32 / units_per_em;
    let measure = |text: &str| -> f32 {
        text.chars()
            .map(|character| match cmap.map_codepoint(character) {
                Some(glyph) => hmtx.advance(glyph).unwrap_or(0) as f32 * scale,
                None => units_per_em * 0.5 * scale,
            })
            .sum()
    };

    // Runtime dialogue width at the default 1280 px window.
    let max_width = layout::dialogue_width(1280.0);
    let max_lines = layout::text_max_lines(true);
    assert_eq!(max_lines, 3, "a named line fits 3 text lines");

    let pages = layout::paginate_with(&line, max_width, max_lines, measure);
    assert!(
        pages.len() >= 2,
        "expected the long Anna line to need at least 2 pages, got {}",
        pages.len()
    );
}
