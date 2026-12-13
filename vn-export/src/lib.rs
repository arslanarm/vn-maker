//! VN-Maker export: bundle packing and per-target player templates.
//!
//! Stub for wave 1. Real packing (project + assets → bundle, bundle + prebuilt
//! player → Linux/Windows/macOS/web build) lands in wave 4.

/// Crate version.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_version() {
        assert!(!VERSION.is_empty());
    }
}
