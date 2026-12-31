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

/// Every version that has shipped, but for the present one, oldest first: a
/// file for each change of the styles. When they change again, the files that
/// shipped last join these.
const PREVIOUS: [[&str; 6]; 2] = [
    // Before #vc6auts6: words and fills.
    [
        include_str!("../../presets/previous/classic_night.vnstyle.json"),
        include_str!("../../presets/previous/paper.vnstyle.json"),
        include_str!("../../presets/previous/high_contrast.vnstyle.json"),
        include_str!("../../presets/previous/warm_ink.vnstyle.json"),
        include_str!("../../presets/previous/mono.vnstyle.json"),
        include_str!("../../presets/previous/arcade_blue.vnstyle.json"),
    ],
    // Before #mnxgnegh: borders of unavailable buttons, the lines and the
    // space beside the quick menu's words.
    [
        include_str!("../../presets/previous/classic_night.2.vnstyle.json"),
        include_str!("../../presets/previous/paper.2.vnstyle.json"),
        include_str!("../../presets/previous/high_contrast.2.vnstyle.json"),
        include_str!("../../presets/previous/warm_ink.2.vnstyle.json"),
        include_str!("../../presets/previous/mono.2.vnstyle.json"),
        include_str!("../../presets/previous/arcade_blue.2.vnstyle.json"),
    ],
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

struct Style {
    /// The versions that shipped, oldest first, and the present one.
    olds: Vec<StylePreset>,
    new: StylePreset,
    /// The default look with each version.
    old_looks: Vec<Value>,
    new_look: Value,
    /// Fields whose value only this style has, the same in all versions.
    own: Vec<String>,
    /// Single fields the versions differ in, by the groups they are in.
    changes: Vec<Vec<String>>,
}

impl Style {
    fn looks(&self) -> impl Iterator<Item = &Value> {
        self.old_looks.iter().chain([&self.new_look])
    }

    /// `now` has at `path` what some version of the style has there. A look can
    /// mix them: "Use the new version" may have left a part of an earlier one.
    fn known(&self, now: &Value, path: &str) -> bool {
        self.looks().any(|look| same(at(now, path), at(look, path)))
    }

    /// The present version is the first to set this field. Before it the game
    /// drew what the look had, so another value than the default is the game's.
    fn first_set(&self, field: &str) -> bool {
        self.olds.iter().all(|old| at(&old.theme, field).is_null())
            && !at(&self.new.theme, field).is_null()
    }

    /// The artist changed something in the group: it is as in no version. A
    /// field this style never sets may be left from the look before it: that is
    /// no change. Nor is an earlier value of a field that another group has too:
    /// "Use the new version" left it there when that group was changed.
    fn edited(&self, now: &Value, index: usize) -> Vec<String> {
        let group = &groups()[index];
        let fields: Vec<String> = {
            let mut fields = Vec::new();
            for look in self.looks().chain([now]) {
                for path in group {
                    leaves(at(look, path), path, &mut fields);
                }
            }
            fields.sort();
            fields.dedup();
            let versions = || self.olds.iter().chain([&self.new]);
            let never_set =
                |field: &str| versions().all(|version| at(&version.theme, field).is_null());
            fields.retain(|field| !never_set(field) && !self.first_set(field));
            fields
        };
        let looks: Vec<&Value> = self.looks().collect();
        let mut fewest: Option<Vec<String>> = None;
        for (version, look) in looks.iter().enumerate() {
            let as_left = |field: &str| {
                self.left_with_another(now, index, field)
                    && looks[..version]
                        .iter()
                        .any(|earlier| same(at(now, field), at(earlier, field)))
            };
            let other: Vec<String> = fields
                .iter()
                .filter(|field| !same(at(now, field), at(look, field)) && !as_left(field))
                .cloned()
                .collect();
            if fewest
                .as_ref()
                .is_none_or(|least| other.len() < least.len())
            {
                fewest = Some(other);
            }
        }
        fewest.unwrap_or_default()
    }

    /// Another group has this field too and could not take a new version whole.
    fn left_with_another(&self, now: &Value, index: usize, field: &str) -> bool {
        self.changes.iter().enumerate().any(|(other, changes)| {
            let group = &groups()[other];
            other != index
                && changes.iter().any(|change| change == field)
                && (group.iter().any(|path| self.unfit(now, path, changes))
                    || self.looks().all(|look| {
                        group.iter().any(|path| {
                            !same(at(now, path), at(look, path)) && !self.known(now, path)
                        })
                    }))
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
            && !self.known(now, path)
    }

    /// The single fields at the paths of a group the versions differ in.
    fn changes(&self, group: &[String]) -> Vec<String> {
        let mut fields = Vec::new();
        for path in group {
            for look in self.looks() {
                leaves(at(look, path), path, &mut fields);
            }
        }
        fields.sort();
        fields.dedup();
        fields.retain(|field| {
            self.old_looks
                .iter()
                .any(|old| !same(at(old, field), at(&self.new_look, field)))
        });
        fields
    }

    /// How many of the fields the versions differ in are as in `look`.
    fn like(&self, now: &Value, look: &Value) -> usize {
        let changing = self.changes.iter().flatten();
        changing
            .filter(|field| same(at(now, field), at(look, field)))
            .count()
    }

    /// The earlier version most of this look comes from.
    fn worn(&self, now: &Value) -> &Value {
        self.old_looks
            .iter()
            .max_by_key(|look| self.like(now, look))
            .expect("a style has an earlier version")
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

fn styles() -> &'static [Style] {
    static STYLES: OnceLock<Vec<Style>> = OnceLock::new();
    STYLES.get_or_init(|| {
        let default = Theme::default();
        let plain = look(&default);
        let mut all: Vec<Style> = (0..PREVIOUS[0].len())
            .map(|index| {
                let olds: Vec<StylePreset> = PREVIOUS
                    .iter()
                    .map(|version| StylePreset::from_json(version[index]))
                    .collect::<Result<_, _>>()
                    .expect("an earlier style is valid");
                let new = bundled_presets()
                    .into_iter()
                    .find(|preset| olds.iter().all(|old| old.id == preset.id))
                    .expect("an earlier style has a new version");
                Style {
                    old_looks: olds.iter().map(|old| look(&with(&default, old))).collect(),
                    new_look: look(&with(&default, &new)),
                    own: Vec::new(),
                    changes: Vec::new(),
                    olds,
                    new,
                }
            })
            .collect();
        for index in 0..all.len() {
            let this = &all[index];
            let mut own = Vec::new();
            leaves(&this.new.theme, "", &mut own);
            own.retain(|path| {
                let value = at(&this.new_look, path);
                let elsewhere = all
                    .iter()
                    .enumerate()
                    .filter(|(other, _)| *other != index)
                    .flat_map(|(_, other)| other.looks());
                this.looks().all(|look| same(value, at(look, path)))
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
fn groups() -> &'static [Vec<String>] {
    static GROUPS: OnceLock<Vec<Vec<String>>> = OnceLock::new();
    GROUPS.get_or_init(make_groups)
}

fn make_groups() -> Vec<Vec<String>> {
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
    add(&["title.divider.color"], &TITLE);
    add(&["menus.line_color"], &MENU);
    add(&["quick_bar.word_margin"], &DIALOGUE_BOX);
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
    let style = styles().iter().find(|style| {
        let same_values = style
            .own
            .iter()
            .filter(|path| same(at(&now, path), at(&style.new_look, path)))
            .count();
        same_values * 100 >= style.own.len() * ENOUGH
    })?;
    if with(theme, &style.new) == *theme {
        return None;
    }
    // A value of any version is the style's: after an update some of the
    // earlier ones may be left (`unfit`).
    let edited = {
        let worn: Vec<Value> = style
            .olds
            .iter()
            .chain([&style.new])
            .map(|version| look(&with(theme, version)))
            .collect();
        let mut fields = Vec::new();
        for look in worn.iter().chain([&now]) {
            leaves(look, "", &mut fields);
        }
        fields.iter().any(|field| {
            worn.iter()
                .all(|look| !same(at(&now, field), at(look, field)))
        }) || (0..groups().len()).any(|index| !style.edited(&now, index).is_empty())
    };
    // Mostly the new version's values: it is not an earlier one that is worn.
    let newer = style.like(&now, &style.new_look) > style.like(&now, style.worn(&now));
    Some(StyleOrigin {
        id: style.new.id.clone(),
        edited,
        update: (!newer).then(|| update(theme, &now, style)).flatten(),
    })
}

fn update(theme: &Theme, now: &Value, style: &Style) -> Option<StyleUpdate> {
    let worn = style.worn(now);
    let fresh = |field: &str| at(&style.new_look, field);
    // The new version has something else here than the look, or than the
    // earlier version under the artist's change.
    let to_change = |field: &String| {
        !same(at(now, field), fresh(field))
            && (style.known(now, field) || !same(at(worn, field), fresh(field)))
    };
    let mut taken: Vec<&String> = Vec::new();
    // A field in two groups changes only when both take the new version.
    let mut left: Vec<&String> = Vec::new();
    let mut kept = Vec::new();
    for (index, (group, changes)) in groups().iter().zip(&style.changes).enumerate() {
        if !changes.iter().any(to_change) {
            continue;
        }
        let edited = style.edited(now, index);
        if edited.is_empty() && !group.iter().any(|path| style.unfit(now, path, changes)) {
            taken.extend(changes);
            continue;
        }
        left.extend(changes);
        // Named in the order of the group, not of the letters.
        for name in group
            .iter()
            .filter(|path| {
                edited
                    .iter()
                    .any(|field| field == *path || field.starts_with(&format!("{path}.")))
            })
            .filter_map(|path| element(path))
        {
            if !kept.contains(&name) {
                kept.push(name);
            }
        }
    }
    taken.retain(|field| {
        let games_own =
            style.first_set(field) && !same(at(now, field), at(&style.old_looks[0], field));
        !left.contains(field) && !games_own && !same(at(now, field), fresh(field))
    });
    if taken.is_empty() {
        return None;
    }
    let mut next = now.clone();
    for field in taken {
        put(&mut next, field, fresh(field).clone());
    }
    let mut next: Theme =
        serde_json::from_value(next).expect("two looks of one theme make a theme");
    // `look` wrote the Settings screen out; it stays unwritten if nothing in it changed.
    if theme.options.is_none() && next.options == Some(OptionsLayout::built_in()) {
        next.options = None;
    }
    Some(StyleUpdate { theme: next, kept })
}

/// Every version before the present one, oldest first and each with all the
/// styles, for tests of old projects.
pub fn previous_presets() -> Vec<StylePreset> {
    (0..PREVIOUS.len())
        .flat_map(|version| {
            styles()
                .iter()
                .map(move |style| style.olds[version].clone())
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_the_versions_differ_in_is_in_a_group() {
        let groups = groups();
        for style in styles() {
            let mut paths = Vec::new();
            for look in style.looks() {
                leaves(look, "", &mut paths);
            }
            for path in paths {
                if style
                    .old_looks
                    .iter()
                    .all(|old| same(at(old, &path), at(&style.new_look, &path)))
                {
                    continue;
                }
                assert!(
                    groups
                        .iter()
                        .flatten()
                        .any(|known| path == *known || path.starts_with(&format!("{known}."))),
                    "{}: {path}",
                    style.new.id
                );
            }
        }
    }

    #[test]
    fn a_style_is_known_only_by_enough_of_its_own_values() {
        for style in styles() {
            let id = &style.new.id;
            assert!(style.own.len() >= 50, "{id}: {}", style.own.len());
            let plain = look(&Theme::default());
            for old_look in &style.old_looks {
                let mut now = old_look.clone();
                let most = style.own.len() * (100 - ENOUGH) / 100;
                for path in &style.own[..most] {
                    put(&mut now, path, at(&plain, path).clone());
                }
                let known = |now: &Value| {
                    style_origin(&serde_json::from_value(now.clone()).unwrap())
                        .map(|found| found.id)
                };
                assert_eq!(known(&now).as_ref(), Some(id));
                let path = &style.own[most];
                put(&mut now, path, at(&plain, path).clone());
                assert_eq!(known(&now), None, "{id}");
            }
        }
    }

    /// `now` after the first "Use the new version" button (#82baaisc), which
    /// knew the first two versions: a group with a change stays, fields and all.
    fn updated_to_the_second(now: &Value, style: &Style) -> Value {
        let [first, second] = [&style.old_looks[0], &style.old_looks[1]];
        let (mut taken, mut left) = (Vec::new(), Vec::new());
        for group in groups() {
            let mut fields = Vec::new();
            for path in group {
                leaves(at(first, path), path, &mut fields);
                leaves(at(second, path), path, &mut fields);
            }
            let whole = fields
                .iter()
                .all(|field| same(at(now, field), at(first, field)));
            let list = if whole { &mut taken } else { &mut left };
            list.extend(fields);
        }
        let mut next = now.clone();
        for field in taken.iter().filter(|field| !left.contains(field)) {
            put(&mut next, field, at(second, field).clone());
        }
        next
    }

    /// The artist changed something in the first version and took the second:
    /// one look holds parts of both. All but the change goes on (@lead).
    #[test]
    fn a_look_updated_in_part_goes_on_to_the_present_version() {
        for style in styles() {
            for path in [
                "choices.button.hover.color",
                "title.button.disabled.color",
                "dialogue.box.color",
                "menus.background_color",
            ] {
                let id = format!("{} {path}", style.new.id);
                let mut edited = style.old_looks[0].clone();
                put(&mut edited, path, "#123456".into());
                let part = updated_to_the_second(&edited, style);
                assert_ne!(part, edited, "{id}");
                let found = style_origin(&serde_json::from_value(part).unwrap()).unwrap();
                assert_eq!((&found.id, found.edited), (&style.new.id, true), "{id}");
                let next = look(&found.update.expect(&id).theme);
                assert_eq!(at(&next, path), "#123456", "{id}");
                // Every group the change is not in is as in the present version.
                for (group, changes) in groups().iter().zip(&style.changes) {
                    let holds = |group: &[String]| {
                        group
                            .iter()
                            .any(|known| path == known || path.starts_with(&format!("{known}.")))
                    };
                    let shared = |field: &String| {
                        groups()
                            .iter()
                            .zip(&style.changes)
                            .any(|(other, changes)| holds(other) && changes.contains(field))
                    };
                    if holds(group) {
                        continue;
                    }
                    for field in changes.iter().filter(|field| !shared(field)) {
                        assert_eq!(
                            at(&next, field),
                            at(&style.new_look, field),
                            "{id}: {field}"
                        );
                    }
                }
                let after = style_origin(&serde_json::from_value(next).unwrap()).unwrap();
                assert_eq!((after.edited, after.update), (true, None), "{id}");
            }
        }
    }
}
