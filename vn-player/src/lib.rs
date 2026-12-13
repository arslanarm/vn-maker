//! VN-Maker game runtime.
//!
//! Stub for wave 1: the macroquad-based player lands after the spike
//! (`reports/macroquad-spike`). The runtime drives [`vn_core::Story`] and
//! draws its events.

/// Crate version, re-exported from `vn-core` for a stable player version.
pub const VERSION: &str = vn_core::VERSION;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shares_core_version() {
        assert_eq!(VERSION, vn_core::VERSION);
    }
}
