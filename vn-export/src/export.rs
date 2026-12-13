//! One-call export: pack a project and bundle it with a prebuilt player
//! template into a distributable build for a target platform.
//!
//! Layouts (see the wave-4 task and `how-to-run`):
//! - linux: `<Game>-linux.tar.gz` with `<Game>-linux/<Game>` (mode 0755 in the
//!   tar header), `game.vnb`, `licenses/`.
//! - macOS: folder `<Game>-macos/` containing `<Game>.app` (`Contents/MacOS/<Game>`,
//!   `Contents/Resources/game.vnb`, `Contents/Resources/licenses/`).
//! - windows: `<Game>-windows.zip` with `<Game>.exe`, `game.vnb`, `licenses/`.
//! - web: `<Game>-web.zip` with `index.html` (title = game title), the wasm and
//!   JS loader, `game.vnb`, `licenses/`.
//!
//! The player binary/wasm comes from `templates_dir/<target>/`, the output of
//! `scripts/build-player.sh`. No compiler is needed at export time.

use std::collections::BTreeMap;
use std::fmt;
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

use vn_core::validate::{AssetIndex, Issue, IssueKind, Severity};

use crate::{collect_files, discover_font_paths, load_project, FontSource, PackOptions};

/// Where a build runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExportTarget {
    Linux,
    Windows,
    Web,
    Macos,
}

impl ExportTarget {
    /// Value used in `--target` and the templates directory.
    pub fn as_str(self) -> &'static str {
        match self {
            ExportTarget::Linux => "linux",
            ExportTarget::Windows => "windows",
            ExportTarget::Web => "web",
            ExportTarget::Macos => "macos",
        }
    }

    /// Human name for messages.
    pub fn display_name(self) -> &'static str {
        match self {
            ExportTarget::Linux => "Linux",
            ExportTarget::Windows => "Windows",
            ExportTarget::Web => "web",
            ExportTarget::Macos => "macOS",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "linux" => Some(ExportTarget::Linux),
            "windows" | "win" => Some(ExportTarget::Windows),
            "web" | "wasm" => Some(ExportTarget::Web),
            "macos" | "mac" => Some(ExportTarget::Macos),
            _ => None,
        }
    }
}

/// Output of one export.
#[derive(Clone, Debug)]
pub struct ExportReport {
    pub target: ExportTarget,
    /// Folder or archive written.
    pub output: PathBuf,
    pub game_name: String,
    pub bundle_size: usize,
    /// Non-blocking validation warnings the artist should know about.
    pub warnings: Vec<Issue>,
}

/// Inputs that come from outside the project folder.
#[derive(Clone, Copy, Default)]
pub struct ExportOptions<'a> {
    /// Full font to subset into the bundle (recommended; otherwise the player
    /// falls back to its bundled placeholder font).
    pub font: Option<&'a [u8]>,
    /// OFL licence text; required when `font` is set.
    pub font_license: Option<&'a [u8]>,
    /// Progress callback for UI/log output (called with short messages).
    pub progress: Option<&'a dyn Fn(&str)>,
}

/// A failed export, with a message an artist can act on.
#[derive(Debug)]
pub enum ExportError {
    /// The project did not parse / could not be read.
    Bundle(vn_core::bundle::BundleError),
    /// The project has validation errors; packing is refused.
    Validation { errors: Vec<Issue> },
    /// There is no prebuilt player for this target.
    MissingTemplate { target: ExportTarget, path: PathBuf },
    /// Writing the output failed.
    Io { path: PathBuf, message: String },
    /// Creating the zip archive failed.
    Archive { message: String },
    /// A project could not be loaded for validation.
    Project(vn_core::FormatError),
}

