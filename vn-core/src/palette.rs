//! Pure "Add element" palette insertion helpers for wave 8 E v1.
//!
//! Each helper inserts an existing-format item with a deterministic unique id
//! and valid defaults, returning the updated value plus the `visual_elements`
//! registry id and the editor field path. Kinds that would need a format bump
//! return a plain "not supported yet" notice instead.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::model::Condition;
use crate::screens::{
    Achievement, CreditBlock, CreditSection, HelpRow, HelpSection, JukeboxTrack, Screens,
    SplashEntry,
};
use crate::theme::{
    Decoration, DecorationAnchor, DecorationLayer, Point, QuickAction, QuickButton, Theme,
    TitleAction, TitleButton,
};

pub const NOT_SUPPORTED_MESSAGE: &str = "Not supported yet";

pub type PaletteResult<T> = std::result::Result<T, String>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct ScreensInsertion {
    /// New `screens.json` value after inserting the item.
    pub value: Screens,
    /// Id of the inserted item, when the collection has ids.
    pub item_id: Option<String>,
    /// Registry element id from `visual_elements`.
    pub element_id: String,
    /// Editor field path (`splash[i]`, `achievements[i]`, ...).
    pub editor_path: String,
    pub created: bool,
    pub changed: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct ThemeInsertion {
    /// New theme value after inserting or re-showing the item.
    #[cfg_attr(feature = "ts", ts(type = "Record<string, unknown>"))]
    pub value: Theme,
    pub item_id: Option<String>,
    pub element_id: String,
    pub editor_path: String,
    pub created: bool,
    pub changed: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct NotSupported {
    pub kind: String,
    pub message: String,
}

/// Palette entries expressible with the current screens/theme formats.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum PaletteKind {
    Splash,
    HelpSection,
    HelpRow,
    CreditPage,
    CreditBlock,
    JukeboxTrack,
    Achievement,
    TitleButton,
    QuickButton,
    TitleDecoration,
    MenuChromeDecoration,
    CustomElement,
    NewScreen,
    Nvl,
    PerScreenElement,
}

impl PaletteKind {
    pub fn key(self) -> &'static str {
        match self {
            PaletteKind::Splash => "splash",
            PaletteKind::HelpSection => "help_section",
            PaletteKind::HelpRow => "help_row",
            PaletteKind::CreditPage => "credit_page",
            PaletteKind::CreditBlock => "credit_block",
            PaletteKind::JukeboxTrack => "jukebox_track",
            PaletteKind::Achievement => "achievement",
            PaletteKind::TitleButton => "title_button",
            PaletteKind::QuickButton => "quick_button",
            PaletteKind::TitleDecoration => "title_decoration",
            PaletteKind::MenuChromeDecoration => "menu_chrome_decoration",
            PaletteKind::CustomElement => "custom_element",
            PaletteKind::NewScreen => "new_screen",
            PaletteKind::Nvl => "nvl",
            PaletteKind::PerScreenElement => "per_screen_element",
        }
    }

    pub fn from_key(key: &str) -> Option<Self> {
        Some(match key {
            "splash" => PaletteKind::Splash,
            "help_section" => PaletteKind::HelpSection,
            "help_row" => PaletteKind::HelpRow,
            "credit_page" => PaletteKind::CreditPage,
            "credit_block" => PaletteKind::CreditBlock,
            "jukebox_track" => PaletteKind::JukeboxTrack,
            "achievement" => PaletteKind::Achievement,
            "title_button" => PaletteKind::TitleButton,
            "quick_button" => PaletteKind::QuickButton,
            "title_decoration" => PaletteKind::TitleDecoration,
            "menu_chrome_decoration" => PaletteKind::MenuChromeDecoration,
            "custom_element" => PaletteKind::CustomElement,
            "new_screen" => PaletteKind::NewScreen,
            "nvl" => PaletteKind::Nvl,
            "per_screen_element" => PaletteKind::PerScreenElement,
            _ => return None,
        })
    }

    pub fn is_supported(self) -> bool {
        !matches!(
            self,
            PaletteKind::CustomElement
                | PaletteKind::NewScreen
                | PaletteKind::Nvl
                | PaletteKind::PerScreenElement
        )
    }
}

