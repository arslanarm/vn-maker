//! Tiny CLI used by the build/smoke scripts:
//! `pack <project-dir> <game.vnb> [font.otf ofl.txt]`.
//!
//! Font + licence run the media pipeline and embed the subset font at
//! `vn_core::bundle::FONT_PATH`. When neither is given, the exporter prefers
//! the full font cached by `scripts/fetch-font.sh`, then the committed small
//! placeholder (with a warning), so packing the demo from the repo root
//! exercises the whole pipeline by default.

use std::process::ExitCode;

use vn_export::{discover_fonts, FontSource};

fn usage() -> ExitCode {
    eprintln!("usage: pack <project-dir> <game.vnb> [font.otf ofl.txt]");
    ExitCode::from(2)
}

fn main() -> ExitCode {
    let mut args = std::env::args().skip(1);
    let (Some(input), Some(output)) = (args.next(), args.next()) else {
        return usage();
    };
    let mut font_path = args.next();
    let mut licence_path = args.next();
    if args.next().is_some() || font_path.is_some() != licence_path.is_some() {
        return usage();
    }
    let found = discover_fonts(vn_export::export_root());
    if font_path.is_none() {
        if let Some(files) = &found {
            if files.source == FontSource::Placeholder {
                eprintln!(
                    "warning: full Noto CJK font not found; using the small placeholder subset.\n\
                     Run `scripts/fetch-font.sh` so exported games can show arbitrary CJK text."
                );
            }
            font_path = Some(files.font.to_string_lossy().into_owned());
            licence_path = Some(files.license.to_string_lossy().into_owned());
        }
    }

    let font = match &font_path {
        Some(path) => match std::fs::read(path) {
            Ok(bytes) => Some(bytes),
            Err(error) => {
                eprintln!("cannot read font {path}: {error}");
                return ExitCode::from(1);
            }
        },
        None => None,
    };
    let licence = match &licence_path {
        Some(path) => match std::fs::read(path) {
            Ok(bytes) => Some(bytes),
            Err(error) => {
                eprintln!("cannot read licence {path}: {error}");
                return ExitCode::from(1);
            }
        },
        None => None,
    };

    let second = match found.map(|files| files.read()) {
        Some(Err((path, error))) => {
            eprintln!("cannot read {}: {error}", path.display());
            return ExitCode::from(1);
        }
        Some(Ok(bytes)) => bytes,
        None => vn_export::FontBytes::default(),
    };
    let options = vn_export::PackOptions {
        font: font.as_deref(),
        font_license: licence.as_deref(),
        second_font: second.second.as_deref(),
        second_font_license: second.second_license.as_deref(),
        preview: false,
    };
    match vn_export::pack_project_dir_with(&input, options) {
        Ok(bytes) => match std::fs::write(&output, &bytes) {
            Ok(()) => {
                println!(
                    "packed {input} -> {output} ({} bytes{})",
                    bytes.len(),
                    if font.is_some() {
                        ", with subset font"
                    } else {
                        ""
                    }
                );
                ExitCode::SUCCESS
            }
            Err(error) => {
                eprintln!("cannot write {output}: {error}");
                ExitCode::from(1)
            }
        },
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::from(1)
        }
    }
}