impl fmt::Display for ExportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ExportError::Bundle(error) => write!(f, "{error}"),
            ExportError::Validation { errors } => {
                write!(
                    f,
                    "the project has {} problem(s) that would break the game; fix them before exporting:",
                    errors.len()
                )?;
                for issue in errors.iter().take(5) {
                    write!(f, "\n  - {}", issue.message)?;
                }
                Ok(())
            }
            ExportError::MissingTemplate { target, path } => write!(
                f,
                "Export template for {} is missing (expected `{}`). Build the player templates first (scripts/build-player.sh).",
                target.display_name(),
                path.display()
            ),
            ExportError::Io { path, message } => {
                write!(f, "cannot write `{}`: {message}", path.display())
            }
            ExportError::Archive { message } => write!(f, "cannot create the archive: {message}"),
            ExportError::Project(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for ExportError {}

impl From<vn_core::bundle::BundleError> for ExportError {
    fn from(error: vn_core::bundle::BundleError) -> Self {
        ExportError::Bundle(error)
    }
}

/// Export `project_dir` for `target`, reading the player from `templates_dir`
/// and writing into `out_dir`. Returns the written path, warnings and size.
pub fn export(
    project_dir: impl AsRef<Path>,
    target: ExportTarget,
    templates_dir: impl AsRef<Path>,
    out_dir: impl AsRef<Path>,
    options: ExportOptions<'_>,
) -> Result<ExportReport, ExportError> {
    let project_dir = project_dir.as_ref();
    let templates_dir = templates_dir.as_ref();
    let out_dir = out_dir.as_ref();
    let say = |message: &str| {
        if let Some(progress) = options.progress {
            progress(message);
        }
    };

    say("Reading the project");
    let mut files = BTreeMap::new();
    collect_files(project_dir, project_dir, &mut files)?;
    let project = load_project(&files)?;

    // Resolve the font the same way the pack CLI does: explicit options win,
    // otherwise the fetched full font, then the committed placeholder.
    let mut owned_font: Option<Vec<u8>> = None;
    let mut owned_license: Option<Vec<u8>> = None;
    let mut font_warning: Option<Issue> = None;
    if options.font.is_none() {
        match discover_font_paths(crate::export_root()) {
            Some((FontSource::Full, font, licence)) => {
                owned_font = Some(read_font_file(&font)?);
                owned_license = Some(read_font_file(&licence)?);
            }
            Some((FontSource::Placeholder, font, licence)) => {
                owned_font = Some(read_font_file(&font)?);
                owned_license = Some(read_font_file(&licence)?);
                font_warning = Some(font_fallback(
                    "The full Noto CJK font is not available; this export uses the small placeholder subset and cannot show arbitrary CJK text. Run scripts/fetch-font.sh before exporting.",
                ));
            }
            None => {
                font_warning = Some(font_fallback(
                    "No font is available for this export; the game will use the player's built-in placeholder and cannot show arbitrary CJK text. Run scripts/fetch-font.sh before exporting.",
                ));
            }
        }
    }
    let font = options.font.or(owned_font.as_deref());
    let font_license = options.font_license.or(owned_license.as_deref());

    say("Checking the story");
    let assets = AssetIndex::from_paths(
        files
            .keys()
            .filter(|path| path.starts_with("assets/"))
            .cloned(),
    );
    let issues = match font.and_then(|bytes| crate::coverable_codepoints(bytes).ok()) {
        Some(coverable) => {
            vn_core::validate::validate_with_coverage(&project, &assets, Some(&coverable))
        }
        None => vn_core::validate::validate(&project, &assets),
    };
    let errors: Vec<Issue> = issues
        .iter()
        .filter(|issue| issue.severity == Severity::Error)
        .cloned()
        .collect();
    if !errors.is_empty() {
        return Err(ExportError::Validation { errors });
    }
    let mut warnings: Vec<Issue> = issues
        .into_iter()
        .filter(|issue| issue.severity == Severity::Warning)
        .collect();
    if let Some(warning) = font_warning {
        warnings.push(warning);
    }

    let template_dir = templates_dir.join(target.as_str());
    let template_file = match target {
        ExportTarget::Linux => template_dir.join("vn-player"),
        ExportTarget::Macos => template_dir
            .join("vn-player.app")
            .join("Contents/MacOS/vn-player"),
        ExportTarget::Windows => template_dir.join("vn-player.exe"),
        ExportTarget::Web => template_dir.join("vn-player.wasm"),
    };
    if !template_file.is_file() {
        return Err(ExportError::MissingTemplate {
            target,
            path: template_file,
        });
    }

    say("Packing the game bundle");
    let bundle = crate::pack_project_with(files, PackOptions { font, font_license })?;

    let game_name = safe_file_name(&project.meta.title);
    fs::create_dir_all(out_dir).map_err(|error| io_error(out_dir, error))?;

    say(&format!("Writing the {} build", target.display_name()));
    let output = match target {
        ExportTarget::Linux => export_linux_tar_gz(&template_dir, out_dir, &game_name, &bundle)?,
        ExportTarget::Macos => export_macos_app(&template_dir, out_dir, &game_name, &bundle)?,
        ExportTarget::Windows => export_windows_zip(&template_dir, out_dir, &game_name, &bundle)?,
        ExportTarget::Web => export_web_zip(
            &template_dir,
            out_dir,
            &game_name,
            &project.meta.title,
            &bundle,
        )?,
    };

    if let Some(progress) = options.progress {
        progress("Export finished");
    }
    Ok(ExportReport {
        target,
        output,
        game_name,
        bundle_size: bundle.len(),
        warnings,
    })
}

fn read_font_file(path: &Path) -> Result<Vec<u8>, ExportError> {
    std::fs::read(path).map_err(|error| ExportError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    })
}

