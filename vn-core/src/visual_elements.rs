//! Stable registry of visual elements selectable in the editor preview.
//!
//! The ids, owned theme/screens paths, curated popover subset, move/resize
//! fields and geometry key live here in one table shared by the
//! player query, the editor and tests. This module is pure metadata: it does
//! not add theme fields or a format version.
//!
//! Tab-bar `position` (`options.tabs.position`, `help.tabs.position`,
//! `extras.tabs.position`) is a `{x, y}` fraction of the screen content area
//! (`0..1`), not theme units; it is exposed as an available move field when set.
//! `screens_paths` use the editor's `screens.json` field paths (`splash[i].text`,
//! `jukebox.tracks[i]`, `achievements[i]`, ...), with ids resolved to indices;
//! collection-wide base records use the `name[]` pattern.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::model::Step;
use crate::screens::Screens;
use crate::theme::{QuickAction, Theme, TitleAction, BUILTIN_OPTION_SETTINGS};
use crate::Project;

/// One move/resize theme field owned by an element.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct VisualField {
    pub path: String,
}

/// One selectable element record from `spec/editor-visual-customize` §1.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct VisualElement {
    pub id: String,
    /// Screen token at the start of the id (`game`, `title`, `menus`, ...).
    pub screen: String,
    /// Kind part after the screen token (`dialogue.box`, `button`, ...).
    pub kind: String,
    /// Owned theme paths: exact paths or prefixes (a prefix owns its children).
    pub theme_paths: Vec<String>,
    /// Owned `screens.json` paths/prefixes.
    pub screens_paths: Vec<String>,
    /// Curated B-popover paths; every entry is one of the owned paths.
    pub popover: Vec<String>,
    pub move_fields: Vec<VisualField>,
    pub resize_fields: Vec<VisualField>,
    /// Key of the player geometry function/family that reports this element.
    pub geometry: String,
}

fn field(path: &str) -> VisualField {
    VisualField {
        path: path.to_string(),
    }
}

#[allow(clippy::too_many_arguments)]
fn element(
    id: &str,
    screen: &str,
    kind: &str,
    theme_paths: &[&str],
    screens_paths: &[&str],
    popover: &[&str],
    move_fields: Vec<VisualField>,
    resize_fields: Vec<VisualField>,
    geometry: &str,
) -> VisualElement {
    VisualElement {
        id: id.to_string(),
        screen: screen.to_string(),
        kind: kind.to_string(),
        theme_paths: theme_paths.iter().map(|p| p.to_string()).collect(),
        screens_paths: screens_paths.iter().map(|p| p.to_string()).collect(),
        popover: popover.iter().map(|p| p.to_string()).collect(),
        move_fields,
        resize_fields,
        geometry: geometry.to_string(),
    }
}

fn path_owns(owned: &str, path: &str) -> bool {
    if let Some(index) = owned.find("[]") {
        let prefix = &owned[..index];
        let suffix = &owned[index + 2..];
        let Some(after) = path.strip_prefix(prefix) else {
            return false;
        };
        let Some(after) = after.strip_prefix('[') else {
            return false;
        };
        let Some(close) = after.find(']') else {
            return false;
        };
        if close == 0 || !after[..close].chars().all(|c| c.is_ascii_digit()) {
            return false;
        }
        let rest = &after[close + 1..];
        return if suffix.is_empty() {
            rest.is_empty() || rest.starts_with('.') || rest.starts_with('[')
        } else {
            rest == suffix
                || rest
                    .strip_prefix(suffix)
                    .is_some_and(|tail| tail.starts_with('.') || tail.starts_with('['))
        };
    }
    path == owned
        || path
            .strip_prefix(owned)
            .is_some_and(|rest| rest.starts_with('.') || rest.starts_with('['))
}

/// Whether a theme path is owned by this element (prefix or exact).
pub fn owns_theme_path(element: &VisualElement, path: &str) -> bool {
    element
        .theme_paths
        .iter()
        .any(|owned| path_owns(owned, path))
}

/// Whether a `screens.json` path is owned by this element.
pub fn owns_screens_path(element: &VisualElement, path: &str) -> bool {
    element
        .screens_paths
        .iter()
        .any(|owned| path_owns(owned, path))
}

/// Whether either owned path list contains `path`.
pub fn owns_path(element: &VisualElement, path: &str) -> bool {
    owns_theme_path(element, path) || owns_screens_path(element, path)
}

fn action_key<T: Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}

const TITLE_ACTIONS: [TitleAction; 8] = [
    TitleAction::NewGame,
    TitleAction::Continue,
    TitleAction::Load,
    TitleAction::Settings,
    TitleAction::Extras,
    TitleAction::Help,
    TitleAction::Credits,
    TitleAction::Quit,
];

const QUICK_ACTIONS: [QuickAction; 11] = [
    QuickAction::Back,
    QuickAction::Backlog,
    QuickAction::Skip,
    QuickAction::Auto,
    QuickAction::Save,
    QuickAction::Load,
    QuickAction::Quicksave,
    QuickAction::Quickload,
    QuickAction::Settings,
    QuickAction::ShowHotspots,
    QuickAction::Hint,
];

pub const MAX_MENU_BUTTONS: usize = 8;

