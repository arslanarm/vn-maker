//! Optional `theme.json`: presentation-only player theming.
//!
//! See `spec/theme` for the contract. The theme never changes story behaviour:
//! saves and the story state machine are untouched. Every field is optional and
//! layered over built-in defaults; canonical output omits fields equal to their
//! default, so an all-default theme is exactly `{"theme_version":2}\n`.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::{FormatError, Result};
use crate::validate::{AssetIndex, Issue, IssueKind, Severity};

/// Current theme format version. v1 themes are read and saved as v2.
pub const THEME_VERSION: u32 = 2;
/// File name inside the project folder and bundle.
pub const THEME_FILE: &str = "theme.json";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Theme {
    pub theme_version: u32,
    pub screen: Screen,
    pub fonts: Fonts,
    pub dialogue: Dialogue,
    pub title: Title,
    pub menus: Menus,
    pub quick_bar: QuickBar,
    pub choices: Choices,
    pub save_slots: SaveSlots,
    pub transitions: Transitions,
    pub strings: Strings,
}

impl Default for Theme {
    fn default() -> Self {
        Theme {
            theme_version: THEME_VERSION,
            screen: Screen::default(),
            fonts: Fonts::default(),
            dialogue: Dialogue::default(),
            title: Title::default(),
            menus: Menus::default(),
            quick_bar: QuickBar::default(),
            choices: Choices::default(),
            save_slots: SaveSlots::default(),
            transitions: Transitions::default(),
            strings: Strings::default(),
        }
    }
}

impl Theme {
    /// Parse a partial theme, merging it leaf-wise over the defaults.
    pub fn from_json(text: &str) -> Result<Theme> {
        let mut value: Value = serde_json::from_str(text).map_err(parse_error)?;
        let version = value
            .get("theme_version")
            .and_then(Value::as_u64)
            .map(|v| v.min(u32::MAX as u64) as u32)
            .unwrap_or(1);
        if version > THEME_VERSION {
            return Err(FormatError::UnsupportedVersion {
                found: version,
                supported: THEME_VERSION,
            });
        }
        if version < THEME_VERSION {
            value = migrate(value, version)?;
        }
        normalize_buttons(&mut value);
        let mut merged =
            serde_json::to_value(Theme::default()).map_err(|error| FormatError::Serialize {
                path: THEME_FILE.into(),
                message: error.to_string(),
            })?;
        merge(&mut merged, value);
        serde_json::from_value(merged).map_err(|error| FormatError::Parse {
            path: THEME_FILE.into(),
            message: error.to_string(),
        })
    }

    /// Canonical pretty JSON: defaults omitted, stable order, trailing newline.
    pub fn to_json(&self) -> Result<String> {
        let value = serde_json::to_value(self).map_err(|error| FormatError::Serialize {
            path: THEME_FILE.into(),
            message: error.to_string(),
        })?;
        let default =
            serde_json::to_value(Theme::default()).map_err(|error| FormatError::Serialize {
                path: THEME_FILE.into(),
                message: error.to_string(),
            })?;
        let Value::Object(mut values) = value else {
            return Err(FormatError::Serialize {
                path: THEME_FILE.into(),
                message: "theme did not serialise as an object".into(),
            });
        };
        if let Value::Object(defaults) = &default {
            prune_object(&mut values, defaults);
        }
        values.remove("theme_version");
        if values.is_empty() {
            return Ok(format!("{{\"theme_version\": {THEME_VERSION}}}\n"));
        }
        let canonical = CanonicalTheme {
            theme_version: THEME_VERSION,
            rest: values,
        };
        let mut text =
            serde_json::to_string_pretty(&canonical).map_err(|error| FormatError::Serialize {
                path: THEME_FILE.into(),
                message: error.to_string(),
            })?;
        text.push('\n');
        Ok(text)
    }
}

#[derive(Serialize)]
struct CanonicalTheme {
    theme_version: u32,
    #[serde(flatten)]
    rest: Map<String, Value>,
}

/// Migration hook: older themes gain `theme_version` and default new fields.
pub fn migrate(mut value: Value, from: u32) -> Result<Value> {
    if from > THEME_VERSION {
        return Err(FormatError::UnsupportedVersion {
            found: from,
            supported: THEME_VERSION,
        });
    }
    if let Value::Object(map) = &mut value {
        map.insert("theme_version".into(), Value::from(THEME_VERSION));
    }
    Ok(value)
}

fn parse_error(error: serde_json::Error) -> FormatError {
    FormatError::Parse {
        path: THEME_FILE.into(),
        message: error.to_string(),
    }
}

/// Deep-merges `patch` into `base`; objects merge leaf-wise, other values replace.
fn merge(base: &mut Value, patch: Value) {
    match (base, patch) {
        (Value::Object(base), Value::Object(patch)) => {
            for (key, value) in patch {
                match base.get_mut(&key) {
                    Some(slot) => merge(slot, value),
                    None => {
                        base.insert(key, value);
                    }
                }
            }
        }
        (slot, value) => *slot = value,
    }
}

/// `button: null` means "section default"; a partial button object merges over
/// that section's default style (not the title one).
fn normalize_buttons(value: &mut Value) {
    let defaults = serde_json::to_value(Theme::default()).unwrap_or(Value::Null);
    let Some(root) = value.as_object_mut() else {
        return;
    };
    for section in ["title", "menus", "quick_bar", "choices"] {
        let Some(section_value) = root.get_mut(section).and_then(Value::as_object_mut) else {
            continue;
        };
        match section_value.remove("button") {
            None | Some(Value::Null) => {}
            Some(patch) => {
                if patch.is_object() {
                    let mut base = defaults
                        .get(section)
                        .and_then(|s| s.get("button"))
                        .cloned()
                        .unwrap_or(Value::Null);
                    merge(&mut base, patch);
                    section_value.insert("button".into(), base);
                } else {
                    section_value.insert("button".into(), patch);
                }
            }
        }
    }
}

/// Removes values equal to the default; returns true when `value` became
/// default-equivalent (an object with all default children pruned).
fn prune(value: &mut Value, default: &Value) -> bool {
    if value == default {
        return true;
    }
    match (value, default) {
        (Value::Object(values), Value::Object(defaults)) => {
            prune_object(values, defaults);
            values.is_empty()
        }
        _ => false,
    }
}

