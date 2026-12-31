// Versions the player runtime declares support for.
//
// Kept in a tiny file so the exporter/templates can read the same constant
// without depending on the player runtime crate.

/// Highest `animations.json` version this player can load.
/// Raised to 1 by #fcguyy2e together with the animation loader.
pub const SUPPORTED_ANIMATIONS_VERSION: u32 = 1;

/// Highest `screens.json` version this player can display.
/// Raised to 1 together with the Jukebox (splash/help/credits/extras/jukebox/
/// achievements are all implemented).
pub const SUPPORTED_SCREENS_VERSION: u32 = 1;

/// Narrow per-feature gate for achievements (part of screens v1).
pub const SUPPORTED_ACHIEVEMENTS_VERSION: u32 = 1;

/// Narrow per-feature gate for theme `fonts.player_choices` with custom fonts.
pub const SUPPORTED_PLAYER_FONTS_VERSION: u32 = 1;

/// Highest hotspots/investigation step version this player can execute.
/// Raised to 1 together with the hotspots screen.
pub const SUPPORTED_HOTSPOTS_VERSION: u32 = 1;

/// Narrow gate for theme placement (`positioning` + `toasts` style).
pub const SUPPORTED_PLACEMENT_VERSION: u32 = 1;

/// Narrow gate for caption typography (outline, shadow, align, letter/line
/// spacing).
pub const SUPPORTED_CAPTION_STYLING_VERSION: u32 = 1;

/// Narrow gate for drawn details (achievement thumbnail frame, switch knob
/// pictures, Settings slider fill/hover/drag art).
pub const SUPPORTED_DRAWN_DETAILS_VERSION: u32 = 1;

/// Narrow gate for hotspot tooltip wrapping/font/line spacing, progress
/// background/opacity/font and outline opacity.
#[allow(dead_code)]
pub const SUPPORTED_HOTSPOT_STYLING_VERSION: u32 = 1;

/// Narrow gate for credits heading/body line spacing.
#[allow(dead_code)]
pub const SUPPORTED_CREDITS_STYLING_VERSION: u32 = 1;

/// Narrow gate for credits that move by themselves
/// (`extras.credits.auto_scroll`).
#[allow(dead_code)]
pub const SUPPORTED_CREDITS_AUTOSCROLL_VERSION: u32 = 1;

/// Narrow gate for the title screen's divider line set from the theme
/// (`title.divider`: shown/hidden on purpose, colour, thickness, position).
#[allow(dead_code)]
pub const SUPPORTED_TITLE_DIVIDER_VERSION: u32 = 1;

/// Narrow gate for the asset authors page the bundle carries in
/// `asset_credits.json` (`extras.credits.asset_credits`). Required only when
/// the page has lines.
#[allow(dead_code)]
pub const SUPPORTED_ASSET_CREDITS_SCREEN_VERSION: u32 = 1;

/// Narrow gate for the quick-menu tooltips the theme words
/// (`strings.quick.*_tooltip`). Required only when one differs from the
/// built-in English text.
#[allow(dead_code)]
pub const SUPPORTED_QUICK_TOOLTIP_STRINGS_VERSION: u32 = 1;

/// Narrow gate for tabs and small controls that play their own sounds
/// (`menus.control_sounds`).
#[allow(dead_code)]
pub const SUPPORTED_CONTROL_SOUNDS_VERSION: u32 = 1;

/// Narrow gate for a save list whose rows all start at one left edge
/// (`save_slots.empty_align`).
#[allow(dead_code)]
pub const SUPPORTED_EMPTY_SLOT_ALIGN_VERSION: u32 = 1;

/// Narrow gate for the Back button of the Save and Load screens
/// (`save_slots.back_button`).
#[allow(dead_code)]
pub const SUPPORTED_SAVE_BACK_BUTTON_VERSION: u32 = 1;

/// Narrow gate for the colour of the line under the menus' headings
/// (`menus.line_color`).
#[allow(dead_code)]
pub const SUPPORTED_MENU_LINE_COLOR_VERSION: u32 = 1;

