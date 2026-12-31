//! Every word drawn in a built-in style can be read: at least 4.5:1 against
//! what is behind it, and 3:1 for a button that can't be pressed, which stays
//! paler than one that can.

use vn_core::style::{apply_style_preset, bundled_presets};
use vn_core::theme::{
    ButtonStyle, ButtonVariant, CardStyle, StateStyle, Theme, SETTING_VALUE_COLOR,
};
use vn_core::AssetIndex;

type Rgb = [f64; 3];

const BLACK: Rgb = [0.0; 3];
const WHITE: Rgb = [255.0; 3];
/// What the player lays over the scene behind the answers.
const CHOICE_SHADE: Rgb = [4.0, 6.0, 12.0];
/// The player draws the text and the date of a save card a little see-through
/// (`draw_save_card`).
const PREVIEW_ALPHA: f64 = 0.9;
const TIME_ALPHA: f64 = 0.8;

fn rgb(color: &str) -> Rgb {
    let at = |i: usize| u8::from_str_radix(&color[i..i + 2], 16).unwrap() as f64;
    [at(1), at(3), at(5)]
}

fn over(color: &str, alpha: f64, back: Rgb) -> Rgb {
    let front = rgb(color);
    std::array::from_fn(|i| front[i] * alpha + back[i] * (1.0 - alpha))
}

fn contrast(a: Rgb, b: Rgb) -> f64 {
    let light = |c: Rgb| {
        let part = |v: f64| {
            let v = v / 255.0;
            if v <= 0.03928 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * part(c[0]) + 0.7152 * part(c[1]) + 0.0722 * part(c[2])
    };
    let (a, b) = (light(a), light(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

#[derive(Default)]
struct Words(Vec<(String, f64, f64)>, Vec<String>);

impl Words {
    fn on(&mut self, what: &str, color: &str, alpha: f64, back: Rgb) {
        self.0.push((
            what.to_string(),
            contrast(over(color, alpha, back), back),
            4.5,
        ));
    }

    fn button(&mut self, what: &str, button: &ButtonStyle, back: Rgb) {
        // "Words only": the fill of the states is not drawn.
        let fill = |style: &StateStyle| match button.variant {
            ButtonVariant::Text => back,
            _ => fill(style, back),
        };
        for (state, style) in [
            ("normal", &button.normal),
            ("hover", &button.hover),
            ("pressed", &button.pressed),
        ] {
            self.on(
                &format!("{what} {state}"),
                words(button, state),
                1.0,
                fill(style),
            );
        }
        let off = &button.disabled;
        let box_ = fill(off);
        let pale = contrast(over(words(button, "disabled"), off.opacity, box_), box_);
        self.0.push((format!("{what} disabled"), pale, 3.0));
        let usual = fill(&button.normal);
        let usual = contrast(rgb(words(button, "normal")), usual);
        if pale >= usual {
            self.1
                .push(format!("{what}: a disabled button must stay paler"));
        }
    }

    fn card(&mut self, what: &str, card: &CardStyle, alphas: [f64; 2], back: Rgb) {
        self.on(&format!("{what} title"), &card.title_style.color, 1.0, back);
        self.on(
            &format!("{what} text"),
            &card.preview_style.color,
            alphas[0],
            back,
        );
        self.on(
            &format!("{what} date"),
            &card.time_style.color,
            alphas[1],
            back,
        );
    }
}

fn own<'a>(button: &'a ButtonStyle, state: &str) -> Option<&'a str> {
    let colors = &button.text_colors;
    match state {
        "hover" => colors.hover.as_deref(),
        "pressed" => colors.pressed.as_deref(),
        "disabled" => colors.disabled.as_deref(),
        _ => None,
    }
}

fn words<'a>(button: &'a ButtonStyle, state: &str) -> &'a str {
    own(button, state).unwrap_or(&button.text.color)
}

fn fill(state: &StateStyle, back: Rgb) -> Rgb {
    over(&state.color, state.opacity, back)
}

