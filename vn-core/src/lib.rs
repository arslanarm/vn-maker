//! Project format, validation and story state machine for VN-Maker.
//!
//! Pure Rust: no file system, network or UI dependencies. Crates that need I/O
//! (the player, the exporter, the editor) depend on this crate and do the I/O
//! themselves.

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
