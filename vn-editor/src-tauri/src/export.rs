//! Export commands: target availability, font status and one export run.
//!
//! The heavy lifting is `vn_export`; this module only translates paths/DTOs and
//! progress messages for the UI.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use vn_core::error::AppError;
use vn_core::validate::Issue;
use vn_export::{ExportError, ExportOptions, ExportTarget};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct TargetInfo {
    pub target: String,
    pub available: bool,
    /// Legacy raw reason (kept for callers/tests); the editor renders `problem`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub problem: Option<AppError>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct FontStatus {
    /// `"full"`, `"placeholder"` or `"missing"`.
    pub source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct ExportReportDto {
    pub target: String,
    pub output: String,
    pub game_name: String,
    pub bundle_size: usize,
    /// Size in bytes of what was written: the archive file, or the sum of the
    /// files in an output folder.
    #[serde(default)]
    pub output_size: u64,
    pub warnings: Vec<Issue>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credits: Option<String>,
}

const TARGETS: [ExportTarget; 4] = [
    ExportTarget::Linux,
    ExportTarget::Windows,
    ExportTarget::Web,
    ExportTarget::Macos,
];

fn template_file(templates: &Path, target: ExportTarget) -> PathBuf {
    let dir = templates.join(target.as_str());
    match target {
        ExportTarget::Linux => dir.join("vn-player"),
        ExportTarget::Windows => dir.join("vn-player.exe"),
        ExportTarget::Web => dir.join("vn-player.wasm"),
        ExportTarget::Macos => dir.join("vn-player.app/Contents/MacOS/vn-player"),
    }
}

/// Every target with whether its prebuilt player template exists.
pub fn target_infos(templates: &Path) -> Vec<TargetInfo> {
    TARGETS
        .iter()
        .map(|target| {
            let path = template_file(templates, *target);
            let check = vn_export::export::check_template(
                templates,
                *target,
                vn_export::player_format_version(vn_core::FORMAT_VERSION),
                vn_core::theme::THEME_VERSION,
                0,
                0,
                0,
                0,
                1,
                1,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
            );
            let missing = !path.is_file();
            let available = !missing && check.is_ok();
            let problem = if missing {
                Some(
                    ExportError::MissingTemplate {
                        target: *target,
                        path: path.clone(),
                    }
                    .to_app_error(),
                )
            } else {
                check.err().map(|error| error.to_app_error())
            };
            let reason = problem.as_ref().map(|error| {
                error
                    .details
                    .clone()
                    .unwrap_or_else(|| error.message.clone())
            });
            TargetInfo {
                target: target.as_str().to_string(),
                available,
                reason,
                problem,
            }
        })
        .collect()
}

/// The font the exporter would use: fetched full font, else placeholder.
pub fn font_status() -> FontStatus {
    match crate::fonts::find() {
        Some(files) => FontStatus {
            source: match files.source {
                vn_export::FontSource::Full => "full",
                vn_export::FontSource::Placeholder => "placeholder",
            }
            .to_string(),
            path: Some(files.font.to_string_lossy().to_string()),
        },
        None => FontStatus {
            source: "missing".to_string(),
            path: None,
        },
    }
}

/// Bytes on disk of an export result: a file's length, or the sum of every
/// file under a folder. Missing paths count as 0.
pub fn output_size(path: &Path) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return 0;
    };
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() {
        return 0;
    }
    std::fs::read_dir(path)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .map(|entry| output_size(&entry.path()))
                .sum()
        })
        .unwrap_or(0)
}

