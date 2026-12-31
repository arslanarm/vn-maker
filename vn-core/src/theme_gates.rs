//! Which theme fields came with which template gate.
//!
//! A player refuses a theme with a key it doesn't know, whatever its value.
//! Export refuses such a player; the editor's preview shows the game without
//! those fields instead ([`theme_for_player`]) and says which settings are
//! missing. Both take the gates and their versions from [`THEME_GATES`].

use std::collections::BTreeMap;

use serde_json::Value;

use crate::theme::Theme;

/// What one version of a gate brought to the theme.
pub struct ThemeGate {
    /// Name in `template.json` without `_version`.
    pub gate: &'static str,
    /// Version of the gate that reads `fields`. A gate that grows gets another
    /// row with the new version and only the new fields.
    pub version: u32,
    /// Paths as in [`crate::settings_schema`]: `*` is any key, `[]` any item.
    /// A field that older players read too, for something else, is not here
    /// even when the gate needs it (the slider pictures of `drawn_details`).
    pub fields: &'static [&'static str],
    /// The game looks different without the fields: export needs the gate, and
    /// the preview names it. The fields go even when this is false.
    pub in_use: fn(&Theme) -> bool,
}

/// In the order the preview's note names them.
pub const THEME_GATES: [ThemeGate; 18] = [
    ThemeGate {
        gate: "player_fonts",
        version: 1,
        fields: &[
            "fonts.player_choices[].path",
            "fonts.player_choices[].license",
            "fonts.player_choices[].bold",
            "fonts.player_choices[].italic",
            "fonts.player_choices[].bold_italic",
        ],
        in_use: Theme::has_player_fonts,
    },
    ThemeGate {
        gate: "placement",
        version: 1,
        fields: &[
            "toasts",
            "dialogue.box.positioning",
            "dialogue.continue_indicator.positioning",
            "quick_bar.positioning",
            "title.logo_positioning",
            "title.title_positioning",
            "title.subtitle_positioning",
            "save_slots.grid_positioning",
        ],
        in_use: Theme::has_placement,
    },
    ThemeGate {
        gate: "caption_styling",
        version: 1,
        fields: &[
            "captions.styles.*.letter_spacing",
            "captions.styles.*.line_spacing",
            "captions.styles.*.align",
            "captions.styles.*.outline",
            "captions.styles.*.shadow",
        ],
        in_use: Theme::has_caption_styling,
    },
    ThemeGate {
        gate: "hotspot_styling",
        version: 1,
        fields: &[
            "hotspots.tooltip.style.font",
            "hotspots.tooltip.style.line_spacing",
            "hotspots.tooltip.max_width",
            "hotspots.progress.background",
            "hotspots.progress.opacity",
            "hotspots.progress.style.font",
            "hotspots.outline.opacity",
        ],
        in_use: Theme::has_hotspot_styling,
    },
    ThemeGate {
        gate: "credits_styling",
        version: 1,
        fields: &[
            "extras.credits.heading_style.line_spacing",
            "extras.credits.body_style.line_spacing",
        ],
        in_use: Theme::has_credits_styling,
    },
    ThemeGate {
        gate: "drawn_details",
        version: 1,
        // Older players draw the slider pictures on the Music tab.
        fields: &[
            "menus.slider.settings_art",
            "menus.checkbox.knob_on_image",
            "menus.checkbox.knob_off_image",
            "menus.checkbox.knob_hover_image",
            "extras.achievements.card.thumb.frame_image",
        ],
        in_use: Theme::has_drawn_details,
    },
    ThemeGate {
        gate: "credits_autoscroll",
        version: 1,
        fields: &["extras.credits.auto_scroll"],
        in_use: Theme::has_credits_autoscroll,
    },
    ThemeGate {
        gate: "title_divider",
        version: 1,
        fields: &["title.divider"],
        in_use: Theme::has_title_divider,
    },
    ThemeGate {
        gate: "control_sounds",
        version: 1,
        fields: &["menus.control_sounds"],
        in_use: Theme::has_control_sounds,
    },
    ThemeGate {
        gate: "quick_tooltip_strings",
        version: 1,
        fields: &[
            "strings.quick.back_tooltip",
            "strings.quick.backlog_tooltip",
            "strings.quick.skip_tooltip",
            "strings.quick.auto_tooltip",
            "strings.quick.save_tooltip",
            "strings.quick.load_tooltip",
            "strings.quick.quicksave_tooltip",
            "strings.quick.quickload_tooltip",
            "strings.quick.settings_tooltip",
            "strings.quick.show_hotspots_tooltip",
            "strings.quick.hint_tooltip",
        ],
        in_use: Theme::has_quick_tooltip_strings,
    },
    ThemeGate {
        gate: "asset_credits_screen",
        version: 1,
        fields: &[
            "extras.credits.asset_credits",
            "strings.headings.asset_credits",
            "strings.headings.other_licences",
        ],
        // Export also asks whether the page has lines.
        in_use: |theme| theme.extras.credits.asset_credits,
    },
    ThemeGate {
        gate: "empty_slot_align",
        version: 1,
        fields: &["save_slots.empty_align"],
        in_use: Theme::has_empty_slot_align,
    },
    ThemeGate {
        gate: "text_colors",
        version: 1,
        fields: &[
            "menus.slider.value_color",
            "title.button.text_colors",
            "menus.button.text_colors",
            "menus.chrome.side_tab.style.text_colors",
            "menus.chrome.close_button.style.text_colors",
            "quick_bar.button.text_colors",
            "quick_bar.drawer.handle.style.text_colors",
            "choices.button.text_colors",
            "save_slots.pages.page_arrows.text_colors",
            "options.tabs.style.text_colors",
            "extras.tabs.style.text_colors",
            "extras.jukebox.transport_style.text_colors",
            "help.tabs.style.text_colors",
            "hotspots.hint_button.style.text_colors",
            "hotspots.hint_button.hover.text_colors",
            "hotspots.hint_button.disabled.text_colors",
        ],
        in_use: Theme::has_text_colors,
    },
    ThemeGate {
        gate: "save_back_button",
        version: 1,
        fields: &["save_slots.back_button"],
        in_use: Theme::has_save_back_button,
    },
    ThemeGate {
        gate: "menu_line_color",
        version: 1,
        fields: &["menus.line_color"],
        in_use: Theme::has_menu_line_color,
    },
    ThemeGate {
        gate: "choice_hint",
        version: 1,
        fields: &["strings.hints.choice"],
        in_use: Theme::has_choice_hint,
    },
    ThemeGate {
        gate: "quick_word_margin",
        version: 1,
        fields: &["quick_bar.word_margin"],
        in_use: Theme::has_quick_word_margin,
    },
    ThemeGate {
        gate: "choice_last_line",
        version: 1,
        fields: &["choices.keep_last_line"],
        in_use: Theme::has_choice_last_line,
    },
];