/// Plain notice for palette kinds that need a format change.
pub fn not_supported_yet(kind: &str) -> NotSupported {
    NotSupported {
        kind: kind.to_string(),
        message: NOT_SUPPORTED_MESSAGE.to_string(),
    }
}

/// `Some(notice)` for kinds that require a format change, `None` otherwise.
pub fn unsupported_kind(kind: PaletteKind) -> Option<NotSupported> {
    (!kind.is_supported()).then(|| not_supported_yet(kind.key()))
}

fn slugify(value: &str) -> String {
    let mut out = String::new();
    let mut separator = false;
    for ch in value.chars() {
        if ch.is_ascii_alphanumeric() {
            if separator && !out.is_empty() {
                out.push('_');
            }
            out.push(ch.to_ascii_lowercase());
            separator = false;
        } else {
            separator = true;
        }
    }
    if out.is_empty() {
        "item".into()
    } else {
        out
    }
}

fn fresh_id(title: &str, used: &BTreeSet<String>) -> String {
    let base = slugify(title);
    if !used.contains(&base) {
        return base;
    }
    let mut suffix = 2;
    loop {
        let candidate = format!("{base}_{suffix}");
        if !used.contains(&candidate) {
            return candidate;
        }
        suffix += 1;
    }
}

fn used_screen_ids(screens: &Screens) -> BTreeSet<String> {
    let mut used = BTreeSet::new();
    for id in screens
        .splash
        .iter()
        .map(|item| item.id.as_str())
        .chain(screens.help.iter().map(|item| item.id.as_str()))
        .chain(screens.credits.iter().map(|item| item.id.as_str()))
        .chain(screens.jukebox.tracks.iter().map(|item| item.id.as_str()))
        .chain(screens.achievements.iter().map(|item| item.id.as_str()))
    {
        used.insert(id.to_string());
    }
    used
}

pub fn insert_splash(screens: &Screens) -> ScreensInsertion {
    let mut next = screens.clone();
    let used = used_screen_ids(&next);
    let id = fresh_id("New splash message", &used);
    let index = next.splash.len();
    let entry = SplashEntry {
        id: id.clone(),
        text: "New splash message".into(),
        ..Default::default()
    };
    next.splash.push(entry);
    ScreensInsertion {
        value: next,
        item_id: Some(id.clone()),
        element_id: format!("splash.text.{id}"),
        editor_path: format!("splash[{index}]"),
        created: true,
        changed: true,
    }
}

pub fn insert_help_section(screens: &Screens) -> ScreensInsertion {
    let mut next = screens.clone();
    let used = used_screen_ids(&next);
    let id = fresh_id("New help section", &used);
    let index = next.help.len();
    let section = HelpSection {
        id: id.clone(),
        title: "New help section".into(),
        rows: vec![HelpRow {
            keys: "Enter".into(),
            action: "Continue".into(),
        }],
    };
    next.help.push(section);
    ScreensInsertion {
        value: next,
        item_id: Some(id.clone()),
        element_id: format!("help.section.{id}"),
        editor_path: format!("help[{index}]"),
        created: true,
        changed: true,
    }
}

pub fn insert_help_row(screens: &Screens, section_index: usize) -> PaletteResult<ScreensInsertion> {
    let mut next = screens.clone();
    let Some(section) = next.help.get_mut(section_index) else {
        return Err(format!(
            "help section index {section_index} is out of range"
        ));
    };
    let section_id = section.id.clone();
    let row_index = section.rows.len();
    let row = HelpRow {
        keys: "Enter".into(),
        action: "Continue".into(),
    };
    section.rows.push(row);
    Ok(ScreensInsertion {
        value: next,
        item_id: None,
        element_id: format!("help.section.{section_id}"),
        editor_path: format!("help[{section_index}].rows[{row_index}]"),
        created: true,
        changed: true,
    })
}

pub fn insert_credit_page(screens: &Screens) -> ScreensInsertion {
    let mut next = screens.clone();
    let used = used_screen_ids(&next);
    let id = fresh_id("New credits page", &used);
    let index = next.credits.len();
    let page = CreditSection {
        id: id.clone(),
        title: "New credits page".into(),
        sections: vec![CreditBlock {
            heading: "Heading".into(),
            body: "Body text".into(),
        }],
    };
    next.credits.push(page);
    ScreensInsertion {
        value: next,
        item_id: Some(id.clone()),
        element_id: format!("extras.credits.{id}"),
        editor_path: format!("credits[{index}]"),
        created: true,
        changed: true,
    }
}

