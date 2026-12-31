//! What a brand-new project starts with, in the editor's language.
//!
//! The game's own words (menus, headings, hints, the first scene's title)
//! belong to the artist, so the editor never translates them later. A project
//! created while the editor speaks Russian instead *starts* with Russian words,
//! written as ordinary explicit theme values. English keeps the built-in
//! defaults. Existing projects are never touched.

use crate::theme::{
    Headings, HintStrings, MenuStrings, OptionGroup, OptionsLayout, QuickStrings, SettingsStrings,
    Strings, Theme, TitleStrings, ToastStrings,
};

/// The language of a new project's starter words: `"ru"` or English.
fn is_russian(lang: &str) -> bool {
    lang.trim().to_ascii_lowercase().starts_with("ru")
}

/// The first scene's title.
pub fn starter_scene_title(lang: &str) -> &'static str {
    if is_russian(lang) {
        "Начало"
    } else {
        "Start"
    }
}

/// The game's words for a new project. The title subtitle starts empty: the
/// project title already stands above it.
pub fn starter_strings(lang: &str) -> Strings {
    let mut strings = if is_russian(lang) {
        russian_strings()
    } else {
        english_strings()
    };
    strings.title = TitleStrings {
        subtitle: String::new(),
    };
    strings
}

/// The theme a new project is written with.
pub fn starter_theme(lang: &str, base_width: u32, base_height: u32) -> Theme {
    let mut theme = Theme::default();
    theme.screen.base_width = base_width;
    theme.screen.base_height = base_height;
    theme.strings = starter_strings(lang);
    // New projects dim a visited zone a little so the artist can see which
    // zones were already looked at. Old themes keep the format default (0).
    theme.hotspots.visited.dim = 0.35;
    // New projects blur the game behind an in-game menu, so the words of a
    // choice do not show between its buttons. Old themes keep 0/0.
    theme.menus.chrome.backdrop.game_frame_blur = 8.0;
    theme.menus.chrome.backdrop.game_frame_dim = 0.25;
    // New projects start every row of the save list at one left edge. Old
    // themes keep the empty slots' label centred.
    theme.save_slots.empty_align = crate::theme::EmptySlotAlign::Left;
    // New projects give an answer of two lines some room above and below. Old
    // themes keep 58, where the lines touch the button's edges.
    theme.choices.height = 66.0;
    // New projects keep the question on screen while the player answers it. In
    // old ones the box goes and the answers have the whole screen.
    theme.choices.keep_last_line = true;
    // New projects have a Back button under the saves. In old themes it would
    // take the room of a slot.
    theme.save_slots.back_button = true;
    theme.quick_bar.word_margin = 7.0;
    // New projects start the title buttons a little lower, so that five of them
    // stay off the line above. Old themes keep the middle.
    theme.title.button_position.y = 0.55;
    theme.options = Some(starter_options(lang));
    theme
}

/// The Settings screen of a new project: the skipping switches are beside the
/// text settings, and the volumes are one list. Old themes keep
/// `OptionsLayout::built_in`.
fn starter_options(lang: &str) -> OptionsLayout {
    let mut options = OptionsLayout::built_in();
    let is_skip = |item: &String| item.starts_with("skip.");
    for group in &mut options.groups {
        group.items.retain(|item| !is_skip(item));
    }
    let volumes: Vec<String> = options
        .groups
        .iter()
        .filter(|group| group.tab == "sound")
        .flat_map(|group| group.items.clone())
        .collect();
    options
        .groups
        .retain(|group| group.tab != "sound" || group.column == 0);
    if let Some(sound) = options.groups.iter_mut().find(|group| group.tab == "sound") {
        sound.items = volumes;
    }
    let after_text = options
        .groups
        .iter()
        .position(|group| group.tab == "text")
        .map_or(options.groups.len(), |index| index + 1);
    options.groups.insert(
        after_text,
        OptionGroup {
            id: "text-1".into(),
            tab: "text".into(),
            // The word itself: a title that is no known key is drawn as it is.
            title_key: if is_russian(lang) {
                "Пропуск"
            } else {
                "Skipping"
            }
            .into(),
            column: 1,
            items: vec!["skip.unread".into(), "skip.after_choices".into()],
        },
    );
    options
}

