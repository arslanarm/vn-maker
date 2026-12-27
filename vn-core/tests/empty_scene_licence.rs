//! `empty_scene` and `asset_missing_licence` (#34vvptaa): both are warnings.

use std::collections::BTreeMap;

use vn_core::issues::FixTarget;
use vn_core::{validate, AssetIndex, Issue, IssueKind, Project, Severity};

fn project(project_json: &str, scenes: &[(&str, &str)]) -> Project {
    let mut files: BTreeMap<String, String> = BTreeMap::new();
    files.insert("project.json".into(), project_json.into());
    for (id, json) in scenes {
        files.insert(format!("scenes/{id}.json"), (*json).into());
    }
    Project::from_files(files).unwrap()
}

fn scene(id: &str, title: &str, steps: &str, exit: &str) -> String {
    format!(
        r#"{{"id":"{id}","graph_pos":{{"x":0.0,"y":0.0}},"title":"{title}","steps":[{steps}],"exit":{exit}}}"#
    )
}

fn of(issues: &[Issue], kind: IssueKind) -> Vec<&Issue> {
    issues.iter().filter(|i| i.kind == kind).collect()
}

const PROJECT: &str = r#"{"format_version":10,"title":"T","start_scene":"start"}"#;
const LINE: &str = r#"{"type":"line","id":"l","text":"Hi"}"#;
const END: &str = r#"{"type":"end"}"#;

