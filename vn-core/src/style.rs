//! `.vnstyle.json` v1 style presets: metadata plus a JSON look patch.
//!
//! Style files never carry binary assets or fonts; their theme patch may only
//! reference project assets/fonts paths, which the project validator checks
//! when the style is applied.
//!
//! A user style that includes `toasts.positioning` or any `*_positioning`
//! field counts as placement for export: it triggers the narrow
//! `placement_version` template gate. The six bundled presets use no
//! positioning fields.
//!
//! `merge_theme_patch` merges objects leaf-wise; arrays (such as
//! `title.decorations` / `menus.chrome.decorations`) are replaced as a whole.
//!
//! **What a style owns** (#cy9e4fyb): every look field it carries — colours,
//! sizes, layout — and the frames its words sit on (button, box, plate, tab,
//! card, arrow, slider pictures): a built-in style clears inherited frames so
//! its text colours stay readable. It also owns any file it brings itself.
//! **What stays the artist's:** the pictures, sounds and fonts that are the
//! game's own (`artist_file_fields`: title background, logo and music, menu
//! backgrounds, window icon, UI sounds, custom fonts). A style's `null` there
//! means "no file of mine", never "erase yours": only a style that brings its
//! own file replaces the artist's. While the title's picture stays, so do the
//! colours of the title and the line under it (#mnxgnegh): they were chosen
//! for that picture.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::{FormatError, Result};
use crate::model::is_valid_id;
use crate::theme::{validated_asset_color_paths, Theme, THEME_VERSION};
use crate::validate::{AssetIndex, Issue};

pub const STYLE_FILE: &str = "style.vnstyle.json";
pub const STYLE_VERSION: u32 = 1;
pub const MAX_STYLE_BYTES: usize = 256 * 1024;
pub const MAX_STYLE_NAME_CHARS: usize = 80;
pub const MAX_STYLE_DESCRIPTION_CHARS: usize = 200;
pub const MAX_STYLE_AUTHOR_CHARS: usize = 80;
pub const STYLE_LICENSES: [&str; 6] = [
    "CC0-1.0",
    "CC-BY-4.0",
    "CC-BY-SA-4.0",
    "MIT",
    "Apache-2.0",
    "personal",
];

/// Theme sections that carry look/placement fields. `theme_version` and
/// `strings` (content words) are deliberately excluded.
const LOOK_SECTIONS: [&str; 17] = [
    "screen",
    "fonts",
    "dialogue",
    "title",
    "menus",
    "quick_bar",
    "choices",
    "toasts",
    "save_slots",
    "transitions",
    "options",
    "extras",
    "help",
    "splash",
    "hotspots",
    "captions",
    "inserts",
];

/// Paths that change project-level structure/resolution rather than look.
const FORBIDDEN_PATHS: [&str; 4] = [
    "screen.base_width",
    "screen.base_height",
    "screen.scaling",
    "screen.icon",
];

/// Structural lists (which buttons/options/tabs exist) belong to the project
/// or to the Add-element palette, not to style patches.
const FORBIDDEN_PREFIXES: [&str; 4] = [
    "title.buttons",
    "quick_bar.buttons",
    "options.groups",
    "options.tabs.items",
];

const CONTENT_KEYS: [&str; 6] = [
    "label",
    "label_key",
    "title_key",
    "window_title",
    "locked_text",
    "format",
];

fn default_style_version() -> u32 {
    STYLE_VERSION
}

fn default_theme_patch() -> Value {
    Value::Object(Map::new())
}

/// Legacy (marker-era) v4 files carry `menus.slider.settings_art` without
/// metadata `theme_version`; keep that only as a fallback for absent metadata.
fn style_patch_has_v4_marker(patch: &Value) -> bool {
    patch
        .get("menus")
        .and_then(|menus| menus.get("slider"))
        .and_then(Value::as_object)
        .is_some_and(|slider| slider.contains_key("settings_art"))
}

fn effective_style_theme_version(metadata: Option<u32>, patch: &Value) -> Result<u32> {
    if let Some(version) = metadata {
        if version > THEME_VERSION {
            return Err(parse_error(format!(
                "theme_version {version} is newer than this editor supports (v{THEME_VERSION})"
            )));
        }
        return Ok(version);
    }
    if style_patch_has_v4_marker(patch) {
        return Ok(4);
    }
    Ok(3)
}

/// Apply project theme migrations to a style look patch (`theme::migrate` is
/// the single source of the v3→v4 and future rules).
pub fn migrate_style_patch(patch: Value, from: u32) -> Result<Value> {
    if !patch.is_object() || from >= THEME_VERSION {
        return Ok(patch);
    }
    let mut migrated = crate::theme::migrate(patch, from)?;
    if let Some(object) = migrated.as_object_mut() {
        object.remove("theme_version");
    }
    Ok(migrated)
}

fn reject_style_theme_version(patch: &Value) -> Result<()> {
    if patch.get("theme_version").is_some() {
        return Err(FormatError::StyleForbiddenKey {
            key: "theme_version".into(),
        });
    }
    Ok(())
}

fn parse_error(message: impl Into<String>) -> FormatError {
    FormatError::Parse {
        path: STYLE_FILE.into(),
        message: message.into(),
    }
}

fn serialize_error(message: impl Into<String>) -> FormatError {
    FormatError::Serialize {
        path: STYLE_FILE.into(),
        message: message.into(),
    }
}

/// One `.vnstyle.json` v1 style preset.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct StylePreset {
    #[serde(default = "default_style_version")]
    pub style_version: u32,
    /// Theme version the look patch was exported against. Absent in pre-v4
    /// files: those are migrated from v3, unless the v4 marker is present.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme_version: Option<u32>,
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    pub license: String,
    #[serde(default = "default_theme_patch")]
    #[cfg_attr(feature = "ts", ts(type = "Record<string, unknown>"))]
    pub theme: Value,
}

/// Result of applying a style preset over a base theme.
#[derive(Clone, Debug, PartialEq)]
pub struct StyleApplication {
    pub theme: Theme,
    /// All `theme::validate` issues for the merged theme against the project.
    pub issues: Vec<Issue>,
    /// The artist's files the style leaves as they are, by theme field.
    pub kept: Vec<String>,
    /// The artist's files the style swaps for its own, by theme field.
    pub replaced: Vec<String>,
}

impl StylePreset {
    /// Parse, shape-check and validate metadata + look-patch keys.
    pub fn from_json(text: &str) -> Result<StylePreset> {
        if text.len() > MAX_STYLE_BYTES {
            return Err(FormatError::StyleTooLarge {
                bytes: text.len(),
                max_bytes: MAX_STYLE_BYTES,
            });
        }
        let value: Value =
            serde_json::from_str(text).map_err(|error| parse_error(error.to_string()))?;
        if !value.is_object() {
            return Err(parse_error("style file must be a JSON object"));
        }
        let mut preset: StylePreset =
            serde_json::from_value(value).map_err(|error| parse_error(error.to_string()))?;
        reject_style_theme_version(&preset.theme)?;
        let from = effective_style_theme_version(preset.theme_version, &preset.theme)?;
        preset.theme = migrate_style_patch(preset.theme, from)?;
        preset.theme_version = Some(THEME_VERSION);
        preset.validate_schema()?;
        Ok(preset)
    }

    /// Canonical pretty JSON with sorted keys, trailing newline.
    pub fn to_json(&self) -> Result<String> {
        self.validate_schema()?;
        let mut preset = self.clone();
        if preset.theme_version.is_none() {
            preset.theme_version = Some(THEME_VERSION);
        }
        let mut text = serde_json::to_string_pretty(&preset)
            .map_err(|error| serialize_error(error.to_string()))?;
        text.push('\n');
        Ok(text)
    }

