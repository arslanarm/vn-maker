// Versions the player runtime declares support for.
//
// Kept in a tiny file so the exporter/templates can read the same constant
// without depending on the player runtime crate.

/// Highest `animations.json` version this player can load.
/// Raised to 1 by #fcguyy2e together with the animation loader.
pub const SUPPORTED_ANIMATIONS_VERSION: u32 = 1;
