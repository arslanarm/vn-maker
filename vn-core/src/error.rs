//! Errors produced by loading and saving the project format.
//!
//! Every variant names the offending relative path so the editor can point the
//! artist at the file (and serde adds the missing/invalid field to the message).

use std::fmt;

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
        }
    }
}

impl std::error::Error for FormatError {}
