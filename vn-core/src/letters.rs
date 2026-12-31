//! Which letters the game's fonts can show, text by text.
//!
//! The player draws a letter with the font of its text. A letter that font
//! lacks comes from the default game font, then from the second font
//! ([`crate::bundle::SECOND_FONT_PATH`]). A letter none of them has is a blank
//! spot in the game: [`check`] reports it with the text it stands in.
//!
//! Pure rules: the caller reads the font files and passes the letters they have.

use std::collections::{BTreeMap, BTreeSet};

use crate::issues::FixTarget;
use crate::model::{Exit, HotspotThen, LinePresentation, Project, Step};
use crate::screens::Screens;
use crate::theme::{FontRole, FontSpec, PlayerFontChoice, TextStyle, Theme, TitleAction};
use crate::validate::{Issue, IssueKind, Severity};

/// Missing letters named in one warning; the rest are counted.
pub const NAMED_LETTERS: usize = 5;

/// The letters one font has, as sorted ranges.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LetterSet {
    ranges: Vec<(u32, u32)>,
}

impl LetterSet {
    pub fn contains(&self, letter: char) -> bool {
        let letter = letter as u32;
        let after = self.ranges.partition_point(|(start, _)| *start <= letter);
        after > 0 && letter <= self.ranges[after - 1].1
    }

    /// From `(first, last)` code point pairs, in any order.
    pub fn from_ranges(ranges: &[(u32, u32)]) -> Self {
        let codepoints = ranges.iter().flat_map(|(first, last)| *first..=*last);
        codepoints.collect()
    }

    pub fn is_empty(&self) -> bool {
        self.ranges.is_empty()
    }
}

impl FromIterator<u32> for LetterSet {
    fn from_iter<I: IntoIterator<Item = u32>>(codepoints: I) -> Self {
        let mut all: Vec<u32> = codepoints.into_iter().collect();
        all.sort_unstable();
        let mut ranges: Vec<(u32, u32)> = Vec::new();
        for codepoint in all {
            match ranges.last_mut() {
                Some((_, end)) if codepoint <= end.saturating_add(1) => *end = codepoint,
                _ => ranges.push((codepoint, codepoint)),
            }
        }
        LetterSet { ranges }
    }
}

/// The letters of every font a game can draw with.
#[derive(Clone, Debug, Default)]
pub struct GameLetters {
    /// The default game font. `None`: not known, so texts drawn with it are not
    /// checked.
    pub game: Option<LetterSet>,
    /// The second font, for letters the others lack.
    pub second: Option<LetterSet>,
    /// The theme's own font files by asset path. A file that is not here (it is
    /// missing or broken, which has its own problem) is not checked.
    pub files: BTreeMap<String, LetterSet>,
}

/// Where a letter comes from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Source {
    Own,
    Game,
    Second,
    Missing,
}

impl GameLetters {
    /// The font that draws `letter` in a text of `file` (`None` = the default
    /// game font).
    fn source(&self, file: Option<&str>, letter: char) -> Source {
        let has = |set: &Option<LetterSet>| set.as_ref().is_some_and(|set| set.contains(letter));
        match file {
            None if self.game.is_none() || has(&self.game) => return Source::Own,
            None => {}
            Some(file) => match self.files.get(file) {
                None => return Source::Own,
                Some(set) if set.contains(letter) => return Source::Own,
                Some(_) if has(&self.game) => return Source::Game,
                Some(_) => {}
            },
        }
        if has(&self.second) {
            Source::Second
        } else {
            Source::Missing
        }
    }
}

/// One piece of text the game draws, with its font and its place.
#[derive(Clone, Debug, PartialEq)]
pub struct DrawnText {
    pub role: FontRole,
    /// `{font=…}`: a role name or a player font choice.
    pub font: Option<String>,
    pub bold: bool,
    pub italic: bool,
    pub text: String,
    pub place: TextPlace,
}

/// Where a text is written, so the editor can lead to it.
#[derive(Clone, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct TextPlace {
    pub scene: Option<String>,
    pub step: Option<usize>,
    pub field: String,
    /// The number of the line in its scene, from 1.
    pub line: Option<usize>,
    pub character: Option<String>,
    pub owner: TextOwner,
}

/// The file a text belongs to.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
pub enum TextOwner {
    #[default]
    Story,
    Theme,
    Screens,
}