    /// Schema checks shared by parse, write and apply.
    pub fn validate_schema(&self) -> Result<()> {
        if self.style_version != STYLE_VERSION {
            return Err(parse_error(format!(
                "style_version {} is not supported; expected {STYLE_VERSION}",
                self.style_version
            )));
        }
        if !is_valid_id(&self.id) {
            return Err(parse_error(format!(
                "id `{}` must match [a-z0-9_]+",
                self.id
            )));
        }
        let name = self.name.trim();
        if name.is_empty() {
            return Err(parse_error("name must not be empty"));
        }
        if name.chars().count() > MAX_STYLE_NAME_CHARS {
            return Err(parse_error(format!(
                "name must be at most {MAX_STYLE_NAME_CHARS} characters"
            )));
        }
        if let Some(description) = &self.description {
            if description.chars().count() > MAX_STYLE_DESCRIPTION_CHARS {
                return Err(parse_error(format!(
                    "description must be at most {MAX_STYLE_DESCRIPTION_CHARS} characters"
                )));
            }
        }
        if let Some(author) = &self.author {
            if author.chars().count() > MAX_STYLE_AUTHOR_CHARS {
                return Err(parse_error(format!(
                    "author must be at most {MAX_STYLE_AUTHOR_CHARS} characters"
                )));
            }
        }
        if !STYLE_LICENSES.contains(&self.license.as_str()) {
            return Err(parse_error(format!(
                "license `{}` must be one of: {}",
                self.license,
                STYLE_LICENSES.join(", ")
            )));
        }
        reject_style_theme_version(&self.theme)?;
        let from = effective_style_theme_version(self.theme_version, &self.theme)?;
        let patch = migrate_style_patch(self.theme.clone(), from)?;
        validate_look_patch(&patch)?;
        validate_patch_shape(&patch)?;
        Ok(())
    }

    /// Export a theme's non-default look delta as a style preset.
    pub fn from_theme(
        theme: &Theme,
        id: &str,
        name: &str,
        description: Option<&str>,
        author: Option<&str>,
        license: &str,
    ) -> Result<StylePreset> {
        let preset = StylePreset {
            style_version: STYLE_VERSION,
            theme_version: Some(THEME_VERSION),
            id: id.to_string(),
            name: name.to_string(),
            description: description.map(str::to_string),
            author: author.map(str::to_string),
            license: license.to_string(),
            theme: style_patch_from_theme(theme)?,
        };
        preset.validate_schema()?;
        Ok(preset)
    }

    /// Validate this style applied over a base theme against the project assets.
    pub fn apply(&self, base: &Theme, assets: &AssetIndex) -> Result<StyleApplication> {
        apply_style_preset(base, self, assets)
    }
}

fn forbidden_reason(path: &str) -> Option<&'static str> {
    if FORBIDDEN_PATHS.contains(&path) {
        return Some("project resolution/window icon is not a style look field");
    }
    for prefix in FORBIDDEN_PREFIXES {
        if path == prefix
            || path
                .strip_prefix(prefix)
                .is_some_and(|rest| rest.starts_with('.') || rest.starts_with('['))
        {
            return Some("structural screen/list data is not a style look field");
        }
    }
    None
}

fn validate_look_patch(patch: &Value) -> Result<()> {
    let object = patch
        .as_object()
        .ok_or_else(|| parse_error("theme patch must be a JSON object"))?;
    for (section, value) in object {
        if section == "theme_version" {
            return Err(FormatError::StyleForbiddenKey {
                key: "theme_version".into(),
            });
        }
        if !LOOK_SECTIONS.contains(&section.as_str()) {
            return Err(FormatError::StyleForbiddenKey {
                key: section.clone(),
            });
        }
        validate_look_value(value, section)?;
    }
    Ok(())
}

fn validate_look_value(value: &Value, path: &str) -> Result<()> {
    if forbidden_reason(path).is_some() {
        return Err(FormatError::StyleForbiddenKey {
            key: path.to_string(),
        });
    }
    let last = path.rsplit('.').next().unwrap_or(path);
    if CONTENT_KEYS.contains(&last) {
        return Err(FormatError::StyleForbiddenKey {
            key: path.to_string(),
        });
    }
    match value {
        Value::Object(map) => {
            for (key, child) in map {
                validate_look_value(child, &format!("{path}.{key}"))?;
            }
        }
        Value::Array(items) => {
            for (index, item) in items.iter().enumerate() {
                validate_look_value(item, &format!("{path}[{index}]"))?;
            }
        }
        _ => {}
    }
    Ok(())
}

fn validate_patch_shape(patch: &Value) -> Result<()> {
    let mut object = patch
        .as_object()
        .cloned()
        .ok_or_else(|| parse_error("theme patch must be a JSON object"))?;
    object.insert("theme_version".into(), Value::from(THEME_VERSION));
    let text = serde_json::to_string(&Value::Object(object))
        .map_err(|error| parse_error(error.to_string()))?;
    Theme::from_json(&text).map_err(|error| {
        parse_error(format!(
            "theme patch: {}",
            error.to_string().trim_start_matches("theme.json: ")
        ))
    })?;
    Ok(())
}

/// A file field that is the game's own rather than a frame of the style.
fn is_game_file(path: &str) -> bool {
    matches!(
        path,
        "title.background"
            | "title.logo"
            | "title.music"
            | "screen.icon"
            | "dialogue.typewriter_sound.path"
    ) || path.starts_with("menus.background_images.")
        || path.contains(".sounds.")
}

/// Theme fields whose file is the artist's and stays when a style is applied:
/// the game's own pictures, music and sounds that `theme::validate` checks,
/// and the three custom fonts.
pub fn artist_file_fields() -> &'static [String] {
    static FIELDS: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
    FIELDS.get_or_init(|| {
        let mut fields: Vec<String> = validated_asset_color_paths()
            .images
            .into_iter()
            .filter(|path| is_game_file(path))
            .collect();
        fields.extend(["fonts.dialogue", "fonts.name", "fonts.ui"].map(String::from));
        fields.sort();
        fields.dedup();
        fields
    })
}

fn is_artist_file(path: &str) -> bool {
    artist_file_fields()
        .binary_search_by(|field| field.as_str().cmp(path))
        .is_ok()
}

/// Whose a file in the theme is (#cy9e4fyb): the artist's only if they set it,
/// i.e. it is not the default (a new project's) value and not the value the
/// previous style brought. A picture the last style shipped is that style's,
/// so the next style may clear or swap it.
struct Origin {
    default: Value,
    previous: Option<Value>,
}

impl Origin {
    fn new(previous: Option<Value>) -> Result<Self> {
        let default = serde_json::to_value(Theme::default())
            .map_err(|error| serialize_error(error.to_string()))?;
        Ok(Origin { default, previous })
    }

    fn is_artists(&self, path: &str, value: &Value) -> bool {
        !value.is_null()
            && value_at(&self.default, path) != Some(value)
            && self
                .previous
                .as_ref()
                .and_then(|previous| value_at(previous, path))
                != Some(value)
    }
}

fn merge_json(base: &mut Value, patch: Value, path: &str, origin: &Origin) {
    match (base, patch) {
        (Value::Object(base), Value::Object(patch)) => {
            for (key, value) in patch {
                let child = if path.is_empty() {
                    key.clone()
                } else {
                    format!("{path}.{key}")
                };
                match base.get_mut(&key) {
                    Some(slot) => merge_json(slot, value, &child, origin),
                    None => {
                        base.insert(key, value);
                    }
                }
            }
        }
        // The style has no file here: the artist's own stays.
        (slot, Value::Null) if is_artist_file(path) && origin.is_artists(path, slot) => {}
        (slot, value) => *slot = value,
    }
}

fn value_at<'a>(value: &'a Value, path: &str) -> Option<&'a Value> {
    path.split('.').try_fold(value, |node, key| node.get(key))
}

/// What a style does to the artist's files in `base` (files they set, see
/// `Origin`): the ones it keeps, and the ones it replaces — swapped for the
/// style's own, or a frame picture it clears or changes. Theme field paths.
fn file_fates(base: &Value, merged: &Value, origin: &Origin) -> (Vec<String>, Vec<String>) {
    static FILES: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();
    let files = FILES.get_or_init(|| {
        let mut files: Vec<String> = validated_asset_color_paths()
            .images
            .into_iter()
            .filter(|path| !path.contains('['))
            .chain(artist_file_fields().iter().cloned())
            .collect();
        files.sort();
        files.dedup();
        files
    });
    let mut kept = Vec::new();
    let mut replaced = Vec::new();
    for field in files {
        let Some(mine) = value_at(base, field).filter(|value| origin.is_artists(field, value))
        else {
            continue;
        };
        let same = value_at(merged, field) == Some(mine);
        if same && is_artist_file(field) {
            kept.push(field.clone());
        } else if !same {
            replaced.push(field.clone());
        }
    }
    (kept, replaced)
}

