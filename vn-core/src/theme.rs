//! Optional `theme.json`: presentation-only player theming.
//!
//! See `spec/theme` for the contract. The theme never changes story behaviour:
//! saves and the story state machine are untouched. Every field is optional and
//! layered over built-in defaults; canonical output omits fields equal to their
//! default, so an all-default theme is exactly `{"theme_version":4}\n`.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::{FormatError, Result};
use crate::issues::{default_target, FixTarget};
use crate::validate::{AssetIndex, Issue, IssueKind, Severity};

/// Current theme format version. Older themes are migrated and saved as v4.
pub const THEME_VERSION: u32 = 4;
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
    pub toasts: ToastsStyle,
    pub save_slots: SaveSlots,
    pub transitions: Transitions,
    pub strings: Strings,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<OptionsLayout>,
    pub extras: ExtrasStyle,
    pub help: HelpStyle,
    pub splash: SplashStyle,
    pub hotspots: HotspotsStyle,
    pub captions: CaptionsStyle,
    pub inserts: InsertsStyle,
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
            toasts: ToastsStyle::default(),
            save_slots: SaveSlots::default(),
            transitions: Transitions::default(),
            strings: Strings::default(),
            options: None,
            extras: ExtrasStyle::default(),
            help: HelpStyle::default(),
            splash: SplashStyle::default(),
            hotspots: HotspotsStyle::default(),
            captions: CaptionsStyle::default(),
            inserts: InsertsStyle::default(),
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

    /// True when the player may choose a font from the project's files, which
    /// needs the `player_fonts_version` template gate.
    pub fn has_player_fonts(&self) -> bool {
        self.fonts
            .player_choices
            .iter()
            .any(|choice| choice.path.is_some())
    }

    /// True when any caption style uses typography that needs the
    /// `caption_styling_version` template gate (outline, shadow, align,
    /// letter spacing or line spacing; frame rendering is older).
    pub fn has_caption_styling(&self) -> bool {
        self.captions.styles.values().any(|style| {
            style.letter_spacing != 0.0
                || style.line_spacing != 0.0
                || style.align != Align::Center
                || style.outline.is_some()
                || style.shadow.is_some()
        })
    }

    /// True when the theme uses newly wired drawn details that need the
    /// `drawn_details_version` template gate: achievement thumbnail frames,
    /// switch knob pictures, or the Settings slider fill/hover/drag art when
    /// `menus.slider.settings_art` is on.
    pub fn has_drawn_details(&self) -> bool {
        let thumb = &self.extras.achievements.card.thumb;
        if thumb.frame_image.is_some() {
            return true;
        }
        let checkbox = &self.menus.checkbox;
        if checkbox.knob_on_image.is_some()
            || checkbox.knob_off_image.is_some()
            || checkbox.knob_hover_image.is_some()
        {
            return true;
        }
        let slider = &self.menus.slider;
        slider.settings_art
            && (slider.fill_image.is_some()
                || slider.knob_hover_image.is_some()
                || slider.knob_active_image.is_some())
    }

    /// True when hotspot tooltip wrapping/font/line spacing, progress
    /// background/opacity/font or outline opacity use the new
    /// `hotspot_styling_version` template gate.
    pub fn has_hotspot_styling(&self) -> bool {
        let default = HotspotsStyle::default();
        let h = &self.hotspots;
        h.tooltip.style.font != default.tooltip.style.font
            || h.tooltip.style.line_spacing != default.tooltip.style.line_spacing
            || h.tooltip.max_width != default.tooltip.max_width
            || h.progress.background != default.progress.background
            || h.progress.opacity != default.progress.opacity
            || h.progress.style.font != default.progress.style.font
            || h.outline.opacity != default.outline.opacity
    }

    /// True when credits heading or body text uses non-default line spacing
    /// and needs the `credits_styling_version` template gate.
    pub fn has_credits_styling(&self) -> bool {
        let default = CreditsStyle::default();
        let credits = &self.extras.credits;
        credits.heading_style.line_spacing != default.heading_style.line_spacing
            || credits.body_style.line_spacing != default.body_style.line_spacing
    }

    /// True when the credits move by themselves and need the
    /// `credits_autoscroll_version` template gate.
    pub fn has_credits_autoscroll(&self) -> bool {
        self.extras.credits.auto_scroll
    }

    /// True when the title divider line differs from the line older players
    /// always drew and needs the `title_divider_version` template gate.
    pub fn has_title_divider(&self) -> bool {
        self.title.divider != TitleDivider::default()
    }

    /// True when some quick-menu tooltip differs from the built-in English
    /// text. Older players do not know these keys, so export then needs the
    /// `quick_tooltip_strings_version` template gate (#42n8iv8k).
    pub fn has_quick_tooltip_strings(&self) -> bool {
        let quick = &self.strings.quick;
        let default = QuickStrings::default();
        [
            (&quick.back_tooltip, &default.back_tooltip),
            (&quick.backlog_tooltip, &default.backlog_tooltip),
            (&quick.skip_tooltip, &default.skip_tooltip),
            (&quick.auto_tooltip, &default.auto_tooltip),
            (&quick.save_tooltip, &default.save_tooltip),
            (&quick.load_tooltip, &default.load_tooltip),
            (&quick.quicksave_tooltip, &default.quicksave_tooltip),
            (&quick.quickload_tooltip, &default.quickload_tooltip),
            (&quick.settings_tooltip, &default.settings_tooltip),
            (&quick.show_hotspots_tooltip, &default.show_hotspots_tooltip),
            (&quick.hint_tooltip, &default.hint_tooltip),
        ]
        .iter()
        .any(|(value, default)| value != default)
    }

    /// This theme with the asset authors page fields back at their defaults:
    /// the switch `extras.credits.asset_credits` and the words
    /// `strings.headings.asset_credits` / `other_licences`. Older players do
    /// not know these keys; export packs the theme this way when the bundle has
    /// no page (see `vn_export::player_facing_theme`).
    pub fn without_asset_credits(&self) -> Theme {
        let mut theme = self.clone();
        let defaults = Headings::default();
        theme.extras.credits.asset_credits = false;
        theme.strings.headings.asset_credits = defaults.asset_credits;
        theme.strings.headings.other_licences = defaults.other_licences;
        theme
    }

    /// True when tabs and small controls play their own sounds and need the
    /// `control_sounds_version` template gate.
    pub fn has_control_sounds(&self) -> bool {
        self.menus.control_sounds
    }

    /// True when the save list has one left edge and needs the
    /// `empty_slot_align_version` template gate. Also for cards, which ignore
    /// the setting: an older player refuses the unknown key.
    pub fn has_empty_slot_align(&self) -> bool {
        self.save_slots.empty_align != EmptySlotAlign::default()
    }

    /// True when the Save and Load screens have a Back button and need the
    /// `save_back_button_version` template gate.
    pub fn has_save_back_button(&self) -> bool {
        self.save_slots.back_button
    }

    /// True when the line under the menus' headings has a colour of its own and
    /// needs the `menu_line_color_version` template gate.
    pub fn has_menu_line_color(&self) -> bool {
        self.menus.line_color != Menus::default().line_color
    }

    /// True when the hint about the keys of a choice has words of its own and
    /// needs the `choice_hint_version` template gate.
    pub fn has_choice_hint(&self) -> bool {
        self.strings.hints.choice != HintStrings::default().choice
    }

    /// True when the line before a choice stays on show during it and needs the
    /// `choice_last_line_version` template gate.
    pub fn has_choice_last_line(&self) -> bool {
        self.choices.keep_last_line
    }

    /// True when the quick menu keeps space beside its words and needs the
    /// `quick_word_margin_version` template gate.
    pub fn has_quick_word_margin(&self) -> bool {
        self.quick_bar.word_margin != QuickBar::default().word_margin
    }

    /// True when a button has words of another colour in one of its states, or
    /// the settings' values have a colour of their own, and the theme needs the
    /// `text_colors_version` template gate.
    pub fn has_text_colors(&self) -> bool {
        self.menus.slider.value_color.is_some()
            || self
                .buttons()
                .into_iter()
                .any(|button| !button.text_colors.is_empty())
    }

    /// Every button style of the theme.
    fn buttons(&self) -> Vec<&ButtonStyle> {
        let chrome = &self.menus.chrome;
        let hint = &self.hotspots.hint_button;
        [
            Some(&self.title.button),
            Some(&self.menus.button),
            chrome.side_tab.as_ref().map(|tab| &tab.style),
            chrome.close_button.as_ref().map(|close| &close.style),
            Some(&self.quick_bar.button),
            Some(&self.quick_bar.drawer.handle.style),
            Some(&self.choices.button),
            Some(&self.save_slots.pages.page_arrows),
            self.options.as_ref().map(|options| &options.tabs.style),
            Some(&self.extras.tabs.style),
            Some(&self.extras.jukebox.transport_style),
            Some(&self.help.tabs.style),
            Some(&hint.style),
            hint.hover.as_ref(),
            hint.disabled.as_ref(),
        ]
        .into_iter()
        .flatten()
        .collect()
    }

    /// True when the theme uses placement features that need a template's
    /// `placement_version`: any `positioning` or a non-default `toasts` style.
    pub fn has_placement(&self) -> bool {
        self.toasts != ToastsStyle::default()
            || self.dialogue.r#box.positioning.is_some()
            || self.dialogue.continue_indicator.positioning.is_some()
            || self.quick_bar.positioning.is_some()
            || self.title.logo_positioning.is_some()
            || self.title.title_positioning.is_some()
            || self.title.subtitle_positioning.is_some()
            || self.save_slots.grid_positioning.is_some()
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

fn remove_key_at(value: &mut Value, path: &[&str]) {
    let Some((first, rest)) = path.split_first() else {
        return;
    };
    let Some(object) = value.as_object_mut() else {
        return;
    };
    if rest.is_empty() {
        object.remove(*first);
    } else if let Some(child) = object.get_mut(*first) {
        remove_key_at(child, rest);
    }
}

fn non_empty_string_at(value: &Value, path: &[&str]) -> bool {
    let mut current = value;
    for key in path {
        let Some(next) = current.get(*key) else {
            return false;
        };
        current = next;
    }
    current.as_str().is_some_and(|text| !text.is_empty())
}

/// Migration hook: older themes gain `theme_version` and default new fields.
/// v2 → v3: legacy `transitions.scene_fade_ms > 0` becomes the `scene` and
/// `background` fade transitions (phase `in`, linear, legacy colour).
/// v3 → v4: drop the 26 dead fields, reset values of fields that were never
/// visible (captions typography, achievement frame, switch knobs, and the
/// follow-up hotspot/credits fields), and add the Settings slider-art opt-out
/// for themes that already used slider art on the Music tab.
pub fn migrate(mut value: Value, from: u32) -> Result<Value> {
    if from > THEME_VERSION {
        return Err(FormatError::UnsupportedVersion {
            found: from,
            supported: THEME_VERSION,
        });
    }
    if let Value::Object(map) = &mut value {
        map.insert("theme_version".into(), Value::from(THEME_VERSION));
        if from < 3 {
            if let Some(transitions) = map.get_mut("transitions").and_then(Value::as_object_mut) {
                let legacy_ms = transitions
                    .remove("scene_fade_ms")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                if legacy_ms > 0 {
                    let color = transitions
                        .get("color")
                        .cloned()
                        .unwrap_or_else(|| Value::from("#000000"));
                    let fade = serde_json::json!({
                        "kind": "fade",
                        "duration_ms": legacy_ms.min(5000),
                        "easing": "linear",
                        "color": color,
                        "phase": "in",
                        "skippable": true
                    });
                    transitions.insert("scene".into(), fade.clone());
                    transitions.insert("background".into(), fade);
                }
            }
        }
        if from < 4 {
            // Remove dead fields dropped from the format.
            if let Some(arrows) = map
                .get_mut("hotspots")
                .and_then(|h| h.get_mut("nav_arrows"))
                .and_then(Value::as_object_mut)
            {
                for arrow in arrows.values_mut() {
                    if let Some(arrow) = arrow.as_object_mut() {
                        arrow.remove("hover_style");
                    }
                }
            }
            remove_key_at(&mut value, &["extras", "tabs", "items"]);
            remove_key_at(&mut value, &["help", "tabs", "items"]);
            remove_key_at(&mut value, &["save_slots", "grid", "align"]);
            remove_key_at(&mut value, &["extras", "achievements", "grid", "align"]);

            // Reset fields wired up now (and in the follow-up hotspot/credits
            // task): they never had any visible effect before.
            if let Some(styles) = value
                .get_mut("captions")
                .and_then(|c| c.get_mut("styles"))
                .and_then(Value::as_object_mut)
            {
                for style in styles.values_mut() {
                    if let Some(style) = style.as_object_mut() {
                        for key in [
                            "letter_spacing",
                            "line_spacing",
                            "align",
                            "outline",
                            "shadow",
                        ] {
                            style.remove(key);
                        }
                    }
                }
            }
            remove_key_at(
                &mut value,
                &["extras", "achievements", "card", "thumb", "frame_image"],
            );
            remove_key_at(
                &mut value,
                &["extras", "achievements", "card", "thumb", "frame_slice"],
            );
            for key in ["knob_on_image", "knob_off_image", "knob_hover_image"] {
                remove_key_at(&mut value, &["menus", "checkbox", key]);
            }
            remove_key_at(&mut value, &["hotspots", "tooltip", "style", "font"]);
            remove_key_at(
                &mut value,
                &["hotspots", "tooltip", "style", "line_spacing"],
            );
            remove_key_at(&mut value, &["hotspots", "tooltip", "max_width"]);
            remove_key_at(&mut value, &["hotspots", "progress", "background"]);
            remove_key_at(&mut value, &["hotspots", "progress", "opacity"]);
            remove_key_at(&mut value, &["hotspots", "progress", "style", "font"]);
            remove_key_at(&mut value, &["hotspots", "outline", "opacity"]);
            remove_key_at(
                &mut value,
                &["extras", "credits", "heading_style", "line_spacing"],
            );
            remove_key_at(
                &mut value,
                &["extras", "credits", "body_style", "line_spacing"],
            );

            // Slider art (fill + hover/drag knob) already worked on the Music
            // tab. Keep the pictures and write the opt-out so old projects keep
            // their plain Settings sliders.
            let slider_has_art = ["fill_image", "knob_hover_image", "knob_active_image"]
                .iter()
                .any(|key| non_empty_string_at(&value, &["menus", "slider", key]));
            if slider_has_art {
                if let Some(map) = value.as_object_mut() {
                    let menus = map
                        .entry("menus".to_string())
                        .or_insert_with(|| Value::Object(Map::new()));
                    if let Some(menus) = menus.as_object_mut() {
                        let slider = menus
                            .entry("slider".to_string())
                            .or_insert_with(|| Value::Object(Map::new()));
                        if let Some(slider) = slider.as_object_mut() {
                            slider.insert("settings_art".into(), Value::Bool(false));
                        }
                    }
                }
            }
        }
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

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct FontFace {
    pub path: String,
    pub license: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct FontSpec {
    pub path: String,
    pub license: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bold: Option<FontFace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<FontFace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bold_italic: Option<FontFace>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct PlayerFontChoice {
    pub id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    pub roles: Vec<FontRole>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bold: Option<FontFace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<FontFace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bold_italic: Option<FontFace>,
}

impl Default for PlayerFontChoice {
    fn default() -> Self {
        PlayerFontChoice {
            id: String::new(),
            label: String::new(),
            path: None,
            license: None,
            roles: vec![FontRole::Dialogue, FontRole::Name],
            bold: None,
            italic: None,
            bold_italic: None,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Fonts {
    pub dialogue: Option<FontSpec>,
    pub name: Option<FontSpec>,
    pub ui: Option<FontSpec>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub player_choices: Vec<PlayerFontChoice>,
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
pub enum DecorationAnchor {
    TopLeft,
    TopCenter,
    TopRight,
    CenterLeft,
    #[default]
    Center,
    CenterRight,
    BottomLeft,
    BottomCenter,
    BottomRight,
}

/// An unparseable theme (unknown enum value, unknown field, bad type) becomes
/// a normal validation issue so the editor's mock sees it like the host does.
pub fn parse_error_issue(message: &str) -> crate::validate::Issue {
    use crate::validate::{Issue, IssueKind, Severity};
    use std::collections::BTreeMap;
    let message = message.strip_prefix("theme.json: ").unwrap_or(message);
    let mut params = BTreeMap::new();
    params.insert("field".into(), "theme".into());
    let reason = if let Some((value, allowed)) = parse_unknown_variant(message) {
        params.insert("reason".into(), "enum".into());
        params.insert("value".into(), value);
        params.insert("allowed".into(), allowed);
        "enum"
    } else {
        params.insert("reason".into(), "parse".into());
        params.insert("detail".into(), message.to_string());
        params.insert("value".into(), String::new());
        "parse"
    };
    Issue {
        severity: Severity::Error,
        kind: IssueKind::ThemeValue,
        reason: Some(reason.into()),
        scene: None,
        step: None,
        field: "theme".into(),
        message: format!("theme.json could not be parsed: {message}"),
        params,
        target: FixTarget::ThemeReset,
    }
}

/// Like [`parse_error_issue`], taking the inner `FormatError::Parse` message
/// (without the `theme.json: ` Display prefix).
pub fn parse_error_issue_for(error: &FormatError) -> crate::validate::Issue {
    match error {
        FormatError::Parse { message, .. } => parse_error_issue(message),
        other => parse_error_issue(&other.to_string()),
    }
}

/// Recognise serde's `unknown variant ... expected one of ...` / `expected ... or ...`.
fn parse_unknown_variant(message: &str) -> Option<(String, String)> {
    let marker = "unknown variant `";
    let start = message.find(marker)? + marker.len();
    let end = message[start..].find('`')? + start;
    let value = message[start..end].to_string();
    let expected = message[end..].find("expected ")? + end + "expected ".len();
    let mut allowed = Vec::new();
    let mut rest = &message[expected..];
    while let Some(open) = rest.find('`') {
        let after = &rest[open + 1..];
        let Some(close) = after.find('`') else { break };
        allowed.push(after[..close].to_string());
        rest = &after[close + 1..];
    }
    if allowed.is_empty() {
        return None;
    }
    Some((value, allowed.join(", ")))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DecorationLayer {
    #[default]
    Back,
    Front,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Decoration {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    pub anchor: DecorationAnchor,
    pub position: Point,
    pub width: f64,
    pub height: f64,
    pub opacity: f64,
    pub layer: DecorationLayer,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slice: Option<Slice>,
}

impl Default for Decoration {
    fn default() -> Self {
        Decoration {
            image: None,
            color: None,
            anchor: DecorationAnchor::Center,
            position: Point { x: 0.5, y: 0.5 },
            width: 0.0,
            height: 0.0,
            opacity: 1.0,
            layer: DecorationLayer::Back,
            slice: None,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TabOrientation {
    #[default]
    Horizontal,
    Vertical,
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

/// Optional anchored placement (additive theme v3 field): the element's matching anchor point
/// sits on `anchor` of the reference area, moved by `offset` in theme units.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Positioning {
    pub anchor: DecorationAnchor,
    pub offset: Point,
}

impl Default for Positioning {
    fn default() -> Self {
        Positioning {
            anchor: DecorationAnchor::Center,
            offset: Point { x: 0.0, y: 0.0 },
        }
    }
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

/// Standalone text label: TextStyle plus alignment, box width, position
/// (fractions of the content area) and opacity.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TextSpec {
    pub font: Option<FontRole>,
    pub color: String,
    pub size: f64,
    pub line_spacing: f64,
    pub align: Align,
    pub width: f64,
    pub position: Point,
    pub opacity: f64,
}

impl Default for TextSpec {
    fn default() -> Self {
        TextSpec {
            font: None,
            color: "#ffffff".into(),
            size: 24.0,
            line_spacing: 0.0,
            align: Align::Left,
            width: 0.0,
            position: Point { x: 0.0, y: 0.0 },
            opacity: 1.0,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub positioning: Option<Positioning>,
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
            positioning: None,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub positioning: Option<Positioning>,
}

impl Default for ContinueIndicator {
    fn default() -> Self {
        ContinueIndicator {
            image: None,
            color: "#b4c8f0".into(),
            size: 16.0,
            positioning: None,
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

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DialogueMode {
    #[default]
    Box,
    Adv,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct AdvGradient {
    pub height: f64,
    pub top_opacity: f64,
    pub bottom_opacity: f64,
    pub color: String,
}

impl Default for AdvGradient {
    fn default() -> Self {
        AdvGradient {
            height: 260.0,
            top_opacity: 0.0,
            bottom_opacity: 0.82,
            color: "#000000".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct AdvContinueIndicator {
    pub glyph: String,
    pub font: Option<FontRole>,
    pub color: String,
    pub size: f64,
    pub anchor: DecorationAnchor,
    pub position: Point,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    pub pulse: bool,
}

impl Default for AdvContinueIndicator {
    fn default() -> Self {
        AdvContinueIndicator {
            glyph: "…".into(),
            font: Some(FontRole::Dialogue),
            color: "#b4c8f0".into(),
            size: 16.0,
            anchor: DecorationAnchor::BottomRight,
            position: Point { x: 0.96, y: 0.9 },
            image: None,
            pulse: false,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct AdvStyle {
    pub name_style: TextStyle,
    pub text_style: TextStyle,
    pub gradient: AdvGradient,
    pub quote_open: String,
    pub quote_close: String,
    pub text_width: f64,
    pub position: Point,
    pub show_name: bool,
    pub continue_indicator: AdvContinueIndicator,
}

impl Default for AdvStyle {
    fn default() -> Self {
        AdvStyle {
            name_style: text_style(FontRole::Name, "#ffcf8a", 34.0),
            text_style: text_style(FontRole::Dialogue, "#ffffff", 30.0),
            gradient: AdvGradient::default(),
            quote_open: "«".into(),
            quote_close: "»".into(),
            text_width: 0.72,
            position: Point { x: 0.5, y: 0.86 },
            show_name: true,
            continue_indicator: AdvContinueIndicator::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Dialogue {
    pub r#box: BoxStyle,
    pub text: TextStyle,
    pub name: NameStyle,
    pub continue_indicator: ContinueIndicator,
    pub typewriter_sound: Option<TypewriterSound>,
    pub mode: DialogueMode,
    pub adv: AdvStyle,
}

impl Default for Dialogue {
    fn default() -> Self {
        Dialogue {
            r#box: BoxStyle::default(),
            text: TextStyle::default(),
            name: NameStyle::default(),
            continue_indicator: ContinueIndicator::default(),
            typewriter_sound: None,
            mode: DialogueMode::Box,
            adv: AdvStyle::default(),
        }
    }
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

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ButtonVariant {
    #[default]
    Box,
    Text,
    Image,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Underline {
    pub color: String,
    pub width: f64,
}

impl Default for Underline {
    fn default() -> Self {
        Underline {
            color: "#ffffff".into(),
            width: 2.0,
        }
    }
}

/// Colour of a button's words in a state of its own. `None` keeps the button's
/// `text.color`, which is also the colour of the usual look. A button that
/// can't be pressed draws its words, like its fill, as see-through as
/// `disabled.opacity` says, whichever colour they have.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct StateTextColors {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hover: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pressed: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disabled: Option<String>,
}

impl StateTextColors {
    pub fn is_empty(&self) -> bool {
        *self == StateTextColors::default()
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ButtonStyle {
    pub normal: StateStyle,
    pub hover: StateStyle,
    pub pressed: StateStyle,
    pub disabled: StateStyle,
    pub text: TextStyle,
    #[serde(skip_serializing_if = "StateTextColors::is_empty")]
    pub text_colors: StateTextColors,
    pub sounds: ButtonSounds,
    pub variant: ButtonVariant,
    pub underline: Underline,
}

impl Default for ButtonStyle {
    fn default() -> Self {
        standard_button("#465a82", FontRole::Ui, 24.0)
    }
}

fn disabled_state(normal: &StateStyle) -> StateStyle {
    let mut disabled = normal.clone();
    disabled.opacity = 0.4;
    disabled
}

fn standard_button(normal_border: &str, font: FontRole, size: f64) -> ButtonStyle {
    let normal = state("#141a28", normal_border, 2.0);
    ButtonStyle {
        disabled: disabled_state(&normal),
        normal,
        hover: state("#3c5a96", "#aac8ff", 2.0),
        pressed: state("#2d4678", "#aac8ff", 2.0),
        text: text_style(font, "#ffffff", size),
        text_colors: StateTextColors::default(),
        sounds: ButtonSounds::default(),
        variant: ButtonVariant::Box,
        underline: Underline::default(),
    }
}

fn quick_button() -> ButtonStyle {
    let normal = state("#182032", "#50648c", 1.0);
    ButtonStyle {
        disabled: disabled_state(&normal),
        normal,
        hover: state("#32466e", "#50648c", 1.0),
        pressed: state("#4682c8", "#bedcff", 1.0),
        text: text_style(FontRole::Ui, "#cddcf5", 16.0),
        text_colors: StateTextColors::default(),
        sounds: ButtonSounds::default(),
        variant: ButtonVariant::Box,
        underline: Underline::default(),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TitleAction {
    NewGame,
    Continue,
    Load,
    Settings,
    Extras,
    Help,
    Credits,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo_positioning: Option<Positioning>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_positioning: Option<Positioning>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subtitle_positioning: Option<Positioning>,
    pub button: ButtonStyle,
    pub buttons: Vec<TitleButton>,
    pub logo_reflection: LogoReflection,
    pub divider: TitleDivider,
    pub version_label: VersionLabel,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub decorations: Vec<Decoration>,
}

/// The thin line across the title screen. Defaults draw the line older
/// players always drew when the logo reflection is off.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TitleDivider {
    /// `None`: the old rule (shown only while the logo reflection is off).
    /// `Some`: the artist chose, and the reflection no longer matters.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    pub color: String,
    /// Thickness in reference pixels (scaled with the window like other sizes).
    pub thickness_px: f64,
    /// Distance from the top of the stage, in per cent of its height.
    pub y_pct: f64,
}

pub const TITLE_DIVIDER_THICKNESS_MIN: f64 = 1.0;
pub const TITLE_DIVIDER_THICKNESS_MAX: f64 = 40.0;

impl Default for TitleDivider {
    fn default() -> Self {
        TitleDivider {
            enabled: None,
            color: "#4664a0".into(),
            thickness_px: 2.0,
            y_pct: 28.0,
        }
    }
}

impl TitleDivider {
    /// Whether the line is drawn: an explicit choice wins; without one the
    /// line shows only while the logo reflection is off (the old rule).
    pub fn visible(&self, logo_reflection_enabled: bool) -> bool {
        self.enabled.unwrap_or(!logo_reflection_enabled)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct LogoReflection {
    pub enabled: bool,
    pub gap: f64,
    pub height: f64,
    pub opacity: f64,
}

impl Default for LogoReflection {
    fn default() -> Self {
        LogoReflection {
            enabled: false,
            gap: 6.0,
            height: 120.0,
            opacity: 0.28,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct VersionLabel {
    pub show: bool,
    pub position: Point,
    pub align: Align,
    pub style: TextStyle,
}

impl Default for VersionLabel {
    fn default() -> Self {
        VersionLabel {
            show: false,
            position: Point { x: 0.97, y: 0.97 },
            align: Align::Right,
            style: text_style(FontRole::Ui, "#8a94aa", 14.0),
        }
    }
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
            logo_positioning: None,
            title_positioning: None,
            subtitle_positioning: None,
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
            logo_reflection: LogoReflection::default(),
            divider: TitleDivider::default(),
            version_label: VersionLabel::default(),
            decorations: Vec::new(),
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub knob_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track_image: Option<String>,
    pub track_slice: Slice,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub knob_hover_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub knob_active_image: Option<String>,
    pub padding: f64,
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
            track_image: None,
            track_slice: Slice::default(),
            fill_image: None,
            knob_hover_image: None,
            knob_active_image: None,
            padding: 0.0,
        }
    }
}

/// Slider style for the menu volume slider: the shared [`SliderStyle`] plus
/// the `settings_art` opt-out for the Settings screen's filled part and
/// hover/drag knob pictures. Kept out of `SliderStyle` so the jukebox progress
/// bar does not grow a menu-only field.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct MenuSliderStyle {
    #[serde(flatten)]
    pub base: SliderStyle,
    pub settings_art: bool,
    /// Colour of the values on the Settings screen ("80%", the chosen
    /// typeface); `None` is the pale blue ([`SETTING_VALUE_COLOR`]) they always
    /// had.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value_color: Option<String>,
}

/// Values on the Settings screen of a theme without
/// `menus.slider.value_color`.
pub const SETTING_VALUE_COLOR: &str = "#b4cdfa";

impl<'de> Deserialize<'de> for MenuSliderStyle {
    fn deserialize<D>(deserializer: D) -> std::result::Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        use serde::de::Error as _;
        let value = Value::deserialize(deserializer)?;
        let Value::Object(mut object) = value else {
            return Err(D::Error::custom("menus.slider must be an object"));
        };
        let settings_art = match object.remove("settings_art") {
            Some(value) => serde_json::from_value(value).map_err(D::Error::custom)?,
            None => true,
        };
        let value_color = match object.remove("value_color") {
            Some(value) => serde_json::from_value(value).map_err(D::Error::custom)?,
            None => None,
        };
        let base: SliderStyle =
            serde_json::from_value(Value::Object(object)).map_err(D::Error::custom)?;
        Ok(MenuSliderStyle {
            base,
            settings_art,
            value_color,
        })
    }
}

impl Default for MenuSliderStyle {
    fn default() -> Self {
        MenuSliderStyle {
            base: SliderStyle::default(),
            settings_art: true,
            value_color: None,
        }
    }
}

impl std::ops::Deref for MenuSliderStyle {
    type Target = SliderStyle;

    fn deref(&self) -> &SliderStyle {
        &self.base
    }
}

impl std::ops::DerefMut for MenuSliderStyle {
    fn deref_mut(&mut self) -> &mut SliderStyle {
        &mut self.base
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub off_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub knob_off_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub knob_on_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub knob_hover_image: Option<String>,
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
            knob_off_image: None,
            knob_on_image: None,
            knob_hover_image: None,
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
    /// The thin line under the heading of a menu, and the one under the tabs of
    /// Extras when it has no picture. The default is the blue older players
    /// always drew.
    pub line_color: String,
    pub hint: TextStyle,
    pub button: ButtonStyle,
    pub slider: MenuSliderStyle,
    pub checkbox: CheckboxStyle,
    pub chrome: Chrome,
    /// The hover and click sounds of tabs and small controls play: the menu
    /// side tab and close button, the Settings, Extras and Help tabs, the
    /// jukebox transport, the save page arrows and the quick-menu drawer
    /// handle (click). Off when absent, so older projects, whose themes may
    /// hold these sounds without ever hearing them, stay as they were.
    pub control_sounds: bool,
}

impl Default for Menus {
    fn default() -> Self {
        Menus {
            background_color: "#04060c".into(),
            background_opacity: 0.78,
            background_images: MenuImages::default(),
            heading: text_style(FontRole::Ui, "#ffffff", 34.0),
            line_color: "#3c5a96".into(),
            hint: text_style(FontRole::Ui, "#96aad2", 18.0),
            button: standard_button("#465a82", FontRole::Ui, 24.0),
            slider: MenuSliderStyle::default(),
            checkbox: CheckboxStyle::default(),
            chrome: Chrome::default(),
            control_sounds: false,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    Left,
    #[default]
    Right,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Watermark {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    pub position: Point,
    pub width: f64,
    pub opacity: f64,
}

impl Default for Watermark {
    fn default() -> Self {
        Watermark {
            image: None,
            position: Point { x: 0.5, y: 0.5 },
            width: 420.0,
            opacity: 0.07,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SideTab {
    pub label_key: String,
    pub side: Side,
    pub width: f64,
    pub style: ButtonStyle,
}

impl Default for SideTab {
    fn default() -> Self {
        SideTab {
            label_key: "menu.tab".into(),
            side: Side::Right,
            width: 34.0,
            style: ButtonStyle {
                variant: ButtonVariant::Text,
                ..standard_button("#465a82", FontRole::Ui, 24.0)
            },
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CloseButton {
    pub style: ButtonStyle,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    pub position: Point,
    pub label_key: String,
}

impl Default for CloseButton {
    fn default() -> Self {
        CloseButton {
            style: ButtonStyle {
                variant: ButtonVariant::Text,
                ..standard_button("#465a82", FontRole::Ui, 24.0)
            },
            icon: None,
            position: Point { x: 0.96, y: 0.06 },
            label_key: "menu.close".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Backdrop {
    pub game_frame_blur: f64,
    pub game_frame_dim: f64,
}

impl Default for Backdrop {
    fn default() -> Self {
        Backdrop {
            game_frame_blur: 0.0,
            game_frame_dim: 0.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Chrome {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub decorations: Vec<Decoration>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub watermark: Option<Watermark>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub side_tab: Option<SideTab>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub close_button: Option<CloseButton>,
    pub backdrop: Backdrop,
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
    Back,
    Backlog,
    Skip,
    Auto,
    Save,
    Load,
    Quicksave,
    Quickload,
    Settings,
    ShowHotspots,
    Hint,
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

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuickMode {
    #[default]
    Inline,
    Drawer,
    Hidden,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DrawerFrame {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    pub slice: Slice,
    pub background: String,
    pub opacity: f64,
    pub border: BorderStyle,
    pub padding: f64,
}

impl Default for DrawerFrame {
    fn default() -> Self {
        DrawerFrame {
            image: None,
            slice: Slice::default(),
            background: "#141a28".into(),
            opacity: 0.94,
            border: BorderStyle::solid("#465a82", 2.0),
            padding: 16.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DrawerHandle {
    pub label_key: String,
    pub width: f64,
    pub height: f64,
    pub offset_y: f64,
    pub style: ButtonStyle,
}

impl Default for DrawerHandle {
    fn default() -> Self {
        DrawerHandle {
            label_key: "quick.menu".into(),
            width: 34.0,
            height: 132.0,
            offset_y: 0.42,
            style: ButtonStyle {
                variant: ButtonVariant::Text,
                ..standard_button("#465a82", FontRole::Ui, 24.0)
            },
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QuickItemStyle {
    pub variant: ButtonVariant,
    pub gap: f64,
    pub align: Align,
}

impl Default for QuickItemStyle {
    fn default() -> Self {
        QuickItemStyle {
            variant: ButtonVariant::Text,
            gap: 8.0,
            align: Align::Left,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QuickDrawer {
    pub side: Side,
    pub width: f64,
    pub max_height: f64,
    pub margin: f64,
    pub frame: DrawerFrame,
    pub handle: DrawerHandle,
    pub item: QuickItemStyle,
    pub open_ms: u32,
}

impl Default for QuickDrawer {
    fn default() -> Self {
        QuickDrawer {
            side: Side::Right,
            width: 240.0,
            max_height: 0.86,
            margin: 0.0,
            frame: DrawerFrame::default(),
            handle: DrawerHandle::default(),
            item: QuickItemStyle::default(),
            open_ms: 140,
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
    /// Least space between a word and the edge of its button in the row, before
    /// long words get wider buttons. 0: only when a word doesn't fit at all.
    pub word_margin: f64,
    pub button: ButtonStyle,
    pub buttons: Vec<QuickButton>,
    pub mode: QuickMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub positioning: Option<Positioning>,
    pub drawer: QuickDrawer,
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
            word_margin: 0.0,
            button: quick_button(),
            buttons: actions
                .into_iter()
                .map(|action| QuickButton {
                    action,
                    label: None,
                    show: true,
                })
                .collect(),
            mode: QuickMode::Inline,
            positioning: None,
            drawer: QuickDrawer::default(),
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
    /// The dialogue box with the line before the choice stays while the player
    /// picks, and the answers stand beside it. Off when absent: older projects
    /// hide the box and keep the place of their answers.
    pub keep_last_line: bool,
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
            keep_last_line: false,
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

/// Where the label of an empty slot stands in a save list. No field in a theme
/// is `Center`, so themes made before the setting keep their look (#5yss4mb5).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EmptySlotAlign {
    #[default]
    Center,
    /// At the left edge of the used slots' words: one edge for the whole list.
    Left,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThumbFit {
    #[default]
    Cover,
    Contain,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ThumbStyle {
    pub width: f64,
    pub height: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frame_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frame_slice: Option<Slice>,
    pub fit: ThumbFit,
}

impl Default for ThumbStyle {
    fn default() -> Self {
        ThumbStyle {
            width: 160.0,
            height: 90.0,
            frame_image: None,
            frame_slice: None,
            fit: ThumbFit::Cover,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CardStyle {
    pub background: String,
    pub opacity: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    pub slice: Slice,
    pub border: BorderStyle,
    pub padding: f64,
    pub thumb: ThumbStyle,
    pub title_style: TextStyle,
    pub preview_style: TextStyle,
    pub time_style: TextStyle,
}

impl Default for CardStyle {
    fn default() -> Self {
        CardStyle {
            background: "#141a28".into(),
            opacity: 0.9,
            image: None,
            slice: Slice::default(),
            border: BorderStyle::solid("#465a82", 2.0),
            padding: 10.0,
            thumb: ThumbStyle::default(),
            title_style: text_style(FontRole::Ui, "#ffffff", 18.0),
            preview_style: text_style(FontRole::Ui, "#cddcf5", 14.0),
            time_style: text_style(FontRole::Ui, "#8a94aa", 12.0),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SavePages {
    pub enabled: bool,
    pub manual_pages: u32,
    pub include: Vec<String>,
    pub page_arrows: ButtonStyle,
    pub show_page_labels: bool,
}

impl Default for SavePages {
    fn default() -> Self {
        SavePages {
            enabled: false,
            manual_pages: 10,
            include: vec!["auto".into(), "quick".into(), "manual".into()],
            page_arrows: ButtonStyle {
                variant: ButtonVariant::Text,
                ..standard_button("#465a82", FontRole::Ui, 24.0)
            },
            show_page_labels: true,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SaveSlots {
    pub thumbnail: Thumbnail,
    pub layout: SaveLayout,
    pub empty_align: EmptySlotAlign,
    /// A Back button under the slots, as on the Settings screen. Off when
    /// absent: it takes room from the slots, and older projects keep theirs.
    pub back_button: bool,
    pub columns: u32,
    pub rows: u32,
    #[serde(default)]
    pub grid: GridSpec,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grid_positioning: Option<Positioning>,
    pub pages: SavePages,
    pub card: CardStyle,
}

impl SaveSlots {
    /// The slots are rows of a list. Pages always show cards, whatever `layout`.
    pub fn shows_list(&self) -> bool {
        !self.pages.enabled && self.layout == SaveLayout::List
    }
}

impl Default for SaveSlots {
    fn default() -> Self {
        SaveSlots {
            thumbnail: Thumbnail::Off,
            layout: SaveLayout::List,
            empty_align: EmptySlotAlign::Center,
            back_button: false,
            columns: 1,
            rows: 3,
            grid: GridSpec::default(),
            grid_positioning: None,
            pages: SavePages::default(),
            card: CardStyle::default(),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransitionKind {
    #[default]
    None,
    Fade,
    Dissolve,
    Slide,
    Push,
    Wipe,
    Zoom,
    FadeZoom,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Easing {
    Linear,
    EaseIn,
    EaseOut,
    #[default]
    EaseInOut,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransitionDirection {
    Left,
    Right,
    Up,
    Down,
    In,
    Out,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransitionPhase {
    OutIn,
    In,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Transition {
    pub kind: TransitionKind,
    pub duration_ms: f64,
    pub easing: Easing,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub direction: Option<TransitionDirection>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<TransitionPhase>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale_from: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale_to: Option<f64>,
    pub skippable: bool,
    pub wait: bool,
}

impl Default for Transition {
    fn default() -> Self {
        Transition {
            kind: TransitionKind::None,
            duration_ms: 0.0,
            easing: Easing::EaseInOut,
            direction: None,
            color: None,
            phase: None,
            scale_from: None,
            scale_to: None,
            skippable: true,
            wait: false,
        }
    }
}

/// Toast style (additive optional theme v3 section); defaults reproduce the hard-coded toast.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ToastsStyle {
    pub color: String,
    pub background: String,
    pub border_color: String,
    pub border_width: f64,
    pub radius: f64,
    pub padding: f64,
    pub font: FontRole,
    pub size: f64,
    pub gap: f64,
    pub icon_size: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub positioning: Option<Positioning>,
}

impl Default for ToastsStyle {
    fn default() -> Self {
        ToastsStyle {
            color: "#dcebff".into(),
            background: "#141e32".into(),
            border_color: "#141e32".into(),
            border_width: 0.0,
            radius: 0.0,
            padding: 18.0,
            font: FontRole::Ui,
            size: 22.0,
            gap: 10.0,
            icon_size: 32.0,
            positioning: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Transitions {
    pub color: String,
    pub scene: Transition,
    pub background: Transition,
    pub show: Transition,
    pub hide: Transition,
    #[serde(rename = "move")]
    pub r#move: Transition,
    pub expression: Transition,
}

impl Default for Transitions {
    fn default() -> Self {
        Transitions {
            color: "#000000".into(),
            scene: Transition::default(),
            background: Transition::default(),
            show: Transition::default(),
            hide: Transition::default(),
            r#move: Transition::default(),
            expression: Transition::default(),
        }
    }
}

// ---------------------------------------------------------------------------
// Tabs, options, extras, help, splash, hotspots, captions, inserts
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct TabItem {
    pub id: String,
    pub label_key: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TabBarSpec {
    pub orientation: TabOrientation,
    pub style: ButtonStyle,
    pub gap: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position: Option<Point>,
}

/// Options-screen tab bar: the shared look plus its configurable tabs.
/// Extras/Help tabs come from content, so their [`TabBarSpec`] has no `items`.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct OptionsTabBarSpec {
    #[serde(flatten)]
    pub base: TabBarSpec,
    pub items: Vec<TabItem>,
}

impl<'de> Deserialize<'de> for OptionsTabBarSpec {
    fn deserialize<D>(deserializer: D) -> std::result::Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        use serde::de::Error as _;
        let value = Value::deserialize(deserializer)?;
        let Value::Object(mut object) = value else {
            return Err(D::Error::custom("options.tabs must be an object"));
        };
        let items = match object.remove("items") {
            Some(value) => serde_json::from_value(value).map_err(D::Error::custom)?,
            None => Vec::new(),
        };
        let base: TabBarSpec =
            serde_json::from_value(Value::Object(object)).map_err(D::Error::custom)?;
        Ok(OptionsTabBarSpec { base, items })
    }
}

impl std::ops::Deref for OptionsTabBarSpec {
    type Target = TabBarSpec;

    fn deref(&self) -> &TabBarSpec {
        &self.base
    }
}

impl std::ops::DerefMut for OptionsTabBarSpec {
    fn deref_mut(&mut self) -> &mut TabBarSpec {
        &mut self.base
    }
}

impl Default for TabBarSpec {
    fn default() -> Self {
        TabBarSpec {
            orientation: TabOrientation::Horizontal,
            style: ButtonStyle {
                variant: ButtonVariant::Text,
                ..standard_button("#465a82", FontRole::Ui, 24.0)
            },
            gap: 12.0,
            position: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct OptionGroup {
    pub id: String,
    pub tab: String,
    pub title_key: String,
    pub column: u32,
    pub items: Vec<String>,
}

/// Built-in setting ids accepted by the Options layout (and used by the
/// visual element registry for `options.widget.<setting>` keys).
pub const BUILTIN_OPTION_SETTINGS: [&str; 14] = [
    "display.fullscreen",
    "skip.unread",
    "skip.after_choices",
    "accessibility.reduce_motion",
    "accessibility.text_scale",
    "text.typeface",
    "text.speed",
    "text.auto_advance",
    "text.auto_delay",
    "volume.master",
    "volume.music",
    "volume.sound",
    "volume.voice",
    "volume.mute_all",
];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct OptionsLayout {
    pub tabs: OptionsTabBarSpec,
    pub groups: Vec<OptionGroup>,
}

impl OptionsLayout {
    /// The Settings screen of a theme without `options`.
    pub fn built_in() -> Self {
        let tab = |id: &str, label_key: &str| TabItem {
            id: id.into(),
            label_key: label_key.into(),
        };
        let group = |tab: &str, title_key: &str, column: u32, items: &[&str]| OptionGroup {
            id: format!("{tab}-{column}"),
            tab: tab.into(),
            title_key: title_key.into(),
            column,
            items: items.iter().map(|item| item.to_string()).collect(),
        };
        OptionsLayout {
            tabs: OptionsTabBarSpec {
                items: vec![
                    tab("display", "options.tab.display"),
                    tab("text", "options.tab.text"),
                    tab("sound", "options.tab.sound"),
                ],
                ..OptionsTabBarSpec::default()
            },
            groups: vec![
                group(
                    "display",
                    "options.group.display",
                    0,
                    &["display.fullscreen", "skip.unread", "skip.after_choices"],
                ),
                group(
                    "display",
                    "options.group.accessibility",
                    1,
                    &["accessibility.reduce_motion", "accessibility.text_scale"],
                ),
                group(
                    "text",
                    "options.group.text",
                    0,
                    &[
                        "text.typeface",
                        "text.speed",
                        "text.auto_advance",
                        "text.auto_delay",
                    ],
                ),
                group(
                    "sound",
                    "options.group.volume",
                    0,
                    &["volume.master", "volume.music", "volume.sound"],
                ),
                group(
                    "sound",
                    "options.group.volume",
                    1,
                    &["volume.voice", "volume.mute_all"],
                ),
            ],
        }
    }
}

impl Default for OptionsLayout {
    fn default() -> Self {
        OptionsLayout {
            tabs: OptionsTabBarSpec {
                items: vec![
                    TabItem {
                        id: "toggle".into(),
                        label_key: "options.tab.toggle".into(),
                    },
                    TabItem {
                        id: "text".into(),
                        label_key: "options.tab.text".into(),
                    },
                    TabItem {
                        id: "volume".into(),
                        label_key: "options.tab.volume".into(),
                    },
                ],
                ..OptionsTabBarSpec::default()
            },
            groups: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct DividerStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    pub width: f64,
    pub opacity: f64,
}

impl Default for DividerStyle {
    fn default() -> Self {
        DividerStyle {
            image: None,
            width: 180.0,
            opacity: 1.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct JukeboxStyle {
    pub transport_style: ButtonStyle,
    pub progress: SliderStyle,
    pub now_playing_style: TextStyle,
}

impl Default for JukeboxStyle {
    fn default() -> Self {
        JukeboxStyle {
            transport_style: ButtonStyle {
                variant: ButtonVariant::Image,
                ..standard_button("#465a82", FontRole::Ui, 24.0)
            },
            progress: SliderStyle::default(),
            now_playing_style: text_style(FontRole::Ui, "#ffffff", 22.0),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct GridSpec {
    pub columns: u32,
    pub rows: u32,
    pub gap_x: f64,
    pub gap_y: f64,
}

impl Default for GridSpec {
    fn default() -> Self {
        GridSpec {
            columns: 2,
            rows: 3,
            gap_x: 12.0,
            gap_y: 12.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct AchievementsStyle {
    pub grid: GridSpec,
    pub locked_text: String,
    pub card: CardStyle,
}

impl Default for AchievementsStyle {
    fn default() -> Self {
        AchievementsStyle {
            grid: GridSpec::default(),
            locked_text: "???".into(),
            card: CardStyle::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CreditsStyle {
    pub heading_style: TextStyle,
    pub body_style: TextStyle,
    /// The credits move by themselves. Off when absent, so older projects
    /// keep credits that only the player scrolls.
    pub auto_scroll: bool,
    /// Speed of the automatic scroll in theme px per second; used only when
    /// `auto_scroll` is on.
    pub scroll_speed: f64,
    /// Add a page listing asset authors (format v10 `assets`) after the
    /// artist's credits. Off when absent: the credits stay as typed.
    pub asset_credits: bool,
}

impl Default for CreditsStyle {
    fn default() -> Self {
        CreditsStyle {
            heading_style: text_style(FontRole::Ui, "#ffffff", 34.0),
            body_style: text_style(FontRole::Ui, "#cddcf5", 22.0),
            auto_scroll: false,
            scroll_speed: 40.0,
            asset_credits: false,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ExtrasStyle {
    pub tabs: TabBarSpec,
    pub divider: DividerStyle,
    pub jukebox: JukeboxStyle,
    pub achievements: AchievementsStyle,
    pub credits: CreditsStyle,
}

impl Default for ExtrasStyle {
    fn default() -> Self {
        ExtrasStyle {
            tabs: TabBarSpec {
                orientation: TabOrientation::Vertical,
                gap: 8.0,
                ..TabBarSpec::default()
            },
            divider: DividerStyle::default(),
            jukebox: JukeboxStyle::default(),
            achievements: AchievementsStyle::default(),
            credits: CreditsStyle::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct RuleStyle {
    pub color: String,
    pub width: f64,
}

impl Default for RuleStyle {
    fn default() -> Self {
        RuleStyle {
            color: "#2a354b".into(),
            width: 1.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HelpRowStyle {
    pub key_style: TextStyle,
    pub action_style: TextStyle,
    pub gap: f64,
    pub rule: RuleStyle,
}

impl Default for HelpRowStyle {
    fn default() -> Self {
        HelpRowStyle {
            key_style: text_style(FontRole::Ui, "#cddcf5", 20.0),
            action_style: text_style(FontRole::Ui, "#ffffff", 20.0),
            gap: 12.0,
            rule: RuleStyle::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct HelpStyle {
    pub tabs: TabBarSpec,
    pub row: HelpRowStyle,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SplashBackground {
    pub color: String,
}

impl Default for SplashBackground {
    fn default() -> Self {
        SplashBackground {
            color: "#000000".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SplashText {
    pub font: Option<FontRole>,
    pub size: f64,
    pub color: String,
    pub align: Align,
    pub line_spacing: f64,
}

impl Default for SplashText {
    fn default() -> Self {
        SplashText {
            font: Some(FontRole::Ui),
            size: 22.0,
            color: "#dce7fb".into(),
            align: Align::Center,
            line_spacing: 8.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SplashStyle {
    pub background: SplashBackground,
    pub text: SplashText,
    pub position: Point,
}

impl Default for SplashStyle {
    fn default() -> Self {
        SplashStyle {
            background: SplashBackground::default(),
            text: SplashText::default(),
            position: Point { x: 0.5, y: 0.5 },
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HotspotHighlight {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outline: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub glow: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    pub opacity: f64,
}

impl Default for HotspotHighlight {
    fn default() -> Self {
        HotspotHighlight {
            fill: None,
            outline: None,
            glow: None,
            image: None,
            opacity: 0.4,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HotspotVisited {
    pub dim: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tint: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mark: Option<String>,
}

impl Default for HotspotVisited {
    fn default() -> Self {
        HotspotVisited {
            dim: 0.0,
            tint: None,
            mark: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HotspotTooltip {
    pub style: TextStyle,
    pub max_width: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    pub opacity: f64,
}

impl Default for HotspotTooltip {
    fn default() -> Self {
        HotspotTooltip {
            style: text_style(FontRole::Ui, "#ffffff", 16.0),
            max_width: 320.0,
            background: Some("#141a28".into()),
            opacity: 0.9,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HotspotDialogue {
    #[default]
    Hidden,
    Keep,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExamineCameraReturn {
    #[default]
    None,
    Slide,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HotspotOutline {
    pub color: String,
    pub width: f64,
    pub opacity: f64,
    pub fill: Option<String>,
}

impl Default for HotspotOutline {
    fn default() -> Self {
        HotspotOutline {
            color: "#ffffff".into(),
            width: 2.0,
            opacity: 1.0,
            fill: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HotspotNavArrow {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    pub position: Point,
    pub size: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hover_image: Option<String>,
    pub opacity: f64,
    pub visible: String,
}

impl Default for HotspotNavArrow {
    fn default() -> Self {
        HotspotNavArrow {
            image: None,
            position: Point { x: 0.04, y: 0.5 },
            size: 56.0,
            hover_image: None,
            opacity: 1.0,
            visible: "auto".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct NavArrows {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left: Option<HotspotNavArrow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub right: Option<HotspotNavArrow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub up: Option<HotspotNavArrow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub down: Option<HotspotNavArrow>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HintButton {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hover_image: Option<String>,
    pub position: Point,
    pub size: f64,
    pub opacity: f64,
    pub style: ButtonStyle,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hover: Option<ButtonStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disabled: Option<ButtonStyle>,
    pub fallback: String,
}

impl Default for HintButton {
    fn default() -> Self {
        HintButton {
            image: None,
            hover_image: None,
            position: Point { x: 0.94, y: 0.1 },
            size: 48.0,
            opacity: 1.0,
            style: ButtonStyle {
                variant: ButtonVariant::Text,
                ..standard_button("#465a82", FontRole::Ui, 24.0)
            },
            hover: None,
            disabled: None,
            fallback: "?".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HotspotProgress {
    pub show: bool,
    pub format: String,
    pub style: TextStyle,
    pub position: Point,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    pub opacity: f64,
}

impl Default for HotspotProgress {
    fn default() -> Self {
        HotspotProgress {
            show: false,
            format: "{done}/{total}".into(),
            style: text_style(FontRole::Ui, "#ffffff", 18.0),
            position: Point { x: 0.5, y: 0.06 },
            background: None,
            opacity: 0.85,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct HotspotsStyle {
    pub highlight: HotspotHighlight,
    pub focus: HotspotHighlight,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hover_image: Option<String>,
    pub visited: HotspotVisited,
    pub tooltip: HotspotTooltip,
    pub dialogue: HotspotDialogue,
    pub appear_transition: Transition,
    pub hover_transition: Transition,
    pub view_transition: Transition,
    pub examine_camera_return_transition: ExamineCameraReturn,
    pub nav_arrows: NavArrows,
    pub hint_button: HintButton,
    pub hint_seconds: f64,
    pub hint_cooldown_seconds: f64,
    pub progress: HotspotProgress,
    pub outline: HotspotOutline,
}

impl Default for HotspotsStyle {
    fn default() -> Self {
        HotspotsStyle {
            highlight: HotspotHighlight::default(),
            focus: HotspotHighlight::default(),
            hover_image: None,
            visited: HotspotVisited::default(),
            tooltip: HotspotTooltip::default(),
            dialogue: HotspotDialogue::Hidden,
            appear_transition: Transition::default(),
            hover_transition: Transition::default(),
            view_transition: Transition {
                kind: TransitionKind::Slide,
                duration_ms: 300.0,
                easing: Easing::EaseInOut,
                skippable: true,
                ..Transition::default()
            },
            examine_camera_return_transition: ExamineCameraReturn::None,
            nav_arrows: NavArrows::default(),
            hint_button: HintButton::default(),
            hint_seconds: 3.0,
            hint_cooldown_seconds: 0.0,
            progress: HotspotProgress::default(),
            outline: HotspotOutline::default(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TextOutline {
    pub color: String,
    pub width: f64,
}

impl Default for TextOutline {
    fn default() -> Self {
        TextOutline {
            color: "#000000".into(),
            width: 2.0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TextShadow {
    pub color: String,
    pub offset_x: f64,
    pub offset_y: f64,
    pub blur: f64,
}

impl Default for TextShadow {
    fn default() -> Self {
        TextShadow {
            color: "#000000".into(),
            offset_x: 0.0,
            offset_y: 2.0,
            blur: 2.0,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CaptionFrameMode {
    #[default]
    NineSlice,
    Fit,
    Stretch,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CaptionFrame {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    pub mode: CaptionFrameMode,
    pub slice: Slice,
    pub padding: Padding,
    pub opacity: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

impl Default for CaptionFrame {
    fn default() -> Self {
        CaptionFrame {
            image: None,
            mode: CaptionFrameMode::NineSlice,
            slice: Slice::default(),
            padding: Padding {
                left: 48.0,
                top: 28.0,
                right: 48.0,
                bottom: 28.0,
            },
            opacity: 1.0,
            color: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CaptionStyle {
    pub font: Option<FontRole>,
    pub size: f64,
    pub color: String,
    pub letter_spacing: f64,
    pub line_spacing: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outline: Option<TextOutline>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadow: Option<TextShadow>,
    pub position: Point,
    pub max_width: f64,
    pub max_height: f64,
    pub align: Align,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frame: Option<CaptionFrame>,
}

impl Default for CaptionStyle {
    fn default() -> Self {
        CaptionStyle {
            font: Some(FontRole::Dialogue),
            size: 32.0,
            color: "#ffffff".into(),
            letter_spacing: 0.0,
            line_spacing: 0.0,
            outline: None,
            shadow: None,
            position: Point { x: 0.5, y: 0.5 },
            max_width: 0.8,
            max_height: 0.4,
            align: Align::Center,
            frame: None,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CaptionsStyle {
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub styles: std::collections::BTreeMap<String, CaptionStyle>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct InsertStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frame: Option<String>,
    pub slice: Slice,
    pub border: BorderStyle,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    pub padding: Padding,
    pub opacity: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadow: Option<TextShadow>,
}

impl Default for InsertStyle {
    fn default() -> Self {
        InsertStyle {
            frame: None,
            slice: Slice::default(),
            border: BorderStyle::default(),
            background: None,
            padding: Padding::default(),
            opacity: 1.0,
            shadow: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct InsertsStyle {
    pub styles: std::collections::BTreeMap<String, InsertStyle>,
}

impl Default for InsertsStyle {
    fn default() -> Self {
        let mut styles = std::collections::BTreeMap::new();
        styles.insert("default".into(), InsertStyle::default());
        let plain = InsertStyle {
            border: BorderStyle {
                color: None,
                width: 0.0,
            },
            ..InsertStyle::default()
        };
        styles.insert("plain".into(), plain);
        InsertsStyle { styles }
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
    pub extras: String,
    pub help: String,
    pub credits: String,
    /// Label for the Achievements tab in the Extras screen.
    pub achievements: String,
    /// Label for the Jukebox tab in the Extras screen.
    pub jukebox: String,
    /// Prefix before the playing track title.
    pub jukebox_now_playing: String,
    pub jukebox_play: String,
    pub jukebox_stop: String,
    pub jukebox_prev: String,
    pub jukebox_next: String,
    pub jukebox_loop: String,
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
            extras: "Extras".into(),
            help: "Help".into(),
            credits: "Credits".into(),
            achievements: "Achievements".into(),
            jukebox: "Jukebox".into(),
            jukebox_now_playing: "Now playing".into(),
            jukebox_play: "Play".into(),
            jukebox_stop: "Stop".into(),
            jukebox_prev: "Prev".into(),
            jukebox_next: "Next".into(),
            jukebox_loop: "Loop".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QuickStrings {
    pub back: String,
    pub backlog: String,
    pub skip: String,
    pub auto: String,
    pub save: String,
    pub load: String,
    pub quicksave: String,
    pub quickload: String,
    pub settings: String,
    pub show_hotspots: String,
    pub hint: String,
    pub menu: String,
    /// Tooltips shown when the player points at a quick-menu button
    /// (#42n8iv8k). Defaults are the texts the player had built in.
    pub back_tooltip: String,
    pub backlog_tooltip: String,
    pub skip_tooltip: String,
    pub auto_tooltip: String,
    pub save_tooltip: String,
    pub load_tooltip: String,
    pub quicksave_tooltip: String,
    pub quickload_tooltip: String,
    pub settings_tooltip: String,
    pub show_hotspots_tooltip: String,
    pub hint_tooltip: String,
}

impl Default for QuickStrings {
    fn default() -> Self {
        QuickStrings {
            back: "Back".into(),
            backlog: "Backlog".into(),
            skip: "Skip".into(),
            auto: "Auto".into(),
            save: "Save".into(),
            load: "Load".into(),
            quicksave: "Q.Save".into(),
            quickload: "Q.Load".into(),
            settings: "Settings".into(),
            show_hotspots: "Show hotspots".into(),
            hint: "Hint".into(),
            menu: "MENU".into(),
            back_tooltip: "Back (PageUp)".into(),
            backlog_tooltip: "Backlog".into(),
            skip_tooltip: "Skip read text (hold Ctrl)".into(),
            auto_tooltip: "Auto-advance".into(),
            save_tooltip: "Save game".into(),
            load_tooltip: "Load game".into(),
            quicksave_tooltip: "Quick save (F5)".into(),
            quickload_tooltip: "Quick load (F9)".into(),
            settings_tooltip: "Settings (Esc)".into(),
            show_hotspots_tooltip: "Show hotspots".into(),
            hint_tooltip: "Hint".into(),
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
    /// The title of the asset authors page in the credits.
    pub asset_credits: String,
    /// The heading of its "Other" licence group (CC and OFL groups use the
    /// licence names, which are not translated).
    pub other_licences: String,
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
            asset_credits: "Asset credits".into(),
            other_licences: "Other licences".into(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SettingsStrings {
    pub text_speed: String,
    /// Shown at the top of the text-speed slider (instant reveal).
    pub instant: String,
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
    pub fullscreen: String,
    /// Hint shown next to the disabled Fullscreen toggle on web.
    pub fullscreen_web_hint: String,
    pub skip_after_choices: String,
    pub reduce_motion: String,
    pub text_scale: String,
    pub typeface: String,
    pub master_volume: String,
    pub voice_volume: String,
    pub mute_all: String,
    pub options_toggle: String,
    pub options_text: String,
    pub options_volume: String,
    pub group_display: String,
    pub group_text: String,
    pub group_accessibility: String,
    pub group_volume: String,
    pub group_effects_voice: String,
}

impl Default for SettingsStrings {
    fn default() -> Self {
        SettingsStrings {
            text_speed: "Text speed".into(),
            instant: "Instant".into(),
            auto_advance: "Auto-advance".into(),
            auto_delay: "Auto delay".into(),
            skip_unread: "Skip unread".into(),
            music_volume: "Music volume".into(),
            sound_volume: "Sound volume".into(),
            text_speed_unit: "chars/s".into(),
            auto_delay_unit: "s".into(),
            decimal_separator: ".".into(),
            fullscreen: "Fullscreen".into(),
            fullscreen_web_hint: "Use F11 / browser fullscreen".into(),
            skip_after_choices: "Skip after choices".into(),
            reduce_motion: "Reduce motion".into(),
            text_scale: "Text scale".into(),
            typeface: "Typeface".into(),
            master_volume: "Master volume".into(),
            voice_volume: "Voice volume".into(),
            mute_all: "Mute all".into(),
            options_toggle: "Toggle".into(),
            options_text: "Text".into(),
            options_volume: "Volume".into(),
            group_display: "Display".into(),
            group_text: "Text".into(),
            group_accessibility: "Accessibility".into(),
            group_volume: "Volume".into(),
            group_effects_voice: "Effects & voice".into(),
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
    pub achievement: String,
    /// Toast after a screenshot was captured and saved/downloaded.
    pub screenshot_saved: String,
    pub screenshot_downloaded: String,
    /// Toast with the error when a screenshot could not be saved/downloaded.
    pub screenshot_failed: String,
    /// Toast when F11/Alt+Enter enters/leaves fullscreen (desktop).
    pub fullscreen: String,
    pub windowed: String,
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
            achievement: "Achievement unlocked: {title}".into(),
            screenshot_saved: "Screenshot saved".into(),
            screenshot_downloaded: "Screenshot downloaded".into(),
            screenshot_failed: "Screenshot failed: {error}".into(),
            fullscreen: "Fullscreen".into(),
            windowed: "Windowed".into(),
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
    /// Shown for a moment when the player confirms a choice with no answer
    /// highlighted. The default is `↑ ↓ · Enter`: keys only, so that a game made
    /// before the field shows it in any language.
    pub choice: String,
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
            choice: "↑ ↓ · Enter".into(),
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

/// Every theme field checked through `asset(...)` or `color(...)`, for the
/// editor form guard test. Optional blocks are populated in a probe theme so
/// paths missing from the default theme are included too.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct ThemeFieldPaths {
    pub images: Vec<String>,
    pub colors: Vec<String>,
}

pub(crate) const PROBE_THEME_JSON: &str = r##"{
  "theme_version": 4,
  "screen": { "icon": "assets/probe.png" },
  "dialogue": {
    "box": { "image": "assets/probe.png", "positioning": {"anchor":"center","offset":{"x":0,"y":0}} },
    "name": { "plate": { "image": "assets/probe.png", "color": "#ffffff" } },
    "continue_indicator": { "image": "assets/probe.png", "positioning": {"anchor":"center","offset":{"x":0,"y":0}} },
    "typewriter_sound": { "path": "assets/probe.ogg" },
    "adv": { "continue_indicator": { "image": "assets/probe.png" } }
  },
  "title": {
    "background": "assets/probe.png",
    "logo_positioning": {"anchor":"center","offset":{"x":0,"y":0}},
    "title_positioning": {"anchor":"center","offset":{"x":0,"y":0}},
    "subtitle_positioning": {"anchor":"center","offset":{"x":0,"y":0}},
    "divider": {"enabled": true},
    "logo": "assets/probe.png",
    "music": "assets/probe.ogg",
    "decorations": [
      { "image": "assets/probe.png", "color": "#ffffff", "anchor": "center",
        "position": { "x": 0.0, "y": 0.0 }, "width": 10.0, "height": 10.0,
        "opacity": 1.0, "layer": "back" }
    ]
  },
  "menus": {
    "background_images": {
      "pause": "assets/probe.png", "save": "assets/probe.png", "load": "assets/probe.png",
      "settings": "assets/probe.png", "backlog": "assets/probe.png"
    },
    "slider": {
      "value_color": "#ffffff",
      "knob_image": "assets/probe.png", "track_image": "assets/probe.png",
      "fill_image": "assets/probe.png", "knob_hover_image": "assets/probe.png",
      "knob_active_image": "assets/probe.png"
    },
    "checkbox": {
      "off_image": "assets/probe.png", "on_image": "assets/probe.png",
      "knob_off_image": "assets/probe.png", "knob_on_image": "assets/probe.png",
      "knob_hover_image": "assets/probe.png"
    },
    "chrome": {
      "decorations": [
        { "image": "assets/probe.png", "color": "#ffffff", "anchor": "center",
          "position": { "x": 0.0, "y": 0.0 }, "width": 10.0, "height": 10.0,
          "opacity": 1.0, "layer": "front" }
      ],
      "watermark": { "image": "assets/probe.png", "position": { "x": 0.5, "y": 0.5 }, "width": 10.0, "opacity": 1.0 },
      "side_tab": { "style": {} },
      "close_button": { "style": {}, "icon": "assets/probe.png" }
    }
  },
  "quick_bar": {
    "positioning": {"anchor":"center","offset":{"x":0,"y":0}}, "drawer": { "frame": { "image": "assets/probe.png" } } },
  "save_slots": {
    "grid_positioning": {"anchor":"center","offset":{"x":0,"y":0}}, "card": { "image": "assets/probe.png", "thumb": { "frame_image": "assets/probe.png", "frame_slice": { "left": 0, "right": 0, "top": 0, "bottom": 0, "scale": 1 } } } },
  "options": { "tabs": { "position": { "x": 0.5, "y": 0.5 } } },
  "help": { "tabs": { "position": { "x": 0.5, "y": 0.5 } } },
  "extras": {
    "tabs": { "position": { "x": 0.5, "y": 0.5 } },
    "divider": { "image": "assets/probe.png" },
    "achievements": { "card": { "image": "assets/probe.png", "thumb": { "frame_image": "assets/probe.png" } } }
  },
  "hotspots": {
    "highlight": { "fill": "#ffffff", "outline": "#ffffff", "glow": "#ffffff", "image": "assets/probe.png", "opacity": 0.4 },
    "focus": { "fill": "#ffffff", "outline": "#ffffff", "glow": "#ffffff", "image": "assets/probe.png", "opacity": 0.4 },
    "hover_image": "assets/probe.png",
    "visited": { "tint": "#ffffff", "mark": "assets/probe.png" },
    "tooltip": { "background": "#ffffff" },
    "outline": { "fill": "#ffffff" },
    "nav_arrows": {
      "left": { "image": "assets/probe.png", "hover_image": "assets/probe.png" },
      "right": { "image": "assets/probe.png", "hover_image": "assets/probe.png" },
      "up": { "image": "assets/probe.png", "hover_image": "assets/probe.png" },
      "down": { "image": "assets/probe.png", "hover_image": "assets/probe.png" }
    },
    "hint_button": {
      "image": "assets/probe.png",
      "hover_image": "assets/probe.png",
      "hover": {},
      "disabled": {}
    },
    "progress": { "background": "#ffffff" }
  },
  "captions": {
    "styles": {
      "default": {
        "outline": { "color": "#ffffff", "width": 1.0 },
        "shadow": { "color": "#ffffff" },
        "frame": { "image": "assets/probe.png", "color": "#ffffff" }
      }
    }
  },
  "inserts": {
    "styles": {
      "default": { "frame": "assets/probe.png", "background": "#ffffff", "shadow": { "color": "#ffffff" } },
      "plain": { "frame": "assets/probe.png", "background": "#ffffff", "shadow": { "color": "#ffffff" } }
    }
  }
,
  "toasts": { "color": "#ffffff", "background": "#000000", "border_color": "#ffffff", "positioning": {"anchor":"center","offset":{"x":0,"y":0}} }
}"##;

/// Pure export of every theme path `validate` checks through `asset(...)` and
/// `color(...)`, derived by running the same validator over a probe theme.
pub fn validated_asset_color_paths() -> ThemeFieldPaths {
    let theme = Theme::from_json(PROBE_THEME_JSON).expect("probe theme must parse");
    let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
    let mut validator = Validator::new(&assets, true);
    validator.run(&theme);
    let mut images = validator.asset_paths;
    images.sort();
    images.dedup();
    let mut colors = validator.color_paths;
    colors.sort();
    colors.dedup();
    ThemeFieldPaths { images, colors }
}

/// Every asset file the theme uses (frames, backgrounds, fonts, sounds…),
/// found by the same walk `validate` does, sorted and without repeats.
pub fn theme_asset_paths(theme: &Theme) -> Vec<String> {
    let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
    let mut validator = Validator::new(&assets, false);
    validator.run(theme);
    let mut used = validator.used_assets;
    used.sort();
    used.dedup();
    used
}

/// Validate a theme against the project's asset index.
pub fn validate(theme: &Theme, assets: &AssetIndex) -> Vec<Issue> {
    let mut validator = Validator::new(assets, false);
    validator.run(theme);
    validator.issues
}

struct Validator<'a> {
    assets: &'a AssetIndex,
    issues: Vec<Issue>,
    record_paths: bool,
    asset_paths: Vec<String>,
    color_paths: Vec<String>,
    /// Every asset path value the theme names, as `asset_in` sees it.
    used_assets: Vec<String>,
}

impl<'a> Validator<'a> {
    fn new(assets: &'a AssetIndex, record_paths: bool) -> Self {
        Validator {
            assets,
            issues: Vec::new(),
            record_paths,
            asset_paths: Vec::new(),
            color_paths: Vec::new(),
            used_assets: Vec::new(),
        }
    }

    fn run(&mut self, theme: &Theme) {
        self.screen(&theme.screen);
        self.fonts(&theme.fonts);
        self.dialogue(&theme.dialogue);
        self.title(&theme.title);
        self.menus(&theme.menus);
        self.quick_bar(&theme.quick_bar);
        self.choices(&theme.choices);
        self.toasts(&theme.toasts);
        self.save_slots(&theme.save_slots);
        self.transitions(&theme.transitions);
        self.strings(&theme.strings);
        self.options(theme.options.as_ref());
        self.extras(&theme.extras);
        self.help(&theme.help);
        self.splash(&theme.splash);
        self.hotspots(&theme.hotspots);
        self.captions(&theme.captions);
        self.inserts(&theme.inserts);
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
        let reason = params.get("reason").cloned();
        let target = default_target(kind, None, None, None, field, &params);
        self.issues.push(Issue {
            severity,
            kind,
            reason,
            scene: None,
            step: None,
            field: field.to_string(),
            message,
            params,
            target,
        });
    }

    fn error_value(&mut self, kind: IssueKind, field: &str, value: &str, message: String) {
        self.issue_value(Severity::Error, kind, field, Some(value), message);
    }

    /// Structured theme value issue: always carries `field` and `value` (as
    /// text), plus `reason` and reason-specific data for the editor templates.
    fn theme_issue(
        &mut self,
        severity: Severity,
        field: &str,
        value: &str,
        reason: &str,
        extra: &[(&str, &str)],
        message: String,
    ) {
        let mut params = std::collections::BTreeMap::new();
        params.insert("field".to_string(), field.to_string());
        params.insert("value".to_string(), value.to_string());
        params.insert("reason".to_string(), reason.to_string());
        for (key, item) in extra {
            params.insert((*key).to_string(), (*item).to_string());
        }
        let target = default_target(IssueKind::ThemeValue, None, None, None, field, &params);
        self.issues.push(Issue {
            severity,
            kind: IssueKind::ThemeValue,
            reason: Some(reason.to_string()),
            scene: None,
            step: None,
            field: field.to_string(),
            message,
            params,
            target,
        });
    }

    fn theme_error(
        &mut self,
        field: &str,
        value: &str,
        reason: &str,
        extra: &[(&str, &str)],
        message: String,
    ) {
        self.theme_issue(Severity::Error, field, value, reason, extra, message);
    }

    fn theme_warning(
        &mut self,
        field: &str,
        value: &str,
        reason: &str,
        extra: &[(&str, &str)],
        message: String,
    ) {
        self.theme_issue(Severity::Warning, field, value, reason, extra, message);
    }

    fn number(&mut self, field: &str, value: f64, min: f64, max: f64) {
        if !value.is_finite() || value < min || value > max {
            let shown = value.to_string();
            let min_text = min.to_string();
            let max_text = max.to_string();
            self.theme_error(
                field,
                &shown,
                "range",
                &[("min", &min_text), ("max", &max_text)],
                format!("{field} must be between {min} and {max} (got {value})."),
            );
        }
    }

    fn unit(&mut self, field: &str, value: f64) {
        self.number(field, value, 0.0, 1.0);
    }

    fn color(&mut self, field: &str, value: Option<&str>) {
        if self.record_paths {
            self.color_paths.push(field.to_string());
        }
        if let Some(value) = value {
            if !is_color(value) {
                self.theme_error(
                    field,
                    value,
                    "color",
                    &[("allowed", "#rgb or #rrggbb")],
                    format!("{field} must be #rgb or #rrggbb (got \"{value}\")."),
                );
            }
        }
    }

    fn asset(&mut self, field: &str, path: Option<&str>) {
        if self.record_paths {
            self.asset_paths.push(field.to_string());
        }
        let Some(path) = path else { return };
        self.asset_in(field, path, false);
    }

    fn asset_in(&mut self, field: &str, path: &str, font: bool) {
        if !path.trim().is_empty() {
            self.used_assets.push(path.to_string());
        }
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
        self.state_style(&format!("{field}.disabled"), &button.disabled);
        self.text_style(&format!("{field}.text"), &button.text);
        for (state, color) in [
            ("hover", &button.text_colors.hover),
            ("pressed", &button.text_colors.pressed),
            ("disabled", &button.text_colors.disabled),
        ] {
            self.color(&format!("{field}.text_colors.{state}"), color.as_deref());
        }
        self.number(
            &format!("{field}.underline.width"),
            button.underline.width,
            0.0,
            12.0,
        );
        self.color(
            &format!("{field}.underline.color"),
            Some(&button.underline.color),
        );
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
            let value = screen.base_width.to_string();
            self.theme_error(
                "screen.base_width",
                &value,
                "range",
                &[("min", "640"), ("max", "3840")],
                "screen.base_width must be between 640 and 3840.".into(),
            );
        }
        if !(360..=2160).contains(&screen.base_height) {
            let value = screen.base_height.to_string();
            self.theme_error(
                "screen.base_height",
                &value,
                "range",
                &[("min", "360"), ("max", "2160")],
                "screen.base_height must be between 360 and 2160.".into(),
            );
        }
        let ratio = screen.base_width as f64 / screen.base_height.max(1) as f64;
        if (ratio - 16.0 / 9.0).abs() > 0.1 && (ratio - 4.0 / 3.0).abs() > 0.1 {
            let value = format!("{}×{}", screen.base_width, screen.base_height);
            self.theme_warning(
                "screen.base_width",
                &value,
                "aspect",
                &[("allowed", "16:9, 4:3")],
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

    fn font_face(&mut self, field: &str, face: &FontFace) {
        let path_field = format!("{field}.path");
        if !face.path.ends_with(".ttf") && !face.path.ends_with(".otf") {
            self.theme_error(
                &path_field,
                &face.path,
                "extension",
                &[("allowed", ".ttf, .otf")],
                format!("{path_field} must be a .ttf or .otf file."),
            );
        }
        self.asset_in(&path_field, &face.path, true);
        let license_field = format!("{field}.license");
        if face.license.trim().is_empty() {
            self.error_value(
                IssueKind::ThemeMissingFontLicense,
                &license_field,
                field,
                format!("{license_field} is required for a custom font."),
            );
        } else if !self.assets.contains(&face.license) {
            self.error_value(
                IssueKind::ThemeMissingFontLicense,
                &license_field,
                &face.license,
                format!("{license_field} points at missing licence \"{}\" (the font must ship with its licence).", face.license),
            );
        }
    }

    fn fonts(&mut self, fonts: &Fonts) {
        for (role, spec) in [
            ("dialogue", &fonts.dialogue),
            ("name", &fonts.name),
            ("ui", &fonts.ui),
        ] {
            let Some(spec) = spec else { continue };
            let field = format!("fonts.{role}");
            let path_field = format!("{field}.path");
            if !spec.path.ends_with(".ttf") && !spec.path.ends_with(".otf") {
                self.theme_error(
                    &path_field,
                    &spec.path,
                    "extension",
                    &[("allowed", ".ttf, .otf")],
                    format!("{path_field} must be a .ttf or .otf file."),
                );
            }
            self.asset_in(&path_field, &spec.path, true);
            let license_field = format!("{field}.license");
            if spec.license.trim().is_empty() {
                self.error_value(
                    IssueKind::ThemeMissingFontLicense,
                    &license_field,
                    &field,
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
            for (face_name, face) in [
                ("bold", &spec.bold),
                ("italic", &spec.italic),
                ("bold_italic", &spec.bold_italic),
            ] {
                if let Some(face) = face {
                    self.font_face(&format!("{field}.{face_name}"), face);
                }
            }
        }
        if fonts.player_choices.len() > 3 {
            let count = fonts.player_choices.len().to_string();
            self.theme_error(
                "fonts.player_choices",
                &count,
                "count",
                &[("max", "3")],
                "fonts.player_choices must contain at most 3 entries.".into(),
            );
        }
        let mut seen = BTreeSet::new();
        for (index, choice) in fonts.player_choices.iter().enumerate() {
            let field = format!("fonts.player_choices[{index}]");
            if choice.id.trim().is_empty() {
                self.theme_error(
                    &format!("{field}.id"),
                    "",
                    "empty",
                    &[],
                    "player font choice id must not be empty.".into(),
                );
            } else if !seen.insert(choice.id.clone()) {
                self.theme_error(
                    &format!("{field}.id"),
                    &choice.id,
                    "duplicate",
                    &[],
                    format!("duplicate player font choice id \"{}\".", choice.id),
                );
            }
            self.string_limit(&format!("{field}.label"), &choice.label, 80);
            if let Some(path) = &choice.path {
                let path_field = format!("{field}.path");
                if !path.ends_with(".ttf") && !path.ends_with(".otf") {
                    self.theme_error(
                        &path_field,
                        path,
                        "extension",
                        &[("allowed", ".ttf, .otf")],
                        format!("{path_field} must be a .ttf or .otf file."),
                    );
                }
                self.asset_in(&path_field, path, true);
                let license_field = format!("{field}.license");
                match &choice.license {
                    Some(license) if !license.trim().is_empty() => {
                        if !self.assets.contains(license) {
                            self.error_value(
                                IssueKind::ThemeMissingFontLicense,
                                &license_field,
                                license,
                                format!("{license_field} points at missing licence \"{license}\"."),
                            );
                        }
                    }
                    _ => self.error_value(
                        IssueKind::ThemeMissingFontLicense,
                        &license_field,
                        &choice.id,
                        format!("{license_field} is required for a custom font choice."),
                    ),
                }
            }
            for (face_name, face) in [
                ("bold", &choice.bold),
                ("italic", &choice.italic),
                ("bold_italic", &choice.bold_italic),
            ] {
                if let Some(face) = face {
                    self.font_face(&format!("{field}.{face_name}"), face);
                }
            }
        }
    }

    fn positioning(&mut self, field: &str, positioning: Option<&Positioning>) {
        let Some(positioning) = positioning else {
            return;
        };
        self.number(
            &format!("{field}.offset.x"),
            positioning.offset.x,
            -10000.0,
            10000.0,
        );
        self.number(
            &format!("{field}.offset.y"),
            positioning.offset.y,
            -10000.0,
            10000.0,
        );
    }

    fn toasts(&mut self, toasts: &ToastsStyle) {
        self.color("toasts.color", Some(&toasts.color));
        self.color("toasts.background", Some(&toasts.background));
        self.color("toasts.border_color", Some(&toasts.border_color));
        self.number("toasts.border_width", toasts.border_width, 0.0, 100.0);
        self.number("toasts.radius", toasts.radius, 0.0, 200.0);
        self.number("toasts.padding", toasts.padding, 0.0, 200.0);
        self.number("toasts.size", toasts.size, 8.0, 200.0);
        self.number("toasts.gap", toasts.gap, 0.0, 200.0);
        self.number("toasts.icon_size", toasts.icon_size, 0.0, 200.0);
        self.positioning("toasts.positioning", toasts.positioning.as_ref());
    }

    fn dialogue(&mut self, dialogue: &Dialogue) {
        self.positioning(
            "dialogue.box.positioning",
            dialogue.r#box.positioning.as_ref(),
        );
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
        self.positioning(
            "dialogue.continue_indicator.positioning",
            dialogue.continue_indicator.positioning.as_ref(),
        );
        if let Some(sound) = &dialogue.typewriter_sound {
            self.asset("dialogue.typewriter_sound.path", Some(&sound.path));
            self.unit("dialogue.typewriter_sound.volume", sound.volume);
            if !(1..=50).contains(&sound.every_chars) {
                self.theme_error(
                    "dialogue.typewriter_sound.every_chars",
                    &sound.every_chars.to_string(),
                    "range",
                    &[("min", "1"), ("max", "50")],
                    "dialogue.typewriter_sound.every_chars must be 1..=50.".into(),
                );
            }
            if sound.min_interval_ms > 1000 {
                self.theme_error(
                    "dialogue.typewriter_sound.min_interval_ms",
                    &sound.min_interval_ms.to_string(),
                    "range",
                    &[("min", "0"), ("max", "1000")],
                    "dialogue.typewriter_sound.min_interval_ms must be 0..=1000.".into(),
                );
            }
        }
        self.text_style("dialogue.adv.name_style", &dialogue.adv.name_style);
        self.text_style("dialogue.adv.text_style", &dialogue.adv.text_style);
        self.number(
            "dialogue.adv.gradient.height",
            dialogue.adv.gradient.height,
            0.0,
            2160.0,
        );
        self.unit(
            "dialogue.adv.gradient.top_opacity",
            dialogue.adv.gradient.top_opacity,
        );
        self.unit(
            "dialogue.adv.gradient.bottom_opacity",
            dialogue.adv.gradient.bottom_opacity,
        );
        self.color(
            "dialogue.adv.gradient.color",
            Some(&dialogue.adv.gradient.color),
        );
        self.string_limit("dialogue.adv.quote_open", &dialogue.adv.quote_open, 8);
        self.string_limit("dialogue.adv.quote_close", &dialogue.adv.quote_close, 8);
        self.number("dialogue.adv.text_width", dialogue.adv.text_width, 0.1, 1.0);
        self.unit("dialogue.adv.position.x", dialogue.adv.position.x);
        self.unit("dialogue.adv.position.y", dialogue.adv.position.y);
        let ind = &dialogue.adv.continue_indicator;
        self.string_limit("dialogue.adv.continue_indicator.glyph", &ind.glyph, 8);
        self.color("dialogue.adv.continue_indicator.color", Some(&ind.color));
        self.number("dialogue.adv.continue_indicator.size", ind.size, 6.0, 96.0);
        self.unit("dialogue.adv.continue_indicator.position.x", ind.position.x);
        self.unit("dialogue.adv.continue_indicator.position.y", ind.position.y);
        self.asset(
            "dialogue.adv.continue_indicator.image",
            ind.image.as_deref(),
        );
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
        self.positioning("title.logo_positioning", title.logo_positioning.as_ref());
        self.positioning("title.title_positioning", title.title_positioning.as_ref());
        self.positioning(
            "title.subtitle_positioning",
            title.subtitle_positioning.as_ref(),
        );
        self.button("title.button", &title.button);
        self.actions(
            "title.buttons",
            title
                .buttons
                .iter()
                .map(|b| (b.action as u32, b.show, b.label.as_deref())),
            200,
        );
        let r = &title.logo_reflection;
        self.number("title.logo_reflection.gap", r.gap, 0.0, 100.0);
        self.number("title.logo_reflection.height", r.height, 0.0, 1000.0);
        self.unit("title.logo_reflection.opacity", r.opacity);
        let d = &title.divider;
        self.color("title.divider.color", Some(&d.color));
        self.number(
            "title.divider.thickness_px",
            d.thickness_px,
            TITLE_DIVIDER_THICKNESS_MIN,
            TITLE_DIVIDER_THICKNESS_MAX,
        );
        self.number("title.divider.y_pct", d.y_pct, 0.0, 100.0);
        let v = &title.version_label;
        self.unit("title.version_label.position.x", v.position.x);
        self.unit("title.version_label.position.y", v.position.y);
        self.text_style("title.version_label.style", &v.style);
        self.decorations("title.decorations", &title.decorations);
    }

    fn decorations(&mut self, field: &str, decorations: &[Decoration]) {
        for (i, d) in decorations.iter().enumerate() {
            let f = format!("{field}[{i}]");
            self.asset(&format!("{f}.image"), d.image.as_deref());
            self.color(&format!("{f}.color"), d.color.as_deref());
            self.unit(&format!("{f}.position.x"), d.position.x);
            self.unit(&format!("{f}.position.y"), d.position.y);
            self.number(&format!("{f}.width"), d.width, 0.0, 4000.0);
            self.number(&format!("{f}.height"), d.height, 0.0, 4000.0);
            self.unit(&format!("{f}.opacity"), d.opacity);
        }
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
                let value = action.to_string();
                self.theme_error(
                    field,
                    &value,
                    "duplicate",
                    &[],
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
        self.color("menus.line_color", Some(&menus.line_color));
        self.text_style("menus.hint", &menus.hint);
        self.button("menus.button", &menus.button);
        for (name, color) in [
            ("track_color", &menus.slider.track_color),
            ("fill_color", &menus.slider.fill_color),
            ("knob_color", &menus.slider.knob_color),
        ] {
            self.color(&format!("menus.slider.{name}"), Some(color));
        }
        self.color(
            "menus.slider.value_color",
            menus.slider.value_color.as_deref(),
        );
        self.number(
            "menus.slider.track_height",
            menus.slider.track_height,
            2.0,
            60.0,
        );
        self.number("menus.slider.knob_size", menus.slider.knob_size, 6.0, 60.0);
        if menus.slider.knob_size < menus.slider.track_height {
            let value = menus.slider.knob_size.to_string();
            let min = menus.slider.track_height.to_string();
            self.theme_error(
                "menus.slider.knob_size",
                &value,
                "min",
                &[("min", &min)],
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
        self.asset(
            "menus.slider.track_image",
            menus.slider.track_image.as_deref(),
        );
        self.asset(
            "menus.slider.fill_image",
            menus.slider.fill_image.as_deref(),
        );
        self.asset(
            "menus.slider.knob_hover_image",
            menus.slider.knob_hover_image.as_deref(),
        );
        self.asset(
            "menus.slider.knob_active_image",
            menus.slider.knob_active_image.as_deref(),
        );
        self.number("menus.slider.padding", menus.slider.padding, 0.0, 200.0);
        self.asset(
            "menus.checkbox.knob_off_image",
            menus.checkbox.knob_off_image.as_deref(),
        );
        self.asset(
            "menus.checkbox.knob_on_image",
            menus.checkbox.knob_on_image.as_deref(),
        );
        self.asset(
            "menus.checkbox.knob_hover_image",
            menus.checkbox.knob_hover_image.as_deref(),
        );
        let chrome = &menus.chrome;
        self.decorations("menus.chrome.decorations", &chrome.decorations);
        if let Some(w) = &chrome.watermark {
            self.asset("menus.chrome.watermark.image", w.image.as_deref());
            self.unit("menus.chrome.watermark.position.x", w.position.x);
            self.unit("menus.chrome.watermark.position.y", w.position.y);
            self.number("menus.chrome.watermark.width", w.width, 0.0, 4000.0);
            self.unit("menus.chrome.watermark.opacity", w.opacity);
        }
        if let Some(tab) = &chrome.side_tab {
            self.string_limit("menus.chrome.side_tab.label_key", &tab.label_key, 80);
            self.number("menus.chrome.side_tab.width", tab.width, 8.0, 200.0);
            self.button("menus.chrome.side_tab.style", &tab.style);
        }
        if let Some(close) = &chrome.close_button {
            self.button("menus.chrome.close_button.style", &close.style);
            self.asset("menus.chrome.close_button.icon", close.icon.as_deref());
            self.unit("menus.chrome.close_button.position.x", close.position.x);
            self.unit("menus.chrome.close_button.position.y", close.position.y);
            self.string_limit("menus.chrome.close_button.label_key", &close.label_key, 80);
        }
        self.number(
            "menus.chrome.backdrop.game_frame_blur",
            chrome.backdrop.game_frame_blur,
            0.0,
            32.0,
        );
        self.unit(
            "menus.chrome.backdrop.game_frame_dim",
            chrome.backdrop.game_frame_dim,
        );
    }

    fn quick_bar(&mut self, quick: &QuickBar) {
        self.positioning("quick_bar.positioning", quick.positioning.as_ref());
        self.number("quick_bar.margin", quick.margin, 0.0, 100.0);
        self.number("quick_bar.gap", quick.gap, 0.0, 40.0);
        self.number("quick_bar.word_margin", quick.word_margin, 0.0, 40.0);
        self.button("quick_bar.button", &quick.button);
        self.actions(
            "quick_bar.buttons",
            quick
                .buttons
                .iter()
                .map(|b| (b.action as u32, b.show, b.label.as_deref())),
            24,
        );
        let d = &quick.drawer;
        self.number("quick_bar.drawer.width", d.width, 80.0, 1200.0);
        self.number("quick_bar.drawer.max_height", d.max_height, 0.1, 1.0);
        self.number("quick_bar.drawer.margin", d.margin, 0.0, 200.0);
        self.asset("quick_bar.drawer.frame.image", d.frame.image.as_deref());
        self.unit("quick_bar.drawer.frame.opacity", d.frame.opacity);
        self.color(
            "quick_bar.drawer.frame.background",
            Some(&d.frame.background),
        );
        self.border("quick_bar.drawer.frame.border", &d.frame.border);
        self.number(
            "quick_bar.drawer.frame.padding",
            d.frame.padding,
            0.0,
            200.0,
        );
        self.string_limit("quick_bar.drawer.handle.label_key", &d.handle.label_key, 80);
        self.number("quick_bar.drawer.handle.width", d.handle.width, 8.0, 200.0);
        self.number(
            "quick_bar.drawer.handle.height",
            d.handle.height,
            8.0,
            600.0,
        );
        self.unit("quick_bar.drawer.handle.offset_y", d.handle.offset_y);
        self.button("quick_bar.drawer.handle.style", &d.handle.style);
        self.number("quick_bar.drawer.item.gap", d.item.gap, 0.0, 80.0);
        self.number("quick_bar.drawer.open_ms", d.open_ms as f64, 0.0, 2000.0);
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
            self.theme_error(
                "save_slots.columns",
                &save_slots.columns.to_string(),
                "range",
                &[("min", "1"), ("max", "3")],
                "save_slots.columns must be 1..=3.".into(),
            );
        }
        if !(1..=6).contains(&save_slots.rows) {
            self.theme_error(
                "save_slots.rows",
                &save_slots.rows.to_string(),
                "range",
                &[("min", "1"), ("max", "6")],
                "save_slots.rows must be 1..=6.".into(),
            );
        }
        let pages = &save_slots.pages;
        if !(1..=10).contains(&pages.manual_pages) {
            self.theme_error(
                "save_slots.pages.manual_pages",
                &pages.manual_pages.to_string(),
                "range",
                &[("min", "1"), ("max", "10")],
                "save_slots.pages.manual_pages must be 1..=10.".into(),
            );
        }
        let mut seen = BTreeSet::new();
        for item in &pages.include {
            if !matches!(item.as_str(), "auto" | "quick" | "manual") {
                self.theme_error(
                    "save_slots.pages.include",
                    item,
                    "enum",
                    &[("allowed", "auto, quick, manual")],
                    format!("unknown save page kind \"{item}\"."),
                );
            } else if !seen.insert(item.as_str()) {
                self.theme_error(
                    "save_slots.pages.include",
                    item,
                    "duplicate",
                    &[],
                    format!("duplicate save page kind \"{item}\"."),
                );
            }
        }
        self.button("save_slots.pages.page_arrows", &pages.page_arrows);
        self.positioning(
            "save_slots.grid_positioning",
            save_slots.grid_positioning.as_ref(),
        );
        let card = &save_slots.card;
        self.color("save_slots.card.background", Some(&card.background));
        self.unit("save_slots.card.opacity", card.opacity);
        self.asset("save_slots.card.image", card.image.as_deref());
        self.border("save_slots.card.border", &card.border);
        self.number("save_slots.card.padding", card.padding, 0.0, 200.0);
        self.number(
            "save_slots.card.thumb.width",
            card.thumb.width,
            40.0,
            1000.0,
        );
        self.number(
            "save_slots.card.thumb.height",
            card.thumb.height,
            20.0,
            1000.0,
        );
        self.asset(
            "save_slots.card.thumb.frame_image",
            card.thumb.frame_image.as_deref(),
        );
        self.text_style("save_slots.card.title_style", &card.title_style);
        self.text_style("save_slots.card.preview_style", &card.preview_style);
        self.text_style("save_slots.card.time_style", &card.time_style);
        let manual = if pages.enabled {
            pages.manual_pages * save_slots.columns.max(1) * save_slots.rows.max(1)
        } else {
            9
        };
        match save_slots.thumbnail {
            Thumbnail::Large if manual > 16 => {
                self.theme_error(
                    "save_slots.pages.manual_pages",
                    &manual.to_string(),
                    "max_slots",
                    &[("max", "16")],
                    "save_slots: large thumbnails allow at most 16 manual slots; use small thumbnails or fewer pages.".into(),
                );
            }
            Thumbnail::Small | Thumbnail::Off if manual > 60 => {
                self.theme_error(
                    "save_slots.pages.manual_pages",
                    &manual.to_string(),
                    "max_slots",
                    &[("max", "60")],
                    "save_slots allows at most 60 manual slots.".into(),
                );
            }
            _ => {}
        }
        let per_thumb = match save_slots.thumbnail {
            Thumbnail::Off => 0.0,
            Thumbnail::Small => 32.0 * 1024.0,
            Thumbnail::Large => 120.0 * 1024.0,
        };
        let estimate = 200_000.0 + (manual as f64 + 2.0) * per_thumb * 4.0 / 3.0;
        if estimate > 4_000_000.0 {
            let mb = estimate / 1_000_000.0;
            self.theme_warning(
                "save_slots.thumbnail",
                &format!("{mb:.1}"),
                "storage",
                &[("max", "4")],
                format!("Estimated save storage is {mb:.1} MB, above the 4 MB web budget; use fewer slots or smaller thumbnails."),
            );
        }
    }

    fn transitions(&mut self, transitions: &Transitions) {
        self.color("transitions.color", Some(&transitions.color));
        let full = [
            TransitionKind::None,
            TransitionKind::Fade,
            TransitionKind::Dissolve,
            TransitionKind::Slide,
            TransitionKind::Push,
            TransitionKind::Wipe,
            TransitionKind::Zoom,
        ];
        let elements = [
            TransitionKind::None,
            TransitionKind::Fade,
            TransitionKind::Dissolve,
            TransitionKind::Slide,
            TransitionKind::Zoom,
            TransitionKind::FadeZoom,
        ];
        self.transition("transitions.scene", &transitions.scene, &full, true);
        self.transition(
            "transitions.background",
            &transitions.background,
            &full,
            true,
        );
        self.transition("transitions.show", &transitions.show, &elements, false);
        if matches!(
            transitions.show.kind,
            TransitionKind::Zoom | TransitionKind::FadeZoom
        ) {
            if let Some(to) = transitions.show.scale_to {
                if (to - 1.0).abs() > 1e-9 {
                    self.issue_value(
                        Severity::Warning,
                        IssueKind::TransitionInvalid,
                        "transitions.show",
                        Some(&to.to_string()),
                        "scale_to is ignored for show transitions; shown elements settle at scale 1.0."
                            .into(),
                    );
                }
            }
        }
        self.transition("transitions.hide", &transitions.hide, &elements, false);
        self.transition(
            "transitions.move",
            &transitions.r#move,
            &[TransitionKind::None, TransitionKind::Slide],
            false,
        );
        self.transition(
            "transitions.expression",
            &transitions.expression,
            &[TransitionKind::None, TransitionKind::Dissolve],
            false,
        );
    }

    fn transition(&mut self, field: &str, t: &Transition, allowed: &[TransitionKind], full: bool) {
        if !allowed.contains(&t.kind) {
            let value = format!("{:?}", t.kind);
            let allowed_text = allowed
                .iter()
                .map(|kind| format!("{kind:?}"))
                .collect::<Vec<_>>()
                .join(", ");
            self.theme_error(
                &format!("{field}.kind"),
                &value,
                "not_allowed",
                &[("allowed", &allowed_text)],
                format!("{field}.kind is not allowed in this context."),
            );
        }
        self.number(&format!("{field}.duration_ms"), t.duration_ms, 0.0, 5000.0);
        if let Some(color) = &t.color {
            self.color(&format!("{field}.color"), Some(color));
        }
        if let Some(from) = t.scale_from {
            self.number(&format!("{field}.scale_from"), from, 0.1, 4.0);
        }
        if let Some(to) = t.scale_to {
            self.number(&format!("{field}.scale_to"), to, 0.1, 4.0);
        }
        if full && t.wait {
            self.theme_error(
                &format!("{field}.wait"),
                "true",
                "not_allowed",
                &[("allowed", "false")],
                format!("{field}.wait is only valid for element transitions."),
            );
        }
        if !matches!(
            t.kind,
            TransitionKind::Slide
                | TransitionKind::Push
                | TransitionKind::Wipe
                | TransitionKind::Zoom
                | TransitionKind::FadeZoom
        ) && t.direction.is_some()
        {
            let value = format!("{:?}", t.direction);
            self.theme_error(
                &format!("{field}.direction"),
                &value,
                "not_allowed",
                &[("allowed", "none")],
                format!("{field}.direction is not used by this transition kind."),
            );
        }
        let dir_ok = match t.kind {
            TransitionKind::Slide | TransitionKind::Push | TransitionKind::Wipe => matches!(
                t.direction,
                None | Some(
                    TransitionDirection::Left
                        | TransitionDirection::Right
                        | TransitionDirection::Up
                        | TransitionDirection::Down
                )
            ),
            TransitionKind::Zoom | TransitionKind::FadeZoom => matches!(
                t.direction,
                None | Some(TransitionDirection::In | TransitionDirection::Out)
            ),
            _ => true,
        };
        if !dir_ok {
            let value = format!("{:?}", t.direction);
            let allowed_text = match t.kind {
                TransitionKind::Zoom | TransitionKind::FadeZoom => "in, out",
                _ => "left, right, up, down",
            };
            self.theme_error(
                &format!("{field}.direction"),
                &value,
                "not_allowed",
                &[("allowed", allowed_text)],
                format!("{field}.direction is not valid for this transition kind."),
            );
        }
        if full && t.kind == TransitionKind::Fade && t.phase.is_some() && t.color.is_none() {
            // colour inherits transitions.color; phase is valid only on fade
        } else if !full && t.phase.is_some() {
            let value = format!("{:?}", t.phase);
            self.theme_error(
                &format!("{field}.phase"),
                &value,
                "not_allowed",
                &[("allowed", "none")],
                format!("{field}.phase is only valid on full-frame fade transitions."),
            );
        }
    }

    fn options(&mut self, options: Option<&OptionsLayout>) {
        let Some(options) = options else { return };
        let mut tab_ids = BTreeSet::new();
        for (i, tab) in options.tabs.items.iter().enumerate() {
            let field = format!("options.tabs.items[{i}]");
            if tab.id.trim().is_empty() {
                self.theme_error(
                    &format!("{field}.id"),
                    "",
                    "empty",
                    &[],
                    "options tab id must not be empty.".into(),
                );
            } else if !tab_ids.insert(tab.id.as_str()) {
                self.theme_error(
                    &format!("{field}.id"),
                    &tab.id,
                    "duplicate",
                    &[],
                    format!("duplicate options tab id \"{}\".", tab.id),
                );
            }
            self.string_limit(&format!("{field}.label_key"), &tab.label_key, 80);
        }
        self.button("options.tabs.style", &options.tabs.style);
        self.number("options.tabs.gap", options.tabs.gap, 0.0, 80.0);
        if let Some(p) = options.tabs.position {
            self.unit("options.tabs.position.x", p.x);
            self.unit("options.tabs.position.y", p.y);
        }
        let known = BUILTIN_OPTION_SETTINGS;
        let mut seen_settings = BTreeSet::new();
        let mut group_ids = BTreeSet::new();
        let mut used_tabs = BTreeSet::new();
        for (i, group) in options.groups.iter().enumerate() {
            let field = format!("options.groups[{i}]");
            if group.id.trim().is_empty() {
                self.theme_error(
                    &format!("{field}.id"),
                    "",
                    "empty",
                    &[],
                    "options group id must not be empty.".into(),
                );
            } else if !group_ids.insert(group.id.as_str()) {
                self.theme_error(
                    &format!("{field}.id"),
                    &group.id,
                    "duplicate",
                    &[],
                    format!("duplicate options group id \"{}\".", group.id),
                );
            }
            if !tab_ids.contains(group.tab.as_str()) {
                let allowed_text = tab_ids.iter().copied().collect::<Vec<_>>().join(", ");
                self.theme_error(
                    &format!("{field}.tab"),
                    &group.tab,
                    "enum",
                    &[("allowed", &allowed_text)],
                    format!("options group references unknown tab \"{}\".", group.tab),
                );
            } else {
                used_tabs.insert(group.tab.as_str());
            }
            self.string_limit(&format!("{field}.title_key"), &group.title_key, 80);
            if group.items.is_empty() {
                self.theme_error(
                    &format!("{field}.items"),
                    "",
                    "empty",
                    &[],
                    "options group must contain at least one setting.".into(),
                );
            }
            for id in &group.items {
                if !known.contains(&id.as_str()) {
                    self.theme_error(
                        &format!("{field}.items"),
                        id,
                        "enum",
                        &[("allowed", &known.join(", "))],
                        format!("unknown setting id \"{id}\"."),
                    );
                } else if !seen_settings.insert(id.as_str()) {
                    self.theme_error(
                        &format!("{field}.items"),
                        id,
                        "duplicate",
                        &[],
                        format!("setting id \"{id}\" appears more than once."),
                    );
                }
            }
        }
        for tab in &tab_ids {
            if !used_tabs.contains(tab) {
                self.theme_error(
                    "options.tabs.items",
                    tab,
                    "unused_tab",
                    &[],
                    format!("options tab \"{tab}\" has no settings."),
                );
            }
        }
        for id in known {
            if !seen_settings.contains(id) {
                self.theme_warning(
                    "options.groups",
                    id,
                    "omitted",
                    &[],
                    format!("options layout omits built-in setting \"{id}\"."),
                );
            }
        }
    }

    fn extras(&mut self, extras: &ExtrasStyle) {
        self.tab_bar("extras.tabs", &extras.tabs);
        self.asset("extras.divider.image", extras.divider.image.as_deref());
        self.number("extras.divider.width", extras.divider.width, 0.0, 2000.0);
        self.unit("extras.divider.opacity", extras.divider.opacity);
        self.button(
            "extras.jukebox.transport_style",
            &extras.jukebox.transport_style,
        );
        self.slider("extras.jukebox.progress", &extras.jukebox.progress);
        self.text_style(
            "extras.jukebox.now_playing_style",
            &extras.jukebox.now_playing_style,
        );
        let grid = &extras.achievements.grid;
        if !(1..=8).contains(&grid.columns) {
            self.theme_error(
                "extras.achievements.grid.columns",
                &grid.columns.to_string(),
                "range",
                &[("min", "1"), ("max", "8")],
                "grid columns must be 1..=8.".into(),
            );
        }
        if !(1..=8).contains(&grid.rows) {
            self.theme_error(
                "extras.achievements.grid.rows",
                &grid.rows.to_string(),
                "range",
                &[("min", "1"), ("max", "8")],
                "grid rows must be 1..=8.".into(),
            );
        }
        self.number("extras.achievements.grid.gap_x", grid.gap_x, 0.0, 200.0);
        self.number("extras.achievements.grid.gap_y", grid.gap_y, 0.0, 200.0);
        self.string_limit(
            "extras.achievements.locked_text",
            &extras.achievements.locked_text,
            40,
        );
        self.card("extras.achievements.card", &extras.achievements.card);
        self.text_style(
            "extras.credits.heading_style",
            &extras.credits.heading_style,
        );
        self.text_style("extras.credits.body_style", &extras.credits.body_style);
        self.number(
            "extras.credits.scroll_speed",
            extras.credits.scroll_speed,
            1.0,
            500.0,
        );
    }

    fn tab_bar(&mut self, field: &str, tabs: &TabBarSpec) {
        self.button(&format!("{field}.style"), &tabs.style);
        self.number(&format!("{field}.gap"), tabs.gap, 0.0, 80.0);
        if let Some(p) = tabs.position {
            self.unit(&format!("{field}.position.x"), p.x);
            self.unit(&format!("{field}.position.y"), p.y);
        }
    }

    fn slider(&mut self, field: &str, slider: &SliderStyle) {
        self.color(&format!("{field}.track_color"), Some(&slider.track_color));
        self.color(&format!("{field}.fill_color"), Some(&slider.fill_color));
        self.color(&format!("{field}.knob_color"), Some(&slider.knob_color));
        self.number(
            &format!("{field}.track_height"),
            slider.track_height,
            2.0,
            60.0,
        );
        self.number(&format!("{field}.knob_size"), slider.knob_size, 6.0, 60.0);
        self.asset(
            &format!("{field}.track_image"),
            slider.track_image.as_deref(),
        );
        self.asset(&format!("{field}.fill_image"), slider.fill_image.as_deref());
        self.asset(&format!("{field}.knob_image"), slider.knob_image.as_deref());
        self.asset(
            &format!("{field}.knob_hover_image"),
            slider.knob_hover_image.as_deref(),
        );
        self.asset(
            &format!("{field}.knob_active_image"),
            slider.knob_active_image.as_deref(),
        );
        self.number(&format!("{field}.padding"), slider.padding, 0.0, 200.0);
    }

    fn card(&mut self, field: &str, card: &CardStyle) {
        self.color(&format!("{field}.background"), Some(&card.background));
        self.unit(&format!("{field}.opacity"), card.opacity);
        self.asset(&format!("{field}.image"), card.image.as_deref());
        self.border(&format!("{field}.border"), &card.border);
        self.number(&format!("{field}.padding"), card.padding, 0.0, 200.0);
        self.number(
            &format!("{field}.thumb.width"),
            card.thumb.width,
            20.0,
            1000.0,
        );
        self.number(
            &format!("{field}.thumb.height"),
            card.thumb.height,
            20.0,
            1000.0,
        );
        self.asset(
            &format!("{field}.thumb.frame_image"),
            card.thumb.frame_image.as_deref(),
        );
        self.text_style(&format!("{field}.title_style"), &card.title_style);
        self.text_style(&format!("{field}.preview_style"), &card.preview_style);
        self.text_style(&format!("{field}.time_style"), &card.time_style);
    }

    fn help(&mut self, help: &HelpStyle) {
        self.tab_bar("help.tabs", &help.tabs);
        self.text_style("help.row.key_style", &help.row.key_style);
        self.text_style("help.row.action_style", &help.row.action_style);
        self.number("help.row.gap", help.row.gap, 0.0, 120.0);
        self.color("help.row.rule.color", Some(&help.row.rule.color));
        self.number("help.row.rule.width", help.row.rule.width, 0.0, 20.0);
    }

    fn splash(&mut self, splash: &SplashStyle) {
        self.color("splash.background.color", Some(&splash.background.color));
        self.number("splash.text.size", splash.text.size, 12.0, 240.0);
        self.color("splash.text.color", Some(&splash.text.color));
        self.number(
            "splash.text.line_spacing",
            splash.text.line_spacing,
            0.0,
            100.0,
        );
        self.unit("splash.position.x", splash.position.x);
        self.unit("splash.position.y", splash.position.y);
    }

    fn hotspots(&mut self, h: &HotspotsStyle) {
        self.highlight("hotspots.highlight", &h.highlight);
        self.highlight("hotspots.focus", &h.focus);
        self.asset("hotspots.hover_image", h.hover_image.as_deref());
        self.unit("hotspots.visited.dim", h.visited.dim);
        self.color("hotspots.visited.tint", h.visited.tint.as_deref());
        self.asset("hotspots.visited.mark", h.visited.mark.as_deref());
        self.text_style("hotspots.tooltip.style", &h.tooltip.style);
        self.number(
            "hotspots.tooltip.max_width",
            h.tooltip.max_width,
            40.0,
            2000.0,
        );
        self.color(
            "hotspots.tooltip.background",
            h.tooltip.background.as_deref(),
        );
        self.unit("hotspots.tooltip.opacity", h.tooltip.opacity);
        let elements = [
            TransitionKind::None,
            TransitionKind::Fade,
            TransitionKind::Dissolve,
            TransitionKind::Slide,
            TransitionKind::Zoom,
            TransitionKind::FadeZoom,
        ];
        self.transition(
            "hotspots.appear_transition",
            &h.appear_transition,
            &elements,
            false,
        );
        self.transition(
            "hotspots.hover_transition",
            &h.hover_transition,
            &elements,
            false,
        );
        let full = [
            TransitionKind::None,
            TransitionKind::Fade,
            TransitionKind::Dissolve,
            TransitionKind::Slide,
            TransitionKind::Push,
            TransitionKind::Wipe,
            TransitionKind::Zoom,
        ];
        self.transition("hotspots.view_transition", &h.view_transition, &full, true);
        for (side, arrow) in [
            ("left", &h.nav_arrows.left),
            ("right", &h.nav_arrows.right),
            ("up", &h.nav_arrows.up),
            ("down", &h.nav_arrows.down),
        ] {
            if let Some(a) = arrow {
                let f = format!("hotspots.nav_arrows.{side}");
                self.asset(&format!("{f}.image"), a.image.as_deref());
                self.unit(&format!("{f}.position.x"), a.position.x);
                self.unit(&format!("{f}.position.y"), a.position.y);
                self.number(&format!("{f}.size"), a.size, 16.0, 400.0);
                self.asset(&format!("{f}.hover_image"), a.hover_image.as_deref());
                self.unit(&format!("{f}.opacity"), a.opacity);
                if a.visible != "auto" {
                    self.theme_error(
                        &format!("{f}.visible"),
                        &a.visible,
                        "enum",
                        &[("allowed", "auto")],
                        format!("{f}.visible must be \"auto\"."),
                    );
                }
            }
        }
        let hb = &h.hint_button;
        self.asset("hotspots.hint_button.image", hb.image.as_deref());
        self.asset(
            "hotspots.hint_button.hover_image",
            hb.hover_image.as_deref(),
        );
        self.unit("hotspots.hint_button.position.x", hb.position.x);
        self.unit("hotspots.hint_button.position.y", hb.position.y);
        self.number("hotspots.hint_button.size", hb.size, 16.0, 400.0);
        self.unit("hotspots.hint_button.opacity", hb.opacity);
        self.button("hotspots.hint_button.style", &hb.style);
        if let Some(s) = &hb.hover {
            self.button("hotspots.hint_button.hover", s);
        }
        if let Some(s) = &hb.disabled {
            self.button("hotspots.hint_button.disabled", s);
        }
        self.string_limit("hotspots.hint_button.fallback", &hb.fallback, 8);
        self.number("hotspots.hint_seconds", h.hint_seconds, 1.0, 10.0);
        self.number(
            "hotspots.hint_cooldown_seconds",
            h.hint_cooldown_seconds,
            0.0,
            30.0,
        );
        self.text_style("hotspots.progress.style", &h.progress.style);
        self.string_limit("hotspots.progress.format", &h.progress.format, 80);
        self.unit("hotspots.progress.position.x", h.progress.position.x);
        self.unit("hotspots.progress.position.y", h.progress.position.y);
        self.color(
            "hotspots.progress.background",
            h.progress.background.as_deref(),
        );
        self.unit("hotspots.progress.opacity", h.progress.opacity);
        self.color("hotspots.outline.color", Some(&h.outline.color));
        self.number("hotspots.outline.width", h.outline.width, 0.0, 8.0);
        self.unit("hotspots.outline.opacity", h.outline.opacity);
        self.color("hotspots.outline.fill", h.outline.fill.as_deref());
    }

    fn highlight(&mut self, field: &str, h: &HotspotHighlight) {
        self.color(&format!("{field}.fill"), h.fill.as_deref());
        self.color(&format!("{field}.outline"), h.outline.as_deref());
        self.color(&format!("{field}.glow"), h.glow.as_deref());
        self.asset(&format!("{field}.image"), h.image.as_deref());
        self.unit(&format!("{field}.opacity"), h.opacity);
    }

    fn captions(&mut self, captions: &CaptionsStyle) {
        for (id, c) in &captions.styles {
            let f = format!("captions.styles.{id}");
            self.number(&format!("{f}.size"), c.size, 12.0, 240.0);
            self.color(&format!("{f}.color"), Some(&c.color));
            self.number(
                &format!("{f}.letter_spacing"),
                c.letter_spacing,
                -20.0,
                80.0,
            );
            self.number(&format!("{f}.line_spacing"), c.line_spacing, 0.0, 200.0);
            self.unit(&format!("{f}.position.x"), c.position.x);
            self.unit(&format!("{f}.position.y"), c.position.y);
            self.number(&format!("{f}.max_width"), c.max_width, 0.05, 1.0);
            self.number(&format!("{f}.max_height"), c.max_height, 0.05, 1.0);
            if let Some(o) = &c.outline {
                self.color(&format!("{f}.outline.color"), Some(&o.color));
                self.number(&format!("{f}.outline.width"), o.width, 0.0, 20.0);
            }
            if let Some(s) = &c.shadow {
                self.color(&format!("{f}.shadow.color"), Some(&s.color));
                self.number(&format!("{f}.shadow.blur"), s.blur, 0.0, 40.0);
            }
            if let Some(frame) = &c.frame {
                let ff = format!("{f}.frame");
                self.asset(&format!("{ff}.image"), frame.image.as_deref());
                self.unit(&format!("{ff}.opacity"), frame.opacity);
                self.color(&format!("{ff}.color"), frame.color.as_deref());
                for (n, v) in [
                    ("left", frame.padding.left),
                    ("top", frame.padding.top),
                    ("right", frame.padding.right),
                    ("bottom", frame.padding.bottom),
                ] {
                    self.number(&format!("{ff}.padding.{n}"), v, 0.0, 500.0);
                }
            }
        }
    }

    fn inserts(&mut self, inserts: &InsertsStyle) {
        for (id, style) in &inserts.styles {
            let f = format!("inserts.styles.{id}");
            self.asset(&format!("{f}.frame"), style.frame.as_deref());
            self.border(&format!("{f}.border"), &style.border);
            self.color(&format!("{f}.background"), style.background.as_deref());
            for (n, v) in [
                ("left", style.padding.left),
                ("top", style.padding.top),
                ("right", style.padding.right),
                ("bottom", style.padding.bottom),
            ] {
                self.number(&format!("{f}.padding.{n}"), v, 0.0, 500.0);
            }
            self.unit(&format!("{f}.opacity"), style.opacity);
            if let Some(s) = &style.shadow {
                self.color(&format!("{f}.shadow.color"), Some(&s.color));
                self.number(&format!("{f}.shadow.blur"), s.blur, 0.0, 40.0);
            }
        }
    }

    fn strings(&mut self, strings: &Strings) {
        let fields: Vec<(&str, &String)> = vec![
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
            ("quick.back", &strings.quick.back),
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
            ("headings.asset_credits", &strings.headings.asset_credits),
            ("headings.other_licences", &strings.headings.other_licences),
            ("settings.text_speed", &strings.settings.text_speed),
            ("settings.instant", &strings.settings.instant),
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
            ("toasts.fullscreen", &strings.toasts.fullscreen),
            ("toasts.windowed", &strings.toasts.windowed),
            ("toasts.saved_slot", &strings.toasts.saved_slot),
            ("toasts.empty_slot", &strings.toasts.empty_slot),
            ("toasts.achievement", &strings.toasts.achievement),
            ("toasts.screenshot_saved", &strings.toasts.screenshot_saved),
            (
                "toasts.screenshot_downloaded",
                &strings.toasts.screenshot_downloaded,
            ),
            (
                "toasts.screenshot_failed",
                &strings.toasts.screenshot_failed,
            ),
            ("title.subtitle", &strings.title.subtitle),
            ("hints.backlog", &strings.hints.backlog),
            ("hints.save", &strings.hints.save),
            ("hints.load", &strings.hints.load),
            ("hints.settings", &strings.hints.settings),
            ("hints.end", &strings.hints.end),
            ("hints.choice", &strings.hints.choice),
            ("menu.extras", &strings.menu.extras),
            ("menu.help", &strings.menu.help),
            ("menu.credits", &strings.menu.credits),
            ("menu.achievements", &strings.menu.achievements),
            ("menu.jukebox", &strings.menu.jukebox),
            (
                "menu.jukebox_now_playing",
                &strings.menu.jukebox_now_playing,
            ),
            ("menu.jukebox_play", &strings.menu.jukebox_play),
            ("menu.jukebox_stop", &strings.menu.jukebox_stop),
            ("menu.jukebox_prev", &strings.menu.jukebox_prev),
            ("menu.jukebox_next", &strings.menu.jukebox_next),
            ("menu.jukebox_loop", &strings.menu.jukebox_loop),
            ("quick.show_hotspots", &strings.quick.show_hotspots),
            ("quick.hint", &strings.quick.hint),
            ("quick.menu", &strings.quick.menu),
            ("quick.back_tooltip", &strings.quick.back_tooltip),
            ("quick.backlog_tooltip", &strings.quick.backlog_tooltip),
            ("quick.skip_tooltip", &strings.quick.skip_tooltip),
            ("quick.auto_tooltip", &strings.quick.auto_tooltip),
            ("quick.save_tooltip", &strings.quick.save_tooltip),
            ("quick.load_tooltip", &strings.quick.load_tooltip),
            ("quick.quicksave_tooltip", &strings.quick.quicksave_tooltip),
            ("quick.quickload_tooltip", &strings.quick.quickload_tooltip),
            ("quick.settings_tooltip", &strings.quick.settings_tooltip),
            (
                "quick.show_hotspots_tooltip",
                &strings.quick.show_hotspots_tooltip,
            ),
            ("quick.hint_tooltip", &strings.quick.hint_tooltip),
            ("settings.fullscreen", &strings.settings.fullscreen),
            (
                "settings.fullscreen_web_hint",
                &strings.settings.fullscreen_web_hint,
            ),
            (
                "settings.skip_after_choices",
                &strings.settings.skip_after_choices,
            ),
            ("settings.reduce_motion", &strings.settings.reduce_motion),
            ("settings.text_scale", &strings.settings.text_scale),
            ("settings.typeface", &strings.settings.typeface),
            ("settings.master_volume", &strings.settings.master_volume),
            ("settings.voice_volume", &strings.settings.voice_volume),
            ("settings.mute_all", &strings.settings.mute_all),
            ("settings.options_toggle", &strings.settings.options_toggle),
            ("settings.options_text", &strings.settings.options_text),
            ("settings.options_volume", &strings.settings.options_volume),
            ("settings.group_display", &strings.settings.group_display),
            ("settings.group_text", &strings.settings.group_text),
            (
                "settings.group_accessibility",
                &strings.settings.group_accessibility,
            ),
            ("settings.group_volume", &strings.settings.group_volume),
            (
                "settings.group_effects_voice",
                &strings.settings.group_effects_voice,
            ),
        ];
        for (field, value) in fields {
            self.string_limit(&format!("strings.{field}"), value, 200);
        }
        if !strings.toasts.achievement.contains("{title}") {
            self.theme_error(
                "strings.toasts.achievement",
                &strings.toasts.achievement,
                "placeholder",
                &[("placeholder", "{title}")],
                "toasts.achievement must contain the {title} placeholder.".into(),
            );
        }
        if !strings.toasts.screenshot_failed.contains("{error}") {
            self.theme_error(
                "strings.toasts.screenshot_failed",
                &strings.toasts.screenshot_failed,
                "placeholder",
                &[("placeholder", "{error}")],
                "toasts.screenshot_failed must contain the {error} placeholder.".into(),
            );
        }
    }

    fn string_limit(&mut self, field: &str, value: &str, max: usize) {
        let length = value.chars().count();
        let length_text = length.to_string();
        let max_text = max.to_string();
        if length > max {
            self.theme_error(
                field,
                value,
                "too_long",
                &[("max", &max_text), ("length", &length_text)],
                format!("{field} must be at most {max} characters."),
            );
        }
        if value.chars().any(char::is_control) {
            self.theme_error(
                field,
                value,
                "control_chars",
                &[],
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
            "{\"theme_version\": 4}\n"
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
            ..FontSpec::default()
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
        assert!(json.starts_with("{\n  \"theme_version\": 4,"), "{json}");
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
        assert_eq!(theme.theme_version, 4);
        // v1 themes still load and are saved as the current version.
        let old = Theme::from_json(r#"{"theme_version":1,"screen":{"base_width":1600}}"#).unwrap();
        assert_eq!(old.screen.base_width, 1600);
        assert_eq!(old.theme_version, 4);
        let text = old.to_json().unwrap();
        assert!(text.starts_with("{\n  \"theme_version\": 4,"), "{text}");
        assert_eq!(theme.screen.base_width, 1920);
    }
    #[test]
    fn v2_scene_fade_migrates_scene_and_background_phase_in() {
        let theme = Theme::from_json(
            r##"{"theme_version":2,"transitions":{"scene_fade_ms":500,"color":"#112233"}}"##,
        )
        .unwrap();
        assert_eq!(theme.theme_version, 4);
        for t in [&theme.transitions.scene, &theme.transitions.background] {
            assert_eq!(t.kind, TransitionKind::Fade);
            assert_eq!(t.duration_ms, 500.0);
            assert_eq!(t.easing, Easing::Linear);
            assert_eq!(t.color.as_deref(), Some("#112233"));
            assert_eq!(t.phase, Some(TransitionPhase::In));
            assert!(t.skippable);
        }
        let json = theme.to_json().unwrap();
        assert!(!json.contains("scene_fade_ms"), "{json}");
        let again = Theme::from_json(&json).unwrap();
        assert_eq!(theme, again);
        assert_eq!(json, again.to_json().unwrap());
        // All other categories stay at default kind none.
        assert_eq!(theme.transitions.show.kind, TransitionKind::None);
    }

    #[test]
    fn v3_full_round_trip_and_unknown_keys_rejected() {
        let input = r##"{
          "theme_version": 3,
          "fonts": {"dialogue": {"path":"assets/fonts/a.ttf","license":"assets/fonts/OFL.txt",
            "bold":{"path":"assets/fonts/b.ttf","license":"assets/fonts/OFL.txt"}},
            "player_choices":[{"id":"default","label":"Default","path":null,"license":null,"roles":["dialogue","name"]}]},
          "dialogue": {"mode":"adv","adv":{"quote_open":"\"","continue_indicator":{"pulse":true}}},
          "title": {"logo_reflection":{"enabled":true,"opacity":0.3},
            "version_label":{"show":true},"decorations":[{"image":"assets/images/orn.png","width":100}]},
          "menus": {"chrome":{"backdrop":{"game_frame_blur":2,"game_frame_dim":0.4}}},
          "choices": {"button":{"variant":"text","underline":{"width":3}}},
          "quick_bar": {"mode":"drawer","drawer":{"width":260,"open_ms":200}},
          "save_slots": {"thumbnail":"small","layout":"grid","columns":2,"rows":3,
            "pages":{"enabled":true,"manual_pages":5}},
          "transitions": {"scene":{"kind":"fade","duration_ms":300,"easing":"linear","phase":"in"},
            "show":{"kind":"slide","direction":"down","duration_ms":200}},
          "hotspots": {"dialogue":"keep","hint_seconds":4,"examine_camera_return_transition":"slide",
            "nav_arrows":{"right":{"position":{"x":0.9,"y":0.5}}}},
          "captions": {"styles":{"default":{"size":40,"frame":{"image":"assets/images/cf.png","mode":"fit","color":"#000000"}}}},
          "inserts": {"styles":{"plain":{"background":null,"border":{"width":0},"shadow":null}}},
          "options": {"tabs":{"items":[{"id":"g","label_key":"options.tab.toggle"}]},
            "groups":[{"id":"g","tab":"g","title_key":"options.group.display","column":0,
              "items":["display.fullscreen","skip.unread","skip.after_choices","accessibility.reduce_motion","accessibility.text_scale","text.typeface","text.speed","text.auto_advance","text.auto_delay","volume.master","volume.music","volume.sound","volume.voice","volume.mute_all"]}]},
          "extras": {"tabs":{"orientation":"vertical"},"achievements":{"grid":{"columns":3,"rows":2}}},
          "help": {"row":{"gap":16}},
          "splash": {"text":{"size":24},"position":{"x":0.4,"y":0.6}}
        }"##;
        let theme = Theme::from_json(input).unwrap();
        let json = theme.to_json().unwrap();
        assert_eq!(json, Theme::from_json(&json).unwrap().to_json().unwrap());
        assert_eq!(theme.dialogue.mode, DialogueMode::Adv);
        assert_eq!(theme.quick_bar.mode, QuickMode::Drawer);
        assert_eq!(theme.save_slots.pages.manual_pages, 5);
        assert_eq!(theme.transitions.show.kind, TransitionKind::Slide);
        assert_eq!(theme.options.unwrap().groups.len(), 1);
        assert!(Theme::from_json(r#"{"theme_version":3,"options":{"bogus":1}}"#).is_err());
    }

    #[test]
    fn v2_without_fade_migrates_to_none_and_options_absent_is_allowed() {
        let theme = Theme::from_json(r##"{"theme_version":2,"save_slots":{"thumbnail":"large"}}"##)
            .unwrap();
        assert_eq!(theme.transitions.scene.kind, TransitionKind::None);
        assert_eq!(theme.transitions.background.kind, TransitionKind::None);
        assert!(theme.options.is_none());
        let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
        assert!(!validate(&theme, &assets)
            .iter()
            .any(|i| i.field.starts_with("options")));
    }

    #[test]
    fn options_and_save_slot_rules_are_validated() {
        let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
        let mut theme = Theme {
            options: Some(OptionsLayout {
                tabs: OptionsTabBarSpec {
                    items: vec![
                        TabItem {
                            id: "one".into(),
                            label_key: "x".into(),
                        },
                        TabItem {
                            id: "one".into(),
                            label_key: "x".into(),
                        },
                        TabItem {
                            id: "empty".into(),
                            label_key: "x".into(),
                        },
                    ],
                    ..OptionsTabBarSpec::default()
                },
                groups: vec![OptionGroup {
                    id: "g".into(),
                    tab: "one".into(),
                    title_key: "x".into(),
                    column: 0,
                    items: vec![
                        "display.fullscreen".into(),
                        "display.fullscreen".into(),
                        "bogus.id".into(),
                    ],
                }],
            }),
            ..Theme::default()
        };
        theme.save_slots.thumbnail = Thumbnail::Large;
        theme.save_slots.pages.enabled = true;
        theme.save_slots.pages.manual_pages = 10;
        theme.save_slots.columns = 2;
        theme.save_slots.rows = 3;
        let issues = validate(&theme, &assets);
        let has = |needle: &str| {
            issues
                .iter()
                .any(|i| i.field.contains(needle) || i.message.contains(needle))
        };
        assert!(has("duplicate options tab id"));
        assert!(has("has no settings"));
        assert!(!has("duplicate options group id"), "only one group");
        assert!(has("appears more than once"));
        assert!(has("unknown setting id"));
        assert!(has("omits built-in setting"));
        assert!(issues
            .iter()
            .any(|i| i.field == "save_slots.pages.manual_pages" && i.severity == Severity::Error));
    }

    #[test]
    fn valid_options_and_models_pass_and_hotspot_actions_unique() {
        let assets = AssetIndex::from_paths([
            "assets/images/orn.png",
            "assets/fonts/a.ttf",
            "assets/fonts/OFL.txt",
        ]);
        let mut theme = Theme {
            options: Some(OptionsLayout {
                tabs: OptionsTabBarSpec {
                    items: vec![TabItem {
                        id: "toggle".into(),
                        label_key: "x".into(),
                    }],
                    ..OptionsTabBarSpec::default()
                },
                groups: vec![OptionGroup {
                    id: "all".into(),
                    tab: "toggle".into(),
                    title_key: "x".into(),
                    column: 0,
                    items: [
                        "display.fullscreen",
                        "skip.unread",
                        "skip.after_choices",
                        "accessibility.reduce_motion",
                        "accessibility.text_scale",
                        "text.typeface",
                        "text.speed",
                        "text.auto_advance",
                        "text.auto_delay",
                        "volume.master",
                        "volume.music",
                        "volume.sound",
                        "volume.voice",
                        "volume.mute_all",
                    ]
                    .into_iter()
                    .map(String::from)
                    .collect(),
                }],
            }),
            ..Theme::default()
        };
        theme.title.decorations.push(Decoration {
            image: Some("assets/images/orn.png".into()),
            width: 100.0,
            ..Decoration::default()
        });
        theme.quick_bar.buttons.push(QuickButton {
            action: QuickAction::Hint,
            label: None,
            show: true,
        });
        theme.quick_bar.mode = QuickMode::Drawer;
        let issues = validate(&theme, &assets);
        assert!(
            !issues.iter().any(|i| i.severity == Severity::Error),
            "{issues:?}"
        );
    }
    #[test]
    fn v2_repository_theme_fixtures_migrate_to_identical_canonical_v3() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let fixtures = [
            (
                "../examples/demo/theme.json",
                "fixtures/demo-theme-v2-canonical.json",
            ),
            (
                "../examples/last-sunbeam/theme.json",
                "fixtures/last-sunbeam-theme-v2-canonical.json",
            ),
            (
                "../vn-core-wasm/fixtures/broken-project/theme.json",
                "fixtures/broken-project-theme-v2-canonical.json",
            ),
        ];
        for (input_rel, canonical_v2) in fixtures {
            let input = std::fs::read_to_string(root.join(input_rel)).unwrap();
            assert!(
                !input.contains("scene_fade_ms"),
                "{input_rel}: update expected transitions"
            );
            let theme = Theme::from_json(&input).unwrap();
            assert_eq!(theme.theme_version, 4, "{input_rel}");
            let out = theme.to_json().unwrap();
            let v2 = std::fs::read_to_string(root.join("tests").join(canonical_v2)).unwrap();
            let expected = v2.replacen("\"theme_version\": 2", "\"theme_version\": 4", 1);
            assert_eq!(
                out, expected,
                "{input_rel}: canonical v4 must equal canonical v2 apart from version"
            );
        }
    }

    #[test]
    #[allow(clippy::type_complexity)]
    fn v3_validation_rules_table() {
        let assets = AssetIndex::from_paths([
            "assets/images/orn.png",
            "assets/fonts/a.ttf",
            "assets/fonts/OFL.txt",
        ]);
        let base = Theme::default();
        let cases: Vec<(&str, Box<dyn Fn(&mut Theme)>, &str, Severity)> = vec![
            (
                "push in show",
                Box::new(|t| {
                    t.transitions.show = Transition {
                        kind: TransitionKind::Push,
                        ..Transition::default()
                    }
                }),
                "transitions.show",
                Severity::Error,
            ),
            (
                "bad direction",
                Box::new(|t| {
                    t.transitions.show = Transition {
                        kind: TransitionKind::Slide,
                        direction: Some(TransitionDirection::In),
                        ..Transition::default()
                    }
                }),
                "transitions.show.direction",
                Severity::Error,
            ),
            (
                "phase on element",
                Box::new(|t| {
                    t.transitions.show = Transition {
                        kind: TransitionKind::Fade,
                        phase: Some(TransitionPhase::In),
                        ..Transition::default()
                    }
                }),
                "transitions.show.phase",
                Severity::Error,
            ),
            (
                "duration > 5000",
                Box::new(|t| t.transitions.scene.duration_ms = 6000.0),
                "transitions.scene.duration_ms",
                Severity::Error,
            ),
            (
                "scale out of range",
                Box::new(|t| {
                    t.transitions.scene = Transition {
                        kind: TransitionKind::Zoom,
                        scale_from: Some(5.0),
                        ..Transition::default()
                    }
                }),
                "transitions.scene.scale_from",
                Severity::Error,
            ),
            (
                "duplicate quick action",
                Box::new(|t| {
                    t.quick_bar.buttons.push(QuickButton {
                        action: QuickAction::Hint,
                        label: None,
                        show: true,
                    });
                    t.quick_bar.buttons.push(QuickButton {
                        action: QuickAction::Hint,
                        label: None,
                        show: true,
                    });
                }),
                "quick_bar.buttons",
                Severity::Error,
            ),
            (
                "player choices > 3",
                Box::new(|t| t.fonts.player_choices = vec![PlayerFontChoice::default(); 4]),
                "fonts.player_choices",
                Severity::Error,
            ),
            (
                "face missing licence",
                Box::new(|t| {
                    t.fonts.dialogue = Some(FontSpec {
                        path: "assets/fonts/a.ttf".into(),
                        license: "assets/fonts/OFL.txt".into(),
                        bold: Some(FontFace {
                            path: "assets/fonts/a.ttf".into(),
                            license: String::new(),
                        }),
                        ..FontSpec::default()
                    })
                }),
                "fonts.dialogue.bold.license",
                Severity::Error,
            ),
            (
                "face bad path",
                Box::new(|t| {
                    t.fonts.dialogue = Some(FontSpec {
                        path: "assets/fonts/a.ttf".into(),
                        license: "assets/fonts/OFL.txt".into(),
                        italic: Some(FontFace {
                            path: "assets/images/orn.png".into(),
                            license: "assets/fonts/OFL.txt".into(),
                        }),
                        ..FontSpec::default()
                    })
                }),
                "fonts.dialogue.italic.path",
                Severity::Error,
            ),
            (
                "hint seconds",
                Box::new(|t| t.hotspots.hint_seconds = 11.0),
                "hotspots.hint_seconds",
                Severity::Error,
            ),
            (
                "hint cooldown",
                Box::new(|t| t.hotspots.hint_cooldown_seconds = 31.0),
                "hotspots.hint_cooldown_seconds",
                Severity::Error,
            ),
            (
                "nav arrow missing asset",
                Box::new(|t| {
                    t.hotspots.nav_arrows.left = Some(HotspotNavArrow {
                        image: Some("assets/images/missing.png".into()),
                        ..HotspotNavArrow::default()
                    })
                }),
                "hotspots.nav_arrows.left.image",
                Severity::Error,
            ),
            (
                "hint button missing asset",
                Box::new(|t| {
                    t.hotspots.hint_button.image = Some("assets/images/missing.png".into())
                }),
                "hotspots.hint_button.image",
                Severity::Error,
            ),
            (
                "outline width",
                Box::new(|t| t.hotspots.outline.width = 9.0),
                "hotspots.outline.width",
                Severity::Error,
            ),
            (
                "caption size",
                Box::new(|t| {
                    t.captions.styles.insert(
                        "c".into(),
                        CaptionStyle {
                            size: 300.0,
                            ..CaptionStyle::default()
                        },
                    );
                }),
                "captions.styles.c.size",
                Severity::Error,
            ),
            (
                "caption frame opacity",
                Box::new(|t| {
                    t.captions.styles.insert(
                        "c".into(),
                        CaptionStyle {
                            frame: Some(CaptionFrame {
                                opacity: 2.0,
                                ..CaptionFrame::default()
                            }),
                            ..CaptionStyle::default()
                        },
                    );
                }),
                "captions.styles.c.frame.opacity",
                Severity::Error,
            ),
            (
                "caption frame missing image",
                Box::new(|t| {
                    t.captions.styles.insert(
                        "c".into(),
                        CaptionStyle {
                            frame: Some(CaptionFrame {
                                image: Some("assets/images/missing.png".into()),
                                ..CaptionFrame::default()
                            }),
                            ..CaptionStyle::default()
                        },
                    );
                }),
                "captions.styles.c.frame.image",
                Severity::Error,
            ),
            (
                "insert bad frame",
                Box::new(|t| {
                    t.inserts.styles.insert(
                        "x".into(),
                        InsertStyle {
                            frame: Some("assets/images/missing.png".into()),
                            opacity: 2.0,
                            ..InsertStyle::default()
                        },
                    );
                }),
                "inserts.styles.x",
                Severity::Error,
            ),
        ];
        for (name, mutate, field, severity) in cases {
            let mut theme = base.clone();
            mutate(&mut theme);
            let issues = validate(&theme, &assets);
            assert!(
                issues
                    .iter()
                    .any(|i| i.field.starts_with(field) && i.severity == severity),
                "{name}: expected {severity:?} at {field}, got {issues:?}"
            );
        }
        // options: unknown tab error and missing built-in id warning.
        let mut t = base.clone();
        t.options = Some(OptionsLayout {
            tabs: OptionsTabBarSpec {
                items: vec![TabItem {
                    id: "one".into(),
                    label_key: "x".into(),
                }],
                ..OptionsTabBarSpec::default()
            },
            groups: vec![OptionGroup {
                id: "g".into(),
                tab: "nope".into(),
                title_key: "x".into(),
                column: 0,
                items: vec!["text.speed".into()],
            }],
        });
        let issues = validate(&t, &assets);
        assert!(
            issues
                .iter()
                .any(|i| i.field == "options.groups[0].tab" && i.severity == Severity::Error),
            "{issues:?}"
        );
        assert!(
            issues
                .iter()
                .any(|i| i.field == "options.groups" && i.severity == Severity::Warning),
            "{issues:?}"
        );
        // quota warning and large thumbnail >16 manual slots error.
        let mut t = base.clone();
        t.save_slots.thumbnail = Thumbnail::Large;
        t.save_slots.pages.enabled = true;
        t.save_slots.rows = 6;
        t.save_slots.columns = 3;
        t.save_slots.pages.manual_pages = 10;
        let issues = validate(&t, &assets);
        assert!(
            issues.iter().any(
                |i| i.field == "save_slots.pages.manual_pages" && i.severity == Severity::Error
            ),
            "{issues:?}"
        );
        let mut t = base.clone();
        t.save_slots.thumbnail = Thumbnail::Small;
        t.save_slots.pages.enabled = true;
        t.save_slots.rows = 6;
        t.save_slots.columns = 3;
        t.save_slots.pages.manual_pages = 10;
        let issues = validate(&t, &assets);
        assert!(
            issues
                .iter()
                .any(|i| i.message.contains("4 MB") && i.severity == Severity::Warning),
            "{issues:?}"
        );
        // built-in insert styles exist and partial override keeps them.
        let t = Theme::from_json(r#"{"theme_version":3,"inserts":{"styles":{"default":{"opacity":0.5},"custom":{"opacity":0.7}}}}"#).unwrap();
        assert_eq!(t.inserts.styles["default"].opacity, 0.5);
        assert!(t.inserts.styles.contains_key("plain"));
        assert_eq!(t.inserts.styles["custom"].opacity, 0.7);
        assert_eq!(t.inserts.styles["plain"].border.width, 0.0);
    }

    #[test]
    fn parse_error_becomes_theme_value_issue() {
        let issue = parse_error_issue("unknown variant `left`");
        assert_eq!(issue.field, "theme");
        assert!(issue.message.contains("unknown variant `left`"));
        assert!(matches!(issue.severity, crate::validate::Severity::Error));
        assert_eq!(serde_json::to_value(&issue).unwrap()["kind"], "theme_value");
    }

    #[test]
    fn decoration_anchor_names_match_editor_fixture() {
        let names: Vec<String> = [
            DecorationAnchor::TopLeft,
            DecorationAnchor::TopCenter,
            DecorationAnchor::TopRight,
            DecorationAnchor::CenterLeft,
            DecorationAnchor::Center,
            DecorationAnchor::CenterRight,
            DecorationAnchor::BottomLeft,
            DecorationAnchor::BottomCenter,
            DecorationAnchor::BottomRight,
        ]
        .into_iter()
        .map(|a| {
            serde_json::to_value(a)
                .unwrap()
                .as_str()
                .unwrap()
                .to_string()
        })
        .collect();
        let fixture: Vec<String> = serde_json::from_str(include_str!(
            "../../vn-editor/ui/src/theme/decoration-anchors.json"
        ))
        .unwrap();
        assert_eq!(names, fixture);
    }
    #[test]
    fn theme_asset_paths_lists_every_file_the_theme_names() {
        let theme = Theme::from_json(PROBE_THEME_JSON).unwrap();
        assert_eq!(
            theme_asset_paths(&theme),
            vec![
                "assets/probe.ogg".to_string(),
                "assets/probe.png".to_string()
            ]
        );
        assert!(theme_asset_paths(&Theme::default()).is_empty());
    }

    #[test]
    fn editor_theme_path_fixture_matches_core() {
        let expected = validated_asset_color_paths();
        let fixture: ThemeFieldPaths = serde_json::from_str(include_str!(
            "../../vn-editor/ui/src/theme/theme-paths.json"
        ))
        .unwrap();
        assert_eq!(expected, fixture);
    }

    #[test]
    fn unchecked_theme_fields_report_range_and_length_issues() {
        let assets = AssetIndex::default();
        let mut theme = Theme {
            options: Some(OptionsLayout::default()),
            ..Theme::default()
        };
        theme.options.as_mut().unwrap().tabs.position = Some(Point { x: 1.5, y: -0.1 });
        for (side, arrow) in [
            ("left", &mut theme.hotspots.nav_arrows.left),
            ("right", &mut theme.hotspots.nav_arrows.right),
            ("up", &mut theme.hotspots.nav_arrows.up),
            ("down", &mut theme.hotspots.nav_arrows.down),
        ] {
            *arrow = Some(HotspotNavArrow {
                opacity: 1.5,
                ..Default::default()
            });
            let _ = side;
        }
        theme.strings.quick.back = "x".repeat(201);
        theme.strings.toasts.fullscreen = "x".repeat(201);
        theme.strings.toasts.windowed = "x".repeat(201);
        let issues = validate(&theme, &assets);
        let find = |field: &str, reason: &str| {
            issues
                .iter()
                .find(|i| {
                    i.field == field && i.params.get("reason").map(String::as_str) == Some(reason)
                })
                .unwrap_or_else(|| panic!("missing {field} {reason} in {issues:#?}"))
        };
        for field in ["options.tabs.position.x", "options.tabs.position.y"] {
            let issue = find(field, "range");
            assert_eq!(issue.code(), "theme_value.range");
            assert_eq!(issue.params.get("min").unwrap(), "0");
            assert_eq!(issue.params.get("max").unwrap(), "1");
        }
        assert_eq!(
            find("options.tabs.position.x", "range")
                .params
                .get("value")
                .unwrap(),
            "1.5"
        );
        for side in ["left", "right", "up", "down"] {
            let field = format!("hotspots.nav_arrows.{side}.opacity");
            let issue = find(&field, "range");
            assert_eq!(issue.code(), "theme_value.range");
            assert_eq!(issue.params.get("min").unwrap(), "0");
            assert_eq!(issue.params.get("max").unwrap(), "1");
            assert_eq!(issue.params.get("value").unwrap(), "1.5");
        }
        for field in [
            "strings.quick.back",
            "strings.toasts.fullscreen",
            "strings.toasts.windowed",
        ] {
            let issue = find(field, "too_long");
            assert_eq!(issue.code(), "theme_value.too_long");
            assert_eq!(issue.params.get("max").unwrap(), "200");
            assert_eq!(issue.params.get("length").unwrap(), "201");
        }
    }

    #[test]
    fn theme_value_issues_carry_reason_value_and_data() {
        let assets = AssetIndex::default();
        let mut theme = Theme::default();
        theme.screen.base_width = 100;
        theme.screen.base_height = 100;
        theme.dialogue.r#box.color = "red".into();
        theme.strings.menu.load = "x".repeat(201);
        theme.fonts.player_choices = vec![PlayerFontChoice::default(); 4];
        theme.menus.slider.knob_size = 1.0;
        theme.transitions.scene.wait = true;
        let issues = validate(&theme, &assets);
        let find = |field: &str, reason: &str| {
            issues
                .iter()
                .find(|i| {
                    i.field == field && i.params.get("reason").map(String::as_str) == Some(reason)
                })
                .unwrap_or_else(|| panic!("missing {field} {reason} in {issues:#?}"))
        };
        let range = find("screen.base_width", "range");
        assert_eq!(range.params.get("value").unwrap(), "100");
        assert_eq!(range.params.get("min").unwrap(), "640");
        assert_eq!(range.params.get("max").unwrap(), "3840");
        let aspect = find("screen.base_width", "aspect");
        assert_eq!(aspect.severity, Severity::Warning);
        assert_eq!(aspect.params.get("allowed").unwrap(), "16:9, 4:3");
        assert_eq!(aspect.params.get("value").unwrap(), "100×100");
        let color = find("dialogue.box.color", "color");
        assert_eq!(color.params.get("value").unwrap(), "red");
        assert!(color.params.contains_key("allowed"));
        let too_long = find("strings.menu.load", "too_long");
        assert_eq!(too_long.params.get("max").unwrap(), "200");
        assert_eq!(too_long.params.get("length").unwrap(), "201");
        let count = find("fonts.player_choices", "count");
        assert_eq!(count.params.get("value").unwrap(), "4");
        assert_eq!(count.params.get("max").unwrap(), "3");
        let min = find("menus.slider.knob_size", "min");
        assert_eq!(min.params.get("min").unwrap(), "8");
        let wait = find("transitions.scene.wait", "not_allowed");
        assert_eq!(wait.params.get("value").unwrap(), "true");
        assert_eq!(wait.params.get("allowed").unwrap(), "false");
        for issue in issues.iter().filter(|i| i.kind == IssueKind::ThemeValue) {
            assert!(issue.params.contains_key("field"), "{issue:?}");
            assert!(issue.params.contains_key("value"), "{issue:?}");
            assert!(issue.params.contains_key("reason"), "{issue:?}");
        }
    }

    #[test]
    fn theme_value_enum_and_parse_reasons_are_structured() {
        let assets = AssetIndex::default();
        let mut theme = Theme {
            options: Some(OptionsLayout::default()),
            ..Theme::default()
        };
        theme.options.as_mut().unwrap().groups.push(OptionGroup {
            id: "g".into(),
            tab: "toggle".into(),
            title_key: "options.group.display".into(),
            column: 0,
            items: vec!["bogus.setting".into()],
        });
        theme.options.as_mut().unwrap().tabs.items.push(TabItem {
            id: "unused".into(),
            label_key: "".into(),
        });
        let issues = validate(&theme, &assets);
        let enum_issue = issues
            .iter()
            .find(|i| {
                i.field == "options.groups[0].items"
                    && i.params.get("reason").map(String::as_str) == Some("enum")
            })
            .unwrap();
        assert_eq!(enum_issue.params.get("value").unwrap(), "bogus.setting");
        assert!(enum_issue
            .params
            .get("allowed")
            .unwrap()
            .contains("display.fullscreen"));
        let unused = issues
            .iter()
            .find(|i| {
                i.params.get("reason").map(String::as_str) == Some("unused_tab")
                    && i.params.get("value").map(String::as_str) == Some("unused")
            })
            .unwrap();
        assert_eq!(unused.params.get("value").unwrap(), "unused");
        let omitted = issues
            .iter()
            .find(|i| i.params.get("reason").map(String::as_str) == Some("omitted"))
            .unwrap();
        assert!(omitted.params.contains_key("value"));

        for text in [
            "unknown variant `left`, expected one of `horizontal`, `vertical`",
            "unknown variant `left`, expected `horizontal` or `vertical`",
        ] {
            let issue = parse_error_issue(text);
            assert_eq!(issue.params.get("reason").unwrap(), "enum");
            assert_eq!(issue.params.get("value").unwrap(), "left");
            assert_eq!(issue.params.get("allowed").unwrap(), "horizontal, vertical");
        }
        let parse = parse_error_issue("theme.json: expected value at line 1 column 2");
        assert_eq!(parse.params.get("reason").unwrap(), "parse");
        assert_eq!(
            parse.params.get("detail").unwrap(),
            "expected value at line 1 column 2"
        );
    }
}