/// What [`check`] found.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LetterReport {
    /// One warning per text with letters no font has.
    pub issues: Vec<Issue>,
    /// Letters to take from the second font.
    pub second: BTreeSet<char>,
    /// Some letter comes from another font than its text's own: a player that
    /// can't do that draws a blank spot.
    pub needs_other_font: bool,
}

pub fn role_name(role: FontRole) -> &'static str {
    match role {
        FontRole::Dialogue => "dialogue",
        FontRole::Name => "name",
        FontRole::Ui => "ui",
    }
}

fn role_named(name: &str) -> Option<FontRole> {
    match name {
        "dialogue" => Some(FontRole::Dialogue),
        "name" => Some(FontRole::Name),
        "ui" => Some(FontRole::Ui),
        _ => None,
    }
}

/// A player font choice as a font of its own; `None` for the default font.
pub fn choice_font(choice: &PlayerFontChoice) -> Option<FontSpec> {
    Some(FontSpec {
        path: choice.path.clone()?,
        license: choice.license.clone().unwrap_or_default(),
        bold: choice.bold.clone(),
        italic: choice.italic.clone(),
        bold_italic: choice.bold_italic.clone(),
    })
}

/// The theme's own font for a role name or a choice id; `None` for the default
/// game font. Name and ui follow the dialogue font when they have none.
pub fn font_named(theme: &Theme, name: &str) -> Option<FontSpec> {
    let fonts = &theme.fonts;
    let dialogue = fonts.dialogue.as_ref();
    match role_named(name) {
        Some(FontRole::Dialogue) => dialogue.cloned(),
        Some(FontRole::Name) => fonts.name.as_ref().or(dialogue).cloned(),
        Some(FontRole::Ui) => fonts.ui.as_ref().or(dialogue).cloned(),
        None => fonts
            .player_choices
            .iter()
            .find(|choice| choice.id == name)
            .and_then(choice_font),
    }
}

/// Every font file the theme names: the roles' fonts, the player's choices and
/// their bold and italic faces.
pub fn font_files(theme: &Theme) -> BTreeSet<String> {
    let fonts = &theme.fonts;
    let roles = [&fonts.dialogue, &fonts.name, &fonts.ui];
    let choices = fonts.player_choices.iter().filter_map(choice_font);
    let mut files = BTreeSet::new();
    for spec in roles.into_iter().flatten().cloned().chain(choices) {
        files.insert(spec.path);
        let faces = [spec.bold, spec.italic, spec.bold_italic];
        files.extend(faces.into_iter().flatten().map(|face| face.path));
    }
    files
}

/// The file a run is drawn with: the bold or italic face when the font has it.
fn face_path(spec: &FontSpec, bold: bool, italic: bool) -> &str {
    let face = match (bold, italic) {
        (true, true) => spec.bold_italic.as_ref(),
        (true, false) => spec.bold.as_ref(),
        (false, true) => spec.italic.as_ref(),
        (false, false) => None,
    };
    face.map_or(spec.path.as_str(), |face| face.path.as_str())
}

/// Every font file `text` can be drawn with, the usual one first; `None` is
/// the default game font. The player's own choice of a font adds the others.
fn files_of(theme: &Theme, text: &DrawnText) -> Vec<Option<String>> {
    let name = text.font.as_deref().unwrap_or(role_name(text.role));
    let path = |spec: &FontSpec| face_path(spec, text.bold, text.italic).to_string();
    let mut files = vec![font_named(theme, name).as_ref().map(path)];
    if let Some(role) = role_named(name) {
        for choice in &theme.fonts.player_choices {
            if choice.roles.contains(&role) {
                files.extend(choice_font(choice).as_ref().map(|spec| Some(path(spec))));
            }
        }
    }
    files
}

struct Collector<'a> {
    project: &'a Project,
    theme: &'a Theme,
    out: Vec<DrawnText>,
}

