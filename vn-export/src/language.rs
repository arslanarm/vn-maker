//! The language of the page a browser game loads in (#ypncgdhg).
//!
//! A project does not say its language, so it is read from the story's own
//! words. Russian or English: the loading screen has no other words.

use std::collections::HashSet;

use vn_core::letters::{drawn_texts, TextOwner};
use vn_core::model::Project;
use vn_core::theme::Theme;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum GameLanguage {
    #[default]
    English,
    Russian,
}

impl GameLanguage {
    /// For the page's `lang`.
    pub fn code(self) -> &'static str {
        match self {
            GameLanguage::English => "en",
            GameLanguage::Russian => "ru",
        }
    }
}

/// Up to this many in a hundred of the different Cyrillic words may have a
/// letter Russian does not: names like «Їжак»; one such word never decides. A text in another language has
/// far more of them (`other_cyrillic_languages_are_not_russian`).
const FOREIGN_WORDS: usize = 5;

/// So few different words may happen to have no «ы» or «э», the letters
/// Ukrainian and Bulgarian lack; then the menus tell.
const FEW_WORDS: usize = 20;

/// The language of the story; of the menus only while the story has no words.
pub fn game_language(project: &Project, theme: &Theme) -> GameLanguage {
    let story: String = drawn_texts(project, theme, None)
        .into_iter()
        .filter(|text| text.place.owner == TextOwner::Story && text.place.scene.is_some())
        .map(|text| text.text + "\n")
        .collect();
    let menus = crate::collect_theme_text(theme);
    let text = if story.chars().any(char::is_alphabetic) {
        &story
    } else {
        &menus
    };
    if is_russian(text, &menus) {
        GameLanguage::Russian
    } else {
        GameLanguage::English
    }
}

fn is_cyrillic(letter: char) -> bool {
    matches!(letter, '\u{400}'..='\u{52f}' | '\u{1c80}'..='\u{1c8f}' | '\u{2de0}'..='\u{2dff}' | '\u{a640}'..='\u{a69f}')
}

fn is_russian_letter(letter: char) -> bool {
    matches!(letter, 'а'..='я' | 'ё')
}

