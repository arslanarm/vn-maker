//! A game that wears an earlier version of a built-in style (#82baaisc).
//!
//! The project does not say which style was applied, so the style is known by
//! its own values: the ones neither another built-in style nor the default look
//! has. Below `ENOUGH` of them nothing is guessed.
//!
//! "Use the new version" changes only what the versions differ in, and only
//! where the artist changed nothing: words and all that lies under them are one
//! group (`groups`), which takes the new version as a whole or not at all.

use std::sync::OnceLock;

use serde::Serialize;
use serde_json::{Map, Value};

use crate::style::{bundled_presets, merge_theme_patch, StylePreset};
use crate::theme::{OptionsLayout, Theme};

/// The version before #vc6auts6. When a built-in style changes again, its file
/// here is replaced by the one that shipped last.
const PREVIOUS: [&str; 6] = [
    include_str!("../../presets/previous/classic_night.vnstyle.json"),
    include_str!("../../presets/previous/paper.vnstyle.json"),
    include_str!("../../presets/previous/high_contrast.vnstyle.json"),
    include_str!("../../presets/previous/warm_ink.vnstyle.json"),
    include_str!("../../presets/previous/mono.vnstyle.json"),
    include_str!("../../presets/previous/arcade_blue.vnstyle.json"),
];

/// How many in a hundred of a style's own values a game must have.
const ENOUGH: usize = 80;

/// The built-in style a changed or earlier look comes from.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StyleOrigin {
    pub id: String,
    /// The artist changed something the style sets.
    pub edited: bool,
    /// The look with the new version, when there is something to take from it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update: Option<StyleUpdate>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StyleUpdate {
    pub theme: Theme,
    /// What the artist changed and the new version therefore leaves alone:
    /// names of elements (`element`), each once.
    pub kept: Vec<&'static str>,
}

struct Version {
    old: StylePreset,
    new: StylePreset,
    /// The default look with each version.
    old_look: Value,
    new_look: Value,
    /// Fields whose value only this style has, the same in both versions.
    own: Vec<String>,
    /// Single fields the versions differ in, by the groups they are in.
    changes: Vec<Vec<String>>,
}

impl Version {
    /// The artist changed something at `path`. A field this style never sets
    /// may be left from the look before it: that is no change.
    fn edited(&self, now: &Value, path: &str) -> bool {
        let mut fields = Vec::new();
        leaves(at(now, path), path, &mut fields);
        leaves(at(&self.old_look, path), path, &mut fields);
        fields.iter().any(|field| {
            let left_over =
                at(&self.old.theme, field).is_null() && at(&self.new.theme, field).is_null();
            !left_over && !same(at(now, field), at(&self.old_look, field))
        })
    }

    /// The new words can't be trusted over this: a title picture of the game's
    /// own, when the version label is shown right on it, or buttons of another kind (words only, in a box) than the style
    /// was drawn for. The style sets neither, so this isn't called an edit.
    fn unfit(&self, now: &Value, path: &str, changes: &[String]) -> bool {
        // A new fill alone suits both kinds, but for the tabs of Settings,
        // which get their first look (`preset_contrast` checks every button).
        let colours = || {
            path.starts_with("options.")
                || changes
                    .iter()
                    .any(|field| field.contains(".text_colors") || field.contains(".text."))
        };
        let on_picture = || at(now, "title.version_label.show") == &Value::Bool(true);
        ((path == "title.background" && on_picture()) || (path.ends_with(".variant") && colours()))
            && !same(at(now, path), at(&self.old_look, path))
    }

    /// The single fields at the paths of a group the versions differ in.
    fn changes(&self, group: &[String]) -> Vec<String> {
        let mut fields = Vec::new();
        for path in group {
            leaves(at(&self.old_look, path), path, &mut fields);
            leaves(at(&self.new_look, path), path, &mut fields);
        }
        fields.sort();
        fields.dedup();
        fields.retain(|field| !same(at(&self.old_look, field), at(&self.new_look, field)));
        fields
    }
}

