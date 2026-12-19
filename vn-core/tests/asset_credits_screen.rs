//! The in-game asset authors page (#mia5mqx3): theme switch and strings,
//! `asset_credits.json` built from the v10 `assets` credits, and the page the
//! bundle reader appends to the credits.

use std::collections::BTreeMap;

use vn_core::bundle::{pack, Bundle};
use vn_core::credits::{
    asset_credits_page, asset_credits_screen, parse_asset_credits_screen, screen_credit_groups,
    screen_credit_line, AssetCreditsScreen, ScreenCreditEntry, ASSET_CREDITS_FILE,
    ASSET_CREDITS_PAGE_ID,
};
use vn_core::screens::Screens;
use vn_core::theme::Theme;
use vn_core::{Licence, Project};

const SCENE: &str =
    r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#;

fn project_json(assets: &str) -> String {
    format!(r#"{{"format_version":10,"title":"Credits","start_scene":"s","assets":{assets}}}"#)
}

fn project_with(assets: &str) -> Project {
    let mut files = BTreeMap::new();
    files.insert("project.json".to_string(), project_json(assets));
    files.insert("scenes/s.json".to_string(), SCENE.to_string());
    Project::from_files(files).unwrap()
}

const MIXED: &str = r#"{
    "assets/images/bg_roof.png":{"licence":"cc_by","author":"Jane  Doe","source":"https://example.org/roof"},
    "assets/images/sky.png":{"licence":"cc_by_sa","source":"example.org/sky"},
    "assets/fonts/Hand-Written.ttf":{"licence":"ofl","author":"Foundry"},
    "assets/images/logo.png":{"licence":"other","author":"Kim","source":"ignored","licence_text":"Ask\nfirst"},
    "assets/audio/rain.ogg":{"licence":"cc0","author":"Rain Person"},
    "assets/images/mine.png":{"licence":"own"},
    "assets/images/later.png":{"author":"Unfinished"}}"#;

