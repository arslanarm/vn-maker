//! The font files the editor gives to the preview and to exported games, and
//! the letters they have.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use vn_core::letters::{GameLetters, LetterSet};
use vn_core::theme::Theme;
use vn_export::{discover_fonts, FontBytes, FontFiles, FontSource};

/// Where the installer puts the fonts (`scripts/tauri-build.mjs`).
static INSTALLED: OnceLock<PathBuf> = OnceLock::new();

/// Called once at startup with the application's resource folder.
pub fn set_resource_dir(resource_dir: &Path) {
    let _ = INSTALLED.set(resource_dir.join("fonts"));
}

/// The full fonts from the first place that has them, else the small committed
/// one. An installed editor has its own copy; a checkout has the cache of
/// `scripts/fetch-font.sh`. `VN_EXPORT_ROOT` overrides both.
fn pick(installed: Option<&Path>, roots: &[PathBuf]) -> Option<FontFiles> {
    let mut found: Vec<FontFiles> = installed
        .and_then(FontFiles::in_dir)
        .into_iter()
        .chain(roots.iter().filter_map(discover_fonts))
        .collect();
    let full = found
        .iter()
        .position(|files| files.source == FontSource::Full)
        .unwrap_or(0);
    (full < found.len()).then(|| found.swap_remove(full))
}

pub fn find() -> Option<FontFiles> {
    if std::env::var_os("VN_EXPORT_ROOT").is_some() {
        return pick(None, &[vn_export::export_root()]);
    }
    let mut roots = vec![std::env::current_dir().unwrap_or_default()];
    if cfg!(debug_assertions) {
        roots.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."));
    }
    pick(INSTALLED.get().map(PathBuf::as_path), &roots)
}

/// The fonts' contents; empty when there are none or one can't be read.
pub fn bytes() -> FontBytes {
    find()
        .and_then(|files| files.read().ok())
        .unwrap_or_default()
}

/// Length and time of a file when its letters were read.
type Stamp = (u64, Option<SystemTime>);
type KnownLetters = HashMap<PathBuf, (Stamp, Option<LetterSet>)>;

/// The letters of a font file. A file is read again only when it changes: the
/// game font is 16 MB and «Problems» asks after every edit.
fn letters_of(path: &Path) -> Option<LetterSet> {
    static KNOWN: OnceLock<Mutex<KnownLetters>> = OnceLock::new();
    let meta = std::fs::metadata(path).ok()?;
    let stamp = (meta.len(), meta.modified().ok());
    let known = KNOWN.get_or_init(Default::default);
    if let Some((_, letters)) = known
        .lock()
        .unwrap()
        .get(path)
        .filter(|(read, _)| *read == stamp)
    {
        return letters.clone();
    }
    let letters = vn_export::font_letters(&std::fs::read(path).ok()?);
    known
        .lock()
        .unwrap()
        .insert(path.to_path_buf(), (stamp, letters.clone()));
    letters
}

/// The letters a game of this project can show, for `vn_core::letters`.
pub fn game_letters(root: &Path, theme: Option<&Theme>) -> GameLetters {
    let files = find();
    let own = theme.map(vn_core::letters::font_files).unwrap_or_default();
    GameLetters {
        game: match &files {
            Some(files) => letters_of(&files.font),
            None => vn_export::default_font_letters(None),
        },
        second: files
            .and_then(|files| files.second)
            .and_then(|(font, _)| letters_of(&font)),
        files: own
            .into_iter()
            .filter(|path| vn_core::validate::is_valid_asset_path(path))
            .filter_map(|path| {
                let letters = letters_of(&root.join(&path))?;
                Some((path, letters))
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vn-fonts-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn put(path: PathBuf) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"x").unwrap();
    }

    #[test]
    fn installed_fonts_come_first_and_a_full_font_beats_the_small_one() {
        let dir = scratch("pick");
        let installed = dir.join("resources/fonts");
        let checkout = dir.join("checkout");
        assert_eq!(
            pick(Some(&installed), std::slice::from_ref(&checkout)),
            None
        );

        put(checkout.join(vn_export::PLACEHOLDER_FONT_PATH));
        put(checkout.join(vn_export::PLACEHOLDER_LICENSE_PATH));
        let small = pick(Some(&installed), std::slice::from_ref(&checkout)).unwrap();
        assert_eq!(small.source, FontSource::Placeholder);

        for name in [
            "NotoSansCJKsc-Regular.otf",
            "LICENSE",
            "NotoSans-Regular.ttf",
            "NotoSans-LICENSE",
        ] {
            put(installed.join(name));
        }
        let full = pick(Some(&installed), std::slice::from_ref(&checkout)).unwrap();
        assert_eq!(full.source, FontSource::Full);
        assert_eq!(full.font, installed.join("NotoSansCJKsc-Regular.otf"));
        assert_eq!(
            full.second.unwrap().0,
            installed.join("NotoSans-Regular.ttf")
        );
        // The working folder's small font does not hide a full one elsewhere.
        let other = dir.join("other");
        put(other.join(vn_export::FULL_FONT_PATH));
        put(other.join(vn_export::FULL_FONT_LICENSE_PATH));
        let full = pick(None, &[checkout, other.clone()]).unwrap();
        assert_eq!(full.font, other.join(vn_export::FULL_FONT_PATH));
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn letters_are_read_again_when_the_file_changes() {
        let dir = scratch("letters");
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let font = dir.join("font.otf");
        std::fs::copy(repo.join(vn_export::PLACEHOLDER_FONT_PATH), &font).unwrap();
        assert!(!letters_of(&font).unwrap().contains('№'));
        let demo = "examples/demo/assets/fonts/LiberationSerif-Regular.ttf";
        std::fs::copy(repo.join(demo), &font).unwrap();
        assert!(letters_of(&font).unwrap().contains('№'));
        std::fs::remove_dir_all(dir).ok();
    }
}