/// Prunes default-equal children. `theme_version` is always kept.
fn prune_object(values: &mut Map<String, Value>, defaults: &Map<String, Value>) {
    let keys: Vec<String> = values.keys().cloned().collect();
    for key in keys {
        if key == "theme_version" {
            continue;
        }
        if let Some(default_value) = defaults.get(&key) {
            let is_default = match values.get_mut(&key) {
                Some(slot) => prune(slot, default_value),
                None => false,
            };
            if is_default {
                values.remove(&key);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Scaling {
    #[default]
    Native,
    Stretch,
    Fit,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Screen {
    pub base_width: u32,
    pub base_height: u32,
    pub scaling: Scaling,
    pub letterbox_color: String,
    pub window_title: Option<String>,
    pub icon: Option<String>,
}

impl Default for Screen {
    fn default() -> Self {
        Screen {
            base_width: 1280,
            base_height: 720,
            scaling: Scaling::Native,
            letterbox_color: "#000000".into(),
            window_title: None,
            icon: None,
        }
    }
}

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FontSpec {
    pub path: String,
    pub license: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Fonts {
    pub dialogue: Option<FontSpec>,
    pub name: Option<FontSpec>,
    pub ui: Option<FontSpec>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FontRole {
    Dialogue,
    Name,
    Ui,
}

// ---------------------------------------------------------------------------
// Dialogue
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Anchor {
    #[default]
    Bottom,
    Center,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Align {
    Left,
    #[default]
    Center,
    Right,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LayoutDirection {
    #[default]
    Vertical,
    Horizontal,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Slice {
    pub left: u32,
    pub right: u32,
    pub top: u32,
    pub bottom: u32,
    /// Pixels per theme unit in the source image (1 = authored at theme size,
    /// 4 = a 4x asset). Margins are theme units; this maps them to source px.
    pub scale: u32,
}

impl Default for Slice {
    fn default() -> Self {
        Slice {
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            scale: 1,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct BorderStyle {
    pub color: Option<String>,
    pub width: f64,
}

impl Default for BorderStyle {
    fn default() -> Self {
        BorderStyle {
            color: None,
            width: 0.0,
        }
    }
}

impl BorderStyle {
    fn solid(color: &str, width: f64) -> Self {
        BorderStyle {
            color: Some(color.into()),
            width,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Padding {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct PaddingXY {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Offset {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TextStyle {
    pub font: Option<FontRole>,
    pub color: String,
    pub size: f64,
    pub line_spacing: f64,
}

impl Default for TextStyle {
    fn default() -> Self {
        TextStyle {
            font: None,
            color: "#ffffff".into(),
            size: 30.0,
            line_spacing: 10.0,
        }
    }
}

fn text_style(font: FontRole, color: &str, size: f64) -> TextStyle {
    TextStyle {
        font: Some(font),
        color: color.into(),
        size,
        line_spacing: 0.0,
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct BoxLayout {
    pub anchor: Anchor,
    pub margin_left: f64,
    pub margin_right: f64,
    pub bottom: f64,
    pub width: Option<f64>,
    pub height: f64,
    pub align: Align,
}

impl Default for BoxLayout {
    fn default() -> Self {
        BoxLayout {
            anchor: Anchor::Bottom,
            margin_left: 24.0,
            margin_right: 24.0,
            bottom: 24.0,
            width: None,
            height: 250.0,
            align: Align::Center,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct BoxStyle {
    pub layout: BoxLayout,
    pub color: String,
    pub opacity: f64,
    pub image: Option<String>,
    pub slice: Slice,
    pub border: BorderStyle,
    pub padding: Padding,
}

impl Default for BoxStyle {
    fn default() -> Self {
        BoxStyle {
            layout: BoxLayout::default(),
            color: "#080a12".into(),
            opacity: 0.88,
            image: None,
            slice: Slice::default(),
            border: BorderStyle::solid("#7896d2", 2.0),
            padding: Padding {
                left: 24.0,
                top: 20.0,
                right: 24.0,
                bottom: 58.0,
            },
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct PlateStyle {
    pub color: Option<String>,
    pub opacity: f64,
    pub image: Option<String>,
    pub slice: Slice,
    pub border: BorderStyle,
    pub padding: PaddingXY,
}

impl Default for PlateStyle {
    fn default() -> Self {
        PlateStyle {
            color: None,
            opacity: 1.0,
            image: None,
            slice: Slice::default(),
            border: BorderStyle::default(),
            padding: PaddingXY::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct NameStyle {
    pub offset: Offset,
    pub plate: PlateStyle,
    pub text: TextStyle,
}

impl Default for NameStyle {
    fn default() -> Self {
        NameStyle {
            offset: Offset { x: 24.0, y: 20.0 },
            plate: PlateStyle::default(),
            text: text_style(FontRole::Name, "#96beff", 28.0),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ContinueIndicator {
    pub image: Option<String>,
    pub color: String,
    pub size: f64,
}

impl Default for ContinueIndicator {
    fn default() -> Self {
        ContinueIndicator {
            image: None,
            color: "#b4c8f0".into(),
            size: 16.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TypewriterSound {
    pub path: String,
    pub volume: f64,
    pub every_chars: u32,
    pub min_interval_ms: u32,
}

impl Default for TypewriterSound {
    fn default() -> Self {
        TypewriterSound {
            path: String::new(),
            volume: 0.5,
            every_chars: 2,
            min_interval_ms: 30,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Dialogue {
    pub r#box: BoxStyle,
    pub text: TextStyle,
    pub name: NameStyle,
    pub continue_indicator: ContinueIndicator,
    pub typewriter_sound: Option<TypewriterSound>,
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct StateStyle {
    pub color: String,
    pub opacity: f64,
    pub image: Option<String>,
    pub slice: Slice,
    pub border: BorderStyle,
}

impl Default for StateStyle {
    fn default() -> Self {
        StateStyle {
            color: "#141a28".into(),
            opacity: 1.0,
            image: None,
            slice: Slice::default(),
            // A state that supplies an image but omits `border` must not get a
            // stray rectangle over the art; built-in themes set borders via
            // `state()` below.
            border: BorderStyle::default(),
        }
    }
}

fn state(color: &str, border: &str, width: f64) -> StateStyle {
    StateStyle {
        color: color.into(),
        opacity: 1.0,
        image: None,
        slice: Slice::default(),
        border: BorderStyle::solid(border, width),
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ButtonSounds {
    pub hover: Option<String>,
    pub click: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ButtonStyle {
    pub normal: StateStyle,
    pub hover: StateStyle,
    pub pressed: StateStyle,
    pub text: TextStyle,
    pub sounds: ButtonSounds,
}

impl Default for ButtonStyle {
    fn default() -> Self {
        standard_button("#465a82", FontRole::Ui, 24.0)
    }
}

fn standard_button(normal_border: &str, font: FontRole, size: f64) -> ButtonStyle {
    ButtonStyle {
        normal: state("#141a28", normal_border, 2.0),
        hover: state("#3c5a96", "#aac8ff", 2.0),
        pressed: state("#2d4678", "#aac8ff", 2.0),
        text: text_style(font, "#ffffff", size),
        sounds: ButtonSounds::default(),
    }
}

fn quick_button() -> ButtonStyle {
    ButtonStyle {
        normal: state("#182032", "#50648c", 1.0),
        hover: state("#32466e", "#50648c", 1.0),
        pressed: state("#4682c8", "#bedcff", 1.0),
        text: text_style(FontRole::Ui, "#cddcf5", 16.0),
        sounds: ButtonSounds::default(),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TitleAction {
    NewGame,
    Continue,
    Load,
    Settings,
    Quit,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TitleButton {
    pub action: TitleAction,
    pub label: Option<String>,
    pub show: bool,
}

impl Default for TitleButton {
    fn default() -> Self {
        TitleButton {
            action: TitleAction::NewGame,
            label: None,
            show: true,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Title {
    pub background: Option<String>,
    pub background_color: String,
    pub logo: Option<String>,
    pub music: Option<String>,
    pub title_text: TextStyle,
    pub subtitle_text: TextStyle,
    pub button_layout: LayoutDirection,
    pub button_position: Point,
    pub button_width: f64,
    pub button_gap: f64,
    pub button: ButtonStyle,
    pub buttons: Vec<TitleButton>,
}

impl Default for Title {
    fn default() -> Self {
        Title {
            background: None,
            background_color: "#0a0e1a".into(),
            logo: None,
            music: None,
            title_text: text_style(FontRole::Ui, "#ffffff", 64.0),
            subtitle_text: text_style(FontRole::Ui, "#96b4e6", 24.0),
            button_layout: LayoutDirection::Vertical,
            button_position: Point { x: 0.5, y: 0.5 },
            button_width: 820.0,
            button_gap: 12.0,
            button: standard_button("#465a82", FontRole::Ui, 24.0),
            buttons: vec![
                TitleButton {
                    action: TitleAction::NewGame,
                    label: None,
                    show: true,
                },
                TitleButton {
                    action: TitleAction::Continue,
                    label: None,
                    show: true,
                },
                TitleButton {
                    action: TitleAction::Load,
                    label: None,
                    show: true,
                },
                TitleButton {
                    action: TitleAction::Settings,
                    label: None,
                    show: true,
                },
                TitleButton {
                    action: TitleAction::Quit,
                    label: None,
                    show: true,
                },
            ],
        }
    }
}

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct MenuImages {
    pub pause: Option<String>,
    pub save: Option<String>,
    pub load: Option<String>,
    pub settings: Option<String>,
    pub backlog: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SliderStyle {
    pub track_color: String,
    pub track_height: f64,
    pub fill_color: String,
    pub knob_color: String,
    pub knob_size: f64,
    pub knob_image: Option<String>,
}

impl Default for SliderStyle {
    fn default() -> Self {
        SliderStyle {
            track_color: "#283246".into(),
            track_height: 8.0,
            fill_color: "#7896d2".into(),
            knob_color: "#d2e6ff".into(),
            knob_size: 18.0,
            knob_image: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CheckboxStyle {
    pub off_color: String,
    pub on_color: String,
    pub knob_color: String,
    pub width: f64,
    pub height: f64,
    pub off_image: Option<String>,
    pub on_image: Option<String>,
}

impl Default for CheckboxStyle {
    fn default() -> Self {
        CheckboxStyle {
            off_color: "#2d374b".into(),
            on_color: "#4682c8".into(),
            knob_color: "#e1ebff".into(),
            width: 54.0,
            height: 28.0,
            off_image: None,
            on_image: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Menus {
    pub background_color: String,
    pub background_opacity: f64,
    pub background_images: MenuImages,
    pub heading: TextStyle,
    pub hint: TextStyle,
    pub button: ButtonStyle,
    pub slider: SliderStyle,
    pub checkbox: CheckboxStyle,
}

impl Default for Menus {
    fn default() -> Self {
        Menus {
            background_color: "#04060c".into(),
            background_opacity: 0.78,
            background_images: MenuImages::default(),
            heading: text_style(FontRole::Ui, "#ffffff", 34.0),
            hint: text_style(FontRole::Ui, "#96aad2", 18.0),
            button: standard_button("#465a82", FontRole::Ui, 24.0),
            slider: SliderStyle::default(),
            checkbox: CheckboxStyle::default(),
        }
    }
}

// ---------------------------------------------------------------------------
// Quick bar / choices / save slots / transitions
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuickPosition {
    #[default]
    BoxBottom,
    ScreenBottom,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuickAction {
    Backlog,
    Skip,
    Auto,
    Save,
    Load,
    Quicksave,
    Quickload,
    Settings,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QuickButton {
    pub action: QuickAction,
    pub label: Option<String>,
    pub show: bool,
}

impl Default for QuickButton {
    fn default() -> Self {
        QuickButton {
            action: QuickAction::Backlog,
            label: None,
            show: true,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QuickBar {
    pub enabled: bool,
    pub position: QuickPosition,
    pub align: Align,
    pub margin: f64,
    pub gap: f64,
    pub button: ButtonStyle,
    pub buttons: Vec<QuickButton>,
}

impl Default for QuickBar {
    fn default() -> Self {
        let actions = [
            QuickAction::Backlog,
            QuickAction::Skip,
            QuickAction::Auto,
            QuickAction::Save,
            QuickAction::Load,
            QuickAction::Quicksave,
            QuickAction::Quickload,
            QuickAction::Settings,
        ];
        QuickBar {
            enabled: true,
            position: QuickPosition::BoxBottom,
            align: Align::Center,
            margin: 8.0,
            gap: 6.0,
            button: quick_button(),
            buttons: actions
                .into_iter()
                .map(|action| QuickButton {
                    action,
                    label: None,
                    show: true,
                })
                .collect(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Choices {
    pub layout: LayoutDirection,
    pub position: Point,
    pub width: f64,
    pub max_width: f64,
    pub height: f64,
    pub gap: f64,
    pub button: ButtonStyle,
}

impl Default for Choices {
    fn default() -> Self {
        Choices {
            layout: LayoutDirection::Vertical,
            position: Point { x: 0.5, y: 0.5 },
            width: 0.62,
            max_width: 760.0,
            height: 58.0,
            gap: 14.0,
            button: standard_button("#50648c", FontRole::Dialogue, 26.0),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Thumbnail {
    #[default]
    Off,
    Small,
    Large,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SaveLayout {
    #[default]
    List,
    Grid,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SaveSlots {
    pub thumbnail: Thumbnail,
    pub layout: SaveLayout,
    pub columns: u32,
}

impl Default for SaveSlots {
    fn default() -> Self {
        SaveSlots {
            thumbnail: Thumbnail::Off,
            layout: SaveLayout::List,
            columns: 1,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Transitions {
    pub scene_fade_ms: u32,
    pub color: String,
}

impl Default for Transitions {
    fn default() -> Self {
        Transitions {
            scene_fade_ms: 0,
            color: "#000000".into(),
        }
    }
}

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct MenuStrings {
    pub new_game: String,
    pub r#continue: String,
    pub load: String,
    pub settings: String,
    pub quit: String,
    pub resume: String,
    pub save: String,
    pub backlog: String,
    pub title: String,
    pub back: String,
    /// Label for an empty save slot in the save/load list (not the toast).
    pub empty_slot: String,
}

impl Default for MenuStrings {
    fn default() -> Self {
        MenuStrings {
            new_game: "New Game".into(),
            r#continue: "Continue".into(),
            load: "Load".into(),
            settings: "Settings".into(),
            quit: "Quit".into(),
            resume: "Resume".into(),
            save: "Save".into(),
            backlog: "Backlog".into(),
            title: "Title".into(),
            back: "Back".into(),
            empty_slot: "— empty —".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QuickStrings {
    pub backlog: String,
    pub skip: String,
    pub auto: String,
    pub save: String,
    pub load: String,
    pub quicksave: String,
    pub quickload: String,
    pub settings: String,
}

impl Default for QuickStrings {
    fn default() -> Self {
        QuickStrings {
            backlog: "Backlog".into(),
            skip: "Skip".into(),
            auto: "Auto".into(),
            save: "Save".into(),
            load: "Load".into(),
            quicksave: "Q.Save".into(),
            quickload: "Q.Load".into(),
            settings: "Settings".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Headings {
    pub pause: String,
    pub save_game: String,
    pub load_game: String,
    pub settings: String,
    pub backlog: String,
    pub the_end: String,
}

impl Default for Headings {
    fn default() -> Self {
        Headings {
            pause: "Paused".into(),
            save_game: "Save game".into(),
            load_game: "Load game".into(),
            settings: "Settings".into(),
            backlog: "Backlog".into(),
            the_end: "The End".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SettingsStrings {
    pub text_speed: String,
    pub auto_advance: String,
    pub auto_delay: String,
    pub skip_unread: String,
    pub music_volume: String,
    pub sound_volume: String,
    /// Unit after the text-speed value, e.g. "chars/s" / "симв./с".
    pub text_speed_unit: String,
    /// Unit after the auto-delay value, e.g. "s" / "с".
    pub auto_delay_unit: String,
    /// Decimal separator for setting values, e.g. "." / ",".
    pub decimal_separator: String,
}

impl Default for SettingsStrings {
    fn default() -> Self {
        SettingsStrings {
            text_speed: "Text speed".into(),
            auto_advance: "Auto-advance".into(),
            auto_delay: "Auto delay".into(),
            skip_unread: "Skip unread".into(),
            music_volume: "Music volume".into(),
            sound_volume: "Sound volume".into(),
            text_speed_unit: "chars/s".into(),
            auto_delay_unit: "s".into(),
            decimal_separator: ".".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ToastStrings {
    pub quick_saved: String,
    pub nothing_to_load: String,
    pub loaded_quick_save: String,
    pub no_saved_game: String,
    pub saved_slot: String,
    pub empty_slot: String,
}

impl Default for ToastStrings {
    fn default() -> Self {
        ToastStrings {
            quick_saved: "Quick saved".into(),
            nothing_to_load: "Nothing to load".into(),
            loaded_quick_save: "Loaded quick save".into(),
            no_saved_game: "No saved game yet".into(),
            saved_slot: "Saved to slot {slot}".into(),
            empty_slot: "Slot {slot} is empty".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TitleStrings {
    pub subtitle: String,
}

impl Default for TitleStrings {
    fn default() -> Self {
        TitleStrings {
            subtitle: "VN-Maker".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HintStrings {
    pub backlog: String,
    pub save: String,
    pub load: String,
    pub settings: String,
    pub end: String,
}

impl Default for HintStrings {
    fn default() -> Self {
        HintStrings {
            backlog: "Up/Down or wheel to scroll; Esc/right-click to go back".into(),
            save: "Click a slot; wheel to scroll; Esc/right-click to go back".into(),
            load: "Click a saved slot; wheel to scroll; Esc/right-click to go back".into(),
            settings:
                "Click or drag a slider, wheel or Left/Right to adjust; Esc/right-click to go back"
                    .into(),
            end: "Click or press Enter to return to the title".into(),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Strings {
    pub menu: MenuStrings,
    pub quick: QuickStrings,
    pub headings: Headings,
    pub settings: SettingsStrings,
    pub toasts: ToastStrings,
    pub title: TitleStrings,
    pub hints: HintStrings,
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/// Validate a theme against the project's asset index.
pub fn validate(theme: &Theme, assets: &AssetIndex) -> Vec<Issue> {
    let mut validator = Validator {
        assets,
        issues: Vec::new(),
    };
    validator.screen(&theme.screen);
    validator.fonts(&theme.fonts);
    validator.dialogue(&theme.dialogue);
    validator.title(&theme.title);
    validator.menus(&theme.menus);
    validator.quick_bar(&theme.quick_bar);
    validator.choices(&theme.choices);
    validator.save_slots(&theme.save_slots);
    validator.transitions(&theme.transitions);
    validator.strings(&theme.strings);
    validator.issues
}

struct Validator<'a> {
    assets: &'a AssetIndex,
    issues: Vec<Issue>,
}

impl<'a> Validator<'a> {
    fn issue(&mut self, severity: Severity, kind: IssueKind, field: &str, message: String) {
        self.issue_value(severity, kind, field, None, message);
    }

    fn issue_value(
        &mut self,
        severity: Severity,
        kind: IssueKind,
        field: &str,
        value: Option<&str>,
        message: String,
    ) {
        let mut params = std::collections::BTreeMap::new();
        params.insert("field".to_string(), field.to_string());
        if let Some(value) = value {
            let key = match kind {
                IssueKind::ThemeMissingAsset | IssueKind::ThemeInvalidAssetPath => "asset",
                _ => "value",
            };
            params.insert(key.to_string(), value.to_string());
        }
        self.issues.push(Issue {
            severity,
            kind,
            scene: None,
            step: None,
            field: field.to_string(),
            message,
            params,
        });
    }

    fn error(&mut self, kind: IssueKind, field: &str, message: String) {
        self.issue(Severity::Error, kind, field, message);
    }

    fn error_value(&mut self, kind: IssueKind, field: &str, value: &str, message: String) {
        self.issue_value(Severity::Error, kind, field, Some(value), message);
    }

    fn number(&mut self, field: &str, value: f64, min: f64, max: f64) {
        if !value.is_finite() || value < min || value > max {
            let shown = value.to_string();
            self.error_value(
                IssueKind::ThemeValue,
                field,
                &shown,
                format!("{field} must be between {min} and {max} (got {value})."),
            );
        }
    }

    fn unit(&mut self, field: &str, value: f64) {
        self.number(field, value, 0.0, 1.0);
    }

    fn color(&mut self, field: &str, value: Option<&str>) {
        if let Some(value) = value {
            if !is_color(value) {
                self.error_value(
                    IssueKind::ThemeValue,
                    field,
                    value,
                    format!("{field} must be #rgb or #rrggbb (got \"{value}\")."),
                );
            }
        }
    }

    fn asset(&mut self, field: &str, path: Option<&str>) {
        let Some(path) = path else { return };
        self.asset_in(field, path, false);
    }

    fn asset_in(&mut self, field: &str, path: &str, font: bool) {
        let safe = path.starts_with("assets/") && crate::bundle::validate_entry_path(path).is_ok();
        if !safe || (font && !path.starts_with("assets/fonts/")) {
            self.error_value(
                IssueKind::ThemeInvalidAssetPath,
                field,
                path,
                format!("{field} \"{path}\" must be a project-relative path under {} (forward slashes, no `..`).", if font { "assets/fonts/" } else { "assets/" }),
            );
        } else if !self.assets.contains(path) {
            self.error_value(
                IssueKind::ThemeMissingAsset,
                field,
                path,
                format!("{field} points at missing asset \"{path}\"."),
            );
        }
    }

    fn text_style(&mut self, field: &str, style: &TextStyle) {
        self.color(&format!("{field}.color"), Some(&style.color));
        self.number(&format!("{field}.size"), style.size, 8.0, 200.0);
        self.number(
            &format!("{field}.line_spacing"),
            style.line_spacing,
            0.0,
            100.0,
        );
    }

    fn state_style(&mut self, field: &str, style: &StateStyle) {
        self.color(&format!("{field}.color"), Some(&style.color));
        self.unit(&format!("{field}.opacity"), style.opacity);
        self.asset(&format!("{field}.image"), style.image.as_deref());
        self.border(&format!("{field}.border"), &style.border);
    }

    fn border(&mut self, field: &str, border: &BorderStyle) {
        self.color(&format!("{field}.color"), border.color.as_deref());
        self.number(&format!("{field}.width"), border.width, 0.0, 40.0);
    }

    fn button(&mut self, field: &str, button: &ButtonStyle) {
        self.state_style(&format!("{field}.normal"), &button.normal);
        self.state_style(&format!("{field}.hover"), &button.hover);
        self.state_style(&format!("{field}.pressed"), &button.pressed);
        self.text_style(&format!("{field}.text"), &button.text);
        self.asset(
            &format!("{field}.sounds.hover"),
            button.sounds.hover.as_deref(),
        );
        self.asset(
            &format!("{field}.sounds.click"),
            button.sounds.click.as_deref(),
        );
    }

    fn screen(&mut self, screen: &Screen) {
        if !(640..=3840).contains(&screen.base_width) {
            self.error(
                IssueKind::ThemeValue,
                "screen.base_width",
                "screen.base_width must be between 640 and 3840.".into(),
            );
        }
        if !(360..=2160).contains(&screen.base_height) {
            self.error(
                IssueKind::ThemeValue,
                "screen.base_height",
                "screen.base_height must be between 360 and 2160.".into(),
            );
        }
        let ratio = screen.base_width as f64 / screen.base_height.max(1) as f64;
        if (ratio - 16.0 / 9.0).abs() > 0.1 && (ratio - 4.0 / 3.0).abs() > 0.1 {
            self.issue(
                Severity::Warning,
                IssueKind::ThemeValue,
                "screen.base_width",
                "The design resolution is neither 16:9 nor 4:3; scaling may look odd.".into(),
            );
        }
        self.color("screen.letterbox_color", Some(&screen.letterbox_color));
        if let Some(title) = &screen.window_title {
            self.string_limit("screen.window_title", title, 120);
        }
        if let Some(icon) = &screen.icon {
            self.asset("screen.icon", Some(icon));
        }
    }

    fn fonts(&mut self, fonts: &Fonts) {
        for (role, spec) in [
            ("dialogue", &fonts.dialogue),
            ("name", &fonts.name),
            ("ui", &fonts.ui),
        ] {
            let Some(spec) = spec else { continue };
            let field = format!("fonts.{role}.path");
            if !spec.path.ends_with(".ttf") && !spec.path.ends_with(".otf") {
                self.error_value(
                    IssueKind::ThemeValue,
                    &field,
                    &spec.path,
                    format!("{field} must be a .ttf or .otf file."),
                );
            }
            self.asset_in(&field, &spec.path, true);
            let license_field = format!("fonts.{role}.license");
            if spec.license.trim().is_empty() {
                self.error_value(
                    IssueKind::ThemeMissingFontLicense,
                    &license_field,
                    &format!("fonts.{role}"),
                    format!("{license_field} is required for a custom font."),
                );
            } else if !self.assets.contains(&spec.license) {
                self.error_value(
                    IssueKind::ThemeMissingFontLicense,
                    &license_field,
                    &spec.license,
                    format!("{license_field} points at missing licence \"{}\" (the font must ship with its licence).", spec.license),
                );
            }
        }
    }

    fn dialogue(&mut self, dialogue: &Dialogue) {
        self.color("dialogue.box.color", Some(&dialogue.r#box.color));
        self.unit("dialogue.box.opacity", dialogue.r#box.opacity);
        self.asset("dialogue.box.image", dialogue.r#box.image.as_deref());
        self.border("dialogue.box.border", &dialogue.r#box.border);
        self.number(
            "dialogue.box.layout.margin_left",
            dialogue.r#box.layout.margin_left,
            0.0,
            1000.0,
        );
        self.number(
            "dialogue.box.layout.margin_right",
            dialogue.r#box.layout.margin_right,
            0.0,
            1000.0,
        );
        self.number(
            "dialogue.box.layout.bottom",
            dialogue.r#box.layout.bottom,
            0.0,
            1000.0,
        );
        self.number(
            "dialogue.box.layout.height",
            dialogue.r#box.layout.height,
            60.0,
            2160.0,
        );
        if let Some(width) = dialogue.r#box.layout.width {
            self.number("dialogue.box.layout.width", width, 64.0, 3840.0);
        }
        for (name, value) in [
            ("left", dialogue.r#box.padding.left),
            ("top", dialogue.r#box.padding.top),
            ("right", dialogue.r#box.padding.right),
            ("bottom", dialogue.r#box.padding.bottom),
        ] {
            self.number(&format!("dialogue.box.padding.{name}"), value, 0.0, 500.0);
        }
        self.text_style("dialogue.text", &dialogue.text);
        self.text_style("dialogue.name.text", &dialogue.name.text);
        self.color(
            "dialogue.name.plate.color",
            dialogue.name.plate.color.as_deref(),
        );
        self.unit("dialogue.name.plate.opacity", dialogue.name.plate.opacity);
        self.asset(
            "dialogue.name.plate.image",
            dialogue.name.plate.image.as_deref(),
        );
        self.border("dialogue.name.plate.border", &dialogue.name.plate.border);
        self.color(
            "dialogue.continue_indicator.color",
            Some(&dialogue.continue_indicator.color),
        );
        self.number(
            "dialogue.continue_indicator.size",
            dialogue.continue_indicator.size,
            6.0,
            64.0,
        );
        self.asset(
            "dialogue.continue_indicator.image",
            dialogue.continue_indicator.image.as_deref(),
        );
        if let Some(sound) = &dialogue.typewriter_sound {
            self.asset("dialogue.typewriter_sound.path", Some(&sound.path));
            self.unit("dialogue.typewriter_sound.volume", sound.volume);
            if !(1..=50).contains(&sound.every_chars) {
                self.error(
                    IssueKind::ThemeValue,
                    "dialogue.typewriter_sound.every_chars",
                    "dialogue.typewriter_sound.every_chars must be 1..=50.".into(),
                );
            }
            if sound.min_interval_ms > 1000 {
                self.error(
                    IssueKind::ThemeValue,
                    "dialogue.typewriter_sound.min_interval_ms",
                    "dialogue.typewriter_sound.min_interval_ms must be 0..=1000.".into(),
                );
            }
        }
    }

    fn title(&mut self, title: &Title) {
        self.asset("title.background", title.background.as_deref());
        self.color("title.background_color", Some(&title.background_color));
        self.asset("title.logo", title.logo.as_deref());
        self.asset("title.music", title.music.as_deref());
        self.text_style("title.title_text", &title.title_text);
        self.text_style("title.subtitle_text", &title.subtitle_text);
        self.unit("title.button_position.x", title.button_position.x);
        self.unit("title.button_position.y", title.button_position.y);
        self.number("title.button_width", title.button_width, 80.0, 2000.0);
        self.number("title.button_gap", title.button_gap, 0.0, 100.0);
        self.button("title.button", &title.button);
        self.actions(
            "title.buttons",
            title
                .buttons
                .iter()
                .map(|b| (b.action as u32, b.show, b.label.as_deref())),
            200,
        );
    }

    fn actions<'b>(
        &mut self,
        field: &str,
        buttons: impl Iterator<Item = (u32, bool, Option<&'b str>)>,
        max_label: usize,
    ) {
        let mut seen = BTreeSet::new();
        for (action, _show, label) in buttons {
            if !seen.insert(action) {
                self.error(
                    IssueKind::ThemeValue,
                    field,
                    format!("{field} contains the same action more than once."),
                );
            }
            if let Some(label) = label {
                self.string_limit(&format!("{field}[].label"), label, max_label);
            }
        }
    }

    fn menus(&mut self, menus: &Menus) {
        self.color("menus.background_color", Some(&menus.background_color));
        self.unit("menus.background_opacity", menus.background_opacity);
        for (name, path) in [
            ("pause", &menus.background_images.pause),
            ("save", &menus.background_images.save),
            ("load", &menus.background_images.load),
            ("settings", &menus.background_images.settings),
            ("backlog", &menus.background_images.backlog),
        ] {
            self.asset(&format!("menus.background_images.{name}"), path.as_deref());
        }
        self.text_style("menus.heading", &menus.heading);
        self.text_style("menus.hint", &menus.hint);
        self.button("menus.button", &menus.button);
        for (name, color) in [
            ("track_color", &menus.slider.track_color),
            ("fill_color", &menus.slider.fill_color),
            ("knob_color", &menus.slider.knob_color),
        ] {
            self.color(&format!("menus.slider.{name}"), Some(color));
        }
        self.number(
            "menus.slider.track_height",
            menus.slider.track_height,
            2.0,
            60.0,
        );
        self.number("menus.slider.knob_size", menus.slider.knob_size, 6.0, 60.0);
        if menus.slider.knob_size < menus.slider.track_height {
            self.error(
                IssueKind::ThemeValue,
                "menus.slider.knob_size",
                "menus.slider.knob_size must be at least the track height.".into(),
            );
        }
        self.asset(
            "menus.slider.knob_image",
            menus.slider.knob_image.as_deref(),
        );
        for (name, color) in [
            ("off_color", &menus.checkbox.off_color),
            ("on_color", &menus.checkbox.on_color),
            ("knob_color", &menus.checkbox.knob_color),
        ] {
            self.color(&format!("menus.checkbox.{name}"), Some(color));
        }
        self.number("menus.checkbox.width", menus.checkbox.width, 20.0, 200.0);
        self.number("menus.checkbox.height", menus.checkbox.height, 12.0, 100.0);
        self.asset(
            "menus.checkbox.off_image",
            menus.checkbox.off_image.as_deref(),
        );
        self.asset(
            "menus.checkbox.on_image",
            menus.checkbox.on_image.as_deref(),
        );
    }

    fn quick_bar(&mut self, quick: &QuickBar) {
        self.number("quick_bar.margin", quick.margin, 0.0, 100.0);
        self.number("quick_bar.gap", quick.gap, 0.0, 40.0);
        self.button("quick_bar.button", &quick.button);
        self.actions(
            "quick_bar.buttons",
            quick
                .buttons
                .iter()
                .map(|b| (b.action as u32, b.show, b.label.as_deref())),
            24,
        );
    }

    fn choices(&mut self, choices: &Choices) {
        self.unit("choices.position.x", choices.position.x);
        self.unit("choices.position.y", choices.position.y);
        self.number("choices.width", choices.width, 0.1, 1.0);
        self.number("choices.max_width", choices.max_width, 120.0, 1400.0);
        self.number("choices.height", choices.height, 24.0, 200.0);
        self.number("choices.gap", choices.gap, 0.0, 60.0);
        self.button("choices.button", &choices.button);
    }

    fn save_slots(&mut self, save_slots: &SaveSlots) {
        if !(1..=3).contains(&save_slots.columns) {
            self.error(
                IssueKind::ThemeValue,
                "save_slots.columns",
                "save_slots.columns must be 1..=3.".into(),
            );
        }
    }

    fn transitions(&mut self, transitions: &Transitions) {
        if transitions.scene_fade_ms > 2000 {
            self.error(
                IssueKind::ThemeValue,
                "transitions.scene_fade_ms",
                "transitions.scene_fade_ms must be 0..=2000.".into(),
            );
        }
        self.color("transitions.color", Some(&transitions.color));
    }

    fn strings(&mut self, strings: &Strings) {
        let fields: [(&str, &String); 46] = [
            ("menu.new_game", &strings.menu.new_game),
            ("menu.continue", &strings.menu.r#continue),
            ("menu.load", &strings.menu.load),
            ("menu.settings", &strings.menu.settings),
            ("menu.quit", &strings.menu.quit),
            ("menu.resume", &strings.menu.resume),
            ("menu.save", &strings.menu.save),
            ("menu.backlog", &strings.menu.backlog),
            ("menu.title", &strings.menu.title),
            ("menu.back", &strings.menu.back),
            ("menu.empty_slot", &strings.menu.empty_slot),
            ("quick.backlog", &strings.quick.backlog),
            ("quick.skip", &strings.quick.skip),
            ("quick.auto", &strings.quick.auto),
            ("quick.save", &strings.quick.save),
            ("quick.load", &strings.quick.load),
            ("quick.quicksave", &strings.quick.quicksave),
            ("quick.quickload", &strings.quick.quickload),
            ("quick.settings", &strings.quick.settings),
            ("headings.pause", &strings.headings.pause),
            ("headings.save_game", &strings.headings.save_game),
            ("headings.load_game", &strings.headings.load_game),
            ("headings.settings", &strings.headings.settings),
            ("headings.backlog", &strings.headings.backlog),
            ("headings.the_end", &strings.headings.the_end),
            ("settings.text_speed", &strings.settings.text_speed),
            ("settings.auto_advance", &strings.settings.auto_advance),
            ("settings.auto_delay", &strings.settings.auto_delay),
            ("settings.skip_unread", &strings.settings.skip_unread),
            ("settings.music_volume", &strings.settings.music_volume),
            ("settings.sound_volume", &strings.settings.sound_volume),
            (
                "settings.text_speed_unit",
                &strings.settings.text_speed_unit,
            ),
            (
                "settings.auto_delay_unit",
                &strings.settings.auto_delay_unit,
            ),
            (
                "settings.decimal_separator",
                &strings.settings.decimal_separator,
            ),
            ("toasts.quick_saved", &strings.toasts.quick_saved),
            ("toasts.nothing_to_load", &strings.toasts.nothing_to_load),
            (
                "toasts.loaded_quick_save",
                &strings.toasts.loaded_quick_save,
            ),
            ("toasts.no_saved_game", &strings.toasts.no_saved_game),
            ("toasts.saved_slot", &strings.toasts.saved_slot),
            ("toasts.empty_slot", &strings.toasts.empty_slot),
            ("title.subtitle", &strings.title.subtitle),
            ("hints.backlog", &strings.hints.backlog),
            ("hints.save", &strings.hints.save),
            ("hints.load", &strings.hints.load),
            ("hints.settings", &strings.hints.settings),
            ("hints.end", &strings.hints.end),
        ];
        for (field, value) in fields {
            self.string_limit(&format!("strings.{field}"), value, 200);
        }
    }

    fn string_limit(&mut self, field: &str, value: &str, max: usize) {
        if value.chars().count() > max {
            let value_string = value.to_string();
            self.error_value(
                IssueKind::ThemeValue,
                field,
                &value_string,
                format!("{field} must be at most {max} characters."),
            );
        }
        if value.chars().any(char::is_control) {
            self.error(
                IssueKind::ThemeValue,
                field,
                format!("{field} must not contain control characters/newlines."),
            );
        }
    }
}

fn is_color(value: &str) -> bool {
    let Some(hex) = value.strip_prefix('#') else {
        return false;
    };
    (hex.len() == 3 || hex.len() == 6) && hex.chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_theme_is_just_the_version() {
        assert_eq!(
            Theme::default().to_json().unwrap(),
            "{\"theme_version\": 2}\n"
        );
    }

    #[test]
    fn empty_slot_list_label_has_the_pre_theme_default() {
        assert_eq!(Theme::default().strings.menu.empty_slot, "— empty —");
    }

    #[test]
    fn round_trip_and_defaults_are_omitted() {
        let theme =
            Theme::from_json(r##"{"dialogue":{"box":{"color":"#112233"},"text":{"size":40}}}"##)
                .unwrap();
        assert_eq!(theme.dialogue.r#box.color, "#112233");
        assert_eq!(theme.dialogue.text.size, 40.0);
        assert_eq!(theme.dialogue.r#box.opacity, 0.88, "other defaults kept");
        let json = theme.to_json().unwrap();
        let again = Theme::from_json(&json).unwrap();
        assert_eq!(theme, again);
        assert_eq!(json, again.to_json().unwrap());
        assert!(json.contains("\"dialogue\""));
        assert!(json.contains("\"color\": \"#112233\""));
        assert!(!json.contains("opacity"), "default leaves omitted: {json}");
    }

    #[test]
    fn unknown_fields_are_rejected() {
        let error = Theme::from_json(r#"{"dialogue":{"box":{"bogus":1}}}"#).unwrap_err();
        assert!(error.to_string().contains("bogus"), "{error}");
    }

    #[test]
    fn partial_button_merges_over_section_defaults() {
        let theme =
            Theme::from_json(r##"{"quick_bar":{"button":{"normal":{"color":"#ff0000"}}}}"##)
                .unwrap();
        assert_eq!(theme.quick_bar.button.normal.color, "#ff0000");
        assert_eq!(
            theme.quick_bar.button.normal.border.color.as_deref(),
            Some("#50648c")
        );
        assert_eq!(theme.quick_bar.button.text.size, 16.0);
        let json = theme.to_json().unwrap();
        assert!(json.contains("#ff0000"));
        assert!(
            !json.contains("#141a28"),
            "title default must not leak: {json}"
        );
    }

    #[test]
    fn validation_catches_bad_values_assets_and_actions() {
        let mut theme = Theme::default();
        let assets = AssetIndex::from_paths(["assets/images/box.png"]);
        theme.dialogue.r#box.color = "red".into();
        theme.dialogue.r#box.opacity = 2.0;
        theme.dialogue.r#box.image = Some("assets/images/missing.png".into());
        theme.dialogue.text.size = 4.0;
        theme.title.buttons.push(TitleButton {
            action: TitleAction::NewGame,
            label: None,
            show: true,
        });
        theme.fonts.dialogue = Some(FontSpec {
            path: "assets/images/box.png".into(),
            license: String::new(),
        });
        theme.menus.slider.knob_size = 4.0;
        theme.strings.menu.load = "x".repeat(201);
        let issues = validate(&theme, &assets);
        let kinds: std::collections::BTreeSet<_> = issues.iter().map(|i| i.kind).collect();
        assert!(kinds.contains(&IssueKind::ThemeValue));
        assert!(kinds.contains(&IssueKind::ThemeMissingAsset));
        assert!(kinds.contains(&IssueKind::ThemeInvalidAssetPath));
        assert!(kinds.contains(&IssueKind::ThemeMissingFontLicense));
        assert!(issues.iter().any(|i| i.field == "dialogue.box.color"));
    }

    #[test]
    fn fractional_values_and_key_order_are_canonical() {
        let input = r##"{
          "theme_version": 1,
          "choices": {"position": {"x": 0.3, "y": 0.55}, "width": 0.7},
          "dialogue": {"box": {"opacity": 0.9}, "text": {"line_spacing": 1.5}}
        }"##;
        let theme = Theme::from_json(input).unwrap();
        let json = theme.to_json().unwrap();
        assert!(json.starts_with("{\n  \"theme_version\": 2,"), "{json}");
        assert!(json.contains("\"opacity\": 0.9"), "{json}");
        assert!(json.contains("\"x\": 0.3"), "{json}");
        assert!(json.contains("\"width\": 0.7"), "{json}");
        assert!(json.contains("\"line_spacing\": 1.5"), "{json}");
        assert!(!json.contains("0.899"), "f32 noise: {json}");
        assert!(!json.contains("0.6999"), "f32 noise: {json}");
        assert_eq!(
            json,
            Theme::from_json(&json).unwrap().to_json().unwrap(),
            "load->save must be byte-identical"
        );
    }

    #[test]
    fn v0_theme_is_migrated() {
        let theme =
            Theme::from_json(r#"{"theme_version":0,"screen":{"base_width":1920}}"#).unwrap();
        assert_eq!(theme.theme_version, 2);
        // v1 themes still load and are saved as v2.
        let old = Theme::from_json(r#"{"theme_version":1,"screen":{"base_width":1600}}"#).unwrap();
        assert_eq!(old.screen.base_width, 1600);
        assert_eq!(old.theme_version, 2);
        let text = old.to_json().unwrap();
        assert!(text.starts_with("{\n  \"theme_version\": 2,"), "{text}");
        assert_eq!(theme.screen.base_width, 1920);
    }
}