fn font_fallback(message: &str) -> Issue {
    Issue {
        severity: Severity::Warning,
        kind: IssueKind::FontFallback,
        scene: None,
        step: None,
        field: "font".into(),
        message: message.into(),
    }
}

/// Linux build: `<Game>-linux.tar.gz` with the player at
/// `<Game>-linux/<Game>` and mode 0755 stored in the tar header, so the result
/// keeps its executable bit even when the export ran on Windows.
fn export_linux_tar_gz(
    template_dir: &Path,
    out_dir: &Path,
    game_name: &str,
    bundle: &[u8],
) -> Result<PathBuf, ExportError> {
    let path = out_dir.join(format!("{game_name}-linux.tar.gz"));
    let file = fs::File::create(&path).map_err(|error| io_error(&path, error))?;
    let encoder = flate2::write::GzEncoder::new(file, flate2::Compression::default());
    let mut tar = tar::Builder::new(encoder);
    let prefix = format!("{game_name}-linux");

    let binary = fs::read(template_dir.join("vn-player"))
        .map_err(|error| io_error(&template_dir.join("vn-player"), error))?;
    add_tar_entry(&mut tar, &format!("{prefix}/{game_name}"), &binary, 0o755)?;
    add_tar_entry(&mut tar, &format!("{prefix}/game.vnb"), bundle, 0o644)?;
    for (name, bytes) in license_files(template_dir, bundle)? {
        add_tar_entry(
            &mut tar,
            &format!("{prefix}/licenses/{name}"),
            &bytes,
            0o644,
        )?;
    }

    tar.finish().map_err(archive_io_error)?;
    let encoder = tar.into_inner().map_err(archive_io_error)?;
    encoder.finish().map_err(archive_io_error)?;
    Ok(path)
}

fn add_tar_entry<W: Write>(
    tar: &mut tar::Builder<W>,
    path: &str,
    bytes: &[u8],
    mode: u32,
) -> Result<(), ExportError> {
    let mut header = tar::Header::new_gnu();
    header.set_size(bytes.len() as u64);
    header.set_mode(mode);
    header.set_mtime(0);
    header.set_cksum();
    tar.append_data(&mut header, path, Cursor::new(bytes))
        .map_err(archive_io_error)
}

fn archive_io_error(error: std::io::Error) -> ExportError {
    ExportError::Archive {
        message: error.to_string(),
    }
}

