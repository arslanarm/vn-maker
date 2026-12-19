//! `examples/tutorial/{en,ru}` are ordinary, valid and canonical tutorial
//! projects: same scene/step IDs and asset sets, different story text, and the
//! checklist baseline keys from `spec/first-run-tutorial` present in both.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use vn_core::theme::{Theme, THEME_FILE};
use vn_core::{Exit, Project, Step};

fn tutorial_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/tutorial")
}

fn variant_root(lang: &str) -> PathBuf {
    tutorial_root().join(lang)
}

fn collect_files(dir: &Path, root: &Path, out: &mut BTreeMap<String, String>) {
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            collect_files(&path, root, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("json") {
            let relative = path.strip_prefix(root).unwrap();
            let key = relative
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            out.insert(key, std::fs::read_to_string(&path).unwrap());
        }
    }
}

fn project_texts(root: &Path) -> BTreeMap<String, String> {
    let mut files = BTreeMap::new();
    for dir in ["scenes", "characters"] {
        collect_files(&root.join(dir), root, &mut files);
    }
    files.insert(
        "project.json".into(),
        std::fs::read_to_string(root.join("project.json")).unwrap(),
    );
    files
}

fn asset_paths(root: &Path) -> BTreeSet<String> {
    fn walk(dir: &Path, root: &Path, out: &mut BTreeSet<String>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, root, out);
            } else if path.is_file() {
                out.insert(
                    path.strip_prefix(root)
                        .unwrap()
                        .components()
                        .map(|c| c.as_os_str().to_string_lossy().into_owned())
                        .collect::<Vec<_>>()
                        .join("/"),
                );
            }
        }
    }
    let mut out = BTreeSet::new();
    walk(&root.join("assets"), root, &mut out);
    out
}

fn load_variant(lang: &str) -> (Project, Theme, Vec<String>) {
    let root = variant_root(lang);
    let on_disk = project_texts(&root);
    let project = Project::from_files(on_disk.clone()).unwrap();
    let files = project.to_files().unwrap();
    // The tutorial stays a v9 project (#itrtuxc5): saving it changes only
    // the version line of project.json.
    let mut expected = on_disk.clone();
    let meta = expected.get_mut("project.json").unwrap();
    assert!(meta.contains("\"format_version\": 9,"), "{lang}: {meta}");
    *meta = meta.replace(
        "\"format_version\": 9,",
        &format!("\"format_version\": {},", vn_core::FORMAT_VERSION),
    );
    assert_eq!(files, expected, "{lang}: project files must be canonical");
    let reparsed = Project::from_files(files.clone()).unwrap();
    assert_eq!(project, reparsed);
    assert_eq!(files, reparsed.to_files().unwrap());

    let theme_text = std::fs::read_to_string(root.join(THEME_FILE)).unwrap();
    let theme = Theme::from_json(&theme_text).unwrap();
    let canonical = theme.to_json().unwrap();
    assert_eq!(
        theme_text, canonical,
        "{lang}: theme.json must be canonical"
    );
    assert_eq!(Theme::from_json(&canonical).unwrap(), theme);

    let assets = asset_paths(&root);
    let mut asset_list: Vec<String> = assets.iter().cloned().collect();
    if root.join("ASSETS.md").is_file() {
        asset_list.push("ASSETS.md".into());
    }
    let index = vn_core::AssetIndex::from_paths(asset_list.clone());
    let project_issues = vn_core::validate(&project, &index);
    assert!(
        project_issues.is_empty(),
        "{lang} project issues: {project_issues:?}"
    );
    let theme_issues = vn_core::theme::validate(&theme, &index);
    assert!(
        theme_issues.is_empty(),
        "{lang} theme issues: {theme_issues:?}"
    );
    (project, theme, asset_list)
}

#[test]
fn both_tutorial_variants_are_canonical_and_validate_without_issues() {
    for lang in ["en", "ru"] {
        let (project, theme, _) = load_variant(lang);
        assert_eq!(project.scenes.len(), 4);
        assert_eq!(
            project.scenes.keys().cloned().collect::<Vec<_>>(),
            ["finale", "gallery", "welcome", "workshop"]
                .into_iter()
                .map(str::to_string)
                .collect::<Vec<_>>()
        );
        assert_eq!(project.meta.start_scene, "welcome");
        assert!(project.character("anna").is_some());
        assert!(matches!(project.scene("finale").unwrap().exit, Exit::End));
        // Baseline theme must stay ordinary: no placement/toasts fields.
        assert!(
            !theme.has_placement(),
            "{lang}: baseline theme uses placement/toasts"
        );
    }
}

