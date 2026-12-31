//! VN-Maker export: packs a project into a game bundle.
//!
//! The bundle itself (archive + reader used by the player) lives in
//! `vn_core::bundle`, so `vn-player` never depends on this crate. Here we add
//! the filesystem helper and the media pipeline: MP3 → OGG Vorbis and font
//! subsetting (see `spec/bundle-format`).

mod animations;
pub mod export;
mod font;
pub mod language;
mod media;
pub mod notices;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::letters::{GameLetters, LetterReport, LetterSet};
use vn_core::model::{Exit, Project, Step};

pub use animations::{animation_frame_png, animation_info};
pub use export::{
    export, ExportError, ExportOptions, ExportReport, ExportTarget, TemplateMeta,
    TEMPLATE_META_FILE,
};
pub use font::{coverable_codepoints, UI_TEXT};
pub use vn_core::bundle::{
    Bundle, BundleEntry, BundleError, BundleManifest, BUNDLE_VERSION, FONT_LICENSE_PATH, FONT_PATH,
    MANIFEST_PATH, SECOND_FONT_LICENSE_PATH, SECOND_FONT_PATH,
};

/// Map an editor project format to the minimum player format required by its
/// player-visible content. Explicit (no clamp): a new player-visible format
/// must be added here, and the guard test fails until it is; editor-only format
/// bumps map down (v9 variable names → player v8).
pub fn player_format_version(project_format: u32) -> u32 {
    match project_format {
        // v9 (variable names) and v10 (asset credits) add editor-only data
        // that `player_facing_project` strips. v11 (`keep_layer`) has its own
        // gate, `sprite_layer_version`, asked for only when a step has the
        // mark. So the player still reads v8.
        9..=11 => 8,
        other => other,
    }
}

/// Pure projection of an editor project to the player-facing project stored in
/// `game.vnb`: strips editor-only fields (`variables[].name`) and writes the
/// player format version. Future editor-only fields belong here, in one place.
pub fn player_facing_project(project: &Project) -> Project {
    let mut player = project.clone();
    player.meta.format_version = player_format_version(project.meta.format_version);
    for variable in &mut player.meta.variables {
        variable.name = None;
    }
    player.meta.assets.clear();
    player
}
/// Pure projection of the editor theme to the theme stored in `game.vnb`.
/// Without the asset authors page in the bundle (`has_page` false: the switch
/// is off, or nothing is listed), the page's switch and words go back to their
/// defaults, so the canonical writer omits them and older players read the
/// theme. With the page, the theme is kept as it is (the bundle then needs
/// `asset_credits_screen_version`).
pub fn player_facing_theme(theme: &vn_core::theme::Theme, has_page: bool) -> vn_core::theme::Theme {
    if has_page {
        theme.clone()
    } else {
        theme.without_asset_credits()
    }
}

/// Pinned full font cached by `scripts/fetch-font.sh` (gitignored).
pub const FULL_FONT_PATH: &str = "assets-cache/fonts/NotoSansCJKsc-Regular.otf";
/// SIL OFL 1.1 text for [`FULL_FONT_PATH`].
pub const FULL_FONT_LICENSE_PATH: &str = "assets-cache/fonts/LICENSE";
/// Committed placeholder subset, used when the full font is not cached.
pub const PLACEHOLDER_FONT_PATH: &str = "vn-player/assets/font/NotoSansCJKsc-subset.otf";
/// Licence text for [`PLACEHOLDER_FONT_PATH`].
pub const PLACEHOLDER_LICENSE_PATH: &str = "vn-player/assets/font/OFL.txt";

/// Pinned Noto Sans, the second font: letters the game's own fonts lack (also
/// cached by `scripts/fetch-font.sh`).
pub const SECOND_FONT_SOURCE_PATH: &str = "assets-cache/fonts/NotoSans-Regular.ttf";
/// SIL OFL 1.1 text for [`SECOND_FONT_SOURCE_PATH`].
pub const SECOND_FONT_SOURCE_LICENSE_PATH: &str = "assets-cache/fonts/NotoSans-LICENSE";
/// The font built into the player: it draws a game that ships no font.
const PLAYER_FONT: &[u8] = include_bytes!("../../vn-player/assets/font/NotoSansCJKsc-subset.otf");