pub fn insert_credit_block(
    screens: &Screens,
    page_index: usize,
) -> PaletteResult<ScreensInsertion> {
    let mut next = screens.clone();
    let Some(page) = next.credits.get_mut(page_index) else {
        return Err(format!("credits page index {page_index} is out of range"));
    };
    let page_id = page.id.clone();
    let block_index = page.sections.len();
    page.sections.push(CreditBlock {
        heading: "Heading".into(),
        body: "Body text".into(),
    });
    Ok(ScreensInsertion {
        value: next,
        item_id: None,
        element_id: format!("extras.credits.{page_id}"),
        editor_path: format!("credits[{page_index}].sections[{block_index}]"),
        created: true,
        changed: true,
    })
}

pub fn insert_jukebox_track(screens: &Screens, asset: &str) -> PaletteResult<ScreensInsertion> {
    if asset.trim().is_empty() {
        return Err("a new jukebox track needs an audio asset".into());
    }
    let mut next = screens.clone();
    let used = used_screen_ids(&next);
    let id = fresh_id("New track", &used);
    let index = next.jukebox.tracks.len();
    next.jukebox.tracks.push(JukeboxTrack {
        id: id.clone(),
        title: "New track".into(),
        asset: asset.to_string(),
        r#loop: true,
        requires_achievement: None,
    });
    Ok(ScreensInsertion {
        value: next,
        item_id: Some(id.clone()),
        element_id: format!("extras.jukebox.track.{id}"),
        editor_path: format!("jukebox.tracks[{index}]"),
        created: true,
        changed: true,
    })
}

pub fn insert_achievement(screens: &Screens) -> ScreensInsertion {
    let mut next = screens.clone();
    let used = used_screen_ids(&next);
    let id = fresh_id("New achievement", &used);
    let index = next.achievements.len();
    next.achievements.push(Achievement {
        id: id.clone(),
        title: "New achievement".into(),
        description: "Describe this achievement.".into(),
        hidden: false,
        icon: None,
        condition: Condition::default(),
    });
    ScreensInsertion {
        value: next,
        item_id: Some(id.clone()),
        element_id: format!("extras.achievement.{id}"),
        editor_path: format!("achievements[{index}]"),
        created: true,
        changed: true,
    }
}

fn default_decoration() -> Decoration {
    Decoration {
        image: None,
        color: Some("#e0a060".into()),
        anchor: DecorationAnchor::Center,
        position: Point { x: 0.5, y: 0.5 },
        width: 200.0,
        height: 200.0,
        opacity: 0.35,
        layer: DecorationLayer::Front,
        slice: None,
    }
}

pub fn insert_title_decoration(theme: &Theme) -> ThemeInsertion {
    let mut next = theme.clone();
    let index = next.title.decorations.len();
    next.title.decorations.push(default_decoration());
    ThemeInsertion {
        value: next,
        item_id: None,
        element_id: format!("title.decoration.{index}"),
        editor_path: format!("title.decorations[{index}]"),
        created: true,
        changed: true,
    }
}

pub fn insert_menu_chrome_decoration(theme: &Theme) -> ThemeInsertion {
    let mut next = theme.clone();
    let index = next.menus.chrome.decorations.len();
    next.menus.chrome.decorations.push(default_decoration());
    ThemeInsertion {
        value: next,
        item_id: None,
        element_id: format!("menus.chrome.decoration.{index}"),
        editor_path: format!("menus.chrome.decorations[{index}]"),
        created: true,
        changed: true,
    }
}

fn action_key<T: Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|value| value.as_str().map(str::to_string))
        .unwrap_or_default()
}

pub fn title_action_from_key(key: &str) -> Option<TitleAction> {
    serde_json::from_value(Value::String(key.to_string())).ok()
}

pub fn quick_action_from_key(key: &str) -> Option<QuickAction> {
    serde_json::from_value(Value::String(key.to_string())).ok()
}