/// Narrow gate for the words about the keys of a choice
/// (`strings.hints.choice`).
#[allow(dead_code)]
pub const SUPPORTED_CHOICE_HINT_VERSION: u32 = 1;

/// Narrow gate for the space beside the words of the quick menu
/// (`quick_bar.word_margin`).
#[allow(dead_code)]
pub const SUPPORTED_QUICK_WORD_MARGIN_VERSION: u32 = 1;

/// Narrow gate for the line that stays on show while the player picks an answer
/// (`choices.keep_last_line`).
#[allow(dead_code)]
pub const SUPPORTED_CHOICE_LAST_LINE_VERSION: u32 = 1;

/// Narrow gate for the words of a button in another colour in one of its states
/// (`text_colors`) and for the colour of the settings' values
/// (`menus.slider.value_color`).
#[allow(dead_code)]
pub const SUPPORTED_TEXT_COLORS_VERSION: u32 = 1;

/// Narrow gate for letters a font lacks, drawn from the game's other fonts
/// (`vn_core::letters`). Required only when the game has such letters.
#[allow(dead_code)]
pub const SUPPORTED_LETTER_FALLBACK_VERSION: u32 = 1;

/// Narrow gate for character placement/scale (`show` position `y`, `scale`).
#[allow(dead_code)]
pub const SUPPORTED_CHARACTER_PLACEMENT_VERSION: u32 = 1;

/// Narrow gate for `show` steps that keep a character's layer (`keep_layer`).
/// Required only when a step has the mark: an older player can't read it.
#[allow(dead_code)]
pub const SUPPORTED_SPRITE_LAYER_VERSION: u32 = 1;

/// Narrow gate for the editor's scrub bar: the preview can show a moment's
/// effects part-way (`vn-preview-scrub`). Preview-only: export never
/// requires it; an older template shows the settled still instead.
#[allow(dead_code)]
pub const SUPPORTED_EFFECT_SCRUB_VERSION: u32 = 1;

/// Narrow gate for scrubbing a scene change on the editor's stage: the
/// preview can show a scene enter/exit transition part-way (`vn-preview-scrub`
/// with `to_scene`). Preview-only: export never requires it; an older
/// template keeps the ▶-only scene chips.
#[allow(dead_code)]
pub const SUPPORTED_SCENE_TRANSITION_SCRUB_VERSION: u32 = 1;

/// Narrow gate for typing a caption on the editor's stage: the preview reports
/// the caption's text rect (`game.dialogue.caption`, `op: "text"`).
/// Preview-only: export never requires it; an older template types the caption
/// in the panel as before.
#[allow(dead_code)]
pub const SUPPORTED_CAPTION_TEXT_VERSION: u32 = 1;

/// Narrow gate for stills that open on the stage the scenes leading in left
/// (`lead_in` on a moment still and on a stage moment). Preview-only: export
/// never requires it; an older template ignores `lead_in`, and the editor does
/// not send it, so its stills open on a clean stage as before.
/// 2: an entry may leave its scene from the middle (`scene:step`,
/// `scene:step:view`), and a scrubbed scene change takes `lead_in` too. To a
/// version 1 player the editor sends whole scenes only, as before (#wwv3udgy).
#[allow(dead_code)]
pub const SUPPORTED_STILL_LEAD_IN_VERSION: u32 = 2;

/// Narrow gate for the editor's Settings preview opening a tab
/// (`?screen=settings&options_tab=<n>`). Preview-only: export never requires
/// it; an older template ignores the parameter and opens the first tab.
#[allow(dead_code)]
pub const SUPPORTED_OPTIONS_TAB_VERSION: u32 = 1;

/// Narrow gate for a theme taken in place (`swap_project`) that keeps the
/// stage, the line and the backlog on show. Preview-only: export never requires
/// it; for an older template, which starts the story again, the editor loads a
/// new page on the screens that show the story.
#[allow(dead_code)]
pub const SUPPORTED_SWAP_KEEPS_STAGE_VERSION: u32 = 1;