/// Version of `gate` this theme needs, 0 for none.
pub fn needed_version(theme: &Theme, gate: &str) -> u32 {
    debug_assert!(THEME_GATES.iter().any(|row| row.gate == gate), "{gate}");
    THEME_GATES
        .iter()
        .filter(|row| row.gate == gate && (row.in_use)(theme))
        .map(|row| row.version)
        .max()
        .unwrap_or(0)
}

/// The gates a player has in a version older than the theme format, with the
/// version it has. `held` reads one gate of its `template.json` (0 = absent).
/// Empty for a current player.
pub fn gates_behind(held: impl Fn(&str) -> u32) -> BTreeMap<String, u32> {
    THEME_GATES
        .iter()
        .map(|row| (row, held(row.gate)))
        .filter(|(row, version)| *version < row.version)
        .map(|(row, version)| (row.gate.to_string(), version))
        .collect()
}

/// A theme as an older player can read it.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct PlayerTheme {
    pub theme: String,
    /// Gates of the left out fields that change the game, in table order.
    pub left_out: Vec<&'static str>,
}

/// `text` without the fields that the player with these [`gates_behind`]
/// doesn't know. With none behind, or a theme that is wrong in itself, the text
/// comes back as it is: the mistake is reported as always.
pub fn theme_for_player(text: &str, behind: &BTreeMap<String, u32>) -> PlayerTheme {
    let as_is = || PlayerTheme {
        theme: text.to_string(),
        left_out: Vec::new(),
    };
    if behind.is_empty() {
        return as_is();
    }
    let (Ok(theme), Ok(mut value)) = (Theme::from_json(text), serde_json::from_str(text)) else {
        return as_is();
    };
    let mut left_out = Vec::new();
    for row in &THEME_GATES {
        if behind.get(row.gate).is_none_or(|held| *held >= row.version) {
            continue;
        }
        for field in row.fields {
            remove_field(&mut value, field);
        }
        if (row.in_use)(&theme) && !left_out.contains(&row.gate) {
            left_out.push(row.gate);
        }
    }
    PlayerTheme {
        theme: value.to_string(),
        left_out,
    }
}

fn remove_field(value: &mut Value, path: &str) {
    let Some((first, rest)) = path.split_once('.') else {
        if let Some(object) = value.as_object_mut() {
            object.remove(path);
        }
        return;
    };
    if first == "*" {
        for child in value
            .as_object_mut()
            .into_iter()
            .flat_map(|o| o.values_mut())
        {
            remove_field(child, rest);
        }
    } else if let Some(list) = first.strip_suffix("[]") {
        for item in value
            .get_mut(list)
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            remove_field(item, rest);
        }
    } else if let Some(child) = value.get_mut(first) {
        remove_field(child, rest);
    }
}