fn is_russian(text: &str, menus: &str) -> bool {
    let text = text.to_lowercase();
    let letters = text.chars().filter(|letter| letter.is_alphabetic());
    let (cyrillic, other): (Vec<char>, Vec<char>) = letters.partition(|c| is_cyrillic(*c));
    if cyrillic.len() <= other.len() {
        return false;
    }
    let words: HashSet<&str> = text
        .split(|letter: char| !letter.is_alphabetic())
        .filter(|word| word.chars().any(is_cyrillic))
        .collect();
    let foreign = words
        .iter()
        .filter(|word| {
            word.chars()
                .any(|c| is_cyrillic(c) && !is_russian_letter(c))
        })
        .count();
    let telling = |text: &str| text.contains(['ы', 'э', 'Ы', 'Э']);
    (foreign <= 1 || foreign * 100 <= words.len() * FOREIGN_WORDS)
        && (telling(&text) || (words.len() <= FEW_WORDS && foreign == 0 && telling(menus)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(lines: &[&str]) -> Project {
        let steps: Vec<_> = lines
            .iter()
            .enumerate()
            .map(|(index, text)| serde_json::json!({ "type": "line", "id": format!("l{index}"), "text": text }))
            .collect();
        vn_core::from_files([
            (
                "project.json".to_string(),
                serde_json::json!({ "format_version": 1, "title": "Game", "start_scene": "a" })
                    .to_string(),
            ),
            (
                "scenes/a.json".to_string(),
                serde_json::json!({ "id": "a", "title": "", "graph_pos": { "x": 0, "y": 0 }, "steps": steps, "exit": { "type": "end" } })
                    .to_string(),
            ),
        ])
        .unwrap()
    }

    fn menus(lang: &str) -> Theme {
        vn_core::starter::starter_theme(lang, 1280, 720)
    }

    fn of(lines: &[&str], menu: &str) -> &'static str {
        game_language(&project(lines), &menus(menu)).code()
    }

    const RUSSIAN: &str = "Мы вышли на крышу, когда город уже засыпал. Внизу гудели машины, а здесь было тихо. — Ты часто сюда приходишь? — спросила она. — Каждый вечер. Отсюда видно море, если повезёт с погодой.";

    #[test]
    fn the_story_decides_not_the_menus() {
        assert_eq!(of(&[RUSSIAN], "ru"), "ru");
        assert_eq!(of(&[RUSSIAN], "en"), "ru");
        assert_eq!(of(&["We went up to the roof."], "en"), "en");
        assert_eq!(of(&["We went up to the roof."], "ru"), "en");
    }

    #[test]
    fn a_story_without_words_takes_the_language_of_the_menus() {
        for lines in [&[][..], &["… 1, 2!"][..]] {
            assert_eq!(of(lines, "ru"), "ru");
            assert_eq!(of(lines, "en"), "en");
        }
    }

    #[test]
    fn a_few_foreign_names_or_words_change_nothing() {
        let named = "Їжак кивнул. — Їжак, ты идёшь? — Їжак молчал.";
        assert_eq!(of(&[RUSSIAN, named], "en"), "ru");
        // One name decides nothing in a short story either.
        assert_eq!(of(&["Їжак, ты здесь?", "Мы пришли."], "en"), "ru");
        assert_eq!(of(&["{b}Hello!{/b}", RUSSIAN], "en"), "ru");
        assert_eq!(of(&["We met Анна and Эдуард on the roof."], "ru"), "en");
    }

    #[test]
    fn a_short_line_without_the_telling_letters_is_russian_with_russian_menus() {
        assert_eq!(of(&["Привет! Как дела?"], "ru"), "ru");
        assert_eq!(of(&["Привет! Как дела?"], "en"), "en");
    }

    #[test]
    fn other_cyrillic_languages_are_not_russian() {
        for text in [
            // Ukrainian, Belarusian, Bulgarian, Serbian, Macedonian
            "Ми вийшли на дах, коли місто вже засинало. Внизу гули машини, а тут було тихо. Ти часто сюди приходиш? Щовечора. Звідси видно море, якщо пощастить із погодою.",
            "Мы выйшлі на дах, калі горад ужо засынаў. Унізе гулі машыны, а тут было ціха. Ты часта сюды прыходзіш? Кожны вечар. Адсюль відаць мора, калі пашанцуе з надвор'ем.",
            "Излязохме на покрива, когато градът вече заспиваше. Долу бучаха коли, а тук беше тихо. Често ли идваш тук? Всяка вечер. Оттук се вижда морето, ако имаш късмет с времето.",
            "Изашли смо на кров када је град већ тонуо у сан. Доле су брујали аутомобили, а овде је било тихо. Да ли често долазиш овде? Сваке вечери. Одавде се види море.",
            "Излеговме на покривот кога градот веќе заспиваше. Долу брмчеа коли, а овде беше тивко. Дали често доаѓаш тука? Секоја вечер. Оттука се гледа морето, ако имаш среќа.",
            // Kazakh, Tatar, Kyrgyz, Mongolian, Tajik
            "Қала ұйқыға кеткенде біз шатырға шықтық. Төменде көліктер гуілдеп тұрды, ал мұнда тыныш еді. Сен мұнда жиі келесің бе? Әр кеш сайын. Бұл жерден теңіз көрінеді.",
            "Шәһәр йокыга киткәндә без түбәгә чыктык. Аста машиналар гүләде, ә монда тыныч иде. Син монда еш киләсеңме? Һәр кичне. Моннан диңгез күренә.",
            "Шаар уктап баратканда биз чатырга чыктык. Төмөндө унаалар күүлдөп жатты, ал эми бул жерде тынч эле. Сен бул жерге көп келесиңби? Ар бир кечинде. Бул жерден деңиз көрүнөт.",
            "Хот унтаж байхад бид дээвэр дээр гарлаа. Доор машинууд дуугарч байсан ч энд нам гүм байв. Чи энд байнга ирдэг үү? Орой бүр. Эндээс далай харагддаг, цаг агаар сайн бол.",
            "Вақте ки шаҳр ба хоб мерафт, мо ба бом баромадем. Дар поён мошинҳо садо медоданд, аммо ин ҷо ором буд. Ту зуд-зуд ба ин ҷо меоӣ? Ҳар бегоҳ. Аз ин ҷо баҳр намоён аст.",
        ] {
            for menu in ["en", "ru"] {
                assert_eq!(of(&[text], menu), "en", "{menu}: {text}");
            }
        }
    }

    #[test]
    fn the_examples_have_the_language_they_are_written_in() {
        for (path, code) in [("tutorial/ru", "ru"), ("tutorial/en", "en")] {
            let root = format!("{}/../examples/{path}", env!("CARGO_MANIFEST_DIR"));
            let mut files = std::collections::BTreeMap::new();
            crate::collect_files(root.as_ref(), root.as_ref(), &mut files).unwrap();
            let project = crate::load_project(&files).unwrap();
            let theme =
                Theme::from_json(std::str::from_utf8(&files["theme.json"]).unwrap()).unwrap();
            assert_eq!(game_language(&project, &theme).code(), code, "{path}");
        }
    }
}