/// Fixed (non-keyed) elements from §1.2. Optional blocks (chrome pieces,
/// decorations, caption/insert styles, options groups) are added by helpers
/// from the theme, and button/choice/save/content items by their own helpers.
#[allow(clippy::vec_init_then_push)]
pub fn base_elements() -> Vec<VisualElement> {
    let mut out = Vec::new();

    // --- Game: dialogue, choices and overlays -----------------------------
    out.push(element(
        "game.dialogue.box",
        "game",
        "dialogue.box",
        &["dialogue.box", "dialogue.mode"],
        &[],
        &[
            "dialogue.box.color",
            "dialogue.box.opacity",
            "dialogue.box.image",
            "dialogue.box.border.color",
            "dialogue.box.border.width",
            "dialogue.box.padding",
            "dialogue.mode",
        ],
        vec![
            field("dialogue.box.layout.anchor"),
            field("dialogue.box.layout.margin_left"),
            field("dialogue.box.layout.margin_right"),
            field("dialogue.box.layout.bottom"),
            field("dialogue.box.layout.align"),
            field("dialogue.box.positioning"),
        ],
        vec![
            field("dialogue.box.layout.width"),
            field("dialogue.box.layout.height"),
        ],
        "dialogue_geometry",
    ));
    out.push(element(
        "game.dialogue.name",
        "game",
        "dialogue.name",
        &["dialogue.name"],
        &[],
        &[
            "dialogue.name.plate.color",
            "dialogue.name.plate.image",
            "dialogue.name.plate.opacity",
            "dialogue.name.text.color",
            "dialogue.name.text.size",
        ],
        vec![
            field("dialogue.name.offset.x"),
            field("dialogue.name.offset.y"),
        ],
        vec![],
        "dialogue_geometry.name",
    ));
    out.push(element(
        "game.dialogue.text",
        "game",
        "dialogue.text",
        &["dialogue.text"],
        &[],
        &[
            "dialogue.text.font",
            "dialogue.text.color",
            "dialogue.text.size",
            "dialogue.text.line_spacing",
        ],
        vec![],
        vec![],
        "dialogue_geometry.text",
    ));
    out.push(element(
        "game.dialogue.continue",
        "game",
        "dialogue.continue",
        &["dialogue.continue_indicator"],
        &[],
        &[
            "dialogue.continue_indicator.image",
            "dialogue.continue_indicator.color",
            "dialogue.continue_indicator.size",
        ],
        vec![field("dialogue.continue_indicator.positioning")],
        vec![field("dialogue.continue_indicator.size")],
        "dialogue_continue_indicator",
    ));
    out.push(element(
        "game.dialogue.adv.gradient",
        "game",
        "dialogue.adv.gradient",
        &["dialogue.adv.gradient", "dialogue.adv.position"],
        &[],
        &[
            "dialogue.adv.gradient.color",
            "dialogue.adv.gradient.top_opacity",
            "dialogue.adv.gradient.bottom_opacity",
            "dialogue.adv.gradient.height",
        ],
        vec![
            field("dialogue.adv.position.x"),
            field("dialogue.adv.position.y"),
        ],
        vec![field("dialogue.adv.gradient.height")],
        "adv_geometry.gradient",
    ));
    out.push(element(
        "game.dialogue.adv.text",
        "game",
        "dialogue.adv.text",
        &[
            "dialogue.adv.text_style",
            "dialogue.adv.name_style",
            "dialogue.adv.quote_open",
            "dialogue.adv.quote_close",
            "dialogue.adv.text_width",
            "dialogue.adv.show_name",
        ],
        &[],
        &[
            "dialogue.adv.text_style.font",
            "dialogue.adv.text_style.color",
            "dialogue.adv.text_style.size",
            "dialogue.adv.name_style.font",
            "dialogue.adv.name_style.color",
            "dialogue.adv.name_style.size",
            "dialogue.adv.quote_open",
            "dialogue.adv.quote_close",
            "dialogue.adv.show_name",
            "dialogue.adv.text_width",
        ],
        vec![
            field("dialogue.adv.position.x"),
            field("dialogue.adv.position.y"),
        ],
        vec![field("dialogue.adv.text_width")],
        "adv_geometry.text",
    ));
    out.push(element(
        "game.dialogue.adv.continue",
        "game",
        "dialogue.adv.continue",
        &["dialogue.adv.continue_indicator"],
        &[],
        &[
            "dialogue.adv.continue_indicator.glyph",
            "dialogue.adv.continue_indicator.image",
            "dialogue.adv.continue_indicator.color",
            "dialogue.adv.continue_indicator.size",
            "dialogue.adv.continue_indicator.anchor",
            "dialogue.adv.continue_indicator.position.x",
            "dialogue.adv.continue_indicator.position.y",
            "dialogue.adv.continue_indicator.pulse",
        ],
        vec![
            field("dialogue.adv.continue_indicator.anchor"),
            field("dialogue.adv.continue_indicator.position.x"),
            field("dialogue.adv.continue_indicator.position.y"),
        ],
        vec![field("dialogue.adv.continue_indicator.size")],
        "adv_indicator_rect",
    ));
    out.push(element(
        "game.quick.inline",
        "game",
        "quick.inline",
        &[
            "quick_bar.enabled",
            "quick_bar.position",
            "quick_bar.align",
            "quick_bar.margin",
            "quick_bar.gap",
            "quick_bar.word_margin",
            "quick_bar.mode",
            "quick_bar.button",
            "quick_bar.buttons",
        ],
        &[],
        &[
            "quick_bar.enabled",
            "quick_bar.position",
            "quick_bar.align",
            "quick_bar.margin",
            "quick_bar.gap",
            "quick_bar.button.normal.color",
            "quick_bar.button.text.color",
        ],
        vec![
            field("quick_bar.position"),
            field("quick_bar.align"),
            field("quick_bar.margin"),
            field("quick_bar.positioning"),
        ],
        vec![],
        "quick_menu_rects",
    ));
    out.push(element(
        "game.quick.drawer",
        "game",
        "quick.drawer",
        &[
            "quick_bar.drawer.side",
            "quick_bar.drawer.width",
            "quick_bar.drawer.max_height",
            "quick_bar.drawer.margin",
            "quick_bar.drawer.frame",
            "quick_bar.drawer.item",
            "quick_bar.drawer.open_ms",
        ],
        &[],
        &[
            "quick_bar.drawer.side",
            "quick_bar.drawer.width",
            "quick_bar.drawer.max_height",
            "quick_bar.drawer.margin",
            "quick_bar.drawer.frame.background",
            "quick_bar.drawer.frame.image",
            "quick_bar.drawer.frame.opacity",
            "quick_bar.drawer.frame.border.color",
            "quick_bar.drawer.frame.border.width",
            "quick_bar.drawer.frame.padding",
        ],
        vec![
            field("quick_bar.drawer.side"),
            field("quick_bar.drawer.margin"),
        ],
        vec![
            field("quick_bar.drawer.width"),
            field("quick_bar.drawer.max_height"),
        ],
        "quick_drawer_geometry",
    ));
    out.push(element(
        "game.quick.drawer.handle",
        "game",
        "quick.drawer.handle",
        &["quick_bar.drawer.handle"],
        &[],
        &[
            "quick_bar.drawer.handle.width",
            "quick_bar.drawer.handle.height",
            "quick_bar.drawer.handle.offset_y",
            "quick_bar.drawer.handle.style.normal.color",
            "quick_bar.drawer.handle.style.text.color",
        ],
        vec![field("quick_bar.drawer.handle.offset_y")],
        vec![
            field("quick_bar.drawer.handle.width"),
            field("quick_bar.drawer.handle.height"),
        ],
        "quick_drawer_geometry.handle",
    ));
    out.push(element(
        "game.choices",
        "game",
        "choices",
        &[
            "choices.layout",
            "choices.position",
            "choices.width",
            "choices.max_width",
            "choices.height",
            "choices.gap",
            "choices.keep_last_line",
            "choices.button",
        ],
        &[],
        &[
            "choices.layout",
            "choices.position.x",
            "choices.position.y",
            "choices.width",
            "choices.max_width",
            "choices.height",
            "choices.gap",
            "choices.keep_last_line",
            "choices.button.normal.color",
            "choices.button.text.color",
        ],
        vec![field("choices.position.x"), field("choices.position.y")],
        vec![field("choices.width"), field("choices.height")],
        "choice_rects",
    ));
    out.push(element(
        "game.hotspots.overlay",
        "game",
        "hotspots.overlay",
        &["hotspots"],
        &[],
        &[
            "hotspots.highlight.fill",
            "hotspots.highlight.outline",
            "hotspots.highlight.glow",
            "hotspots.focus.fill",
            "hotspots.focus.outline",
            "hotspots.focus.glow",
            "hotspots.hover_image",
            "hotspots.tooltip.style.color",
            "hotspots.tooltip.background",
        ],
        vec![
            field("hotspots.hint_button.position.x"),
            field("hotspots.hint_button.position.y"),
            field("hotspots.nav_arrows.left.position.x"),
            field("hotspots.nav_arrows.left.position.y"),
            field("hotspots.nav_arrows.right.position.x"),
            field("hotspots.nav_arrows.right.position.y"),
            field("hotspots.nav_arrows.up.position.x"),
            field("hotspots.nav_arrows.up.position.y"),
            field("hotspots.nav_arrows.down.position.x"),
            field("hotspots.nav_arrows.down.position.y"),
            field("hotspots.progress.position.x"),
            field("hotspots.progress.position.y"),
        ],
        vec![
            field("hotspots.hint_button.size"),
            field("hotspots.nav_arrows.left.size"),
            field("hotspots.nav_arrows.right.size"),
            field("hotspots.nav_arrows.up.size"),
            field("hotspots.nav_arrows.down.size"),
        ],
        "hotspots_ui",
    ));
    out.push(element(
        "game.toast",
        "game",
        "toast",
        &["toasts", "strings.toasts"],
        &[],
        &[
            "toasts.color",
            "toasts.background",
            "toasts.border_color",
            "toasts.border_width",
            "toasts.radius",
            "toasts.padding",
            "toasts.font",
            "toasts.size",
        ],
        vec![field("toasts.positioning")],
        vec![
            field("toasts.padding"),
            field("toasts.size"),
            field("toasts.icon_size"),
        ],
        "toast_geometry",
    ));

    // --- Title -------------------------------------------------------------
    out.push(element(
        "title.background",
        "title",
        "background",
        &["title.background", "title.background_color"],
        &[],
        &["title.background", "title.background_color"],
        vec![],
        vec![],
        "title.background",
    ));
    out.push(element(
        "title.logo",
        "title",
        "logo",
        &["title.logo", "title.logo_reflection"],
        &[],
        &[
            "title.logo",
            "title.logo_reflection.enabled",
            "title.logo_reflection.gap",
            "title.logo_reflection.height",
            "title.logo_reflection.opacity",
        ],
        vec![field("title.logo_positioning")],
        vec![],
        "title.logo",
    ));
    out.push(element(
        "title.title",
        "title",
        "title",
        &["title.title_text"],
        &[],
        &[
            "title.title_text.font",
            "title.title_text.color",
            "title.title_text.size",
            "title.title_text.line_spacing",
        ],
        vec![field("title.title_positioning")],
        vec![],
        "title.title",
    ));
    out.push(element(
        "title.subtitle",
        "title",
        "subtitle",
        &["title.subtitle_text", "strings.title.subtitle"],
        &[],
        &[
            "title.subtitle_text.font",
            "title.subtitle_text.color",
            "title.subtitle_text.size",
            "title.subtitle_text.line_spacing",
            "strings.title.subtitle",
        ],
        vec![field("title.subtitle_positioning")],
        vec![],
        "title.subtitle",
    ));
    out.push(element(
        "title.buttons",
        "title",
        "buttons",
        &[
            "title.buttons",
            "title.button_layout",
            "title.button_position",
            "title.button_width",
            "title.button_gap",
            "title.button",
        ],
        &[],
        &[
            "title.button_layout",
            "title.button_width",
            "title.button_gap",
            "title.button.normal.color",
            "title.button.text.color",
        ],
        vec![
            field("title.button_position.x"),
            field("title.button_position.y"),
        ],
        vec![field("title.button_width")],
        "title_rects",
    ));
    out.push(element(
        "title.divider",
        "title",
        "divider",
        &["title.divider"],
        &[],
        &[
            "title.divider.enabled",
            "title.divider.color",
            "title.divider.thickness_px",
            "title.divider.y_pct",
        ],
        vec![],
        vec![],
        "title.divider",
    ));
    out.push(element(
        "title.version_label",
        "title",
        "version_label",
        &["title.version_label"],
        &[],
        &[
            "title.version_label.show",
            "title.version_label.position.x",
            "title.version_label.position.y",
            "title.version_label.align",
            "title.version_label.style.font",
            "title.version_label.style.color",
            "title.version_label.style.size",
        ],
        vec![
            field("title.version_label.position.x"),
            field("title.version_label.position.y"),
        ],
        vec![],
        "title.version_label",
    ));
    out.push(element(
        "title.music",
        "title",
        "music",
        &["title.music"],
        &[],
        &["title.music"],
        vec![],
        vec![],
        "title.music",
    ));

    // --- Splash ------------------------------------------------------------
    out.push(element(
        "splash.background",
        "splash",
        "background",
        &["splash.background"],
        &[],
        &["splash.background.color"],
        vec![],
        vec![],
        "splash.background",
    ));
    out.push(element(
        "splash.text",
        "splash",
        "text",
        &["splash.text", "splash.position"],
        &["splash[]"],
        &[
            "splash.text.font",
            "splash.text.size",
            "splash.text.color",
            "splash.text.align",
            "splash.text.line_spacing",
        ],
        vec![field("splash.position.x"), field("splash.position.y")],
        vec![],
        "splash_text_area",
    ));

    // --- Menus, options, saves --------------------------------------------
    out.push(element(
        "menus.background",
        "menus",
        "background",
        &[
            "menus.background_color",
            "menus.background_opacity",
            "menus.background_images",
        ],
        &[],
        &[
            "menus.background_color",
            "menus.background_opacity",
            "menus.background_images.pause",
            "menus.background_images.save",
            "menus.background_images.load",
            "menus.background_images.settings",
            "menus.background_images.backlog",
        ],
        vec![],
        vec![],
        "menus.background",
    ));
    out.push(element(
        "menus.heading",
        "menus",
        "heading",
        &["menus.heading", "menus.line_color", "strings.headings"],
        &[],
        &[
            "menus.heading.font",
            "menus.heading.color",
            "menus.heading.size",
            "menus.heading.line_spacing",
            "menus.line_color",
        ],
        vec![],
        vec![],
        "menu_text.heading",
    ));
    out.push(element(
        "menus.hint",
        "menus",
        "hint",
        &["menus.hint", "strings.hints"],
        &[],
        &[
            "menus.hint.font",
            "menus.hint.color",
            "menus.hint.size",
            "menus.hint.line_spacing",
        ],
        vec![],
        vec![],
        "menu_text.hint",
    ));
    out.push(element(
        "menus.buttons",
        "menus",
        "buttons",
        &["menus.button", "menus.control_sounds"],
        &[],
        &[
            "menus.button.normal.color",
            "menus.button.normal.opacity",
            "menus.button.normal.image",
            "menus.button.text.font",
            "menus.button.text.color",
            "menus.button.text.size",
            "menus.button.sounds.hover",
            "menus.button.sounds.click",
            "menus.control_sounds",
        ],
        vec![],
        vec![],
        "menu_rects",
    ));
    out.push(element(
        "menus.slider",
        "menus",
        "slider",
        &["menus.slider"],
        &[],
        &[
            "menus.slider.track_color",
            "menus.slider.fill_color",
            "menus.slider.knob_color",
            "menus.slider.value_color",
            "menus.slider.track_height",
            "menus.slider.knob_size",
            "menus.slider.knob_image",
            "menus.slider.track_image",
            "menus.slider.fill_image",
        ],
        vec![],
        vec![],
        "settings_geometry.slider",
    ));
    out.push(element(
        "menus.checkbox",
        "menus",
        "checkbox",
        &["menus.checkbox"],
        &[],
        &[
            "menus.checkbox.off_color",
            "menus.checkbox.on_color",
            "menus.checkbox.knob_color",
            "menus.checkbox.width",
            "menus.checkbox.height",
            "menus.checkbox.off_image",
            "menus.checkbox.on_image",
        ],
        vec![],
        vec![],
        "checkbox_switch_rect",
    ));
    out.push(element(
        "menus.chrome.backdrop",
        "menus",
        "chrome.backdrop",
        &["menus.chrome.backdrop"],
        &[],
        &[
            "menus.chrome.backdrop.game_frame_blur",
            "menus.chrome.backdrop.game_frame_dim",
        ],
        vec![],
        vec![],
        "menus.backdrop",
    ));
    out.push(element(
        "save.slots",
        "save",
        "slots",
        &[
            "save_slots.thumbnail",
            "save_slots.layout",
            "save_slots.empty_align",
            "save_slots.back_button",
            "save_slots.columns",
            "save_slots.rows",
            "save_slots.grid",
            "save_slots.card",
        ],
        &[],
        &[
            "save_slots.thumbnail",
            "save_slots.layout",
            "save_slots.back_button",
            "save_slots.grid.columns",
            "save_slots.grid.rows",
            "save_slots.card.background",
            "save_slots.card.opacity",
            "save_slots.card.border.color",
            "save_slots.card.image",
        ],
        vec![field("save_slots.grid_positioning")],
        vec![
            field("save_slots.grid.columns"),
            field("save_slots.grid.rows"),
            field("save_slots.grid.gap_x"),
            field("save_slots.grid.gap_y"),
        ],
        "slot_grid_rects",
    ));
    out.push(element(
        "save.pages",
        "save",
        "pages",
        &["save_slots.pages", "strings.menu.empty_slot"],
        &[],
        &[
            "save_slots.pages.enabled",
            "save_slots.pages.manual_pages",
            "save_slots.pages.include",
            "save_slots.pages.page_arrows.normal.color",
            "save_slots.pages.page_arrows.text.color",
            "save_slots.pages.show_page_labels",
        ],
        vec![],
        vec![],
        "save_pages_geometry",
    ));
    out.push(element(
        "save.thumbnail",
        "save",
        "thumbnail",
        &["save_slots.card.thumb", "save_slots.thumbnail"],
        &[],
        &[
            "save_slots.card.thumb.width",
            "save_slots.card.thumb.height",
            "save_slots.card.thumb.fit",
            "save_slots.card.thumb.frame_image",
            "save_slots.card.thumb.frame_slice",
        ],
        vec![],
        vec![],
        "card_layout.thumb",
    ));

    // --- Help / Extras -----------------------------------------------------
    out.push(element(
        "help.tabs",
        "help",
        "tabs",
        &["help.tabs"],
        &["help[]"],
        &[
            "help.tabs.orientation",
            "help.tabs.gap",
            "help.tabs.style.normal.color",
            "help.tabs.style.text.color",
        ],
        vec![field("help.tabs.position")],
        vec![],
        "help_geometry.tabs",
    ));
    out.push(element(
        "help.heading",
        "help",
        "heading",
        &["menus.heading", "strings.menu.help"],
        &[],
        &[
            "menus.heading.font",
            "menus.heading.color",
            "menus.heading.size",
        ],
        vec![],
        vec![],
        "help_geometry.heading",
    ));
    out.push(element(
        "help.rows",
        "help",
        "rows",
        &["help.row"],
        &["help[]"],
        &[
            "help.row.key_style.font",
            "help.row.key_style.color",
            "help.row.key_style.size",
            "help.row.action_style.font",
            "help.row.action_style.color",
            "help.row.action_style.size",
            "help.row.gap",
            "help.row.rule.color",
            "help.row.rule.width",
        ],
        vec![],
        vec![],
        "help_geometry.rows",
    ));
    out.push(element(
        "help.back",
        "help",
        "back",
        &["menus.button", "strings.menu.back"],
        &[],
        &["menus.button.normal.color", "menus.button.text.color"],
        vec![],
        vec![],
        "help_geometry.back",
    ));
    out.push(element(
        "extras.tabs",
        "extras",
        "tabs",
        &["extras.tabs"],
        &["extras_order"],
        &[
            "extras.tabs.orientation",
            "extras.tabs.gap",
            "extras.tabs.style.normal.color",
            "extras.tabs.style.text.color",
        ],
        vec![field("extras.tabs.position")],
        vec![],
        "extras_geometry.tabs",
    ));
    out.push(element(
        "extras.divider",
        "extras",
        "divider",
        &["extras.divider"],
        &[],
        &[
            "extras.divider.image",
            "extras.divider.width",
            "extras.divider.opacity",
        ],
        vec![],
        vec![],
        "extras_geometry.divider",
    ));
    out.push(element(
        "extras.jukebox",
        "extras",
        "jukebox",
        &["extras.jukebox"],
        &["jukebox.tracks[]"],
        &[
            "extras.jukebox.transport_style.normal.color",
            "extras.jukebox.transport_style.text.color",
            "extras.jukebox.progress.fill_color",
            "extras.jukebox.now_playing_style.color",
        ],
        vec![],
        vec![],
        "jukebox_geometry",
    ));
    out.push(element(
        "extras.achievements",
        "extras",
        "achievements",
        &["extras.achievements"],
        &["achievements[]"],
        &[
            "extras.achievements.grid.columns",
            "extras.achievements.grid.rows",
            "extras.achievements.grid.gap_x",
            "extras.achievements.grid.gap_y",
            "extras.achievements.locked_text",
            "extras.achievements.card.background",
            "extras.achievements.card.border.color",
        ],
        vec![],
        vec![
            field("extras.achievements.grid.columns"),
            field("extras.achievements.grid.rows"),
            field("extras.achievements.grid.gap_x"),
            field("extras.achievements.grid.gap_y"),
        ],
        "extras_geometry.achievements",
    ));
    out.push(element(
        "extras.credits",
        "extras",
        "credits",
        &[
            "extras.credits",
            "strings.headings.asset_credits",
            "strings.headings.other_licences",
        ],
        &["credits[]"],
        &[
            "extras.credits.heading_style.font",
            "extras.credits.heading_style.color",
            "extras.credits.heading_style.size",
            "extras.credits.body_style.color",
            "extras.credits.auto_scroll",
            "extras.credits.scroll_speed",
            "extras.credits.asset_credits",
        ],
        vec![],
        vec![],
        "credits_geometry",
    ));
    out.push(element(
        "extras.back",
        "extras",
        "back",
        &["menus.button"],
        &[],
        &["menus.button.normal.color", "menus.button.text.color"],
        vec![],
        vec![],
        "extras_geometry.back",
    ));

    out
}