/// Where the subset font input came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FontSource {
    /// Full Noto Sans CJK SC from `scripts/fetch-font.sh` (preferred).
    Full,
    /// Committed small placeholder (cannot render arbitrary CJK).
    Placeholder,
}

/// Where the CLI/export runs from: `VN_EXPORT_ROOT` if set, else the current
/// directory. The font cache and the committed placeholder live under it.
pub fn export_root() -> std::path::PathBuf {
    std::env::var_os("VN_EXPORT_ROOT")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_default())
}

/// The font files an export takes letters from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FontFiles {
    pub source: FontSource,
    pub font: PathBuf,
    pub license: PathBuf,
    /// The second font and its licence, when they are there.
    pub second: Option<(PathBuf, PathBuf)>,
}

/// The contents of [`FontFiles`].
#[derive(Clone, Debug, Default)]
pub struct FontBytes {
    pub font: Option<Vec<u8>>,
    pub license: Option<Vec<u8>>,
    pub second: Option<Vec<u8>>,
    pub second_license: Option<Vec<u8>>,
}

impl FontFiles {
    /// The full fonts in `dir`, laid out as `scripts/fetch-font.sh` caches them
    /// (an installed editor carries a copy). `None` without the main font.
    pub fn in_dir(dir: &Path) -> Option<FontFiles> {
        let pair = |font: &str, license: &str| {
            let name = |path: &str| dir.join(path.rsplit('/').next().unwrap_or(path));
            let (font, license) = (name(font), name(license));
            (font.is_file() && license.is_file()).then_some((font, license))
        };
        let (font, license) = pair(FULL_FONT_PATH, FULL_FONT_LICENSE_PATH)?;
        Some(FontFiles {
            source: FontSource::Full,
            font,
            license,
            second: pair(SECOND_FONT_SOURCE_PATH, SECOND_FONT_SOURCE_LICENSE_PATH),
        })
    }

    /// Read every file; the error names the one that can't be read.
    pub fn read(&self) -> Result<FontBytes, (PathBuf, std::io::Error)> {
        let read = |path: &Path| std::fs::read(path).map_err(|error| (path.to_path_buf(), error));
        let (second, second_license) = match &self.second {
            Some((font, license)) => (Some(read(font)?), Some(read(license)?)),
            None => (None, None),
        };
        Ok(FontBytes {
            font: Some(read(&self.font)?),
            license: Some(read(&self.license)?),
            second,
            second_license,
        })
    }
}

/// Pick the fonts the exporter should subset under `base`: the cached full
/// fonts when available, else the committed placeholder. `None` if neither
/// exists.
pub fn discover_fonts(base: impl AsRef<Path>) -> Option<FontFiles> {
    let base = base.as_ref();
    if let Some(files) = FontFiles::in_dir(&base.join("assets-cache/fonts")) {
        return Some(files);
    }
    let font = base.join(PLACEHOLDER_FONT_PATH);
    let license = base.join(PLACEHOLDER_LICENSE_PATH);
    (font.is_file() && license.is_file()).then_some(FontFiles {
        source: FontSource::Placeholder,
        font,
        license,
        second: None,
    })
}

/// The letters of one font file; `None` when it can't be read as a font.
pub fn font_letters(font: &[u8]) -> Option<LetterSet> {
    Some(coverable_codepoints(font).ok()?.into_iter().collect())
}

/// The letters of the default game font: `font`, or the player's built-in one.
pub fn default_font_letters(font: Option<&[u8]>) -> Option<LetterSet> {
    font_letters(font.unwrap_or(PLAYER_FONT))
}

/// The editor project as every credits list needs it: with the author and the
/// licence of each font the theme uses, read from the licence files among
/// `files` (`vn_core::credits::with_font_credits`).
pub fn credited_project<'a>(
    project: &'a Project,
    theme: Option<&vn_core::theme::Theme>,
    files: &BTreeMap<String, Vec<u8>>,
) -> std::borrow::Cow<'a, Project> {
    credited_project_with(project, theme, |path| files.get(path).cloned())
}

