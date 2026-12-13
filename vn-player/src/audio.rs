//! Audio path classification shared by the player and the headless runner.
//!
//! The actual decoders differ per platform: native macroquad (audrey) plays
//! OGG Vorbis and WAV only; the web browser also decodes MP3. The exporter
//! converts MP3 to OGG (see `decisions`), so a shipped game must not rely on it.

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
}