/// Title buttons keyed by the fixed `TitleAction` enum.
pub fn title_button_elements(theme: &Theme) -> Vec<VisualElement> {
    TITLE_ACTIONS
        .iter()
        .map(|action| {
            let key = action_key(action);
            let index = theme
                .title
                .buttons
                .iter()
                .position(|button| &button.action == action);
            let mut theme_paths = vec!["title.button".to_string()];
            let mut popover = vec![
                "title.button.normal.color".to_string(),
                "title.button.normal.opacity".to_string(),
                "title.button.normal.image".to_string(),
                "title.button.text.font".to_string(),
                "title.button.text.color".to_string(),
                "title.button.text.size".to_string(),
            ];
            if let Some(i) = index {
                theme_paths.push(format!("title.buttons[{i}]"));
                popover.push(format!("title.buttons[{i}].label"));
                popover.push(format!("title.buttons[{i}].show"));
            }
            VisualElement {
                id: format!("title.button.{key}"),
                screen: "title".into(),
                kind: "button".into(),
                theme_paths,
                screens_paths: vec![],
                popover,
                move_fields: vec![],
                resize_fields: vec![],
                geometry: "title_rects.item".into(),
            }
        })
        .collect()
}

/// Quick-bar buttons keyed by the fixed `QuickAction` enum.
pub fn quick_button_elements(theme: &Theme) -> Vec<VisualElement> {
    QUICK_ACTIONS
        .iter()
        .map(|action| {
            let key = action_key(action);
            let index = theme
                .quick_bar
                .buttons
                .iter()
                .position(|button| &button.action == action);
            let mut theme_paths = vec!["quick_bar.button".to_string()];
            let mut popover = vec![
                "quick_bar.button.normal.color".to_string(),
                "quick_bar.button.text.color".to_string(),
                "quick_bar.button.text.size".to_string(),
            ];
            if let Some(i) = index {
                theme_paths.push(format!("quick_bar.buttons[{i}]"));
                popover.push(format!("quick_bar.buttons[{i}].label"));
                popover.push(format!("quick_bar.buttons[{i}].show"));
            }
            VisualElement {
                id: format!("game.quick.button.{key}"),
                screen: "game".into(),
                kind: "button".into(),
                theme_paths,
                screens_paths: vec![],
                popover,
                move_fields: vec![],
                resize_fields: vec![],
                geometry: "quick_menu_rects.item".into(),
            }
        })
        .collect()
}

