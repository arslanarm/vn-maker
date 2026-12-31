//! API tests for the one-call export: package layouts, licence files, the web
//! title, plain-language errors, and validation refusal. Uses tiny fake
//! templates so it does not need built player binaries.

use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use vn_core::animation::manifest::AnimationsManifest;
use vn_core::bundle::Bundle;
use vn_core::validate::IssueKind;
use vn_export::export::{export, ExportError, ExportOptions, ExportReport, ExportTarget};
use vn_export::{PLACEHOLDER_FONT_PATH, PLACEHOLDER_LICENSE_PATH};

fn temp_dir(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    std::env::temp_dir().join(format!("vn-export-{tag}-{}-{nanos}", std::process::id()))
}

fn write(path: &Path, bytes: &[u8]) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, bytes).unwrap();
}

/// A minimal valid project.
fn minimal_project(root: &Path, scene_steps: &str) {
    write(
        &root.join("project.json"),
        br#"{"format_version":1,"title":"Test Game","start_scene":"s"}"#,
    );
    write(
        &root.join("scenes/s.json"),
        format!(
            r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{scene_steps}],"exit":{{"type":"end"}}}}"#
        )
        .as_bytes(),
    );
}

fn fake_templates(root: &Path) {
    for target in ["linux", "windows", "web", "macos"] {
        write(
            &root.join(target).join("THIRD_PARTY.txt"),
            b"third party notices",
        );
        write(&root.join(target).join("OFL.txt"), b"OFL licence text");
        write(
            &root.join(target).join("template.json"),
            br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":1,"hotspots_version":1,"achievements_version":1,"player_fonts_version":1,"placement_version":1,"character_placement_version":1,"caption_styling_version":1,"drawn_details_version":1,"hotspot_styling_version":1,"credits_styling_version":1,"credits_autoscroll_version":1,"control_sounds_version":1,"title_divider_version":1,"asset_credits_screen_version":1,"quick_tooltip_strings_version":1,"empty_slot_align_version":1,"text_colors_version":1,"save_back_button_version":1,"menu_line_color_version":1,"choice_hint_version":1,"quick_word_margin_version":1,"choice_last_line_version":1,"letter_fallback_version":1,"player_version":"test"}"#,
        );
    }
    write(&root.join("linux/vn-player"), b"linux-player-bytes");
    write(&root.join("windows/vn-player.exe"), b"windows-exe-bytes");
    write(&root.join("web/vn-player.wasm"), b"wasm-bytes");
    write(&root.join("web/mq_js_bundle.js"), b"// js bundle");
    write(&root.join("web/vn_localstorage.js"), b"// storage");
    write(&root.join("web/vn_screenshot.js"), b"// screenshot");
    write(&root.join("web/vn_preview.js"), b"// preview");
    write(&root.join("web/vn_loader.js"), b"// loader");
    write(&root.join("web/vn_bundle.js"), b"// bundle");
    write(
        &root.join("web/index.html"),
        br#"<html><head><title>old</title></head><body><script>load("vn-player.wasm")</script></body></html>"#,
    );
    write(&root.join("macos/OFL.txt"), b"OFL licence text");
    write(&root.join("macos/THIRD_PARTY.txt"), b"third party notices");
    write(
        &root.join("macos/vn-player.app/Contents/MacOS/vn-player"),
        b"macos-player-bytes",
    );
    write(
        &root.join("macos/vn-player.app/Contents/Info.plist"),
        br#"<?xml version="1.0"?><plist><dict><key>CFBundleExecutable</key><string>vn-player</string><key>CFBundleName</key><string>VN-Maker Game</string></dict></plist>"#,
    );
}

#[test]
fn outdated_or_missing_template_metadata_is_a_plain_error() {
    let dir = temp_dir("template-meta");
    let project = dir.join("project");
    minimal_project(&project, "");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":0,"theme_version":2,"player_version":"old"}"#,
    )
    .unwrap();
    let error = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(error, ExportError::OutdatedTemplate { .. }),
        "{error:?}"
    );
    assert!(error.to_string().contains("outdated"), "{error}");
    assert!(error.to_string().contains("build-player.sh"), "{error}");

    std::fs::remove_file(templates.join("linux/template.json")).unwrap();
    let error = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(error, ExportError::OutdatedTemplate { .. }),
        "{error:?}"
    );
    assert!(error.to_string().contains("missing"), "{error}");
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn template_theme_version_is_checked() {
    let dir = temp_dir("template-theme");
    let project = dir.join("project");
    minimal_project(&project, "");
    write(
        &project.join("theme.json"),
        br#"{"theme_version":2,"screen":{"base_width":1920}}"#,
    );
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");

    // Current template (theme v4) accepts the migrated v2 theme.
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();

    // A player that only reads theme v1 is refused with the theme reason.
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":8,"theme_version":1,"player_version":"old"}"#,
    )
    .unwrap();
    let error = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(error, ExportError::OutdatedTemplate { .. }),
        "{error:?}"
    );
    let text = error.to_string();
    assert!(text.contains("theme v1"), "{text}");
    assert!(text.contains("project theme is v4"), "{text}");

    // Missing metadata field also refuses (old template.json without it).
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":7,"player_version":"old"}"#,
    )
    .unwrap();
    let error = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(error.to_string().contains("theme_version"), "{error}");
    std::fs::remove_dir_all(dir).ok();
}

fn zip_entries(path: &Path) -> zip::ZipArchive<std::fs::File> {
    zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap()
}

/// (path, mode, bytes) for every entry in a `.tar.gz`.
fn tar_entries(path: &Path) -> Vec<(String, u32, Vec<u8>)> {
    let file = std::fs::File::open(path).unwrap();
    let decoder = flate2::read::GzDecoder::new(file);
    let mut archive = tar::Archive::new(decoder);
    let mut entries = Vec::new();
    for entry in archive.entries().unwrap() {
        let mut entry = entry.unwrap();
        let path = entry.path().unwrap().to_string_lossy().into_owned();
        let mode = entry.header().mode().unwrap();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        entries.push((path, mode, bytes));
    }
    entries
}

fn find_entry<'a>(entries: &'a [(String, u32, Vec<u8>)], name: &str) -> &'a (String, u32, Vec<u8>) {
    entries
        .iter()
        .find(|(path, _, _)| path == name)
        .unwrap_or_else(|| {
            panic!(
                "missing {name}; have {:?}",
                entries.iter().map(|e| &e.0).collect::<Vec<_>>()
            )
        })
}