/// The theme as JSON with every field, the Settings screen written out.
fn look(theme: &Theme) -> Value {
    let mut theme = theme.clone();
    theme.options.get_or_insert_with(OptionsLayout::built_in);
    serde_json::to_value(theme).expect("a theme is JSON")
}

/// A field that is not written is the same as an empty one.
fn at<'a>(value: &'a Value, path: &str) -> &'a Value {
    path.split('.')
        .try_fold(value, |node, key| node.get(key))
        .unwrap_or(&Value::Null)
}

fn same(a: &Value, b: &Value) -> bool {
    let empty = |value: &Value| {
        value.is_null()
            || value
                .as_object()
                .is_some_and(|map| map.values().all(Value::is_null))
    };
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => x
            .keys()
            .chain(y.keys())
            .all(|key| same(at(a, key), at(b, key))),
        _ => a == b || (empty(a) && empty(b)),
    }
}

fn put(value: &mut Value, path: &str, new: Value) {
    let mut node = value;
    for key in path.split('.') {
        if !node.is_object() {
            *node = Value::Object(Map::new());
        }
        node = node
            .as_object_mut()
            .expect("made one above")
            .entry(key)
            .or_insert(Value::Null);
    }
    *node = new;
}

fn leaves(value: &Value, path: &str, out: &mut Vec<String>) {
    match value {
        Value::Object(map) if !map.is_empty() => {
            for (key, child) in map {
                let child_path = match path {
                    "" => key.clone(),
                    _ => format!("{path}.{key}"),
                };
                leaves(child, &child_path, out);
            }
        }
        _ => out.push(path.to_string()),
    }
}

fn with(theme: &Theme, preset: &StylePreset) -> Theme {
    merge_theme_patch(theme, &preset.theme).expect("a bundled style is a look patch")
}

fn versions() -> &'static [Version] {
    static VERSIONS: OnceLock<Vec<Version>> = OnceLock::new();
    VERSIONS.get_or_init(|| {
        let default = Theme::default();
        let plain = look(&default);
        let mut all: Vec<Version> = PREVIOUS
            .iter()
            .map(|text| {
                let old = StylePreset::from_json(text).expect("an earlier style is valid");
                let new = bundled_presets()
                    .into_iter()
                    .find(|preset| preset.id == old.id)
                    .expect("an earlier style has a new version");
                Version {
                    old_look: look(&with(&default, &old)),
                    new_look: look(&with(&default, &new)),
                    own: Vec::new(),
                    changes: Vec::new(),
                    old,
                    new,
                }
            })
            .collect();
        for index in 0..all.len() {
            let this = &all[index];
            let mut own = Vec::new();
            leaves(&this.old.theme, "", &mut own);
            own.retain(|path| {
                let value = at(&this.old_look, path);
                let elsewhere = all
                    .iter()
                    .enumerate()
                    .filter(|(other, _)| *other != index)
                    .flat_map(|(_, other)| [&other.old_look, &other.new_look]);
                same(value, at(&this.new_look, path))
                    && std::iter::once(&plain)
                        .chain(elsewhere)
                        .all(|look| !same(value, at(look, path)))
            });
            let changes = groups().iter().map(|group| this.changes(group)).collect();
            all[index].own = own;
            all[index].changes = changes;
        }
        all
    })
}

const DIALOGUE_BOX: [&str; 3] = [
    "dialogue.box.color",
    "dialogue.box.opacity",
    "dialogue.box.image",
];
const MENU: [&str; 3] = [
    "menus.background_color",
    "menus.background_opacity",
    "menus.background_images",
];
/// The title buttons have a fill of their own: the picture is under the
/// version label alone.
const TITLE: [&str; 1] = ["title.background_color"];
/// Words of the Save and Load cards and the setting values take the colour of
/// a menu button pointed at or pressed, and lie on its fill.
const ON_MENU_BUTTONS: [&str; 4] = [
    "save_slots.card.title_style.color",
    "save_slots.card.preview_style.color",
    "save_slots.card.time_style.color",
    "menus.slider.value_color",
];