/// The built-in words, but for the ones players found technical or cut
/// (#mnxgnegh). Old themes keep those.
fn english_strings() -> Strings {
    let mut strings = Strings::default();
    strings.quick.quicksave = s("Quick save");
    strings.quick.quickload = s("Quick load");
    strings.hints.save = s("Choose a slot");
    strings.hints.load = s("Choose a save");
    strings.hints.settings = s("Esc or right-click to go back");
    strings.hints.choice = s("↑ ↓ to pick an answer, Enter to confirm");
    strings
}

fn s(text: &str) -> String {
    text.to_string()
}

fn russian_strings() -> Strings {
    Strings {
        menu: MenuStrings {
            new_game: s("Новая игра"),
            r#continue: s("Продолжить"),
            load: s("Загрузить"),
            settings: s("Настройки"),
            quit: s("Выход"),
            resume: s("Вернуться в игру"),
            save: s("Сохранить"),
            backlog: s("История"),
            title: s("В меню"),
            back: s("Назад"),
            empty_slot: s("— пусто —"),
            extras: s("Дополнительно"),
            help: s("Справка"),
            credits: s("Титры"),
            achievements: s("Достижения"),
            jukebox: s("Музыка"),
            jukebox_now_playing: s("Сейчас играет"),
            jukebox_play: s("Играть"),
            jukebox_stop: s("Стоп"),
            jukebox_prev: s("Назад"),
            jukebox_next: s("Вперёд"),
            jukebox_loop: s("Повтор"),
        },
        quick: QuickStrings {
            back: s("Назад"),
            backlog: s("История"),
            skip: s("Пропуск"),
            auto: s("Авто"),
            save: s("Сохранить"),
            load: s("Загрузить"),
            quicksave: s("Быстро сохранить"),
            quickload: s("Быстро загрузить"),
            settings: s("Настройки"),
            show_hotspots: s("Показать зоны"),
            hint: s("Подсказка"),
            menu: s("МЕНЮ"),
            back_tooltip: s("Назад (PageUp)"),
            backlog_tooltip: s("История реплик"),
            skip_tooltip: s("Пропустить прочитанное (удерживайте Ctrl)"),
            auto_tooltip: s("Автопрокрутка"),
            save_tooltip: s("Сохранить игру"),
            load_tooltip: s("Загрузить игру"),
            quicksave_tooltip: s("Быстрое сохранение (F5)"),
            quickload_tooltip: s("Быстрая загрузка (F9)"),
            settings_tooltip: s("Настройки (Esc)"),
            show_hotspots_tooltip: s("Показать, где можно щёлкнуть"),
            hint_tooltip: s("Подсказка"),
        },
        headings: Headings {
            pause: s("Пауза"),
            save_game: s("Сохранить игру"),
            load_game: s("Загрузить игру"),
            settings: s("Настройки"),
            backlog: s("История"),
            the_end: s("Конец"),
            asset_credits: s("Авторы материалов"),
            other_licences: s("Другие лицензии"),
        },
        settings: SettingsStrings {
            text_speed: s("Скорость текста"),
            instant: s("Мгновенно"),
            auto_advance: s("Автопрокрутка"),
            auto_delay: s("Задержка"),
            skip_unread: s("Пропускать непрочитанное"),
            music_volume: s("Музыка"),
            sound_volume: s("Звуки"),
            text_speed_unit: s("симв./с"),
            auto_delay_unit: s("с"),
            decimal_separator: s(","),
            fullscreen: s("Полный экран"),
            fullscreen_web_hint: s("Используйте F11 / полноэкранный режим браузера"),
            skip_after_choices: s("Пропускать после выборов"),
            reduce_motion: s("Уменьшить движение"),
            text_scale: s("Масштаб текста"),
            typeface: s("Шрифт"),
            master_volume: s("Общая громкость"),
            voice_volume: s("Голос"),
            mute_all: s("Выключить звук"),
            options_toggle: s("Переключатели"),
            options_text: s("Текст"),
            options_volume: s("Звук"),
            group_display: s("Экран"),
            group_text: s("Текст"),
            group_accessibility: s("Удобство"),
            group_volume: s("Громкость"),
            group_effects_voice: s("Звуки и голос"),
        },
        toasts: ToastStrings {
            quick_saved: s("Быстро сохранено"),
            nothing_to_load: s("Нечего загружать"),
            loaded_quick_save: s("Быстрое сохранение загружено"),
            no_saved_game: s("Сохранений пока нет"),
            saved_slot: s("Сохранено в слот {slot}"),
            empty_slot: s("Слот {slot} пуст"),
            achievement: s("Достижение получено: {title}"),
            screenshot_saved: s("Снимок экрана сохранён"),
            screenshot_downloaded: s("Снимок экрана скачан"),
            screenshot_failed: s("Снимок не получился: {error}"),
            fullscreen: s("Полный экран"),
            windowed: s("Оконный режим"),
        },
        title: TitleStrings::default(),
        hints: HintStrings {
            backlog: s("Колесо или вверх/вниз — прокрутка; Esc или правый клик — назад"),
            save: s("Выберите слот"),
            load: s("Выберите сохранение"),
            settings: s("Esc или правый клик — назад"),
            end: s("Клик или Enter — вернуться в меню"),
            choice: s("↑ ↓ — выбрать ответ, Enter — подтвердить"),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every string field of a `Strings`, as (path, value), via JSON.
    fn leaves(strings: &Strings) -> Vec<(String, String)> {
        let value = serde_json::to_value(strings).unwrap();
        let mut out = Vec::new();
        for (group, fields) in value.as_object().unwrap() {
            for (key, text) in fields.as_object().unwrap() {
                out.push((format!("{group}.{key}"), text.as_str().unwrap().to_string()));
            }
        }
        out
    }

    #[test]
    fn russian_words_cover_every_english_one_and_keep_placeholders() {
        let en = leaves(&Strings::default());
        let ru = leaves(&starter_strings("ru"));
        assert_eq!(en.len(), ru.len());
        for ((path, en_text), (ru_path, ru_text)) in en.iter().zip(&ru) {
            assert_eq!(path, ru_path);
            if path == "title.subtitle" {
                assert_eq!(ru_text, "");
                continue;
            }
            assert_ne!(en_text, ru_text, "{path} is still English");
            for placeholder in ["{slot}", "{title}", "{error}"] {
                assert_eq!(
                    en_text.contains(placeholder),
                    ru_text.contains(placeholder),
                    "{path} lost or gained {placeholder}"
                );
            }
            if path != "settings.decimal_separator" && path != "settings.auto_delay_unit" {
                assert!(
                    ru_text
                        .chars()
                        .any(|c| ('а'..='я').contains(&c.to_lowercase().next().unwrap())),
                    "{path} = {ru_text:?} has no Russian letter"
                );
            }
        }
    }

    #[test]
    fn english_keeps_the_defaults_but_an_empty_subtitle() {
        let en = starter_strings("en");
        assert_eq!(en.menu, MenuStrings::default());
        assert_eq!(en.settings, SettingsStrings::default());
        assert_eq!(en.title.subtitle, "");
        assert_eq!(starter_strings("fr").menu, MenuStrings::default());
    }

    #[test]
    fn russian_starts_with_russian_asset_authors_page_words() {
        let ru = starter_strings("ru");
        assert_eq!(ru.headings.asset_credits, "Авторы материалов");
        assert_eq!(ru.headings.other_licences, "Другие лицензии");
        assert_eq!(starter_strings("en").headings, Headings::default());
        // The words alone leave the page off: an export packs no page.
        assert!(!starter_theme("ru", 1280, 720).extras.credits.asset_credits);
    }

    #[test]
    fn russian_starts_with_russian_quick_menu_tooltips() {
        let ru = starter_strings("ru");
        assert_eq!(ru.quick.quicksave_tooltip, "Быстрое сохранение (F5)");
        assert_eq!(
            ru.quick.skip_tooltip,
            "Пропустить прочитанное (удерживайте Ctrl)"
        );
        assert!(starter_theme("ru", 1280, 720).has_quick_tooltip_strings());
        // English keeps the built-in tooltips.
        assert!(!starter_theme("en", 1280, 720).has_quick_tooltip_strings());
    }

    #[test]
    fn russian_is_recognised_by_its_language_tag() {
        for lang in ["ru", "RU", "ru-RU", " ru "] {
            assert_eq!(starter_scene_title(lang), "Начало", "{lang}");
            assert_eq!(starter_strings(lang).menu.new_game, "Новая игра", "{lang}");
        }
        assert_eq!(starter_scene_title("en"), "Start");
        assert_eq!(starter_scene_title(""), "Start");
    }

    #[test]
    fn the_starter_theme_is_valid_and_round_trips() {
        for lang in ["en", "ru"] {
            let theme = starter_theme(lang, 1920, 1080);
            let text = theme.to_json().unwrap();
            let back = Theme::from_json(&text).unwrap();
            assert_eq!(back, theme, "{lang}");
            assert_eq!(back.screen.base_width, 1920);
            let issues = crate::theme::validate(&theme, &crate::AssetIndex::new());
            assert!(issues.is_empty(), "{lang}: {issues:?}");
        }
    }

    #[test]
    fn new_projects_dim_visited_zones_and_old_themes_keep_display_default() {
        for lang in ["en", "ru"] {
            let theme = starter_theme(lang, 1280, 720);
            assert_eq!(theme.hotspots.visited.dim, 0.35, "{lang}");
            assert!(theme.hotspots.visited.tint.is_none(), "{lang}");
            assert!(theme.hotspots.visited.mark.is_none(), "{lang}");
        }
        let default = Theme::default();
        assert_eq!(default.hotspots.visited.dim, 0.0);
        // An existing theme without the field keeps dim 0 and writes no dim.
        let old =
            Theme::from_json(r##"{"theme_version":4,"hotspots":{"visited":{"tint":"#ffffff"}}}"##)
                .unwrap();
        assert_eq!(old.hotspots.visited.dim, 0.0);
        assert_eq!(old.hotspots.visited.tint.as_deref(), Some("#ffffff"));
        let text = old.to_json().unwrap();
        assert!(!text.contains("\"dim\""), "{text}");
        assert_eq!(Theme::from_json(&text).unwrap(), old);
    }

    #[test]
    fn new_projects_blur_the_game_behind_menus_and_old_themes_do_not() {
        for lang in ["en", "ru"] {
            let backdrop = starter_theme(lang, 1280, 720).menus.chrome.backdrop;
            assert_eq!(backdrop.game_frame_blur, 8.0, "{lang}");
            assert_eq!(backdrop.game_frame_dim, 0.25, "{lang}");
        }
        let default = Theme::default().menus.chrome.backdrop;
        assert_eq!(default.game_frame_blur, 0.0);
        assert_eq!(default.game_frame_dim, 0.0);
        // An existing theme without the fields keeps 0/0 and writes neither.
        let old = Theme::from_json(r##"{"theme_version":4,"menus":{"background_opacity":0.5}}"##)
            .unwrap();
        assert_eq!(old.menus.chrome.backdrop, default);
        let text = old.to_json().unwrap();
        assert!(!text.contains("game_frame"), "{text}");
        assert_eq!(Theme::from_json(&text).unwrap(), old);
    }

    #[test]
    fn new_projects_line_up_the_save_list_and_old_themes_do_not() {
        use crate::theme::EmptySlotAlign;
        for lang in ["en", "ru"] {
            let theme = starter_theme(lang, 1280, 720);
            assert_eq!(theme.save_slots.empty_align, EmptySlotAlign::Left, "{lang}");
            assert!(theme.save_slots.shows_list(), "{lang}");
        }
        assert_eq!(
            Theme::default().save_slots.empty_align,
            EmptySlotAlign::Center
        );
    }

    #[test]
    fn new_projects_have_taller_answer_buttons_and_old_themes_do_not() {
        for lang in ["en", "ru"] {
            let theme = starter_theme(lang, 1280, 720);
            assert_eq!(theme.choices.height, 66.0, "{lang}");
            let others = crate::theme::Choices {
                height: 58.0,
                keep_last_line: false,
                ..theme.choices
            };
            assert_eq!(others, Theme::default().choices, "{lang}: only these");
        }
        assert_eq!(Theme::default().choices.height, 58.0);
        // An existing theme without the field keeps 58 and writes no height.
        let old = Theme::from_json(r##"{"theme_version":4,"choices":{"gap":20.0}}"##).unwrap();
        assert_eq!(old.choices.height, 58.0);
        let text = old.to_json().unwrap();
        let written: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(written["choices"], serde_json::json!({ "gap": 20.0 }));
        assert_eq!(Theme::from_json(&text).unwrap(), old);
    }

    #[test]
    fn applying_a_style_keeps_what_new_projects_start_with() {
        let theme = starter_theme("en", 1280, 720);
        for preset in crate::style::bundled_presets() {
            let styled = preset.apply(&theme, &crate::AssetIndex::new()).unwrap();
            assert_eq!(
                styled.theme.menus.chrome.backdrop, theme.menus.chrome.backdrop,
                "{}",
                preset.name
            );
            assert_eq!(
                styled.theme.save_slots.empty_align, theme.save_slots.empty_align,
                "{}",
                preset.name
            );
            assert_eq!(styled.theme.choices.height, 66.0, "{}", preset.name);
            assert!(styled.theme.save_slots.back_button, "{}", preset.name);
            assert_eq!(styled.theme.quick_bar.word_margin, 7.0, "{}", preset.name);
            assert_eq!(
                styled.theme.title.button_position.y, 0.55,
                "{}",
                preset.name
            );
            let groups = |theme: &Theme| theme.options.clone().unwrap().groups;
            assert_eq!(groups(&styled.theme), groups(&theme), "{}", preset.name);
        }
    }

    #[test]
    fn new_projects_have_whole_words_and_old_themes_keep_theirs() {
        let (en, ru) = (starter_strings("en"), starter_strings("ru"));
        assert_eq!(
            (&*en.quick.quicksave, &*en.quick.quickload),
            ("Quick save", "Quick load")
        );
        assert_eq!(
            (&*ru.quick.quicksave, &*ru.quick.quickload),
            ("Быстро сохранить", "Быстро загрузить")
        );
        assert_eq!(
            (&*en.hints.save, &*en.hints.load),
            ("Choose a slot", "Choose a save")
        );
        assert_eq!(
            (&*ru.hints.save, &*ru.hints.load),
            ("Выберите слот", "Выберите сохранение")
        );
        assert_eq!(
            (&*en.hints.settings, &*ru.hints.settings),
            (
                "Esc or right-click to go back",
                "Esc или правый клик — назад"
            )
        );
        assert_eq!(en.hints.choice, "↑ ↓ to pick an answer, Enter to confirm");
        assert_eq!(ru.hints.choice, "↑ ↓ — выбрать ответ, Enter — подтвердить");
        // Nothing else differs from the built-in English.
        let mut same = en.clone();
        same.quick = QuickStrings::default();
        same.hints = HintStrings::default();
        same.title = TitleStrings::default();
        assert_eq!(same, Strings::default());

        let old = Strings::default();
        assert_eq!(
            (&*old.quick.quicksave, &*old.quick.quickload),
            ("Q.Save", "Q.Load")
        );
        assert!(old.hints.save.starts_with("Click a slot;"));
        assert!(old.hints.settings.starts_with("Click or drag a slider"));
        // No word of any language: an old Russian game has no field for it.
        assert_eq!(old.hints.choice, "↑ ↓ · Enter");
    }

    #[test]
    fn new_projects_keep_the_question_while_the_player_picks() {
        for lang in ["en", "ru"] {
            assert!(starter_theme(lang, 1280, 720).choices.keep_last_line);
        }
        let old = Theme::from_json(r##"{"theme_version":4,"choices":{"height":60}}"##).unwrap();
        assert!(!old.choices.keep_last_line);
        assert!(!old.to_json().unwrap().contains("keep_last_line"));
        // A ready style changes the look, not this.
        for preset in crate::style::bundled_presets() {
            let styled = preset
                .apply(&starter_theme("en", 1280, 720), &crate::AssetIndex::new())
                .unwrap();
            assert!(styled.theme.choices.keep_last_line, "{}", preset.name);
        }
    }

    #[test]
    fn new_projects_have_a_back_button_and_lower_title_buttons() {
        for lang in ["en", "ru"] {
            let theme = starter_theme(lang, 1280, 720);
            assert!(theme.save_slots.back_button, "{lang}");
            assert_eq!(theme.quick_bar.word_margin, 7.0, "{lang}");
            assert_eq!(theme.title.button_position.y, 0.55, "{lang}");
        }
        let old = Theme::from_json(r##"{"theme_version":4,"save_slots":{"rows":4}}"##).unwrap();
        assert!(!old.save_slots.back_button);
        assert_eq!(old.quick_bar.word_margin, 0.0);
        assert_eq!(old.title.button_position.y, 0.5);
        let text = old.to_json().unwrap();
        for field in [
            "back_button",
            "line_color",
            "\"choice\"",
            "button_position",
            "word_margin",
        ] {
            assert!(!text.contains(field), "{field}: {text}");
        }
    }

    #[test]
    fn new_projects_sort_the_settings_and_show_each_once() {
        for (lang, skipping) in [("en", "Skipping"), ("ru", "Пропуск")] {
            let options = starter_theme(lang, 1280, 720).options.unwrap();
            let built_in = OptionsLayout::built_in();
            assert_eq!(options.tabs, built_in.tabs);
            let groups = |tab: &str| -> Vec<(&str, u32, Vec<&str>)> {
                let of_tab = options.groups.iter().filter(|group| group.tab == tab);
                of_tab
                    .map(|group| {
                        let items = group.items.iter().map(String::as_str).collect();
                        (group.title_key.as_str(), group.column, items)
                    })
                    .collect()
            };
            let text = vec![
                "text.typeface",
                "text.speed",
                "text.auto_advance",
                "text.auto_delay",
            ];
            assert_eq!(
                groups("text"),
                [
                    ("options.group.text", 0, text),
                    (skipping, 1, vec!["skip.unread", "skip.after_choices"]),
                ]
            );
            let sound = vec![
                "volume.master",
                "volume.music",
                "volume.sound",
                "volume.voice",
                "volume.mute_all",
            ];
            assert_eq!(groups("sound"), [("options.group.volume", 0, sound)]);
            let all = |options: &OptionsLayout| {
                let mut all: Vec<String> = options
                    .groups
                    .iter()
                    .flat_map(|group| group.items.clone())
                    .collect();
                all.sort();
                all
            };
            assert_eq!(all(&options), all(&built_in));
        }
    }
}
