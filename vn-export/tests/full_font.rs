//! Full Noto Sans CJK SC as the subsetting source (needs `scripts/fetch-font.sh`).
//!
//! Skips with a clear message when the pinned font is not cached; CI runs the
//! fetch script before the tests.

use std::path::PathBuf;
use std::time::Instant;

use read_fonts::{FontRef, TableProvider};
use vn_export::{
    collect_font_text, coverable_codepoints, pack_project_dir_with, Bundle, PackOptions, FONT_PATH,
    FULL_FONT_LICENSE_PATH, FULL_FONT_PATH,
};

fn repo_path(path: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join(path)
}

fn demo_dir() -> PathBuf {
    repo_path("examples/demo")
}

#[test]
fn full_font_subsets_the_demo_and_measures() {
    let font_path = repo_path(FULL_FONT_PATH);
    let licence_path = repo_path(FULL_FONT_LICENSE_PATH);
    if !font_path.exists() || !licence_path.exists() {
        eprintln!(
            "skipped: full font not cached; run `scripts/fetch-font.sh` \
             (expected {FULL_FONT_PATH})"
        );
        return;
    }
    let font = std::fs::read(&font_path).unwrap();
    let licence = std::fs::read(&licence_path).unwrap();

    // The full font can render CJK the placeholder cannot.
    let coverable = coverable_codepoints(&font).unwrap();
    assert!(coverable.contains(&u32::from('龍')));
    assert!(coverable.contains(&u32::from('ё')));

    let started = Instant::now();
    let bytes = pack_project_dir_with(
        demo_dir(),
        PackOptions {
            font: Some(&font),
            font_license: Some(&licence),
            preview: false,
            ..Default::default()
        },
    )
    .unwrap();
    let elapsed = started.elapsed();
    let bundle = Bundle::open(&bytes).unwrap();
    let subset = bundle
        .asset(FONT_PATH)
        .expect("subset font in bundle")
        .unwrap();

    assert!(
        subset.len() < font.len() / 10,
        "subset {} bytes should be far smaller than {}",
        subset.len(),
        font.len()
    );
    let font_ref = FontRef::new(&subset).unwrap();
    let cmap = font_ref.cmap().unwrap();
    let text = collect_font_text(bundle.project());
    for character in text.chars().filter(|c| !c.is_control()) {
        assert!(
            cmap.map_codepoint(character).is_some(),
            "demo subset is missing {character:?}"
        );
    }

    eprintln!(
        "full-font demo subset: {} bytes (full {}), pack+subset took {:?}",
        subset.len(),
        font.len(),
        elapsed
    );
    assert!(!subset.is_empty());
}