/// macOS build: a `<Game>-macos/` folder containing `<Game>.app`. The template
/// is `vn-player.app` (built by CI); the executable is renamed to the game, the
/// game name is written into `Info.plist`, and `game.vnb` + licences go into
/// `Contents/Resources` (the player looks there, see `resolve_bundle_path`).
fn export_macos_app(
    template_dir: &Path,
    out_dir: &Path,
    game_name: &str,
    bundle: &[u8],
) -> Result<PathBuf, ExportError> {
    let out_root = out_dir.join(format!("{game_name}-macos"));
    if out_root.exists() {
        fs::remove_dir_all(&out_root).map_err(|error| io_error(&out_root, error))?;
    }
    let app = out_root.join(format!("{game_name}.app"));
    copy_dir(&template_dir.join("vn-player.app"), &app)?;

    let macos_dir = app.join("Contents/MacOS");
    let old_binary = macos_dir.join("vn-player");
    let binary = macos_dir.join(game_name);
    fs::rename(&old_binary, &binary).map_err(|error| io_error(&binary, error))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut permissions = fs::metadata(&binary)
            .map_err(|error| io_error(&binary, error))?
            .permissions();
        permissions.set_mode(0o755);
        fs::set_permissions(&binary, permissions).map_err(|error| io_error(&binary, error))?;
    }

    let resources = app.join("Contents/Resources");
    fs::create_dir_all(&resources).map_err(|error| io_error(&resources, error))?;
    write_file(&resources.join("game.vnb"), bundle)?;
    write_licenses(&resources.join("licenses"), template_dir, bundle)?;

    let plist_path = app.join("Contents/Info.plist");
    if plist_path.is_file() {
        let plist =
            fs::read_to_string(&plist_path).map_err(|error| io_error(&plist_path, error))?;
        let plist = set_plist_string(&plist, "CFBundleExecutable", game_name);
        let plist = set_plist_string(&plist, "CFBundleName", game_name);
        write_file(&plist_path, plist.as_bytes())?;
    }
    Ok(out_root)
}

/// Recursively copy a directory tree (files and dirs; no symlink handling).
fn copy_dir(src: &Path, dst: &Path) -> Result<(), ExportError> {
    fs::create_dir_all(dst).map_err(|error| io_error(dst, error))?;
    let entries = fs::read_dir(src).map_err(|error| io_error(src, error))?;
    for entry in entries {
        let entry = entry.map_err(|error| io_error(src, error))?;
        let path = entry.path();
        let target = dst.join(entry.file_name());
        if path.is_dir() {
            copy_dir(&path, &target)?;
        } else {
            fs::copy(&path, &target).map_err(|error| io_error(&target, error))?;
        }
    }
    Ok(())
}

/// Replace the `<string>` value that follows `<key>key</key>` in an XML plist.
pub fn set_plist_string(plist: &str, key: &str, value: &str) -> String {
    let key_tag = format!("<key>{key}</key>");
    let Some(key_pos) = plist.find(&key_tag) else {
        return plist.to_string();
    };
    let after_key = key_pos + key_tag.len();
    let Some(open_rel) = plist[after_key..].find("<string>") else {
        return plist.to_string();
    };
    let open = after_key + open_rel + "<string>".len();
    let Some(close_rel) = plist[open..].find("</string>") else {
        return plist.to_string();
    };
    let close = open + close_rel;
    let mut out = String::with_capacity(plist.len() + value.len());
    out.push_str(&plist[..open]);
    out.push_str(&escape_html(value));
    out.push_str(&plist[close..]);
    out
}

fn export_windows_zip(
    template_dir: &Path,
    out_dir: &Path,
    game_name: &str,
    bundle: &[u8],
) -> Result<PathBuf, ExportError> {
    let path = out_dir.join(format!("{game_name}-windows.zip"));
    let file = fs::File::create(&path).map_err(|error| io_error(&path, error))?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let exe = fs::read(template_dir.join("vn-player.exe"))
        .map_err(|error| io_error(&template_dir.join("vn-player.exe"), error))?;
    add_zip_entry(&mut zip, &format!("{game_name}.exe"), &exe, options)?;
    add_zip_entry(&mut zip, "game.vnb", bundle, options)?;
    add_license_entries(&mut zip, template_dir, bundle, options)?;
    zip.finish().map_err(archive_error)?;
    Ok(path)
}