#[test]
fn exports_linux_tar_gz_with_executable_mode() {
    let dir = temp_dir("linux");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    fake_templates(&templates);

    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export linux");
    assert_eq!(report.game_name, "Test_Game");
    assert!(report.bundle_size > 0);
    assert_eq!(report.output, out.join("Test_Game-linux.tar.gz"));

    let entries = tar_entries(&report.output);
    let (_, mode, binary) = find_entry(&entries, "Test_Game-linux/Test_Game");
    assert_eq!(*mode & 0o777, 0o755, "player must be executable");
    assert_eq!(binary, b"linux-player-bytes");

    let (_, _, bundle) = find_entry(&entries, "Test_Game-linux/game.vnb");
    let bundle = vn_core::bundle::Bundle::open(bundle).expect("bundle opens");
    assert_eq!(bundle.project().meta.title, "Test Game");

    let (_, mode, ofl) = find_entry(&entries, "Test_Game-linux/licenses/OFL-player-font.txt");
    assert_eq!(*mode & 0o777, 0o644);
    assert_eq!(ofl, b"OFL licence text");
    let (_, _, notices) = find_entry(&entries, "Test_Game-linux/licenses/THIRD_PARTY.txt");
    assert_eq!(notices, b"third party notices");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn exports_windows_zip() {
    let dir = temp_dir("windows");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    fake_templates(&templates);

    export(
        &project,
        ExportTarget::Windows,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export windows");
    let path = out.join("Test_Game-windows.zip");
    let mut archive = zip_entries(&path);
    let mut names = Vec::new();
    for index in 0..archive.len() {
        names.push(archive.by_index(index).unwrap().name().to_string());
    }
    for required in [
        "Test_Game.exe",
        "game.vnb",
        "licenses/OFL-player-font.txt",
        "licenses/THIRD_PARTY.txt",
    ] {
        assert!(
            names.iter().any(|name| name == required),
            "missing {required}: {names:?}"
        );
    }
    let mut exe = Vec::new();
    archive
        .by_name("Test_Game.exe")
        .unwrap()
        .read_to_end(&mut exe)
        .unwrap();
    assert_eq!(exe, b"windows-exe-bytes");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn exports_web_zip_with_game_title() {
    let dir = temp_dir("web");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    fake_templates(&templates);

    export(
        &project,
        ExportTarget::Web,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export web");
    let mut archive = zip_entries(&out.join("Test_Game-web.zip"));
    let mut html = String::new();
    archive
        .by_name("index.html")
        .unwrap()
        .read_to_string(&mut html)
        .unwrap();
    assert!(html.contains("<title>Test Game</title>"), "{html}");
    for required in [
        "mq_js_bundle.js",
        "vn_localstorage.js",
        "vn_screenshot.js",
        "vn_preview.js",
        "vn_loader.js",
        "vn_bundle.js",
        "vn-player.wasm",
        "game.vnb",
        "licenses/OFL-player-font.txt",
    ] {
        assert!(archive.by_name(required).is_ok(), "missing {required}");
    }

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn ships_both_font_licenses() {
    let dir = temp_dir("licenses");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    fake_templates(&templates);

    let font = std::fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../vn-player/assets/font/NotoSansCJKsc-subset.otf"),
    )
    .expect("placeholder font");
    let marker = b"GAME-FONT-OFL-MARKER";
    let options = ExportOptions {
        font: Some(&font),
        font_license: Some(marker),
        progress: None,
        ..Default::default()
    };

    export(&project, ExportTarget::Linux, &templates, &out, options).expect("export linux");
    let entries = tar_entries(&out.join("Test_Game-linux.tar.gz"));
    let (_, _, game_ofl) = find_entry(&entries, "Test_Game-linux/licenses/OFL-game-font.txt");
    assert_eq!(game_ofl, marker);
    let (_, _, player_ofl) = find_entry(&entries, "Test_Game-linux/licenses/OFL-player-font.txt");
    assert_eq!(player_ofl, b"OFL licence text");

    export(&project, ExportTarget::Web, &templates, &out, options).expect("export web");
    let mut archive = zip_entries(&out.join("Test_Game-web.zip"));
    let mut game_ofl = Vec::new();
    archive
        .by_name("licenses/OFL-game-font.txt")
        .unwrap()
        .read_to_end(&mut game_ofl)
        .unwrap();
    assert_eq!(game_ofl, marker);

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn web_export_uses_theme_window_title_and_favicon() {
    let dir = temp_dir("web-theme");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    write(
        &project.join("theme.json"),
        br#"{"theme_version":1,"screen":{"window_title":"Themed Title","icon":"assets/images/icon.png"}}"#,
    );
    write(
        &project.join("assets/images/icon.png"),
        b"fake-png-icon-bytes",
    );
    fake_templates(&templates);

    export(
        &project,
        ExportTarget::Web,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export web with theme");
    let mut archive = zip_entries(&out.join("Test_Game-web.zip"));

    let mut html = String::new();
    archive
        .by_name("index.html")
        .unwrap()
        .read_to_string(&mut html)
        .unwrap();
    assert!(html.contains("<title>Themed Title</title>"), "{html}");
    assert!(html.contains("href=\"favicon.png\""), "{html}");

    let mut icon = Vec::new();
    archive
        .by_name("favicon.png")
        .expect("favicon in zip")
        .read_to_end(&mut icon)
        .unwrap();
    assert_eq!(icon, b"fake-png-icon-bytes");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn exports_macos_zip_with_app_and_executable_mode() {
    let dir = temp_dir("macos");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    fake_templates(&templates);

    let report = export(
        &project,
        ExportTarget::Macos,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export macos");
    assert_eq!(report.output, out.join("Test_Game-macos.zip"));

    let mut archive = zip_entries(&report.output);
    let mut exe = Vec::new();
    {
        let mut entry = archive
            .by_name("Test_Game.app/Contents/MacOS/Test_Game")
            .expect("app executable");
        assert_eq!(
            entry.unix_mode().unwrap() & 0o777,
            0o755,
            "app executable must be 0755"
        );
        entry.read_to_end(&mut exe).unwrap();
    }
    assert_eq!(exe, b"macos-player-bytes");

    let mut bundle_bytes = Vec::new();
    {
        let mut entry = archive
            .by_name("Test_Game.app/Contents/Resources/game.vnb")
            .expect("game.vnb in Resources");
        assert_eq!(entry.unix_mode().unwrap() & 0o777, 0o644);
        entry.read_to_end(&mut bundle_bytes).unwrap();
    }
    let bundle = vn_core::bundle::Bundle::open(&bundle_bytes).expect("bundle opens");
    assert_eq!(bundle.project().meta.title, "Test Game");

    assert!(archive
        .by_name("Test_Game.app/Contents/Resources/licenses/OFL-player-font.txt")
        .is_ok());

    let mut plist = String::new();
    archive
        .by_name("Test_Game.app/Contents/Info.plist")
        .unwrap()
        .read_to_string(&mut plist)
        .unwrap();
    assert!(
        plist.contains("<key>CFBundleExecutable</key><string>Test_Game</string>"),
        "{plist}"
    );
    assert!(
        plist.contains("<key>CFBundleName</key><string>Test_Game</string>"),
        "{plist}"
    );

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn missing_template_has_a_plain_message() {
    let dir = temp_dir("missing");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    std::fs::create_dir_all(&templates).unwrap();

    let error = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect_err("missing template must fail");
    assert!(
        matches!(error, ExportError::MissingTemplate { .. }),
        "{error}"
    );
    let message = error.to_string();
    assert!(
        message.contains("Export template for Linux is missing"),
        "{message}"
    );
    assert!(message.contains("build-player.sh"), "{message}");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn validation_errors_refuse_the_export() {
    let dir = temp_dir("invalid");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    // A background that is not in the project is a validation error.
    minimal_project(
        &project,
        r#"{"type":"background","asset":"assets/images/missing.png"}"#,
    );
    fake_templates(&templates);

    let error = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect_err("invalid project must be refused");
    assert!(matches!(error, ExportError::Validation { .. }), "{error}");
    assert!(error.to_string().contains("missing"), "{error}");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn export_warns_about_choices_the_font_cannot_render() {
    let dir = temp_dir("coverage");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    write(
        &project.join("project.json"),
        br#"{"format_version":1,"title":"Coverage","start_scene":"s"}"#,
    );
    write(
        &project.join("scenes/s.json"),
        r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"choice","options":[{"text":"龍","target":"s"}]}}"#
            .as_bytes(),
    );
    fake_templates(&templates);

    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let font = std::fs::read(repo.join(PLACEHOLDER_FONT_PATH)).unwrap();
    let licence = std::fs::read(repo.join(PLACEHOLDER_LICENSE_PATH)).unwrap();
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions {
            font: Some(&font),
            font_license: Some(&licence),
            progress: None,
            ..Default::default()
        },
    )
    .expect("export with coverage warnings");
    assert!(report.warnings.iter().any(|warning| {
        warning.kind == IssueKind::UnrenderableCharacters && warning.field == "options[0].text"
    }));

    std::fs::remove_dir_all(&dir).ok();
}

fn repo_path(path: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(path)
}

fn write_theme_font_project(root: &Path, steps: &str, font: &[u8], licence: &[u8]) {
    minimal_project(root, steps);
    write(&root.join("assets/fonts/MyFont.otf"), font);
    write(&root.join("assets/fonts/MyFont-LICENSE.txt"), licence);
    write(
        &root.join("theme.json"),
        br##"{"fonts":{"dialogue":{"path":"assets/fonts/MyFont.otf","license":"assets/fonts/MyFont-LICENSE.txt"}},"choices":{"button":{"text":{"font":"dialogue"}}}}"##,
    );
}

#[test]
fn custom_theme_font_is_subset_and_licensed() {
    let dir = temp_dir("custom-font");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    let font = std::fs::read(repo_path("vn-player/assets/font/NotoSansCJKsc-subset.otf")).unwrap();
    let licence = std::fs::read(repo_path("vn-player/assets/font/OFL.txt")).unwrap();
    write_theme_font_project(
        &project,
        r#"{"type":"line","text":"ZZZ hello"}"#,
        &font,
        &licence,
    );
    fake_templates(&templates);

    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export with a custom font");

    let entries = tar_entries(&report.output);
    let bundle_bytes = &find_entry(&entries, "Test_Game-linux/game.vnb").2;
    let bundle = vn_core::bundle::Bundle::open(bundle_bytes).unwrap();
    let subset = bundle
        .asset("assets/fonts/MyFont.otf")
        .expect("custom font")
        .unwrap();
    assert!(subset.len() < font.len());
    let font_ref = read_fonts::FontRef::new(&subset).unwrap();
    let cmap = read_fonts::TableProvider::cmap(&font_ref).unwrap();
    for character in "ZZZ hello".chars() {
        assert!(
            cmap.map_codepoint(character).is_some(),
            "missing {character}"
        );
    }
    let (_, _, licence_out) = find_entry(&entries, "Test_Game-linux/licenses/font-MyFont.txt");
    assert_eq!(licence_out, &licence);
    let notices = String::from_utf8(
        find_entry(&entries, "Test_Game-linux/licenses/THIRD_PARTY.txt")
            .2
            .clone(),
    )
    .unwrap();
    assert!(notices.contains("font assets/fonts/MyFont.otf — font-MyFont.txt — roles: dialogue"));

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn broken_custom_font_is_a_pack_error() {
    let dir = temp_dir("broken-font");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    write_theme_font_project(
        &project,
        r#"{"type":"line","text":"hi"}"#,
        b"not a font",
        b"OFL",
    );
    fake_templates(&templates);

    let error = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(matches!(error, ExportError::Font { .. }), "{error:?}");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn missing_custom_font_licence_is_refused() {
    let dir = temp_dir("font-licence");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    let font = std::fs::read(repo_path("vn-player/assets/font/NotoSansCJKsc-subset.otf")).unwrap();
    write_theme_font_project(&project, r#"{"type":"line","text":"hi"}"#, &font, b"OFL");
    // Point the licence at a non-existent asset (theme validation catches it).
    write(
        &project.join("theme.json"),
        br##"{"fonts":{"dialogue":{"path":"assets/fonts/MyFont.otf","license":"assets/fonts/missing.txt"}}}"##,
    );
    fake_templates(&templates);

    let error = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(matches!(error, ExportError::Validation { .. }), "{error:?}");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn custom_font_coverage_warning_names_missing_glyphs() {
    let dir = temp_dir("font-coverage");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    let font = std::fs::read(repo_path("vn-player/assets/font/NotoSansCJKsc-subset.otf")).unwrap();
    let licence = std::fs::read(repo_path("vn-player/assets/font/OFL.txt")).unwrap();
    write_theme_font_project(&project, r#"{"type":"line","text":"龍"}"#, &font, &licence);
    fake_templates(&templates);

    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export still succeeds with a coverage warning");
    assert!(report.warnings.iter().any(|warning| {
        warning.kind == IssueKind::UnrenderableCharacters
            && warning.message.contains("MyFont.otf")
            && warning.message.contains("龍")
    }));

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn coverage_warning_uses_only_text_drawn_with_the_font_roles() {
    let latin_ttf = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-Regular.ttf",
    ))
    .expect("demo Liberation font");
    let latin_licence = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-LICENSE.txt",
    ))
    .unwrap();

    // CJK only in a dialogue line; the custom font is the UI font, and dialogue
    // keeps the built-in bundle font. No warning about the custom one.
    let dir = temp_dir("coverage-role-line");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"龍"}"#);
    write(&project.join("assets/fonts/Ui.otf"), &latin_ttf);
    write(&project.join("assets/fonts/Ui-LICENSE.txt"), &latin_licence);
    write(
        &project.join("theme.json"),
        br##"{"fonts":{"ui":{"path":"assets/fonts/Ui.otf","license":"assets/fonts/Ui-LICENSE.txt"}}}"##,
    );
    fake_templates(&templates);
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export with UI font and CJK dialogue");
    assert!(!report.warnings.iter().any(|warning| {
        warning.kind == IssueKind::UnrenderableCharacters && warning.message.contains("Ui.otf")
    }));
    std::fs::remove_dir_all(&dir).ok();

    // Same font, but the CJK character is in the project title, which is drawn
    // with the UI role -> warning naming the UI role.
    let dir = temp_dir("coverage-role-title");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    write(
        &project.join("project.json"),
        r#"{"format_version":1,"title":"龍","start_scene":"s"}"#.as_bytes(),
    );
    write(
        &project.join("scenes/s.json"),
        br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","text":"hi"}],"exit":{"type":"end"}}"#,
    );
    write(&project.join("assets/fonts/Ui.otf"), &latin_ttf);
    write(&project.join("assets/fonts/Ui-LICENSE.txt"), &latin_licence);
    write(
        &project.join("theme.json"),
        br##"{"fonts":{"ui":{"path":"assets/fonts/Ui.otf","license":"assets/fonts/Ui-LICENSE.txt"}}}"##,
    );
    fake_templates(&templates);
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export with CJK title");
    assert!(report.warnings.iter().any(|warning| {
        warning.kind == IssueKind::UnrenderableCharacters
            && warning.message.contains("Ui.otf")
            && warning.message.contains("龍")
            && warning.message.contains("ui")
    }));
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn coverage_warning_uses_the_title_button_role_for_default_labels() {
    let latin_ttf = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-Regular.ttf",
    ))
    .expect("demo Liberation font");
    let latin_licence = b"OFL";

    // The New Game default label contains CJK and is drawn with the title button
    // style (role name here): warn.
    let dir = temp_dir("coverage-title-button");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    write(&project.join("assets/fonts/Name.otf"), &latin_ttf);
    write(
        &project.join("assets/fonts/Name-LICENSE.txt"),
        latin_licence,
    );
    write(
        &project.join("theme.json"),
        r##"{"fonts":{"name":{"path":"assets/fonts/Name.otf","license":"assets/fonts/Name-LICENSE.txt"}},"title":{"button":{"text":{"font":"name"}}},"strings":{"menu":{"new_game":"龍"}}}"##
        .as_bytes(),
    );
    fake_templates(&templates);
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();
    assert!(report.warnings.iter().any(|warning| {
        warning.kind == IssueKind::UnrenderableCharacters
            && warning.message.contains("Name.otf")
            && warning.message.contains("龍")
            && warning.message.contains("name")
    }));
    std::fs::remove_dir_all(&dir).ok();

    // Same CJK label, but the menu button role (not the title button role) uses
    // the Latin font: the label is drawn by the title (built-in) font, so no
    // warning; the Latin font's menu strings are Latin.
    let dir = temp_dir("coverage-menu-button");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    write(&project.join("assets/fonts/Name.otf"), &latin_ttf);
    write(
        &project.join("assets/fonts/Name-LICENSE.txt"),
        latin_licence,
    );
    write(
        &project.join("theme.json"),
        r##"{"fonts":{"name":{"path":"assets/fonts/Name.otf","license":"assets/fonts/Name-LICENSE.txt"}},"menus":{"button":{"text":{"font":"name"}}},"strings":{"menu":{"new_game":"龍"}}}"##
        .as_bytes(),
    );
    fake_templates(&templates);
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();
    assert!(!report.warnings.iter().any(|warning| {
        warning.kind == IssueKind::UnrenderableCharacters && warning.message.contains("Name.otf")
    }));
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn custom_font_licences_dedupe_by_path_and_suffix_stem_collisions() {
    let dir = temp_dir("font-names");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    minimal_project(&project, r#"{"type":"line","text":"hi"}"#);
    let font = std::fs::read(repo_path("vn-player/assets/font/NotoSansCJKsc-subset.otf")).unwrap();
    let licence = b"OFL";
    write(&project.join("assets/fonts/a/Font.otf"), &font);
    write(&project.join("assets/fonts/a/Font-LICENSE.txt"), licence);
    write(&project.join("assets/fonts/b/Font.otf"), &font);
    write(&project.join("assets/fonts/b/Font-LICENSE.txt"), licence);
    write(
        &project.join("theme.json"),
        br##"{"fonts":{"dialogue":{"path":"assets/fonts/a/Font.otf","license":"assets/fonts/a/Font-LICENSE.txt"},"name":{"path":"assets/fonts/b/Font.otf","license":"assets/fonts/b/Font-LICENSE.txt"},"ui":{"path":"assets/fonts/a/Font.otf","license":"assets/fonts/a/Font-LICENSE.txt"}}}"##,
    );
    fake_templates(&templates);

    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export with two same-stem fonts");
    let entries = tar_entries(&report.output);
    let names: Vec<&str> = entries
        .iter()
        .map(|(path, _, _)| path.as_str())
        .filter(|path| path.starts_with("Test_Game-linux/licenses/font-"))
        .collect();
    assert_eq!(
        names,
        vec![
            "Test_Game-linux/licenses/font-Font.txt",
            "Test_Game-linux/licenses/font-Font-2.txt"
        ]
    );
    let notices = String::from_utf8(
        find_entry(&entries, "Test_Game-linux/licenses/THIRD_PARTY.txt")
            .2
            .clone(),
    )
    .unwrap();
    assert!(notices.contains("roles: dialogue, ui"), "{notices}");
    assert!(notices.contains("roles: name"), "{notices}");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn ui_font_subset_includes_title_text() {
    let dir = temp_dir("ui-font-title");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    write(
        &project.join("project.json"),
        r#"{"format_version":1,"title":"龍","start_scene":"s"}"#.as_bytes(),
    );
    write(
        &project.join("scenes/s.json"),
        br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","text":"hi"}],"exit":{"type":"end"}}"#,
    );
    let font_path = repo_path(vn_export::FULL_FONT_PATH);
    let licence_path = repo_path(vn_export::FULL_FONT_LICENSE_PATH);
    if !font_path.exists() || !licence_path.exists() {
        eprintln!("skipped: run scripts/fetch-font.sh");
        return;
    }
    let font = std::fs::read(&font_path).unwrap();
    let licence = std::fs::read(&licence_path).unwrap();
    write(&project.join("assets/fonts/Ui.otf"), &font);
    write(&project.join("assets/fonts/Ui-LICENSE.txt"), &licence);
    write(
        &project.join("theme.json"),
        br##"{"fonts":{"ui":{"path":"assets/fonts/Ui.otf","license":"assets/fonts/Ui-LICENSE.txt"}},"title":{"title_text":{"font":"ui"}}}"##,
    );
    fake_templates(&templates);

    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("export ui font");
    let entries = tar_entries(&report.output);
    let bundle =
        vn_core::bundle::Bundle::open(&find_entry(&entries, "龍-linux/game.vnb").2).unwrap();
    // Default title is the project title; it must be in the UI subset even though
    // the dialogue text does not contain it.
    let subset = bundle.asset("assets/fonts/Ui.otf").unwrap().unwrap();
    let font_ref = read_fonts::FontRef::new(&subset).unwrap();
    let cmap = read_fonts::TableProvider::cmap(&font_ref).unwrap();
    assert!(cmap.map_codepoint('龍').is_some());

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn credits_file_is_shipped_for_every_target_when_present() {
    let dir = temp_dir("credits");
    let project = dir.join("project");
    minimal_project(&project, "");
    let templates = dir.join("templates");
    fake_templates(&templates);

    for target in [
        ExportTarget::Linux,
        ExportTarget::Windows,
        ExportTarget::Web,
        ExportTarget::Macos,
    ] {
        let suffix = match target {
            ExportTarget::Linux => "linux.tar.gz",
            ExportTarget::Windows => "windows.zip",
            ExportTarget::Web => "web.zip",
            ExportTarget::Macos => "macos.zip",
        };
        std::fs::remove_file(project.join("ASSETS.md")).ok();
        std::fs::remove_file(project.join("CREDITS.md")).ok();
        let credit_path = if target == ExportTarget::Macos {
            "Test_Game.app/Contents/Resources/licenses/CREDITS.md"
        } else {
            "licenses/CREDITS.md"
        };
        let notices_path = if target == ExportTarget::Macos {
            "Test_Game.app/Contents/Resources/licenses/THIRD_PARTY.txt"
        } else {
            "licenses/THIRD_PARTY.txt"
        };
        let out_none = dir.join(format!("none-{suffix}"));
        export(
            &project,
            target,
            &templates,
            &out_none,
            ExportOptions::default(),
        )
        .unwrap();
        let archive_path = out_none.join(format!("Test_Game-{suffix}"));
        let archive = std::fs::read(&archive_path).unwrap();
        if target == ExportTarget::Linux {
            let entries = tar_entries(&archive_path);
            assert!(entries
                .iter()
                .all(|(path, _, _)| !path.ends_with("licenses/CREDITS.md")));
        } else {
            let mut archive = zip::ZipArchive::new(std::io::Cursor::new(archive)).unwrap();
            assert!(archive.by_name(credit_path).is_err());
        }

        std::fs::write(project.join("ASSETS.md"), b"asset-level credits").unwrap();
        std::fs::write(project.join("CREDITS.md"), b"project credits").unwrap();
        let out = dir.join(format!("with-{suffix}"));
        export(&project, target, &templates, &out, ExportOptions::default()).unwrap();
        let archive_path = out.join(format!("Test_Game-{suffix}"));
        let archive = std::fs::read(&archive_path).unwrap();
        if target == ExportTarget::Linux {
            let entries = tar_entries(&archive_path);
            let credits = entries
                .iter()
                .find(|(path, _, _)| path.ends_with("licenses/CREDITS.md"))
                .expect("credits in linux tar");
            assert_eq!(credits.2, b"project credits");
            let notices = entries
                .iter()
                .find(|(path, _, _)| path.ends_with("licenses/THIRD_PARTY.txt"))
                .expect("notices in linux tar");
            assert!(String::from_utf8_lossy(&notices.2).contains("licenses/CREDITS.md"));
        } else {
            let mut archive = zip::ZipArchive::new(std::io::Cursor::new(archive)).unwrap();
            let mut credits = String::new();
            std::io::Read::read_to_string(&mut archive.by_name(credit_path).unwrap(), &mut credits)
                .unwrap();
            assert_eq!(credits, "project credits");
            let mut notices = String::new();
            std::io::Read::read_to_string(
                &mut archive.by_name(notices_path).unwrap(),
                &mut notices,
            )
            .unwrap();
            assert!(notices.contains("licenses/CREDITS.md"));
        }
    }
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn nested_animation_sidecar_validates_in_export() {
    let dir = temp_dir("nested-anim");
    let project = dir.join("project");
    minimal_project(
        &project,
        r#"{"type":"background","id":"bg","asset":"assets/images/sub/x.anim.json"}"#,
    );
    write(
        &project.join("assets/images/sub/x.anim.json"),
        br#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/sub/x.webp"}}"#,
    );
    write(
        &project.join("assets/images/sub/x.webp"),
        include_bytes!("fixtures/two.webp"),
    );
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");
    let report = export(
        &project,
        ExportTarget::Web,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();
    assert!(
        !report
            .warnings
            .iter()
            .any(|i| i.kind == vn_core::IssueKind::AnimationInvalid),
        "{:?}",
        report.warnings
    );
    std::fs::remove_dir_all(dir).ok();
}

fn sequence_project(
    dir: &std::path::Path,
    frames: &[(&str, bool)],
) -> (std::path::PathBuf, std::path::PathBuf) {
    let project = dir.join("project");
    minimal_project(
        &project,
        r#"{"type":"background","id":"bg","asset":"assets/images/seq.anim.json"}"#,
    );
    let listing: Vec<String> = frames
        .iter()
        .map(|(name, _)| format!("\"assets/images/{name}\""))
        .collect();
    let sidecar = format!(
        r#"{{"animation_version":1,"source":{{"kind":"sequence","frames":[{}],"fps":8}}}}"#,
        listing.join(",")
    );
    write(
        &project.join("assets/images/seq.anim.json"),
        sidecar.as_bytes(),
    );
    for (i, (name, broken)) in frames.iter().enumerate() {
        let path = project.join("assets/images").join(name);
        if *broken {
            write(&path, b"not an image");
        } else {
            let img = image::RgbaImage::new(if i == 0 { 4 } else { 6 }, 4);
            img.save(&path).unwrap();
        }
    }
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    (project, templates)
}

#[test]
fn export_reports_sequence_frame_size_mismatch() {
    let dir = temp_dir("seq-mismatch");
    let (project, templates) = sequence_project(&dir, &[("a.png", false), ("b.png", false)]);
    let err = export(
        &project,
        ExportTarget::Web,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    let ExportError::Validation { errors } = err else {
        panic!("unexpected error: {err:?}")
    };
    assert!(
        errors
            .iter()
            .any(|i| i.kind == vn_core::IssueKind::AnimationFrames
                && i.params.get("reason").map(String::as_str) == Some("frame_size_mismatch")),
        "{errors:?}"
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn export_reports_unreadable_sequence_frame_and_checks_rest() {
    let dir = temp_dir("seq-broken");
    let (project, templates) =
        sequence_project(&dir, &[("a.png", false), ("b.png", true), ("c.png", false)]);
    let err = export(
        &project,
        ExportTarget::Web,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    let ExportError::Validation { errors } = err else {
        panic!("unexpected error: {err:?}")
    };
    assert!(
        errors
            .iter()
            .any(|i| i.kind == vn_core::IssueKind::AnimationFrames
                && i.params.get("reason").map(String::as_str) == Some("unreadable_frame")
                && i.params.get("value").map(String::as_str) == Some("assets/images/b.png")),
        "{errors:?}"
    );
    assert!(
        errors
            .iter()
            .any(|i| i.params.get("reason").map(String::as_str) == Some("frame_size_mismatch")),
        "{errors:?}"
    );
    std::fs::remove_dir_all(dir).ok();
}

fn animation_project(
    dir: &Path,
    source: &str,
    sidecar: &str,
    bytes: &[u8],
    extra_files: &[(&str, &[u8])],
) -> (std::path::PathBuf, std::path::PathBuf) {
    let project = dir.join("project");
    minimal_project(
        &project,
        r#"{"type":"background","id":"bg","asset":"assets/images/x.anim.json"}"#,
    );
    write(
        &project.join("assets/images/x.anim.json"),
        sidecar.as_bytes(),
    );
    write(&project.join(source), bytes);
    for (name, data) in extra_files {
        write(&project.join(name), data);
    }
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    (project, templates)
}

fn bundle_from_zip(path: &Path) -> Vec<u8> {
    let mut zip = zip_entries(path);
    let mut file = zip.by_name("game.vnb").unwrap();
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut file, &mut bytes).unwrap();
    bytes
}

fn animation_manifest(
    _path: &Path,
    source_name: &str,
    sidecar: &str,
    bytes: &[u8],
) -> (ExportReport, AnimationsManifest, Bundle) {
    let dir = temp_dir("anim");
    let (project, templates) = animation_project(&dir, source_name, sidecar, bytes, &[]);
    let out = dir.join("out");
    let report = export(
        &project,
        ExportTarget::Web,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();
    let bundle_bytes = bundle_from_zip(Path::new(&report.output));
    let bundle = Bundle::open(&bundle_bytes).unwrap();
    let manifest: AnimationsManifest =
        serde_json::from_slice(bundle.file("animations.json").unwrap()).unwrap();
    std::fs::remove_dir_all(dir).ok();
    (report, manifest, bundle)
}

#[test]
fn export_packs_gif_apng_webp_and_sequence_atlases() {
    let gif = include_bytes!("fixtures/two.gif");
    let apng = include_bytes!("fixtures/two.png");
    let webp = include_bytes!("fixtures/two.webp");
    for (name, bytes, kind) in [
        ("assets/images/src.gif", gif.as_slice(), "file"),
        ("assets/images/src.png", apng.as_slice(), "file"),
        ("assets/images/src.webp", webp.as_slice(), "file"),
    ] {
        let sidecar = format!(
            r#"{{"animation_version":1,"source":{{"kind":"{kind}","path":"{name}"}},"mode":"loop"}}"#
        );
        let (report, manifest, bundle) =
            animation_manifest(Path::new("/tmp/opencode"), name, &sidecar, bytes);
        assert_eq!(report.animation_frames, 2, "{name}");
        assert_eq!(report.animation_pages, 1, "{name}");
        assert!(report.animation_bytes > 0, "{name}");
        let entry = manifest
            .animations
            .get("assets/images/x.anim.json")
            .unwrap();
        assert_eq!(entry.frames.len(), 2, "{name}");
        assert_eq!(entry.logical_size, [4, 4], "{name}");
        assert_eq!(entry.mode, vn_core::animation::AnimationMode::Loop);
        assert!(
            entry
                .frames
                .iter()
                .all(|f| f.w == 4 && f.h == 4 && f.delay_ms == 80),
            "{name}"
        );
        let atlas = bundle.asset(&entry.atlas).unwrap().unwrap();
        let page = image::load_from_memory(&atlas).unwrap().to_rgba8();
        // 2 px extrude duplicates the edge pixel left/top of the frame rect.
        let f0 = entry.frames[0];
        assert_eq!(
            page.get_pixel(f0.x - 2, f0.y - 2),
            page.get_pixel(f0.x, f0.y)
        );
        assert_eq!(
            page.get_pixel(f0.x + f0.w + 1, f0.y + f0.h + 1),
            page.get_pixel(f0.x + f0.w - 1, f0.y + f0.h - 1)
        );
        assert!(
            bundle.asset(name).unwrap().is_none(),
            "source must be pruned: {name}"
        );
        assert!(bundle.asset("assets/images/x.anim.json").unwrap().is_none());
    }

    // Generated PNG sequence, fps timing and scale 0.5.
    let dir = temp_dir("anim-seq");
    std::fs::create_dir_all(&dir).unwrap();
    let frame1 = dir.join("0001.png");
    let frame2 = dir.join("0002.png");
    image::RgbaImage::from_pixel(4, 4, image::Rgba([255, 0, 0, 255]))
        .save(&frame1)
        .unwrap();
    image::RgbaImage::from_pixel(4, 4, image::Rgba([0, 0, 255, 255]))
        .save(&frame2)
        .unwrap();
    let b1 = std::fs::read(&frame1).unwrap();
    let b2 = std::fs::read(&frame2).unwrap();
    let (project, templates) = animation_project(
        &dir,
        "assets/images/f1.png",
        r#"{"animation_version":1,"source":{"kind":"sequence","frames":["assets/images/f1.png","assets/images/f2.png"],"fps":10},"scale":0.5}"#,
        &b1,
        &[("assets/images/f2.png", b2.as_slice())],
    );
    let out = dir.join("out");
    let report = export(
        &project,
        ExportTarget::Web,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();
    assert_eq!(report.animation_frames, 2);
    let bundle = Bundle::open(&bundle_from_zip(Path::new(&report.output))).unwrap();
    let manifest: AnimationsManifest =
        serde_json::from_slice(bundle.file("animations.json").unwrap()).unwrap();
    let entry = &manifest.animations["assets/images/x.anim.json"];
    assert_eq!(entry.logical_size, [4, 4]);
    assert_eq!((entry.frames[0].w, entry.frames[0].h), (2, 2));
    assert_eq!(entry.frames[0].delay_ms, 100);
    assert!(bundle.asset("assets/images/f1.png").unwrap().is_none());
    assert!(bundle.asset("assets/images/f2.png").unwrap().is_none());
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn export_prunes_sources_unless_referenced_statically_and_emits_raw_gif_hint() {
    let dir = temp_dir("anim-static");
    let (project, templates) = animation_project(
        &dir,
        "assets/images/src.gif",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/src.gif"}}"#,
        include_bytes!("fixtures/two.gif"),
        &[],
    );
    // Also reference the source directly in a second scene step as a static image.
    let scene_path = project.join("scenes/s.json");
    let scene = std::fs::read_to_string(&scene_path).unwrap();
    std::fs::write(
        &scene_path,
        scene.replace(
            r#""steps":["#,
            r#""steps":[{"type":"background","id":"raw","asset":"assets/images/src.gif"},"#,
        ),
    )
    .unwrap();
    let out = dir.join("out");
    let report = export(
        &project,
        ExportTarget::Web,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();
    let bundle = Bundle::open(&bundle_from_zip(Path::new(&report.output))).unwrap();
    assert!(
        bundle.asset("assets/images/src.gif").unwrap().is_some(),
        "static use keeps source"
    );
    assert!(bundle.asset("assets/images/x.anim.json").unwrap().is_none());
    std::fs::remove_dir_all(dir).ok();

    // Raw animated GIF with no sidecar: export succeeds with an AnimatedGifRaw warning.
    let dir = temp_dir("anim-raw");
    let project = dir.join("project");
    minimal_project(&project, "");
    write(
        &project.join("assets/images/raw.gif"),
        include_bytes!("fixtures/two.gif"),
    );
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let report = export(
        &project,
        ExportTarget::Web,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    assert!(
        report
            .warnings
            .iter()
            .any(|i| i.kind == vn_core::IssueKind::AnimatedGifRaw),
        "{:?}",
        report.warnings
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn export_animation_decode_failure_is_clear_and_template_gate_checks_animations() {
    let dir = temp_dir("anim-errors");
    let (project, templates) = animation_project(
        &dir,
        "assets/images/src.gif",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/src.gif"}}"#,
        b"not an animation",
        &[],
    );
    let err = export(
        &project,
        ExportTarget::Web,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    let text = err.to_string();
    assert!(text.contains("animation export failed"), "{text}");
    assert!(text.contains("frame sequence"), "{text}");
    std::fs::remove_dir_all(dir).ok();

    // Template without animations_version refuses projects with animations.
    let dir = temp_dir("anim-gate");
    let (project, templates) = animation_project(
        &dir,
        "assets/images/src.gif",
        r#"{"animation_version":1,"source":{"kind":"file","path":"assets/images/src.gif"}}"#,
        include_bytes!("fixtures/two.gif"),
        &[],
    );
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":8,"theme_version":4,"player_version":"old"}"#,
    )
    .unwrap();
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(err.to_string().contains("animations v1"), "{err}");
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":0,"player_version":"old"}"#,
    )
    .unwrap();
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(err.to_string().contains("animations v1"), "{err}");
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":0,"player_version":"ok"}"#,
    )
    .unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn export_dedupes_identical_sequence_frames_and_warns_above_128() {
    let dir = temp_dir("anim-dedupe");
    let (project, templates) = animation_project(
        &dir,
        "assets/images/f1.png",
        &format!(
            r#"{{"animation_version":1,"source":{{"kind":"sequence","frames":[{}],"fps":10}}}}"#,
            std::iter::repeat_n(r#""assets/images/f1.png""#, 129)
                .collect::<Vec<_>>()
                .join(",")
        ),
        include_bytes!("fixtures/two.webp"),
        &[],
    );
    // Replace the source with a tiny valid PNG frame.
    let frame = image::RgbaImage::from_pixel(4, 4, image::Rgba([10, 20, 30, 255]));
    let mut png = Vec::new();
    image::DynamicImage::ImageRgba8(frame)
        .write_to(
            &mut std::io::Cursor::new(&mut png),
            image::ImageOutputFormat::Png,
        )
        .unwrap();
    write(&project.join("assets/images/f1.png"), &png);
    let out = dir.join("out");
    let report = export(
        &project,
        ExportTarget::Web,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();
    assert_eq!(report.animation_frames, 129);
    assert!(
        report.warnings.iter().any(|i| {
            i.kind == vn_core::IssueKind::AnimationFrames
                && i.params.get("reason").map(String::as_str) == Some("frame_count_warning")
        }),
        "{:?}",
        report.warnings
    );
    let bundle = Bundle::open(&bundle_from_zip(Path::new(&report.output))).unwrap();
    let manifest: AnimationsManifest =
        serde_json::from_slice(bundle.file("animations.json").unwrap()).unwrap();
    let entry = &manifest.animations["assets/images/x.anim.json"];
    assert_eq!(entry.frames.len(), 129);
    assert!(entry
        .frames
        .iter()
        .all(|f| f.x == entry.frames[0].x && f.y == entry.frames[0].y));
    let atlas = image::load_from_memory(&bundle.asset(&entry.atlas).unwrap().unwrap()).unwrap();
    assert!(
        atlas.width() <= 16 && atlas.height() <= 16,
        "deduped atlas stays tiny"
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn template_current_declares_animation_support() {
    let meta = vn_export::TemplateMeta::current();
    assert_eq!(meta.animations_version, 1);
}

#[test]
fn screens_json_is_packed_validated_coverage_and_version_gated() {
    use vn_core::screens::Screens;
    let dir = temp_dir("screens-pack");
    let project = dir.join("project");
    minimal_project(&project, "");
    write(&project.join("assets/audio/theme.ogg"), b"ogg");
    write(&project.join("assets/images/icon.png"), b"png");
    let screens_json = r#"{
      "screens_version": 1,
      "splash": [{"id":"disclaimer","text":"A work of fiction","click_to_continue":true}],
      "help": [{"id":"keyboard","title":"Keyboard","rows":[{"keys":"Space","action":"Advance"}]}],
      "credits": [{"id":"main","title":"Credits","sections":[{"heading":"Story","body":"Me"}]}],
      "extras_order": ["jukebox","achievements","credits"],
      "jukebox": {"tracks":[{"id":"theme","title":"Main","asset":"assets/audio/theme.ogg","loop":true,"requires_achievement":null}]},
      "achievements": [{"id":"done","title":"Done","description":"Finish","hidden":false,"icon":"assets/images/icon.png","condition":{"all":[]}}]
    }"#;
    write(&project.join("screens.json"), screens_json.as_bytes());
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    std::fs::write(
        templates.join("web/template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":0,"screens_version":1,"achievements_version":1,"player_version":"new"}"#,
    )
    .unwrap();
    let report = export(
        &project,
        ExportTarget::Web,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    let bundle = Bundle::open(&bundle_from_zip(Path::new(&report.output))).unwrap();
    assert_eq!(
        bundle.screens(),
        Some(&Screens::from_json(screens_json).unwrap())
    );
    assert!(bundle.file("screens.json").is_some());

    // Template without screens support rejects non-empty content with a clear message.
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":0,"screens_version":0,"player_version":"old"}"#,
    )
    .unwrap();
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    let text = err.to_string();
    assert!(text.contains("supports screens v0"), "{text}");
    assert!(text.contains("project has screens v1"), "{text}");

    // Empty screens.json needs no template support.
    write(&project.join("screens.json"), b"{}");
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();

    // Invalid screens are refused by export validation.
    write(&project.join("screens.json"), br#"{"achievements":[{"id":"bad id","title":"X","description":"Y","condition":{"all":[]}}]}"#);
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(matches!(err, ExportError::Validation { .. }), "{err:?}");
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn screens_text_is_included_in_font_coverage_and_subsetting() {
    let latin_ttf = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-Regular.ttf",
    ))
    .unwrap();
    let latin_licence = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-LICENSE.txt",
    ))
    .unwrap();
    let dir = temp_dir("screens-coverage");
    let project = dir.join("project");
    minimal_project(&project, "");
    write(&project.join("assets/fonts/Ui.ttf"), &latin_ttf);
    write(&project.join("assets/fonts/Ui-LICENSE.txt"), &latin_licence);
    write(
        &project.join("theme.json"),
        br##"{"fonts":{"ui":{"path":"assets/fonts/Ui.ttf","license":"assets/fonts/Ui-LICENSE.txt"}}}"##,
    );
    write(
        &project.join("screens.json"),
        r#"{"screens_version":1,"splash":[{"id":"s","text":"龍"}]}"#.as_bytes(),
    );
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":0,"screens_version":1,"achievements_version":1,"player_version":"new"}"#,
    )
    .unwrap();
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    assert!(
        report
            .warnings
            .iter()
            .any(|w| { w.kind == IssueKind::UnrenderableCharacters && w.message.contains("龍") }),
        "{:?}",
        report.warnings
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn template_current_declares_animations_and_full_screens() {
    let meta = vn_export::TemplateMeta::current();
    assert_eq!(meta.animations_version, 1);
    assert_eq!(meta.screens_version, 1);
    assert_eq!(meta.achievements_version, 1);
    assert_eq!(meta.player_fonts_version, 1);
}

#[test]
fn template_gate_refuses_hotspots_until_player_supports_them() {
    let dir = temp_dir("hotspots-gate");
    let project = dir.join("project");
    minimal_project(
        &project,
        r#"{"type":"hotspots","id":"h","hotspots":[{"id":"a","area":{"kind":"rect","x":0.1,"y":0.1,"w":0.2,"h":0.2},"then":{"goto":"s"}}]}"#,
    );
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    for target in ["linux", "windows", "web", "macos"] {
        write(
            &templates.join(target).join("template.json"),
            br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":0,"hotspots_version":0,"player_version":"test"}"#,
        );
    }
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    let text = err.to_string();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(text.contains("supports hotspots v0"), "{text}");
    assert!(text.contains("project has hotspots v1"), "{text}");
    std::fs::write(
        templates.join("linux/template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":0,"screens_version":0,"hotspots_version":1,"player_version":"new"}"#,
    )
    .unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    assert_eq!(vn_export::TemplateMeta::current().hotspots_version, 1);
    std::fs::remove_dir_all(dir).ok();
}

fn rich_font_project(root: &Path, steps: &str, theme: &str, assets: &[(&str, &[u8])]) {
    minimal_project(root, steps);
    let project_path = root.join("project.json");
    let text = std::fs::read_to_string(&project_path).unwrap().replacen(
        "\"format_version\":1",
        "\"format_version\":7",
        1,
    );
    std::fs::write(&project_path, text).unwrap();
    write(&root.join("theme.json"), theme.as_bytes());
    write(&root.join("ASSETS.md"), b"credits");
    for (name, bytes) in assets {
        write(&root.join(name), bytes);
    }
}

#[test]
fn rich_tags_are_stripped_from_font_collection() {
    let dir = temp_dir("rich-text-collect");
    let project = dir.join("project");
    rich_font_project(
        &project,
        r#"{"type":"line","text":"{b}X{/b} {{ok} {color=#f00}Y{/color}"}"#,
        "{}",
        &[],
    );
    let files = std::collections::BTreeMap::from([
        (
            "project.json".to_string(),
            std::fs::read_to_string(project.join("project.json")).unwrap(),
        ),
        (
            "scenes/s.json".to_string(),
            std::fs::read_to_string(project.join("scenes/s.json")).unwrap(),
        ),
    ]);
    let loaded = vn_core::Project::from_files(files).unwrap();
    let text = vn_export::collect_font_text(&loaded);
    assert!(text.contains('X') && text.contains('Y'), "{text}");
    assert!(text.contains("{ok}"), "{text}");
    for tag in ["{b}", "{/b}", "{color", "{/color}"] {
        assert!(
            !text.contains(tag),
            "tag {tag} leaked into subset text: {text}"
        );
    }
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn rich_face_coverage_licences_and_faux_warning() {
    let noto = std::fs::read(repo_path("vn-player/assets/font/NotoSansCJKsc-subset.otf")).unwrap();
    let ofl = std::fs::read(repo_path("vn-player/assets/font/OFL.txt")).unwrap();
    let latin = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-Regular.ttf",
    ))
    .unwrap();
    let latin_license = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-LICENSE.txt",
    ))
    .unwrap();
    let dir = temp_dir("rich-face");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    rich_font_project(
        &project,
        r#"{"type":"line","id":"l","text":"{b}龍{/b} A"}"#,
        r##"{"fonts":{"dialogue":{"path":"assets/fonts/MyFont.otf","license":"assets/fonts/MyFont-LICENSE.txt","bold":{"path":"assets/fonts/Bold.ttf","license":"assets/fonts/Bold-LICENSE.txt"}}},"choices":{"button":{"text":{"font":"dialogue"}}}}"##,
        &[
            ("assets/fonts/MyFont.otf", &noto),
            ("assets/fonts/MyFont-LICENSE.txt", &ofl),
            ("assets/fonts/Bold.ttf", &latin),
            ("assets/fonts/Bold-LICENSE.txt", &latin_license),
        ],
    );
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    assert!(
        report.warnings.iter().any(|w| {
            w.kind == IssueKind::UnrenderableCharacters
                && w.params.get("value").map(String::as_str) == Some("assets/fonts/Bold.ttf")
                && w.message.contains("龍")
        }),
        "{:?}",
        report.warnings
    );
    assert!(
        !report
            .warnings
            .iter()
            .any(|w| w.params.get("value").map(String::as_str) == Some("assets/fonts/MyFont.otf")),
        "{:?}",
        report.warnings
    );
    let entries = tar_entries(&report.output);
    let names: Vec<String> = entries.iter().map(|(n, _, _)| n.clone()).collect();
    assert!(
        names.iter().any(|n| n.contains("font-Bold.txt")),
        "{names:?}"
    );
    let notices = String::from_utf8(
        find_entry(&entries, "Test_Game-linux/licenses/THIRD_PARTY.txt")
            .2
            .clone(),
    )
    .unwrap();
    assert!(notices.contains("font assets/fonts/Bold.ttf"), "{notices}");
    assert!(notices.contains("dialogue bold"), "{notices}");
    // Remove bold face: preflight faux warning.
    write(&project.join("theme.json"), br##"{"fonts":{"dialogue":{"path":"assets/fonts/MyFont.otf","license":"assets/fonts/MyFont-LICENSE.txt"}}}"##);
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out2"),
        ExportOptions::default(),
    )
    .unwrap();
    assert!(
        report
            .warnings
            .iter()
            .any(|w| w.kind == IssueKind::FontFallback && w.message.contains("faux bold")),
        "{:?}",
        report.warnings
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn caption_and_player_choice_fonts_are_collected_and_licensed() {
    let noto = std::fs::read(repo_path("vn-player/assets/font/NotoSansCJKsc-subset.otf")).unwrap();
    let ofl = std::fs::read(repo_path("vn-player/assets/font/OFL.txt")).unwrap();
    let latin = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-Regular.ttf",
    ))
    .unwrap();
    let latin_license = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-LICENSE.txt",
    ))
    .unwrap();
    let dir = temp_dir("caption-choice-font");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    rich_font_project(
        &project,
        r#"{"type":"line","id":"c","text":"龍","presentation":"caption","caption_style":"promise"},{"type":"line","id":"l","text":"{font=reader}龍{/font}"}"#,
        r##"{"fonts":{"dialogue":{"path":"assets/fonts/MyFont.otf","license":"assets/fonts/MyFont-LICENSE.txt"},"ui":{"path":"assets/fonts/Ui.ttf","license":"assets/fonts/Ui-LICENSE.txt"},"player_choices":[{"id":"reader","label":"Reader","path":"assets/fonts/Reader.ttf","license":"assets/fonts/Reader-LICENSE.txt","roles":["dialogue","name"]}]},"captions":{"styles":{"promise":{"font":"ui","size":32}}}}"##,
        &[
            ("assets/fonts/MyFont.otf", &noto),
            ("assets/fonts/MyFont-LICENSE.txt", &ofl),
            ("assets/fonts/Ui.ttf", &latin),
            ("assets/fonts/Ui-LICENSE.txt", &latin_license),
            ("assets/fonts/Reader.ttf", &latin),
            ("assets/fonts/Reader-LICENSE.txt", &latin_license),
        ],
    );
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    for path in ["assets/fonts/Ui.ttf", "assets/fonts/Reader.ttf"] {
        assert!(
            report.warnings.iter().any(|w| {
                w.kind == IssueKind::UnrenderableCharacters
                    && w.params.get("value").map(String::as_str) == Some(path)
                    && w.message.contains("龍")
            }),
            "missing warning for {path}: {:?}",
            report.warnings
        );
    }
    assert!(
        !report
            .warnings
            .iter()
            .any(|w| w.params.get("value").map(String::as_str) == Some("assets/fonts/MyFont.otf")),
        "{:?}",
        report.warnings
    );
    let entries = tar_entries(&report.output);
    let notices = String::from_utf8(
        find_entry(&entries, "Test_Game-linux/licenses/THIRD_PARTY.txt")
            .2
            .clone(),
    )
    .unwrap();
    assert!(notices.contains("font choice reader"), "{notices}");
    let names: Vec<String> = entries.iter().map(|(n, _, _)| n.clone()).collect();
    assert!(
        names.iter().any(|n| n.contains("font-Reader.txt")),
        "{names:?}"
    );
    assert!(names.iter().any(|n| n.contains("font-Ui.txt")), "{names:?}");
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn player_choice_roles_add_coverage_and_route_bold_to_faces() {
    let latin = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-Regular.ttf",
    ))
    .unwrap();
    let latin_license = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-LICENSE.txt",
    ))
    .unwrap();
    let dir = temp_dir("choice-roles");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    rich_font_project(
        &project,
        r#"{"type":"line","id":"l","text":"{b}龍{/b}"}"#,
        r##"{"fonts":{"dialogue":{"path":"assets/fonts/MyFont.ttf","license":"assets/fonts/MyFont-LICENSE.txt"},"player_choices":[{"id":"reader","label":"Reader","path":"assets/fonts/Reader.ttf","license":"assets/fonts/Reader-LICENSE.txt","roles":["dialogue"]}]}}"##,
        &[
            ("assets/fonts/MyFont.ttf", &latin),
            ("assets/fonts/MyFont-LICENSE.txt", &latin_license),
            ("assets/fonts/Reader.ttf", &latin),
            ("assets/fonts/Reader-LICENSE.txt", &latin_license),
        ],
    );
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    // Reader replaces dialogue role even without {font=reader}: coverage sees 龍.
    assert!(
        report.warnings.iter().any(|w| {
            w.kind == IssueKind::UnrenderableCharacters
                && w.params["fonts"].contains("assets/fonts/Reader.ttf")
                && w.message.contains("龍")
        }),
        "{:?}",
        report.warnings
    );
    // No bold face on the choice -> faux warning names the choice font.
    assert!(
        report.warnings.iter().any(|w| {
            w.kind == IssueKind::FontFallback
                && w.params.get("value").map(String::as_str) == Some("assets/fonts/Reader.ttf")
                && w.params.get("reason").map(String::as_str) == Some("faux")
                && w.params.get("style").map(String::as_str) == Some("bold")
        }),
        "{:?}",
        report.warnings
    );
    let entries = tar_entries(&report.output);
    let notices = String::from_utf8(
        find_entry(&entries, "Test_Game-linux/licenses/THIRD_PARTY.txt")
            .2
            .clone(),
    )
    .unwrap();
    assert!(
        notices.contains("font assets/fonts/Reader.ttf"),
        "{notices}"
    );
    assert!(notices.contains("font choice reader"), "{notices}");
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn raw_gif_hint_reports_real_frame_count() {
    let dir = temp_dir("raw-gif-count");
    let project = dir.join("project");
    minimal_project(&project, "");
    let mut out = std::io::Cursor::new(Vec::new());
    {
        let mut encoder = image::codecs::gif::GifEncoder::new(&mut out);
        for color in [[255u8, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]] {
            let frame = image::Frame::from_parts(
                image::RgbaImage::from_pixel(4, 4, image::Rgba(color)),
                0,
                0,
                image::Delay::from_numer_denom_ms(80, 1),
            );
            encoder.encode_frame(frame).unwrap();
        }
    }
    let gif = out.into_inner();
    write(&project.join("assets/images/raw.gif"), &gif);
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let report = export(
        &project,
        ExportTarget::Web,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    let hint = report
        .warnings
        .iter()
        .find(|w| w.kind == IssueKind::AnimatedGifRaw)
        .expect("gif hint");
    assert_eq!(hint.params.get("frames").map(String::as_str), Some("3"));
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn builtin_font_italic_warns_faux_italic() {
    let dir = temp_dir("builtin-faux");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    rich_font_project(
        &project,
        r#"{"type":"line","id":"l","text":"{i}Hello{/i}"}"#,
        "{}",
        &[],
    );
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    assert!(
        report.warnings.iter().any(|w| {
            w.kind == IssueKind::FontFallback
                && w.params.get("reason").map(String::as_str) == Some("faux_builtin")
                && w.params.get("style").map(String::as_str) == Some("italic")
                && w.params.get("value").map(String::as_str) == Some("dialogue")
                && w.message.contains("faux italic")
        }),
        "{:?}",
        report.warnings
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn achievements_gate_accepts_only_templates_with_achievements_version() {
    let dir = temp_dir("ach-gate");
    let project = dir.join("project");
    files_for_gate(&project);
    write(
        &project.join("screens.json"),
        br#"{"screens_version":1,"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[]}}]}"#,
    );
    write(&project.join("ASSETS.md"), b"credits");
    let templates = dir.join("templates");
    fake_templates(&templates);
    // Old template without achievements_version reads as 0 and refuses.
    for target in ["linux", "windows", "web", "macos"] {
        write(
        &templates.join(target).join("template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":0,"hotspots_version":1,"player_version":"old"}"#,
    );
    }
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    let text = err.to_string();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{text}"
    );
    assert!(text.contains("supports achievements v0"), "{text}");
    assert!(text.contains("project has achievements v1"), "{text}");
    // Same old template is fine for a project without achievements.
    write(&project.join("screens.json"), br#"{"screens_version":1}"#);
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    // New template with achievements support accepts the achievement project.
    files_for_gate(&project);
    write(
        &project.join("screens.json"),
        br#"{"screens_version":1,"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[]}}]}"#,
    );
    for target in ["linux", "windows", "web", "macos"] {
        write(
        &templates.join(target).join("template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":0,"hotspots_version":1,"achievements_version":1,"player_version":"new"}"#,
    );
    }
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    std::fs::remove_dir_all(dir).ok();
}

fn files_for_gate(root: &Path) {
    let _ = std::fs::remove_dir_all(root);
    minimal_project(root, r#"{"type":"line","id":"l","text":"Hi"}"#);
}

#[test]
fn player_fonts_gate_requires_a_choice_with_a_custom_font() {
    let dir = temp_dir("player-fonts-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    // A theme with only a default choice (no font path) does not raise the gate.
    rich_font_project(
        &project,
        r#"{"type":"line","id":"l","text":"Hi"}"#,
        r#"{"fonts":{"player_choices":[{"id":"default","label":"Default","path":null,"license":null,"roles":["dialogue"]}]}}"#,
        &[],
    );
    write(&project.join("ASSETS.md"), b"credits");
    for target in ["linux", "windows", "web", "macos"] {
        write(
        &templates.join(target).join("template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":0,"hotspots_version":1,"achievements_version":1,"player_version":"old"}"#,
    );
    }
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    // A choice with a custom font needs the new template gate.
    let font = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-Regular.ttf",
    ))
    .unwrap();
    let license = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-LICENSE.txt",
    ))
    .unwrap();
    rich_font_project(
        &project,
        r#"{"type":"line","id":"l","text":"Hi"}"#,
        r#"{"fonts":{"player_choices":[{"id":"reader","label":"Reader","path":"assets/fonts/Reader.ttf","license":"assets/fonts/Reader-OFL.txt","roles":["dialogue"]}]}}"#,
        &[
            ("assets/fonts/Reader.ttf", &font),
            ("assets/fonts/Reader-OFL.txt", &license),
        ],
    );
    write(&project.join("ASSETS.md"), b"credits");
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap_err();
    let text = err.to_string();
    assert!(text.contains("supports player fonts v0"), "{text}");
    assert!(text.contains("project has player fonts v1"), "{text}");
    assert!(text.contains("Templates are outdated"), "{text}");
    for target in ["linux", "windows", "web", "macos"] {
        write(
        &templates.join(target).join("template.json"),
        br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":0,"hotspots_version":1,"achievements_version":1,"player_fonts_version":1,"player_version":"new"}"#,
    );
    }
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn examples_demo_exports_as_is_and_player_sees_all_screens() {
    use vn_core::screens::Screens;
    let dir = temp_dir("demo-export");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");
    let demo = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
    let text = std::fs::read_to_string(demo.join("screens.json")).unwrap();
    let expected = Screens::from_json(&text).unwrap();
    assert!(!expected.splash.is_empty());
    assert!(!expected.help.is_empty());
    assert!(!expected.credits.is_empty());
    assert_eq!(expected.jukebox.tracks.len(), 2);
    assert!(expected
        .jukebox
        .tracks
        .iter()
        .any(|track| track.requires_achievement.is_some()));
    assert_eq!(
        expected.extras_order.as_deref(),
        Some(
            [
                "jukebox".to_string(),
                "achievements".to_string(),
                "credits".to_string()
            ]
            .as_slice()
        )
    );
    assert!(!expected.achievements.is_empty());
    // examples/demo needs no copy/swap: it exports as-is on Linux and the web
    // bundle's screens.json is the full content the player sees.
    let report = export(
        &demo,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("full examples/demo exports as-is with screens_version 1 templates");
    assert!(report.bundle_size > 0);
    let report = export(
        &demo,
        ExportTarget::Web,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("full examples/demo exports to web");
    let bundle = Bundle::open(&bundle_from_zip(Path::new(&report.output))).unwrap();
    let mut expected = expected.clone();
    expected.jukebox.tracks[1].asset = "assets/audio/chime.ogg".into();
    assert_eq!(bundle.screens(), Some(&expected));
    assert!(bundle.asset("assets/audio/chime.ogg").unwrap().is_some());
    assert!(bundle.asset("assets/audio/chime.mp3").unwrap().is_none());
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn examples_tutorial_variants_export_as_is_to_web() {
    let dir = temp_dir("tutorial-export");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");
    let tutorial = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/tutorial");
    for (lang, title) in [("en", "Your First VN"), ("ru", "Ваша первая новелла")] {
        let project = tutorial.join(lang);
        let report = export(
            &project,
            ExportTarget::Web,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap_or_else(|error| panic!("tutorial/{lang} must export as-is: {error:?}"));
        assert!(report.bundle_size > 0);
        let bundle = Bundle::open(&bundle_from_zip(Path::new(&report.output))).unwrap();
        assert_eq!(bundle.project().meta.title, title, "tutorial/{lang} title");
        assert!(
            bundle.screens().is_none(),
            "tutorial/{lang} has no screens.json"
        );
        assert!(bundle
            .asset("assets/images/bg_rooftop.png")
            .unwrap()
            .is_some());
        assert!(bundle
            .asset("assets/images/bg_hallway.png")
            .unwrap()
            .is_some());
        assert!(bundle
            .asset("assets/fonts/LiberationSerif-Regular.ttf")
            .unwrap()
            .is_some());
    }
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn screens_gate_refuses_full_demo_on_v0_template_and_accepts_v1() {
    let dir = temp_dir("demo-screens-gate");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");
    let demo = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
    let v0 = br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":0,"hotspots_version":1,"achievements_version":1,"player_fonts_version":1,"player_version":"old"}"#;
    let v1 = br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":1,"hotspots_version":1,"achievements_version":1,"player_fonts_version":1,"player_version":"new"}"#;
    std::fs::write(templates.join("linux/template.json"), v0).unwrap();
    let err = export(
        &demo,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    let text = err.to_string();
    assert!(text.contains("supports screens v0"), "{text}");
    assert!(text.contains("project has screens v1"), "{text}");
    std::fs::write(templates.join("linux/template.json"), v1).unwrap();
    export(
        &demo,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("screens v1 template accepts the full demo");
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn placement_gate_requires_placement_version_only_for_placement_themes() {
    let dir = temp_dir("placement-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    let out = dir.join("out");
    let meta = |theme_version: u32, placement: Option<u32>| {
        let placement = placement
            .map(|v| format!(r#","placement_version":{v}"#))
            .unwrap_or_default();
        format!(
            r#"{{"format_version":8,"theme_version":{theme_version},"animations_version":1,"screens_version":1,"hotspots_version":1,"achievements_version":1,"player_fonts_version":1{placement},"player_version":"test"}}"#
        )
    };
    // No placement in the theme: a v4 template without placement_version exports.
    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"screen":{"base_width":1280}}"#,
    );
    std::fs::write(templates.join("linux/template.json"), meta(4, None)).unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();

    // Positioning + toasts need placement_version 1.
    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"dialogue":{"box":{"positioning":{"anchor":"bottom_center","offset":{"x":0,"y":24}}}},"toasts":{"radius":8}}"#,
    );
    std::fs::write(templates.join("linux/template.json"), meta(4, None)).unwrap();
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(err.to_string().contains("placement v1"), "{err}");
    std::fs::write(templates.join("linux/template.json"), meta(4, Some(1))).unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();

    // A template older than theme v4 still refuses with the theme-version reason.
    std::fs::write(templates.join("linux/template.json"), meta(3, Some(1))).unwrap();
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(err.to_string().contains("theme v3"), "{err}");
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn character_placement_gate_is_narrow_and_old_format_templates_are_refused() {
    let dir = temp_dir("character-placement-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");
    write(
        &project.join("project.json"),
        br#"{"format_version":8,"title":"Placement","start_scene":"s","variables":[]}"#,
    );
    write(
        &project.join("characters/anna.json"),
        br#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/anna.png"}}"#,
    );
    let demo_asset =
        std::fs::read(repo_path("examples/demo/assets/images/anna_neutral.png")).unwrap();
    write(&project.join("assets/images/anna.png"), &demo_asset);
    let scene = |show: &str| {
        format!(
            r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{show}],"exit":{{"type":"end"}}}}"#
        )
    };
    let write_scene = |show: &str| write(&project.join("scenes/s.json"), scene(show).as_bytes());
    let template = |format_version: u32, placement: Option<u32>| {
        let placement = placement
            .map(|v| format!(r#","character_placement_version":{v}"#))
            .unwrap_or_default();
        format!(
            r#"{{"format_version":{format_version},"theme_version":4,"animations_version":1,"screens_version":1,"hotspots_version":1,"achievements_version":1,"player_fonts_version":1,"placement_version":1{placement},"player_version":"test"}}"#
        )
    };
    assert_eq!(
        vn_export::TemplateMeta::current().character_placement_version,
        1
    );

    // Legacy slots / {x} / scale 1 require no character_placement_version.
    write_scene(
        r#"{"type":"show","id":"s1","character":"anna","expression":"neutral","position":{"x":0.3}}"#,
    );
    std::fs::write(templates.join("linux/template.json"), template(8, None)).unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();

    // Free y or non-unit scale needs character_placement_version 1.
    for show in [
        r#"{"type":"show","id":"s1","character":"anna","expression":"neutral","position":{"x":0.35,"y":0.55}}"#,
        r#"{"type":"show","id":"s1","character":"anna","expression":"neutral","position":"center","scale":1.5}"#,
    ] {
        write_scene(show);
        std::fs::write(templates.join("linux/template.json"), template(8, None)).unwrap();
        let err = export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap_err();
        assert!(
            matches!(err, ExportError::OutdatedTemplate { .. }),
            "{err:?}"
        );
        let text = err.to_string();
        assert!(text.contains("Templates are outdated"), "{text}");
        assert!(text.contains("character placement v0"), "{text}");
        assert!(text.contains("character placement v1"), "{text}");
        std::fs::write(templates.join("linux/template.json"), template(8, Some(1))).unwrap();
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap();
    }

    // A v7 template is refused for any v8 project by the format gate, with the
    // same plain outdated-templates message.
    write_scene(
        r#"{"type":"show","id":"s1","character":"anna","expression":"neutral","position":"center"}"#,
    );
    std::fs::write(templates.join("linux/template.json"), template(7, Some(1))).unwrap();
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    let text = err.to_string();
    assert!(text.contains("Templates are outdated"), "{text}");
    assert!(text.contains("supports format v7"), "{text}");
    assert!(text.contains("project is v8"), "{text}");
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn only_a_kept_layer_asks_for_a_newer_template() {
    let dir = temp_dir("sprite-layer-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");
    write(
        &project.join("project.json"),
        br#"{"format_version":11,"title":"Layers","start_scene":"s","variables":[]}"#,
    );
    write(
        &project.join("characters/anna.json"),
        br#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/anna.png"}}"#,
    );
    write(
        &project.join("assets/images/anna.png"),
        &std::fs::read(repo_path("examples/demo/assets/images/anna_neutral.png")).unwrap(),
    );
    let run = |mark: &str, layers: &str| {
        write(
            &project.join("scenes/s.json"),
            format!(
                r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{{"type":"show","id":"a","character":"anna","expression":"neutral","position":"center"{mark}}}],"exit":{{"type":"end"}}}}"#
            )
            .as_bytes(),
        );
        std::fs::write(
            templates.join("linux/template.json"),
            format!(
                r#"{{"format_version":8,"theme_version":4,"animations_version":1{layers},"player_version":"test"}}"#
            ),
        )
        .unwrap();
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    let marked = r#","keep_layer":true"#;
    let current = r#","sprite_layer_version":1"#;
    run("", "").expect("a v11 project without the mark takes an older template");
    let error = run(marked, "").unwrap_err();
    assert_eq!(error.to_app_error().code, "export.outdated_template_layers");
    let text = error.to_string();
    assert!(text.contains("Templates are outdated"), "{text}");
    assert!(
        text.contains("to the front when their emotion, place or size changes"),
        "{text}"
    );

    let report = run(marked, current).unwrap();
    let entries = tar_entries(Path::new(&report.output));
    let packed = find_entry(&entries, "Layers-linux/game.vnb").2.clone();
    let bundle = Bundle::open(&packed).unwrap();
    assert_eq!(bundle.manifest().format_version, 8);
    let scene = bundle.read("scenes/s.json").unwrap().unwrap();
    assert!(String::from_utf8(scene).unwrap().contains("keep_layer"));
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn v9_projects_export_against_format_8_templates_without_variable_names() {
    let dir = temp_dir("v9-names");
    let project = dir.join("project");
    write(
    &project.join("project.json"),
    br#"{"format_version":9,"title":"Named Game","game_id":"named_game","start_scene":"s","variables":[
        {"id":"met_anna","name":"Met Anna","kind":"bool","default":false},
        {"id":"trust","kind":"int","default":0}
    ]}"#,
);
    write(
        &project.join("scenes/s.json"),
        br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#,
    );
    let templates = dir.join("templates");
    fake_templates(&templates);
    assert_eq!(
        vn_export::TemplateMeta::current().format_version,
        vn_core::FORMAT_VERSION
    );
    let out = dir.join("out");
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .expect("v9 project with names exports against format-8 template");
    assert!(report.bundle_size > 0);
    let entries = tar_entries(Path::new(&report.output));
    let bundle = Bundle::open(&find_entry(&entries, "Named_Game-linux/game.vnb").2).unwrap();
    let bundled = bundle
        .read("project.json")
        .unwrap()
        .expect("project.json in bundle");
    let text = String::from_utf8(bundled).unwrap();
    let value: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(value["format_version"], 8);
    assert_eq!(value["variables"][0]["id"], "met_anna");
    assert!(value["variables"][0].get("name").is_none());
    assert!(value["variables"][1].get("name").is_none());
    assert_eq!(bundle.manifest().format_version, 8);
    // The editor's own v9 file keeps the readable names.
    let disk = std::fs::read_to_string(project.join("project.json")).unwrap();
    assert!(disk.contains("\"name\":\"Met Anna\""));
    assert!(disk.contains("\"format_version\":9"));
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn player_facing_project_strips_editor_only_fields_and_keeps_player_format() {
    let make = |version: u32, name: Option<&str>| vn_core::Project {
        meta: vn_core::ProjectMeta {
            format_version: version,
            title: "Player".into(),
            game_id: None,
            start_scene: "s".into(),
            variables: vec![vn_core::Variable {
                id: "met_anna".into(),
                name: name.map(str::to_string),
                kind: vn_core::VariableKind::Bool,
                default: vn_core::model::Value::Bool(false),
            }],
            ui: None,
            assets: Default::default(),
        },
        characters: BTreeMap::new(),
        scenes: BTreeMap::from([(
            "s".into(),
            vn_core::Scene {
                id: "s".into(),
                title: "S".into(),
                graph_pos: vn_core::GraphPos { x: 0.0, y: 0.0 },
                steps: vec![],
                exit: vn_core::Exit::End,
                enter_transition: None,
                exit_transition: None,
            },
        )]),
    };
    let v9_named = make(9, Some("Met Anna"));
    let player = vn_export::player_facing_project(&v9_named);
    assert_eq!(player.meta.format_version, 8);
    assert_eq!(player.meta.variables[0].name, None);
    // The editor copy is untouched.
    assert_eq!(v9_named.meta.format_version, 9);
    assert_eq!(v9_named.meta.variables[0].name.as_deref(), Some("Met Anna"));
    // Explicit mapping: only editor-only v9 collapses to player v8; every other
    // format stays unchanged (never a silent clamp).
    assert_eq!(vn_export::player_format_version(7), 7);
    assert_eq!(vn_export::player_format_version(8), 8);
    assert_eq!(vn_export::player_format_version(9), 8);
    assert_eq!(vn_export::player_format_version(10), 8);
    assert_eq!(vn_export::player_format_version(11), 8);
    assert_eq!(vn_export::player_format_version(12), 12);
    assert_eq!(vn_export::player_format_version(1), 1);
    // v10 asset credits are editor-only too: stripped from the player copy.
    let mut v10_credited = make(10, None);
    v10_credited.meta.assets.insert(
        "assets/images/bg.png".into(),
        vn_core::AssetCredit {
            licence: Some(vn_core::Licence::CcBy),
            author: Some("Jane".into()),
            ..Default::default()
        },
    );
    let player = vn_export::player_facing_project(&v10_credited);
    assert_eq!(player.meta.format_version, 8);
    assert!(player.meta.assets.is_empty());
    assert_eq!(
        v10_credited.meta.assets.len(),
        1,
        "the editor copy keeps its credits"
    );
    // Guard: adding a new editor format must update the explicit mapping above.
    assert_eq!(
        vn_core::FORMAT_VERSION,
        11,
        "update player_format_version mapping for the new editor format"
    );
}

#[test]
fn v9_project_without_names_exports_to_the_same_bundle_as_v8_byte_for_byte() {
    let bundle_for = |version: u32| {
        let dir = temp_dir(&format!("v9-eq-v{version}"));
        let project = dir.join("project");
        let project_json = format!(
            r#"{{"format_version":{version},"title":"Same Game","game_id":"same_game","start_scene":"s","variables":[{{"id":"met_anna","kind":"bool","default":false}}]}}"#
        );
        write(&project.join("project.json"), project_json.as_bytes());
        write(
            &project.join("scenes/s.json"),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#,
        );
        let templates = dir.join("templates");
        fake_templates(&templates);
        let report = export(
            &project,
            ExportTarget::Linux,
            &templates,
            dir.join("out"),
            ExportOptions::default(),
        )
        .unwrap();
        let entries = tar_entries(Path::new(&report.output));
        let bytes = find_entry(&entries, "Same_Game-linux/game.vnb").2.clone();
        std::fs::remove_dir_all(dir).ok();
        bytes
    };
    assert_eq!(bundle_for(9), bundle_for(8));
}

#[test]
fn v8_demo_and_migrated_v9_without_names_give_identical_bundles_byte_for_byte() {
    fn add_dir(root: &Path, dir: &Path, prefix: &str, out: &mut BTreeMap<String, Vec<u8>>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                add_dir(root, &path, prefix, out);
            } else {
                let relative = path
                    .strip_prefix(root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                out.insert(format!("{prefix}{relative}"), std::fs::read(&path).unwrap());
            }
        }
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let fixture = manifest_dir.join("../vn-core/tests/fixtures/v8-demo");
    let demo_assets = manifest_dir.join("../examples/demo/assets");
    let mut v8_files = BTreeMap::new();
    add_dir(&fixture, &fixture, "", &mut v8_files);
    add_dir(&demo_assets, &demo_assets, "assets/", &mut v8_files);
    let text_files = v8_files
        .iter()
        .filter(|(path, _)| !path.starts_with("assets/"))
        .map(|(path, bytes)| (path.clone(), String::from_utf8(bytes.clone()).unwrap()));
    let migrated = vn_core::Project::from_files(text_files)
        .unwrap()
        .to_files()
        .unwrap();
    assert_eq!(
        migrated["project.json"]
            .matches(&format!("\"format_version\": {}", vn_core::FORMAT_VERSION))
            .count(),
        1
    );
    assert!(!migrated["project.json"].contains("\"name\""));
    let mut v9_files = BTreeMap::new();
    for (path, text) in migrated {
        v9_files.insert(path, text.into_bytes());
    }
    add_dir(&demo_assets, &demo_assets, "assets/", &mut v9_files);
    let v8_bundle =
        vn_export::pack_project_with(v8_files, vn_export::PackOptions::default()).unwrap();
    let v9_bundle =
        vn_export::pack_project_with(v9_files, vn_export::PackOptions::default()).unwrap();
    assert_eq!(
        v9_bundle, v8_bundle,
        "v8 and migrated v9 (no names) bundle bytes must match"
    );
}

#[test]
fn caption_styling_and_drawn_details_gates_are_narrow() {
    let dir = temp_dir("caption-drawn-gates");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    write(&project.join("assets/images/frame.png"), b"png");
    let out = dir.join("out");
    let meta = |caption: u32, drawn: u32| {
        format!(
            r#"{{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":1,"hotspots_version":1,"achievements_version":1,"player_fonts_version":1,"placement_version":1,"character_placement_version":1,"caption_styling_version":{caption},"drawn_details_version":{drawn},"hotspot_styling_version":1,"credits_styling_version":1,"credits_autoscroll_version":1,"control_sounds_version":1,"title_divider_version":1,"asset_credits_screen_version":1,"quick_tooltip_strings_version":1,"empty_slot_align_version":1,"text_colors_version":1,"save_back_button_version":1,"menu_line_color_version":1,"choice_hint_version":1,"quick_word_margin_version":1,"choice_last_line_version":1,"letter_fallback_version":1,"player_version":"test"}}"#
        )
    };
    // A plain v4 theme needs neither narrow gate.
    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"screen":{"base_width":1280}}"#,
    );
    std::fs::write(templates.join("linux/template.json"), meta(0, 0)).unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();

    // Caption outline/shadow/align/letter/line spacing need caption styling v1.
    write(
        &project.join("theme.json"),
        br##"{"theme_version":4,"captions":{"styles":{"default":{"outline":{"color":"#000000","width":2},"shadow":{"color":"#000000"},"align":"left","letter_spacing":2,"line_spacing":4}}}}"##,
    );
    std::fs::write(templates.join("linux/template.json"), meta(0, 1)).unwrap();
    let err = export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(err.to_string().contains("caption styling v1"), "{err}");
    std::fs::write(templates.join("linux/template.json"), meta(1, 0)).unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();

    // Achievement frame, switch knob pictures and new Settings slider art need
    // drawn details v1; a caption-only style change must not need it.
    for theme in [
        r#"{"theme_version":4,"extras":{"achievements":{"card":{"thumb":{"frame_image":"assets/images/frame.png"}}}}}"#,
        r#"{"theme_version":4,"menus":{"checkbox":{"knob_on_image":"assets/images/frame.png"}}}"#,
        r#"{"theme_version":4,"menus":{"slider":{"fill_image":"assets/images/frame.png"}}}"#,
    ] {
        write(&project.join("theme.json"), theme.as_bytes());
        std::fs::write(templates.join("linux/template.json"), meta(1, 0)).unwrap();
        let err = export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap_err();
        assert!(
            matches!(err, ExportError::OutdatedTemplate { .. }),
            "{err:?}"
        );
        assert!(err.to_string().contains("drawn details v1"), "{err}");
        std::fs::write(templates.join("linux/template.json"), meta(1, 1)).unwrap();
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap();
    }

    // Migrated old project with slider art and settings_art=false does not need
    // the drawn-details gate: Settings stays plain, and Music already worked.
    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"menus":{"slider":{"fill_image":"assets/images/frame.png","settings_art":false}}}"#,
    );
    std::fs::write(templates.join("linux/template.json"), meta(0, 0)).unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();
    std::fs::remove_dir_all(dir).ok();
}
#[test]
fn hotspot_and_credits_gates_are_narrow() {
    let dir = temp_dir("hotspot-credits-gates");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    let out = dir.join("out");
    let meta = |hotspot: u32, credits: u32| {
        format!(
            r#"{{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":1,"hotspots_version":1,"achievements_version":1,"player_fonts_version":1,"placement_version":1,"character_placement_version":1,"caption_styling_version":1,"drawn_details_version":1,"hotspot_styling_version":{hotspot},"credits_styling_version":{credits},"player_version":"test"}}"#
        )
    };
    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"screen":{"base_width":1280}}"#,
    );
    std::fs::write(templates.join("linux/template.json"), meta(0, 0)).unwrap();
    export(
        &project,
        ExportTarget::Linux,
        &templates,
        &out,
        ExportOptions::default(),
    )
    .unwrap();

    for theme in [
        r#"{"theme_version":4,"hotspots":{"tooltip":{"max_width":400}}}"#,
        r#"{"theme_version":4,"hotspots":{"tooltip":{"style":{"font":"name"}}}}"#,
        r#"{"theme_version":4,"hotspots":{"tooltip":{"style":{"line_spacing":4}}}}"#,
        r##"{"theme_version":4,"hotspots":{"progress":{"background":"#123456"}}}"##,
        r#"{"theme_version":4,"hotspots":{"progress":{"opacity":0.5}}}"#,
        r#"{"theme_version":4,"hotspots":{"progress":{"style":{"font":"name"}}}}"#,
        r#"{"theme_version":4,"hotspots":{"outline":{"opacity":0.5}}}"#,
    ] {
        write(&project.join("theme.json"), theme.as_bytes());
        std::fs::write(templates.join("linux/template.json"), meta(0, 1)).unwrap();
        let err = export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap_err();
        assert!(
            matches!(err, ExportError::OutdatedTemplate { .. }),
            "{theme}: {err:?}"
        );
        assert!(err.to_string().contains("hotspot styling v1"), "{err}");
        std::fs::write(templates.join("linux/template.json"), meta(1, 0)).unwrap();
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap();
    }

    for theme in [
        r#"{"theme_version":4,"extras":{"credits":{"heading_style":{"line_spacing":5}}}}"#,
        r#"{"theme_version":4,"extras":{"credits":{"body_style":{"line_spacing":5}}}}"#,
    ] {
        write(&project.join("theme.json"), theme.as_bytes());
        std::fs::write(templates.join("linux/template.json"), meta(1, 0)).unwrap();
        let err = export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap_err();
        assert!(
            matches!(err, ExportError::OutdatedTemplate { .. }),
            "{theme}: {err:?}"
        );
        assert!(err.to_string().contains("credits styling v1"), "{err}");
        std::fs::write(templates.join("linux/template.json"), meta(1, 1)).unwrap();
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
        .unwrap();
    }
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn credits_autoscroll_gate_applies_only_when_turned_on() {
    let dir = temp_dir("credits-autoscroll-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    let out = dir.join("out");
    let template = templates.join("linux/template.json");
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    // A template made before the toggle: the key is missing.
    let mut old: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    old.as_object_mut()
        .unwrap()
        .remove("credits_autoscroll_version");
    std::fs::write(&template, old.to_string()).unwrap();

    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"extras":{"credits":{"scroll_speed":60}}}"#,
    );
    run().unwrap();

    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"extras":{"credits":{"auto_scroll":true}}}"#,
    );
    let err = run().unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(err.to_string().contains("credits autoscroll v1"), "{err}");

    old["credits_autoscroll_version"] = serde_json::json!(1);
    std::fs::write(&template, old.to_string()).unwrap();
    run().unwrap();
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn control_sounds_gate_applies_only_when_turned_on() {
    let dir = temp_dir("control-sounds-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    let out = dir.join("out");
    let template = templates.join("linux/template.json");
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    // A template made before the switch: the key is missing.
    let mut old: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    old.as_object_mut()
        .unwrap()
        .remove("control_sounds_version");
    std::fs::write(&template, old.to_string()).unwrap();

    // Switched off (or absent), the sounds stay silent: any template will do.
    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"menus":{"control_sounds":false}}"#,
    );
    run().unwrap();

    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"menus":{"control_sounds":true}}"#,
    );
    let err = run().unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(err.to_string().contains("control sounds v1"), "{err}");

    old["control_sounds_version"] = serde_json::json!(1);
    std::fs::write(&template, old.to_string()).unwrap();
    run().unwrap();
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn empty_slot_align_gate_applies_only_when_set_to_left() {
    let dir = temp_dir("empty-slot-align-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    let out = dir.join("out");
    let template = templates.join("linux/template.json");
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    // A template made before the setting: the key is missing.
    let mut old: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    assert!(old
        .as_object_mut()
        .unwrap()
        .remove("empty_slot_align_version")
        .is_some());
    std::fs::write(&template, old.to_string()).unwrap();

    // Without the field, or centred as before: any template will do.
    for theme in [
        r#"{"theme_version":4}"#,
        r#"{"theme_version":4,"save_slots":{"layout":"list","thumbnail":"small"}}"#,
        r#"{"theme_version":4,"save_slots":{"empty_align":"center"}}"#,
    ] {
        write(&project.join("theme.json"), theme.as_bytes());
        run().unwrap();
    }

    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"save_slots":{"empty_align":"left"}}"#,
    );
    let err = run().unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(err.to_string().contains("empty save slots"), "{err}");

    old["empty_slot_align_version"] = serde_json::json!(1);
    std::fs::write(&template, old.to_string()).unwrap();
    run().unwrap();
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn text_colors_gate_applies_only_when_a_colour_is_set() {
    let dir = temp_dir("text-colors-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    let out = dir.join("out");
    let template = templates.join("linux/template.json");
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    // A template made before the setting: the key is missing.
    let mut old: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    assert!(old
        .as_object_mut()
        .unwrap()
        .remove("text_colors_version")
        .is_some());
    std::fs::write(&template, old.to_string()).unwrap();

    // Without the fields: any template will do.
    for theme in [
        r#"{"theme_version":4}"#,
        r#"{"theme_version":4,"save_slots":{"layout":"list","thumbnail":"small"}}"#,
        r##"{"theme_version":4,"menus":{"button":{"pressed":{"color":"#ffff00"}}}}"##,
    ] {
        write(&project.join("theme.json"), theme.as_bytes());
        run().unwrap();
    }

    for theme in [
        r##"{"theme_version":4,"menus":{"slider":{"value_color":"#2b241d"}}}"##,
        r##"{"theme_version":4,"menus":{"button":{"text_colors":{"pressed":"#000000"}}}}"##,
    ] {
        std::fs::write(&template, old.to_string()).unwrap();
        write(&project.join("theme.json"), theme.as_bytes());
        let err = run().unwrap_err();
        assert!(
            matches!(err, ExportError::OutdatedTemplate { .. }),
            "{err:?}"
        );
        assert!(err.to_string().contains("a colour of their own"), "{err}");

        let mut new = old.clone();
        new["text_colors_version"] = serde_json::json!(1);
        std::fs::write(&template, new.to_string()).unwrap();
        run().unwrap();
    }
    std::fs::remove_dir_all(dir).ok();
}

/// Settings from #mnxgnegh: each has a gate of its own, asked only when the
/// theme uses the setting.
#[test]
fn screen_words_gates_apply_only_when_a_setting_is_used() {
    let dir = temp_dir("screen-words-gates");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    let out = dir.join("out");
    let template = templates.join("linux/template.json");
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    let full: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    let cases = [
        (
            "save_back_button_version",
            r#"{"theme_version":4,"save_slots":{"back_button":true}}"#,
            r#"{"theme_version":4,"save_slots":{"back_button":false}}"#,
            "no Back button on the Save and Load screens",
        ),
        (
            "menu_line_color_version",
            r##"{"theme_version":4,"menus":{"line_color":"#b9a98a"}}"##,
            r##"{"theme_version":4,"menus":{"line_color":"#3c5a96"}}"##,
            "only in blue",
        ),
        (
            "choice_hint_version",
            r#"{"theme_version":4,"strings":{"hints":{"choice":"Pick one"}}}"#,
            r#"{"theme_version":4,"strings":{"hints":{"choice":"↑ ↓ · Enter"}}}"#,
            "no hint about the keys of a choice",
        ),
        (
            "quick_word_margin_version",
            r#"{"theme_version":4,"quick_bar":{"word_margin":7}}"#,
            r#"{"theme_version":4,"quick_bar":{"word_margin":0}}"#,
            "no space beside the words of the quick menu",
        ),
        (
            "choice_last_line_version",
            r#"{"theme_version":4,"choices":{"keep_last_line":true}}"#,
            r#"{"theme_version":4,"choices":{"keep_last_line":false}}"#,
            "hides the line while the player picks",
        ),
    ];
    for (key, used, usual, words) in cases {
        let mut old = full.clone();
        assert!(old.as_object_mut().unwrap().remove(key).is_some());
        std::fs::write(&template, old.to_string()).unwrap();
        for theme in [r#"{"theme_version":4}"#, usual] {
            write(&project.join("theme.json"), theme.as_bytes());
            run().unwrap();
        }
        write(&project.join("theme.json"), used.as_bytes());
        let err = run().unwrap_err();
        assert!(
            matches!(err, ExportError::OutdatedTemplate { .. }),
            "{err:?}"
        );
        assert!(err.to_string().contains(words), "{err}");
        std::fs::write(&template, full.to_string()).unwrap();
        run().unwrap();
    }
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn effect_scrub_gate_is_preview_only_and_never_refuses_an_export() {
    let dir = temp_dir("effect-scrub-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let out = dir.join("out");
    write(
        &project.join("project.json"),
        br#"{"format_version":8,"title":"Scrub","start_scene":"s","variables":[]}"#,
    );
    write(
        &project.join("characters/anna.json"),
        br#"{"id":"anna","display_name":"Anna","expressions":{"neutral":"assets/images/anna.png"}}"#,
    );
    let demo_asset =
        std::fs::read(repo_path("examples/demo/assets/images/anna_neutral.png")).unwrap();
    write(&project.join("assets/images/anna.png"), &demo_asset);
    // Every effect the editor's scrub bar shows part-way.
    write(
        &project.join("scenes/s.json"),
        br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[
            {"id":"in","type":"show","character":"anna","expression":"neutral","position":"center",
             "transition":{"kind":"fade","duration_ms":400}},
            {"id":"cam","type":"camera","zoom":2.0,"x":0.4,"y":0.4,"duration_ms":600},
            {"id":"say","type":"line","text":"Hi"},
            {"id":"out","type":"hide","character":"anna","transition":{"kind":"fade","duration_ms":300}}
        ],"exit":{"type":"end"}}"#,
    );

    // The players built now declare it...
    assert_eq!(vn_export::TemplateMeta::current().effect_scrub_version, 1);
    // ...an older template.json has no such key and reads as 0...
    let old = std::fs::read_to_string(templates.join("linux/template.json")).unwrap();
    assert!(!old.contains("effect_scrub_version"));
    let meta: vn_export::TemplateMeta = serde_json::from_str(&old).unwrap();
    assert_eq!(meta.effect_scrub_version, 0);
    // The scene change scrub is the same kind of gate.
    assert_eq!(
        vn_export::TemplateMeta::current().scene_transition_scrub_version,
        1
    );
    assert!(!old.contains("scene_transition_scrub_version"));
    assert_eq!(meta.scene_transition_scrub_version, 0);
    // So is the stills' lead-in.
    assert_eq!(vn_export::TemplateMeta::current().still_lead_in_version, 2);
    assert!(!old.contains("still_lead_in_version"));
    assert_eq!(meta.still_lead_in_version, 0);
    // The editor's caption typing on the stage is the same kind of preview gate.
    assert_eq!(vn_export::TemplateMeta::current().caption_text_version, 1);
    assert!(!old.contains("caption_text_version"));
    assert_eq!(meta.caption_text_version, 0);
    // Opening a Settings tab from the editor preview is the same kind of gate.
    assert_eq!(vn_export::TemplateMeta::current().options_tab_version, 1);
    assert!(!old.contains("options_tab_version"));
    assert_eq!(meta.options_tab_version, 0);
    // So is a theme taken in place that keeps the stage.
    assert_eq!(
        vn_export::TemplateMeta::current().swap_keeps_stage_version,
        1
    );
    assert!(!old.contains("swap_keeps_stage_version"));
    assert_eq!(meta.swap_keeps_stage_version, 0);
    // ...and exporting with it is never refused: the gate is for the
    // editor's preview only.
    for target in [ExportTarget::Linux, ExportTarget::Web] {
        export(&project, target, &templates, &out, ExportOptions::default())
            .unwrap_or_else(|err| panic!("{target:?}: {err:?}"));
    }
}

/// #itrtuxc5: per-asset credits. Without data, export is byte for byte as
/// before (bundle, `licenses/CREDITS.md`, `THIRD_PARTY.txt`); with data the
/// credits file is generated, the hand-written text kept as "Other notes",
/// and the bundle is still the same (the player never sees the credits).
#[test]
fn asset_credits_generate_the_credits_file_and_old_projects_export_unchanged() {
    let dir = temp_dir("asset-credits");
    let project = dir.join("project");
    minimal_project(
        &project,
        r#"{"type":"background","id":"b","asset":"assets/images/bg.png"}"#,
    );
    write(&project.join("assets/images/bg.png"), b"png");
    write(&project.join("CREDITS.md"), b"Music: Kevin\r\nThanks!");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let run = |name: &str| {
        let report = export(
            &project,
            ExportTarget::Linux,
            &templates,
            dir.join(name),
            ExportOptions::default(),
        )
        .unwrap();
        let entries = tar_entries(Path::new(&report.output));
        let get = |path: &str| {
            find_entry(&entries, &format!("Test_Game-linux/{path}"))
                .2
                .clone()
        };
        (
            get("game.vnb"),
            get("licenses/CREDITS.md"),
            get("licenses/THIRD_PARTY.txt"),
            report,
        )
    };

    // An old (v1) project with no credit data: exactly the old output.
    let (old_bundle, old_credits, old_notices, report) = run("old");
    assert_eq!(old_credits, b"Music: Kevin\r\nThanks!");
    assert_eq!(
        old_notices,
        b"third party notices\nAsset credits: see licenses/CREDITS.md (from the project's CREDITS.md or ASSETS.md).\n"
    );
    assert_eq!(report.credits.as_deref(), Some("CREDITS.md"));

    // The same project as v10 with credit data.
    write(
        &project.join("project.json"),
        br#"{"format_version":10,"title":"Test Game","start_scene":"s","assets":{"assets/images/bg.png":{"licence":"cc_by","author":"Jane Doe","source":"https://example.org/bg"}}}"#,
    );
    let (bundle, credits, notices, report) = run("new");
    assert_eq!(bundle, old_bundle, "the player-facing bundle is unchanged");
    assert_eq!(
        String::from_utf8(credits).unwrap(),
        "# Credits\n\n## Assets\n\n### CC BY 4.0\n- assets/images/bg.png — Jane Doe — https://example.org/bg — https://creativecommons.org/licenses/by/4.0/\n\n## Other notes\n\nMusic: Kevin\r\nThanks!\n"
    );
    assert_eq!(
        notices,
        b"third party notices\nAsset credits: see licenses/CREDITS.md.\n"
    );
    assert_eq!(report.credits.as_deref(), Some("CREDITS.md"));
    assert!(
        report
            .warnings
            .iter()
            .all(|issue| issue.kind != vn_core::IssueKind::MissingCredits),
        "{:?}",
        report.warnings
    );
    // Export never writes the artist's own file.
    assert_eq!(
        std::fs::read(project.join("CREDITS.md")).unwrap(),
        b"Music: Kevin\r\nThanks!"
    );

    // Credit data and no hand-written file: generated without Other notes.
    std::fs::remove_file(project.join("CREDITS.md")).unwrap();
    let (_, credits, notices, report) = run("no-hand");
    let credits = String::from_utf8(credits).unwrap();
    assert!(
        credits.starts_with("# Credits\n\n## Assets\n") && !credits.contains("Other notes"),
        "{credits}"
    );
    assert_eq!(
        notices,
        b"third party notices\nAsset credits: see licenses/CREDITS.md.\n"
    );
    assert_eq!(report.credits.as_deref(), Some("CREDITS.md"));
    std::fs::remove_dir_all(dir).ok();
}

/// #9efjegsa: a font of the artist's own is named in `licenses/CREDITS.md`
/// with its author and licence, in every kind of game; a project where a font
/// lies in the place of the licence still opens and exports.
#[test]
fn the_credits_file_names_the_themes_font_on_every_platform() {
    let dir = temp_dir("font-credits");
    let project = dir.join("project");
    minimal_project(
        &project,
        r#"{"type":"background","id":"b","asset":"assets/images/bg.png"}"#,
    );
    write(&project.join("assets/images/bg.png"), b"png");
    let font = std::fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../examples/demo/assets/fonts/LiberationSerif-Regular.ttf"),
    )
    .unwrap();
    write(&project.join("assets/fonts/Own.ttf"), &font);
    write(
        &project.join("assets/fonts/Own_LICENSE.txt"),
        b"==== OFL.txt ====\nCopyright (c) 2020 Anna Type, with Reserved Font Name Own\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\n",
    );
    // Everything else is the artist's own work: the file was a bare heading.
    write(
        &project.join("project.json"),
        br#"{"format_version":10,"title":"Test Game","start_scene":"s","assets":{"assets/images/bg.png":{"licence":"own"}}}"#,
    );
    let theme = |licence: &str| {
        format!(
            r#"{{"theme_version":4,"fonts":{{"dialogue":{{"path":"assets/fonts/Own.ttf","license":"{licence}"}}}}}}"#
        )
    };
    write(
        &project.join("theme.json"),
        theme("assets/fonts/Own_LICENSE.txt").as_bytes(),
    );
    let templates = dir.join("templates");
    fake_templates(&templates);
    let credits = |target: ExportTarget, name: &str| {
        let report = export(
            &project,
            target,
            &templates,
            dir.join(name),
            ExportOptions::default(),
        )
        .unwrap();
        assert_eq!(report.credits.as_deref(), Some("CREDITS.md"));
        let output = Path::new(&report.output);
        if target == ExportTarget::Linux {
            let entries = tar_entries(output);
            let file = entries
                .iter()
                .find(|entry| entry.0.ends_with("licenses/CREDITS.md"));
            return String::from_utf8(file.unwrap().2.clone()).unwrap();
        }
        let mut archive = zip_entries(output);
        let name = archive
            .file_names()
            .find(|name| name.ends_with("licenses/CREDITS.md"))
            .unwrap_or_else(|| panic!("{target:?}: no credits file"))
            .to_string();
        let mut text = String::new();
        std::io::Read::read_to_string(&mut archive.by_name(&name).unwrap(), &mut text).unwrap();
        text
    };
    for (target, name) in [
        (ExportTarget::Linux, "linux"),
        (ExportTarget::Windows, "windows"),
        (ExportTarget::Web, "web"),
    ] {
        assert_eq!(
            credits(target, name),
            "# Credits\n\n## Assets\n\n### SIL OFL 1.1\n- assets/fonts/Own.ttf — Copyright (c) 2020 Anna Type\n",
            "{target:?}"
        );
    }
    write(
        &project.join("theme.json"),
        theme("assets/fonts/Own.ttf").as_bytes(),
    );
    assert_eq!(
        credits(ExportTarget::Linux, "font-as-licence"),
        "# Credits\n\n## Assets\n\n### Licence not set\n- assets/fonts/Own.ttf\n"
    );
    std::fs::remove_dir_all(dir).ok();
}

/// A CC BY asset with no author is a warning in the export report, not a
/// blocker.
#[test]
fn export_reports_credit_reasons_as_warnings() {
    let dir = temp_dir("asset-credit-warnings");
    let project = dir.join("project");
    minimal_project(
        &project,
        r#"{"type":"background","id":"b","asset":"assets/images/bg.png"}"#,
    );
    write(
        &project.join("project.json"),
        br#"{"format_version":10,"title":"Test Game","start_scene":"s","assets":{"assets/images/bg.png":{"licence":"cc_by"}}}"#,
    );
    write(&project.join("assets/images/bg.png"), b"png");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let report = export(
        &project,
        ExportTarget::Linux,
        &templates,
        dir.join("out"),
        ExportOptions::default(),
    )
    .unwrap();
    let codes: Vec<String> = report
        .warnings
        .iter()
        .filter(|issue| issue.kind == vn_core::IssueKind::MissingCredits)
        .map(|issue| issue.code())
        .collect();
    assert_eq!(codes, ["missing_credits.author"]);
    std::fs::remove_dir_all(dir).ok();
}

/// A v10 project with two images: one CC BY with an author, one CC0.
fn asset_credits_project(root: &Path, cc_by: bool) {
    let image = std::fs::read(repo_path("examples/demo/assets/images/anna_neutral.png")).unwrap();
    write(&root.join("assets/images/bg_roof.png"), &image);
    write(&root.join("assets/images/sky.png"), &image);
    let roof = if cc_by {
        r#"{"licence":"cc_by","author":"Jane Doe","source":"https://example.org/roof"}"#
    } else {
        r#"{"licence":"cc0","author":"Jane Doe"}"#
    };
    write(
        &root.join("project.json"),
        format!(
            r#"{{"format_version":10,"title":"Credits","start_scene":"s","assets":{{"assets/images/bg_roof.png":{roof},"assets/images/sky.png":{{"licence":"cc0"}}}}}}"#
        )
        .as_bytes(),
    );
    write(
        &root.join("scenes/s.json"),
        br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"id":"b1","type":"background","asset":"assets/images/bg_roof.png"},{"id":"b2","type":"background","asset":"assets/images/sky.png"}],"exit":{"type":"end"}}"#,
    );
}

const ASSET_CREDITS_ON: &[u8] = br#"{"theme_version":4,"extras":{"credits":{"asset_credits":true}},"strings":{"headings":{"asset_credits":"Thanks"}}}"#;

#[test]
fn asset_credits_page_off_packs_the_bundle_an_older_exporter_writes() {
    let dir = temp_dir("asset-credits-off");
    // Reference: the same project with no theme switch and no page strings,
    // its theme as the editor writes it (canonical).
    let canonical = vn_core::theme::Theme::default().to_json().unwrap();
    let plain = dir.join("plain");
    asset_credits_project(&plain, true);
    write(&plain.join("theme.json"), canonical.as_bytes());
    let reference = vn_export::pack_project_dir(&plain).unwrap();
    let opened = Bundle::open(&reference).unwrap();
    assert_eq!(
        opened.read(vn_core::credits::ASSET_CREDITS_FILE).unwrap(),
        None
    );

    // Page strings without the switch, or the switch with nothing to list:
    // the theme loses the page fields and the bytes match the reference.
    let titled = dir.join("titled");
    asset_credits_project(&titled, true);
    write(
        &titled.join("theme.json"),
        br#"{"theme_version":4,"strings":{"headings":{"asset_credits":"Thanks"}}}"#,
    );
    assert_eq!(vn_export::pack_project_dir(&titled).unwrap(), reference);

    let free_only = dir.join("free-only");
    asset_credits_project(&free_only, false);
    write(&free_only.join("theme.json"), ASSET_CREDITS_ON);
    let free_reference_dir = dir.join("free-reference");
    asset_credits_project(&free_reference_dir, false);
    write(&free_reference_dir.join("theme.json"), canonical.as_bytes());
    assert_eq!(
        vn_export::pack_project_dir(&free_only).unwrap(),
        vn_export::pack_project_dir(&free_reference_dir).unwrap()
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn asset_credits_page_bytes_match_what_the_preview_sends_and_open_as_a_page() {
    let dir = temp_dir("asset-credits-on");
    let root = dir.join("project");
    asset_credits_project(&root, true);
    write(&root.join("theme.json"), ASSET_CREDITS_ON);
    let bundle = vn_export::pack_project_dir(&root).unwrap();
    let opened = Bundle::open(&bundle).unwrap();

    // The editor preview (wasm, mock and Tauri) calls the same function.
    let mut files = BTreeMap::new();
    for path in ["project.json", "scenes/s.json"] {
        files.insert(
            path.to_string(),
            std::fs::read_to_string(root.join(path)).unwrap(),
        );
    }
    let project = vn_core::Project::from_files(files).unwrap();
    let theme =
        vn_core::theme::Theme::from_json(std::str::from_utf8(ASSET_CREDITS_ON).unwrap()).unwrap();
    let preview = vn_core::credits::asset_credits_screen(&project, Some(&theme)).unwrap();
    assert_eq!(
        opened.read(vn_core::credits::ASSET_CREDITS_FILE).unwrap(),
        Some(preview.into_bytes())
    );
    // The player-facing project still has no `assets`; the theme stays as written.
    let packed_project = String::from_utf8(opened.read("project.json").unwrap().unwrap()).unwrap();
    assert!(!packed_project.contains("Jane Doe"), "{packed_project}");
    assert_eq!(
        opened.read("theme.json").unwrap().as_deref(),
        Some(ASSET_CREDITS_ON)
    );
    let credits = &opened.screens().unwrap().credits;
    assert_eq!(credits.len(), 1);
    assert_eq!(credits[0].title, "Thanks");
    assert_eq!(
        credits[0].sections[0].body,
        "bg roof — Jane Doe — https://example.org/roof"
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn asset_credits_page_refuses_a_project_file_with_the_reserved_name() {
    let dir = temp_dir("asset-credits-reserved");
    let root = dir.join("project");
    asset_credits_project(&root, true);
    write(&root.join("asset_credits.json"), b"{}");
    let err = vn_export::pack_project_dir(&root).unwrap_err();
    assert!(
        matches!(err, vn_core::bundle::BundleError::ReservedPath { ref path } if path == "asset_credits.json"),
        "{err:?}"
    );
    assert!(
        err.to_string().contains("Rename or move that file"),
        "{err}"
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn asset_credits_gate_applies_only_when_the_page_has_lines() {
    let dir = temp_dir("asset-credits-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    asset_credits_project(&project, false);
    fake_templates(&templates);
    let out = dir.join("out");
    let template = templates.join("linux/template.json");
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    // A template made before the page: the key is missing.
    let mut old: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    old.as_object_mut()
        .unwrap()
        .remove("asset_credits_screen_version");
    std::fs::write(&template, old.to_string()).unwrap();

    // Off: any template will do.
    write(&project.join("theme.json"), br#"{"theme_version":4}"#);
    run().unwrap();
    // On, but only CC0: nothing to list, the old template still works.
    write(&project.join("theme.json"), ASSET_CREDITS_ON);
    run().unwrap();

    // On with a CC BY author: the old template is refused in plain words.
    asset_credits_project(&project, true);
    let err = run().unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(err.to_string().contains("asset authors page"), "{err}");

    old["asset_credits_screen_version"] = serde_json::json!(1);
    std::fs::write(&template, old.to_string()).unwrap();
    run().unwrap();
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn quick_tooltip_gate_applies_only_when_the_words_change() {
    let dir = temp_dir("quick-tooltip-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    asset_credits_project(&project, false);
    fake_templates(&templates);
    let out = dir.join("out");
    let template = templates.join("linux/template.json");
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    // A template made before the tooltips were words of the game.
    let mut old: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    old.as_object_mut()
        .unwrap()
        .remove("quick_tooltip_strings_version");
    std::fs::write(&template, old.to_string()).unwrap();

    // Built-in English tooltips (written out or not): the old template works.
    write(&project.join("theme.json"), br#"{"theme_version":4}"#);
    run().unwrap();
    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"strings":{"quick":{"quicksave_tooltip":"Quick save (F5)"}}}"#,
    );
    run().unwrap();

    // Russian tooltips: the old template would show English, so it is refused.
    let ru = r#"{"theme_version":4,"strings":{"quick":{"quicksave_tooltip":"Быстрое сохранение (F5)"}}}"#;
    write(&project.join("theme.json"), ru.as_bytes());
    let err = run().unwrap_err();
    assert!(
        matches!(err, ExportError::OutdatedTemplate { .. }),
        "{err:?}"
    );
    assert!(err.to_string().contains("quick menu tooltips"), "{err}");

    old["quick_tooltip_strings_version"] = serde_json::json!(1);
    std::fs::write(&template, old.to_string()).unwrap();
    run().unwrap();

    // The player gets the words in the bundle's theme.
    let bytes = vn_export::pack_project_dir(&project).unwrap();
    let bundle = vn_core::bundle::Bundle::open(&bytes).unwrap();
    assert_eq!(
        bundle.theme().unwrap().strings.quick.quicksave_tooltip,
        "Быстрое сохранение (F5)"
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn asset_credits_page_text_is_in_the_font_subset_only_with_the_page() {
    let dir = temp_dir("asset-credits-font");
    let root = dir.join("project");
    asset_credits_project(&root, true);
    let mut files = BTreeMap::new();
    for path in ["project.json", "scenes/s.json"] {
        files.insert(
            path.to_string(),
            std::fs::read_to_string(root.join(path)).unwrap(),
        );
    }
    let project = vn_core::Project::from_files(files).unwrap();
    let off = vn_core::theme::Theme::from_json(
        r#"{"theme_version":4,"strings":{"headings":{"asset_credits":"Ωmega"}}}"#,
    )
    .unwrap();
    let text = vn_export::collect_font_text_with_theme(&project, Some(&off));
    assert!(
        !text.contains("Ωmega") && !text.contains("Jane Doe"),
        "{text}"
    );
    assert!(!text.contains("Asset credits"), "{text}");

    let on =
        vn_core::theme::Theme::from_json(std::str::from_utf8(ASSET_CREDITS_ON).unwrap()).unwrap();
    let text = vn_export::collect_font_text_with_theme(&project, Some(&on));
    assert!(text.contains("Thanks\n"), "{text}");
    assert!(text.contains("CC BY 4.0\n"), "{text}");
    assert!(
        text.contains("bg roof — Jane Doe — https://example.org/roof"),
        "{text}"
    );
    std::fs::remove_dir_all(dir).ok();
}

#[test]
fn player_facing_theme_keeps_the_page_fields_only_with_a_page() {
    use vn_core::theme::Theme;
    let edited = Theme::from_json(
        r#"{"theme_version":4,"extras":{"credits":{"asset_credits":true,"auto_scroll":true}},"strings":{"headings":{"pause":"Пауза","asset_credits":"Авторы материалов","other_licences":"Другие лицензии"}}}"#,
    )
    .unwrap();
    assert_eq!(vn_export::player_facing_theme(&edited, true), edited);
    let stripped = vn_export::player_facing_theme(&edited, false);
    let text = stripped.to_json().unwrap();
    assert!(
        !text.contains("asset_credits") && !text.contains("other_licences"),
        "{text}"
    );
    // Everything else stays.
    assert!(stripped.extras.credits.auto_scroll);
    assert_eq!(stripped.strings.headings.pause, "Пауза");
    let plain = Theme::default();
    assert_eq!(vn_export::player_facing_theme(&plain, false), plain);
}

#[test]
fn title_divider_gate_applies_only_to_a_changed_line() {
    let dir = temp_dir("title-divider-gate");
    let project = dir.join("project");
    let templates = dir.join("templates");
    minimal_project(&project, "");
    fake_templates(&templates);
    let out = dir.join("out");
    let template = templates.join("linux/template.json");
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions::default(),
        )
    };
    // A template made before the setting: the key is missing.
    let mut old: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    old.as_object_mut().unwrap().remove("title_divider_version");
    std::fs::write(&template, old.to_string()).unwrap();

    // The old line (reflection on or off) needs nothing new.
    write(
        &project.join("theme.json"),
        br#"{"theme_version":4,"title":{"logo_reflection":{"enabled":true}}}"#,
    );
    run().unwrap();

    for theme in [
        br#"{"theme_version":4,"title":{"divider":{"enabled":false}}}"#.as_slice(),
        br##"{"theme_version":4,"title":{"divider":{"color":"#ff0000"}}}"##.as_slice(),
    ] {
        write(&project.join("theme.json"), theme);
        let err = run().unwrap_err();
        assert!(
            matches!(err, ExportError::OutdatedTemplate { .. }),
            "{err:?}"
        );
        assert!(err.to_string().contains("title divider v1"), "{err}");
    }

    old["title_divider_version"] = serde_json::json!(1);
    std::fs::write(&template, old.to_string()).unwrap();
    run().unwrap();
    std::fs::remove_dir_all(dir).ok();
}

/// Letters the default font lacks come from the second font, which travels with
/// its licence and only with games that need it. Only those games need a player
/// that can take a letter from another font.
#[test]
fn second_font_and_its_gate_come_only_with_letters_that_need_them() {
    let dir = temp_dir("second-font");
    let project = dir.join("project");
    let templates = dir.join("templates");
    let out = dir.join("out");
    fake_templates(&templates);
    // The placeholder has no «№» and «Ґ», this one does.
    let font = std::fs::read(repo_path(PLACEHOLDER_FONT_PATH)).unwrap();
    let second = std::fs::read(repo_path(
        "examples/demo/assets/fonts/LiberationSerif-Regular.ttf",
    ))
    .unwrap();
    let run = || {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            &out,
            ExportOptions {
                font: Some(&font),
                font_license: Some(b"OFL one"),
                second_font: Some(&second),
                second_font_license: Some(b"OFL two"),
                ..Default::default()
            },
        )
    };
    let bundle = || {
        let entries = tar_entries(&out.join("Test_Game-linux.tar.gz"));
        let (_, _, bytes) = find_entry(&entries, "Test_Game-linux/game.vnb");
        let licence = entries
            .iter()
            .find(|(path, _, _)| path.ends_with("licenses/OFL-game-letters-font.txt"))
            .map(|(_, _, bytes)| bytes.clone());
        (vn_export::Bundle::open(bytes).unwrap(), licence)
    };

    minimal_project(&project, r#"{"type":"line","text":"Дом № 5, Ґанок"}"#);
    let report = run().unwrap();
    assert!(report.warnings.is_empty(), "{:?}", report.warnings);
    let (packed, licence) = bundle();
    assert_eq!(licence.as_deref(), Some(b"OFL two".as_slice()));
    let subset = packed.asset(vn_export::SECOND_FONT_PATH).unwrap().unwrap();
    let letters: String = vn_export::coverable_codepoints(&subset)
        .unwrap()
        .into_iter()
        .filter_map(char::from_u32)
        // The end mark of a letter table.
        .filter(|letter| *letter != '\u{ffff}')
        .collect();
    assert_eq!(letters, "Ґ№");

    let template = templates.join("linux/template.json");
    let mut old: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&template).unwrap()).unwrap();
    old.as_object_mut()
        .unwrap()
        .remove("letter_fallback_version")
        .unwrap();
    std::fs::write(&template, old.to_string()).unwrap();
    let error = run().unwrap_err();
    assert!(
        matches!(error, ExportError::OutdatedTemplate { .. }),
        "{error:?}"
    );
    assert!(error.to_string().contains("blank spot"), "{error}");

    minimal_project(&project, r#"{"type":"line","text":"Дом 5"}"#);
    run().unwrap();
    let (packed, licence) = bundle();
    assert!(licence.is_none());
    assert!(packed.asset(vn_export::SECOND_FONT_PATH).unwrap().is_none());
    std::fs::remove_dir_all(dir).ok();
}

/// «Install the editor again» is said only when the full font is not there and
/// the game lacks letters because of it. The letter is named with its place.
#[test]
fn full_font_warning_comes_only_with_missing_letters() {
    let dir = temp_dir("font-warning");
    let project = dir.join("project");
    let templates = dir.join("templates");
    fake_templates(&templates);
    let run = |options: ExportOptions<'_>| {
        export(
            &project,
            ExportTarget::Linux,
            &templates,
            dir.join("out"),
            options,
        )
        .unwrap()
        .warnings
    };
    let reinstall = |warnings: &[vn_core::validate::Issue]| {
        warnings
            .iter()
            .any(|warning| warning.reason.as_deref() == Some("detail"))
    };

    minimal_project(&project, r#"{"type":"line","text":"Привет"}"#);
    assert_eq!(run(ExportOptions::default()), []);

    minimal_project(
        &project,
        r#"{"type":"line","text":"Привет"},{"type":"line","text":"Кофе ☕"}"#,
    );
    let warnings = run(ExportOptions::default());
    assert!(reinstall(&warnings));
    let letter = warnings
        .iter()
        .find(|warning| warning.kind == IssueKind::UnrenderableCharacters)
        .unwrap();
    assert_eq!(letter.params["chars"], "☕");
    assert_eq!(letter.params["scene_title"], "S");
    assert_eq!(letter.params["line_number"], "2");
    assert_eq!(letter.step, Some(1));

    // With a font given the letter is still named, without the advice.
    let font = std::fs::read(repo_path(PLACEHOLDER_FONT_PATH)).unwrap();
    let warnings = run(ExportOptions {
        font: Some(&font),
        font_license: Some(b"OFL"),
        ..Default::default()
    });
    assert!(!reinstall(&warnings));
    assert_eq!(warnings.len(), 1);
    std::fs::remove_dir_all(dir).ok();
}

/// A gate of the template is one of the theme's, with the version the fields
/// came with, or it is listed here: a new one can't be forgotten in the preview.
#[test]
fn every_template_gate_is_in_the_theme_table_or_not_about_the_theme() {
    const NOT_THEME: [&str; 15] = [
        "format",
        "theme",
        "animations",
        "screens",
        "hotspots",
        "achievements",
        "character_placement",
        "sprite_layer",
        "letter_fallback",
        "effect_scrub",
        "scene_transition_scrub",
        "still_lead_in",
        "caption_text",
        "options_tab",
        "swap_keeps_stage",
    ];
    let current = vn_export::TemplateMeta::current();
    let meta = serde_json::to_value(&current).unwrap();
    for (key, version) in meta.as_object().unwrap() {
        let gate = key.strip_suffix("_version").unwrap();
        if NOT_THEME.contains(&gate) || gate == "player" {
            continue;
        }
        let newest = vn_core::theme_gates::THEME_GATES
            .iter()
            .filter(|row| row.gate == gate)
            .map(|row| row.version)
            .max();
        assert_eq!(newest.map(u64::from), version.as_u64(), "{gate}");
    }
    for row in &vn_core::theme_gates::THEME_GATES {
        assert!(
            meta.get(format!("{}_version", row.gate)).is_some(),
            "{}",
            row.gate
        );
    }
    assert!(current.theme_gates_behind().is_empty());

    let old: vn_export::TemplateMeta = serde_json::from_str(
        r#"{"format_version":8,"theme_version":4,"title_divider_version":1,"player_version":"old"}"#,
    )
    .unwrap();
    let behind = old.theme_gates_behind();
    assert_eq!(behind.len(), 17);
    assert!(!behind.contains_key("title_divider"));
    assert_eq!(behind["empty_slot_align"], 0);
}