fn drawn(theme: &Theme) -> Vec<(String, f64, f64)> {
    let words = drawn_as_is(theme);
    assert!(words.1.is_empty(), "{:?}", words.1);
    words.0
}

fn drawn_as_is(theme: &Theme) -> Words {
    let mut all = Words::default();
    let title = rgb(&theme.title.background_color);
    // Dialogue and menus let the scene through: the darkest and the lightest one.
    for (scene, behind) in [("dark", BLACK), ("light", WHITE)] {
        let dialogue = &theme.dialogue;
        let box_ = over(&dialogue.r#box.color, dialogue.r#box.opacity, behind);
        all.on(
            &format!("dialogue on {scene}"),
            &dialogue.text.color,
            1.0,
            box_,
        );
        let plate = &dialogue.name.plate;
        let plate = match plate.color.as_deref() {
            Some(color) => over(color, plate.opacity, box_),
            None => box_,
        };
        all.on(
            &format!("name on {scene}"),
            &dialogue.name.text.color,
            1.0,
            plate,
        );
        all.button("quick bar", &theme.quick_bar.button, box_);
        let menus = &theme.menus;
        let menu = over(&menus.background_color, menus.background_opacity, behind);
        all.on(
            &format!("heading on {scene}"),
            &menus.heading.color,
            1.0,
            menu,
        );
        all.on(&format!("hint on {scene}"), &menus.hint.color, 1.0, menu);
        all.button("menu", &menus.button, menu);
        for (state, style) in [
            ("normal", &menus.button.normal),
            ("hover", &menus.button.hover),
            ("pressed", &menus.button.pressed),
        ] {
            let value = own(&menus.button, state)
                .or(menus.slider.value_color.as_deref())
                .unwrap_or(SETTING_VALUE_COLOR);
            all.on(
                &format!("setting value {state}"),
                value,
                1.0,
                fill(style, menu),
            );
        }
        let card = &theme.save_slots.card;
        let alphas = [PREVIEW_ALPHA, TIME_ALPHA];
        all.card(
            "save card",
            card,
            alphas,
            over(&card.background, card.opacity, menu),
        );
        // A card pointed at or pressed is drawn over the menu button's state.
        for (state, style) in [
            ("hover", &menus.button.hover),
            ("pressed", &menus.button.pressed),
        ] {
            let mut card = card.clone();
            if let Some(own) = own(&menus.button, state) {
                card.title_style.color.replace_range(.., own);
                card.preview_style.color.replace_range(.., own);
                card.time_style.color.replace_range(.., own);
            }
            all.card(
                &format!("save card {state}"),
                &card,
                alphas,
                fill(style, menu),
            );
        }
        let built_in = vn_core::theme::OptionsLayout::built_in();
        let tabs = &theme.options.as_ref().unwrap_or(&built_in).tabs;
        all.button("settings tabs", &tabs.style, menu);
        all.button("page arrows", &theme.save_slots.pages.page_arrows, menu);
        let extras = &theme.extras;
        all.button("extras tabs", &extras.tabs.style, menu);
        all.button("transport", &extras.jukebox.transport_style, menu);
        all.on(
            "now playing",
            &extras.jukebox.now_playing_style.color,
            1.0,
            menu,
        );
        let card = &extras.achievements.card;
        all.card(
            "achievement",
            card,
            [PREVIEW_ALPHA, 1.0],
            over(&card.background, card.opacity, menu),
        );
        all.on(
            "credits heading",
            &extras.credits.heading_style.color,
            1.0,
            menu,
        );
        all.on("credits", &extras.credits.body_style.color, 1.0, menu);
        all.button("help tabs", &theme.help.tabs.style, menu);
        all.on("help key", &theme.help.row.key_style.color, 1.0, menu);
        all.on("help action", &theme.help.row.action_style.color, 1.0, menu);
    }
    all.on("game title", &theme.title.title_text.color, 1.0, title);
    all.on("subtitle", &theme.title.subtitle_text.color, 1.0, title);
    all.on(
        "version",
        &theme.title.version_label.style.color,
        1.0,
        title,
    );
    all.button("title", &theme.title.button, title);
    all.button("answer", &theme.choices.button, CHOICE_SHADE);
    all
}

fn styled(theme: &Theme, id: &str) -> Theme {
    let presets = bundled_presets();
    let preset = presets.iter().find(|preset| preset.id == id).unwrap();
    apply_style_preset(theme, preset, &AssetIndex::default())
        .unwrap()
        .theme
}

#[test]
fn every_word_of_the_built_in_styles_can_be_read() {
    let mut pale = Vec::new();
    for preset in bundled_presets() {
        for (what, got, least) in drawn(&styled(&Theme::default(), &preset.id)) {
            if got < least {
                pale.push(format!("{}: {what} {got:.2}, needs {least}", preset.id));
            }
        }
    }
    assert!(pale.is_empty(), "{}", pale.join("\n"));
}

/// A colour one style sets must not stay behind when the next one comes.
#[test]
fn a_style_over_another_reads_as_well_as_on_its_own() {
    let ids: Vec<String> = bundled_presets().into_iter().map(|p| p.id).collect();
    for first in &ids {
        for second in &ids {
            let over = drawn(&styled(&styled(&Theme::default(), first), second));
            let alone = drawn(&styled(&Theme::default(), second));
            assert_eq!(over, alone, "{second} after {first}");
        }
    }
}

/// A theme without `options` shows the built-in Settings screen; a style has
/// to write it out to colour its tabs, and changes nothing else in it.
#[test]
fn a_style_keeps_the_settings_screen_of_a_theme_without_options() {
    use vn_core::theme::OptionsLayout;
    let built_in = OptionsLayout::built_in();
    for preset in bundled_presets() {
        let options = styled(&Theme::default(), &preset.id).options.unwrap();
        assert_eq!(options.groups, built_in.groups);
        assert_eq!(options.tabs.items, built_in.tabs.items);
        assert_eq!(options.tabs.orientation, built_in.tabs.orientation);
        assert_eq!(options.tabs.gap, built_in.tabs.gap);
        assert_eq!(options.tabs.position, built_in.tabs.position);
        assert_eq!(options.tabs.style.text.size, built_in.tabs.style.text.size);
        assert_eq!(options.tabs.style.variant, built_in.tabs.style.variant);
    }
}

/// Every colour and opacity of an earlier style, changed one at a time as the
/// artist could: the change survives the new version, and no words get harder
/// to read than they were, unless they are still read well (#82baaisc).
fn the_new_version_never_spoils_words(id: &str, version: usize) {
    use vn_core::style_versions::{previous_presets, style_origin};
    fn leaves(value: &serde_json::Value, path: &str, out: &mut Vec<String>) {
        match value.as_object() {
            Some(map) => {
                for (key, child) in map {
                    leaves(child, &format!("{path}/{key}"), out);
                }
            }
            None => out.push(path.to_string()),
        }
    }
    let mut bad = Vec::new();
    let olds = previous_presets();
    let olds: Vec<_> = olds.iter().filter(|old| old.id == id).collect();
    assert_eq!(olds.len(), 2, "a test for each version");
    for old in [olds[version]] {
        let worn = vn_core::style::merge_theme_patch(&Theme::default(), &old.theme).unwrap();
        let worn = serde_json::to_value(worn).unwrap();
        let mut paths = Vec::new();
        leaves(&old.theme, "", &mut paths);
        for path in paths {
            let values: Vec<serde_json::Value> = match worn.pointer(&path) {
                Some(value) if value.as_str().is_some_and(|text| text.starts_with('#')) => {
                    ["#000000", "#808080", "#ffffff"].map(Into::into).into()
                }
                Some(value) if value.is_number() && path.ends_with("opacity") => {
                    [0.1, 1.0].map(Into::into).into()
                }
                _ => continue,
            };
            for value in values {
                let mut edited = worn.clone();
                *edited.pointer_mut(&path).unwrap() = value.clone();
                let edited: Theme = serde_json::from_value(edited).unwrap();
                let found = style_origin(&edited).unwrap();
                assert_eq!(found.id, old.id);
                let Some(update) = found.update else { continue };
                let next = serde_json::to_value(&update.theme).unwrap();
                let now = serde_json::to_value(&edited).unwrap();
                assert_eq!(
                    next.pointer(&path),
                    now.pointer(&path),
                    "{}: {path}",
                    old.id
                );
                let (was, is) = (drawn_as_is(&edited).0, drawn_as_is(&update.theme).0);
                for ((what, before, least), (_, after, _)) in was.iter().zip(&is) {
                    if *after + 0.005 < before.min(*least) {
                        bad.push(format!(
                            "{}: {path} = {value}: {what} {before:.2} -> {after:.2}",
                            old.id
                        ));
                    }
                }
            }
        }
    }
    assert!(
        bad.is_empty(),
        "{} cases\n{}",
        bad.len(),
        bad[..bad.len().min(40)].join("\n")
    );
}

/// The look a style was put on may have buttons of another kind: words only or
/// in a box. The styles do not set that, and the new version suits both.
#[test]
fn the_new_version_never_spoils_words_on_buttons_of_another_kind() {
    use vn_core::style_versions::{previous_presets, style_origin};
    const BUTTONS: [&str; 9] = [
        "/title/button",
        "/menus/button",
        "/quick_bar/button",
        "/choices/button",
        "/save_slots/pages/page_arrows",
        "/extras/tabs/style",
        "/extras/jukebox/transport_style",
        "/help/tabs/style",
        "/options/tabs/style",
    ];
    let example = |name: &str| {
        let path = format!(
            "{}/../examples/{name}/theme.json",
            env!("CARGO_MANIFEST_DIR")
        );
        Theme::from_json(&std::fs::read_to_string(path).unwrap()).unwrap()
    };
    let mut bad = Vec::new();
    for base in [
        Theme::default(),
        example("demo"),
        example("last-sunbeam"),
        example("tutorial/en"),
    ] {
        for old in previous_presets() {
            let mut worn = vn_core::style::merge_theme_patch(&base, &old.theme).unwrap();
            worn.options
                .get_or_insert_with(vn_core::theme::OptionsLayout::built_in);
            let worn = serde_json::to_value(worn).unwrap();
            for button in BUTTONS {
                for variant in ["box", "text"] {
                    let mut worn = worn.clone();
                    worn.pointer_mut(button).unwrap()["variant"] = variant.into();
                    let worn: Theme = serde_json::from_value(worn).unwrap();
                    let next = style_origin(&worn).unwrap().update.unwrap().theme;
                    let (was, is) = (drawn_as_is(&worn).0, drawn_as_is(&next).0);
                    for ((what, before, least), (_, after, _)) in was.iter().zip(&is) {
                        if *after + 0.005 < before.min(*least) {
                            bad.push(format!(
                                "{}: {button} {variant}: {what} {before:.2} -> {after:.2}",
                                old.id
                            ));
                        }
                    }
                }
            }
        }
    }
    bad.sort();
    bad.dedup();
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

/// One test a style and version: they run side by side.
macro_rules! never_spoils_words {
    ($($id:ident),*) => {
        mod the_new_version_never_spoils_words_over_the_artists_changes {
            $(mod $id {
                #[test]
                fn from_the_first() {
                    crate::the_new_version_never_spoils_words(stringify!($id), 0);
                }

                #[test]
                fn from_the_second() {
                    crate::the_new_version_never_spoils_words(stringify!($id), 1);
                }
            })*

            #[test]
            fn every_style_is_here() {
                let ids: Vec<String> = vn_core::style::bundled_presets()
                    .into_iter()
                    .map(|preset| preset.id)
                    .collect();
                assert_eq!(ids, [$(stringify!($id)),*]);
            }
        }
    };
}
never_spoils_words!(
    classic_night,
    paper,
    high_contrast,
    warm_ink,
    mono,
    arcade_blue
);