/// Run one export and translate the report for the UI.
pub fn run_export(
    project_root: &Path,
    target: ExportTarget,
    templates: &Path,
    out_dir: &Path,
    fonts: &vn_export::FontBytes,
    progress: Option<&dyn Fn(&str)>,
) -> Result<ExportReportDto, ExportError> {
    let report = vn_export::export(
        project_root,
        target,
        templates,
        out_dir,
        ExportOptions {
            font: fonts.font.as_deref(),
            font_license: fonts.license.as_deref(),
            second_font: fonts.second.as_deref(),
            second_font_license: fonts.second_license.as_deref(),
            progress,
        },
    )?;
    let output_size = output_size(&report.output);
    Ok(ExportReportDto {
        target: report.target.as_str().to_string(),
        output: report.output.to_string_lossy().to_string(),
        game_name: report.game_name,
        bundle_size: report.bundle_size,
        output_size,
        warnings: report.warnings,
        credits: report.credits,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("vn-editor-{name}-{}-{nanos}", std::process::id()))
    }

    fn demo_root() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join("examples/demo")
    }

    fn fake_templates() -> PathBuf {
        let root = temp_dir("templates");
        std::fs::create_dir_all(root.join("linux")).unwrap();
        std::fs::write(root.join("linux/vn-player"), b"#!/bin/sh\n").unwrap();
        for target in ["linux", "web"] {
            std::fs::create_dir_all(root.join(target)).unwrap();
            std::fs::write(
                root.join(target).join("template.json"),
                br#"{"format_version":8,"theme_version":4,"animations_version":1,"screens_version":1,"achievements_version":1,"player_fonts_version":1,"placement_version":1,"character_placement_version":1,"caption_styling_version":1,"drawn_details_version":1,"hotspot_styling_version":1,"credits_styling_version":1,"credits_autoscroll_version":1,"control_sounds_version":1,"title_divider_version":1,"asset_credits_screen_version":1,"quick_tooltip_strings_version":1,"empty_slot_align_version":1,"text_colors_version":1,"save_back_button_version":1,"menu_line_color_version":1,"choice_hint_version":1,"quick_word_margin_version":1,"choice_last_line_version":1,"letter_fallback_version":1,"player_version":"test"}"#,
            )
            .unwrap();
        }
        std::fs::create_dir_all(root.join("web")).unwrap();
        for name in [
            "vn-player.wasm",
            "mq_js_bundle.js",
            "vn_localstorage.js",
            "vn_screenshot.js",
            "vn_preview.js",
            "vn_loader.js",
            "vn_bundle.js",
        ] {
            std::fs::write(root.join("web").join(name), b"stub").unwrap();
        }
        std::fs::write(root.join("web/index.html"), "<title>x</title>").unwrap();
        root
    }

    #[test]
    fn target_list_marks_missing_templates() {
        let templates = fake_templates();
        let infos = target_infos(&templates);
        let by_target = |name: &str| infos.iter().find(|info| info.target == name).unwrap();
        assert!(by_target("linux").available);
        assert!(by_target("web").available);
        assert!(!by_target("windows").available);
        assert!(by_target("windows")
            .reason
            .as_deref()
            .unwrap()
            .contains("missing"));
        let windows_problem = by_target("windows").problem.as_ref().unwrap();
        assert_eq!(windows_problem.code, "export.missing_templates");
        assert!(matches!(
            windows_problem.target.as_deref(),
            Some(vn_core::issues::FixTarget::ExportTarget {
                target,
                action: Some(_)
            }) if target == "windows"
        ));
        // Installer-like template dirs without the macOS template must report
        // the plain missing-template reason, not crash.
        let macos = by_target("macos");
        assert!(!macos.available);
        let reason = macos.reason.as_deref().unwrap();
        assert!(reason.contains("missing"));
        assert!(reason.contains("template for"));
        std::fs::write(
            templates.join("linux/template.json"),
            br#"{"format_version":1,"theme_version":1,"player_version":"old"}"#,
        )
        .unwrap();
        let infos = target_infos(&templates);
        let linux = infos.iter().find(|info| info.target == "linux").unwrap();
        assert!(!linux.available);
        assert!(linux.reason.as_deref().unwrap().contains("outdated"));

        // Format is fine but the player cannot read the current theme format.
        std::fs::write(
            templates.join("linux/template.json"),
            br#"{"format_version":8,"theme_version":1,"player_version":"old"}"#,
        )
        .unwrap();
        let infos = target_infos(&templates);
        let linux = infos.iter().find(|info| info.target == "linux").unwrap();
        assert!(!linux.available);
        let reason = linux.reason.as_deref().unwrap();
        assert!(reason.contains("theme v1"), "{reason}");
        assert!(reason.contains("project theme is v4"), "{reason}");
        std::fs::remove_dir_all(templates).ok();
    }

    #[test]
    fn demo_exports_for_linux_and_web_through_the_runner() {
        let templates = fake_templates();
        let out = temp_dir("out");
        // examples/demo as-is carries the full screens content (screens_version 1).
        for target in [ExportTarget::Linux, ExportTarget::Web] {
            let messages = std::cell::RefCell::new(Vec::new());
            let report = run_export(
                &demo_root(),
                target,
                &templates,
                &out,
                &vn_export::FontBytes::default(),
                Some(&|message| messages.borrow_mut().push(message.to_string())),
            )
            .unwrap();
            assert_eq!(report.target, target.as_str());
            assert!(Path::new(&report.output).is_file());
            assert!(report.bundle_size > 0);
            assert_eq!(
                report.output_size,
                std::fs::metadata(&report.output).unwrap().len()
            );
            assert!(messages
                .borrow()
                .iter()
                .any(|message| message.contains("Packing")));
        }
        std::fs::remove_dir_all(templates).ok();
        std::fs::remove_dir_all(out).ok();
    }

    #[test]
    fn output_size_is_the_file_length_or_the_folder_sum() {
        let dir = temp_dir("output-size");
        std::fs::create_dir_all(dir.join("game/sub")).unwrap();
        std::fs::write(dir.join("game.zip"), vec![0u8; 3_200]).unwrap();
        std::fs::write(dir.join("game/a.bin"), vec![0u8; 1_000]).unwrap();
        std::fs::write(dir.join("game/sub/b.bin"), vec![0u8; 24]).unwrap();
        assert_eq!(output_size(&dir.join("game.zip")), 3_200);
        assert_eq!(output_size(&dir.join("game")), 1_024);
        assert_eq!(output_size(&dir.join("missing")), 0);
        std::fs::remove_dir_all(dir).ok();
    }
}
