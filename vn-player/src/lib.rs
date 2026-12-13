//! VN-Maker game runtime.
//!
//! The player loads a packed `game.vnb` bundle (see `vn_core::bundle`) and drives
//! a [`vn_core::Story`], drawing the events it produces. It never interprets the
//! project format itself.
//!
//! * [`headless`] runs a story with no window (tests, CI, `--headless`).
//! * `runtime` (cargo feature `runtime`) is the macroquad player for native and
//!   wasm32.

pub mod headless;
pub mod storage;

pub mod audio;
#[cfg(not(target_arch = "wasm32"))]
mod audio_probe;
pub mod layout;

#[cfg(feature = "runtime")]
pub mod runtime;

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