/// Index-keyed menu button records. The player reports actual visible indices.
pub fn menu_button_elements(count: usize) -> Vec<VisualElement> {
    (0..count)
        .map(|index| {
            element(
                &format!("menus.button.{index}"),
                "menus",
                "button",
                &["menus.button"],
                &[],
                &["menus.button.normal.color", "menus.button.text.color"],
                vec![],
                vec![],
                "menu_rects.item",
            )
        })
        .collect()
}

/// Index-keyed choice button records (shared style; number of options comes
/// from the story, so callers pass the visible count).
pub fn choice_elements(count: usize) -> Vec<VisualElement> {
    (0..count)
        .map(|index| {
            element(
                &format!("game.choice.{index}"),
                "game",
                "choice",
                &["choices.button"],
                &[],
                &["choices.button.normal.color", "choices.button.text.color"],
                vec![],
                vec![],
                "choice_rects.item",
            )
        })
        .collect()
}

/// Caption elements keyed by `captions.styles` ids.
pub fn caption_elements(theme: &Theme) -> Vec<VisualElement> {
    theme
        .captions
        .styles
        .keys()
        .map(|id| {
            let root = format!("captions.styles.{id}");
            let pop = |suffix: &str| format!("{root}.{suffix}");
            VisualElement {
                id: format!("game.caption.{id}"),
                screen: "game".into(),
                kind: "caption".into(),
                theme_paths: vec![root.clone()],
                screens_paths: vec![],
                popover: vec![
                    pop("font"),
                    pop("color"),
                    pop("size"),
                    pop("letter_spacing"),
                    pop("line_spacing"),
                    pop("align"),
                    pop("outline.color"),
                    pop("outline.width"),
                    pop("shadow.color"),
                    pop("shadow.offset_x"),
                    pop("shadow.offset_y"),
                    pop("shadow.blur"),
                    pop("frame.image"),
                    pop("frame.mode"),
                    pop("frame.slice"),
                    pop("frame.padding"),
                    pop("frame.opacity"),
                    pop("frame.color"),
                    pop("max_width"),
                    pop("max_height"),
                ],
                move_fields: vec![field(&pop("position.x")), field(&pop("position.y"))],
                resize_fields: vec![field(&pop("max_width")), field(&pop("max_height"))],
                geometry: "caption_frame_rect".into(),
            }
        })
        .collect()
}

