//! Font subsetting for the bundle: keep only the characters the project uses
//! plus a fixed UI set.
//!
//! Uses `skera` (MIT OR Apache-2.0), the fontations subsetter, which supports
//! TrueType and CFF1/CFF2 outlines (Noto Sans CJK SC is CFF/OTF). The full font
//! is never committed to the repo; the caller supplies its bytes (see
//! `spec/bundle-format`).

use std::collections::BTreeSet;

use read_fonts::collections::IntSet;
use read_fonts::types::{GlyphId, NameId, Tag};
use read_fonts::{FontRef, TableProvider};
use skera::{subset_font, Plan, SubsetFlags};

/// Extra characters the player's own UI needs, independent of project text:
/// printable ASCII, basic Cyrillic, common CJK punctuation and menu words.
pub const UI_TEXT: &str = concat!(
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
    " .,!?:;'\"()[]{}<>/\\|_-+=@#$%&*~`^",
    "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ",
    "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
    "、。，！？「」『』（）【】…—–・「」",
    " Save Load Settings Backlog Auto Skip Continue Resume Title Menu",
    " New Game Quit Volume Music Sound Text speed On Off Yes No Next",
    " Previous Return",
);

/// Every Unicode code point the font maps to a glyph (its best cmap subtable).
/// Used to feed `vn_core::letters`; an unreadable font is an error.
pub fn coverable_codepoints(font: &[u8]) -> Result<BTreeSet<u32>, String> {
    let font_ref = FontRef::new(font).map_err(|error| error.to_string())?;
    let cmap = font_ref.cmap().map_err(|error| error.to_string())?;
    let Some((_, _, subtable)) = cmap.best_subtable() else {
        return Ok(BTreeSet::new());
    };
    Ok(subtable.iter().map(|(codepoint, _)| codepoint).collect())
}

/// Subset `font` to the characters in `text` (and [`UI_TEXT`]).
pub fn subset_font_for_text(font: &[u8], text: &str) -> Result<Vec<u8>, String> {
    subset_font_to(font, text.chars().chain(UI_TEXT.chars()))
}

/// Subset `font` to `letters` only.
pub fn subset_font_to(
    font: &[u8],
    letters: impl IntoIterator<Item = char>,
) -> Result<Vec<u8>, String> {
    let font_ref = FontRef::new(font).map_err(|error| error.to_string())?;

    let mut unicodes = IntSet::<u32>::empty();
    for character in letters {
        unicodes.insert(character as u32);
    }

    let no_glyphs = IntSet::<GlyphId>::empty();
    let no_tables = IntSet::<Tag>::empty();
    let all_scripts = IntSet::<Tag>::all();
    let all_features = IntSet::<Tag>::all();
    let all_name_ids = IntSet::<NameId>::all();
    let all_languages = IntSet::<u16>::all();

    let plan = Plan::new(
        &no_glyphs,
        &unicodes,
        &font_ref,
        SubsetFlags::SUBSET_FLAGS_DEFAULT,
        &no_tables,
        &all_scripts,
        &all_features,
        &all_name_ids,
        &all_languages,
    );
    subset_font(&font_ref, &plan).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_text_has_the_expected_scripts() {
        assert!(UI_TEXT.contains('A'));
        assert!(UI_TEXT.contains('Ж'));
        assert!(UI_TEXT.contains('。'));
    }
}