/// Words and everything under them, as theme fields. The versions differ in
/// nothing that is not in one of these.
fn groups() -> Vec<Vec<String>> {
    let mut all: Vec<Vec<String>> = Vec::new();
    let mut add = |paths: &[&str], under: &[&str]| {
        all.push(
            paths
                .iter()
                .chain(under)
                .map(|path| path.to_string())
                .collect(),
        );
    };
    for (button, under) in [
        ("title.button", &TITLE[..]),
        ("menus.button", &MENU[..]),
        ("quick_bar.button", &DIALOGUE_BOX[..]),
        ("choices.button", &[]),
        ("save_slots.pages.page_arrows", &MENU[..]),
        ("extras.tabs.style", &MENU[..]),
        ("extras.jukebox.transport_style", &MENU[..]),
        ("help.tabs.style", &MENU[..]),
    ] {
        for state in ["hover", "pressed", "disabled"] {
            let own = [
                format!("{button}.{state}"),
                format!("{button}.text_colors.{state}"),
                format!("{button}.text.color"),
                format!("{button}.variant"),
            ];
            let mut paths: Vec<&str> = own.iter().map(String::as_str).collect();
            if button == "menus.button" && state != "disabled" {
                paths.extend(ON_MENU_BUTTONS);
            }
            add(&paths, under);
        }
    }
    // The first look the tabs of Settings get from a style: all of it at once.
    add(&["options.tabs.style", "options.tabs.style.variant"], &MENU);
    let buttons = [
        "menus.button.normal",
        "menus.button.hover",
        "menus.button.pressed",
        "menus.button.text.color",
        "menus.button.text_colors.hover",
        "menus.button.text_colors.pressed",
        "menus.button.variant",
    ];
    let card = [
        "save_slots.card.background",
        "save_slots.card.opacity",
        "save_slots.card.image",
    ];
    add(&[&ON_MENU_BUTTONS[..], &buttons, &card].concat(), &MENU);
    add(
        &["dialogue.name.text.color", "dialogue.name.plate"],
        &DIALOGUE_BOX,
    );
    add(&["menus.hint.color"], &MENU);
    add(&["extras.credits.heading_style.color"], &MENU);
    add(&["help.row.key_style.color"], &MENU);
    add(
        &["title.version_label.style.color", "title.background"],
        &TITLE,
    );
    all
}

/// What the artist would call the place of this field; None for the title's
/// background, which nearly every game has of its own.
fn element(path: &str) -> Option<&'static str> {
    [
        ("title.button", "title_buttons"),
        ("title.version_label", "version_label"),
        ("menus.button", "menu_buttons"),
        ("menus.hint", "hints"),
        ("menus.slider", "setting_values"),
        ("menus.background", "menu_background"),
        ("quick_bar", "quick_bar"),
        ("choices", "answers"),
        ("save_slots.pages", "page_arrows"),
        ("save_slots.card", "save_cards"),
        ("extras.tabs", "extras_tabs"),
        ("extras.jukebox", "music_player"),
        ("extras.credits", "credits_heading"),
        ("help.tabs", "help_tabs"),
        ("help.row", "help_keys"),
        ("options.tabs", "settings_tabs"),
        ("dialogue.name", "speaker_name"),
        ("dialogue.box", "dialogue_box"),
    ]
    .iter()
    .find(|(prefix, _)| path.starts_with(prefix))
    .map(|(_, name)| *name)
}

