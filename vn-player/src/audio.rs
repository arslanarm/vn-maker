//! Audio path classification shared by the player and the headless runner.
//!
//! The actual decoders differ per platform: native macroquad (audrey) plays
//! OGG Vorbis and WAV only; the web browser also decodes MP3. The exporter
//! converts MP3 to OGG (see `decisions`), so a shipped game must not rely on it.

/// Effective gain for a bus: `mute_all` overrides everything, otherwise
/// master × bus, clamped to 0..=1.
pub fn effective_volume(master: f32, bus: f32, mute_all: bool) -> f32 {
    if mute_all {
        0.0
    } else {
        (master.clamp(0.0, 1.0) * bus.clamp(0.0, 1.0)).clamp(0.0, 1.0)
    }
}

/// Recognised audio file extension, lowercased.
pub fn extension(path: &str) -> Option<String> {
    let (_, extension) = path.rsplit_once('.')?;
    let extension = extension.to_ascii_lowercase();
    matches!(
        extension.as_str(),
        "ogg" | "oga" | "wav" | "wave" | "mp3" | "flac" | "m4a" | "aac"
    )
    .then_some(extension)
}

/// Whether the platform's decoder can play this path's format.
// On the web mp3 is `true` too, and clippy would fold the match into `matches!`.
#[allow(clippy::match_like_matches_macro)]
pub fn is_supported(path: &str) -> bool {
    match extension(path).as_deref() {
        Some("ogg") | Some("oga") | Some("wav") | Some("wave") => true,
        Some("mp3") => cfg!(target_arch = "wasm32"),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_audio_extensions() {
        assert_eq!(extension("assets/audio/theme.OGG").as_deref(), Some("ogg"));
        assert_eq!(extension("a.wav").as_deref(), Some("wav"));
        assert_eq!(extension("a.mp3").as_deref(), Some("mp3"));
        assert_eq!(extension("a.png"), None);
        assert_eq!(extension("no_extension"), None);
    }

    #[test]
    fn effective_volume_multiplies_master_and_bus_and_mutes_all() {
        assert!((effective_volume(0.5, 0.8, false) - 0.4).abs() < 1e-6);
        assert_eq!(effective_volume(0.5, 0.8, true), 0.0);
        assert_eq!(effective_volume(1.0, 0.0, false), 0.0);
        assert_eq!(effective_volume(2.0, 2.0, false), 1.0);
        assert_eq!(effective_volume(-1.0, 0.5, false), 0.0);
    }
}