fn theme_on() -> Theme {
    Theme::from_json(r#"{"theme_version":4,"extras":{"credits":{"asset_credits":true}}}"#).unwrap()
}

#[test]
fn the_page_lists_credit_licences_only_in_the_shared_order_with_library_names() {
    let groups = screen_credit_groups(&project_with(MIXED));
    let licences: Vec<Licence> = groups.iter().map(|group| group.licence).collect();
    // CC0, own work and entries without a licence stay off the page.
    assert_eq!(
        licences,
        [Licence::CcBy, Licence::CcBySa, Licence::Ofl, Licence::Other]
    );
    assert_eq!(
        groups[0].entries,
        [ScreenCreditEntry {
            name: "bg roof".into(),
            author: Some("Jane Doe".into()),
            source: Some("https://example.org/roof".into()),
            terms: None,
        }]
    );
    assert_eq!(groups[2].entries[0].name, "Hand Written");
    let other = &groups[3].entries[0];
    assert_eq!(other.terms.as_deref(), Some("Ask first"));
    // Author first; "Other" shows its terms in place of the source; empty
    // parts go with their separator.
    assert_eq!(screen_credit_line(other), "Kim — logo — Ask first");
    assert_eq!(
        screen_credit_line(&groups[1].entries[0]),
        "sky — example.org/sky"
    );
}

#[test]
fn the_file_is_written_only_when_the_theme_turns_it_on_and_it_has_lines() {
    let project = project_with(MIXED);
    assert_eq!(asset_credits_screen(&project, None), None);
    assert_eq!(
        asset_credits_screen(&project, Some(&Theme::default())),
        None
    );
    let only_free = project_with(
        r#"{"assets/images/a.png":{"licence":"cc0"},"assets/images/b.png":{"licence":"own"}}"#,
    );
    assert_eq!(asset_credits_screen(&only_free, Some(&theme_on())), None);

    let text = asset_credits_screen(&project, Some(&theme_on())).unwrap();
    assert_eq!(
        text,
        r#"{
  "asset_credits_version": 1,
  "groups": [
    {
      "licence": "cc_by",
      "entries": [
        {
          "name": "bg roof",
          "author": "Jane Doe",
          "source": "https://example.org/roof"
        }
      ]
    },
    {
      "licence": "cc_by_sa",
      "entries": [
        {
          "name": "sky",
          "source": "example.org/sky"
        }
      ]
    },
    {
      "licence": "ofl",
      "entries": [
        {
          "name": "Hand Written",
          "author": "Foundry"
        }
      ]
    },
    {
      "licence": "other",
      "entries": [
        {
          "name": "logo",
          "author": "Kim",
          "source": "ignored",
          "terms": "Ask first"
        }
      ]
    }
  ]
}
"#
    );
    let parsed = parse_asset_credits_screen(&text).unwrap();
    assert_eq!(parsed.groups.len(), 4);
    assert!(parse_asset_credits_screen(r#"{"asset_credits_version":2,"groups":[]}"#).is_err());
    assert!(
        parse_asset_credits_screen(r#"{"asset_credits_version":1,"groups":[],"x":1}"#).is_err()
    );
}

#[test]
fn the_page_takes_its_words_from_the_theme_and_licence_names() {
    let project = project_with(MIXED);
    let screen: AssetCreditsScreen =
        parse_asset_credits_screen(&asset_credits_screen(&project, Some(&theme_on())).unwrap())
            .unwrap();
    let page = asset_credits_page(&screen, &Theme::default());
    assert_eq!(page.id, ASSET_CREDITS_PAGE_ID);
    assert_eq!(page.title, "Asset credits");
    let headings: Vec<&str> = page.sections.iter().map(|b| b.heading.as_str()).collect();
    assert_eq!(
        headings,
        ["CC BY 4.0", "CC BY-SA 4.0", "SIL OFL 1.1", "Other licences"]
    );
    assert_eq!(
        page.sections[0].body,
        "Jane Doe — bg roof — https://example.org/roof"
    );

    let ru = Theme::from_json(
        r#"{"theme_version":4,"strings":{"headings":{"asset_credits":"Авторы материалов","other_licences":"Другие лицензии"}}}"#,
    )
    .unwrap();
    let page = asset_credits_page(&screen, &ru);
    assert_eq!(page.title, "Авторы материалов");
    assert_eq!(page.sections[3].heading, "Другие лицензии");
    assert_eq!(page.sections[0].heading, "CC BY 4.0");
}

#[test]
fn theme_writer_omits_the_defaults_and_strips_them_for_older_players() {
    // A theme without the new fields reads and writes as before.
    let plain = Theme::default();
    let text = plain.to_json().unwrap();
    assert!(!text.contains("asset_credits") && !text.contains("other_licences"));
    let old = r#"{"theme_version":4,"strings":{"headings":{"pause":"Пауза"}}}"#;
    let old_theme = Theme::from_json(old).unwrap();
    assert_eq!(old_theme.strings.headings.asset_credits, "Asset credits");
    assert!(!old_theme.to_json().unwrap().contains("asset_credits"));

    let on = theme_on();
    assert!(on.to_json().unwrap().contains("\"asset_credits\": true"));
    let titled = Theme::from_json(
        r#"{"theme_version":4,"strings":{"headings":{"asset_credits":"Thanks","other_licences":"More"}}}"#,
    )
    .unwrap();
    let text = titled.to_json().unwrap();
    assert!(
        text.contains("\"asset_credits\": \"Thanks\"")
            && text.contains("\"other_licences\": \"More\""),
        "{text}"
    );
    assert_eq!(Theme::from_json(&text).unwrap(), titled);
    assert_eq!(on.without_asset_credits(), Theme::default());
    assert_eq!(old_theme.without_asset_credits(), old_theme);
    assert_eq!(titled.without_asset_credits(), Theme::default());

    assert!(Theme::from_json(
        r#"{"theme_version":4,"extras":{"credits":{"asset_credits":true,"x":1}}}"#
    )
    .is_err());
    let long = format!(
        r#"{{"theme_version":4,"strings":{{"headings":{{"other_licences":"{}"}}}}}}"#,
        "x".repeat(201)
    );
    let issues = vn_core::theme::validate(&Theme::from_json(&long).unwrap(), &Default::default());
    assert!(
        issues
            .iter()
            .any(|issue| issue.field == "strings.headings.other_licences"),
        "{issues:#?}"
    );
}

fn bundle_files(extra: &[(&str, &str)]) -> BTreeMap<String, Vec<u8>> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".to_string(),
        br#"{"format_version":8,"title":"Credits","start_scene":"s"}"#.to_vec(),
    );
    files.insert("scenes/s.json".to_string(), SCENE.as_bytes().to_vec());
    for (path, text) in extra {
        files.insert(path.to_string(), text.as_bytes().to_vec());
    }
    files
}

#[test]
fn the_bundle_reader_appends_the_page_after_the_artists_credits() {
    let page = asset_credits_screen(&project_with(MIXED), Some(&theme_on())).unwrap();
    let artist = r#"{"screens_version":1,"credits":[{"id":"main","title":"Credits","sections":[{"heading":"Story","body":"Me"}]}]}"#;

    // Without the file the screens are the artist's, as before.
    let bundle = Bundle::open(&pack(&bundle_files(&[("screens.json", artist)])).unwrap()).unwrap();
    assert_eq!(bundle.screens().unwrap().credits.len(), 1);

    let bytes = pack(&bundle_files(&[
        ("screens.json", artist),
        (ASSET_CREDITS_FILE, &page),
    ]))
    .unwrap();
    let bundle = Bundle::open(&bytes).unwrap();
    let credits = &bundle.screens().unwrap().credits;
    assert_eq!(credits.len(), 2);
    assert_eq!(credits[0].id, "main");
    assert_eq!(credits[1].id, ASSET_CREDITS_PAGE_ID);
    assert_eq!(credits[1].title, "Asset credits");

    // No screens.json of the artist: the page is the credits.
    let bytes = pack(&bundle_files(&[(ASSET_CREDITS_FILE, &page)])).unwrap();
    let bundle = Bundle::open(&bytes).unwrap();
    let screens: &Screens = bundle.screens().unwrap();
    assert_eq!(screens.credits.len(), 1);
    assert_eq!(screens.credits[0].sections[0].heading, "CC BY 4.0");

    // A broken or newer file refuses the bundle rather than showing half a page.
    let newer = r#"{"asset_credits_version":2,"groups":[]}"#;
    assert!(Bundle::open(&pack(&bundle_files(&[(ASSET_CREDITS_FILE, newer)])).unwrap()).is_err());
}

#[test]
fn a_click_on_the_authors_page_edits_its_title_in_the_theme() {
    let page = asset_credits_screen(&project_with(MIXED), Some(&theme_on())).unwrap();
    let screen = parse_asset_credits_screen(&page).unwrap();
    let screens = vn_core::credits::screens_with_asset_credits(None, &screen, &Theme::default());
    let element = vn_core::visual_elements::visual_element(
        &format!("extras.credits.{ASSET_CREDITS_PAGE_ID}"),
        &Theme::default(),
        Some(&screens),
    )
    .unwrap();
    assert!(element.screens_paths.is_empty());
    assert_eq!(
        element.theme_paths,
        [
            "strings.headings.asset_credits",
            "strings.headings.other_licences"
        ]
    );
    assert_eq!(element.popover, ["strings.headings.asset_credits"]);
}