/// The merged theme, with the files the patch kept and replaced.
struct Merged {
    theme: Theme,
    kept: Vec<String>,
    replaced: Vec<String>,
}

/// Deterministically merge a look patch over a theme. Objects merge leaf-wise;
/// arrays (e.g. decorations) are replaced as a whole; a `null` never clears
/// one of the artist's own files (`artist_file_fields`). The patch itself is
/// validated for allowed look keys and partial theme shape.
fn merge_theme_patch_inner(
    base: &Theme,
    patch: &Value,
    metadata_version: Option<u32>,
    previous: Option<&StylePreset>,
) -> Result<Merged> {
    let patch = prepared_patch(patch, metadata_version)?;
    let previous = previous
        .map(|style| prepared_patch(&style.theme, style.theme_version))
        .transpose()?;
    let origin = Origin::new(previous)?;
    let mut value =
        serde_json::to_value(base).map_err(|error| serialize_error(error.to_string()))?;
    // A style colours the tabs of the Settings screen. A theme without
    // `options` has no place for that: write out the screen it shows.
    if base.options.is_none() && patch.get("options").is_some() {
        value["options"] = serde_json::to_value(crate::theme::OptionsLayout::built_in())
            .map_err(|error| serialize_error(error.to_string()))?;
    }
    let before = value.clone();
    merge_json(&mut value, patch, "", &origin);
    let (kept, replaced) = file_fates(&before, &value, &origin);
    // The style's words are for its own background: over the artist's picture
    // the title and its line stay in the colours chosen for it.
    if kept.iter().any(|field| field == "title.background") {
        for text in ["title_text", "subtitle_text"] {
            value["title"][text]["color"] = before["title"][text]["color"].clone();
        }
    }
    let theme = serde_json::from_value(value).map_err(|error| {
        parse_error(format!(
            "merged theme: {}",
            error.to_string().trim_start_matches("theme.json: ")
        ))
    })?;
    Ok(Merged {
        theme,
        kept,
        replaced,
    })
}

/// A style patch migrated to the current theme version and checked for look
/// keys and partial theme shape.
fn prepared_patch(patch: &Value, metadata_version: Option<u32>) -> Result<Value> {
    reject_style_theme_version(patch)?;
    let from = effective_style_theme_version(metadata_version, patch)?;
    let patch = migrate_style_patch(patch.clone(), from)?;
    validate_look_patch(&patch)?;
    validate_patch_shape(&patch)?;
    Ok(patch)
}

pub fn merge_theme_patch(base: &Theme, patch: &Value) -> Result<Theme> {
    merge_theme_patch_inner(base, patch, None, None).map(|merged| merged.theme)
}

/// Merge a preset over `base` and validate the result with `theme::validate`.
/// Missing asset/font paths appear as the normal theme issues.
pub fn apply_style_preset(
    base: &Theme,
    preset: &StylePreset,
    assets: &AssetIndex,
) -> Result<StyleApplication> {
    apply_style_preset_after(base, preset, None, assets)
}

/// `apply_style_preset` over a theme that wears `previous`: the files that
/// style brought are its, not the artist's, so this style may clear or swap
/// them (switching between styles that ship art).
pub fn apply_style_preset_after(
    base: &Theme,
    preset: &StylePreset,
    previous: Option<&StylePreset>,
    assets: &AssetIndex,
) -> Result<StyleApplication> {
    preset.validate_schema()?;
    let Merged {
        theme,
        kept,
        replaced,
    } = merge_theme_patch_inner(base, &preset.theme, preset.theme_version, previous)?;
    let issues = crate::theme::validate(&theme, assets);
    Ok(StyleApplication {
        theme,
        issues,
        kept,
        replaced,
    })
}

/// Validate a preset on top of the default theme against project assets.
pub fn validate_style_preset(
    preset: &StylePreset,
    assets: &AssetIndex,
) -> Result<StyleApplication> {
    apply_style_preset(&Theme::default(), preset, assets)
}

fn prune_non_look(value: &mut Value, path: &str) -> bool {
    if forbidden_reason(path).is_some() {
        return true;
    }
    let last = path.rsplit('.').next().unwrap_or(path);
    if CONTENT_KEYS.contains(&last) {
        return true;
    }
    match value {
        Value::Object(map) => {
            let keys: Vec<String> = map.keys().cloned().collect();
            for key in keys {
                let child_path = format!("{path}.{key}");
                let remove = match map.get_mut(&key) {
                    Some(child) => prune_non_look(child, &child_path),
                    None => false,
                };
                if remove {
                    map.remove(&key);
                }
            }
            map.is_empty()
        }
        Value::Array(items) => {
            for (index, item) in items.iter_mut().enumerate() {
                let child_path = format!("{path}[{index}]");
                prune_non_look(item, &child_path);
            }
            false
        }
        _ => false,
    }
}

/// Non-default look delta of a theme, suitable as a style patch. Content words
/// (`strings.*`, labels, titles) are omitted; `theme_version` is never included.
pub fn style_patch_from_theme(theme: &Theme) -> Result<Value> {
    let canonical = theme.to_json()?;
    let mut value: Value =
        serde_json::from_str(&canonical).map_err(|error| parse_error(error.to_string()))?;
    let Some(object) = value.as_object_mut() else {
        return Ok(Value::Object(Map::new()));
    };
    object.remove("theme_version");
    object.remove("strings");
    let keys: Vec<String> = object.keys().cloned().collect();
    for key in keys {
        if !LOOK_SECTIONS.contains(&key.as_str()) {
            object.remove(&key);
            continue;
        }
        if let Some(child) = object.get_mut(&key) {
            if prune_non_look(child, &key) {
                object.remove(&key);
            }
        }
    }
    Ok(value)
}

const BUNDLED_PRESETS: [(&str, &str); 6] = [
    (
        "classic_night",
        include_str!("../../presets/classic_night.vnstyle.json"),
    ),
    ("paper", include_str!("../../presets/paper.vnstyle.json")),
    (
        "high_contrast",
        include_str!("../../presets/high_contrast.vnstyle.json"),
    ),
    (
        "warm_ink",
        include_str!("../../presets/warm_ink.vnstyle.json"),
    ),
    ("mono", include_str!("../../presets/mono.vnstyle.json")),
    (
        "arcade_blue",
        include_str!("../../presets/arcade_blue.vnstyle.json"),
    ),
];

