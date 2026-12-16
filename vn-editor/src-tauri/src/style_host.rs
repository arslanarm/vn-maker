//! Pure host-side helpers for `.vnstyle.json` save/import commands.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use vn_core::error::FormatError;
use vn_core::style::{StylePreset, MAX_STYLE_BYTES};
use vn_core::validate::{AssetIndex, Issue};

pub const MAX_STYLE_IMPORT_BYTES: usize = 1024 * 1024;
pub const STYLE_FILE_FILTER: &[&str] = &["vnstyle.json"];
pub const STYLE_CANCELLED: &str = "cancelled";

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StyleHostError {
    TooLarge(String),
    Parse(String),
    ForbiddenKey(String),
    Io(String),
}

impl StyleHostError {
    pub fn code(&self) -> &'static str {
        match self {
            StyleHostError::TooLarge(_) => "too_large",
            StyleHostError::Parse(_) => "parse",
            StyleHostError::ForbiddenKey(_) => "forbidden_key",
            StyleHostError::Io(_) => "io",
        }
    }

    pub fn message(&self) -> &str {
        match self {
            StyleHostError::TooLarge(message)
            | StyleHostError::Parse(message)
            | StyleHostError::ForbiddenKey(message)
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
    if message.contains("larger than") {
        StyleHostError::TooLarge(message)
    } else if message.contains("not a look field")
        || message.contains("not allowed in a style patch")
    {
        StyleHostError::ForbiddenKey(message)
    } else {
        StyleHostError::Parse(message)
    }
}

/// Validate `patch_json` (a full StylePreset document) and return canonical text.
pub fn prepare_style_save(patch_json: &str) -> Result<String, StyleHostError> {
    if patch_json.len() > MAX_STYLE_IMPORT_BYTES {
        return Err(StyleHostError::TooLarge(format!(
            "Style file is larger than {} KiB.",
            MAX_STYLE_IMPORT_BYTES / 1024
        )));
    }
    let preset = StylePreset::from_json(patch_json).map_err(classify_format_error)?;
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
    if name.ends_with(".vnstyle.json") {
        return path;
    }
    let next_name = if let Some(stem) = name.strip_suffix(".json") {
        format!("{stem}.vnstyle.json")
    } else {
        format!("{name}.vnstyle.json")
    };
    path.with_file_name(next_name)
}

/// Write canonical style JSON atomically beside the chosen path.
pub fn write_style_file(path: &Path, canonical: &str) -> Result<PathBuf, StyleHostError> {
    let path = ensure_style_extension(path.to_path_buf());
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

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::validate::{IssueKind, Severity};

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
}
