//! Options screen model: built-in settings, default layout, theme tabs/groups/
//! columns and one pure geometry function shared by drawing and hit testing.

use vn_core::theme::{OptionGroup, OptionsLayout, PlayerFontChoice, TabBarSpec, Theme};

use crate::layout::{Area, UiLayout};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SettingKind {
    Slider,
    Toggle,
    Typeface,
    TextScale,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SettingDef {
    pub id: &'static str,
    /// Internal row index (used by runtime setting callbacks; 14 = Back).
    pub index: usize,
    pub kind: SettingKind,
}

pub const BACK_INDEX: usize = 14;
pub const SETTINGS_COUNT: usize = 15;

pub const SETTINGS: [SettingDef; 14] = [
    SettingDef {
        id: "text.speed",
        index: 0,
        kind: SettingKind::Slider,
    },
    SettingDef {
        id: "text.auto_advance",
        index: 1,
        kind: SettingKind::Toggle,
    },
    SettingDef {
        id: "text.auto_delay",
        index: 2,
        kind: SettingKind::Slider,
    },
    SettingDef {
        id: "skip.unread",
        index: 3,
        kind: SettingKind::Toggle,
    },
    SettingDef {
        id: "volume.music",
        index: 4,
        kind: SettingKind::Slider,
    },
    SettingDef {
        id: "volume.sound",
        index: 5,
        kind: SettingKind::Slider,
    },
    SettingDef {
        id: "volume.master",
        index: 6,
        kind: SettingKind::Slider,
    },
    SettingDef {
        id: "volume.voice",
        index: 7,
        kind: SettingKind::Slider,
    },
    SettingDef {
        id: "volume.mute_all",
        index: 8,
        kind: SettingKind::Toggle,
    },
    SettingDef {
        id: "accessibility.reduce_motion",
        index: 9,
        kind: SettingKind::Toggle,
    },
    SettingDef {
        id: "text.typeface",
        index: 10,
        kind: SettingKind::Typeface,
    },
    SettingDef {
        id: "display.fullscreen",
        index: 11,
        kind: SettingKind::Toggle,
    },
    SettingDef {
        id: "skip.after_choices",
        index: 12,
        kind: SettingKind::Toggle,
    },
    SettingDef {
        id: "accessibility.text_scale",
        index: 13,
        kind: SettingKind::TextScale,
    },
];

pub fn setting_by_id(id: &str) -> Option<SettingDef> {
    SETTINGS.iter().copied().find(|s| s.id == id)
}

pub fn setting_by_index(index: usize) -> Option<SettingDef> {
    SETTINGS.iter().copied().find(|s| s.index == index)
}

/// Whether the player can change anything with this setting. The font row has
/// nothing to choose from without fonts of the theme for it, and the voice
/// volume is the volume of the typing sound alone.
pub fn setting_shown(theme: &Theme, id: &str) -> bool {
    match id {
        "text.typeface" => has_font_choice(&theme.fonts.player_choices),
        "volume.voice" => theme.dialogue.typewriter_sound.is_some(),
        _ => true,
    }
}

/// The usual font is always one choice: any font file makes it two.
fn has_font_choice(choices: &[PlayerFontChoice]) -> bool {
    choices.iter().any(is_other_font)
}

/// A choice that is not the usual font.
pub fn is_other_font(choice: &PlayerFontChoice) -> bool {
    choice.path.is_some() && choice.id != "default"
}

/// The rows of a group on the screen.
fn shown_settings<'a>(
    theme: &'a Theme,
    group: &'a OptionGroup,
) -> impl Iterator<Item = SettingDef> + 'a {
    group
        .items
        .iter()
        .filter(|id| setting_shown(theme, id))
        .filter_map(|id| setting_by_id(id))
}

/// A group whose settings are all left out goes with its title.
fn group_shown(theme: &Theme, group: &OptionGroup) -> bool {
    group.items.is_empty() || group.items.iter().any(|id| setting_shown(theme, id))
}

#[derive(Clone, Debug, PartialEq)]
pub struct OptionsTab {
    pub id: String,
    pub label_key: String,
    pub groups: Vec<OptionGroup>,
}