#[test]
fn only_a_scene_without_moments_that_ends_the_story_warns() {
    let start = scene("start", "Start", LINE, r#"{"type":"goto","scene":"pass"}"#);
    let pass = scene("pass", "Pass", "", r#"{"type":"goto","scene":"answers"}"#);
    let answers = scene(
        "answers",
        "Answers",
        "",
        r#"{"type":"choice","options":[{"text":"Go","target":"route"}]}"#,
    );
    let route = scene(
        "route",
        "Route",
        "",
        r#"{"type":"branch","cases":[],"default":"last"}"#,
    );
    let last = scene("last", "Конец", "", END);
    let p = project(
        PROJECT,
        &[
            ("start", &start),
            ("pass", &pass),
            ("answers", &answers),
            ("route", &route),
            ("last", &last),
        ],
    );
    let issues = validate(&p, &AssetIndex::new());
    let empty = of(&issues, IssueKind::EmptyScene);
    assert_eq!(empty.len(), 1);
    let issue = empty[0];
    assert_eq!(issue.scene.as_deref(), Some("last"));
    assert_eq!(issue.severity, Severity::Warning);
    assert_eq!(
        issue.params.get("scene_title").map(String::as_str),
        Some("Конец")
    );
    assert_eq!(
        issue.target,
        FixTarget::StoryScene {
            scene_id: "last".into()
        }
    );
}

#[test]
fn a_project_with_no_moments_anywhere_gets_no_empty_scene_warning() {
    let start = scene("start", "Start", "", r#"{"type":"goto","scene":"b"}"#);
    let b = scene("b", "B", "", END);
    let p = project(PROJECT, &[("start", &start), ("b", &b)]);
    assert!(of(&validate(&p, &AssetIndex::new()), IssueKind::EmptyScene).is_empty());
    // One moment in A, B empty and ending: one warning, on B.
    let start = scene("start", "Start", LINE, r#"{"type":"goto","scene":"b"}"#);
    let p = project(PROJECT, &[("start", &start), ("b", &b)]);
    let issues = validate(&p, &AssetIndex::new());
    let empty = of(&issues, IssueKind::EmptyScene);
    assert_eq!(empty.len(), 1);
    assert_eq!(empty[0].scene.as_deref(), Some("b"));
}

const USES_THREE: &str = r#"{"type":"background","id":"a","asset":"assets/images/bg_roof.png"},
    {"type":"background","id":"b","asset":"assets/images/b_ok.png"},
    {"type":"sound","id":"c","asset":"assets/audio/door-knock.ogg"}"#;

fn uses_three(project_json: &str) -> Project {
    project(
        project_json,
        &[("start", &scene("start", "Start", USES_THREE, END))],
    )
}

fn files(extra: &[&'static str]) -> AssetIndex {
    let mut paths = vec![
        "assets/images/bg_roof.png",
        "assets/images/b_ok.png",
        "assets/audio/door-knock.ogg",
        "assets/images/unused.png",
        "assets/ui/frame.png",
    ];
    paths.extend_from_slice(extra);
    AssetIndex::from_paths(paths)
}

const ONE_LICENCE: &str = r#"{"format_version":10,"title":"T","start_scene":"start","assets":{
    "assets/images/b_ok.png":{"licence":"cc0"}}}"#;

#[test]
fn shared_credits_file_and_no_licence_anywhere_gives_no_warning() {
    for file in ["CREDITS.md", "ASSETS.md"] {
        let issues = validate(&uses_three(PROJECT), &files(&[file]));
        assert!(
            of(&issues, IssueKind::AssetMissingLicence).is_empty(),
            "{file}"
        );
        assert!(of(&issues, IssueKind::MissingCredits).is_empty(), "{file}");
    }
}

#[test]
fn shared_credits_file_and_one_licence_of_three_warns_about_the_two_used() {
    let mut assets = files(&["CREDITS.md"]);
    let issues = validate(&uses_three(ONE_LICENCE), &assets);
    let licence = of(&issues, IssueKind::AssetMissingLicence);
    assert_eq!(licence.len(), 1);
    let issue = licence[0];
    assert_eq!(issue.severity, Severity::Warning);
    assert_eq!(issue.params["count"], "2");
    // Unused files are not counted.
    assert_eq!(
        issue.params["assets"],
        "assets/audio/door-knock.ogg\nassets/images/bg_roof.png"
    );
    assert_eq!(issue.params["names"], "door knock\nbg roof");
    assert_eq!(
        issue.target,
        FixTarget::asset_filtered("assets/audio/door-knock.ogg", "no_licence")
    );
    // A file the theme uses counts too.
    assets.mark_used(["assets/ui/frame.png"]);
    let issues = validate(&uses_three(ONE_LICENCE), &assets);
    assert_eq!(
        of(&issues, IssueKind::AssetMissingLicence)[0].params["count"],
        "3"
    );
}

#[test]
fn no_shared_credits_file_gives_one_warning_not_two() {
    let issues = validate(&uses_three(PROJECT), &files(&[]));
    assert_eq!(of(&issues, IssueKind::AssetMissingLicence).len(), 1);
    assert_eq!(
        of(&issues, IssueKind::AssetMissingLicence)[0].params["count"],
        "3"
    );
    assert!(of(&issues, IssueKind::MissingCredits)
        .iter()
        .all(|issue| issue.reason.is_some()));
}

#[test]
fn unused_files_without_a_licence_do_not_warn() {
    let start = scene("start", "Start", LINE, END);
    let p = project(PROJECT, &[("start", &start)]);
    let issues = validate(&p, &files(&[]));
    assert!(of(&issues, IssueKind::AssetMissingLicence).is_empty());
    assert!(of(&issues, IssueKind::EmptyScene).is_empty());
}

/// A project whose only unlicensed file is an achievement icon in the
/// Extras gallery: the story itself uses nothing.
fn gallery_only(extra: &[&'static str]) -> (Project, AssetIndex) {
    let screens = vn_core::screens::Screens::from_json(
        r#"{"screens_version":1,
          "achievements":[{"id":"r","title":"R","description":"D","icon":"assets/images/medal.png","condition":{"all":[]}}]}"#,
    )
    .unwrap();
    let mut paths = vec!["assets/images/medal.png"];
    paths.extend_from_slice(extra);
    let mut index = AssetIndex::from_paths(paths);
    index.mark_used(vn_core::screens::screens_asset_paths(&screens));
    let p = project(PROJECT, &[("start", &scene("start", "Start", LINE, END))]);
    (p, index)
}

#[test]
fn a_file_used_only_in_the_gallery_without_a_licence_warns() {
    let (p, index) = gallery_only(&[]);
    let issues = validate(&p, &index);
    let licence = of(&issues, IssueKind::AssetMissingLicence);
    assert_eq!(licence.len(), 1);
    assert_eq!(licence[0].params["assets"], "assets/images/medal.png");
    assert_eq!(
        licence[0].target,
        FixTarget::asset_filtered("assets/images/medal.png", "no_licence")
    );
    // Not used anywhere: no warning at all, and no general one either.
    let unused = validate(&p, &AssetIndex::from_paths(["assets/images/medal.png"]));
    assert!(of(&unused, IssueKind::AssetMissingLicence).is_empty());
    assert!(of(&unused, IssueKind::MissingCredits).is_empty());
}

#[test]
fn a_gallery_file_with_a_shared_credits_file_and_no_licence_anywhere_is_quiet() {
    let (p, index) = gallery_only(&["CREDITS.md"]);
    let issues = validate(&p, &index);
    assert!(of(&issues, IssueKind::AssetMissingLicence).is_empty());
    assert!(of(&issues, IssueKind::MissingCredits).is_empty());
}

#[test]
fn a_screen_background_from_the_theme_without_a_licence_warns() {
    // Screen backgrounds live in the theme (here the Settings menu).
    let mut theme = vn_core::theme::Theme::default();
    theme.menus.background_images.settings = Some("assets/images/settings_bg.png".into());
    let p = project(PROJECT, &[("start", &scene("start", "Start", LINE, END))]);
    let mut index = AssetIndex::from_paths(["assets/images/settings_bg.png"]);
    let quiet = validate(&p, &index);
    assert!(of(&quiet, IssueKind::AssetMissingLicence).is_empty());
    let no_animations: BTreeMap<String, String> = BTreeMap::new();
    vn_core::credits::add_credit_context(&mut index, Some(&theme), &no_animations);
    let issues = validate(&p, &index);
    let licence = of(&issues, IssueKind::AssetMissingLicence);
    assert_eq!(licence.len(), 1);
    assert_eq!(licence[0].params["assets"], "assets/images/settings_bg.png");
}