fn export_web_zip(
    template_dir: &Path,
    out_dir: &Path,
    game_name: &str,
    title: &str,
    bundle: &[u8],
) -> Result<PathBuf, ExportError> {
    let path = out_dir.join(format!("{game_name}-web.zip"));
    let file = fs::File::create(&path).map_err(|error| io_error(&path, error))?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    for name in [
        "index.html",
        "mq_js_bundle.js",
        "vn_localstorage.js",
        "vn-player.wasm",
    ] {
        let source = template_dir.join(name);
        let mut bytes = fs::read(&source).map_err(|error| io_error(&source, error))?;
        if name == "index.html" {
            let html = String::from_utf8_lossy(&bytes).into_owned();
            bytes = set_html_title(&html, title).into_bytes();
        }
        add_zip_entry(&mut zip, name, &bytes, options)?;
    }
    add_zip_entry(&mut zip, "game.vnb", bundle, options)?;
    add_license_entries(&mut zip, template_dir, bundle, options)?;
    zip.finish().map_err(archive_error)?;
    Ok(path)
}

fn add_license_entries(
    zip: &mut zip::ZipWriter<fs::File>,
    template_dir: &Path,
    bundle: &[u8],
    options: zip::write::SimpleFileOptions,
) -> Result<(), ExportError> {
    for (name, bytes) in license_files(template_dir, bundle)? {
        add_zip_entry(zip, &format!("licenses/{name}"), &bytes, options)?;
    }
    Ok(())
}

fn add_zip_entry(
    zip: &mut zip::ZipWriter<fs::File>,
    name: &str,
    bytes: &[u8],
    options: zip::write::SimpleFileOptions,
) -> Result<(), ExportError> {
    zip.start_file(name, options).map_err(archive_error)?;
    zip.write_all(bytes).map_err(|error| ExportError::Archive {
        message: error.to_string(),
    })?;
    Ok(())
}

fn write_licenses(dir: &Path, template_dir: &Path, bundle: &[u8]) -> Result<(), ExportError> {
    let licenses = license_files(template_dir, bundle)?;
    if licenses.is_empty() {
        return Ok(());
    }
    fs::create_dir_all(dir).map_err(|error| io_error(dir, error))?;
    for (name, bytes) in licenses {
        write_file(&dir.join(name), &bytes)?;
    }
    Ok(())
}

/// Licence files to ship. A build can contain two OFL fonts (the player's
/// built-in placeholder and the project's subset), so each gets its own licence
/// file with its own copyright line:
/// - `OFL-player-font.txt` from the template (the built-in font);
/// - `OFL-game-font.txt` from the bundle, when the project supplied a font.
///
/// Plus the player `THIRD_PARTY.txt` notices generated at template build time.
fn license_files(
    template_dir: &Path,
    bundle: &[u8],
) -> Result<Vec<(String, Vec<u8>)>, ExportError> {
    let mut files = Vec::new();

    let player_ofl = template_dir.join("OFL.txt");
    if player_ofl.is_file() {
        files.push((
            "OFL-player-font.txt".to_string(),
            fs::read(&player_ofl).map_err(|error| io_error(&player_ofl, error))?,
        ));
    }
    if let Some(bytes) = bundle_font_license(bundle) {
        files.push(("OFL-game-font.txt".to_string(), bytes));
    }

    let notices = template_dir.join("THIRD_PARTY.txt");
    if notices.is_file() {
        files.push((
            "THIRD_PARTY.txt".to_string(),
            fs::read(&notices).map_err(|error| io_error(&notices, error))?,
        ));
    }
    Ok(files)
}

fn bundle_font_license(bundle: &[u8]) -> Option<Vec<u8>> {
    vn_core::bundle::Bundle::open(bundle)
        .ok()
        .and_then(|bundle| {
            bundle
                .file(vn_core::bundle::FONT_LICENSE_PATH)
                .map(<[u8]>::to_vec)
        })
}

fn write_file(path: &Path, bytes: &[u8]) -> Result<(), ExportError> {
    fs::write(path, bytes).map_err(|error| io_error(path, error))
}

