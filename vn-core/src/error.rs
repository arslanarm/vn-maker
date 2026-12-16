//! Errors produced by loading and saving the project format.
//!
//! Every variant names the offending relative path so the editor can point the
//! artist at the file (and serde adds the missing/invalid field to the message).

use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::issues::FixTarget;

/// Result alias used across the format module.
pub type Result<T> = std::result::Result<T, FormatError>;

/// A problem reading or writing a project.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FormatError {
    /// No `project.json` among the supplied files.
    MissingProject,
    /// A JSON document did not parse or deserialise.
    Parse { path: String, message: String },
    /// A document could not be serialised (should not happen in practice).
    Serialize { path: String, message: String },
    /// A file sits under `characters/` or `scenes/` but is not `<id>.json`.
    UnexpectedFile { path: String },
    /// `<id>.json` contains a different `id` than its filename.
    IdMismatch {
        path: String,
        expected: String,
        found: String,
    },
    /// An id does not match `[a-z0-9_]+`.
    InvalidId { path: String, id: String },
    /// The project was written by a newer version than this build understands.
    UnsupportedVersion { found: u32, supported: u32 },
    /// A migration step failed.
    Migration { message: String },
    /// A `.vnstyle.json` file exceeds the style format size cap.
    StyleTooLarge { bytes: usize, max_bytes: usize },
    /// A `.vnstyle.json` theme patch contains a path that is not a look field.
    StyleForbiddenKey { key: String },
    /// Reading or writing a project file failed (host filesystem error).
    Io { path: String, message: String },
}

impl fmt::Display for FormatError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            FormatError::MissingProject => write!(f, "missing `project.json`"),
            FormatError::Parse { path, message } => write!(f, "{path}: {message}"),
            FormatError::Serialize { path, message } => write!(f, "{path}: {message}"),
            FormatError::UnexpectedFile { path } => write!(
                f,
                "{path}: expected a file named `<id>.json` in this folder"
            ),
            FormatError::IdMismatch {
                path,
                expected,
                found,
            } => write!(
                f,
                "{path}: file name says id `{expected}` but the content says `{found}`"
            ),
            FormatError::InvalidId { path, id } => {
                write!(f, "{path}: `{id}` is not a valid id ([a-z0-9_]+)")
            }
            FormatError::UnsupportedVersion { found, supported } => write!(
                f,
                "project format version {found} is newer than supported version {supported}"
            ),
            FormatError::Migration { message } => write!(f, "migration failed: {message}"),
            FormatError::StyleTooLarge { bytes, max_bytes } => write!(
                f,
                "style file is larger than {} KiB (got {bytes} bytes)",
                max_bytes / 1024
            ),
            FormatError::StyleForbiddenKey { key } => {
                write!(f, "`{key}` is not a look field allowed in a style patch")
            }
            FormatError::Io { path, message } => write!(f, "{path}: {message}"),
        }
    }
}

impl std::error::Error for FormatError {}

/// Structured host/editor error: stable dot code, optional params, where-to-fix
/// target and raw technical details for the fold/logs. `message` stays the raw
/// backend fallback; localized UI text comes from the editor catalog.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppError {
    pub code: String,
    pub message: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<Box<FixTarget>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

impl AppError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        AppError {
            code: code.into(),
            message: message.into(),
            params: BTreeMap::new(),
            target: None,
            details: None,
        }
    }

    pub fn with_param(mut self, key: impl Into<String>, value: impl Into<String>) -> Self {
        self.params.insert(key.into(), value.into());
        self
    }

    pub fn with_target(mut self, target: FixTarget) -> Self {
        self.target = Some(Box::new(target));
        self
    }

    pub fn with_details(mut self, details: impl Into<String>) -> Self {
        self.details = Some(details.into());
        self
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.details {
            Some(details) if !details.is_empty() => write!(formatter, "{details}"),
            _ => write!(formatter, "{}", self.message),
        }
    }
}

impl FormatError {
    /// Convert a project-format failure to the shared structured host error.
    pub fn to_app_error(&self) -> AppError {
        let raw = self.to_string();
        let none = || FixTarget::None {
            reason: "global".to_string(),
        };
        match self {
            FormatError::MissingProject => {
                AppError::new("format.missing_project", &raw).with_target(FixTarget::ProjectFolder)
            }
            FormatError::Parse { .. } => AppError::new("format.parse", &raw)
                .with_target(FixTarget::ProjectFolder)
                .with_details(&raw),
            FormatError::Serialize { .. } => AppError::new("format.serialize", &raw)
                .with_target(FixTarget::ProjectFolder)
                .with_details(&raw),
            FormatError::UnexpectedFile { .. } => AppError::new("format.unexpected_file", &raw)
                .with_target(FixTarget::ProjectFolder)
                .with_details(&raw),
            FormatError::IdMismatch {
                expected, found, ..
            } => AppError::new("format.id_mismatch", &raw)
                .with_param("expected", expected)
                .with_param("found", found)
                .with_target(FixTarget::ProjectFolder)
                .with_details(&raw),
            FormatError::InvalidId { id, .. } => AppError::new("format.invalid_id", &raw)
                .with_param("id", id)
                .with_target(FixTarget::ProjectFolder)
                .with_details(&raw),
            FormatError::UnsupportedVersion { found, supported } => {
                AppError::new("format.unsupported_version", &raw)
                    .with_param("found", found.to_string())
                    .with_param("supported", supported.to_string())
                    .with_target(FixTarget::ProjectFolder)
                    .with_details(&raw)
            }
            FormatError::Migration { .. } => AppError::new("format.migration", &raw)
                .with_target(FixTarget::ProjectFolder)
                .with_details(&raw),
            FormatError::StyleTooLarge { .. } => {
                AppError::new("style.too_large", &raw).with_target(none())
            }
            FormatError::StyleForbiddenKey { .. } => {
                AppError::new("style.forbidden_key", &raw).with_target(none())
            }
            FormatError::Io { path, .. } => AppError::new("io.open", &raw)
                .with_param("path", path)
                .with_target(FixTarget::ProjectFolder)
                .with_details(&raw),
        }
    }
}