/// [`credited_project`] for a project whose files are read when needed.
pub fn credited_project_with<'a>(
    project: &'a Project,
    theme: Option<&vn_core::theme::Theme>,
    read: impl Fn(&str) -> Option<Vec<u8>>,
) -> std::borrow::Cow<'a, Project> {
    use vn_core::credits::{font_licence_credit, theme_font_licences, with_font_credits};
    let licences = theme
        .map(theme_font_licences)
        .unwrap_or_default()
        .into_values()
        .filter_map(|path| {
            let text = read(path)?;
            Some((
                path.to_string(),
                font_licence_credit(&String::from_utf8_lossy(&text)),
            ))
        })
        .collect();
    with_font_credits(project, theme, &licences)
}

/// [`vn_core::letters::check`] for a game as the exporter packs it. `project`
/// is the editor project, with its `assets` credits ([`credited_project`]).
pub fn check_letters(
    project: &Project,
    theme: Option<&vn_core::theme::Theme>,
    screens: Option<&vn_core::screens::Screens>,
    letters: &GameLetters,
) -> LetterReport {
    let mut text = collect_font_text_with_theme(project, theme);
    if let Some(screens) = screens {
        text.push_str(&screens.collect_text());
    }
    let default_theme = vn_core::theme::Theme::default();
    let theme = theme.unwrap_or(&default_theme);
    vn_core::letters::check(project, theme, screens, letters, &text)
}

/// The letters of every font in `files` the theme names, with the default and
/// the second font.
pub(crate) fn packed_letters(
    files: &BTreeMap<String, Vec<u8>>,
    theme: Option<&vn_core::theme::Theme>,
    font: Option<&[u8]>,
    second: Option<&[u8]>,
) -> GameLetters {
    let paths = theme.map(vn_core::letters::font_files).unwrap_or_default();
    GameLetters {
        game: default_font_letters(font),
        second: second.and_then(font_letters),
        files: paths
            .into_iter()
            .filter_map(|path| Some((path.clone(), font_letters(files.get(&path)?)?)))
            .collect(),
    }
}

/// Optional media inputs for [`pack_project_with`].
#[derive(Clone, Copy, Debug, Default)]
pub struct PackOptions<'a> {
    /// Full, unsubsetted font (e.g. Noto Sans CJK SC). Subset to the project's
    /// characters and shipped at [`FONT_PATH`]. `None` packs without a font.
    pub font: Option<&'a [u8]>,
    /// The OFL licence text; required when `font` is set.
    pub font_license: Option<&'a [u8]>,
    /// Full second font (Noto Sans). Subset to the letters the game's other
    /// fonts lack and shipped at [`SECOND_FONT_PATH`], only when there are any.
    pub second_font: Option<&'a [u8]>,
    /// Its OFL licence text; required when `second_font` is set.
    pub second_font_license: Option<&'a [u8]>,
    /// Build for the editor's preview: an empty hotspots step is skipped
    /// instead of rejecting the bundle (export keeps it as an error).
    pub preview: bool,
}