/// Resolve the effective layout: theme `options` when present, otherwise the
/// default three-tab two-column layout listing every built-in setting once.
pub fn resolve_layout(theme: &Theme) -> (Vec<OptionsTab>, TabBarSpec, bool) {
    let tabs_of = |options: &OptionsLayout| {
        options
            .tabs
            .items
            .iter()
            .map(|item| OptionsTab {
                id: item.id.clone(),
                label_key: item.label_key.clone(),
                groups: options
                    .groups
                    .iter()
                    .filter(|g| g.tab == item.id)
                    .cloned()
                    .collect(),
            })
            .collect()
    };
    match &theme.options {
        Some(options) if !options.tabs.items.is_empty() => {
            (tabs_of(options), options.tabs.base.clone(), true)
        }
        _ => (
            tabs_of(&OptionsLayout::built_in()),
            TabBarSpec::default(),
            false,
        ),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct RowGeometry {
    pub setting: SettingDef,
    pub rect: Area,
    pub label_baseline: f32,
    pub label_size: u16,
    pub value_size: u16,
    pub column: u32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct GroupGeometry {
    /// `options.groups[].id` (built-in layout: `<tab>-<column>`).
    pub id: String,
    pub title_key: String,
    /// The strip the group's title is drawn in (above its first row).
    pub title: Area,
    pub title_baseline: f32,
    pub title_size: u16,
    pub column: u32,
    pub rows: Vec<RowGeometry>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TabGeometry {
    pub id: String,
    pub label_key: String,
    pub rect: Area,
}

#[derive(Clone, Debug, PartialEq)]
pub struct OptionsGeometry {
    pub heading: Area,
    pub hint: Area,
    pub tabs: Vec<TabGeometry>,
    pub groups: Vec<GroupGeometry>,
    pub back: Area,
    pub tab_bar: TabBarSpec,
}

pub fn tab_label(theme: &Theme, key: &str) -> String {
    let s = &theme.strings.settings;
    match key {
        "options.tab.toggle" => s.options_toggle.clone(),
        "options.tab.text" => s.options_text.clone(),
        "options.tab.volume" => s.options_volume.clone(),
        "options.tab.display" => s.group_display.clone(),
        "options.tab.sound" => s.group_volume.clone(),
        "options.group.display" => s.group_display.clone(),
        "options.group.text" => s.group_text.clone(),
        "options.group.accessibility" => s.group_accessibility.clone(),
        "options.group.volume" => s.group_volume.clone(),
        "options.group.effects_voice" | "options.tab.effects_voice" => {
            s.group_effects_voice.clone()
        }
        other => other.rsplit('.').next().unwrap_or(other).to_string(),
    }
}

pub fn group_label(theme: &Theme, key: &str) -> String {
    tab_label(theme, key)
}

/// The groups of a tab as they are shown. Without the voice volume the
/// built-in sound tab has "Mute all" alone in its second column, under a second
/// "Volume" title: the switch then goes below the volumes. Only where `fits`
/// says that the first column keeps the height of its rows with that many more
/// (rows before, rows after), and never in a layout the artist changed. A style
/// writes the built-in layout out, so an equal one counts as built-in.
fn with_lone_switch_joined<'a>(
    theme: &Theme,
    groups: &'a [OptionGroup],
    fits: impl Fn(usize, usize) -> bool,
) -> std::borrow::Cow<'a, [OptionGroup]> {
    let built_in = OptionsLayout::built_in().groups;
    let untouched = match &theme.options {
        Some(options) if !options.tabs.items.is_empty() => options.groups == built_in,
        _ => true,
    };
    if let (true, [volumes, switches]) = (untouched, groups) {
        let before = shown_settings(theme, volumes).count();
        let alone: Vec<_> = shown_settings(theme, switches).map(|def| def.id).collect();
        if volumes.tab == "sound" && alone == ["volume.mute_all"] && fits(before, before + 1) {
            let mut joined = volumes.clone();
            joined.items.push("volume.mute_all".into());
            return vec![joined].into();
        }
    }
    groups.into()
}

/// One geometry for tabs, groups, rows and the Back button.
pub fn options_geometry(theme: &Theme, layout: &UiLayout, active_tab: usize) -> OptionsGeometry {
    let (tabs, spec, _) = resolve_layout(theme);
    let area = layout.area;
    let heading_h = layout.font_size(theme.menus.heading.size) as f32 * 1.35;
    let hint_h = layout.font_size(theme.menus.hint.size) as f32 * 1.35;
    let heading = Area {
        x: area.x,
        y: area.y + area.h * 0.045,
        w: area.w,
        h: heading_h,
    };
    let hint = Area {
        x: area.x,
        y: area.y + area.h - layout.h(10.0) - hint_h,
        w: area.w,
        h: hint_h,
    };
    let tab_font_size = layout.font_size(spec.style.text.size);
    let widths: Vec<f32> = tabs
        .iter()
        .map(|t| {
            let label = tab_label(theme, &t.label_key);
            label.chars().count() as f32 * tab_font_size as f32 * 0.58 + layout.w(24.0)
        })
        .collect();
    let tab_area = Area {
        x: area.x,
        y: heading.y + heading.h + layout.h(8.0),
        w: area.w,
        h: layout.h(64.0),
    };
    let tab_rects = crate::ui_blocks::tab_bar_rects(tab_area, &spec, &widths, layout);
    let tab_geoms = tabs
        .iter()
        .enumerate()
        .map(|(i, t)| TabGeometry {
            id: t.id.clone(),
            label_key: t.label_key.clone(),
            rect: tab_rects.get(i).copied().unwrap_or(tab_area),
        })
        .collect();
    let top = tab_area.y + tab_area.h + layout.h(8.0);
    let bottom = hint.y - layout.h(10.0);
    let back_h = layout.h(44.0);
    let back = Area {
        x: area.x + (area.w - (area.w * 0.72).min(layout.w(820.0))) * 0.5,
        y: (bottom - back_h).max(top),
        w: (area.w * 0.72).min(layout.w(820.0)),
        h: back_h,
    };
    let rows_bottom = (back.y - layout.h(8.0)).max(top);
    let cols = 2usize;
    let col_gap = layout.w(16.0);
    let col_w = ((area.w * 0.92) - col_gap).max(1.0) / cols as f32;
    let col_x = area.x + (area.w - (col_w * cols as f32 + col_gap)) * 0.5;
    let mut groups_out = Vec::new();
    if !tabs.is_empty() {
        let tab = &tabs[active_tab.min(tabs.len() - 1)];
        let title_size = layout.font_size(16.0);
        let title_h = title_size as f32 * 1.2 + layout.h(4.0);
        let row_gap = layout.h(6.0);
        // Rows of one column are as high as the room lets them, up to a limit.
        let row_height = |titles: usize, items: usize| {
            if items == 0 {
                return 0.0;
            }
            let avail =
                (rows_bottom - top - titles as f32 * title_h - titles as f32 * layout.h(8.0))
                    .max(1.0);
            ((avail - (items - 1) as f32 * row_gap) / items as f32).min(layout.h(52.0))
        };
        let groups = with_lone_switch_joined(theme, &tab.groups, |before, after| {
            row_height(1, before) == row_height(1, after)
        });
        for column in 0..cols as u32 {
            let mut y = top;
            let gs: Vec<&OptionGroup> = groups
                .iter()
                .filter(|g| g.column == column && group_shown(theme, g))
                .collect();
            // Count rows in this column to fit row height.
            let items: usize = gs.iter().map(|g| shown_settings(theme, g).count()).sum();
            let row_h = row_height(gs.len(), items);
            for g in gs {
                let x = col_x + column as f32 * (col_w + col_gap);
                let title_baseline = y + title_size as f32 * 0.9;
                let title = Area {
                    x,
                    y,
                    w: col_w,
                    h: title_h,
                };
                let mut rows = Vec::new();
                y += title_h;
                for def in shown_settings(theme, g) {
                    let row = Area {
                        x,
                        y,
                        w: col_w,
                        h: row_h,
                    };
                    let compact = row.h < layout.h(56.0);
                    let label_size = if compact {
                        layout.font_size(18.0).min((row.h * 0.40).max(9.0) as u16)
                    } else {
                        layout.font_size(20.0)
                    };
                    let value_size = if compact {
                        layout.font_size(18.0).min((row.h * 0.34).max(8.0) as u16)
                    } else {
                        layout.font_size(18.0)
                    };
                    rows.push(RowGeometry {
                        setting: def,
                        rect: row,
                        // Visually centred vertically (matches checkbox/value row).
                        label_baseline: row.y + row.h * 0.5 + label_size as f32 * 0.3,
                        label_size,
                        value_size,
                        column,
                    });
                    y += row_h + row_gap;
                }
                groups_out.push(GroupGeometry {
                    id: g.id.clone(),
                    title_key: g.title_key.clone(),
                    title,
                    title_baseline,
                    title_size,
                    column,
                    rows,
                });
                y += layout.h(8.0);
            }
        }
    }
    OptionsGeometry {
        heading,
        hint,
        tabs: tab_geoms,
        groups: groups_out,
        back,
        tab_bar: spec,
    }
}

/// Visible row order for keyboard Up/Down (column-major, then Back).
pub fn focus_rows(geometry: &OptionsGeometry) -> Vec<usize> {
    let mut out: Vec<(u32, f32, usize)> = Vec::new();
    for g in &geometry.groups {
        for r in &g.rows {
            out.push((r.column, r.rect.y, r.setting.index));
        }
    }
    out.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then(a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
    });
    let mut rows: Vec<usize> = out.into_iter().map(|x| x.2).collect();
    rows.push(BACK_INDEX);
    rows
}

pub fn hit_row(geometry: &OptionsGeometry, x: f32, y: f32) -> Option<usize> {
    for g in &geometry.groups {
        for r in &g.rows {
            if x >= r.rect.x
                && x <= r.rect.x + r.rect.w
                && y >= r.rect.y
                && y <= r.rect.y + r.rect.h
            {
                return Some(r.setting.index);
            }
        }
    }
    if x >= geometry.back.x
        && x <= geometry.back.x + geometry.back.w
        && y >= geometry.back.y
        && y <= geometry.back.y + geometry.back.h
    {
        return Some(BACK_INDEX);
    }
    None
}

pub fn hit_tab(geometry: &OptionsGeometry, x: f32, y: f32) -> Option<usize> {
    geometry.tabs.iter().position(|t| {
        x >= t.rect.x && x <= t.rect.x + t.rect.w && y >= t.rect.y && y <= t.rect.y + t.rect.h
    })
}

/// Fullscreen row disabled on web (native supports it).
pub fn fullscreen_enabled() -> bool {
    !cfg!(target_arch = "wasm32")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;
    use vn_core::theme::{OptionsLayout, OptionsTabBarSpec};

    fn theme_with(options: Option<OptionsLayout>) -> Theme {
        Theme {
            options,
            ..Theme::default()
        }
    }

    fn typing_sound() -> Option<vn_core::theme::TypewriterSound> {
        let json = r#"{"theme_version":4,"dialogue":{"typewriter_sound":{"path":"a.ogg"}}}"#;
        Theme::from_json(json).unwrap().dialogue.typewriter_sound
    }

    fn all_rows(theme: &Theme) -> Vec<&'static str> {
        (0..resolve_layout(theme).0.len())
            .flat_map(|tab| options_geometry(theme, &layout(1280.0, 720.0), tab).groups)
            .flat_map(|group| group.rows)
            .map(|row| row.setting.id)
            .collect()
    }

    /// Old and new projects alike: a row that changes nothing is not shown, and
    /// neither keys nor the mouse find it (#mnxgnegh).
    #[test]
    fn a_setting_with_nothing_to_change_has_no_row() {
        use vn_core::theme::PlayerFontChoice;
        let choice = |id: &str, path: Option<&str>| PlayerFontChoice {
            id: id.into(),
            label: id.into(),
            path: path.map(Into::into),
            ..Default::default()
        };
        for mut theme in [
            theme_with(None),
            vn_core::starter::starter_theme("ru", 1280, 720),
        ] {
            let bare = all_rows(&theme);
            assert_eq!(bare.len(), SETTINGS.len() - 2);
            assert!(!bare.contains(&"text.typeface") && !bare.contains(&"volume.voice"));
            // The rows below take its place, and the keys pass by.
            let text = options_geometry(&theme, &layout(1280.0, 720.0), 1);
            let first = &text.groups[0].rows[0];
            assert_eq!(first.setting.id, "text.speed");
            assert!((first.rect.y - text.groups[0].title.y - text.groups[0].title.h).abs() < 0.01);
            assert!(!focus_rows(&text).contains(&10));

            // The usual font alone, named or not, is no choice.
            theme.fonts.player_choices = vec![choice("default", None), choice("sans", None)];
            assert!(!all_rows(&theme).contains(&"text.typeface"));
            theme.fonts.player_choices = vec![choice("big", Some("assets/big.ttf"))];
            assert!(all_rows(&theme).contains(&"text.typeface"));
            theme.dialogue.typewriter_sound = typing_sound();
            assert_eq!(all_rows(&theme).len(), SETTINGS.len());
        }
    }

    #[test]
    fn a_group_left_without_rows_goes_with_its_title() {
        let mut options = OptionsLayout::built_in();
        options.groups.retain(|group| group.tab == "sound");
        options.groups[1].items = vec!["volume.voice".into()];
        let mut theme = theme_with(Some(options));
        let titles = |theme: &Theme| {
            options_geometry(theme, &layout(1280.0, 720.0), 2)
                .groups
                .len()
        };
        assert_eq!(titles(&theme), 1);
        theme.dialogue.typewriter_sound = typing_sound();
        assert_eq!(titles(&theme), 2);
    }

    #[test]
    fn a_new_project_has_one_list_of_volumes_and_skipping_beside_the_text() {
        for (lang, skipping) in [("en", "Skipping"), ("ru", "Пропуск")] {
            let theme = vn_core::starter::starter_theme(lang, 1280, 720);
            let lay = layout(1280.0, 720.0);
            let heads = |tab| -> Vec<(String, u32, usize)> {
                options_geometry(&theme, &lay, tab)
                    .groups
                    .iter()
                    .map(|g| (group_label(&theme, &g.title_key), g.column, g.rows.len()))
                    .collect()
            };
            let words = &theme.strings.settings;
            assert_eq!(heads(0)[0], (words.group_display.clone(), 0, 1));
            assert_eq!(
                heads(1),
                [(words.group_text.clone(), 0, 3), (skipping.into(), 1, 2)]
            );
            assert_eq!(heads(2), [(words.group_volume.clone(), 0, 4)]);
        }
    }

    #[test]
    fn a_lone_mute_switch_goes_below_the_volumes_of_an_untouched_layout() {
        let mut styled = OptionsLayout::built_in();
        styled.tabs.base.style.text.color = "#123456".into();
        let sound = |theme: &Theme, w: f32, h: f32| options_geometry(theme, &layout(w, h), 2);
        let ids = |geometry: &OptionsGeometry| -> Vec<Vec<&'static str>> {
            let rows = |g: &GroupGeometry| g.rows.iter().map(|r| r.setting.id).collect();
            geometry.groups.iter().map(rows).collect()
        };
        for options in [None, Some(styled)] {
            let mut theme = theme_with(options);
            let quiet = theme.clone();
            theme.dialogue.typewriter_sound = typing_sound();
            for (w, h) in [
                (1280.0, 720.0),
                (800.0, 600.0),
                (1920.0, 1080.0),
                (360.0, 640.0),
            ] {
                // With the voice volume everything is where it was.
                let whole = sound(&theme, w, h);
                assert_eq!(whole.groups.len(), 2);
                let joined = sound(&quiet, w, h);
                assert_eq!(
                    ids(&joined),
                    [[
                        "volume.master",
                        "volume.music",
                        "volume.sound",
                        "volume.mute_all"
                    ]]
                );
                // The volumes have not moved, and the switch is clear of Back.
                assert_eq!(joined.groups[0].rows[..3], whole.groups[0].rows[..]);
                let switch = joined.groups[0].rows[3].rect;
                assert!(switch.y + switch.h <= joined.back.y);
                assert_eq!(focus_rows(&joined)[..3], focus_rows(&whole)[..3]);
                assert_eq!(focus_rows(&joined)[3], 8);
            }
        }
    }

    #[test]
    fn a_mute_switch_stays_in_its_column_when_the_artist_put_it_there_or_rows_would_shrink() {
        let mut own = OptionsLayout::built_in();
        let last = own.groups.len() - 1;
        own.groups[last].title_key = "Quiet".into();
        let geometry = options_geometry(&theme_with(Some(own)), &layout(1280.0, 720.0), 2);
        assert_eq!(geometry.groups.len(), 2);

        // A heading this high leaves no room for a fourth row of the same height.
        let mut theme = theme_with(None);
        theme.menus.heading.size = 200.0;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let geometry = options_geometry(&theme, &layout, 2);
        assert_eq!(geometry.groups.len(), 2);
        assert_eq!(geometry.groups[1].rows[0].setting.id, "volume.mute_all");
    }

    fn layout(w: f32, h: f32) -> UiLayout {
        UiLayout::new(&Theme::default(), w, h)
    }

    #[test]
    fn default_layout_lists_every_builtin_setting_once() {
        let theme = theme_with(None);
        let (tabs, _, custom) = resolve_layout(&theme);
        assert!(!custom);
        assert_eq!(tabs.len(), 3);
        let mut seen = BTreeSet::new();
        for tab in &tabs {
            for group in &tab.groups {
                for id in &group.items {
                    assert!(seen.insert(id.clone()), "duplicate built-in setting {id}");
                    assert!(setting_by_id(id).is_some(), "unknown built-in setting {id}");
                }
            }
        }
        assert_eq!(seen.len(), SETTINGS.len());
        for def in SETTINGS {
            assert!(seen.contains(def.id), "missing built-in setting {}", def.id);
        }
    }

    #[test]
    fn theme_layout_two_tabs_two_columns_has_non_overlapping_rects() {
        let options = OptionsLayout {
            tabs: OptionsTabBarSpec {
                items: vec![
                    vn_core::theme::TabItem {
                        id: "one".into(),
                        label_key: "options.tab.toggle".into(),
                    },
                    vn_core::theme::TabItem {
                        id: "two".into(),
                        label_key: "options.tab.text".into(),
                    },
                ],
                ..Default::default()
            },
            groups: vec![
                OptionGroup {
                    id: "a".into(),
                    tab: "one".into(),
                    title_key: "options.group.display".into(),
                    column: 0,
                    items: vec!["display.fullscreen".into(), "skip.unread".into()],
                },
                OptionGroup {
                    id: "b".into(),
                    tab: "one".into(),
                    title_key: "options.group.accessibility".into(),
                    column: 1,
                    items: vec![
                        "accessibility.reduce_motion".into(),
                        "accessibility.text_scale".into(),
                    ],
                },
                OptionGroup {
                    id: "c".into(),
                    tab: "two".into(),
                    title_key: "options.group.text".into(),
                    column: 0,
                    items: vec!["text.speed".into()],
                },
            ],
        };
        let theme = theme_with(Some(options));
        let lay = layout(1280.0, 720.0);
        for tab in 0..2 {
            let g = options_geometry(&theme, &lay, tab);
            assert_eq!(g.tabs.len(), 2);
            let mut rects = Vec::new();
            for grp in &g.groups {
                for r in &grp.rows {
                    rects.push(r.rect);
                }
            }
            for i in 0..rects.len() {
                for j in i + 1..rects.len() {
                    let a = rects[i];
                    let b = rects[j];
                    let overlap =
                        a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
                    assert!(!overlap, "rows overlap in tab {tab}");
                }
            }
            assert!(g.back.y >= g.heading.y + g.heading.h);
            // Hit-test uses the same geometry as drawing.
            for grp in &g.groups {
                for r in &grp.rows {
                    assert_eq!(
                        hit_row(&g, r.rect.x + r.rect.w * 0.5, r.rect.y + r.rect.h * 0.5),
                        Some(r.setting.index)
                    );
                }
            }
            assert_eq!(
                hit_row(&g, g.back.x + 2.0, g.back.y + 2.0),
                Some(BACK_INDEX)
            );
            assert_eq!(
                hit_tab(&g, g.tabs[1].rect.x + 1.0, g.tabs[1].rect.y + 1.0),
                Some(1)
            );
        }
    }

    #[test]
    fn theme_omitting_a_setting_does_not_show_it() {
        let options = OptionsLayout {
            tabs: OptionsTabBarSpec {
                items: vec![vn_core::theme::TabItem {
                    id: "one".into(),
                    label_key: "options.tab.text".into(),
                }],
                ..Default::default()
            },
            groups: vec![OptionGroup {
                id: "g".into(),
                tab: "one".into(),
                title_key: "options.group.text".into(),
                column: 0,
                items: vec!["text.speed".into(), "volume.voice".into()],
            }],
        };
        let mut theme = theme_with(Some(options));
        theme.dialogue.typewriter_sound = typing_sound();
        let g = options_geometry(&theme, &layout(1280.0, 720.0), 0);
        let rows = focus_rows(&g);
        assert!(rows.contains(&0));
        assert!(rows.contains(&7));
        assert!(!rows.contains(&1), "omitted auto_advance is not shown");
        assert!(!rows.contains(&6), "omitted master volume is not shown");
        assert_eq!(rows.last(), Some(&BACK_INDEX));
    }

    #[test]
    fn fullscreen_is_disabled_on_web_only() {
        #[cfg(target_arch = "wasm32")]
        assert!(!fullscreen_enabled());
        #[cfg(not(target_arch = "wasm32"))]
        assert!(fullscreen_enabled());
    }

    #[test]
    fn text_scale_repaginates_a_long_line() {
        let text = "The quick brown fox jumps over the lazy dog. ".repeat(12);
        let pages: Vec<usize> = [1.0_f32, 1.25, 1.5]
            .into_iter()
            .map(|scale| {
                let laid =
                    crate::rich_layout::layout(&text, scale as f64, 20.0, 260.0, |_, _, px| {
                        px * 0.6
                    });
                crate::rich_layout::paginate(laid.lines, 3).len()
            })
            .collect();
        assert!(pages[0] < pages[1], "1.25x must paginate more: {pages:?}");
        assert!(pages[1] < pages[2], "1.5x must paginate more: {pages:?}");
    }

    #[test]
    fn setting_toggle_activates_on_release_not_press_and_cancels_when_away() {
        // Shared button automaton used by runtime settings rows.
        let press = crate::ui_blocks::step_button_pointer(true, true, true, true, false, false);
        assert!(press.armed);
        assert!(!press.activate, "press only arms the toggle");
        let release = crate::ui_blocks::step_button_pointer(true, true, false, false, true, true);
        assert!(release.activate, "release over the same row activates");
        let away = crate::ui_blocks::step_button_pointer(true, false, true, false, false, true);
        assert!(!away.armed);
        let cancel = crate::ui_blocks::step_button_pointer(true, true, false, false, true, false);
        assert!(!cancel.activate, "released after leaving does not activate");
    }

    #[test]
    fn labels_are_vertically_centred_and_clear_slider_track_and_knob() {
        use vn_core::theme::SliderStyle;
        let theme = theme_with(None);
        let style = SliderStyle::default();
        for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0)] {
            let lay = layout(w, h);
            let (tabs, _, _) = resolve_layout(&theme);
            for tab in 0..tabs.len() {
                let g = options_geometry(&theme, &lay, tab);
                for grp in &g.groups {
                    for r in &grp.rows {
                        let label_top = r.label_baseline - r.label_size as f32 * 0.8;
                        let label_bottom = r.label_baseline + r.label_size as f32 * 0.2;
                        assert!(label_top >= r.rect.y && label_bottom <= r.rect.y + r.rect.h);
                        let center = r.rect.y + r.rect.h * 0.5;
                        assert!(
                            (r.label_baseline - r.label_size as f32 * 0.3 - center).abs() < 0.01,
                            "label should be vertically centred"
                        );
                        if r.setting.kind == SettingKind::Slider {
                            let sl = crate::ui_blocks::slider_geometry(r.rect, &style, 0.0, &lay);
                            assert!(label_bottom <= sl.track.y, "label overlaps track");
                            assert!(label_bottom <= sl.knob.y, "label overlaps knob");
                            assert!(sl.track.y + sl.track.h <= r.rect.y + r.rect.h + 1e-3);
                        }
                    }
                }
            }
        }
    }
}
