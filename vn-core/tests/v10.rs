//! Format v10: per-asset author, source and licence (`project.json`
//! `assets`, `spec/asset-credits`), the generated credits file and the
//! licence-aware `missing_credits` reasons (#itrtuxc5).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use vn_core::credits::{credits_markdown, theme_credited_paths};
use vn_core::theme::{FontSpec, Theme};
use vn_core::validate::Severity;
use vn_core::{
    validate, AssetCredit, AssetIndex, FixTarget, FormatError, IssueKind, Licence, Project,
    FORMAT_VERSION,
};

fn fixture(name: &str) -> BTreeMap<String, String> {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name);
    read_project(&root)
}

fn read_project(root: &Path) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    files.insert(
        "project.json".into(),
        std::fs::read_to_string(root.join("project.json")).unwrap(),
    );
    for dir in ["scenes", "characters"] {
        let Ok(entries) = std::fs::read_dir(root.join(dir)) else {
            continue;
        };
        for entry in entries {
            let path = entry.unwrap().path();
            let rel = format!("{dir}/{}", path.file_name().unwrap().to_string_lossy());
            files.insert(rel, std::fs::read_to_string(path).unwrap());
        }
    }
    files
}

fn walk(dir: &Path, root: &Path, out: &mut Vec<String>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            walk(&path, root, out);
        } else {
            out.push(
                path.strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/"),
            );
        }
    }
}