/// Insert elements keyed by `inserts.styles` ids.
pub fn insert_elements(theme: &Theme) -> Vec<VisualElement> {
    theme
        .inserts
        .styles
        .keys()
        .map(|id| {
            let root = format!("inserts.styles.{id}");
            let pop = |suffix: &str| format!("{root}.{suffix}");
            VisualElement {
                id: format!("game.insert.{id}"),
                screen: "game".into(),
                kind: "insert".into(),
                theme_paths: vec![root.clone()],
                screens_paths: vec![],
                popover: vec![
                    pop("frame"),
                    pop("border.color"),
                    pop("border.width"),
                    pop("background"),
                    pop("padding"),
                    pop("opacity"),
                    pop("shadow.color"),
                ],
                move_fields: vec![],
                resize_fields: vec![],
                geometry: "insert_rect".into(),
            }
        })
        .collect()
}

/// Option group elements keyed by `options.groups[i].id`.
pub fn option_group_elements(theme: &Theme) -> Vec<VisualElement> {
    theme
        .options
        .as_ref()
        .map(|options| {
            options
                .groups
                .iter()
                .enumerate()
                .map(|(i, group)| {
                    let root = format!("options.groups[{i}]");
                    let pop = |suffix: &str| format!("{root}.{suffix}");
                    VisualElement {
                        id: format!("options.group.{}", group.id),
                        screen: "options".into(),
                        kind: "group".into(),
                        theme_paths: vec![root.clone()],
                        screens_paths: vec![],
                        popover: vec![pop("column"), pop("title_key"), pop("items"), pop("tab")],
                        move_fields: vec![],
                        resize_fields: vec![],
                        geometry: "options_geometry.group".into(),
                    }
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Options tab element; it only exists as a theme path once options are set.
pub fn option_tabs_elements(theme: &Theme) -> Vec<VisualElement> {
    if theme.options.is_none() {
        return Vec::new();
    }
    vec![element(
        "options.tabs",
        "options",
        "tabs",
        &["options.tabs", "strings.settings"],
        &[],
        &[
            "options.tabs.orientation",
            "options.tabs.gap",
            "options.tabs.style.normal.color",
            "options.tabs.style.text.color",
            "options.tabs.items",
        ],
        vec![field("options.tabs.position")],
        vec![],
        "options_geometry.tabs",
    )]
}

/// Settings widgets keyed by the built-in option setting ids.
pub fn option_widget_elements() -> Vec<VisualElement> {
    BUILTIN_OPTION_SETTINGS
        .iter()
        .map(|setting| {
            element(
                &format!("options.widget.{setting}"),
                "options",
                "widget",
                &["menus.slider", "menus.checkbox", "menus.button"],
                &[],
                &[
                    "menus.slider.fill_color",
                    "menus.checkbox.on_color",
                    "menus.button.normal.color",
                ],
                vec![],
                vec![],
                "options_geometry.row",
            )
        })
        .collect()
}

/// Decorations keyed by index (decoration has no stable id).
pub fn decoration_elements(theme: &Theme) -> Vec<VisualElement> {
    let mut out = Vec::new();
    for (i, _) in theme.title.decorations.iter().enumerate() {
        let root = format!("title.decorations[{i}]");
        let pop = |suffix: &str| format!("{root}.{suffix}");
        out.push(VisualElement {
            id: format!("title.decoration.{i}"),
            screen: "title".into(),
            kind: "decoration".into(),
            theme_paths: vec![root.clone()],
            screens_paths: vec![],
            popover: vec![pop("image"), pop("color"), pop("opacity"), pop("layer")],
            move_fields: vec![
                field(&pop("anchor")),
                field(&pop("position.x")),
                field(&pop("position.y")),
            ],
            resize_fields: vec![field(&pop("width")), field(&pop("height"))],
            geometry: "decoration_rect".into(),
        });
    }
    for (i, _) in theme.menus.chrome.decorations.iter().enumerate() {
        let root = format!("menus.chrome.decorations[{i}]");
        let pop = |suffix: &str| format!("{root}.{suffix}");
        out.push(VisualElement {
            id: format!("menus.chrome.decoration.{i}"),
            screen: "menus".into(),
            kind: "chrome.decoration".into(),
            theme_paths: vec![root.clone()],
            screens_paths: vec![],
            popover: vec![pop("image"), pop("color"), pop("opacity"), pop("layer")],
            move_fields: vec![
                field(&pop("anchor")),
                field(&pop("position.x")),
                field(&pop("position.y")),
            ],
            resize_fields: vec![field(&pop("width")), field(&pop("height"))],
            geometry: "decoration_rect".into(),
        });
    }
    out
}

/// Optional menu chrome pieces that exist only after being added to the theme.
pub fn chrome_elements(theme: &Theme) -> Vec<VisualElement> {
    let mut out = Vec::new();
    let chrome = &theme.menus.chrome;
    if chrome.watermark.is_some() {
        out.push(element(
            "menus.chrome.watermark",
            "menus",
            "chrome.watermark",
            &["menus.chrome.watermark"],
            &[],
            &[
                "menus.chrome.watermark.image",
                "menus.chrome.watermark.opacity",
            ],
            vec![
                field("menus.chrome.watermark.position.x"),
                field("menus.chrome.watermark.position.y"),
            ],
            vec![field("menus.chrome.watermark.width")],
            "watermark_rect",
        ));
    }
    if chrome.side_tab.is_some() {
        out.push(element(
            "menus.chrome.side_tab",
            "menus",
            "chrome.side_tab",
            &["menus.chrome.side_tab"],
            &[],
            &[
                "menus.chrome.side_tab.style.normal.color",
                "menus.chrome.side_tab.style.text.color",
                "menus.chrome.side_tab.width",
            ],
            vec![field("menus.chrome.side_tab.side")],
            vec![field("menus.chrome.side_tab.width")],
            "side_tab_rect",
        ));
    }
    if chrome.close_button.is_some() {
        out.push(element(
            "menus.chrome.close_button",
            "menus",
            "chrome.close_button",
            &["menus.chrome.close_button"],
            &[],
            &[
                "menus.chrome.close_button.icon",
                "menus.chrome.close_button.style.normal.color",
                "menus.chrome.close_button.style.text.color",
                "menus.chrome.close_button.position.x",
                "menus.chrome.close_button.position.y",
            ],
            vec![
                field("menus.chrome.close_button.position.x"),
                field("menus.chrome.close_button.position.y"),
            ],
            vec![],
            "close_button_rect",
        ));
    }
    out
}

/// Rows the save and load list can show at once (the player has 9 slots without
/// pages).
pub const MAX_LIST_SLOTS: usize = 9;

/// What a save list shows of the slot settings. The card, the grid and its free
/// place act only on cards.
const LIST_SLOT_POPOVER: [&str; 4] = [
    "save_slots.layout",
    "save_slots.thumbnail",
    "save_slots.empty_align",
    "save_slots.back_button",
];

/// `save.slots` of a list (`SaveSlots::shows_list`): the game places the rows,
/// so nothing moves or resizes.
fn save_list_element(mut slots: VisualElement) -> VisualElement {
    slots.popover = LIST_SLOT_POPOVER.map(str::to_string).to_vec();
    slots.move_fields.clear();
    slots.resize_fields.clear();
    slots.geometry = "slot_rects".to_string();
    slots
}

/// Save slots keyed by their place on the screen: cards of one grid page, or
/// rows of the list.
pub fn save_slot_elements(theme: &Theme) -> Vec<VisualElement> {
    if theme.save_slots.shows_list() {
        return (0..MAX_LIST_SLOTS)
            .map(|index| {
                element(
                    &format!("save.slot.{index}"),
                    "save",
                    "slot",
                    &LIST_SLOT_POPOVER,
                    &[],
                    &LIST_SLOT_POPOVER,
                    vec![],
                    vec![],
                    "slot_rects.item",
                )
            })
            .collect();
    }
    let grid = &theme.save_slots.grid;
    let columns = if grid.columns > 0 {
        grid.columns
    } else {
        theme.save_slots.columns
    }
    .max(1) as usize;
    let rows = if grid.rows > 0 {
        grid.rows
    } else {
        theme.save_slots.rows
    }
    .max(1) as usize;
    (0..columns * rows)
        .map(|index| {
            element(
                &format!("save.slot.{index}"),
                "save",
                "slot",
                &["save_slots.card"],
                &[],
                &[
                    "save_slots.card.background",
                    "save_slots.card.opacity",
                    "save_slots.card.image",
                    "save_slots.card.border.color",
                    "save_slots.card.border.width",
                ],
                vec![],
                vec![],
                "slot_grid_rects.item",
            )
        })
        .collect()
}

/// Content elements keyed by `screens.json` ids.
pub fn screen_id_elements(screens: &Screens) -> Vec<VisualElement> {
    let mut out = Vec::new();
    for (index, entry) in screens.splash.iter().enumerate() {
        let id = entry.id.as_str();
        let root = format!("splash[{index}]");
        out.push(VisualElement {
            id: format!("splash.text.{id}"),
            screen: "splash".into(),
            kind: "text".into(),
            theme_paths: vec!["splash.text".into(), "splash.position".into()],
            screens_paths: vec![root.clone()],
            popover: vec![format!("{root}.text"), format!("{root}.duration_ms")],
            move_fields: vec![field("splash.position.x"), field("splash.position.y")],
            resize_fields: vec![],
            geometry: "splash_text_area".into(),
        });
    }
    for (index, section) in screens.help.iter().enumerate() {
        let id = section.id.as_str();
        let root = format!("help[{index}]");
        out.push(VisualElement {
            id: format!("help.section.{id}"),
            screen: "help".into(),
            kind: "section".into(),
            theme_paths: vec!["help.tabs".into(), "help.row".into()],
            screens_paths: vec![root.clone()],
            popover: vec![format!("{root}.title")],
            move_fields: vec![],
            resize_fields: vec![],
            geometry: "help_geometry.tab".into(),
        });
    }
    for (index, page) in screens.credits.iter().enumerate() {
        let id = page.id.as_str();
        if id == crate::credits::ASSET_CREDITS_PAGE_ID {
            // The asset authors page comes from the theme and the Library, not
            // from screens.json: a click edits its title, a theme string.
            out.push(VisualElement {
                id: format!("extras.credits.{id}"),
                screen: "extras".into(),
                kind: "credits".into(),
                theme_paths: vec![
                    "strings.headings.asset_credits".into(),
                    "strings.headings.other_licences".into(),
                ],
                screens_paths: vec![],
                popover: vec!["strings.headings.asset_credits".into()],
                move_fields: vec![],
                resize_fields: vec![],
                geometry: "credits_geometry.page".into(),
            });
            continue;
        }
        let root = format!("credits[{index}]");
        out.push(VisualElement {
            id: format!("extras.credits.{id}"),
            screen: "extras".into(),
            kind: "credits".into(),
            theme_paths: vec!["extras.credits".into()],
            screens_paths: vec![root.clone()],
            popover: vec![format!("{root}.title")],
            move_fields: vec![],
            resize_fields: vec![],
            geometry: "credits_geometry.page".into(),
        });
    }
    for (index, track) in screens.jukebox.tracks.iter().enumerate() {
        let id = track.id.as_str();
        let root = format!("jukebox.tracks[{index}]");
        out.push(VisualElement {
            id: format!("extras.jukebox.track.{id}"),
            screen: "extras".into(),
            kind: "jukebox.track".into(),
            theme_paths: vec!["extras.jukebox".into()],
            screens_paths: vec![root],
            popover: vec![
                "extras.jukebox.transport_style.normal.color".into(),
                "extras.jukebox.progress.fill_color".into(),
                "extras.jukebox.now_playing_style.color".into(),
            ],
            move_fields: vec![],
            resize_fields: vec![],
            geometry: "jukebox_geometry.track".into(),
        });
    }
    for (index, achievement) in screens.achievements.iter().enumerate() {
        let id = achievement.id.as_str();
        let root = format!("achievements[{index}]");
        out.push(VisualElement {
            id: format!("extras.achievement.{id}"),
            screen: "extras".into(),
            kind: "achievement".into(),
            theme_paths: vec!["extras.achievements".into()],
            screens_paths: vec![root],
            popover: vec![
                "extras.achievements.card.background".into(),
                "extras.achievements.card.border.color".into(),
            ],
            move_fields: vec![],
            resize_fields: vec![],
            geometry: "extras_geometry.card".into(),
        });
    }
    out
}

fn hotspot_shape_element(id: &str) -> VisualElement {
    element(
        &format!("game.hotspots.shape.{id}"),
        "game",
        "hotspots.shape",
        &[],
        &[],
        &[],
        vec![],
        vec![],
        "hotspots.area_to_screen",
    )
}

/// Hotspot shapes from story data, keyed by hotspot id.
pub fn hotspot_shape_elements(project: &Project) -> Vec<VisualElement> {
    let mut ids = BTreeSet::new();
    for scene in project.scenes.values() {
        for step in &scene.steps {
            if let Step::Hotspots {
                hotspots, views, ..
            } = step
            {
                for hotspot in hotspots {
                    ids.insert(hotspot.id.clone());
                }
                for view in views {
                    for hotspot in &view.hotspots {
                        ids.insert(hotspot.id.clone());
                    }
                }
            }
        }
    }
    ids.into_iter()
        .map(|id| hotspot_shape_element(&id))
        .collect()
}

/// Full resolved registry for a theme/screens pair: fixed elements plus keyed
/// button, style, decoration, options, save-slot and screen-content elements.
pub fn visual_elements(theme: &Theme, screens: Option<&Screens>) -> Vec<VisualElement> {
    let mut out = base_elements();
    if theme.save_slots.shows_list() {
        if let Some(index) = out.iter().position(|element| element.id == "save.slots") {
            let slots = out.remove(index);
            out.insert(index, save_list_element(slots));
        }
    }
    out.extend(title_button_elements(theme));
    out.extend(quick_button_elements(theme));
    out.extend(menu_button_elements(MAX_MENU_BUTTONS));
    out.extend(caption_elements(theme));
    out.extend(insert_elements(theme));
    out.extend(option_tabs_elements(theme));
    out.extend(option_group_elements(theme));
    out.extend(option_widget_elements());
    out.extend(decoration_elements(theme));
    out.extend(chrome_elements(theme));
    out.extend(save_slot_elements(theme));
    if let Some(screens) = screens {
        out.extend(screen_id_elements(screens));
    }
    out
}

fn lookup_by_id(id: &str, theme: &Theme, screens: Option<&Screens>) -> Option<VisualElement> {
    if let Some(found) = visual_elements(theme, screens)
        .into_iter()
        .find(|element| element.id == id)
    {
        return Some(found);
    }
    if let Some(key) = id.strip_prefix("game.choice.") {
        return key
            .parse::<usize>()
            .ok()
            .map(|_| choice_elements(1).remove(0))
            .map(|mut element| {
                element.id = id.to_string();
                element
            });
    }
    if let Some(key) = id.strip_prefix("game.hotspots.shape.") {
        return Some(hotspot_shape_element(key));
    }
    if let Some(key) = id.strip_prefix("menus.button.") {
        return key.parse::<usize>().ok().map(|index| {
            let mut element = menu_button_elements(1).remove(0);
            element.id = format!("menus.button.{index}");
            element
        });
    }
    if let Some(key) = id.strip_prefix("save.slot.") {
        return key.parse::<usize>().ok().map(|index| {
            let mut element = save_slot_elements(theme).remove(0);
            element.id = format!("save.slot.{index}");
            element
        });
    }
    if let Some(key) = id.strip_prefix("options.widget.") {
        if BUILTIN_OPTION_SETTINGS.contains(&key) {
            return option_widget_elements()
                .into_iter()
                .find(|element| element.id == id);
        }
    }
    None
}

/// Look up one element by its stable id (including keyed ids not enumerated
/// by `visual_elements`, such as a visible choice or hotspot shape).
pub fn visual_element(id: &str, theme: &Theme, screens: Option<&Screens>) -> Option<VisualElement> {
    lookup_by_id(id, theme, screens)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::screens::Screens;
    use crate::theme::{ThemeFieldPaths, PROBE_THEME_JSON};
    use serde_json::Value;
    use std::collections::{BTreeSet, HashSet};

    fn demo_theme() -> Theme {
        Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap()
    }

    fn demo_screens() -> Screens {
        Screens::from_json(include_str!("../../examples/demo/screens.json")).unwrap()
    }

    fn full_probe_theme() -> Theme {
        Theme::from_json(PROBE_THEME_JSON).unwrap()
    }

    fn probe_theme() -> Theme {
        Theme::from_json(
            r##"{
              "theme_version": 3,
              "title": { "decorations": [
                { "image": "assets/x.png", "color": "#ffffff", "anchor": "center",
                  "position": { "x": 0.0, "y": 0.0 }, "width": 10.0, "height": 10.0,
                  "opacity": 1.0, "layer": "front" }
              ] },
              "menus": { "chrome": {
                "decorations": [
                  { "image": "assets/x.png", "color": "#ffffff", "anchor": "center",
                    "position": { "x": 0.0, "y": 0.0 }, "width": 10.0, "height": 10.0,
                    "opacity": 1.0, "layer": "back" }
                ],
                "watermark": { "image": "assets/x.png", "position": { "x": 0.5, "y": 0.5 }, "width": 10.0, "opacity": 1.0 },
                "side_tab": {},
                "close_button": { "icon": "assets/x.png" }
              } },
              "captions": { "styles": { "default": {
                "outline": { "color": "#ffffff", "width": 1.0 },
                "shadow": { "color": "#ffffff" },
                "frame": { "image": "assets/x.png", "color": "#ffffff" }
              } } },
              "inserts": { "styles": { "plain": {
                "frame": "assets/x.png", "background": "#ffffff",
                "shadow": { "color": "#ffffff" }
              } } },
              "options": { "groups": [
                { "id": "g", "tab": "toggle", "title_key": "x", "column": 0,
                  "items": ["display.fullscreen"] }
              ] }
            }"##,
        )
        .unwrap()
    }

    fn value_at<'a>(value: &'a Value, path: &str) -> Option<&'a Value> {
        let mut current = value;
        for part in path.split('.') {
            if part.is_empty() {
                return None;
            }
            let (name, index) = if let Some(rest) = part.strip_prefix('[') {
                (part, Some(rest))
            } else if let Some(open) = part.find('[') {
                let rest = part.get(open + 1..)?.strip_suffix(']')?;
                (&part[..open], Some(rest))
            } else {
                (part, None)
            };
            if !name.is_empty() && !name.starts_with('[') {
                current = current.get(name)?;
            }
            if let Some(index) = index {
                let index = index.trim_end_matches(']').parse::<usize>().ok()?;
                current = current.get(index)?;
            }
        }
        Some(current)
    }

    fn screens_path_resolves(value: &Value, path: &str) -> bool {
        if let Some(index) = path.find("[]") {
            let base = &path[..index];
            let suffix = &path[index + 2..];
            if let Some(found) = value_at(value, base) {
                return suffix.is_empty() && found.is_array()
                    || (found.is_array()
                        && found.as_array().is_some_and(|items| {
                            items.iter().all(|item| {
                                value_at(item, suffix.trim_start_matches('.')).is_some()
                            })
                        }));
            }
            return false;
        }
        value_at(value, path).is_some()
    }

    fn assert_paths_resolve(label: &str, theme: &Theme, screens: Option<&Screens>) {
        let value = serde_json::to_value(theme).unwrap();
        for element in visual_elements(theme, screens) {
            for path in &element.theme_paths {
                assert!(
                    value_at(&value, path).is_some(),
                    "{label}: {} path `{path}` does not resolve",
                    element.id
                );
            }
        }
    }

    #[test]
    fn every_element_path_resolves_on_default_and_demo() {
        assert_paths_resolve("default", &Theme::default(), None);
        let screens = demo_screens();
        assert_paths_resolve("demo", &demo_theme(), Some(&screens));
    }

    #[test]
    fn every_id_is_unique() {
        let screens = demo_screens();
        for (label, theme, screens) in [
            ("default", Theme::default(), None),
            ("demo", demo_theme(), Some(&screens)),
            ("probe", probe_theme(), Some(&screens)),
        ] {
            let elements = visual_elements(&theme, screens);
            let ids: HashSet<&str> = elements.iter().map(|e| e.id.as_str()).collect();
            assert_eq!(ids.len(), elements.len(), "duplicate ids on {label}");
        }
        let mut extra = Vec::new();
        extra.extend(menu_button_elements(MAX_MENU_BUTTONS + 2));
        extra.extend(choice_elements(4));
        extra.push(hotspot_shape_element("shape"));
        let ids: HashSet<&str> = extra.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids.len(), extra.len());
    }

    #[test]
    fn every_popover_path_is_owned() {
        let screens = demo_screens();
        let mut elements = visual_elements(&Theme::default(), None);
        elements.extend(visual_elements(&demo_theme(), Some(&screens)));
        elements.extend(visual_elements(&probe_theme(), Some(&screens)));
        elements.extend(choice_elements(2));
        elements.push(hotspot_shape_element("x"));
        elements.extend(screen_id_elements(&screens));
        for element in elements {
            for path in &element.popover {
                assert!(
                    owns_path(&element, path),
                    "{} popover path `{path}` is not owned",
                    element.id
                );
            }
        }
    }

    #[test]
    fn keyed_helpers_resolve_ids_and_keep_paths() {
        let theme = probe_theme();
        let screens = demo_screens();
        let elements = visual_elements(&theme, Some(&screens));
        assert!(elements.iter().any(|e| e.id == "title.button.new_game"));
        assert!(elements.iter().any(|e| e.id == "game.quick.button.backlog"));
        assert!(elements.iter().any(|e| e.id == "game.caption.default"));
        assert!(elements.iter().any(|e| e.id == "game.insert.plain"));
        assert!(elements.iter().any(|e| e.id == "options.group.g"));
        assert!(elements.iter().any(|e| e.id == "title.decoration.0"));
        assert!(elements.iter().any(|e| e.id == "menus.chrome.watermark"));
        assert!(elements
            .iter()
            .any(|e| e.id == "extras.jukebox.track.crystal_cave"));
        assert!(elements.iter().any(|e| e.id == "splash.text.studio"));
        assert_eq!(
            visual_element("game.choice.2", &theme, Some(&screens))
                .unwrap()
                .id,
            "game.choice.2"
        );
        assert_eq!(
            visual_element("game.hotspots.shape.door", &theme, Some(&screens))
                .unwrap()
                .geometry,
            "hotspots.area_to_screen"
        );
    }

    #[test]
    fn asset_colour_paths_match_the_editor_form_fixture() {
        let fixture: ThemeFieldPaths = serde_json::from_str(include_str!(
            "../../vn-editor/ui/src/theme/theme-paths.json"
        ))
        .unwrap();
        let screens = demo_screens();
        let elements = visual_elements(&probe_theme(), Some(&screens));
        // Global screen/transition/audio fields genuinely have no visual
        // element; keep that exception explicit rather than silently skipped.
        let unowned_allowed = [
            ("screen.icon", "global window/screen setting"),
            ("screen.letterbox_color", "global screen scaling setting"),
            (
                "transitions.color",
                "transition defaults have no drawable element",
            ),
            (
                "dialogue.typewriter_sound.path",
                "audio asset has no visual element",
            ),
        ];
        for (path, kind) in [("image", &fixture.images), ("color", &fixture.colors)] {
            for fixture_path in kind {
                let owned = elements.iter().any(|e| owns_theme_path(e, fixture_path));
                let allowed = unowned_allowed.iter().any(|(p, _)| p == fixture_path);
                assert!(
                    owned || allowed,
                    "fixture {path} path `{fixture_path}` has no visual element owner"
                );
            }
        }
        for (path, _) in unowned_allowed {
            assert!(
                fixture
                    .images
                    .iter()
                    .chain(fixture.colors.iter())
                    .any(|p| p == path),
                "stale unowned-fixture allow-list entry `{path}`"
            );
            assert!(
                !elements.iter().any(|e| owns_theme_path(e, path)),
                "fixture path `{path}` gained an owner; remove the allow-list entry"
            );
        }
    }

    #[test]
    fn every_theme_path_and_popover_resolves_on_probe() {
        let theme = full_probe_theme();
        let screens = demo_screens();
        let theme_value = serde_json::to_value(&theme).unwrap();
        let screens_value = serde_json::to_value(&screens).unwrap();
        let mut elements = visual_elements(&theme, Some(&screens));
        elements.extend(choice_elements(2));
        elements.extend(menu_button_elements(1));
        elements.push(hotspot_shape_element("x"));
        for element in elements {
            for path in &element.theme_paths {
                assert!(
                    value_at(&theme_value, path).is_some(),
                    "{} theme_path `{path}` does not resolve on probe",
                    element.id
                );
            }
            for path in &element.popover {
                if owns_theme_path(&element, path) {
                    assert!(
                        value_at(&theme_value, path).is_some(),
                        "{} popover theme path `{path}` does not resolve on probe",
                        element.id
                    );
                } else if owns_screens_path(&element, path) {
                    assert!(
                        value_at(&screens_value, path).is_some(),
                        "{} popover screens path `{path}` does not resolve",
                        element.id
                    );
                } else {
                    panic!("{} popover path `{path}` has no owner", element.id);
                }
            }
            for field in element
                .move_fields
                .iter()
                .chain(element.resize_fields.iter())
            {
                assert!(
                    value_at(&theme_value, &field.path).is_some(),
                    "{} placement field `{}` does not resolve on probe",
                    element.id,
                    field.path
                );
            }
        }
    }

    #[test]
    fn every_screens_path_resolves_on_demo_screens() {
        let theme = demo_theme();
        let screens = demo_screens();
        let screens_value = serde_json::to_value(&screens).unwrap();
        for element in visual_elements(&theme, Some(&screens)) {
            for path in &element.screens_paths {
                assert!(
                    screens_path_resolves(&screens_value, path),
                    "{} screens_path `{path}` does not resolve on demo screens",
                    element.id
                );
            }
            for path in element
                .popover
                .iter()
                .filter(|path| owns_screens_path(&element, path))
            {
                assert!(
                    value_at(&screens_value, path).is_some(),
                    "{} screens popover `{path}` does not resolve on demo screens",
                    element.id
                );
            }
        }
    }

    #[test]
    fn save_slots_use_effective_grid_and_close_button_is_move_only() {
        let mut theme = Theme::default();
        theme.save_slots.layout = crate::theme::SaveLayout::Grid;
        theme.save_slots.columns = 1;
        theme.save_slots.rows = 1;
        theme.save_slots.grid.columns = 3;
        theme.save_slots.grid.rows = 1;
        assert_eq!(save_slot_elements(&theme).len(), 3);
        theme.save_slots.grid.columns = 0;
        theme.save_slots.grid.rows = 0;
        theme.save_slots.columns = 2;
        theme.save_slots.rows = 2;
        assert_eq!(save_slot_elements(&theme).len(), 4);
        let close = visual_element("menus.chrome.close_button", &probe_theme(), None).unwrap();
        assert!(close.resize_fields.is_empty());
        let slots = visual_element("save.slots", &theme, None).unwrap();
        assert!(slots
            .resize_fields
            .iter()
            .any(|field| field.path == "save_slots.grid.columns"));
        assert!(!slots
            .resize_fields
            .iter()
            .any(|field| field.path == "save_slots.columns"));
    }

    /// The save list has no place or size of its own: nothing the preview could
    /// write there. Cards keep what they had, with and without pages.
    #[test]
    fn a_save_list_offers_only_what_it_shows() {
        use crate::theme::SaveLayout;
        let paths = |fields: &[VisualField]| -> Vec<String> {
            fields.iter().map(|field| field.path.clone()).collect()
        };
        for (layout, pages, list) in [
            (SaveLayout::List, false, true),
            (SaveLayout::Grid, false, false),
            (SaveLayout::List, true, false),
            (SaveLayout::Grid, true, false),
        ] {
            let mut theme = Theme::default();
            theme.save_slots.layout = layout;
            theme.save_slots.pages.enabled = pages;
            let slots = visual_element("save.slots", &theme, None).unwrap();
            let slot = visual_element("save.slot.0", &theme, None).unwrap();
            assert!(slot.move_fields.is_empty() && slot.resize_fields.is_empty());
            assert!(owns_theme_path(&slots, "save_slots.card.background"));
            if list {
                assert!(slots.move_fields.is_empty() && slots.resize_fields.is_empty());
                for element in [&slots, &slot] {
                    assert_eq!(
                        element.popover,
                        [
                            "save_slots.layout",
                            "save_slots.thumbnail",
                            "save_slots.empty_align",
                            "save_slots.back_button"
                        ]
                    );
                    assert!(element.popover.iter().all(|p| owns_theme_path(element, p)));
                }
                assert_eq!(save_slot_elements(&theme).len(), MAX_LIST_SLOTS);
            } else {
                assert_eq!(paths(&slots.move_fields), ["save_slots.grid_positioning"]);
                assert_eq!(slots.resize_fields.len(), 4);
                assert!(slot.popover.contains(&"save_slots.card.image".to_string()));
            }
        }
    }

    #[test]
    fn base_registry_has_no_empty_ids_and_valid_geometry_keys() {
        let mut ids = BTreeSet::new();
        for element in base_elements() {
            assert!(!element.id.is_empty());
            assert!(element.id.starts_with(&format!("{}.", element.screen)));
            assert!(!element.geometry.is_empty());
            assert!(ids.insert(element.id), "duplicate base id");
        }
    }
}
