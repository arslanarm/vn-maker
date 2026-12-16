//! Player-facing plain messages for exported games. The player has no locale
//! switch yet, so these are English with the same plain-language rules as the
//! editor catalog: what happened, why it matters, and one concrete action —
//! without editor links or internal paths.

pub const GAME_CANNOT_START_MISSING_SCENE: &str =
    "This game can’t start because its start scene is missing. Export it again from VN-Maker after checking the start scene.";
pub const GAME_CANNOT_START_FONTS: &str =
    "This game can’t start because its fonts couldn’t be loaded. Export it again from VN-Maker.";
pub const GAME_CANNOT_START: &str =
    "This game can’t start because its files couldn’t be read. Export it again from VN-Maker.";
pub const GAME_FILES_DAMAGED: &str =
    "This game can’t start because its files are damaged or incomplete. Export it again from VN-Maker.";

pub fn story_stuck() -> &'static str {
    "The story got stuck because a scene loops forever without dialogue or a choice. Fix that scene in VN-Maker and export the game again."
}

pub fn audio_unavailable() -> &'static str {
    "Sound is unavailable on this device, so the game continues without sound. Check the system audio output or decoder if you need sound."
}

/// Pick the fatal start message from the raw runtime failure text.
pub fn start_failure(raw: &str) -> &'static str {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("unknown scene") || lower.contains("missing start scene") {
        GAME_CANNOT_START_MISSING_SCENE
    } else {
        GAME_CANNOT_START
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn player_messages_are_plain_and_have_an_action() {
        for text in [
            GAME_CANNOT_START_MISSING_SCENE,
            GAME_CANNOT_START_FONTS,
            GAME_CANNOT_START,
            GAME_FILES_DAMAGED,
            story_stuck(),
            audio_unavailable(),
        ] {
            assert!(!text.contains("`"), "{text}");
            assert!(!text.contains("assets/"), "{text}");
            assert!(!text.contains("error:"), "{text}");
        }
        assert!(GAME_CANNOT_START_MISSING_SCENE.contains("Export it again from VN-Maker"));
        assert_eq!(
            start_failure("unknown scene `start`"),
            GAME_CANNOT_START_MISSING_SCENE
        );
        assert_eq!(start_failure("boom"), GAME_CANNOT_START);
    }
}
