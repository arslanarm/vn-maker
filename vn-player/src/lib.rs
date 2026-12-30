//! VN-Maker game runtime.
//!
//! The player loads a packed `game.vnb` bundle (see `vn_core::bundle`) and drives
//! a [`vn_core::Story`], drawing the events it produces. It never interprets the
//! project format itself.
//!
//! * [`headless`] runs a story with no window (tests, CI, `--headless`).
//! * `runtime` (cargo feature `runtime`) is the macroquad player for native and
//!   wasm32.

mod supported_versions;
pub use supported_versions::{
    SUPPORTED_ACHIEVEMENTS_VERSION, SUPPORTED_ANIMATIONS_VERSION,
    SUPPORTED_CAPTION_STYLING_VERSION, SUPPORTED_CHARACTER_PLACEMENT_VERSION,
    SUPPORTED_DRAWN_DETAILS_VERSION, SUPPORTED_HOTSPOTS_VERSION, SUPPORTED_PLACEMENT_VERSION,
    SUPPORTED_PLAYER_FONTS_VERSION, SUPPORTED_SCREENS_VERSION,
};

/// Plain text for the interim player before rich-text layout lands (#hpptk6y2):
/// strips rich tags and unescapes `{{` so v6 sources display as intended.
pub fn display_text(text: &str) -> String {
    vn_core::rich::plain_text(text)
}

pub mod choice_focus;
pub mod choice_stack;
pub mod control_sounds;
pub mod credits_scroll;
pub mod headless;
pub mod ingame;
pub mod jukebox;
#[cfg(feature = "runtime")]
pub mod options;
pub mod player_text;
pub mod preview;
pub mod preview_states;
pub mod storage;
pub mod toast;

#[cfg(feature = "runtime")]
mod animation;
pub mod audio;
pub mod backlog;
pub mod blur;
pub mod effects;
pub mod element_transitions;
pub mod fullscreen;
#[cfg(feature = "runtime")]
pub mod hotspots;
pub mod inserts;
#[cfg(feature = "runtime")]
pub mod italic;
pub mod player_transitions;
pub mod rich_layout;
pub mod screenshot;
#[cfg(feature = "runtime")]
pub mod slot_list;
#[cfg(feature = "runtime")]
pub mod talk;
#[cfg(feature = "runtime")]
pub mod thumbnail;
#[cfg(feature = "runtime")]
pub mod title_stack;
#[cfg(feature = "runtime")]
pub mod ui_blocks;

#[cfg(not(target_arch = "wasm32"))]
mod audio_probe;
#[cfg(feature = "runtime")]
mod camera;
pub mod layout;
#[cfg(feature = "runtime")]
mod nineslice;

#[cfg(feature = "runtime")]
mod premult;
#[cfg(feature = "runtime")]
pub mod runtime;
#[cfg(feature = "runtime")]
pub mod sprite_bounds;
#[cfg(feature = "runtime")]
pub mod stage;
#[cfg(feature = "runtime")]
pub mod visual_query;

/// Crate version, re-exported from `vn-core` for a stable player version.
pub const VERSION: &str = vn_core::VERSION;

/// Title to show in the desktop window: the bundle manifest's `project_title`,
/// or `"VN-Maker"` when the bundle is missing/broken or the title is empty.
///
/// Reads only `manifest.json` (no full bundle open) so the native window can be
/// created with the right title. A theme's `screen.window_title` can override
/// this later (see `spec/theme`).
/// Native window title for an opened bundle: theme `screen.window_title`,
/// then the project title, then the manifest title, then `"VN-Maker"`.
pub fn window_title(bundle: &vn_core::bundle::Bundle) -> String {
    if let Some(title) = bundle
        .theme()
        .and_then(|theme| theme.screen.window_title.as_deref())
        .map(str::trim)
        .filter(|title| !title.is_empty())
    {
        return title.to_string();
    }
    let project_title = bundle.project().meta.title.trim();
    if !project_title.is_empty() {
        return project_title.to_string();
    }
    let manifest_title = bundle.manifest().project_title.trim();
    if !manifest_title.is_empty() {
        return manifest_title.to_string();
    }
    "VN-Maker".to_string()
}

pub fn window_title_from_bundle(bundle_bytes: &[u8]) -> String {
    if let Ok(bundle) = vn_core::bundle::Bundle::open(bundle_bytes) {
        return window_title(&bundle);
    }
    vn_core::bundle::read_manifest(bundle_bytes)
        .ok()
        .map(|manifest| manifest.project_title)
        .filter(|title| !title.trim().is_empty())
        .unwrap_or_else(|| "VN-Maker".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shares_core_version() {
        assert_eq!(VERSION, vn_core::VERSION);
    }

    fn tiny_bundle(title: &str) -> Vec<u8> {
        let mut files = std::collections::BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            format!(r#"{{"format_version":1,"title":{title:?},"start_scene":"s"}}"#).into_bytes(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#
                .to_vec(),
        );
        vn_core::bundle::pack(&files).unwrap()
    }

    #[test]
    fn window_title_comes_from_the_manifest() {
        assert_eq!(window_title_from_bundle(&tiny_bundle("Крыша")), "Крыша");
    }

    #[test]
    fn window_title_prefers_the_theme_override() {
        let mut files = std::collections::BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            br#"{"format_version":1,"title":"Project","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#
                .to_vec(),
        );
        files.insert(
            "theme.json".to_string(),
            br#"{"theme_version":1,"screen":{"window_title":"Themed Window"}}"#.to_vec(),
        );
        let bundle = vn_core::bundle::pack(&files).unwrap();
        assert_eq!(window_title_from_bundle(&bundle), "Themed Window");
    }

    #[test]
    fn window_title_falls_back_for_missing_broken_or_empty_titles() {
        assert_eq!(window_title_from_bundle(b"not a zip"), "VN-Maker");
        assert_eq!(window_title_from_bundle(&[]), "VN-Maker");
        assert_eq!(window_title_from_bundle(&tiny_bundle("")), "VN-Maker");
        assert_eq!(window_title_from_bundle(&tiny_bundle("   ")), "VN-Maker");
    }
}