/// The six bundled, original, asset-free CC0 presets.
pub fn bundled_presets() -> Vec<StylePreset> {
    BUNDLED_PRESETS
        .iter()
        .map(|(id, text)| {
            let preset = StylePreset::from_json(text)
                .unwrap_or_else(|error| panic!("bundled preset `{id}` is invalid: {error}"));
            assert_eq!(preset.id, *id);
            preset
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::validate::IssueKind;
    use serde_json::json;

    fn demo_assets() -> AssetIndex {
        AssetIndex::from_paths([
            "assets/images/bg_rooftop.png",
            "assets/images/bg_hallway.png",
            "assets/images/anna_neutral.png",
            "assets/images/anna_smile.png",
            "assets/images/mira_neutral.png",
            "assets/images/mira_smile.png",
            "assets/images/theme_panel.png",
            "assets/images/theme_button.png",
            "assets/images/theme_button_hover.png",
            "assets/images/theme_button_pressed.png",
            "assets/audio/theme.ogg",
            "assets/audio/chime.mp3",
            "assets/audio/door_open.ogg",
            "assets/audio/door_close.ogg",
            "assets/audio/ui_click.ogg",
            "assets/audio/Kenney-UI-Audio-LICENSE.txt",
            "assets/fonts/LiberationSerif-Regular.ttf",
            "assets/fonts/LiberationSerif-LICENSE.txt",
        ])
    }

    fn demo_theme() -> Theme {
        Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap()
    }

    fn last_sunbeam_theme() -> Theme {
        Theme::from_json(include_str!("../../examples/last-sunbeam/theme.json")).unwrap()
    }

    fn last_sunbeam_assets() -> AssetIndex {
        AssetIndex::from_paths([
            "assets/images/bg_hall_light.jpg",
            "assets/images/bg_hall.jpg",
            "assets/images/mars_soft.png",
            "assets/images/bg_morning.jpg",
            "assets/images/mars_sniff.png",
            "assets/images/mars_proud.png",
            "assets/images/mars_morning.png",
            "assets/images/bg_golden.jpg",
            "assets/fonts/LiberationSerif-Regular.ttf",
            "assets/fonts/LiberationSerif-LICENSE.txt",
        ])
    }

    fn assert_null_images(value: &Value, path: &str) {
        match value {
            Value::Object(map) => {
                for (key, child) in map {
                    let child_path = format!("{path}.{key}");
                    if key == "image" {
                        assert!(child.is_null(), "{child_path} must be null");
                    }
                    assert_null_images(child, &child_path);
                }
            }
            Value::Array(items) => {
                for (index, item) in items.iter().enumerate() {
                    assert_null_images(item, &format!("{path}[{index}]"));
                }
            }
            _ => {}
        }
    }

    fn assert_preset_patch_clears_images(preset: &StylePreset) {
        let theme = &preset.theme;
        assert_null_images(theme, &preset.id);
        assert!(theme["title"]["background"].is_null(), "{}", preset.id);
        assert!(theme["dialogue"]["box"]["image"].is_null(), "{}", preset.id);
        assert!(
            theme["dialogue"]["name"]["plate"]["image"].is_null(),
            "{}",
            preset.id
        );
        for key in ["pause", "save", "load", "settings", "backlog"] {
            assert!(
                theme["menus"]["background_images"][key].is_null(),
                "{}: menus.background_images.{key}",
                preset.id
            );
        }
        for (path, value) in [
            ("title", &theme["title"]["button"]),
            ("menus", &theme["menus"]["button"]),
            ("quick_bar", &theme["quick_bar"]["button"]),
            ("choices", &theme["choices"]["button"]),
            ("save_pages", &theme["save_slots"]["pages"]["page_arrows"]),
            ("extras_tabs", &theme["extras"]["tabs"]["style"]),
            ("jukebox", &theme["extras"]["jukebox"]["transport_style"]),
            ("help_tabs", &theme["help"]["tabs"]["style"]),
        ] {
            for state in ["normal", "hover", "pressed", "disabled"] {
                assert!(
                    value[state]["image"].is_null(),
                    "{}: {path}.{state}.image",
                    preset.id
                );
            }
        }
        assert!(
            theme["save_slots"]["card"]["image"].is_null(),
            "{}",
            preset.id
        );
        assert!(
            theme["extras"]["achievements"]["card"]["image"].is_null(),
            "{}",
            preset.id
        );
    }

    fn image_heavy_theme() -> Theme {
        let mut theme = demo_theme();
        let image = Some("assets/images/theme_panel.png".to_string());
        theme.title.background = image.clone();
        theme.dialogue.r#box.image = image.clone();
        theme.dialogue.name.plate.image = image.clone();
        theme.save_slots.card.image = image.clone();
        theme.extras.achievements.card.image = image.clone();
        theme.menus.background_images.pause = image.clone();
        theme.menus.background_images.save = image.clone();
        theme.menus.background_images.load = image.clone();
        theme.menus.background_images.settings = image.clone();
        theme.menus.background_images.backlog = image.clone();
        fn button(button: &mut crate::theme::ButtonStyle, image: &Option<String>) {
            button.normal.image = image.clone();
            button.hover.image = image.clone();
            button.pressed.image = image.clone();
            button.disabled.image = image.clone();
        }
        button(&mut theme.title.button, &image);
        button(&mut theme.menus.button, &image);
        button(&mut theme.quick_bar.button, &image);
        button(&mut theme.choices.button, &image);
        button(&mut theme.save_slots.pages.page_arrows, &image);
        button(&mut theme.extras.tabs.style, &image);
        button(&mut theme.extras.jukebox.transport_style, &image);
        button(&mut theme.help.tabs.style, &image);
        theme
    }

    fn assert_preset_readable_over_images(
        preset: &StylePreset,
        base: &Theme,
        assets: &AssetIndex,
        label: &str,
    ) {
        let applied = preset.apply(base, assets).unwrap();
        assert!(
            applied.issues.is_empty(),
            "{} on {label}: {:?}",
            preset.id,
            applied.issues
        );
        let theme = applied.theme;
        // The game's own pictures stay the artist's (#cy9e4fyb); frames go.
        assert_eq!(
            theme.title.background, base.title.background,
            "{} on {label}",
            preset.id
        );
        assert!(
            theme.dialogue.r#box.image.is_none(),
            "{} on {label}",
            preset.id
        );
        assert!(
            theme.dialogue.name.plate.image.is_none(),
            "{} on {label}",
            preset.id
        );
        assert_eq!(
            serde_json::to_value(&theme.menus.background_images).unwrap(),
            serde_json::to_value(&base.menus.background_images).unwrap(),
            "{} on {label}",
            preset.id
        );
        for (name, button) in [
            ("title", &theme.title.button),
            ("menus", &theme.menus.button),
            ("quick_bar", &theme.quick_bar.button),
            ("choices", &theme.choices.button),
            ("save_pages", &theme.save_slots.pages.page_arrows),
            ("extras_tabs", &theme.extras.tabs.style),
            ("jukebox", &theme.extras.jukebox.transport_style),
            ("help_tabs", &theme.help.tabs.style),
        ] {
            for (state_name, state) in [
                ("normal", &button.normal),
                ("hover", &button.hover),
                ("pressed", &button.pressed),
                ("disabled", &button.disabled),
            ] {
                assert!(
                    state.image.is_none(),
                    "{} on {label}: {name}.{state_name}.image",
                    preset.id
                );
            }
        }
        assert!(
            theme.save_slots.card.image.is_none(),
            "{} on {label}",
            preset.id
        );
        assert!(
            theme.extras.achievements.card.image.is_none(),
            "{} on {label}",
            preset.id
        );
    }

    fn sample_preset() -> StylePreset {
        StylePreset {
            style_version: 1,
            theme_version: Some(THEME_VERSION),
            id: "my_night".into(),
            name: "My Night".into(),
            description: Some("A sample style".into()),
            author: Some("Artist".into()),
            license: "CC0-1.0".into(),
            theme: json!({
                "dialogue": { "box": { "color": "#112233", "opacity": 0.9 } },
                "menus": { "background_color": "#010203" }
            }),
        }
    }

    #[test]
    fn style_round_trip_is_canonical() {
        let preset = sample_preset();
        let text = preset.to_json().unwrap();
        assert!(text.ends_with('\n'));
        assert!(text.starts_with("{\n  \"style_version\": 1,"));
        let again = StylePreset::from_json(&text).unwrap();
        assert_eq!(preset, again);
        assert_eq!(text, again.to_json().unwrap());
        let minimal = r#"{"style_version":1,"id":"min","name":"Min","license":"MIT","theme":{}}"#;
        let parsed = StylePreset::from_json(minimal).unwrap();
        assert_eq!(parsed.description, None);
        assert_eq!(parsed.author, None);
        assert!(parsed.to_json().unwrap().contains("\"theme\": {}"));
    }

    #[test]
    fn style_errors_use_typed_format_error_variants() {
        let too_big = format!(
            "{}{}",
            r#"{"style_version":1,"id":"a","name":"A","license":"MIT","theme":{}}"#,
            " ".repeat(MAX_STYLE_BYTES + 1)
        );
        assert!(matches!(
            StylePreset::from_json(&too_big).unwrap_err(),
            crate::error::FormatError::StyleTooLarge { .. }
        ));
        let forbidden =
            r#"{"style_version":1,"id":"a","name":"A","license":"MIT","theme":{"strings":{}}}"#;
        assert!(matches!(
            StylePreset::from_json(forbidden).unwrap_err(),
            crate::error::FormatError::StyleForbiddenKey { .. }
        ));
        let parse =
            r#"{"style_version":1,"id":"a","name":"A","license":"MIT","theme":{},"bogus":1}"#;
        assert!(matches!(
            StylePreset::from_json(parse).unwrap_err(),
            crate::error::FormatError::Parse { .. }
        ));
    }

    #[test]
    fn style_rejects_unknown_metadata_and_theme_keys() {
        let unknown_top =
            r#"{"style_version":1,"id":"a","name":"A","license":"MIT","theme":{},"bogus":1}"#;
        assert!(StylePreset::from_json(unknown_top).is_err());
        let unknown_theme = r#"{"style_version":1,"id":"a","name":"A","license":"MIT","theme":{"dialogue":{"bogus":1}}}"#;
        assert!(StylePreset::from_json(unknown_theme).is_err());
        let unknown_nested = r#"{"style_version":1,"id":"a","name":"A","license":"MIT","theme":{"dialogue":{"box":{"bogus":1}}}}"#;
        assert!(StylePreset::from_json(unknown_nested).is_err());
    }

    #[test]
    fn style_rejects_forbidden_and_content_fields() {
        for theme in [
            json!({ "theme_version": 3 }),
            json!({ "strings": { "menu": { "new_game": "Start" } } }),
            json!({ "screen": { "window_title": "Title" } }),
            json!({ "screen": { "base_width": 1920 } }),
            json!({ "screen": { "base_height": 1080 } }),
            json!({ "screen": { "scaling": "stretch" } }),
            json!({ "screen": { "icon": "assets/images/theme_panel.png" } }),
            json!({ "title": { "buttons": [{ "action": "new_game", "show": true }] } }),
            json!({ "title": { "buttons": [{ "action": "new_game", "label": "Start", "show": true }] } }),
            json!({ "quick_bar": { "buttons": [{ "action": "backlog", "label": "Log", "show": true }] } }),
            json!({ "quick_bar": { "buttons": [{ "action": "backlog", "show": true }] } }),
            json!({ "options": { "groups": [{ "id": "g", "tab": "toggle", "title_key": "x", "column": 0, "items": [] }] } }),
            json!({ "options": { "tabs": { "items": [{ "id": "t", "label_key": "tab" }] } } }),
            json!({ "extras": { "achievements": { "locked_text": "?" } } }),
            json!({ "hotspots": { "progress": { "format": "{done}/{total}" } } }),
            json!({ "bogus": {} }),
        ] {
            let preset = StylePreset {
                theme: theme.clone(),
                ..sample_preset()
            };
            assert!(
                preset.validate_schema().is_err(),
                "patch should be rejected: {theme}"
            );
            assert!(merge_theme_patch(&Theme::default(), &theme).is_err());
        }
        let merged = merge_theme_patch(
            &Theme::default(),
            &json!({ "screen": { "letterbox_color": "#112233" } }),
        )
        .unwrap();
        assert_eq!(merged.screen.letterbox_color, "#112233");
    }

    #[test]
    fn style_metadata_limits_and_license_are_validated() {
        let mut preset = sample_preset();
        preset.id = "Not A Slug".into();
        assert!(preset.validate_schema().is_err());
        preset.id = "ok_id".into();
        preset.name = " ".into();
        assert!(preset.validate_schema().is_err());
        preset.name = "x".repeat(MAX_STYLE_NAME_CHARS + 1);
        assert!(preset.validate_schema().is_err());
        preset.name = "Ok".into();
        preset.description = Some("x".repeat(MAX_STYLE_DESCRIPTION_CHARS + 1));
        assert!(preset.validate_schema().is_err());
        preset.description = None;
        preset.author = Some("x".repeat(MAX_STYLE_AUTHOR_CHARS + 1));
        assert!(preset.validate_schema().is_err());
        preset.author = None;
        preset.license = "GPL-3.0".into();
        assert!(preset.validate_schema().is_err());
        preset.license = "personal".into();
        assert!(preset.validate_schema().is_ok());
        let mut too_big = sample_preset();
        too_big.description = Some("x".repeat(MAX_STYLE_BYTES));
        let text = serde_json::to_string(&too_big).unwrap();
        let error = StylePreset::from_json(&text).unwrap_err().to_string();
        assert!(error.contains("256 KiB"), "{error}");
        let version = r#"{"style_version":2,"id":"a","name":"A","license":"MIT","theme":{}}"#;
        let error = StylePreset::from_json(version).unwrap_err().to_string();
        assert!(error.contains("style_version"), "{error}");
    }

    #[test]
    fn merge_is_deterministic_and_leaf_wise() {
        let base = Theme::default();
        let patch = json!({
            "dialogue": { "box": { "color": "#112233" } },
            "menus": { "slider": { "fill_color": "#445566" } },
            "toasts": { "background": "#334455" }
        });
        let first = merge_theme_patch(&base, &patch).unwrap();
        let second = merge_theme_patch(&base, &patch).unwrap();
        assert_eq!(first, second);
        assert_eq!(first.dialogue.r#box.color, "#112233");
        assert_eq!(first.dialogue.r#box.opacity, base.dialogue.r#box.opacity);
        assert_eq!(first.menus.slider.fill_color, "#445566");
        assert_eq!(first.menus.slider.knob_color, base.menus.slider.knob_color);
        assert_eq!(first.toasts.background, "#334455");
        let demo = demo_theme();
        let merged = merge_theme_patch(&demo, &patch).unwrap();
        assert_eq!(merged.dialogue.r#box.image, demo.dialogue.r#box.image);
        assert_eq!(merged.dialogue.r#box.color, "#112233");
    }

    #[test]
    fn applied_style_reports_missing_asset_and_font_issues() {
        let mut preset = sample_preset();
        preset.theme = json!({
            "dialogue": { "box": { "image": "assets/images/missing.png" } },
            "fonts": { "dialogue": { "path": "assets/fonts/missing.ttf", "license": "assets/fonts/missing.txt" } }
        });
        let applied =
            validate_style_preset(&preset, &AssetIndex::from_paths(std::iter::empty::<&str>()))
                .unwrap();
        let missing: Vec<_> = applied
            .issues
            .iter()
            .filter(|issue| issue.kind == IssueKind::ThemeMissingAsset)
            .collect();
        assert!(
            missing.iter().any(|issue| {
                issue.field == "dialogue.box.image"
                    && issue.params.get("asset").map(String::as_str)
                        == Some("assets/images/missing.png")
            }),
            "{:?}",
            applied.issues
        );
        assert!(
            missing.iter().any(|issue| {
                issue.field == "fonts.dialogue.path"
                    && issue.params.get("asset").map(String::as_str)
                        == Some("assets/fonts/missing.ttf")
            }),
            "{:?}",
            applied.issues
        );
        assert!(applied
            .issues
            .iter()
            .any(|issue| issue.kind == IssueKind::ThemeMissingFontLicense));
    }

    #[test]
    fn all_bundled_presets_validate_on_default_and_demo() {
        let presets = bundled_presets();
        assert_eq!(presets.len(), 6);
        let names: Vec<&str> = presets.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(
            names,
            [
                "Classic Night",
                "Paper",
                "High Contrast",
                "Warm Ink",
                "Mono",
                "Arcade Blue"
            ]
        );
        let empty_assets = AssetIndex::from_paths(std::iter::empty::<&str>());
        let demo_theme = demo_theme();
        let demo_assets = demo_assets();
        for preset in &presets {
            assert_eq!(preset.license, "CC0-1.0");
            let canonical = preset.to_json().unwrap();
            assert_eq!(StylePreset::from_json(&canonical).unwrap(), *preset);
            assert!(preset.description.as_deref().is_some_and(|d| !d.is_empty()));
            assert!(preset.author.as_deref().is_some_and(|a| !a.is_empty()));
            assert_preset_patch_clears_images(preset);
            assert!(!preset.theme.to_string().contains("assets/"));
            assert!(!preset.theme.to_string().contains("\"fonts\""));
            assert!(!preset.theme.to_string().contains("\"positioning\""));
            let on_default = preset.apply(&Theme::default(), &empty_assets).unwrap();
            assert!(
                on_default.issues.is_empty(),
                "{} on default: {:?}",
                preset.id,
                on_default.issues
            );
            let on_demo = preset.apply(&demo_theme, &demo_assets).unwrap();
            assert!(
                on_demo.issues.is_empty(),
                "{} on demo: {:?}",
                preset.id,
                on_demo.issues
            );
        }
    }

    #[test]
    fn bundled_presets_clear_inherited_frames_but_keep_the_games_own_pictures() {
        let heavy = image_heavy_theme();
        let demo = demo_theme();
        let sunbeam = last_sunbeam_theme();
        let presets = bundled_presets();
        assert_eq!(presets.len(), 6);
        for preset in &presets {
            assert_preset_readable_over_images(preset, &heavy, &demo_assets(), "image-heavy demo");
            assert_preset_readable_over_images(preset, &demo, &demo_assets(), "demo");
            assert_preset_readable_over_images(
                preset,
                &sunbeam,
                &last_sunbeam_assets(),
                "last-sunbeam",
            );
            assert!(preset.theme["title"]["background_color"].is_string());
            assert!(preset.theme["title"]["title_text"]["color"].is_string());
            assert!(preset.theme["dialogue"]["box"]["color"].is_string());
            assert!(preset.theme["menus"]["background_color"].is_string());
        }
    }

    #[test]
    fn style_from_1080p_theme_with_extra_buttons_roundtrips_look_only() {
        use crate::theme::{
            OptionGroup, OptionsLayout, QuickAction, QuickButton, Scaling, TabItem, TitleAction,
            TitleButton,
        };
        let base = demo_theme();
        let mut theme = base.clone();
        theme.screen.base_width = 1920;
        theme.screen.base_height = 1080;
        theme.screen.scaling = Scaling::Stretch;
        theme.screen.icon = Some("assets/images/bg_rooftop.png".into());
        theme.title.buttons.push(TitleButton {
            action: TitleAction::Quit,
            label: Some("Leave".into()),
            show: true,
        });
        theme.quick_bar.buttons.push(QuickButton {
            action: QuickAction::Hint,
            label: Some("Hint".into()),
            show: true,
        });
        let mut options = OptionsLayout::default();
        options.groups.push(OptionGroup {
            id: "custom".into(),
            tab: "toggle".into(),
            title_key: "options.group.display".into(),
            column: 0,
            items: vec!["display.fullscreen".into()],
        });
        options.tabs.items.push(TabItem {
            id: "custom_tab".into(),
            label_key: "options.tab.text".into(),
        });
        theme.options = Some(options);
        theme.dialogue.r#box.color = "#123456".into();
        theme.toasts.background = "#112233".into();
        theme.inserts.styles.get_mut("default").unwrap().background = Some("#445566".into());

        let patch = style_patch_from_theme(&theme).unwrap();
        let text = patch.to_string();
        for forbidden in [
            "base_width",
            "base_height",
            "scaling",
            "\"icon\"",
            "\"buttons\"",
            "\"groups\"",
            "options.tabs.items",
        ] {
            assert!(
                !text.contains(forbidden),
                "delta leaked {forbidden}: {text}"
            );
        }
        assert_eq!(patch["dialogue"]["box"]["color"], "#123456");
        assert_eq!(patch["toasts"]["background"], "#112233");
        assert_eq!(
            patch["inserts"]["styles"]["default"]["background"],
            "#445566"
        );

        let style = StylePreset::from_theme(
            &theme,
            "my_1080_style",
            "My 1080 style",
            None,
            Some("Artist"),
            "CC0-1.0",
        )
        .unwrap();
        let parsed = StylePreset::from_json(&style.to_json().unwrap()).unwrap();
        assert_eq!(parsed, style);
        let applied = parsed.apply(&base, &demo_assets()).unwrap();
        assert_eq!(applied.theme.screen.base_width, base.screen.base_width);
        assert_eq!(applied.theme.screen.base_height, base.screen.base_height);
        assert_eq!(applied.theme.screen.scaling, base.screen.scaling);
        assert_eq!(applied.theme.screen.icon, base.screen.icon);
        assert_eq!(applied.theme.title.buttons.len(), base.title.buttons.len());
        assert_eq!(
            applied
                .theme
                .title
                .buttons
                .iter()
                .map(|b| b.action)
                .collect::<Vec<_>>(),
            base.title
                .buttons
                .iter()
                .map(|b| b.action)
                .collect::<Vec<_>>()
        );
        assert_eq!(
            applied.theme.quick_bar.buttons.len(),
            base.quick_bar.buttons.len()
        );
        assert_eq!(applied.theme.options, base.options);
        assert_eq!(applied.theme.dialogue.r#box.color, "#123456");
        assert_eq!(applied.theme.toasts.background, "#112233");
        assert_eq!(
            applied.theme.inserts.styles["default"]
                .background
                .as_deref(),
            Some("#445566")
        );
        assert!(applied.issues.is_empty(), "{:?}", applied.issues);
    }

    #[test]
    fn theme_delta_export_omits_content_and_forbidden_fields() {
        let mut theme = Theme::default();
        theme.dialogue.r#box.color = "#123456".into();
        theme.strings.menu.new_game = "Start".into();
        theme.screen.window_title = Some("Window".into());
        theme.title.buttons[0].label = Some("Begin".into());
        let patch = style_patch_from_theme(&theme).unwrap();
        let object = patch.as_object().unwrap();
        assert!(!object.contains_key("theme_version"));
        assert!(!object.contains_key("strings"));
        assert_eq!(object["dialogue"]["box"]["color"], "#123456");
        assert!(!patch.to_string().contains("Window"));
        assert!(!patch.to_string().contains("Begin"));
        let preset = StylePreset::from_theme(
            &theme,
            "my_delta",
            "My Delta",
            Some("desc"),
            Some("me"),
            "CC0-1.0",
        )
        .unwrap();
        let parsed = StylePreset::from_json(&preset.to_json().unwrap()).unwrap();
        assert_eq!(parsed, preset);
    }

    #[test]
    fn bundled_presets_can_be_loaded_from_wasm_style_json() {
        let mut ids = std::collections::BTreeSet::new();
        for (id, text) in BUNDLED_PRESETS {
            let preset = StylePreset::from_json(text).unwrap();
            assert_eq!(preset.id, id);
            assert!(ids.insert(preset.id));
        }
    }
    #[test]
    fn legacy_v3_style_drops_dead_fields_resets_hidden_values_and_keeps_slider_art() {
        let text = r##"{
          "style_version": 1, "id": "old_look", "name": "Old look", "license": "CC0-1.0",
          "theme": {
            "hotspots": {
              "outline": { "color": "#ffffff", "width": 4, "opacity": 0.2 },
              "nav_arrows": { "left": { "hover_style": { "fill": "#ff0000" } } },
              "tooltip": { "max_width": 500, "style": { "font": "name", "line_spacing": 7 } },
              "progress": { "background": "#112233", "opacity": 0.3, "style": { "font": "name" } }
            },
            "extras": {
              "tabs": { "items": [{ "id": "t", "label_key": "x" }] },
              "achievements": { "grid": { "align": "right" }, "card": { "thumb": { "frame_image": "assets/images/theme_panel.png", "frame_slice": { "left": 2 } } } },
              "credits": { "heading_style": { "line_spacing": 9 }, "body_style": { "line_spacing": 8 } }
            },
            "help": { "tabs": { "items": [{ "id": "t", "label_key": "x" }] } },
            "save_slots": { "grid": { "align": "center" } },
            "captions": { "styles": { "default": { "outline": { "color": "#ff0000", "width": 4 }, "shadow": { "color": "#00ff00" }, "letter_spacing": 5, "line_spacing": 6, "align": "left" } } },
            "menus": {
              "checkbox": { "knob_on_image": "assets/images/theme_panel.png", "knob_off_image": "assets/images/theme_panel.png", "knob_hover_image": "assets/images/theme_panel.png" },
              "slider": { "fill_image": "assets/images/theme_panel.png", "knob_hover_image": "assets/images/theme_panel.png", "knob_active_image": "assets/images/theme_panel.png" }
            },
            "dialogue": { "box": { "color": "#112233" } }
          }
        }"##;
        let preset = StylePreset::from_json(text).unwrap();
        let patch = preset.theme.to_string();
        for dead in [
            "hover_style",
            "items",
            "frame_image",
            "frame_slice",
            "knob_on_image",
            "knob_off_image",
        ] {
            assert!(
                !patch.contains(&format!("\"{dead}\"")),
                "dead key {dead}: {patch}"
            );
        }
        assert_eq!(
            preset.theme["menus"]["checkbox"].get("knob_hover_image"),
            None
        );
        assert_eq!(
            preset.theme["menus"]["slider"]["settings_art"],
            json!(false)
        );
        assert_eq!(
            preset.theme["menus"]["slider"]["fill_image"],
            json!("assets/images/theme_panel.png")
        );
        assert_eq!(preset.theme["dialogue"]["box"]["color"], json!("#112233"));

        let applied = preset.apply(&Theme::default(), &demo_assets()).unwrap();
        let theme = applied.theme;
        assert_eq!(theme.captions.styles["default"].outline, None);
        assert_eq!(theme.captions.styles["default"].shadow, None);
        assert_eq!(
            theme.captions.styles["default"].align,
            crate::theme::Align::Center
        );
        assert_eq!(theme.hotspots.outline.opacity, 1.0);
        assert_eq!(theme.hotspots.tooltip.max_width, 320.0);
        assert!(theme.hotspots.progress.background.is_none());
        assert_eq!(theme.extras.credits.heading_style.line_spacing, 0.0);
        assert!(!theme.menus.slider.settings_art);
        assert!(theme.menus.slider.fill_image.is_some());
        assert_eq!(theme.dialogue.r#box.color, "#112233");
        assert!(applied
            .issues
            .iter()
            .all(|issue| issue.severity != crate::validate::Severity::Error));
    }

    #[test]
    fn legacy_style_with_captions_does_not_resurrect_outline_or_shadow() {
        let text = r##"{"style_version":1,"id":"old_caps","name":"Old captions","license":"MIT","theme":{"captions":{"styles":{"default":{"outline":{"color":"#ffffff","width":6},"shadow":{"color":"#ff0000","offset_x":4}}}}}}"##;
        let preset = StylePreset::from_json(text).unwrap();
        assert!(!preset.theme.to_string().contains("outline"));
        assert!(!preset.theme.to_string().contains("shadow"));
        assert!(!preset.theme.to_string().contains("settings_art"));
        let applied = preset.apply(&Theme::default(), &demo_assets()).unwrap();
        assert_eq!(applied.theme.captions.styles["default"].outline, None);
        assert_eq!(applied.theme.captions.styles["default"].shadow, None);
        assert!(applied.theme.menus.slider.settings_art);
    }

    #[test]
    fn new_v4_style_keeps_captions_with_metadata_version_and_omits_default_marker() {
        let mut theme = Theme::default();
        theme.captions.styles.insert(
            "default".into(),
            crate::theme::CaptionStyle {
                outline: Some(crate::theme::TextOutline {
                    color: "#ffffff".into(),
                    width: 6.0,
                }),
                ..Default::default()
            },
        );
        let preset =
            StylePreset::from_theme(&theme, "new_caps", "New captions", None, None, "MIT").unwrap();
        assert_eq!(preset.theme_version, Some(THEME_VERSION));
        assert!(preset.theme["menus"].get("slider").is_none());
        let text = preset.to_json().unwrap();
        assert!(text.contains("\"theme_version\": 4"));
        let parsed = StylePreset::from_json(&text).unwrap();
        assert_eq!(parsed.theme_version, Some(THEME_VERSION));
        assert_eq!(
            parsed.theme["captions"]["styles"]["default"]["outline"],
            json!({"color":"#ffffff","width":6.0})
        );
        let applied = parsed.apply(&Theme::default(), &demo_assets()).unwrap();
        assert!(applied.theme.captions.styles["default"].outline.is_some());
    }

    #[test]
    fn marker_era_v4_file_without_metadata_is_not_migrated() {
        let text = r##"{"style_version":1,"id":"marker_caps","name":"Marker caps","license":"MIT","theme":{"menus":{"slider":{"settings_art":true}},"captions":{"styles":{"default":{"outline":{"color":"#ffffff","width":5}}}}}}"##;
        let preset = StylePreset::from_json(text).unwrap();
        assert_eq!(preset.theme_version, Some(THEME_VERSION));
        assert_eq!(
            preset.theme["captions"]["styles"]["default"]["outline"],
            json!({"color":"#ffffff","width":5})
        );
        let applied = preset.apply(&Theme::default(), &demo_assets()).unwrap();
        assert!(applied.theme.captions.styles["default"].outline.is_some());
    }

    #[test]
    fn newer_metadata_theme_version_is_refused_with_plain_message() {
        let newer = format!(
            r#"{{"style_version":1,"theme_version":{},"id":"future","name":"Future","license":"MIT","theme":{{}}}}"#,
            THEME_VERSION + 1
        );
        let error = StylePreset::from_json(&newer).unwrap_err().to_string();
        assert!(error.contains("newer than this editor supports"), "{error}");
        assert!(
            error.contains(&format!("theme_version {}", THEME_VERSION + 1)),
            "{error}"
        );
        assert!(error.contains(&format!("v{}", THEME_VERSION)), "{error}");
    }

    #[test]
    fn bundled_presets_are_unchanged_by_style_migration() {
        for (id, text) in BUNDLED_PRESETS {
            let raw: Value = serde_json::from_str(text).unwrap();
            let preset = StylePreset::from_json(text).unwrap();
            assert_eq!(preset.theme, raw["theme"], "bundled preset {id} changed");
            assert!(!preset.theme.to_string().contains("settings_art"));
        }
    }

    /// A theme with the artist's own files: title background, logo and music,
    /// a menu background, a click sound and a custom dialogue font, plus a
    /// button frame (which a style owns).
    fn artist_theme() -> Theme {
        use crate::theme::FontSpec;
        let mut theme = demo_theme();
        theme.title.background = Some("assets/images/bg_rooftop.png".into());
        theme.title.logo = Some("assets/images/anna_neutral.png".into());
        theme.title.music = Some("assets/audio/theme.ogg".into());
        theme.menus.background_images.pause = Some("assets/images/bg_hallway.png".into());
        theme.menus.button.sounds.click = Some("assets/audio/ui_click.ogg".into());
        theme.fonts.dialogue = Some(FontSpec {
            path: "assets/fonts/LiberationSerif-Regular.ttf".into(),
            license: "assets/fonts/LiberationSerif-LICENSE.txt".into(),
            ..FontSpec::default()
        });
        theme.title.button.normal.image = Some("assets/images/theme_button.png".into());
        theme
    }

    #[test]
    fn style_owns_look_and_frames_the_artist_keeps_the_games_own_files() {
        let fields = artist_file_fields();
        for field in [
            "title.background",
            "title.logo",
            "title.music",
            "screen.icon",
            "menus.background_images.pause",
            "menus.button.sounds.click",
            "dialogue.typewriter_sound.path",
            "fonts.dialogue",
            "fonts.name",
            "fonts.ui",
        ] {
            assert!(fields.iter().any(|f| f == field), "{field} is the artist's");
        }
        for field in [
            "title.button.normal.image",
            "dialogue.box.image",
            "dialogue.name.plate.image",
            "title.background_color",
        ] {
            assert!(!fields.iter().any(|f| f == field), "{field} is the style's");
        }

        let base = artist_theme();
        for preset in bundled_presets() {
            let applied = preset.apply(&base, &demo_assets()).unwrap();
            let theme = &applied.theme;
            assert_eq!(
                theme.title.background, base.title.background,
                "{}",
                preset.id
            );
            assert_eq!(theme.title.logo, base.title.logo, "{}", preset.id);
            assert_eq!(theme.title.music, base.title.music, "{}", preset.id);
            assert_eq!(
                theme.menus.background_images.pause, base.menus.background_images.pause,
                "{}",
                preset.id
            );
            assert_eq!(
                theme.menus.button.sounds.click, base.menus.button.sounds.click,
                "{}",
                preset.id
            );
            assert_eq!(theme.fonts.dialogue, base.fonts.dialogue, "{}", preset.id);
            // The style's own look and frames do apply.
            assert_eq!(
                serde_json::to_value(&theme.title.background_color).unwrap(),
                preset.theme["title"]["background_color"],
                "{}",
                preset.id
            );
            assert!(theme.title.button.normal.image.is_none(), "{}", preset.id);
            // Only frames are replaced (the demo's button and box pictures).
            assert!(
                applied
                    .replaced
                    .iter()
                    .any(|f| f == "title.button.normal.image"),
                "{}: {:?}",
                preset.id,
                applied.replaced
            );
            for field in &applied.replaced {
                assert!(!is_artist_file(field), "{}: {field}", preset.id);
                assert!(
                    field.ends_with(".image"),
                    "{}: {field} is a frame",
                    preset.id
                );
            }
            for field in [
                "fonts.dialogue",
                "menus.background_images.pause",
                "menus.button.sounds.click",
                "title.background",
                "title.logo",
                "title.music",
            ] {
                assert!(
                    applied.kept.iter().any(|f| f == field),
                    "{}: {field} in {:?}",
                    preset.id,
                    applied.kept
                );
            }
        }
    }

    #[test]
    fn a_style_that_brings_its_own_file_replaces_the_artists() {
        let base = artist_theme();
        let mut preset = sample_preset();
        preset.theme = json!({
            "title": { "background": "assets/images/bg_hallway.png", "logo": null },
            "fonts": { "dialogue": null }
        });
        let applied = preset.apply(&base, &demo_assets()).unwrap();
        assert_eq!(
            applied.theme.title.background.as_deref(),
            Some("assets/images/bg_hallway.png")
        );
        assert_eq!(applied.theme.title.logo, base.title.logo);
        assert_eq!(applied.theme.fonts.dialogue, base.fonts.dialogue);
        assert_eq!(applied.replaced, vec!["title.background".to_string()]);
        assert!(applied.kept.iter().any(|f| f == "title.logo"));
        assert!(applied.kept.iter().any(|f| f == "fonts.dialogue"));
        // An empty theme has no files of the artist's to keep or replace.
        let fresh = preset.apply(&Theme::default(), &demo_assets()).unwrap();
        assert!(
            fresh.kept.is_empty() && fresh.replaced.is_empty(),
            "{:?} {:?}",
            fresh.kept,
            fresh.replaced
        );
    }

    /// The editor reads the same list from a fixture (its "active style"
    /// check skips the artist's files a style leaves).
    #[test]
    fn editor_artist_files_fixture_matches_core() {
        let fixture: Vec<String> = serde_json::from_str(include_str!(
            "../../vn-editor/ui/src/styles/artist-files.json"
        ))
        .unwrap();
        assert_eq!(artist_file_fields(), fixture.as_slice());
    }

    /// A style that ships a picture or font where the artist never picked one
    /// applies it; switching to the next style then treats it as the previous
    /// style's, not the artist's (@lead, #cy9e4fyb).
    #[test]
    fn switching_between_styles_that_ship_art_swaps_or_clears_the_last_styles_files() {
        use crate::theme::FontSpec;
        let font = |path: &str| json!({ "path": path, "license": "assets/fonts/LiberationSerif-LICENSE.txt" });
        let style = |id: &str, theme: Value| StylePreset {
            id: id.into(),
            theme,
            ..sample_preset()
        };
        let with_art = style(
            "with_art",
            json!({
                "title": { "background": "assets/images/bg_hallway.png" },
                "fonts": { "dialogue": font("assets/fonts/LiberationSerif-Regular.ttf") }
            }),
        );
        let plain = style(
            "plain",
            json!({ "title": { "background": null }, "fonts": { "dialogue": null } }),
        );
        let other_art = style(
            "other_art",
            json!({ "title": { "background": "assets/images/bg_rooftop.png" } }),
        );
        let assets = demo_assets();

        // The artist never picked a title background or font: the style's apply.
        let fresh = Theme::default();
        let first = apply_style_preset(&fresh, &with_art, &assets).unwrap();
        assert_eq!(
            first.theme.title.background.as_deref(),
            Some("assets/images/bg_hallway.png")
        );
        assert!(first.theme.fonts.dialogue.is_some());
        assert!(
            first.kept.is_empty() && first.replaced.is_empty(),
            "{:?} {:?}",
            first.kept,
            first.replaced
        );

        // The next style without files clears what the last style brought.
        let cleared =
            apply_style_preset_after(&first.theme, &plain, Some(&with_art), &assets).unwrap();
        assert_eq!(cleared.theme.title.background, None);
        assert_eq!(cleared.theme.fonts.dialogue, None);
        assert!(cleared.kept.is_empty() && cleared.replaced.is_empty());
        // One with its own picture swaps it, and says nothing about the artist's.
        let swapped =
            apply_style_preset_after(&first.theme, &other_art, Some(&with_art), &assets).unwrap();
        assert_eq!(
            swapped.theme.title.background.as_deref(),
            Some("assets/images/bg_rooftop.png")
        );
        assert!(swapped.replaced.is_empty(), "{:?}", swapped.replaced);

        // The artist's own picture and font, though, survive a style without
        // files whatever style came before.
        let mut own = first.theme.clone();
        own.title.background = Some("assets/images/anna_smile.png".into());
        own.fonts.dialogue = Some(FontSpec {
            path: "assets/fonts/LiberationSerif-Regular.ttf".into(),
            license: "assets/fonts/LiberationSerif-LICENSE.txt".into(),
            bold: None,
            ..FontSpec::default()
        });
        let kept = apply_style_preset_after(&own, &plain, Some(&with_art), &assets).unwrap();
        assert_eq!(
            kept.theme.title.background.as_deref(),
            Some("assets/images/anna_smile.png")
        );
        assert_eq!(kept.kept, vec!["title.background".to_string()]);
        // ...but the same font as the last style's counts as that style's.
        assert_eq!(kept.theme.fonts.dialogue, None);
        // Without knowing the previous style, every set file is the artist's.
        let unknown = apply_style_preset(&first.theme, &plain, &assets).unwrap();
        assert_eq!(
            unknown.theme.title.background.as_deref(),
            Some("assets/images/bg_hallway.png")
        );
    }

    /// «Classic Night» over a light picture of the game's own (#mnxgnegh).
    #[test]
    fn over_the_artists_title_picture_the_title_keeps_its_colours() {
        let mut base = Theme::default();
        base.title.background = Some("assets/images/bg_rooftop.png".into());
        base.title.title_text.color = "#112233".into();
        base.title.subtitle_text.color = "#445566".into();
        for preset in bundled_presets() {
            let title = preset.apply(&base, &demo_assets()).unwrap().theme.title;
            assert_eq!(title.title_text.color, "#112233", "{}", preset.id);
            assert_eq!(title.subtitle_text.color, "#445566", "{}", preset.id);
            // Only the colours: the sizes and all the rest are the style's.
            assert_eq!(
                serde_json::to_value(title.title_text.size).unwrap(),
                preset.theme["title"]["title_text"]["size"]
            );
            assert_eq!(
                title.button.normal.color,
                preset.theme["title"]["button"]["normal"]["color"],
            );
            // Without a picture they are the style's.
            let plain = preset
                .apply(&Theme::default(), &demo_assets())
                .unwrap()
                .theme
                .title;
            assert_eq!(
                plain.title_text.color,
                preset.theme["title"]["title_text"]["color"]
            );
        }
        // A style that brings its own picture brings its colours.
        let mut preset = sample_preset();
        preset.theme = json!({
            "title": {
                "background": "assets/images/bg_hallway.png",
                "title_text": { "color": "#ffffff" }
            }
        });
        let title = preset.apply(&base, &demo_assets()).unwrap().theme.title;
        assert_eq!(title.title_text.color, "#ffffff");
    }
}
