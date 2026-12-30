//! `vn-export-cli` — one-call export for humans, scripts and the E2E test.
//!
//! ```text
//! vn-export-cli <project-dir> --target linux|windows|web|macos \
//!     --templates <dir> --out <dir> [--font game.otf --license OFL.txt]
//! vn-export-cli notices --target <rust-triple> --out <THIRD_PARTY.txt>
//! vn-export-cli template-meta --out <template.json>
//! ```

use std::path::{Path, PathBuf};
use std::process::ExitCode;

use vn_export::export::{export, ExportOptions, ExportTarget};

fn print_usage() {
    println!(
        "usage:\n  \
         vn-export-cli <project-dir> --target linux|windows|web|macos \\\n    \
         --templates <dir> --out <dir> [--font <.otf> --license <.txt>]\n  \
         vn-export-cli notices --target <rust-triple> --out <THIRD_PARTY.txt>\n\
         vn-export-cli notices-editor --target <rust-triple> --out <THIRD_PARTY.txt>\n\
         vn-export-cli template-meta --out <template.json>"
    );
}

fn usage() -> ExitCode {
    print_usage();
    ExitCode::from(2)
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "-h" || arg == "--help") {
        print_usage();
        return ExitCode::SUCCESS;
    }
    let result = match args.first().map(String::as_str) {
        Some("notices") => notices(&args[1..]),
        Some("notices-editor") => notices_editor(&args[1..]),
        Some("template-meta") => template_meta(&args[1..]),
        Some("-h" | "--help") => return usage(),
        _ => run_export(&args),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("error: {message}");
            ExitCode::from(1)
        }
    }
}

fn notices(args: &[String]) -> Result<(), String> {
    let mut target = None;
    let mut out = None;
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--target" => target = Some(value(&mut iter, "--target")?),
            "--out" => out = Some(PathBuf::from(value(&mut iter, "--out")?)),
            other => {
                print_usage();
                return Err(format!("unexpected argument `{other}`"));
            }
        }
    }
    let target = target.ok_or("--target is required")?;
    let out = out.ok_or("--out is required")?;
    vn_export::notices::generate(&target, &out)
}

fn notices_editor(args: &[String]) -> Result<(), String> {
    let mut target = None;
    let mut out = None;
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--target" => target = Some(value(&mut iter, "--target")?),
            "--out" => out = Some(PathBuf::from(value(&mut iter, "--out")?)),
            other => {
                print_usage();
                return Err(format!("unexpected argument `{other}`"));
            }
        }
    }
    let target = target.ok_or("--target is required")?;
    let out = out.ok_or("--out is required")?;
    vn_export::notices::generate_for("vn-editor", &[], &target, &out)
}

fn template_meta(args: &[String]) -> Result<(), String> {
    let mut out = None;
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--out" => out = Some(PathBuf::from(value(&mut iter, "--out")?)),
            other => {
                print_usage();
                return Err(format!("unexpected argument `{other}`"));
            }
        }
    }
    let out = out.ok_or("--out is required")?;
    let meta = vn_export::TemplateMeta::current();
    let text = serde_json::to_string_pretty(&meta).map_err(|error| error.to_string())?;
    std::fs::write(&out, text + "\n")
        .map_err(|error| format!("cannot write {}: {error}", out.display()))
}

fn run_export(args: &[String]) -> Result<(), String> {
    if args.is_empty() {
        return Err("missing project directory".into());
    }
    let mut project: Option<PathBuf> = None;
    let mut target = None;
    let mut templates = None;
    let mut out = None;
    let mut font = None;
    let mut license = None;

    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "--target" => target = Some(value(&mut iter, "--target")?),
            "--templates" => templates = Some(PathBuf::from(value(&mut iter, "--templates")?)),
            "--out" => out = Some(PathBuf::from(value(&mut iter, "--out")?)),
            "--font" => font = Some(PathBuf::from(value(&mut iter, "--font")?)),
            "--license" => license = Some(PathBuf::from(value(&mut iter, "--license")?)),
            other if other.starts_with("--") => {
                print_usage();
                return Err(format!("unknown option `{other}`"));
            }
            other => {
                if project.is_some() {
                    print_usage();
                    return Err(format!("unexpected argument `{other}`"));
                }
                project = Some(PathBuf::from(other));
            }
        }
    }

    let project = project.ok_or("missing project directory")?;
    let target = ExportTarget::parse(&target.ok_or("--target is required")?)
        .ok_or("--target must be linux, windows, web or macos")?;
    let templates = templates.ok_or("--templates is required")?;
    let out = out.ok_or("--out is required")?;

    let font_bytes = match &font {
        Some(path) => Some(read(path)?),
        None => None,
    };
    let license_bytes = match &license {
        Some(path) => Some(read(path)?),
        None => None,
    };
    if font_bytes.is_some() && license_bytes.is_none() {
        return Err("--font needs --license (the OFL text ships with the font)".into());
    }

    // `--font` replaces the main font only: the second one is still the cached.
    let second = match vn_export::discover_fonts(vn_export::export_root()) {
        Some(files) if font_bytes.is_some() => files
            .read()
            .map_err(|(path, error)| format!("cannot read {}: {error}", path.display()))?,
        _ => vn_export::FontBytes::default(),
    };

    let progress = |message: &str| println!("==> {message}");
    let report = export(
        &project,
        target,
        &templates,
        &out,
        ExportOptions {
            font: font_bytes.as_deref(),
            font_license: license_bytes.as_deref(),
            second_font: second.second.as_deref(),
            second_font_license: second.second_license.as_deref(),
            progress: Some(&progress),
        },
    )
    .map_err(|error| error.to_string())?;

    for warning in &report.warnings {
        println!("warning: {}", warning.message);
    }
    println!(
        "exported {} -> {} ({} bytes bundle)",
        report.target.display_name(),
        report.output.display(),
        report.bundle_size
    );
    Ok(())
}

fn value<'a>(iter: &mut impl Iterator<Item = &'a String>, option: &str) -> Result<String, String> {
    iter.next()
        .cloned()
        .ok_or_else(|| format!("{option} needs a value"))
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    std::fs::read(path).map_err(|error| format!("cannot read {}: {error}", path.display()))
}