/// The built-in style this look comes from, when it isn't the style as it is
/// now: an earlier version, or either version with the artist's changes.
/// None when in doubt.
pub fn style_origin(theme: &Theme) -> Option<StyleOrigin> {
    let now = look(theme);
    let version = versions().iter().find(|version| {
        let same_values = version
            .own
            .iter()
            .filter(|path| same(at(&now, path), at(&version.old_look, path)))
            .count();
        same_values * 100 >= version.own.len() * ENOUGH
    })?;
    if with(theme, &version.new) == *theme {
        return None;
    }
    let changing = || version.changes.iter().flatten();
    // A value of either version is the style's: after an update some of the
    // earlier ones may be left (`unfit`).
    let edited = {
        let old = look(&with(theme, &version.old));
        let new = look(&with(theme, &version.new));
        let mut fields = Vec::new();
        for look in [&now, &old, &new] {
            leaves(look, "", &mut fields);
        }
        fields.iter().any(|field| {
            !same(at(&now, field), at(&old, field)) && !same(at(&now, field), at(&new, field))
        }) || changing().any(|field| {
            version.edited(&now, field) && !same(at(&now, field), at(&version.new_look, field))
        })
    };
    // Mostly the new version's values: it is not the earlier one that is worn.
    let like = |look: &Value| {
        changing()
            .filter(|field| same(at(&now, field), at(look, field)))
            .count()
    };
    let newer = like(&version.new_look) > like(&version.old_look);
    Some(StyleOrigin {
        id: version.old.id.clone(),
        edited,
        update: (!newer).then(|| update(theme, &now, version)).flatten(),
    })
}

fn update(theme: &Theme, now: &Value, version: &Version) -> Option<StyleUpdate> {
    let groups = groups();
    let mut taken: Vec<&String> = Vec::new();
    // A field in two groups changes only when both take the new version.
    let mut left: Vec<&String> = Vec::new();
    let mut kept = Vec::new();
    for (group, changes) in groups.iter().zip(&version.changes) {
        if changes.is_empty() {
            continue;
        }
        let edited: Vec<&String> = group
            .iter()
            .filter(|path| version.edited(now, path))
            .collect();
        let unfit = group.iter().any(|path| version.unfit(now, path, changes));
        if edited.is_empty() && !unfit {
            taken.extend(changes);
            continue;
        }
        left.extend(changes);
        for name in edited.into_iter().filter_map(|path| element(path)) {
            if !kept.contains(&name) {
                kept.push(name);
            }
        }
    }
    taken.retain(|field| !left.contains(field));
    if taken.is_empty() {
        return None;
    }
    let mut next = now.clone();
    for field in taken {
        put(&mut next, field, at(&version.new_look, field).clone());
    }
    let mut next: Theme =
        serde_json::from_value(next).expect("two looks of one theme make a theme");
    // `look` wrote the Settings screen out; it stays unwritten if nothing in it changed.
    if theme.options.is_none() && next.options == Some(OptionsLayout::built_in()) {
        next.options = None;
    }
    Some(StyleUpdate { theme: next, kept })
}

/// The version before the present one, for tests of old projects.
pub fn previous_presets() -> Vec<StylePreset> {
    versions()
        .iter()
        .map(|version| version.old.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_the_versions_differ_in_is_in_a_group() {
        let groups = groups();
        for version in versions() {
            let mut paths = Vec::new();
            leaves(&version.old_look, "", &mut paths);
            leaves(&version.new_look, "", &mut paths);
            for path in paths {
                if same(at(&version.old_look, &path), at(&version.new_look, &path)) {
                    continue;
                }
                assert!(
                    groups
                        .iter()
                        .flatten()
                        .any(|known| path == *known || path.starts_with(&format!("{known}."))),
                    "{}: {path}",
                    version.old.id
                );
            }
        }
    }

    #[test]
    fn a_style_is_known_only_by_enough_of_its_own_values() {
        for version in versions() {
            let id = &version.old.id;
            assert!(version.own.len() >= 50, "{id}: {}", version.own.len());
            let plain = look(&Theme::default());
            let mut now = version.old_look.clone();
            let most = version.own.len() * (100 - ENOUGH) / 100;
            for path in &version.own[..most] {
                put(&mut now, path, at(&plain, path).clone());
            }
            let known = |now: &Value| {
                style_origin(&serde_json::from_value(now.clone()).unwrap()).map(|found| found.id)
            };
            assert_eq!(known(&now).as_ref(), Some(id));
            let path = &version.own[most];
            put(&mut now, path, at(&plain, path).clone());
            assert_eq!(known(&now), None, "{id}");
        }
    }
}
