// Versions the player runtime declares support for.
//
// Kept in a tiny file so the exporter/templates can read the same constant
// without depending on the player runtime crate.

/// Highest `animations.json` version this player can load.
/// Raised to 1 by #fcguyy2e together with the animation loader.
pub const SUPPORTED_ANIMATIONS_VERSION: u32 = 1;

/// Highest `screens.json` version this player can display.
/// Raised to 1 by the runtime task that starts showing screens.
pub const SUPPORTED_SCREENS_VERSION: u32 = 0;

/// Highest hotspots/investigation step version this player can execute.
/// Raised to 1 by #e53us8u3 together with the hotspots state machine.
pub const SUPPORTED_HOTSPOTS_VERSION: u32 = 0;