impl Collector<'_> {
    fn plain(&mut self, role: FontRole, text: &str, place: TextPlace) {
        if !text.is_empty() {
            self.out.push(DrawnText {
                role,
                font: None,
                bold: false,
                italic: false,
                text: text.to_string(),
                place,
            });
        }
    }

    fn rich(&mut self, role: FontRole, text: &str, place: &TextPlace) {
        for run in crate::rich::parse(text).runs {
            if !run.text.is_empty() {
                self.out.push(DrawnText {
                    role,
                    font: run.font,
                    bold: run.bold,
                    italic: run.italic,
                    text: run.text,
                    place: place.clone(),
                });
            }
        }
    }

    fn theme_text(&mut self, style: &TextStyle, default: FontRole, field: String, text: &str) {
        let place = TextPlace {
            field,
            owner: TextOwner::Theme,
            ..TextPlace::default()
        };
        self.plain(style.font.unwrap_or(default), text, place);
    }

    fn screens_text(&mut self, font: Option<FontRole>, field: String, text: &str) {
        let place = TextPlace {
            field,
            owner: TextOwner::Screens,
            ..TextPlace::default()
        };
        self.plain(font.unwrap_or(FontRole::Ui), text, place);
    }

    fn story(&mut self) {
        let theme = self.theme;
        let project = self.project;
        let project_field = |field: String| TextPlace {
            field,
            ..TextPlace::default()
        };
        self.plain(
            theme.title.title_text.font.unwrap_or(FontRole::Ui),
            &project.meta.title,
            project_field("title".into()),
        );
        let name_role = theme.dialogue.name.text.font.unwrap_or(FontRole::Name);
        for (id, character) in &project.characters {
            let mut place = project_field(format!("characters/{id}.display_name"));
            place.character = Some(id.clone());
            self.plain(name_role, &character.display_name, place);
        }
        let choice_role = theme.choices.button.text.font.unwrap_or(FontRole::Dialogue);
        for (id, scene) in &project.scenes {
            let scene_field = |field: String| TextPlace {
                scene: Some(id.clone()),
                field,
                ..TextPlace::default()
            };
            // Scene titles are drawn on the save slots.
            self.plain(
                theme.menus.button.text.font.unwrap_or(FontRole::Ui),
                &scene.title,
                scene_field("title".into()),
            );
            let mut line = 0;
            for (index, step) in scene.steps.iter().enumerate() {
                self.step(id, index, step, &mut line, "");
            }
            if let Exit::Choice { options } = &scene.exit {
                for (index, option) in options.iter().enumerate() {
                    let place = scene_field(format!("options[{index}].text"));
                    self.rich(choice_role, &option.text, &place);
                }
            }
        }
    }

    /// `prefix` leads to a step inside a hotspot's examine list.
    fn step(&mut self, scene: &str, index: usize, step: &Step, line: &mut usize, prefix: &str) {
        let theme = self.theme;
        let place = |field: String, line: Option<usize>| TextPlace {
            scene: Some(scene.to_string()),
            step: Some(index),
            field: format!("{prefix}{field}"),
            line,
            ..TextPlace::default()
        };
        match step {
            Step::Line {
                speaker,
                text,
                presentation,
                caption_style,
                ..
            } => {
                *line += 1;
                let mut role = theme.dialogue.text.font.unwrap_or(FontRole::Dialogue);
                if *presentation == LinePresentation::Caption {
                    let style = caption_style.as_deref().unwrap_or("default");
                    let own = theme.captions.styles.get(style).and_then(|s| s.font);
                    role = own.unwrap_or(role);
                }
                self.rich(role, text, &place("text".into(), Some(*line)));
                // A character's name is checked once, where it is written.
                let stranger = speaker
                    .as_deref()
                    .filter(|speaker| self.project.character(speaker).is_none());
                if let Some(speaker) = stranger {
                    let role = theme.dialogue.name.text.font.unwrap_or(FontRole::Name);
                    self.plain(role, speaker, place("speaker".into(), Some(*line)));
                }
            }
            Step::Choice { options, .. } => {
                let role = theme.choices.button.text.font.unwrap_or(FontRole::Dialogue);
                for (option_index, option) in options.iter().enumerate() {
                    let place = place(format!("options[{option_index}].label"), None);
                    self.rich(role, &option.label, &place);
                }
            }
            Step::Hotspots {
                hotspots, views, ..
            } => {
                let role = theme.hotspots.tooltip.style.font.unwrap_or(FontRole::Ui);
                let lists = std::iter::once((String::new(), hotspots)).chain(
                    views
                        .iter()
                        .enumerate()
                        .map(|(view, list)| (format!("views[{view}]."), &list.hotspots)),
                );
                for (view, list) in lists {
                    for (spot, hotspot) in list.iter().enumerate() {
                        let at = format!("{view}hotspots[{spot}]");
                        if let Some(tooltip) = &hotspot.tooltip {
                            self.plain(role, tooltip, place(format!("{at}.tooltip"), None));
                        }
                        if let Some(HotspotThen::Examine { examine }) = &hotspot.then {
                            for (substep, nested) in examine.steps.iter().enumerate() {
                                let prefix = format!("{prefix}{at}.then.examine.steps[{substep}].");
                                self.step(scene, index, nested, line, &prefix);
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    fn theme(&mut self) {
        let theme = self.theme;
        let strings = &theme.strings;
        let ui = FontRole::Ui;
        self.theme_text(
            &theme.title.subtitle_text,
            ui,
            "strings.title.subtitle".into(),
            &strings.title.subtitle,
        );
        for (index, button) in theme.title.buttons.iter().enumerate() {
            let menu = &strings.menu;
            let (key, word) = match button.action {
                TitleAction::NewGame => ("new_game", &menu.new_game),
                TitleAction::Continue => ("continue", &menu.r#continue),
                TitleAction::Load => ("load", &menu.load),
                TitleAction::Settings => ("settings", &menu.settings),
                TitleAction::Extras => ("extras", &menu.extras),
                TitleAction::Help => ("help", &menu.help),
                TitleAction::Credits => ("credits", &menu.credits),
                TitleAction::Quit => ("quit", &menu.quit),
            };
            let (field, text) = match &button.label {
                Some(label) => (format!("title.buttons[{index}].label"), label),
                None => (format!("strings.menu.{key}"), word),
            };
            self.theme_text(&theme.title.button.text, ui, field, text);
        }
        let menu = &strings.menu;
        for (key, text) in [
            ("load", &menu.load),
            ("settings", &menu.settings),
            ("resume", &menu.resume),
            ("save", &menu.save),
            ("backlog", &menu.backlog),
            ("title", &menu.title),
            ("back", &menu.back),
            ("empty_slot", &menu.empty_slot),
            ("achievements", &menu.achievements),
            ("jukebox", &menu.jukebox),
            ("jukebox_now_playing", &menu.jukebox_now_playing),
            ("jukebox_play", &menu.jukebox_play),
            ("jukebox_stop", &menu.jukebox_stop),
            ("jukebox_prev", &menu.jukebox_prev),
            ("jukebox_next", &menu.jukebox_next),
            ("jukebox_loop", &menu.jukebox_loop),
        ] {
            self.theme_text(
                &theme.menus.button.text,
                ui,
                format!("strings.menu.{key}"),
                text,
            );
        }
        let settings = &strings.settings;
        for (key, text) in [
            ("text_speed", &settings.text_speed),
            ("auto_advance", &settings.auto_advance),
            ("auto_delay", &settings.auto_delay),
            ("skip_unread", &settings.skip_unread),
            ("music_volume", &settings.music_volume),
            ("sound_volume", &settings.sound_volume),
        ] {
            let field = format!("strings.settings.{key}");
            self.theme_text(&theme.menus.button.text, ui, field, text);
        }
        let toasts = &strings.toasts;
        for (key, text) in [
            ("quick_saved", &toasts.quick_saved),
            ("nothing_to_load", &toasts.nothing_to_load),
            ("loaded_quick_save", &toasts.loaded_quick_save),
            ("no_saved_game", &toasts.no_saved_game),
            ("saved_slot", &toasts.saved_slot),
            ("empty_slot", &toasts.empty_slot),
            ("screenshot_saved", &toasts.screenshot_saved),
            ("screenshot_downloaded", &toasts.screenshot_downloaded),
            ("screenshot_failed", &toasts.screenshot_failed),
            ("fullscreen", &toasts.fullscreen),
            ("windowed", &toasts.windowed),
        ] {
            let field = format!("strings.toasts.{key}");
            self.theme_text(&theme.menus.button.text, ui, field, text);
        }
        let headings = &strings.headings;
        for (key, text) in [
            ("pause", &headings.pause),
            ("save_game", &headings.save_game),
            ("load_game", &headings.load_game),
            ("settings", &headings.settings),
            ("backlog", &headings.backlog),
        ] {
            let field = format!("strings.headings.{key}");
            self.theme_text(&theme.menus.heading, ui, field, text);
        }
        let hints = &strings.hints;
        for (key, text) in [
            ("backlog", &hints.backlog),
            ("save", &hints.save),
            ("load", &hints.load),
            ("settings", &hints.settings),
        ] {
            self.theme_text(&theme.menus.hint, ui, format!("strings.hints.{key}"), text);
        }
        // The hint without words is the player's own: a player from before it
        // shows none, so its arrows ask for no newer one.
        if theme.has_choice_hint() {
            self.theme_text(
                &theme.menus.button.text,
                ui,
                "strings.hints.choice".into(),
                &hints.choice,
            );
        }
        for (field, text) in [
            ("strings.headings.the_end", &headings.the_end),
            ("strings.hints.end", &hints.end),
        ] {
            let place = TextPlace {
                field: field.into(),
                owner: TextOwner::Theme,
                ..TextPlace::default()
            };
            self.plain(FontRole::Dialogue, text, place);
        }
        let quick = &strings.quick;
        for (key, text) in [
            ("backlog", &quick.backlog),
            ("skip", &quick.skip),
            ("auto", &quick.auto),
            ("save", &quick.save),
            ("load", &quick.load),
            ("quicksave", &quick.quicksave),
            ("quickload", &quick.quickload),
            ("settings", &quick.settings),
            ("menu", &quick.menu),
        ] {
            let field = format!("strings.quick.{key}");
            self.theme_text(&theme.quick_bar.button.text, ui, field, text);
        }
        for (index, button) in theme.quick_bar.buttons.iter().enumerate() {
            if let Some(label) = &button.label {
                let field = format!("quick_bar.buttons[{index}].label");
                self.theme_text(&theme.quick_bar.button.text, ui, field, label);
            }
        }
        if theme.dialogue.mode == crate::theme::DialogueMode::Adv {
            let adv = &theme.dialogue.adv;
            for (key, text) in [
                ("quote_open", &adv.quote_open),
                ("quote_close", &adv.quote_close),
                ("continue_indicator.glyph", &adv.continue_indicator.glyph),
            ] {
                let field = format!("dialogue.adv.{key}");
                self.theme_text(&adv.text_style, FontRole::Dialogue, field, text);
            }
        }
    }

    fn screens(&mut self, screens: &Screens) {
        let theme = self.theme;
        for (index, entry) in screens.splash.iter().enumerate() {
            let field = format!("splash[{index}].text");
            self.screens_text(theme.splash.text.font, field, &entry.text);
        }
        let row = &theme.help.row;
        for (index, section) in screens.help.iter().enumerate() {
            let at = format!("help[{index}]");
            self.screens_text(row.key_style.font, format!("{at}.title"), &section.title);
            for (index, entry) in section.rows.iter().enumerate() {
                let at = format!("{at}.rows[{index}]");
                self.screens_text(row.key_style.font, format!("{at}.keys"), &entry.keys);
                self.screens_text(row.action_style.font, format!("{at}.action"), &entry.action);
            }
        }
        let credits = &theme.extras.credits;
        for (index, page) in screens.credits.iter().enumerate() {
            let at = format!("credits[{index}]");
            let heading = credits.heading_style.font;
            self.screens_text(heading, format!("{at}.title"), &page.title);
            for (index, block) in page.sections.iter().enumerate() {
                let at = format!("{at}.sections[{index}]");
                self.screens_text(heading, format!("{at}.heading"), &block.heading);
                self.screens_text(credits.body_style.font, format!("{at}.body"), &block.body);
            }
        }
        for (index, track) in screens.jukebox.tracks.iter().enumerate() {
            let font = theme.extras.jukebox.now_playing_style.font;
            self.screens_text(font, format!("jukebox.tracks[{index}].title"), &track.title);
        }
        let card = &theme.extras.achievements.card;
        for (index, achievement) in screens.achievements.iter().enumerate() {
            let at = format!("achievements[{index}]");
            let title = card.title_style.font;
            self.screens_text(title, format!("{at}.title"), &achievement.title);
            let text = &achievement.description;
            self.screens_text(card.preview_style.font, format!("{at}.description"), text);
        }
        self.theme_text(
            &card.title_style,
            FontRole::Ui,
            "extras.achievements.locked_text".into(),
            &theme.extras.achievements.locked_text,
        );
    }
}

/// Every text the game draws, with its font and its place.
pub fn drawn_texts(project: &Project, theme: &Theme, screens: Option<&Screens>) -> Vec<DrawnText> {
    let mut collector = Collector {
        project,
        theme,
        out: Vec::new(),
    };
    collector.story();
    collector.theme();
    if let Some(screens) = screens {
        collector.screens(screens);
    }
    collector.out
}

/// The missing letters of one text and the first font that lacks them.
struct Gap {
    font: (String, Option<String>),
    files: BTreeSet<String>,
    letters: Vec<char>,
}

/// Check every text of the game against the letters of its fonts. `other` is
/// all the text of the game, also what [`drawn_texts`] does not place (the
/// authors page, small settings words): letters only there are taken from the
/// second font, not reported.
pub fn check(
    project: &Project,
    theme: &Theme,
    screens: Option<&Screens>,
    letters: &GameLetters,
    other: &str,
) -> LetterReport {
    let mut report = LetterReport::default();
    let mut gaps: Vec<(TextPlace, Gap)> = Vec::new();
    let mut placed: BTreeSet<char> = BTreeSet::new();
    for text in drawn_texts(project, theme, screens) {
        placed.extend(text.text.chars());
        for file in files_of(theme, &text) {
            for letter in text.text.chars().filter(|letter| !letter.is_control()) {
                match letters.source(file.as_deref(), letter) {
                    Source::Own => continue,
                    Source::Game => report.needs_other_font = true,
                    Source::Second => {
                        report.needs_other_font = true;
                        report.second.insert(letter);
                    }
                    Source::Missing => {
                        // The runs of one text come one after another.
                        if gaps.last().is_none_or(|(place, _)| *place != text.place) {
                            let name = text.font.as_deref().unwrap_or(role_name(text.role));
                            let gap = Gap {
                                font: (name.to_string(), file.clone()),
                                files: BTreeSet::new(),
                                letters: Vec::new(),
                            };
                            gaps.push((text.place.clone(), gap));
                        }
                        let gap = &mut gaps.last_mut().expect("just pushed").1;
                        gap.files.extend(file.clone());
                        if !gap.letters.contains(&letter) {
                            gap.letters.push(letter);
                        }
                    }
                }
            }
        }
    }
    let ui = font_named(theme, "ui").map(|spec| spec.path);
    let unplaced: BTreeSet<char> = other.chars().filter(|c| !placed.contains(c)).collect();
    for letter in unplaced.into_iter().filter(|c| !c.is_control()) {
        if letters.source(ui.as_deref(), letter) == Source::Second {
            report.needs_other_font = true;
            report.second.insert(letter);
        }
    }
    // A menu word can stand on two screens: one warning for it.
    let mut seen = BTreeSet::new();
    report.issues = gaps
        .into_iter()
        .filter(|(place, _)| seen.insert(place.clone()))
        .map(|(place, gap)| issue(project, place, gap))
        .collect();
    report
}

/// The name of a font for the artist: its file name without the ending.
fn font_title(path: &str) -> &str {
    let file = path.rsplit('/').next().unwrap_or(path);
    let stem = file.rsplit_once('.').map_or(file, |(stem, _)| stem);
    stem.strip_suffix("-Regular").unwrap_or(stem)
}

fn issue(project: &Project, place: TextPlace, gap: Gap) -> Issue {
    let (role, file) = gap.font;
    let named: Vec<String> = gap
        .letters
        .iter()
        .take(NAMED_LETTERS)
        .map(char::to_string)
        .collect();
    let more = gap.letters.len() - named.len();
    let mut params: BTreeMap<String, String> = BTreeMap::from([
        ("field".to_string(), place.field.clone()),
        ("chars".to_string(), named.join(" ")),
        ("role".to_string(), role.clone()),
    ]);
    let mut set = |key: &str, value: String| {
        params.insert(key.to_string(), value);
    };
    if more > 0 {
        set("more", more.to_string());
    }
    if let Some(path) = &file {
        set("value", path.clone());
        set("font", font_title(path).to_string());
        set(
            "fonts",
            gap.files.into_iter().collect::<Vec<_>>().join(", "),
        );
    }
    let scene = place.scene.as_deref().and_then(|id| project.scene(id));
    if let Some(scene) = scene {
        let title = if scene.title.is_empty() {
            &scene.id
        } else {
            &scene.title
        };
        set("scene", scene.id.clone());
        set("scene_title", title.clone());
    }
    if let Some(step) = place.step {
        set("step", (step + 1).to_string());
    }
    if let Some(line) = place.line {
        set("line_number", line.to_string());
    }
    if let Some(character) = place
        .character
        .as_deref()
        .and_then(|id| project.character(id))
    {
        set("character", character.id.clone());
        set("character_name", character.display_name.clone());
    }
    let target = match place.owner {
        TextOwner::Theme => FixTarget::theme_field(place.field.clone()),
        TextOwner::Screens => FixTarget::screens_field(place.field.clone(), None),
        TextOwner::Story => match &place.scene {
            None => FixTarget::project_field(place.field.clone()),
            Some(id) => {
                let step = place.step.and_then(|index| scene?.steps.get(index));
                let step_id = step.map(|step| step.id().to_string());
                FixTarget::story_field(id.clone(), place.step, step_id, place.field.clone())
            }
        },
    };
    let font = file.map_or(format!("The {role} font"), |path| {
        format!("The {role} font \"{path}\"")
    });
    let where_ = match (scene, place.line) {
        (Some(scene), Some(line)) => format!("scene \"{}\", line {line}", scene.title),
        (Some(scene), None) => format!("scene \"{}\"", scene.title),
        _ => place.field.clone(),
    };
    let rest = if more > 0 {
        format!(" and {more} more")
    } else {
        String::new()
    };
    Issue {
        severity: Severity::Warning,
        kind: IssueKind::UnrenderableCharacters,
        reason: None,
        scene: place.scene,
        step: place.step,
        field: place.field,
        message: format!(
            "{font} can't show {}{rest} ({where_}). Replace the character or choose another font.",
            named.join(" ")
        ),
        params,
        target,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(letters: &str) -> LetterSet {
        letters.chars().map(u32::from).collect()
    }

    fn project(steps: &str, exit: &str) -> Project {
        Project::from_files(BTreeMap::from([
            (
                "project.json".to_string(),
                r#"{"format_version":8,"title":"T","start_scene":"roof"}"#.to_string(),
            ),
            (
                "characters/anna.json".to_string(),
                r#"{"id":"anna","display_name":"Ґанна","expressions":{}}"#.to_string(),
            ),
            (
                "scenes/roof.json".to_string(),
                format!(
                    r#"{{"id":"roof","title":"Roof","graph_pos":{{"x":0,"y":0}},"steps":[{steps}],"exit":{exit}}}"#
                ),
            ),
        ]))
        .unwrap()
    }

    /// Printable ASCII plus `extra`.
    fn latin(extra: &str) -> LetterSet {
        (0x20..0x7f).chain(extra.chars().map(u32::from)).collect()
    }

    fn theme(json: &str) -> Theme {
        Theme::from_json(json).unwrap()
    }

    fn letters(second: Option<&str>) -> GameLetters {
        GameLetters {
            game: Some(latin("—анґ")),
            second: second.map(set),
            files: BTreeMap::new(),
        }
    }

    const END: &str = r#"{"type":"end"}"#;

    fn story(report: &LetterReport) -> Vec<&Issue> {
        report.issues.iter().filter(|i| i.scene.is_some()).collect()
    }

    #[test]
    fn a_letter_set_joins_neighbours_and_finds_edges() {
        let set: LetterSet = [5u32, 0x41, 0x43, 0x42, 0x42, 0x61].into_iter().collect();
        assert_eq!(set.ranges, [(5, 5), (0x41, 0x43), (0x61, 0x61)]);
        assert!(set.contains('A') && set.contains('C') && set.contains('a'));
        assert!(!set.contains('@') && !set.contains('D') && !set.contains('b'));
        assert!(!LetterSet::default().contains('A'));
    }

    #[test]
    fn a_missing_letter_names_the_scene_the_line_and_the_font() {
        let project = project(
            r#"{"type":"line","id":"a","text":"ok"},{"type":"sound","id":"b","asset":"assets/a.ogg"},{"type":"line","id":"c","text":"Tea ☕ and ☕"}"#,
            END,
        );
        let report = check(&project, &Theme::default(), None, &letters(None), "");
        let issues = story(&report);
        assert_eq!(issues.len(), 1, "{issues:?}");
        let issue = issues[0];
        assert_eq!(issue.severity, Severity::Warning);
        assert_eq!((issue.step, issue.field.as_str()), (Some(2), "text"));
        assert_eq!(issue.params["chars"], "☕");
        assert_eq!(issue.params["role"], "dialogue");
        assert_eq!(issue.params["line_number"], "2");
        assert_eq!(issue.params["scene_title"], "Roof");
        assert!(!issue.params.contains_key("font"));
        assert!(matches!(
            &issue.target,
            FixTarget::StoryField { scene_id, step_id: Some(step), .. }
                if scene_id == "roof" && step == "c"
        ));
        assert!(!report.needs_other_font);
    }

    #[test]
    fn a_letter_of_the_second_font_is_taken_and_not_reported() {
        let project = project(r#"{"type":"line","id":"a","text":"ї ☕"}"#, END);
        let report = check(&project, &Theme::default(), None, &letters(Some("їҐ")), "₴");
        assert_eq!(story(&report)[0].params["chars"], "☕");
        // «Ґ» of the character's name counts too.
        assert_eq!(report.second, BTreeSet::from(['Ґ', 'ї']));
        assert!(report.needs_other_font);
    }

    #[test]
    fn text_the_main_font_covers_needs_nothing() {
        let mut project = project(r#"{"type":"line","id":"a","text":"plain — text"}"#, END);
        project.characters.clear();
        let report = check(&project, &Theme::default(), None, &letters(Some("ї—")), "x");
        assert_eq!(report, LetterReport::default());
    }

    #[test]
    fn letters_without_a_known_place_are_taken_from_the_second_font() {
        let mut project = project("", END);
        project.characters.clear();
        let report = check(
            &project,
            &Theme::default(),
            None,
            &letters(Some("ї")),
            "ї☕",
        );
        assert_eq!(report.second, BTreeSet::from(['ї']));
        assert!(report.issues.is_empty());
    }

    #[test]
    fn an_own_font_borrows_from_the_game_font_and_is_named() {
        let project = project(r#"{"type":"line","id":"a","text":"а ☕"}"#, END);
        let theme = theme(
            r#"{"fonts":{"dialogue":{"path":"assets/fonts/Lora-Regular.ttf","license":"assets/fonts/l.txt"}}}"#,
        );
        let mut letters = letters(None);
        letters
            .files
            .insert("assets/fonts/Lora-Regular.ttf".into(), latin(""));
        let report = check(&project, &theme, None, &letters, "");
        let issue = story(&report)[0];
        assert_eq!(issue.params["chars"], "☕");
        assert_eq!(issue.params["font"], "Lora");
        assert!(report.needs_other_font, "«а» comes from the game font");
        assert!(report.second.is_empty());
        // A file nobody could read is not checked: it has a problem of its own.
        letters.files.clear();
        assert!(check(&project, &theme, None, &letters, "")
            .issues
            .is_empty());
    }

    #[test]
    fn five_letters_are_named_and_the_rest_counted_once_per_text() {
        let project = project(
            r#"{"type":"line","id":"a","text":"☀{b}☁{/b}☂☃★☎☏"}"#,
            r#"{"type":"choice","options":[{"text":"☕","target":"roof"}]}"#,
        );
        let report = check(&project, &Theme::default(), None, &letters(None), "");
        let issues = story(&report);
        assert_eq!(issues.len(), 2, "{issues:?}");
        assert_eq!(issues[0].params["chars"], "☀ ☁ ☂ ☃ ★");
        assert_eq!(issues[0].params["more"], "2");
        assert_eq!(issues[1].field, "options[0].text");
        assert!(!issues[1].params.contains_key("line_number"));
    }

    #[test]
    fn hotspot_words_and_lines_inside_them_are_checked() {
        let project = project(
            r#"{"type":"hotspots","id":"h","hotspots":[{"id":"cup","tooltip":"☕","area":{"kind":"rect","x":0,"y":0,"w":1,"h":1},"then":{"examine":{"steps":[{"type":"line","id":"n","text":"★"}]}}}]}"#,
            END,
        );
        let report = check(&project, &Theme::default(), None, &letters(None), "");
        let fields: Vec<&str> = story(&report).iter().map(|i| i.field.as_str()).collect();
        assert_eq!(
            fields,
            [
                "hotspots[0].tooltip",
                "hotspots[0].then.examine.steps[0].text"
            ]
        );
        assert!(story(&report).iter().all(|issue| issue.step == Some(0)));
    }

    #[test]
    fn menu_words_lead_to_the_theme() {
        let mut project = project("", END);
        project.characters.clear();
        let theme = theme(r#"{"strings":{"menu":{"new_game":"☕"}}}"#);
        let report = check(&project, &theme, None, &letters(None), "");
        assert_eq!(report.issues.len(), 1, "{:?}", report.issues);
        assert_eq!(report.issues[0].params["role"], "ui");
        assert_eq!(
            report.issues[0].target,
            FixTarget::theme_field("strings.menu.new_game")
        );
    }
}
