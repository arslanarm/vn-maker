//! Project format, validation and story state machine for VN-Maker.
//!
//! Pure Rust: no file system, network or UI dependencies. Crates that need I/O
//! (the player, the exporter, the editor) depend on this crate and do the I/O
//! themselves.
//!
//! Wave 1 provides the on-disk format (see [`Project`] and the wiki page
//! `spec/project-format`): [`Project::from_files`] / [`Project::to_files`] parse
//! and serialise a project as an in-memory map of relative path → text.

pub mod animation;
pub mod audio_length;
pub mod bundle;
pub mod credits;
pub mod error;
pub mod files;
pub mod issues;
pub mod letters;
pub mod migrate;
pub mod model;
pub mod palette;
pub mod rich;
pub mod save;
pub mod screens;
pub mod settings_schema;
pub mod starter;
pub mod story;
pub mod style;
pub mod style_versions;
pub mod theme;
pub mod theme_gates;
pub mod transitions;
pub mod validate;
pub mod visual_elements;

pub use bundle::*;
pub use error::{AppError, FormatError, Result};
pub use files::{from_files, to_files};
pub use issues::*;
pub use model::*;
pub use save::*;
pub use story::*;
pub use validate::*;

/// Crate version, used by smoke checks and the player's `--version` stub.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_version() {
        assert!(!VERSION.is_empty());
    }
}