pub fn insert_title_button(theme: &Theme, action: TitleAction) -> ThemeInsertion {
    let mut next = theme.clone();
    let key = action_key(&action);
    let element_id = format!("title.button.{key}");
    if let Some(index) = next
        .title
        .buttons
        .iter()
        .position(|button| button.action == action)
    {
        let changed = !next.title.buttons[index].show;
        if changed {
            next.title.buttons[index].show = true;
        }
        return ThemeInsertion {
            value: next,
            item_id: Some(key),
            element_id,
            editor_path: format!("title.buttons[{index}]"),
            created: false,
            changed,
        };
    }
    let index = next.title.buttons.len();
    next.title.buttons.push(TitleButton {
        action,
        label: None,
        show: true,
    });
    ThemeInsertion {
        value: next,
        item_id: Some(key),
        element_id,
        editor_path: format!("title.buttons[{index}]"),
        created: true,
        changed: true,
    }
}

pub fn insert_quick_button(theme: &Theme, action: QuickAction) -> ThemeInsertion {
    let mut next = theme.clone();
    let key = action_key(&action);
    let element_id = format!("game.quick.button.{key}");
    if let Some(index) = next
        .quick_bar
        .buttons
        .iter()
        .position(|button| button.action == action)
    {
        let changed = !next.quick_bar.buttons[index].show;
        if changed {
            next.quick_bar.buttons[index].show = true;
        }
        return ThemeInsertion {
            value: next,
            item_id: Some(key),
            element_id,
            editor_path: format!("quick_bar.buttons[{index}]"),
            created: false,
            changed,
        };
    }
    let index = next.quick_bar.buttons.len();
    next.quick_bar.buttons.push(QuickButton {
        action,
        label: None,
        show: true,
    });
    ThemeInsertion {
        value: next,
        item_id: Some(key),
        element_id,
        editor_path: format!("quick_bar.buttons[{index}]"),
        created: true,
        changed: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::screens;
    use crate::theme;
    use crate::validate::{AssetIndex, Severity};

    fn demo_screens() -> Screens {
        Screens::from_json(include_str!("../../examples/demo/screens.json")).unwrap()
    }

    fn demo_theme() -> Theme {
        Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap()
    }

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

    fn project() -> crate::Project {
        crate::Project::from_files(std::collections::BTreeMap::<String, String>::from([
            (
                "project.json".into(),
                r#"{"format_version":7,"title":"Demo","start_scene":"start","variables":[{"id":"met_anna","kind":"bool","default":false},{"id":"hall_visited","kind":"bool","default":false}]}"#.into(),
            ),
            (
                "scenes/start.json".into(),
                r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.into(),
            ),
        ]))
        .unwrap()
    }

    fn assert_valid_screens(result: &ScreensInsertion) {
        let project = project();
        let assets = demo_assets();
        let issues = screens::validate(&result.value, &project, &assets);
        let errors: Vec<_> = issues
            .iter()
            .filter(|issue| issue.severity == Severity::Error)
            .collect();
        assert!(
            errors.is_empty(),
            "screens errors after insert {}: {:?}",
            result.editor_path,
            errors
        );
    }

    #[test]
    fn splash_ids_are_deterministic_unique_and_validate() {
        let first = insert_splash(&demo_screens());
        let second = insert_splash(&first.value);
        assert_eq!(first.item_id.as_deref(), Some("new_splash_message"));
        assert_eq!(second.item_id.as_deref(), Some("new_splash_message_2"));
        assert_eq!(first.element_id, "splash.text.new_splash_message");
        assert_eq!(
            first.editor_path,
            format!("splash[{}]", first.value.splash.len() - 1)
        );
        assert!(first.created && first.changed);
        assert_valid_screens(&first);
        assert_valid_screens(&second);
        let canonical = second.value.to_json().unwrap();
        assert_eq!(Screens::from_json(&canonical).unwrap(), second.value);
        assert!(canonical.contains("new_splash_message_2"));
    }

    #[test]
    fn help_section_and_row_insert_and_validate() {
        let inserted = insert_help_section(&demo_screens());
        assert_eq!(inserted.item_id.as_deref(), Some("new_help_section"));
        assert_eq!(inserted.element_id, "help.section.new_help_section");
        assert_valid_screens(&inserted);
        let section_index = inserted.value.help.len() - 1;
        let row = insert_help_row(&inserted.value, section_index).unwrap();
        assert_eq!(row.item_id, None);
        assert_eq!(row.element_id, "help.section.new_help_section");
        assert_eq!(row.editor_path, format!("help[{section_index}].rows[1]"));
        assert!(row.created && row.changed);
        assert_valid_screens(&row);
        assert!(insert_help_row(&inserted.value, 999).is_err());
    }

    #[test]
    fn credit_page_and_block_insert_and_validate() {
        let inserted = insert_credit_page(&demo_screens());
        assert_eq!(inserted.item_id.as_deref(), Some("new_credits_page"));
        assert_eq!(inserted.element_id, "extras.credits.new_credits_page");
        assert_valid_screens(&inserted);
        let page_index = inserted.value.credits.len() - 1;
        let block = insert_credit_block(&inserted.value, page_index).unwrap();
        assert_eq!(block.element_id, "extras.credits.new_credits_page");
        assert_eq!(
            block.editor_path,
            format!("credits[{page_index}].sections[1]")
        );
        assert!(block.created && block.changed);
        assert_valid_screens(&block);
        assert!(insert_credit_block(&inserted.value, 999).is_err());
    }

    #[test]
    fn jukebox_track_and_achievement_insert_and_validate() {
        let track = insert_jukebox_track(&demo_screens(), "assets/audio/theme.ogg").unwrap();
        assert_eq!(track.item_id.as_deref(), Some("new_track"));
        assert_eq!(track.element_id, "extras.jukebox.track.new_track");
        assert_valid_screens(&track);
        let second = insert_jukebox_track(&track.value, "assets/audio/theme.ogg").unwrap();
        assert_eq!(second.item_id.as_deref(), Some("new_track_2"));
        assert_valid_screens(&second);
        assert!(insert_jukebox_track(&demo_screens(), " ").is_err());

        let achievement = insert_achievement(&demo_screens());
        assert_eq!(achievement.item_id.as_deref(), Some("new_achievement"));
        assert_eq!(achievement.element_id, "extras.achievement.new_achievement");
        assert_valid_screens(&achievement);
        let canonical = achievement.value.to_json().unwrap();
        assert_eq!(Screens::from_json(&canonical).unwrap(), achievement.value);
    }

    #[test]
    fn decorations_insert_and_theme_validates() {
        let assets = demo_assets();
        let title = insert_title_decoration(&demo_theme());
        assert_eq!(
            title.element_id,
            format!(
                "title.decoration.{}",
                title.value.title.decorations.len() - 1
            )
        );
        assert_eq!(
            title.editor_path,
            format!(
                "title.decorations[{}]",
                title.value.title.decorations.len() - 1
            )
        );
        assert!(title.created && title.changed);
        assert!(theme::validate(&title.value, &assets).is_empty());
        let canonical = title.value.to_json().unwrap();
        assert_eq!(Theme::from_json(&canonical).unwrap(), title.value);

        let chrome = insert_menu_chrome_decoration(&title.value);
        assert_eq!(
            chrome.element_id,
            format!(
                "menus.chrome.decoration.{}",
                chrome.value.menus.chrome.decorations.len() - 1
            )
        );
        assert_eq!(
            chrome.editor_path,
            format!(
                "menus.chrome.decorations[{}]",
                chrome.value.menus.chrome.decorations.len() - 1
            )
        );
        assert!(theme::validate(&chrome.value, &assets).is_empty());
    }

    #[test]
    fn title_and_quick_buttons_show_hidden_and_never_duplicate() {
        let assets = demo_assets();
        let mut hidden = Theme::default();
        let quit_index = hidden
            .title
            .buttons
            .iter()
            .position(|b| b.action == TitleAction::Quit)
            .unwrap();
        hidden.title.buttons[quit_index].show = false;
        let backlog_index = hidden
            .quick_bar
            .buttons
            .iter()
            .position(|b| b.action == QuickAction::Backlog)
            .unwrap();
        hidden.quick_bar.buttons[backlog_index].show = false;

        let title = insert_title_button(&hidden, TitleAction::Quit);
        assert!(!title.created);
        assert!(title.changed);
        assert_eq!(title.item_id.as_deref(), Some("quit"));
        assert_eq!(title.element_id, "title.button.quit");
        assert_eq!(title.editor_path, format!("title.buttons[{quit_index}]"));
        assert_eq!(
            title
                .value
                .title
                .buttons
                .iter()
                .filter(|b| b.action == TitleAction::Quit)
                .count(),
            1
        );
        assert!(title
            .value
            .title
            .buttons
            .iter()
            .any(|b| b.action == TitleAction::Quit && b.show));
        assert!(theme::validate(&title.value, &assets).is_empty());
        let again = insert_title_button(&title.value, TitleAction::Quit);
        assert!(!again.created && !again.changed);

        let appended = insert_title_button(&title.value, TitleAction::Help);
        assert!(appended.created && appended.changed);
        assert_eq!(appended.element_id, "title.button.help");
        assert_eq!(
            appended.editor_path,
            format!("title.buttons[{}]", title.value.title.buttons.len())
        );
        assert_eq!(
            appended
                .value
                .title
                .buttons
                .iter()
                .filter(|b| b.action == TitleAction::Help)
                .count(),
            1
        );
        assert!(theme::validate(&appended.value, &assets).is_empty());

        let quick = insert_quick_button(&hidden, QuickAction::Backlog);
        assert!(!quick.created && quick.changed);
        assert_eq!(quick.element_id, "game.quick.button.backlog");
        assert_eq!(
            quick.editor_path,
            format!("quick_bar.buttons[{backlog_index}]")
        );
        assert_eq!(
            quick
                .value
                .quick_bar
                .buttons
                .iter()
                .filter(|b| b.action == QuickAction::Backlog)
                .count(),
            1
        );
        assert!(theme::validate(&quick.value, &assets).is_empty());
        let appended_quick = insert_quick_button(&quick.value, QuickAction::Hint);
        assert!(appended_quick.created && appended_quick.changed);
        assert_eq!(appended_quick.element_id, "game.quick.button.hint");
        assert!(theme::validate(&appended_quick.value, &assets).is_empty());
    }

    #[test]
    fn unsupported_kinds_return_plain_not_supported_result() {
        for kind in [
            PaletteKind::CustomElement,
            PaletteKind::NewScreen,
            PaletteKind::Nvl,
            PaletteKind::PerScreenElement,
        ] {
            let notice = unsupported_kind(kind).unwrap();
            assert_eq!(notice.kind, kind.key());
            assert_eq!(notice.message, "Not supported yet");
            assert!(!kind.is_supported());
        }
        assert!(unsupported_kind(PaletteKind::Splash).is_none());
        assert_eq!(PaletteKind::from_key("nvl"), Some(PaletteKind::Nvl));
        assert_eq!(PaletteKind::from_key("bogus"), None);
        assert_eq!(
            not_supported_yet("custom_element").message,
            "Not supported yet"
        );
    }

    #[test]
    fn demo_fixture_inserts_all_supported_kinds_and_stays_valid() {
        let mut screens = demo_screens();
        let mut theme = demo_theme();
        let assets = demo_assets();
        screens = insert_splash(&screens).value;
        screens = insert_help_section(&screens).value;
        screens = insert_help_row(&screens, 0).unwrap().value;
        screens = insert_credit_page(&screens).value;
        screens = insert_credit_block(&screens, 0).unwrap().value;
        screens = insert_jukebox_track(&screens, "assets/audio/theme.ogg")
            .unwrap()
            .value;
        screens = insert_achievement(&screens).value;
        theme = insert_title_decoration(&theme).value;
        theme = insert_menu_chrome_decoration(&theme).value;
        theme = insert_title_button(&theme, TitleAction::Quit).value;
        theme = insert_quick_button(&theme, QuickAction::Hint).value;
        assert!(screens::validate(&screens, &project(), &assets)
            .iter()
            .all(|issue| issue.severity != Severity::Error));
        assert!(theme::validate(&theme, &assets).is_empty());
        let screens_json = screens.to_json().unwrap();
        let theme_json = theme.to_json().unwrap();
        assert_eq!(Screens::from_json(&screens_json).unwrap(), screens);
        assert_eq!(Theme::from_json(&theme_json).unwrap(), theme);
    }
}