/// Pack a project's files (relative path → bytes) into a `game.vnb` bundle.
/// MP3 audio is transcoded to OGG; no font is embedded (see
/// [`pack_project_with`] to include the subset font).
pub fn pack_project(files: BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>, BundleError> {
    pack_project_with(files, PackOptions::default())
}

/// Like [`pack_project`], plus font subsetting / licence embedding when
/// [`PackOptions::font`] is set.
pub fn pack_project_with(
    mut files: BTreeMap<String, Vec<u8>>,
    options: PackOptions<'_>,
) -> Result<Vec<u8>, BundleError> {
    if files.contains_key(vn_core::credits::ASSET_CREDITS_FILE) {
        return Err(BundleError::ReservedPath {
            path: vn_core::credits::ASSET_CREDITS_FILE.into(),
        });
    }
    let renamed = transcode_mp3s(&mut files)?;
    let full_project = load_project(&files)?;
    let mut theme = match files.get(vn_core::theme::THEME_FILE) {
        Some(bytes) => Some(
            vn_core::theme::Theme::from_json(std::str::from_utf8(bytes).map_err(|_| {
                BundleError::Theme(vn_core::FormatError::Parse {
                    path: vn_core::theme::THEME_FILE.into(),
                    message: "theme.json is not valid UTF-8".into(),
                })
            })?)
            .map_err(BundleError::Theme)?,
        ),
        None => None,
    };
    // The asset authors page is built from the editor-only `assets` credits,
    // so before `player_facing_project` strips them. Without a page the
    // theme loses the page's fields: the bundle stays as an older exporter
    // wrote it and older players open it.
    let credited = credited_project(&full_project, theme.as_ref(), &files);
    let asset_credits = vn_core::credits::asset_credits_screen(&credited, theme.as_ref());
    match &asset_credits {
        Some(text) => {
            files.insert(
                vn_core::credits::ASSET_CREDITS_FILE.into(),
                text.clone().into_bytes(),
            );
        }
        None => {
            if let Some(stripped) = theme
                .as_ref()
                .map(|theme| player_facing_theme(theme, false))
                .filter(|stripped| Some(stripped) != theme.as_ref())
            {
                let text = stripped.to_json().map_err(BundleError::Theme)?;
                files.insert(vn_core::theme::THEME_FILE.into(), text.into_bytes());
                theme = Some(stripped);
            }
        }
    }

    let player_project = player_facing_project(&full_project);
    let player_project_changed = player_project != full_project;
    let mut project = player_project;

    if player_project_changed || !renamed.is_empty() {
        if !renamed.is_empty() {
            rewrite_audio_paths(&mut project, &renamed);
        }
        for (path, text) in project.to_files().map_err(BundleError::from)? {
            files.insert(path, text.into_bytes());
        }
        if !renamed.is_empty() {
            rewrite_screens_audio_paths(&mut files, &renamed)?;
        }
    }

    let screens = match files.get(vn_core::screens::SCREENS_FILE) {
        Some(bytes) if options.font.is_some() || options.second_font.is_some() => {
            let text = std::str::from_utf8(bytes).map_err(|_| {
                BundleError::Screens(vn_core::FormatError::Parse {
                    path: vn_core::screens::SCREENS_FILE.into(),
                    message: "screens.json is not valid UTF-8".into(),
                })
            })?;
            Some(vn_core::screens::Screens::from_json(text).map_err(BundleError::Screens)?)
        }
        _ => None,
    };
    if let Some(second) = options.second_font {
        let letters = packed_letters(&files, theme.as_ref(), options.font, Some(second));
        let needed = check_letters(&credited, theme.as_ref(), screens.as_ref(), &letters).second;
        if !needed.is_empty() {
            let Some(license) = options.second_font_license else {
                return Err(BundleError::Media {
                    path: SECOND_FONT_LICENSE_PATH.into(),
                    message: "the OFL licence text is required when embedding the font".into(),
                });
            };
            let subset =
                font::subset_font_to(second, needed).map_err(|message| BundleError::Media {
                    path: SECOND_FONT_PATH.into(),
                    message,
                })?;
            files.insert(SECOND_FONT_PATH.into(), subset);
            files.insert(SECOND_FONT_LICENSE_PATH.into(), license.to_vec());
        }
    }

    if let Some(font_bytes) = options.font {
        let Some(license) = options.font_license else {
            return Err(BundleError::Media {
                path: FONT_LICENSE_PATH.into(),
                message: "the OFL licence text is required when embedding the font".into(),
            });
        };
        let mut text = collect_font_text_with_theme(&credited, theme.as_ref());
        if let Some(screens) = &screens {
            text.push_str(&screens.collect_text());
        }
        let subset = font::subset_font_for_text(font_bytes, &text).map_err(|message| {
            BundleError::Media {
                path: FONT_PATH.into(),
                message,
            }
        })?;
        files.insert(FONT_PATH.into(), subset);
        files.insert(FONT_LICENSE_PATH.into(), license.to_vec());
    }

    if options.preview {
        vn_core::bundle::pack_preview(&files)
    } else {
        vn_core::bundle::pack(&files)
    }
}

/// Read a project folder from disk and pack it with [`pack_project`].
pub fn pack_project_dir(root: impl AsRef<Path>) -> Result<Vec<u8>, BundleError> {
    pack_project_dir_with(root, PackOptions::default())
}

/// Read a project folder from disk and pack it with [`pack_project_with`].
pub fn pack_project_dir_with(
    root: impl AsRef<Path>,
    options: PackOptions<'_>,
) -> Result<Vec<u8>, BundleError> {
    pack_project_dir_with_overrides(root, &BTreeMap::new(), options)
}

/// Pack a project folder from disk, replacing project JSON files (`project.json`,
/// `theme.json`, `scenes/*`, `characters/*`) with in-memory snapshot bytes.
/// Assets and credits stay on disk; nothing is written to the project folder.
pub fn pack_project_dir_with_overrides(
    root: impl AsRef<Path>,
    overrides: &BTreeMap<String, Vec<u8>>,
    options: PackOptions<'_>,
) -> Result<Vec<u8>, BundleError> {
    let root = root.as_ref();
    let mut files = BTreeMap::new();
    collect_files(root, root, &mut files)?;
    if overrides.contains_key("project.json") {
        files.retain(|path, _| {
            !is_project_json(path)
                && path != vn_core::theme::THEME_FILE
                && path != vn_core::screens::SCREENS_FILE
        });
    }
    for (path, bytes) in overrides {
        if is_project_json(path)
            || path == vn_core::theme::THEME_FILE
            || path == vn_core::screens::SCREENS_FILE
        {
            files.insert(path.clone(), bytes.clone());
        }
    }
    pack_project_with(files, options)
}

fn transcode_mp3s(
    files: &mut BTreeMap<String, Vec<u8>>,
) -> Result<BTreeMap<String, String>, BundleError> {
    let mp3s: Vec<String> = files
        .keys()
        .filter(|path| path.starts_with("assets/") && media::is_mp3_path(path))
        .cloned()
        .collect();

    let mut renamed = BTreeMap::new();
    for path in mp3s {
        let target = media::ogg_path_for(&path);
        if files.contains_key(&target) {
            return Err(BundleError::Media {
                path: path.clone(),
                message: format!("cannot transcode to `{target}`: that file already exists"),
            });
        }
        let source = files
            .get(&path)
            .cloned()
            .expect("path came from the map keys");
        let ogg = media::transcode_mp3_to_ogg(&source).map_err(|message| BundleError::Media {
            path: path.clone(),
            message,
        })?;
        files.remove(&path);
        files.insert(target.clone(), ogg);
        renamed.insert(path, target);
    }
    Ok(renamed)
}

/// Rewrite `screens.json` Jukebox track paths from `.mp3` to the transcoded `.ogg`
/// so validation sees the packed asset and the player plays the converted file.
fn rewrite_screens_audio_paths(
    files: &mut BTreeMap<String, Vec<u8>>,
    renamed: &BTreeMap<String, String>,
) -> Result<(), BundleError> {
    let Some(bytes) = files.get(vn_core::screens::SCREENS_FILE) else {
        return Ok(());
    };
    let text = std::str::from_utf8(bytes).map_err(|_| {
        BundleError::Screens(vn_core::FormatError::Parse {
            path: vn_core::screens::SCREENS_FILE.into(),
            message: "screens.json is not valid UTF-8".into(),
        })
    })?;
    let mut screens = vn_core::screens::Screens::from_json(text).map_err(BundleError::Screens)?;
    let mut changed = false;
    for track in &mut screens.jukebox.tracks {
        if let Some(new) = renamed.get(&track.asset) {
            track.asset = new.clone();
            changed = true;
        }
    }
    if changed {
        let out = screens.to_json().map_err(BundleError::Screens)?;
        files.insert(vn_core::screens::SCREENS_FILE.into(), out.into_bytes());
    }
    Ok(())
}

/// Rewrite `music`/`sound` step asset paths from `.mp3` to the transcoded `.ogg`.
fn rewrite_audio_paths(project: &mut Project, renamed: &BTreeMap<String, String>) {
    for scene in project.scenes.values_mut() {
        for step in &mut scene.steps {
            match step {
                Step::Music {
                    asset: Some(path), ..
                } => {
                    if let Some(new) = renamed.get(path) {
                        *path = new.clone();
                    }
                }
                Step::Sound { asset, .. } => {
                    if let Some(new) = renamed.get(asset) {
                        *asset = new.clone();
                    }
                }
                _ => {}
            }
        }
    }
}

/// The characters the exporter subsets the font for: project text (titles,
/// names, lines, choices) plus [`font::UI_TEXT`]. Used by the tests too.
pub fn collect_font_text(project: &Project) -> String {
    font_text(project)
}

/// Text rendered with theme-controlled styles: every UI string and button
/// label in the theme.
pub fn collect_theme_text(theme: &vn_core::theme::Theme) -> String {
    let mut text = String::new();
    if let Ok(mut value) = serde_json::to_value(&theme.strings) {
        // The asset authors page strings are drawn only on that page; its
        // text comes with the page (see [`collect_font_text_with_theme`]).
        if let Some(headings) = value.get_mut("headings").and_then(|v| v.as_object_mut()) {
            headings.remove("asset_credits");
            headings.remove("other_licences");
        }
        append_json_strings(&value, &mut text);
    }
    for button in &theme.title.buttons {
        if let Some(label) = &button.label {
            text.push_str(label);
            text.push('\n');
        }
    }
    for button in &theme.quick_bar.buttons {
        if let Some(label) = &button.label {
            text.push_str(label);
            text.push('\n');
        }
    }
    text
}

fn append_json_strings(value: &serde_json::Value, out: &mut String) {
    match value {
        serde_json::Value::String(s) => {
            out.push_str(s);
            out.push('\n');
        }
        serde_json::Value::Array(items) => {
            for item in items {
                append_json_strings(item, out);
            }
        }
        serde_json::Value::Object(map) => {
            for item in map.values() {
                append_json_strings(item, out);
            }
        }
        _ => {}
    }
}

/// [`collect_font_text`] plus every other text with a place in the project
/// (hotspot tooltips, lines behind a hotspot), the theme's UI strings and, when
/// the theme turns it on, the asset authors page. `project` is the editor project, with its
/// `assets` credits.
pub fn collect_font_text_with_theme(
    project: &Project,
    theme: Option<&vn_core::theme::Theme>,
) -> String {
    let mut text = font_text(project);
    if let Some(theme) = theme {
        text.push_str(&collect_theme_text(theme));
        text.push_str(&asset_credits_text(project, theme));
    }
    let default_theme = vn_core::theme::Theme::default();
    let theme = theme.unwrap_or(&default_theme);
    for drawn in vn_core::letters::drawn_texts(project, theme, None) {
        text.push_str(&drawn.text);
        text.push('\n');
    }
    text
}

/// Every character on the asset authors page, or "" when there is no page.
pub fn asset_credits_text(project: &Project, theme: &vn_core::theme::Theme) -> String {
    let Some(screen) = vn_core::credits::asset_credits_screen_data(project, Some(theme)) else {
        return String::new();
    };
    let page = vn_core::credits::asset_credits_page(&screen, theme);
    let mut text = format!("{}\n", page.title);
    for block in &page.sections {
        text.push_str(&block.heading);
        text.push('\n');
        text.push_str(&block.body);
        text.push('\n');
    }
    text
}

fn font_text(project: &Project) -> String {
    let mut text = String::new();
    text.push_str(&project.meta.title);
    text.push('\n');
    for character in project.characters.values() {
        text.push_str(&character.display_name);
        text.push('\n');
    }
    for scene in project.scenes.values() {
        text.push_str(&scene.title);
        text.push('\n');
        for step in &scene.steps {
            if let Step::Line {
                speaker,
                text: line,
                ..
            } = step
            {
                if let Some(speaker) = speaker {
                    text.push_str(speaker);
                    text.push(' ');
                }
                text.push_str(&vn_core::rich::plain_text(line));
                text.push('\n');
            }
            if let Step::Choice { options, .. } = step {
                for option in options {
                    text.push_str(&vn_core::rich::plain_text(&option.label));
                    text.push('\n');
                }
            }
        }
        if let Exit::Choice { options } = &scene.exit {
            for option in options {
                text.push_str(&vn_core::rich::plain_text(&option.text));
                text.push('\n');
            }
        }
    }
    text
}

pub(crate) fn load_project(files: &BTreeMap<String, Vec<u8>>) -> Result<Project, BundleError> {
    let mut text_files = Vec::new();
    for (path, bytes) in files {
        if !is_project_json(path) {
            continue;
        }
        let text = String::from_utf8(bytes.clone())
            .map_err(|_| BundleError::Utf8 { path: path.clone() })?;
        text_files.push((path.clone(), text));
    }
    vn_core::from_files(text_files).map_err(BundleError::from)
}

fn is_project_json(path: &str) -> bool {
    path == "project.json"
        || ((path.starts_with("characters/") || path.starts_with("scenes/"))
            && path.ends_with(".json"))
}

pub(crate) fn collect_files(
    root: &Path,
    dir: &Path,
    out: &mut BTreeMap<String, Vec<u8>>,
) -> Result<(), BundleError> {
    let entries = std::fs::read_dir(dir).map_err(|error| BundleError::Io {
        message: format!("{}: {error}", dir.display()),
    })?;
    for entry in entries {
        let entry = entry.map_err(|error| BundleError::Io {
            message: format!("{}: {error}", dir.display()),
        })?;
        let path = entry.path();
        let file_type = entry.file_type().map_err(|error| BundleError::Io {
            message: format!("{}: {error}", path.display()),
        })?;
        if file_type.is_dir() {
            collect_files(root, &path, out)?;
        } else if file_type.is_file() {
            if is_os_junk(path.file_name().and_then(|name| name.to_str())) {
                continue;
            }
            let relative = relative_path(root, &path)?;
            if !should_pack(&relative) {
                continue;
            }
            let bytes = std::fs::read(&path).map_err(|error| BundleError::Io {
                message: format!("{}: {error}", path.display()),
            })?;
            out.insert(relative, bytes);
        }
    }
    Ok(())
}

fn relative_path(root: &Path, path: &Path) -> Result<String, BundleError> {
    let relative = path.strip_prefix(root).map_err(|_| BundleError::Io {
        message: format!("{} is outside {}", path.display(), root.display()),
    })?;
    let parts: Vec<String> = relative
        .components()
        .map(|component| component.as_os_str().to_string_lossy().into_owned())
        .collect();
    Ok(parts.join("/"))
}

fn should_pack(path: &str) -> bool {
    path == "project.json"
        || path == "theme.json"
        || path == vn_core::screens::SCREENS_FILE
        || path.starts_with("characters/")
        || path.starts_with("scenes/")
        || path.starts_with("assets/")
        || path == "CREDITS.md"
        || path == "ASSETS.md"
        // Reserved for the asset authors page: read so the pack refuses it
        // with a plain message instead of dropping it unseen.
        || path == vn_core::credits::ASSET_CREDITS_FILE
}

/// OS metadata that artists' machines drop into asset folders.
fn is_os_junk(name: Option<&str>) -> bool {
    match name {
        None => true,
        Some(name) => {
            name.starts_with('.')
                || name.eq_ignore_ascii_case("Thumbs.db")
                || name.eq_ignore_ascii_case("desktop.ini")
        }
    }
}

/// Crate version.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn exposes_version() {
        assert!(!VERSION.is_empty());
    }

    #[test]
    fn pack_project_dir_with_overrides_uses_snapshot_without_writing_root() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root =
            std::env::temp_dir().join(format!("vn-export-snap-{}-{unique}", std::process::id()));
        std::fs::create_dir_all(root.join("scenes")).unwrap();
        std::fs::create_dir_all(root.join("assets")).unwrap();
        std::fs::write(
            root.join("project.json"),
            r#"{"format_version":1,"title":"Disk","start_scene":"s"}"#,
        )
        .unwrap();
        std::fs::write(root.join("scenes/s.json"), r#"{"id":"s","title":"DiskScene","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#).unwrap();
        std::fs::write(root.join("assets/a.bin"), b"asset").unwrap();
        let mut overrides = BTreeMap::new();
        overrides.insert(
            "project.json".into(),
            br#"{"format_version":1,"title":"Memory","start_scene":"s"}"#.to_vec(),
        );
        overrides.insert("scenes/s.json".into(), br#"{"id":"s","title":"MemoryScene","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#.to_vec());
        let packed =
            pack_project_dir_with_overrides(&root, &overrides, PackOptions::default()).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
        assert_eq!(bundle.project().meta.title, "Memory");
        assert_eq!(bundle.project().scenes["s"].title, "MemoryScene");
        assert_eq!(
            bundle.asset("assets/a.bin").unwrap(),
            Some(b"asset".to_vec())
        );
        assert!(std::fs::read_to_string(root.join("project.json"))
            .unwrap()
            .contains("Disk"));
        assert!(!root.join("theme.json").exists());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn pack_project_dir_overrides_keep_screens_and_omit_empty_screens() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "vn-export-screens-override-{}-{unique}",
            std::process::id()
        ));
        std::fs::create_dir_all(root.join("scenes")).unwrap();
        std::fs::write(
            root.join("project.json"),
            r#"{"format_version":1,"title":"Disk","start_scene":"s"}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("scenes/s.json"),
            r#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#,
        )
        .unwrap();
        let mut project_only = BTreeMap::new();
        project_only.insert(
            "project.json".into(),
            br#"{"format_version":1,"title":"Memory","start_scene":"s"}"#.to_vec(),
        );
        project_only.insert(
            "scenes/s.json".into(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0,"y":0},"steps":[],"exit":{"type":"end"}}"#
                .to_vec(),
        );
        // Project override + no screens override and no file on disk: no screens.json.
        let without =
            pack_project_dir_with_overrides(&root, &project_only, PackOptions::default()).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&without).unwrap();
        assert!(bundle.screens().is_none());
        assert!(!root.join("screens.json").exists());

        let mut with_screens = project_only.clone();
        with_screens.insert(
            "screens.json".into(),
            br#"{"screens_version":1,"help":[{"id":"keys","title":"Keys","rows":[{"keys":"H","action":"Hide"}]}]}"#.to_vec(),
        );
        let packed =
            pack_project_dir_with_overrides(&root, &with_screens, PackOptions::default()).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
        assert_eq!(bundle.project().meta.title, "Memory");
        let screens = bundle.screens().expect("override screens.json is packed");
        assert_eq!(screens.help[0].title, "Keys");
        assert!(!root.join("screens.json").exists());

        // A stale on-disk screens.json is dropped when the snapshot has no screens content.
        std::fs::write(
            root.join("screens.json"),
            br#"{"screens_version":1,"splash":[{"id":"disk","text":"Disk"}]}"#,
        )
        .unwrap();
        let packed =
            pack_project_dir_with_overrides(&root, &project_only, PackOptions::default()).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&packed).unwrap();
        assert!(bundle.screens().is_none());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn pack_project_dir_skips_os_junk() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root =
            std::env::temp_dir().join(format!("vn-export-junk-{}-{unique}", std::process::id()));
        let assets = root.join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        std::fs::create_dir_all(root.join("scenes")).unwrap();
        std::fs::write(
            root.join("project.json"),
            r#"{"format_version":1,"title":"T","start_scene":"s"}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("scenes/s.json"),
            r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#,
        )
        .unwrap();
        std::fs::write(assets.join("bg.png"), b"png").unwrap();
        std::fs::write(assets.join(".DS_Store"), b"junk").unwrap();
        std::fs::write(assets.join("Thumbs.db"), b"junk").unwrap();
        std::fs::write(assets.join("._bg.png"), b"junk").unwrap();

        let bytes = pack_project_dir(&root).unwrap();
        let bundle = Bundle::open(&bytes).unwrap();
        assert_eq!(
            bundle.asset("assets/bg.png").unwrap(),
            Some(b"png".to_vec())
        );
        assert_eq!(bundle.asset("assets/.DS_Store").unwrap(), None);
        assert_eq!(bundle.asset("assets/Thumbs.db").unwrap(), None);
        assert_eq!(bundle.asset("assets/._bg.png").unwrap(), None);

        std::fs::remove_dir_all(&root).unwrap();
    }
}