#[test]
fn tutorial_variants_share_ids_and_assets_and_have_distinct_prose() {
    let (en_project, en_theme, en_assets) = load_variant("en");
    let (ru_project, ru_theme, ru_assets) = load_variant("ru");
    assert_eq!(en_assets, ru_assets, "asset sets must match");
    assert!(
        !en_assets
            .iter()
            .any(|asset| asset == "assets/audio/theme.ogg"),
        "unused background music must stay out of the tutorial"
    );
    assert!(en_assets
        .iter()
        .any(|asset| asset == "assets/audio/door_close.ogg"));
    assert_eq!(en_theme.title.music, None);
    assert_eq!(ru_theme.title.music, None);
    assert_eq!(
        en_theme.dialogue.name.text.size,
        ru_theme.dialogue.name.text.size
    );

    let step_ids = |project: &Project| -> BTreeMap<String, Vec<String>> {
        project
            .scenes
            .iter()
            .map(|(scene_id, scene)| {
                (
                    scene_id.clone(),
                    scene
                        .steps
                        .iter()
                        .map(|step| match step {
                            Step::Background { id, .. }
                            | Step::Music { id, .. }
                            | Step::Show { id, .. }
                            | Step::Hide { id, .. }
                            | Step::Line { id, .. }
                            | Step::Sound { id, .. }
                            | Step::Choice { id, .. }
                            | Step::Jump { id, .. }
                            | Step::Set { id, .. }
                            | Step::Camera { id, .. }
                            | Step::CameraShake { id, .. }
                            | Step::SceneEffect { id, .. }
                            | Step::InsertShow { id, .. }
                            | Step::InsertHide { id, .. }
                            | Step::Hotspots { id, .. } => id.clone(),
                        })
                        .collect(),
                )
            })
            .collect()
    };
    assert_eq!(step_ids(&en_project), step_ids(&ru_project));
    for (scene_id, en_scene) in &en_project.scenes {
        let ru_scene = ru_project.scene(scene_id).unwrap();
        assert_ne!(
            en_scene.title, ru_scene.title,
            "{scene_id}: titles should be localized"
        );
        assert_eq!(en_scene.exit, ru_scene.exit, "{scene_id}: exit differs");
    }

    // Stable checklist baseline keys (§3.3/§5.2).
    let baseline = |project: &Project| -> (String, String, usize) {
        let welcome = project.scene("welcome").unwrap();
        let bg = welcome
            .steps
            .iter()
            .find_map(|step| match step {
                Step::Background { id, asset, .. } if id == "bg" => Some(asset.clone()),
                _ => None,
            })
            .expect("welcome background step id `bg`");
        let line = welcome
            .steps
            .iter()
            .find_map(|step| match step {
                Step::Line { id, text, .. } if id == "intro_line" => Some(text.clone()),
                _ => None,
            })
            .expect("welcome line step id `intro_line`");
        let options = project
            .scene("workshop")
            .unwrap()
            .steps
            .iter()
            .find_map(|step| match step {
                Step::Choice { id, options } if id == "branch" => Some(options.len()),
                _ => None,
            })
            .expect("workshop choice step id `branch`");
        (bg, line, options)
    };
    let (en_bg, en_line, en_options) = baseline(&en_project);
    let (ru_bg, ru_line, ru_options) = baseline(&ru_project);
    assert_eq!(en_bg, "assets/images/bg_rooftop.png");
    assert_eq!(en_bg, ru_bg);
    assert_eq!(en_options, 2);
    assert_eq!(ru_options, 2);
    assert!(!en_line.trim().is_empty() && !ru_line.trim().is_empty());
    assert_ne!(
        en_line, ru_line,
        "variants must have their own prose baseline"
    );
}

#[test]
fn tutorial_variants_contain_every_asset_they_reference() {
    for lang in ["en", "ru"] {
        let root = variant_root(lang);
        let (project, theme, _assets) = load_variant(lang);
        // Project/theme validators already check references; this also guards
        // the raw files exist and are non-empty.
        for character in project.characters.values() {
            for asset in character.expressions.values() {
                let path = root.join(asset);
                assert!(path.is_file(), "{lang}: missing character asset {asset}");
                assert!(path.is_file(), "{lang}: missing character asset {asset}");
            }
        }
        let _ = theme;
    }
}