fn io_error(path: &Path, error: std::io::Error) -> ExportError {
    ExportError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    }
}

fn archive_error(error: zip::result::ZipError) -> ExportError {
    ExportError::Archive {
        message: error.to_string(),
    }
}

/// File/folder-safe game name derived from the title.
pub fn safe_file_name(title: &str) -> String {
    let mut name = String::new();
    for character in title.trim().chars() {
        if character.is_control() || character.is_whitespace() || "/\\:*?\"<>|".contains(character)
        {
            name.push('_');
        } else {
            name.push(character);
        }
    }
    // Windows rejects trailing dots/spaces and reserved device names.
    let name = name.trim_matches('_').trim_end_matches(['.', ' ']);
    let reserved = {
        let upper = name.to_ascii_uppercase();
        let base = upper.split('.').next().unwrap_or("");
        matches!(base, "CON" | "PRN" | "AUX" | "NUL")
            || (base.len() == 4
                && (base.starts_with("COM") || base.starts_with("LPT"))
                && base.as_bytes()[3].is_ascii_digit()
                && base.as_bytes()[3] != b'0')
    };
    if name.is_empty() || name == "." || name == ".." || reserved {
        "Game".to_string()
    } else {
        name.to_string()
    }
}

/// Replace the page `<title>` with the game title (escaped for HTML).
pub fn set_html_title(html: &str, title: &str) -> String {
    let Some(start) = html.find("<title>") else {
        return html.to_string();
    };
    let Some(end_rel) = html[start..].find("</title>") else {
        return html.to_string();
    };
    let end = start + end_rel + "</title>".len();
    let mut out = String::with_capacity(html.len() + title.len());
    out.push_str(&html[..start]);
    out.push_str("<title>");
    out.push_str(&escape_html(title));
    out.push_str("</title>");
    out.push_str(&html[end..]);
    out
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_names_are_filesystem_friendly() {
        assert_eq!(safe_file_name("The Rooftop"), "The_Rooftop");
        assert_eq!(safe_file_name("a/b:c"), "a_b_c");
        assert_eq!(safe_file_name("   "), "Game");
        assert_eq!(safe_file_name("Крыша"), "Крыша");
        assert_eq!(safe_file_name(".."), "Game");
        assert_eq!(safe_file_name("."), "Game");
        assert_eq!(safe_file_name("CON"), "Game");
        assert_eq!(safe_file_name("con.txt"), "Game");
        assert_eq!(safe_file_name("NUL "), "Game");
        assert_eq!(safe_file_name("Game..."), "Game");
    }

    #[test]
    fn html_title_is_replaced_and_escaped() {
        let html = "<head><title>old</title></head>";
        assert_eq!(
            set_html_title(html, "A & B"),
            "<head><title>A &amp; B</title></head>"
        );
        assert_eq!(set_html_title("<head></head>", "X"), "<head></head>");
    }

    #[test]
    fn plist_string_values_are_replaced() {
        let plist = "<plist><dict>\
            <key>CFBundleExecutable</key><string>vn-player</string>\
            <key>CFBundleName</key><string>VN-Maker Game</string>\
            </dict></plist>";
        let out = set_plist_string(plist, "CFBundleExecutable", "My Game");
        assert!(out.contains("<key>CFBundleExecutable</key><string>My Game</string>"));
        let out = set_plist_string(&out, "CFBundleName", "A & B");
        assert!(out.contains("<key>CFBundleName</key><string>A &amp; B</string>"));
        assert_eq!(set_plist_string(plist, "Missing", "x"), plist);
    }

    #[test]
    fn target_parsing() {
        assert_eq!(ExportTarget::parse("linux"), Some(ExportTarget::Linux));
        assert_eq!(ExportTarget::parse("win"), Some(ExportTarget::Windows));
        assert_eq!(ExportTarget::parse("wasm"), Some(ExportTarget::Web));
        assert_eq!(ExportTarget::parse("mac"), Some(ExportTarget::Macos));
        assert_eq!(ExportTarget::parse("beos"), None);
    }
}