fn project_with(assets: &str) -> Project {
    let mut files = fixture("v9-credits");
    files.insert(
        "project.json".into(),
        format!(r#"{{"format_version":10,"title":"Credits","start_scene":"s","assets":{assets}}}"#),
    );
    Project::from_files(files).unwrap()
}

fn credit_issues(project: &Project, index: &AssetIndex) -> Vec<vn_core::Issue> {
    validate(project, index)
        .into_iter()
        .filter(|issue| {
            issue.kind == IssueKind::MissingCredits
                || issue.kind == IssueKind::AssetMissingLicence
                || issue.field.starts_with("assets.")
        })
        .collect()
}

/// The version line every saved project gets, whatever version it had.
fn current_version() -> String {
    format!("\"format_version\": {FORMAT_VERSION},")
}

const EXAMPLES: [&str; 4] = ["demo", "last-sunbeam", "tutorial/en", "tutorial/ru"];

#[test]
fn every_example_migrates_changing_only_the_version_and_gets_no_credit_warning() {
    let examples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples");
    for name in EXAMPLES {
        let root = examples.join(name);
        let on_disk = read_project(&root);
        assert!(
            on_disk["project.json"].contains("\"format_version\": 9,"),
            "{name} stays v9"
        );
        let project = Project::from_files(on_disk.clone()).unwrap();
        assert_eq!(project.meta.format_version, FORMAT_VERSION);
        assert!(project.meta.assets.is_empty());
        let saved = project.to_files().unwrap();
        assert_eq!(
            saved["project.json"],
            on_disk["project.json"].replace("\"format_version\": 9,", &current_version()),
            "{name}: project.json changes only its version line"
        );
        // Scenes and characters keep their data (last-sunbeam's hand-ordered
        // expressions are not in canonical key order even on v9).
        for (path, text) in on_disk.iter().filter(|(path, _)| *path != "project.json") {
            let before: serde_json::Value = serde_json::from_str(text).unwrap();
            let after: serde_json::Value = serde_json::from_str(&saved[path]).unwrap();
            assert_eq!(before, after, "{name}/{path}");
        }
        assert!(!saved["project.json"].contains("\"assets\""), "{name}");
        // No new missing_credits: the examples ship their ASSETS.md.
        let mut paths = Vec::new();
        walk(&root.join("assets"), &root, &mut paths);
        for file in ["CREDITS.md", "ASSETS.md"] {
            if root.join(file).is_file() {
                paths.push(file.into());
            }
        }
        let issues = credit_issues(&project, &AssetIndex::from_paths(paths));
        assert!(issues.is_empty(), "{name}: {issues:?}");
    }
}

#[test]
fn v9_fixture_loads_with_no_assets_and_saves_only_the_new_version() {
    let v9 = fixture("v9-credits");
    let project = Project::from_files(v9.clone()).unwrap();
    assert_eq!(project.meta.format_version, FORMAT_VERSION);
    let saved = project.to_files().unwrap();
    assert_eq!(
        saved["project.json"],
        v9["project.json"].replace("\"format_version\": 9,", &current_version())
    );
    assert_eq!(saved["scenes/s.json"], v9["scenes/s.json"]);
}

#[test]
fn v10_fixture_with_every_licence_is_canonical_and_round_trips() {
    let v10 = fixture("v10-credits");
    let project = Project::from_files(v10.clone()).unwrap();
    let assets = &project.meta.assets;
    assert_eq!(assets.len(), 6);
    let roof = &assets["assets/images/bg_roof.png"];
    assert_eq!(roof.licence, Some(Licence::CcBy));
    assert_eq!(roof.author.as_deref(), Some("Jane Doe"));
    let licences: Vec<Licence> = assets
        .values()
        .filter_map(|credit| credit.licence)
        .collect();
    for licence in vn_core::credits::LICENCES {
        assert!(licences.contains(&licence), "fixture covers {licence:?}");
    }
    let mut canonical = v10;
    let version = canonical.get_mut("project.json").unwrap();
    *version = version.replace("\"format_version\": 10,", &current_version());
    assert_eq!(
        project.to_files().unwrap(),
        canonical,
        "the fixture is the canonical form"
    );
    assert_eq!(
        Project::from_files(project.to_files().unwrap()).unwrap(),
        project
    );
}

#[test]
fn writer_omits_empty_fields_and_entries_and_sorts_keys() {
    let mut project = Project::from_files(fixture("v9-credits")).unwrap();
    project.meta.assets.insert(
        "assets/images/z.png".into(),
        AssetCredit {
            licence: Some(Licence::Cc0),
            author: Some("  ".into()),
            source: Some(String::new()),
            licence_text: None,
        },
    );
    project.meta.assets.insert(
        "assets/images/a.png".into(),
        AssetCredit {
            licence: Some(Licence::Own),
            ..Default::default()
        },
    );
    project.meta.assets.insert(
        "assets/images/empty.png".into(),
        AssetCredit {
            author: Some(" ".into()),
            ..Default::default()
        },
    );
    let text = &project.to_files().unwrap()["project.json"];
    assert!(
        text.contains("\"assets/images/z.png\": {\n      \"licence\": \"cc0\"\n    }"),
        "{text}"
    );
    assert!(
        !text.contains("author") && !text.contains("source"),
        "{text}"
    );
    assert!(
        !text.contains("empty.png"),
        "an entry with no data is dropped: {text}"
    );
    assert!(
        text.find("a.png").unwrap() < text.find("z.png").unwrap(),
        "{text}"
    );

    // Only empty entries: the map itself is omitted.
    let mut empty = Project::from_files(fixture("v9-credits")).unwrap();
    empty
        .meta
        .assets
        .insert("assets/images/x.png".into(), AssetCredit::default());
    assert!(!empty.to_files().unwrap()["project.json"].contains("\"assets\""));
}

#[test]
fn unknown_keys_and_licences_in_an_entry_are_rejected() {
    for bad in [
        r#"{"assets/images/a.png":{"licence":"cc0","licence_url":"x"}}"#,
        r#"{"assets/images/a.png":{"licence":"gpl"}}"#,
        r#"{"assets/images/a.png":"cc0"}"#,
    ] {
        let mut files = fixture("v9-credits");
        files.insert(
            "project.json".into(),
            format!(r#"{{"format_version":10,"title":"T","start_scene":"s","assets":{bad}}}"#),
        );
        let error = Project::from_files(files).unwrap_err();
        assert!(
            matches!(error, FormatError::Parse { .. }),
            "{bad}: {error:?}"
        );
    }
}

#[test]
fn a_backslash_key_is_an_invalid_asset_path_and_case_makes_a_separate_key() {
    let project = project_with(
        r#"{"assets\\images\\a.png":{"licence":"own"},"assets/images/A.png":{"licence":"own"},"assets/images/a.png":{"licence":"cc0"}}"#,
    );
    assert_eq!(project.meta.assets.len(), 3);
    let index = AssetIndex::from_paths(["assets/images/a.png", "assets/images/A.png"]);
    let issues = validate(&project, &index);
    let bad: Vec<_> = issues
        .iter()
        .filter(|issue| issue.kind == IssueKind::InvalidAssetPath)
        .collect();
    assert_eq!(bad.len(), 1, "{issues:#?}");
    assert_eq!(bad[0].severity, Severity::Error);
    assert_eq!(bad[0].field, "assets.assets\\images\\a.png");
    assert_eq!(
        bad[0].target,
        FixTarget::project_field("assets.assets\\images\\a.png")
    );
    // Both case variants are real files with a licence: nothing else to report.
    assert!(
        credit_issues(&project, &index)
            .iter()
            .all(|issue| issue.kind == IssueKind::InvalidAssetPath),
        "{issues:#?}"
    );
}

#[test]
fn missing_credits_reasons_point_at_the_asset_and_use_the_library_name() {
    let project = project_with(
        r#"{
        "assets/images/bg_roof.png":{"licence":"cc_by"},
        "assets/images/sky.png":{"licence":"cc_by_sa","author":" "},
        "assets/images/ok.png":{"licence":"cc_by","author":"Jane"},
        "assets/images/logo.png":{"licence":"other"},
        "assets/audio/gone.ogg":{"licence":"cc0"}}"#,
    );
    let index = AssetIndex::from_paths([
        "assets/images/bg_roof.png",
        "assets/images/sky.png",
        "assets/images/ok.png",
        "assets/images/logo.png",
    ]);
    let issues = credit_issues(&project, &index);
    let codes: Vec<String> = issues
        .iter()
        .map(|issue| format!("{} {}", issue.code(), issue.field))
        .collect();
    assert_eq!(
        codes,
        [
            "missing_credits.unknown_asset assets.assets/audio/gone.ogg",
            "missing_credits.author assets.assets/images/bg_roof.png.author",
            "missing_credits.licence_text assets.assets/images/logo.png.licence_text",
            "missing_credits.author assets.assets/images/sky.png.author",
        ],
        "every file has a licence, so no project-level warning: {issues:#?}"
    );
    let author = &issues[1];
    assert_eq!(author.severity, Severity::Warning);
    assert_eq!(author.target, FixTarget::asset("assets/images/bg_roof.png"));
    assert_eq!(author.params["name"], "bg roof");
    assert_eq!(author.params["licence"], "CC BY 4.0");
    let gone = &issues[0];
    assert_eq!(gone.target, FixTarget::none("credit_entry"));
    assert_eq!(gone.params["name"], "gone");
    assert_eq!(issues[2].target, FixTarget::asset("assets/images/logo.png"));
}

#[test]
fn project_warning_follows_coverage_and_the_hand_written_file() {
    let files = ["assets/images/bg.png", "assets/images/anna.png"];
    // The game uses both files (as the story or the theme would).
    let used = || {
        let mut index = AssetIndex::from_paths(files);
        index.mark_used(files);
        index
    };
    // Nothing filled in: one warning without CREDITS.md, none with it.
    let none = project_with("{}");
    let issues = credit_issues(&none, &used());
    assert_eq!(issues.len(), 1);
    assert_eq!(issues[0].code(), "asset_missing_licence");
    assert_eq!(issues[0].params["count"], "2");
    let mut with_file = used();
    with_file.insert("CREDITS.md");
    assert!(credit_issues(&none, &with_file).is_empty());
    // Files the game does not use need no licence yet: no warning at all
    // (the general missing_credits warning is gone, #34vvptaa).
    assert!(credit_issues(&none, &AssetIndex::from_paths(files)).is_empty());

    // Some files covered: the warning names the rest; all covered (own counts): none.
    let some = project_with(r#"{"assets/images/bg.png":{"licence":"cc0"}}"#);
    let issues = credit_issues(&some, &used());
    assert_eq!(issues.len(), 1);
    assert_eq!(issues[0].code(), "asset_missing_licence");
    assert_eq!(issues[0].params["assets"], "assets/images/anna.png");
    assert_eq!(
        issues[0].target,
        FixTarget::asset_filtered("assets/images/anna.png", "no_licence")
    );
    let all = project_with(
        r#"{"assets/images/bg.png":{"licence":"cc0"},"assets/images/anna.png":{"licence":"own"}}"#,
    );
    assert!(credit_issues(&all, &used()).is_empty());

    // An entry with only an author (no licence) does not cover its file.
    let author_only = project_with(
        r#"{"assets/images/bg.png":{"author":"Jane"},"assets/images/anna.png":{"licence":"own"}}"#,
    );
    assert_eq!(credit_issues(&author_only, &used()).len(), 1);
}

#[test]
fn licence_texts_theme_fonts_and_animation_frames_need_no_entry_of_their_own() {
    let project = project_with(r#"{"assets/images/run.anim.json":{"licence":"own"}}"#);
    let mut index = AssetIndex::from_paths([
        "assets/fonts/Game.ttf",
        "assets/fonts/Game-LICENSE.txt",
        "assets/images/run.anim.json",
        "assets/images/run_01.png",
    ]);
    index.set_owner("assets/images/run_01.png", "assets/images/run.anim.json");
    // The theme uses the font, which is not credited yet: the warning shows.
    index.mark_used(["assets/fonts/Game.ttf"]);
    assert_eq!(credit_issues(&project, &index).len(), 1);

    let theme = Theme {
        fonts: vn_core::theme::Fonts {
            dialogue: Some(FontSpec {
                path: "assets/fonts/Game.ttf".into(),
                license: "assets/fonts/Game-LICENSE.txt".into(),
                ..Default::default()
            }),
            ..Default::default()
        },
        ..Default::default()
    };
    assert_eq!(
        theme_credited_paths(&theme),
        ["assets/fonts/Game-LICENSE.txt", "assets/fonts/Game.ttf"]
    );
    index.credit(theme_credited_paths(&theme));
    assert!(credit_issues(&project, &index).is_empty());

    // A font with no licence file in the theme is not credited by it.
    let bare = Theme {
        fonts: vn_core::theme::Fonts {
            ui: Some(FontSpec {
                path: "assets/fonts/Game.ttf".into(),
                ..Default::default()
            }),
            ..Default::default()
        },
        ..Default::default()
    };
    assert!(theme_credited_paths(&bare).is_empty());
}

#[test]
fn credits_markdown_is_none_without_data_and_groups_entries_by_licence() {
    let empty = project_with("{}");
    assert_eq!(credits_markdown(&empty, Some("Music by X\n")), None);

    let project = Project::from_files(fixture("v10-credits")).unwrap();
    let text = credits_markdown(
        &project,
        Some("Thanks to everyone.\n\n- Fonts: see licenses/\n"),
    )
    .unwrap();
    assert_eq!(
        text,
        "# Credits\n\
         \n## Assets\n\
         \n### CC0\n\
         - assets/audio/rain.ogg — freesound.org/s/12345\n\
         \n### CC BY 4.0\n\
         - assets/images/bg_roof.png — Jane Doe — https://example.org/roof — https://creativecommons.org/licenses/by/4.0/\n\
         \n### CC BY-SA 4.0\n\
         - assets/images/sky.png — Sam Roe — https://creativecommons.org/licenses/by-sa/4.0/\n\
         \n### SIL OFL 1.1\n\
         - assets/fonts/Game.ttf — Font Foundry\n\
         \n### Other\n\
         - assets/images/logo.png — Used with permission of X\n\
         \n## Other notes\n\
         \nThanks to everyone.\n\n- Fonts: see licenses/\n"
    );
    assert!(!text.contains("anna.png"), "own work is not listed");
    // Without a hand-written file there is no Other notes section.
    assert!(!credits_markdown(&project, None)
        .unwrap()
        .contains("Other notes"));
    // A hand-written file without a final newline gets one.
    assert!(credits_markdown(&project, Some("Notes"))
        .unwrap()
        .ends_with("\n## Other notes\n\nNotes\n"));
}

#[test]
fn credits_markdown_keeps_free_text_on_one_line_with_no_heading() {
    let project = project_with(
        r##"{"assets/images/a.png":{"licence":"cc_by","author":"Jane\n# Hacked","source":"> quote\r\nhttp://x"},
            "assets/images/b.png":{"licence":"other","licence_text":"- one\n- two"},
            "assets/images/c.png":{"author":"Only an author"}}"##,
    );
    let text = credits_markdown(&project, None).unwrap();
    assert!(
        text.contains("- assets/images/a.png — Jane # Hacked — \\> quote http://x — https://creativecommons.org/licenses/by/4.0/\n"),
        "{text}"
    );
    assert!(
        text.contains("- assets/images/b.png — \\- one - two\n"),
        "{text}"
    );
    assert!(
        text.contains("\n### Licence not set\n- assets/images/c.png — Only an author\n"),
        "{text}"
    );
    for line in text.lines() {
        assert!(
            line.is_empty()
                || line.starts_with("# Credits")
                || line.starts_with("## ")
                || line.starts_with("### ")
                || line.starts_with("- "),
            "unexpected line {line:?} in {text}"
        );
    }
    assert_eq!(text.matches("\n# ").count(), 0, "{text}");
}

#[test]
fn credit_groups_follow_the_licence_table_skip_own_work_and_end_with_unset() {
    use vn_core::credits::asset_credit_groups;
    use vn_core::model::Licence;
    let project = project_with(
        r#"{
        "assets/images/z.png":{"licence":"cc_by","author":"Zed"},
        "assets/images/a.png":{"licence":"cc_by","author":"Ann"},
        "assets/images/mine.png":{"licence":"own"},
        "assets/audio/rain.ogg":{"licence":"cc0"},
        "assets/images/later.png":{"author":"Kim"},
        "assets/images/terms.png":{"licence":"other","licence_text":"Ask first"}}"#,
    );
    let groups = asset_credit_groups(&project);
    let shape: Vec<(Option<Licence>, &str, Vec<&str>)> = groups
        .iter()
        .map(|group| {
            (
                group.licence,
                group.label(),
                group.entries.iter().map(|(path, _)| *path).collect(),
            )
        })
        .collect();
    assert_eq!(
        shape,
        [
            (Some(Licence::Cc0), "CC0", vec!["assets/audio/rain.ogg"]),
            (
                Some(Licence::CcBy),
                "CC BY 4.0",
                vec!["assets/images/a.png", "assets/images/z.png"]
            ),
            (
                Some(Licence::Other),
                "Other",
                vec!["assets/images/terms.png"]
            ),
            (None, "Licence not set", vec!["assets/images/later.png"]),
        ]
    );
    let only_own = project_with(r#"{"assets/images/mine.png":{"licence":"own"}}"#);
    assert!(asset_credit_groups(&only_own).is_empty());
    assert!(asset_credit_groups(&project_with("{}")).is_empty());
}
