//! Pure host-side helpers for `.vnstyle.json` save/import commands.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use vn_core::error::FormatError;
use vn_core::style::{StylePreset, MAX_STYLE_BYTES};
use vn_core::validate::{AssetIndex, Issue};
use vn_core::{AppError, FixTarget};

pub const MAX_STYLE_IMPORT_BYTES: usize = 1024 * 1024;
pub const STYLE_FILE_FILTER: &[&str] = &["vnstyle.json"];
pub const STYLE_CANCELLED: &str = "cancelled";

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StyleHostError {
    TooLarge(String),
    Parse(String),
    ForbiddenKey(String),
    Exists(String),
    Io(String),
}

impl StyleHostError {
    pub fn to_app_error(&self) -> AppError {
        let raw = self.message().to_string();
        let code = match self {
            StyleHostError::TooLarge(_) => "style.too_large",
            StyleHostError::Parse(_) => "style.parse",
            StyleHostError::ForbiddenKey(_) => "style.forbidden_key",
            StyleHostError::Exists(_) => "style.exists",
            StyleHostError::Io(_) => "style.io",
        };
        AppError::new(code, raw.clone())
            .with_target(FixTarget::none("global"))
            .with_details(raw)
    }
}

impl StyleHostError {
    pub fn code(&self) -> &'static str {
        match self {
            StyleHostError::TooLarge(_) => "too_large",
            StyleHostError::Parse(_) => "parse",
            StyleHostError::ForbiddenKey(_) => "forbidden_key",
            StyleHostError::Exists(_) => "exists",
            StyleHostError::Io(_) => "io",
        }
    }

    pub fn message(&self) -> &str {
        match self {
            StyleHostError::TooLarge(message)
            | StyleHostError::Parse(message)
            | StyleHostError::ForbiddenKey(message)
            | StyleHostError::Exists(message)
            | StyleHostError::Io(message) => message,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StyleImportResult {
    pub preset: StylePreset,
    pub issues: Vec<Issue>,
}

pub fn classify_format_error(error: FormatError) -> StyleHostError {
    let message = error.to_string();
    match error {
        FormatError::StyleTooLarge { .. } => StyleHostError::TooLarge(message),
        FormatError::StyleForbiddenKey { .. } => StyleHostError::ForbiddenKey(message),
        FormatError::Parse { .. } => StyleHostError::Parse(message),
        _ => StyleHostError::Parse(message),
    }
}

/// Validate `style_json` (a full StylePreset document: metadata plus `theme`)
/// and return canonical text.
pub fn prepare_style_save(style_json: &str) -> Result<String, StyleHostError> {
    if style_json.len() > MAX_STYLE_IMPORT_BYTES {
        return Err(StyleHostError::TooLarge(format!(
            "Style file is larger than {} KiB.",
            MAX_STYLE_IMPORT_BYTES / 1024
        )));
    }
    let preset = StylePreset::from_json(style_json).map_err(classify_format_error)?;
    preset.to_json().map_err(classify_format_error)
}

/// Parse/validate a style text and validate it against project assets.
pub fn import_style_text(
    text: &str,
    assets: &AssetIndex,
) -> Result<StyleImportResult, StyleHostError> {
    if text.len() > MAX_STYLE_IMPORT_BYTES {
        return Err(StyleHostError::TooLarge(format!(
            "Style file is larger than {} KiB.",
            MAX_STYLE_IMPORT_BYTES / 1024
        )));
    }
    let preset = StylePreset::from_json(text).map_err(classify_format_error)?;
    let applied =
        vn_core::style::validate_style_preset(&preset, assets).map_err(classify_format_error)?;
    Ok(StyleImportResult {
        preset,
        issues: applied.issues,
    })
}

/// Read at most `MAX_STYLE_IMPORT_BYTES` from disk and validate the style.
pub fn read_style_file(
    path: &Path,
    assets: &AssetIndex,
) -> Result<StyleImportResult, StyleHostError> {
    let file = std::fs::File::open(path)
        .map_err(|error| StyleHostError::Io(format!("Cannot open style file: {error}")))?;
    if let Ok(metadata) = file.metadata() {
        if metadata.len() > MAX_STYLE_IMPORT_BYTES as u64 {
            return Err(StyleHostError::TooLarge(format!(
                "Style file is larger than {} KiB.",
                MAX_STYLE_IMPORT_BYTES / 1024
            )));
        }
    }
    let mut bytes = Vec::new();
    file.take((MAX_STYLE_IMPORT_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| StyleHostError::Io(format!("Cannot read style file: {error}")))?;
    if bytes.len() > MAX_STYLE_IMPORT_BYTES {
        return Err(StyleHostError::TooLarge(format!(
            "Style file is larger than {} KiB.",
            MAX_STYLE_IMPORT_BYTES / 1024
        )));
    }
    if bytes.len() > MAX_STYLE_BYTES {
        return Err(StyleHostError::TooLarge(format!(
            "Style file is larger than {} KiB.",
            MAX_STYLE_BYTES / 1024
        )));
    }
    let text = String::from_utf8(bytes)
        .map_err(|_| StyleHostError::Parse("Style file is not valid UTF-8.".into()))?;
    import_style_text(&text, assets)
}

/// Append `.vnstyle.json` when the chosen save path lacks it.
pub fn ensure_style_extension(path: PathBuf) -> PathBuf {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return path;
    };
    if name.to_ascii_lowercase().ends_with(".vnstyle.json") {
        return path;
    }
    let next_name = if let Some(stem) = name.strip_suffix(".json") {
        format!("{stem}.vnstyle.json")
    } else {
        format!("{name}.vnstyle.json")
    };
    path.with_file_name(next_name)
}

/// Write canonical style JSON atomically beside the chosen path. When the
/// dialog path lacked `.vnstyle.json` and the appended target already exists,
/// refuse instead of silently overwriting a file the dialog did not confirm.
pub fn write_style_file(path: &Path, canonical: &str) -> Result<PathBuf, StyleHostError> {
    let confirmed_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.to_ascii_lowercase().ends_with(".vnstyle.json"));
    let path = ensure_style_extension(path.to_path_buf());
    if !confirmed_name && path.exists() {
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("style.vnstyle.json");
        return Err(StyleHostError::Exists(format!(
            "A style file named `{name}` already exists."
        )));
    }
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("style.vnstyle.json");
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let temp = parent.join(format!(".{name}.tmp-{}-{nanos}", std::process::id()));
    let result = (|| -> Result<(), StyleHostError> {
        let mut file = std::fs::File::create(&temp)
            .map_err(|error| StyleHostError::Io(format!("Cannot write style file: {error}")))?;
        file.write_all(canonical.as_bytes())
            .map_err(|error| StyleHostError::Io(format!("Cannot write style file: {error}")))?;
        file.sync_all()
            .map_err(|error| StyleHostError::Io(format!("Cannot write style file: {error}")))?;
        std::fs::rename(&temp, &path)
            .map_err(|error| StyleHostError::Io(format!("Cannot save style file: {error}")))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result.map(|()| path)
}

/// "My styles" live in the editor's own data folder, not in a project: one
/// normal `.vnstyle.json` file per style.
pub const MY_STYLES_DIR: &str = "styles";

/// A stored style as the gallery shows it: the style, or why it can't be used.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StoredStyle {
    pub file: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preset: Option<StylePreset>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub issues: Vec<Issue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<StoredStyleError>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct StoredStyleError {
    pub code: String,
    pub message: String,
}

/// The file a style is stored in: `<id>.vnstyle.json`. Only plain ids make a
/// file name, so a style can never point outside the folder.
pub fn stored_style_file(id: &str) -> Result<String, StyleHostError> {
    let plain = !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-');
    if !plain {
        return Err(StyleHostError::Parse(format!(
            "Style id `{id}` can't be used as a file name."
        )));
    }
    Ok(format!("{id}.vnstyle.json"))
}

fn is_stored_style_name(name: &str) -> bool {
    name.strip_suffix(".vnstyle.json")
        .is_some_and(|id| stored_style_file(id).is_ok())
}

/// Every stored style, by file name. Each goes through the import path
/// (migration, refusal of a newer version); a broken file becomes an error
/// entry and doesn't hide the others.
pub fn list_stored_styles(dir: &Path, assets: &AssetIndex) -> Vec<StoredStyle> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| is_stored_style_name(name))
        .collect();
    names.sort();
    names
        .into_iter()
        .map(|file| match read_style_file(&dir.join(&file), assets) {
            Ok(result) => StoredStyle {
                file,
                preset: Some(result.preset),
                issues: result.issues,
                error: None,
            },
            Err(error) => StoredStyle {
                file,
                preset: None,
                issues: Vec::new(),
                error: Some(StoredStyleError {
                    code: error.to_app_error().code,
                    message: error.message().to_string(),
                }),
            },
        })
        .collect()
}

/// Validate and store a style; a style with the same id is replaced.
pub fn store_style(dir: &Path, style_json: &str) -> Result<String, StyleHostError> {
    let canonical = prepare_style_save(style_json)?;
    let preset = StylePreset::from_json(&canonical).map_err(classify_format_error)?;
    let file = stored_style_file(&preset.id)?;
    std::fs::create_dir_all(dir)
        .map_err(|error| StyleHostError::Io(format!("Cannot create the styles folder: {error}")))?;
    write_style_file(&dir.join(&file), &canonical)?;
    Ok(file)
}

/// Remove a stored style. A file that is already gone is not an error.
pub fn remove_stored_style(dir: &Path, file: &str) -> Result<(), StyleHostError> {
    if !is_stored_style_name(file) {
        return Err(StyleHostError::Io(format!(
            "`{file}` is not a stored style."
        )));
    }
    match std::fs::remove_file(dir.join(file)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(StyleHostError::Io(format!(
            "Cannot delete the style: {error}"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::validate::{IssueKind, Severity};

    #[test]
    fn stored_styles_survive_and_broken_ones_do_not_hide_the_rest() {
        let dir = temp_dir("stored");
        let assets = AssetIndex::from_paths(std::iter::empty::<&str>());
        assert!(list_stored_styles(&dir.join("missing"), &assets).is_empty());

        let file = store_style(
            &dir,
            &valid_style(r##"{"dialogue":{"box":{"color":"#112233"}}}"##),
        )
        .unwrap();
        assert_eq!(file, "my_style.vnstyle.json");
        // Same id again replaces the file instead of failing.
        store_style(
            &dir,
            &valid_style(r##"{"dialogue":{"box":{"color":"#445566"}}}"##),
        )
        .unwrap();
        // A broken file and a style from a newer editor sit beside it.
        std::fs::write(dir.join("broken.vnstyle.json"), "{").unwrap();
        std::fs::write(
            dir.join("future.vnstyle.json"),
            r#"{"style_version":1,"theme_version":999,"id":"future","name":"Future","license":"MIT","theme":{}}"#,
        )
        .unwrap();
        std::fs::write(dir.join("notes.txt"), "not a style").unwrap();

        let listed = list_stored_styles(&dir, &assets);
        let files: Vec<&str> = listed.iter().map(|style| style.file.as_str()).collect();
        assert_eq!(
            files,
            [
                "broken.vnstyle.json",
                "future.vnstyle.json",
                "my_style.vnstyle.json"
            ]
        );
        assert_eq!(listed[0].error.as_ref().unwrap().code, "style.parse");
        assert!(listed[0].preset.is_none());
        let future = listed[1].error.as_ref().unwrap();
        assert!(
            future.message.contains("newer"),
            "a newer style is refused with the plain message: {}",
            future.message
        );
        let mine = listed[2].preset.as_ref().unwrap();
        assert_eq!(mine.id, "my_style");
        assert!(mine.to_json().unwrap().contains("#445566"));
        assert_eq!(mine.theme_version, Some(vn_core::theme::THEME_VERSION));

        remove_stored_style(&dir, "my_style.vnstyle.json").unwrap();
        remove_stored_style(&dir, "my_style.vnstyle.json").unwrap();
        assert!(!dir.join("my_style.vnstyle.json").exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn stored_style_names_stay_inside_the_folder() {
        assert_eq!(
            stored_style_file("night_2").unwrap(),
            "night_2.vnstyle.json"
        );
        for id in ["", "../x", "a/b", "A", "a.b", "a\\b"] {
            assert!(stored_style_file(id).is_err(), "{id:?} must be refused");
        }
        let dir = temp_dir("names");
        std::fs::write(dir.join("keep.txt"), "x").unwrap();
        assert!(remove_stored_style(&dir, "../keep.txt").is_err());
        assert!(remove_stored_style(&dir, "keep.txt").is_err());
        assert!(dir.join("keep.txt").exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    fn valid_style(theme: &str) -> String {
        format!(
            r#"{{"style_version":1,"id":"my_style","name":"My Style","license":"MIT","theme":{theme}}}"#
        )
    }

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "vn-style-host-{name}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn save_validates_and_writes_canonical_json() {
        let input = valid_style(r##"{"dialogue":{"box":{"color":"#112233"}}}"##);
        let canonical = prepare_style_save(&input).unwrap();
        assert!(canonical.ends_with('\n'));
        assert!(canonical.starts_with("{\n  \"style_version\": 1,"));
        assert!(canonical.contains("\"color\": \"#112233\""));
        let parsed = StylePreset::from_json(&canonical).unwrap();
        assert_eq!(parsed.id, "my_style");
        assert_eq!(parsed.theme_version, Some(vn_core::theme::THEME_VERSION));

        let dir = temp_dir("canonical");
        let chosen = dir.join("chosen");
        let written = write_style_file(&chosen, &canonical).unwrap();
        assert_eq!(written.file_name().unwrap(), "chosen.vnstyle.json");
        assert_eq!(std::fs::read_to_string(&written).unwrap(), canonical);
        let leftovers: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn appended_style_name_never_silently_overwrites() {
        let canonical = prepare_style_save(&valid_style("{}")).unwrap();
        let dir = temp_dir("no-overwrite");
        let existing = dir.join("night.vnstyle.json");
        std::fs::write(&existing, "keep me").unwrap();

        let error = write_style_file(&dir.join("night"), &canonical).unwrap_err();
        assert_eq!(error.code(), "exists");
        assert!(error.message().contains("night.vnstyle.json"));
        assert_eq!(std::fs::read_to_string(&existing).unwrap(), "keep me");

        let error = write_style_file(&dir.join("night.json"), &canonical).unwrap_err();
        assert_eq!(error.code(), "exists");
        assert_eq!(std::fs::read_to_string(&existing).unwrap(), "keep me");

        // A path with the extension was confirmed by the native save dialog.
        let written = write_style_file(&existing, &canonical).unwrap();
        assert_eq!(written, existing);
        assert_eq!(std::fs::read_to_string(&existing).unwrap(), canonical);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn error_kinds_map_by_variant_not_message_text() {
        let too_large = FormatError::StyleTooLarge {
            bytes: 10,
            max_bytes: 5,
        };
        assert_eq!(classify_format_error(too_large).code(), "too_large");
        let forbidden = FormatError::StyleForbiddenKey {
            key: "screen.base_width".into(),
        };
        assert_eq!(classify_format_error(forbidden).code(), "forbidden_key");
        let parse = FormatError::Parse {
            path: "style.vnstyle.json".into(),
            message: "style file is larger than 0 KiB and mentions not a look field".into(),
        };
        assert_eq!(classify_format_error(parse).code(), "parse");
    }

    #[test]
    fn style_extension_is_normalized() {
        assert_eq!(
            ensure_style_extension(PathBuf::from("/x/night"))
                .file_name()
                .unwrap(),
            "night.vnstyle.json"
        );
        assert_eq!(
            ensure_style_extension(PathBuf::from("/x/night.json"))
                .file_name()
                .unwrap(),
            "night.vnstyle.json"
        );
        assert_eq!(
            ensure_style_extension(PathBuf::from("/x/night.vnstyle.json"))
                .file_name()
                .unwrap(),
            "night.vnstyle.json"
        );
    }

    #[test]
    fn oversize_and_invalid_styles_get_plain_error_codes() {
        let too_big = format!(
            "{}{}",
            valid_style("{}"),
            " ".repeat(MAX_STYLE_IMPORT_BYTES + 1)
        );
        let error = prepare_style_save(&too_big).unwrap_err();
        assert_eq!(error.code(), "too_large");

        let over_core = format!("{}{}", valid_style("{}"), " ".repeat(MAX_STYLE_BYTES + 1));
        let error = prepare_style_save(&over_core).unwrap_err();
        assert_eq!(error.code(), "too_large");

        let parse = prepare_style_save("{not json").unwrap_err();
        assert_eq!(parse.code(), "parse");

        let forbidden =
            prepare_style_save(&valid_style(r##"{"screen":{"base_width":1920}}"##)).unwrap_err();
        assert_eq!(forbidden.code(), "forbidden_key");
        assert!(forbidden.message().contains("not a look field"));

        let theme_version = prepare_style_save(&valid_style(r#"{"theme_version":3}"#)).unwrap_err();
        assert_eq!(theme_version.code(), "forbidden_key");
    }

    #[test]
    fn import_reports_missing_assets_as_issues() {
        let style = valid_style(r##"{"dialogue":{"box":{"image":"assets/images/missing.png"}}}"##);
        let result =
            import_style_text(&style, &AssetIndex::from_paths(std::iter::empty::<&str>())).unwrap();
        let missing = result
            .issues
            .iter()
            .find(|issue| issue.kind == IssueKind::ThemeMissingAsset)
            .expect("missing asset issue");
        assert_eq!(missing.severity, Severity::Error);
        assert_eq!(missing.field, "dialogue.box.image");
        assert_eq!(
            missing.params.get("asset").map(String::as_str),
            Some("assets/images/missing.png")
        );
        let no_issue = import_style_text(
            &valid_style(r##"{"dialogue":{"box":{"color":"#112233"}}}"##),
            &AssetIndex::from_paths(std::iter::empty::<&str>()),
        )
        .unwrap();
        assert!(no_issue.issues.is_empty());
    }

    #[test]
    fn file_import_enforces_read_size_cap_and_reports_forbidden_keys() {
        let dir = temp_dir("file");
        let big = dir.join("big.vnstyle.json");
        std::fs::write(&big, " ".repeat(MAX_STYLE_IMPORT_BYTES + 1)).unwrap();
        let error =
            read_style_file(&big, &AssetIndex::from_paths(std::iter::empty::<&str>())).unwrap_err();
        assert_eq!(error.code(), "too_large");

        let forbidden = dir.join("forbidden.vnstyle.json");
        std::fs::write(
            &forbidden,
            valid_style(r#"{"strings":{"menu":{"new_game":"Start"}}}"#),
        )
        .unwrap();
        let error = read_style_file(
            &forbidden,
            &AssetIndex::from_paths(std::iter::empty::<&str>()),
        )
        .unwrap_err();
        assert_eq!(error.code(), "forbidden_key");

        let ok = dir.join("ok.vnstyle.json");
        std::fs::write(
            &ok,
            valid_style(r##"{"dialogue":{"box":{"color":"#112233"}}}"##),
        )
        .unwrap();
        let result =
            read_style_file(&ok, &AssetIndex::from_paths(std::iter::empty::<&str>())).unwrap();
        assert_eq!(result.preset.id, "my_style");
        assert!(result.issues.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }
    #[test]
    fn style_host_errors_map_to_style_codes() {
        let cases = [
            (StyleHostError::TooLarge("big".into()), "style.too_large"),
            (StyleHostError::Parse("bad".into()), "style.parse"),
            (
                StyleHostError::ForbiddenKey("key".into()),
                "style.forbidden_key",
            ),
            (StyleHostError::Exists("name".into()), "style.exists"),
            (StyleHostError::Io("disk".into()), "style.io"),
        ];
        for (error, code) in cases {
            let app = error.to_app_error();
            assert_eq!(app.code, code);
            assert!(matches!(
                app.target.as_deref(),
                Some(FixTarget::None { .. })
            ));
            assert!(!app.details.unwrap_or_default().is_empty());
        }
    }
}
