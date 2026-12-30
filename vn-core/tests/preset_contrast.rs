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
struct Words(Vec<(String, f64, f64)>);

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
        assert!(pale < usual, "{what}: a disabled button must stay paler");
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
        let tabs = &theme.options.as_ref().unwrap().tabs;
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
    all.0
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
