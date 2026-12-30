//! One-call export: pack a project and bundle it with a prebuilt player
//! template into a distributable build for a target platform.
//!
//! Layouts (see the wave-4 task and `how-to-run`):
//! - linux: `<Game>-linux.tar.gz` with `<Game>-linux/<Game>` (mode 0755 in the
//!   tar header), `game.vnb`, `licenses/`.
//! - macOS: `<Game>-macos.zip` with `<Game>.app` (`Contents/MacOS/<Game>` mode
//!   0755 in the zip entry, `Contents/Resources/game.vnb`, licences).
//! - windows: `<Game>-windows.zip` with `<Game>.exe`, `game.vnb`, `licenses/`.
//! - web: `<Game>-web.zip` with `index.html` (title = game title), the wasm and
//!   JS loader, `game.vnb`, `licenses/`.
//!
//! The player binary/wasm comes from `templates_dir/<target>/`, the output of
//! `scripts/build-player.sh`. No compiler is needed at export time.

use std::collections::BTreeMap;
use std::fmt;
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use vn_core::issues::FixTarget;
use vn_core::validate::{AssetIndex, Issue, IssueKind, Severity};

use crate::{
    collect_files, discover_font_paths, load_project, player_format_version, FontSource,
    PackOptions,
};

include!("../../vn-player/src/supported_versions.rs");

/// Metadata written next to each prebuilt player by `scripts/build-player.sh`.
pub const TEMPLATE_META_FILE: &str = "template.json";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct TemplateMeta {
    /// Highest project format version this player can open.
    pub format_version: u32,
    /// Highest theme format version this player can read.
    pub theme_version: u32,
    /// Highest bundle `animations.json` version this player can read
    /// (0 / absent = no animation support).
    #[serde(default)]
    pub animations_version: u32,
    /// Highest bundle `screens.json` version this player can read
    /// (0 / absent = no screen-content support).
    #[serde(default)]
    pub screens_version: u32,
    /// Highest hotspots/investigation step version this player can execute
    /// (0 / absent = no hotspots support).
    #[serde(default)]
    pub hotspots_version: u32,
    /// Narrow gate for achievements (screens v1 feature); absent in old
    /// templates reads as 0.
    #[serde(default)]
    pub achievements_version: u32,
    /// Narrow gate for theme player font choices with custom font files.
    #[serde(default)]
    pub player_fonts_version: u32,
    /// Narrow gate for theme placement (`positioning` + `toasts` style).
    #[serde(default)]
    pub placement_version: u32,
    /// Narrow gate for character free placement (position `y`) and `scale`.
    #[serde(default)]
    pub character_placement_version: u32,
    /// Narrow gate for `show` steps that keep a character's layer.
    #[serde(default)]
    pub sprite_layer_version: u32,
    /// Narrow gate for caption typography (outline, shadow, align, spacing).
    #[serde(default)]
    pub caption_styling_version: u32,
    /// Narrow gate for drawn details (achievement frame, switch knobs,
    /// Settings slider fill/hover/drag art).
    #[serde(default)]
    pub drawn_details_version: u32,
    /// Narrow gate for hotspot tooltip/progress/outline styling.
    #[serde(default)]
    pub hotspot_styling_version: u32,
    /// Narrow gate for credits heading/body line spacing.
    #[serde(default)]
    pub credits_styling_version: u32,
    /// Narrow gate for credits that move by themselves.
    #[serde(default)]
    pub credits_autoscroll_version: u32,
    /// Narrow gate for tabs and small controls with their own sounds.
    #[serde(default)]
    pub control_sounds_version: u32,
    /// Narrow gate for the title divider line set from the theme.
    #[serde(default)]
    pub title_divider_version: u32,
    /// Narrow gate for the asset authors page (`asset_credits.json`).
    #[serde(default)]
    pub asset_credits_screen_version: u32,
    /// Narrow gate for quick-menu tooltips in the game's words.
    #[serde(default)]
    pub quick_tooltip_strings_version: u32,
    /// Narrow gate for the left edge of a save list's empty slots.
    #[serde(default)]
    pub empty_slot_align_version: u32,
    /// Preview-only gate for the editor's scrub bar (effects part-way).
    /// Export never refuses a template for it.
    #[serde(default)]
    pub effect_scrub_version: u32,
    /// Preview-only gate for scrubbing a scene change on the editor's stage.
    /// Export never refuses a template for it.
    #[serde(default)]
    pub scene_transition_scrub_version: u32,
    /// Preview-only gate for stills that carry over the scene leading in.
    /// Export never refuses a template for it.
    #[serde(default)]
    pub still_lead_in_version: u32,
    /// Preview-only gate for typing captions on the editor's stage.
    /// Export never refuses a template for it.
    #[serde(default)]
    pub caption_text_version: u32,
    /// Preview-only gate for opening a Settings tab from the editor preview.
    /// Export never refuses a template for it.
    #[serde(default)]
    pub options_tab_version: u32,
    /// Preview-only gate for a theme taken in place that keeps the stage.
    /// Export never refuses a template for it.
    #[serde(default)]
    pub swap_keeps_stage_version: u32,
    pub player_version: String,
}

impl TemplateMeta {
    pub fn current() -> Self {
        TemplateMeta {
            format_version: vn_core::FORMAT_VERSION,
            theme_version: vn_core::theme::THEME_VERSION,
            animations_version: SUPPORTED_ANIMATIONS_VERSION,
            screens_version: SUPPORTED_SCREENS_VERSION,
            hotspots_version: SUPPORTED_HOTSPOTS_VERSION,
            achievements_version: SUPPORTED_ACHIEVEMENTS_VERSION,
            player_fonts_version: SUPPORTED_PLAYER_FONTS_VERSION,
            placement_version: SUPPORTED_PLACEMENT_VERSION,
            character_placement_version: SUPPORTED_CHARACTER_PLACEMENT_VERSION,
            sprite_layer_version: SUPPORTED_SPRITE_LAYER_VERSION,
            caption_styling_version: SUPPORTED_CAPTION_STYLING_VERSION,
            drawn_details_version: SUPPORTED_DRAWN_DETAILS_VERSION,
            hotspot_styling_version: SUPPORTED_HOTSPOT_STYLING_VERSION,
            credits_styling_version: SUPPORTED_CREDITS_STYLING_VERSION,
            credits_autoscroll_version: SUPPORTED_CREDITS_AUTOSCROLL_VERSION,
            control_sounds_version: SUPPORTED_CONTROL_SOUNDS_VERSION,
            title_divider_version: SUPPORTED_TITLE_DIVIDER_VERSION,
            asset_credits_screen_version: SUPPORTED_ASSET_CREDITS_SCREEN_VERSION,
            quick_tooltip_strings_version: SUPPORTED_QUICK_TOOLTIP_STRINGS_VERSION,
            empty_slot_align_version: SUPPORTED_EMPTY_SLOT_ALIGN_VERSION,
            effect_scrub_version: SUPPORTED_EFFECT_SCRUB_VERSION,
            scene_transition_scrub_version: SUPPORTED_SCENE_TRANSITION_SCRUB_VERSION,
            still_lead_in_version: SUPPORTED_STILL_LEAD_IN_VERSION,
            caption_text_version: SUPPORTED_CAPTION_TEXT_VERSION,
            options_tab_version: SUPPORTED_OPTIONS_TAB_VERSION,
            swap_keeps_stage_version: SUPPORTED_SWAP_KEEPS_STAGE_VERSION,
            player_version: env!("CARGO_PKG_VERSION").to_string(),
        }
    }
}

/// Where a build runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExportTarget {
    Linux,
    Windows,
    Web,
    Macos,
}

impl ExportTarget {
    /// Value used in `--target` and the templates directory.
    pub fn as_str(self) -> &'static str {
        match self {
            ExportTarget::Linux => "linux",
            ExportTarget::Windows => "windows",
            ExportTarget::Web => "web",
            ExportTarget::Macos => "macos",
        }
    }

    /// Human name for messages.
    pub fn display_name(self) -> &'static str {
        match self {
            ExportTarget::Linux => "Linux",
            ExportTarget::Windows => "Windows",
            ExportTarget::Web => "web",
            ExportTarget::Macos => "macOS",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "linux" => Some(ExportTarget::Linux),
            "windows" | "win" => Some(ExportTarget::Windows),
            "web" | "wasm" => Some(ExportTarget::Web),
            "macos" | "mac" => Some(ExportTarget::Macos),
            _ => None,
        }
    }
}

/// Output of one export.
#[derive(Clone, Debug)]
pub struct ExportReport {
    pub target: ExportTarget,
    /// Folder or archive written.
    pub output: PathBuf,
    pub game_name: String,
    pub bundle_size: usize,
    /// Non-blocking validation warnings the artist should know about.
    pub warnings: Vec<Issue>,
    /// Project credits file copied into `licenses/CREDITS.md`, if any.
    pub credits: Option<String>,
    /// Animation atlas packing report (frames, pages, bytes, per-scene MP).
    pub animation_frames: usize,
    pub animation_pages: usize,
    pub animation_bytes: usize,
    /// Per-scene resident atlas pixels (scene id, pixels), for the report/log.
    pub animation_scenes: Vec<(String, u64)>,
}

/// Inputs that come from outside the project folder.
#[derive(Clone, Copy, Default)]
pub struct ExportOptions<'a> {
    /// Full font to subset into the bundle (recommended; otherwise the player
    /// falls back to its bundled placeholder font).
    pub font: Option<&'a [u8]>,
    /// OFL licence text; required when `font` is set.
    pub font_license: Option<&'a [u8]>,
    /// Progress callback for UI/log output (called with short messages).
    pub progress: Option<&'a dyn Fn(&str)>,
}

/// A failed export, with a message an artist can act on.
#[derive(Debug)]
pub enum ExportError {
    /// The project did not parse / could not be read.
    Bundle(vn_core::bundle::BundleError),
    /// The project has validation errors; packing is refused.
    Validation { errors: Vec<Issue> },
    /// There is no prebuilt player for this target.
    MissingTemplate { target: ExportTarget, path: PathBuf },
    /// Writing the output failed.
    Io { path: PathBuf, message: String },
    /// Creating the zip archive failed.
    Archive { message: String },
    /// A project could not be loaded for validation.
    Project(vn_core::FormatError),
    /// A custom theme font is missing, unreadable or not a valid font.
    Font { path: String, message: String },
    /// An animation source could not be decoded or packed.
    Animation { message: String },
    /// The prebuilt player is older than the project format.
    OutdatedTemplate {
        target: ExportTarget,
        path: PathBuf,
        message: String,
        /// The player only lacks the layers the project keeps (`keep_layer`):
        /// the editor says so in the words of its preview.
        layers: bool,
    },
}

impl ExportError {
    /// Stable application error code (see `vn_core::error::AppError`).
    pub fn code(&self) -> &'static str {
        match self {
            ExportError::Validation { .. } => "export.validation",
            ExportError::MissingTemplate { .. } => "export.missing_templates",
            ExportError::Io { .. } | ExportError::Archive { .. } => "export.write",
            ExportError::OutdatedTemplate { layers: true, .. } => "export.outdated_template_layers",
            ExportError::OutdatedTemplate { .. } => "export.outdated_template",
            ExportError::Project(error) => match error {
                vn_core::FormatError::MissingProject => "format.missing_project",
                vn_core::FormatError::UnsupportedVersion { .. } => "format.unsupported_version",
                vn_core::FormatError::Migration { .. } => "format.migration",
                _ => "format.parse",
            },
            ExportError::Bundle(_) | ExportError::Font { .. } | ExportError::Animation { .. } => {
                "export.write"
            }
        }
    }

    /// Structured editor-facing error: main text comes from the en/ru catalog;
    /// versions and checked paths stay in `details`.
    pub fn to_app_error(&self) -> vn_core::error::AppError {
        use vn_core::error::AppError;
        match self {
            ExportError::Validation { errors } => {
                let raw = self.to_string();
                let mut app = AppError::new("export.validation", raw.clone())
                    .with_param("count", errors.len().to_string())
                    .with_details(raw);
                if let Some(target) = errors.first().map(|issue| issue.target.clone()) {
                    app = app.with_target(target);
                }
                app
            }
            ExportError::MissingTemplate { target, path } => {
                let raw = format!(
                    "Export template for {} is missing (expected `{}`).",
                    target.display_name(),
                    path.display()
                );
                AppError::new("export.missing_templates", raw.clone())
                    .with_target(FixTarget::export_target(
                        target.as_str(),
                        Some(template_action()),
                    ))
                    .with_details(raw)
            }
            ExportError::OutdatedTemplate {
                target,
                path,
                message,
                ..
            } => {
                let raw = format!("{} ({}): {}", self, path.display(), message);
                AppError::new(self.code(), raw.clone())
                    .with_target(FixTarget::export_target(
                        target.as_str(),
                        Some(template_action()),
                    ))
                    .with_details(raw)
            }
            ExportError::Io { path, message } => {
                let raw = format!("cannot write `{}`: {message}", path.display());
                AppError::new("export.write", raw.clone())
                    .with_param("path", path.display().to_string())
                    .with_details(raw)
            }
            ExportError::Archive { message } => {
                let raw = format!("cannot create the archive: {message}");
                AppError::new("export.write", raw.clone()).with_details(raw)
            }
            ExportError::Project(error) => error.to_app_error(),
            ExportError::Bundle(error) => {
                let raw = format!("cannot pack the game bundle: {error}");
                AppError::new("export.write", raw.clone()).with_details(raw)
            }
            ExportError::Font { path, message } => {
                let raw = format!("font `{path}`: {message}");
                AppError::new("export.write", raw.clone())
                    .with_param("path", path.clone())
                    .with_details(raw)
            }
            ExportError::Animation { message } => {
                let raw = format!("animation export failed: {message}");
                AppError::new("export.write", raw.clone()).with_details(raw)
            }
        }
    }
}

fn template_action() -> &'static str {
    if cfg!(debug_assertions) {
        "build_templates"
    } else {
        "reinstall"
    }
}

impl fmt::Display for ExportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ExportError::Bundle(error) => write!(f, "{error}"),
            ExportError::Validation { errors } => {
                write!(
                    f,
                    "the project has {} problem(s) that would break the game; fix them before exporting:",
                    errors.len()
                )?;
                for issue in errors.iter().take(5) {
                    write!(f, "\n  - {}", issue.message)?;
                }
                Ok(())
            }
            ExportError::MissingTemplate { target, path } => write!(
                f,
                "Export template for {} is missing (expected `{}`). Build the player templates first (scripts/build-player.sh).",
                target.display_name(),
                path.display()
            ),
            ExportError::Io { path, message } => {
                write!(f, "cannot write `{}`: {message}", path.display())
            }
            ExportError::Archive { message } => write!(f, "cannot create the archive: {message}"),
            ExportError::Project(error) => write!(f, "{error}"),
            ExportError::Font { path, message } => write!(f, "font `{path}`: {message}"),
            ExportError::Animation { message } => write!(f, "animation export failed: {message}"),
            ExportError::OutdatedTemplate {
                target, message, ..
            } => write!(
                f,
                "Templates are outdated, rebuild them with scripts/build-player.sh ({}: {}).",
                target.display_name(),
                message
            ),
        }
    }
}

impl std::error::Error for ExportError {}

impl From<vn_core::bundle::BundleError> for ExportError {
    fn from(error: vn_core::bundle::BundleError) -> Self {
        ExportError::Bundle(error)
    }
}

/// Export `project_dir` for `target`, reading the player from `templates_dir`
/// and writing into `out_dir`. Returns the written path, warnings and size.
pub fn export(
    project_dir: impl AsRef<Path>,
    target: ExportTarget,
    templates_dir: impl AsRef<Path>,
    out_dir: impl AsRef<Path>,
    options: ExportOptions<'_>,
) -> Result<ExportReport, ExportError> {
    let project_dir = project_dir.as_ref();
    let templates_dir = templates_dir.as_ref();
    let out_dir = out_dir.as_ref();
    let say = |message: &str| {
        if let Some(progress) = options.progress {
            progress(message);
        }
    };

    say("Reading the project");
    let mut files = BTreeMap::new();
    collect_files(project_dir, project_dir, &mut files)?;
    let project = load_project(&files)?;
    let theme = match files.get(vn_core::theme::THEME_FILE) {
        Some(bytes) => {
            let text = std::str::from_utf8(bytes).map_err(|_| {
                ExportError::Project(vn_core::FormatError::Parse {
                    path: vn_core::theme::THEME_FILE.into(),
                    message: "theme.json is not valid UTF-8".into(),
                })
            })?;
            Some(vn_core::theme::Theme::from_json(text).map_err(ExportError::Project)?)
        }
        None => None,
    };

    let screens = match files.get(vn_core::screens::SCREENS_FILE) {
        Some(bytes) => {
            let text = std::str::from_utf8(bytes).map_err(|_| {
                ExportError::Project(vn_core::FormatError::Parse {
                    path: vn_core::screens::SCREENS_FILE.into(),
                    message: "screens.json is not valid UTF-8".into(),
                })
            })?;
            Some(vn_core::screens::Screens::from_json(text).map_err(ExportError::Project)?)
        }
        None => None,
    };

    // Resolve the font the same way the pack CLI does: explicit options win,
    // otherwise the fetched full font, then the committed placeholder.
    let mut owned_font: Option<Vec<u8>> = None;
    let mut owned_license: Option<Vec<u8>> = None;
    let mut font_warning: Option<Issue> = None;
    if options.font.is_none() {
        match discover_font_paths(crate::export_root()) {
            Some((FontSource::Full, font, licence)) => {
                owned_font = Some(read_font_file(&font)?);
                owned_license = Some(read_font_file(&licence)?);
            }
            Some((FontSource::Placeholder, font, licence)) => {
                owned_font = Some(read_font_file(&font)?);
                owned_license = Some(read_font_file(&licence)?);
                font_warning = Some(font_fallback(
                    "The full Noto CJK font is not available; this export uses the small placeholder subset and cannot show arbitrary CJK text. Run scripts/fetch-font.sh before exporting.",
                ));
            }
            None => {
                font_warning = Some(font_fallback(
                    "No font is available for this export; the game will use the player's built-in placeholder and cannot show arbitrary CJK text. Run scripts/fetch-font.sh before exporting.",
                ));
            }
        }
    }
    let font = options.font.or(owned_font.as_deref());
    let font_license = options.font_license.or(owned_license.as_deref());

    say("Checking the story");
    let mut assets = AssetIndex::from_paths(
        files
            .keys()
            .filter(|path| {
                path.starts_with("assets/") || *path == "CREDITS.md" || *path == "ASSETS.md"
            })
            .cloned(),
    );
    let mut anim_texts = std::collections::BTreeMap::new();
    for (path, bytes) in &files {
        if path.ends_with(".anim.json") {
            if let Ok(text) = std::str::from_utf8(bytes) {
                anim_texts.insert(path.clone(), text.to_string());
            }
        }
    }
    // Theme fonts with a licence file and animation parts need no credit entry.
    vn_core::credits::add_credit_context(&mut assets, theme.as_ref(), &anim_texts);
    if let Some(screens) = &screens {
        assets.mark_used(vn_core::screens::screens_asset_paths(screens));
    }
    let mut anim_dims = std::collections::BTreeMap::new();
    let mut anim_extra_issues = Vec::new();
    for (path, text) in &anim_texts {
        if let Ok(sidecar) = vn_core::animation::parse_sidecar(path, text) {
            if let vn_core::animation::AnimationSource::Sequence { frames, .. } = &sidecar.source {
                let mut dims = Vec::new();
                for frame in frames {
                    let size = image::io::Reader::open(project_dir.join(frame))
                        .and_then(|reader| reader.with_guessed_format())
                        .ok()
                        .and_then(|reader| reader.into_dimensions().ok());
                    match size {
                        Some(size) => dims.push(size),
                        None => anim_extra_issues
                            .push(vn_core::animation::unreadable_frame_issue(path, frame)),
                    }
                }
                anim_dims.insert(path.clone(), dims);
            }
        }
    }
    let anim_sources = vn_core::animation::AnimationSources {
        texts: anim_texts,
        dims: anim_dims,
    };
    let coverable = font.and_then(|bytes| crate::coverable_codepoints(bytes).ok());
    let extra_fonts: std::collections::BTreeSet<String> = theme
        .as_ref()
        .map(|theme| {
            theme
                .fonts
                .player_choices
                .iter()
                .map(|choice| choice.id.clone())
                .collect()
        })
        .unwrap_or_default();
    let insert_styles: std::collections::BTreeSet<String> = theme
        .as_ref()
        .map(|theme| theme.inserts.styles.keys().cloned().collect())
        .unwrap_or_default();
    let caption_styles: std::collections::BTreeSet<String> = theme
        .as_ref()
        .map(|theme| theme.captions.styles.keys().cloned().collect())
        .unwrap_or_default();
    let mut issues = vn_core::validate::validate_with_context(
        &project,
        &assets,
        coverable.as_ref(),
        Some(&anim_sources),
        Some(&extra_fonts),
        Some(&insert_styles),
        Some(&caption_styles),
    );
    if let Some(theme) = &theme {
        issues.extend(vn_core::theme::validate(theme, &assets));
    }
    if let Some(screens) = &screens {
        issues.extend(vn_core::screens::validate(screens, &project, &assets));
    }
    issues.extend(anim_extra_issues);
    let errors: Vec<Issue> = issues
        .iter()
        .filter(|issue| issue.severity == Severity::Error)
        .cloned()
        .collect();
    if !errors.is_empty() {
        return Err(ExportError::Validation { errors });
    }
    let mut warnings: Vec<Issue> = issues
        .into_iter()
        .filter(|issue| issue.severity == Severity::Warning)
        .collect();
    if let Some(warning) = font_warning {
        warnings.push(warning);
    }
    if let Some(theme) = &theme {
        warnings.extend(subset_theme_fonts(&mut files, theme, &project)?);
    }

    say("Packing animations");
    let packed_animations = crate::animations::pack(&mut files, &project)
        .map_err(|message| ExportError::Animation { message })?;
    let animation_errors: Vec<Issue> = packed_animations
        .issues
        .iter()
        .filter(|issue| issue.severity == Severity::Error)
        .cloned()
        .collect();
    if !animation_errors.is_empty() {
        return Err(ExportError::Validation {
            errors: animation_errors,
        });
    }
    warnings.extend(packed_animations.issues);
    let animations_version = if packed_animations.report.pages > 0 {
        vn_core::animation::manifest::ANIMATIONS_VERSION
    } else {
        0
    };

    let template_dir = templates_dir.join(target.as_str());
    let template_file = match target {
        ExportTarget::Linux => template_dir.join("vn-player"),
        ExportTarget::Macos => template_dir
            .join("vn-player.app")
            .join("Contents/MacOS/vn-player"),
        ExportTarget::Windows => template_dir.join("vn-player.exe"),
        ExportTarget::Web => template_dir.join("vn-player.wasm"),
    };
    if !template_file.is_file() {
        return Err(ExportError::MissingTemplate {
            target,
            path: template_file,
        });
    }
    let project_theme_version = theme.as_ref().map(|theme| theme.theme_version).unwrap_or(0);
    let screens_has_other = screens.as_ref().is_some_and(|s| {
        !s.splash.is_empty()
            || !s.help.is_empty()
            || !s.credits.is_empty()
            || !s.jukebox.tracks.is_empty()
    });
    let screens_version = if screens_has_other {
        vn_core::screens::SCREENS_VERSION
    } else {
        0
    };
    let achievements_version = if screens
        .as_ref()
        .is_some_and(|screens| !screens.achievements.is_empty())
    {
        1
    } else {
        0
    };
    let player_fonts_version = if theme.as_ref().is_some_and(|t| {
        t.fonts
            .player_choices
            .iter()
            .any(|choice| choice.path.is_some())
    }) {
        1
    } else {
        0
    };
    let placement_version = if theme.as_ref().is_some_and(|theme| theme.has_placement()) {
        SUPPORTED_PLACEMENT_VERSION
    } else {
        0
    };
    let caption_styling_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_caption_styling())
    {
        SUPPORTED_CAPTION_STYLING_VERSION
    } else {
        0
    };
    let drawn_details_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_drawn_details())
    {
        SUPPORTED_DRAWN_DETAILS_VERSION
    } else {
        0
    };
    let hotspot_styling_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_hotspot_styling())
    {
        SUPPORTED_HOTSPOT_STYLING_VERSION
    } else {
        0
    };
    let credits_styling_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_credits_styling())
    {
        SUPPORTED_CREDITS_STYLING_VERSION
    } else {
        0
    };
    let credits_autoscroll_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_credits_autoscroll())
    {
        SUPPORTED_CREDITS_AUTOSCROLL_VERSION
    } else {
        0
    };
    let control_sounds_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_control_sounds())
    {
        SUPPORTED_CONTROL_SOUNDS_VERSION
    } else {
        0
    };
    let title_divider_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_title_divider())
    {
        SUPPORTED_TITLE_DIVIDER_VERSION
    } else {
        0
    };
    // Only a page with lines needs the gate: with the option off, or nothing
    // to list, the bundle is the one an older exporter writes.
    let asset_credits_screen_version =
        if vn_core::credits::asset_credits_screen_data(&project, theme.as_ref()).is_some() {
            SUPPORTED_ASSET_CREDITS_SCREEN_VERSION
        } else {
            0
        };
    // Tooltips in the built-in English need no new player: older ones draw
    // exactly those texts.
    let quick_tooltip_strings_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_quick_tooltip_strings())
    {
        SUPPORTED_QUICK_TOOLTIP_STRINGS_VERSION
    } else {
        0
    };
    let empty_slot_align_version = if theme
        .as_ref()
        .is_some_and(|theme| theme.has_empty_slot_align())
    {
        SUPPORTED_EMPTY_SLOT_ALIGN_VERSION
    } else {
        0
    };
    let character_placement_version = if project.scenes.values().any(|scene| {
        scene.steps.iter().any(|step| match step {
            vn_core::Step::Show {
                position, scale, ..
            } => position.has_custom_y() || *scale != vn_core::model::DEFAULT_SPRITE_SCALE,
            _ => false,
        })
    }) {
        SUPPORTED_CHARACTER_PLACEMENT_VERSION
    } else {
        0
    };
    let sprite_layer_version = if project.keeps_layers() {
        SUPPORTED_SPRITE_LAYER_VERSION
    } else {
        0
    };
    let hotspots_version = if project.scenes.values().any(|scene| {
        scene
            .steps
            .iter()
            .any(|step| matches!(step, vn_core::Step::Hotspots { .. }))
    }) {
        1
    } else {
        0
    };
    check_template(
        templates_dir,
        target,
        player_format_version(project.meta.format_version),
        project_theme_version,
        animations_version,
        screens_version,
        hotspots_version,
        achievements_version,
        player_fonts_version,
        placement_version,
        character_placement_version,
        sprite_layer_version,
        caption_styling_version,
        drawn_details_version,
        hotspot_styling_version,
        credits_styling_version,
        credits_autoscroll_version,
        control_sounds_version,
        title_divider_version,
        asset_credits_screen_version,
        quick_tooltip_strings_version,
        empty_slot_align_version,
    )?;

    say("Packing the game bundle");
    let credits = ["CREDITS.md", "ASSETS.md"]
        .into_iter()
        .find(|path| files.contains_key(*path))
        .map(str::to_string);
    // Per-asset credits (format v10): when any entry has data, the credits
    // file is generated, with the hand-written text as "Other notes".
    // Without data the hand-written file is copied byte for byte, as before.
    let hand_written = credits
        .as_deref()
        .and_then(|path| files.get(path))
        .map(|bytes| String::from_utf8_lossy(bytes).into_owned());
    let generated_credits: Option<Vec<u8>> =
        vn_core::credits::credits_markdown(&project, hand_written.as_deref())
            .map(String::into_bytes);
    let credits = match (&generated_credits, credits) {
        (Some(_), None) => Some("CREDITS.md".to_string()),
        (_, credits) => credits,
    };
    let bundle = crate::pack_project_with(
        files,
        PackOptions {
            font,
            font_license,
            preview: false,
        },
    )?;

    let packed = vn_core::bundle::Bundle::open(&bundle)?;
    let theme = packed.theme().cloned().unwrap_or_default();
    let page_title = theme
        .screen
        .window_title
        .as_deref()
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .unwrap_or(&project.meta.title)
        .to_string();
    let favicon = theme.screen.icon.as_deref().and_then(|path| {
        packed.asset(path).ok().flatten().map(|bytes| {
            let extension = path
                .rsplit_once('.')
                .map(|(_, ext)| ext.to_ascii_lowercase())
                .filter(|ext| matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif"))
                .unwrap_or_else(|| "png".to_string());
            (format!("favicon.{extension}"), bytes)
        })
    });

    let loader_theme = web_loader_theme(packed.theme());
    let loader_image = match packed.theme().and_then(|t| t.title.background.as_deref()) {
        Some(path) => match packed.asset(path)? {
            Some(bytes) if bytes.len() <= WEB_LOADER_IMAGE_MAX_BYTES => {
                web_loader_image_data_url(path, &bytes)
            }
            Some(bytes) => {
                warnings.push(Issue {
                    severity: Severity::Warning,
                    kind: IssueKind::ThemeValue,
                    reason: Some("loader_image".into()),
                    scene: None,
                    step: None,
                    field: "title.background".into(),
                    message: format!(
                        "The title background `{path}` is {:.0} KB; the web loading screen only embeds images up to 300 KB, so it uses the background colour instead.",
                        bytes.len() as f64 / 1024.0
                    ),
                    params: Default::default(),
                    target: FixTarget::theme_field("title.background"),
                });
                None
            }
            None => None,
        },
        None => None,
    };
    let loader = WebLoaderConfig {
        theme: loader_theme,
        image_data_url: loader_image,
    };

    let game_name = safe_file_name(&project.meta.title);
    fs::create_dir_all(out_dir).map_err(|error| io_error(out_dir, error))?;

    say(&format!("Writing the {} build", target.display_name()));
    let output = match target {
        ExportTarget::Linux => export_linux_tar_gz(
            &template_dir,
            out_dir,
            &game_name,
            &bundle,
            &packed,
            generated_credits.as_deref(),
        )?,
        ExportTarget::Macos => export_macos_zip(
            &template_dir,
            out_dir,
            &game_name,
            &bundle,
            &packed,
            generated_credits.as_deref(),
        )?,
        ExportTarget::Windows => export_windows_zip(
            &template_dir,
            out_dir,
            &game_name,
            &bundle,
            &packed,
            generated_credits.as_deref(),
        )?,
        ExportTarget::Web => export_web_zip(
            &template_dir,
            out_dir,
            &game_name,
            &page_title,
            favicon
                .as_ref()
                .map(|(name, bytes)| (name.as_str(), bytes.as_slice())),
            &bundle,
            &packed,
            generated_credits.as_deref(),
            &loader,
        )?,
    };

    if let Some(progress) = options.progress {
        progress("Export finished");
    }
    Ok(ExportReport {
        target,
        output,
        game_name,
        bundle_size: bundle.len(),
        warnings,
        credits,
        animation_frames: packed_animations.report.frames,
        animation_pages: packed_animations.report.pages,
        animation_bytes: packed_animations.report.bytes,
        animation_scenes: packed_animations
            .report
            .scenes
            .iter()
            .map(|scene| (scene.scene.clone(), scene.pixels))
            .collect(),
    })
}

fn read_font_file(path: &Path) -> Result<Vec<u8>, ExportError> {
    std::fs::read(path).map_err(|error| ExportError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    })
}

fn font_fallback(message: &str) -> Issue {
    Issue {
        severity: Severity::Warning,
        kind: IssueKind::FontFallback,
        reason: Some("detail".into()),
        scene: None,
        step: None,
        field: "font".into(),
        message: message.into(),
        params: [("field".to_string(), "font".to_string())].into(),
        target: FixTarget::theme_field("fonts"),
    }
}

/// Linux build: `<Game>-linux.tar.gz` with the player at
/// `<Game>-linux/<Game>` and mode 0755 stored in the tar header, so the result
/// keeps its executable bit even when the export ran on Windows.
fn export_linux_tar_gz(
    template_dir: &Path,
    out_dir: &Path,
    game_name: &str,
    bundle: &[u8],
    opened: &vn_core::bundle::Bundle,
    generated_credits: Option<&[u8]>,
) -> Result<PathBuf, ExportError> {
    let path = out_dir.join(format!("{game_name}-linux.tar.gz"));
    let file = fs::File::create(&path).map_err(|error| io_error(&path, error))?;
    let encoder = flate2::write::GzEncoder::new(file, flate2::Compression::default());
    let mut tar = tar::Builder::new(encoder);
    let prefix = format!("{game_name}-linux");

    let binary = fs::read(template_dir.join("vn-player"))
        .map_err(|error| io_error(&template_dir.join("vn-player"), error))?;
    add_tar_entry(&mut tar, &format!("{prefix}/{game_name}"), &binary, 0o755)?;
    add_tar_entry(&mut tar, &format!("{prefix}/game.vnb"), bundle, 0o644)?;
    for (name, bytes) in license_files(template_dir, opened, generated_credits)? {
        add_tar_entry(
            &mut tar,
            &format!("{prefix}/licenses/{name}"),
            &bytes,
            0o644,
        )?;
    }

    tar.finish().map_err(archive_io_error)?;
    let encoder = tar.into_inner().map_err(archive_io_error)?;
    encoder.finish().map_err(archive_io_error)?;
    Ok(path)
}

fn add_tar_entry<W: Write>(
    tar: &mut tar::Builder<W>,
    path: &str,
    bytes: &[u8],
    mode: u32,
) -> Result<(), ExportError> {
    let mut header = tar::Header::new_gnu();
    header.set_size(bytes.len() as u64);
    header.set_mode(mode);
    header.set_mtime(0);
    header.set_cksum();
    tar.append_data(&mut header, path, Cursor::new(bytes))
        .map_err(archive_io_error)
}

fn archive_io_error(error: std::io::Error) -> ExportError {
    ExportError::Archive {
        message: error.to_string(),
    }
}

/// macOS build: `<Game>-macos.zip` containing `<Game>.app`. The template is
/// `vn-player.app` (built by CI); the executable is renamed to the game with
/// mode 0755 stored in the zip entry (so it survives extraction on any OS), the
/// game name is written into `Info.plist`, and `game.vnb` + licences go into
/// `Contents/Resources` (the player looks there, see `resolve_bundle_path`).
fn export_macos_zip(
    template_dir: &Path,
    out_dir: &Path,
    game_name: &str,
    bundle: &[u8],
    opened: &vn_core::bundle::Bundle,
    generated_credits: Option<&[u8]>,
) -> Result<PathBuf, ExportError> {
    let path = out_dir.join(format!("{game_name}-macos.zip"));
    let file = fs::File::create(&path).map_err(|error| io_error(&path, error))?;
    let mut zip = zip::ZipWriter::new(file);

    let app_root = template_dir.join("vn-player.app");
    let mut files = Vec::new();
    collect_tree(&app_root, &app_root, &mut files)?;
    files.sort_by(|left, right| left.0.cmp(&right.0));

    for (relative, source) in files {
        let mut bytes = fs::read(&source).map_err(|error| io_error(&source, error))?;
        let (name, mode) = if relative == "Contents/MacOS/vn-player" {
            (format!("{game_name}.app/Contents/MacOS/{game_name}"), 0o755)
        } else if relative == "Contents/Info.plist" {
            let plist = String::from_utf8_lossy(&bytes).into_owned();
            let plist = set_plist_string(&plist, "CFBundleExecutable", game_name);
            let plist = set_plist_string(&plist, "CFBundleName", game_name);
            bytes = plist.into_bytes();
            (format!("{game_name}.app/{relative}"), 0o644)
        } else {
            (format!("{game_name}.app/{relative}"), 0o644)
        };
        add_zip_entry(&mut zip, &name, &bytes, mode)?;
    }

    add_zip_entry(
        &mut zip,
        &format!("{game_name}.app/Contents/Resources/game.vnb"),
        bundle,
        0o644,
    )?;
    for (name, bytes) in license_files(template_dir, opened, generated_credits)? {
        add_zip_entry(
            &mut zip,
            &format!("{game_name}.app/Contents/Resources/licenses/{name}"),
            &bytes,
            0o644,
        )?;
    }
    zip.finish().map_err(archive_error)?;
    Ok(path)
}

/// Files under `root` as `(relative/path, absolute path)`.
fn collect_tree(
    root: &Path,
    dir: &Path,
    out: &mut Vec<(String, PathBuf)>,
) -> Result<(), ExportError> {
    let entries = fs::read_dir(dir).map_err(|error| io_error(dir, error))?;
    for entry in entries {
        let entry = entry.map_err(|error| io_error(dir, error))?;
        let path = entry.path();
        if path.is_dir() {
            collect_tree(root, &path, out)?;
        } else if path.is_file() {
            let relative = path
                .strip_prefix(root)
                .map_err(|_| io_error(&path, std::io::Error::other("outside template")))?
                .components()
                .map(|component| component.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            out.push((relative, path));
        }
    }
    Ok(())
}

/// Replace the `<string>` value that follows `<key>key</key>` in an XML plist.
pub fn set_plist_string(plist: &str, key: &str, value: &str) -> String {
    let key_tag = format!("<key>{key}</key>");
    let Some(key_pos) = plist.find(&key_tag) else {
        return plist.to_string();
    };
    let after_key = key_pos + key_tag.len();
    let Some(open_rel) = plist[after_key..].find("<string>") else {
        return plist.to_string();
    };
    let open = after_key + open_rel + "<string>".len();
    let Some(close_rel) = plist[open..].find("</string>") else {
        return plist.to_string();
    };
    let close = open + close_rel;
    let mut out = String::with_capacity(plist.len() + value.len());
    out.push_str(&plist[..open]);
    out.push_str(&escape_html(value));
    out.push_str(&plist[close..]);
    out
}

fn export_windows_zip(
    template_dir: &Path,
    out_dir: &Path,
    game_name: &str,
    bundle: &[u8],
    opened: &vn_core::bundle::Bundle,
    generated_credits: Option<&[u8]>,
) -> Result<PathBuf, ExportError> {
    let path = out_dir.join(format!("{game_name}-windows.zip"));
    let file = fs::File::create(&path).map_err(|error| io_error(&path, error))?;
    let mut zip = zip::ZipWriter::new(file);

    let exe = fs::read(template_dir.join("vn-player.exe"))
        .map_err(|error| io_error(&template_dir.join("vn-player.exe"), error))?;
    add_zip_entry(&mut zip, &format!("{game_name}.exe"), &exe, 0o755)?;
    add_zip_entry(&mut zip, "game.vnb", bundle, 0o644)?;
    add_license_entries(&mut zip, template_dir, opened, generated_credits)?;
    zip.finish().map_err(archive_error)?;
    Ok(path)
}

#[allow(clippy::too_many_arguments)]
fn export_web_zip(
    template_dir: &Path,
    out_dir: &Path,
    game_name: &str,
    title: &str,
    favicon: Option<(&str, &[u8])>,
    bundle: &[u8],
    opened: &vn_core::bundle::Bundle,
    generated_credits: Option<&[u8]>,
    loader: &WebLoaderConfig,
) -> Result<PathBuf, ExportError> {
    let path = out_dir.join(format!("{game_name}-web.zip"));
    let file = fs::File::create(&path).map_err(|error| io_error(&path, error))?;
    let mut zip = zip::ZipWriter::new(file);

    for name in [
        "index.html",
        "mq_js_bundle.js",
        "vn_localstorage.js",
        "vn_screenshot.js",
        "vn_preview.js",
        "vn_loader.js",
        "vn_bundle.js",
        "vn-player.wasm",
    ] {
        let source = template_dir.join(name);
        let mut bytes = fs::read(&source).map_err(|error| io_error(&source, error))?;
        if name == "index.html" {
            let html = String::from_utf8_lossy(&bytes).into_owned();
            let favicon_name = favicon.map(|(name, _)| name);
            bytes = configure_web_html(&html, title, favicon_name, Some(loader)).into_bytes();
        }
        add_zip_entry(&mut zip, name, &bytes, 0o644)?;
    }
    if let Some((name, bytes)) = favicon {
        add_zip_entry(&mut zip, name, bytes, 0o644)?;
    }
    add_zip_entry(&mut zip, "game.vnb", bundle, 0o644)?;
    add_license_entries(&mut zip, template_dir, opened, generated_credits)?;
    zip.finish().map_err(archive_error)?;
    Ok(path)
}

fn add_license_entries(
    zip: &mut zip::ZipWriter<fs::File>,
    template_dir: &Path,
    opened: &vn_core::bundle::Bundle,
    generated_credits: Option<&[u8]>,
) -> Result<(), ExportError> {
    for (name, bytes) in license_files(template_dir, opened, generated_credits)? {
        add_zip_entry(zip, &format!("licenses/{name}"), &bytes, 0o644)?;
    }
    Ok(())
}

fn add_zip_entry(
    zip: &mut zip::ZipWriter<fs::File>,
    name: &str,
    bytes: &[u8],
    mode: u32,
) -> Result<(), ExportError> {
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .unix_permissions(mode);
    zip.start_file(name, options).map_err(archive_error)?;
    zip.write_all(bytes).map_err(|error| ExportError::Archive {
        message: error.to_string(),
    })?;
    Ok(())
}

/// Licence files to ship. A build can contain two OFL fonts (the player's
/// built-in placeholder and the project's subset), so each gets its own licence
/// file with its own copyright line:
/// - `OFL-player-font.txt` from the template (the built-in font);
/// - `OFL-game-font.txt` from the bundle, when the project supplied a font.
///
/// Plus the player `THIRD_PARTY.txt` notices generated at template build time.
fn license_files(
    template_dir: &Path,
    opened: &vn_core::bundle::Bundle,
    generated_credits: Option<&[u8]>,
) -> Result<Vec<(String, Vec<u8>)>, ExportError> {
    let mut files = Vec::new();

    let player_ofl = template_dir.join("OFL.txt");
    if player_ofl.is_file() {
        files.push((
            "OFL-player-font.txt".to_string(),
            fs::read(&player_ofl).map_err(|error| io_error(&player_ofl, error))?,
        ));
    }
    if let Some(bytes) = opened.read(vn_core::bundle::FONT_LICENSE_PATH)? {
        files.push(("OFL-game-font.txt".to_string(), bytes));
    }

    // One licence per distinct custom theme font, named from the font stem.
    let mut notices_extra: Vec<String> = Vec::new();
    let mut has_credits = false;
    {
        let credits = match generated_credits {
            Some(bytes) => Some(bytes.to_vec()),
            None => match opened.read("CREDITS.md")? {
                Some(bytes) => Some(bytes),
                None => opened.read("ASSETS.md")?,
            },
        };
        if let Some(bytes) = credits {
            files.push(("CREDITS.md".to_string(), bytes));
            has_credits = true;
        }
        if let Some(theme) = opened.theme() {
            let mut by_path: std::collections::BTreeMap<String, (String, Vec<String>)> =
                std::collections::BTreeMap::new();
            let mut add_font = |path: &str, license: &str, label: String| {
                by_path
                    .entry(path.to_string())
                    .or_insert_with(|| (license.to_string(), Vec::new()))
                    .1
                    .push(label);
            };
            for (role, spec) in [
                ("dialogue", &theme.fonts.dialogue),
                ("name", &theme.fonts.name),
                ("ui", &theme.fonts.ui),
            ] {
                if let Some(spec) = spec {
                    add_font(&spec.path, &spec.license, role.to_string());
                    for (style, face) in [
                        ("bold", &spec.bold),
                        ("italic", &spec.italic),
                        ("bold italic", &spec.bold_italic),
                    ] {
                        if let Some(face) = face {
                            add_font(&face.path, &face.license, format!("{role} {style}"));
                        }
                    }
                }
            }
            for choice in &theme.fonts.player_choices {
                if let (Some(path), Some(license)) = (&choice.path, &choice.license) {
                    let label = format!("font choice {}", choice.id);
                    add_font(path, license, label.clone());
                    for (style, face) in [
                        ("bold", &choice.bold),
                        ("italic", &choice.italic),
                        ("bold italic", &choice.bold_italic),
                    ] {
                        if let Some(face) = face {
                            add_font(&face.path, &face.license, format!("{label} {style}"));
                        }
                    }
                }
            }
            let mut used_names = std::collections::BTreeSet::new();
            for (path, (license, labels)) in by_path {
                let licence = opened.read(&license)?.ok_or_else(|| ExportError::Font {
                    path: license.clone(),
                    message: "licence asset is missing from the bundle".into(),
                })?;
                let name = unique_font_licence_name(&path, &mut used_names);
                notices_extra.push(format!(
                    "font {path} — {name} — roles: {}",
                    labels.join(", ")
                ));
                files.push((name, licence));
            }
        }
    }

    let notices = template_dir.join("THIRD_PARTY.txt");
    if notices.is_file() {
        let mut bytes = fs::read(&notices).map_err(|error| io_error(&notices, error))?;
        if !notices_extra.is_empty() {
            bytes.extend_from_slice(b"\nTheme fonts:\n");
            for line in notices_extra {
                bytes.extend_from_slice(line.as_bytes());
                bytes.push(b'\n');
            }
        }
        if generated_credits.is_some() {
            bytes.extend_from_slice(b"\nAsset credits: see licenses/CREDITS.md.\n");
        } else if has_credits {
            bytes.extend_from_slice(
                b"\nAsset credits: see licenses/CREDITS.md (from the project's CREDITS.md or ASSETS.md).\n",
            );
        }
        files.push(("THIRD_PARTY.txt".to_string(), bytes));
    }
    Ok(files)
}

fn unique_font_licence_name(path: &str, used: &mut std::collections::BTreeSet<String>) -> String {
    let stem = Path::new(path)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("");
    let mut base = safe_file_name(stem);
    if base == "Game" {
        base = "font".to_string();
    }
    let mut name = format!("font-{base}.txt");
    let mut suffix = 2;
    while used.contains(&name) {
        name = format!("font-{base}-{suffix}.txt");
        suffix += 1;
    }
    used.insert(name.clone());
    name
}

/// Refuse players without metadata or older than the project format.
#[allow(clippy::too_many_arguments)]
pub fn check_template(
    templates_dir: &Path,
    target: ExportTarget,
    project_format: u32,
    project_theme: u32,
    project_animations: u32,
    project_screens: u32,
    project_hotspots: u32,
    project_achievements: u32,
    project_player_fonts: u32,
    project_placement: u32,
    project_character_placement: u32,
    project_sprite_layer: u32,
    project_caption_styling: u32,
    project_drawn_details: u32,
    project_hotspot_styling: u32,
    project_credits_styling: u32,
    project_credits_autoscroll: u32,
    project_control_sounds: u32,
    project_title_divider: u32,
    project_asset_credits_screen: u32,
    project_quick_tooltip_strings: u32,
    project_empty_slot_align: u32,
) -> Result<(), ExportError> {
    let template_dir = templates_dir.join(target.as_str());
    let path = template_dir.join(TEMPLATE_META_FILE);
    let mut layers = false;
    let message = match fs::read_to_string(&path) {
        Ok(text) => match serde_json::from_str::<TemplateMeta>(&text) {
            Ok(meta) if meta.format_version < project_format => Some(format!(
                "it supports format v{} but the project is v{}; player {}",
                meta.format_version, project_format, meta.player_version
            )),
            Ok(meta) if meta.theme_version < project_theme => Some(format!(
                "it supports theme v{} but the project theme is v{}; player {}",
                meta.theme_version, project_theme, meta.player_version
            )),
            Ok(meta) if meta.animations_version < project_animations => Some(format!(
                "it supports animations v{} but the project has animations v{}; player {}",
                meta.animations_version, project_animations, meta.player_version
            )),
            Ok(meta) if meta.screens_version < project_screens => Some(format!(
                "it supports screens v{} but the project has screens v{}; player {}",
                meta.screens_version, project_screens, meta.player_version
            )),
            Ok(meta) if meta.hotspots_version < project_hotspots => Some(format!(
                "it supports hotspots v{} but the project has hotspots v{}; player {}",
                meta.hotspots_version, project_hotspots, meta.player_version
            )),
            Ok(meta) if meta.achievements_version < project_achievements => Some(format!(
                "it supports achievements v{} but the project has achievements v{}; player {}",
                meta.achievements_version, project_achievements, meta.player_version
            )),
            Ok(meta) if meta.player_fonts_version < project_player_fonts => Some(format!(
                "it supports player fonts v{} but the project has player fonts v{}; player {}",
                meta.player_fonts_version, project_player_fonts, meta.player_version
            )),
            Ok(meta) if meta.placement_version < project_placement => Some(format!(
                "it supports placement v{} but the project uses theme placement v{}; player {}",
                meta.placement_version, project_placement, meta.player_version
            )),
            Ok(meta) if meta.character_placement_version < project_character_placement => {
                Some(format!(
                    "it supports character placement v{} but the project uses character placement v{}; player {}",
                    meta.character_placement_version,
                    project_character_placement,
                    meta.player_version
                ))
            }
            Ok(meta) if meta.sprite_layer_version < project_sprite_layer => {
                layers = true;
                Some(format!(
                    "it brings a character to the front when their emotion, place or size changes (the project keeps them in their layer); player {}",
                    meta.player_version
                ))
            }
            Ok(meta) if meta.caption_styling_version < project_caption_styling => Some(format!(
                "it supports caption styling v{} but the project uses caption styling v{}; player {}",
                meta.caption_styling_version, project_caption_styling, meta.player_version
            )),
            Ok(meta) if meta.drawn_details_version < project_drawn_details => Some(format!(
                "it supports drawn details v{} but the project uses drawn details v{}; player {}",
                meta.drawn_details_version, project_drawn_details, meta.player_version
            )),
            Ok(meta) if meta.hotspot_styling_version < project_hotspot_styling => Some(format!(
                "it supports hotspot styling v{} but the project uses hotspot styling v{}; player {}",
                meta.hotspot_styling_version, project_hotspot_styling, meta.player_version
            )),
            Ok(meta) if meta.credits_styling_version < project_credits_styling => Some(format!(
                "it supports credits styling v{} but the project uses credits styling v{}; player {}",
                meta.credits_styling_version, project_credits_styling, meta.player_version
            )),
            Ok(meta) if meta.credits_autoscroll_version < project_credits_autoscroll => {
                Some(format!(
                    "it supports credits autoscroll v{} but the project uses credits autoscroll v{}; player {}",
                    meta.credits_autoscroll_version,
                    project_credits_autoscroll,
                    meta.player_version
                ))
            }
            Ok(meta) if meta.control_sounds_version < project_control_sounds => Some(format!(
                "it supports control sounds v{} but the project uses control sounds v{}; player {}",
                meta.control_sounds_version, project_control_sounds, meta.player_version
            )),
            Ok(meta) if meta.title_divider_version < project_title_divider => Some(format!(
                "it supports the title divider v{} but the project uses title divider v{}; player {}",
                meta.title_divider_version, project_title_divider, meta.player_version
            )),
            Ok(meta) if meta.asset_credits_screen_version < project_asset_credits_screen => {
                Some(format!(
                    "it cannot show the asset authors page in the credits (the project turns on \"Show asset authors\"); player {}",
                    meta.player_version
                ))
            }
            Ok(meta) if meta.quick_tooltip_strings_version < project_quick_tooltip_strings => {
                Some(format!(
                    "it shows the quick menu tooltips only in English (the project changes their words); player {}",
                    meta.player_version
                ))
            }
            Ok(meta) if meta.empty_slot_align_version < project_empty_slot_align => {
                Some(format!(
                    "it cannot line up the empty save slots on the left (the project sets \"Empty slot label\" to Left); player {}",
                    meta.player_version
                ))
            }
            Ok(_) => None,
            Err(error) => Some(format!("`{}` is invalid: {error}", path.display())),
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Some(format!("`{}` is missing", path.display()))
        }
        Err(error) => Some(format!("cannot read `{}`: {error}", path.display())),
    };
    match message {
        Some(message) => Err(ExportError::OutdatedTemplate {
            target,
            path,
            message,
            layers,
        }),
        None => Ok(()),
    }
}

fn io_error(path: &Path, error: std::io::Error) -> ExportError {
    ExportError::Io {
        path: path.to_path_buf(),
        message: error.to_string(),
    }
}

fn archive_error(error: zip::result::ZipError) -> ExportError {
    ExportError::Archive {
        message: error.to_string(),
    }
}

/// File/folder-safe game name derived from the title.
pub fn safe_file_name(title: &str) -> String {
    let mut name = String::new();
    for character in title.trim().chars() {
        if character.is_control() || character.is_whitespace() || "/\\:*?\"<>|".contains(character)
        {
            name.push('_');
        } else {
            name.push(character);
        }
    }
    // Windows rejects trailing dots/spaces and reserved device names.
    let name = name.trim_matches('_').trim_end_matches(['.', ' ']);
    let reserved = {
        let upper = name.to_ascii_uppercase();
        let base = upper.split('.').next().unwrap_or("");
        matches!(base, "CON" | "PRN" | "AUX" | "NUL")
            || (base.len() == 4
                && (base.starts_with("COM") || base.starts_with("LPT"))
                && base.as_bytes()[3].is_ascii_digit()
                && base.as_bytes()[3] != b'0')
    };
    if name.is_empty() || name == "." || name == ".." || reserved {
        "Game".to_string()
    } else {
        name.to_string()
    }
}

/// Replace the page `<title>` with the game title (escaped for HTML).
pub fn set_html_title(html: &str, title: &str) -> String {
    let Some(start) = html.find("<title>") else {
        return html.to_string();
    };
    let Some(end_rel) = html[start..].find("</title>") else {
        return html.to_string();
    };
    let end = start + end_rel + "</title>".len();
    let mut out = String::with_capacity(html.len() + title.len());
    out.push_str(&html[..start]);
    out.push_str("<title>");
    out.push_str(&escape_html(title));
    out.push_str("</title>");
    out.push_str(&html[end..]);
    out
}

/// Colours and optional image for the web loading overlay, taken from the
/// theme: background from `title.background_color`, text from
/// `menus.heading.color`, bar/accent from `menus.button.normal.border.color`
/// when set, else `menus.button.hover.color`. Defaults: black + white.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WebLoaderTheme {
    pub background: String,
    pub text: String,
    pub accent: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct WebLoaderConfig {
    pub theme: WebLoaderTheme,
    pub image_data_url: Option<String>,
}

impl Default for WebLoaderTheme {
    fn default() -> Self {
        WebLoaderTheme {
            background: "#000000".into(),
            text: "#ffffff".into(),
            accent: "#ffffff".into(),
        }
    }
}

/// Largest `theme.title.background` file embedded in the web loader.
pub const WEB_LOADER_IMAGE_MAX_BYTES: usize = 300 * 1024;

fn nonempty_trimmed(value: &str) -> Option<String> {
    let value = value.trim();
    (!value.is_empty()).then(|| value.to_string())
}

pub fn web_loader_theme(theme: Option<&vn_core::theme::Theme>) -> WebLoaderTheme {
    let Some(theme) = theme else {
        return WebLoaderTheme::default();
    };
    let background =
        nonempty_trimmed(&theme.title.background_color).unwrap_or_else(|| "#000000".to_string());
    let text =
        nonempty_trimmed(&theme.menus.heading.color).unwrap_or_else(|| "#ffffff".to_string());
    let accent = theme
        .menus
        .button
        .normal
        .border
        .color
        .as_deref()
        .and_then(nonempty_trimmed)
        .or_else(|| nonempty_trimmed(&theme.menus.button.hover.color))
        .unwrap_or_else(|| "#ffffff".to_string());
    WebLoaderTheme {
        background,
        text,
        accent,
    }
}

fn web_loader_image_mime(path: &str) -> Option<&'static str> {
    let extension = path.rsplit('.').next()?.to_ascii_lowercase();
    match extension.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn web_loader_image_data_url(path: &str, bytes: &[u8]) -> Option<String> {
    let mime = web_loader_image_mime(path)?;
    Some(format!("data:{mime};base64,{}", base64_encode(bytes)))
}

fn set_loader_title(html: &str, title: &str) -> String {
    let marker = "id=\"vn-loading-title\"";
    let Some(id_pos) = html.find(marker) else {
        return html.to_string();
    };
    let Some(open_rel) = html[id_pos + marker.len()..].find('>') else {
        return html.to_string();
    };
    let text_start = id_pos + marker.len() + open_rel + 1;
    let Some(close_rel) = html[text_start..].find("</h1>") else {
        return html.to_string();
    };
    let text_end = text_start + close_rel;
    let mut out = String::with_capacity(html.len() + title.len());
    out.push_str(&html[..text_start]);
    out.push_str(&escape_html(title));
    out.push_str(&html[text_end..]);
    out
}

/// Black or white button text with the better contrast against `accent`
/// (WCAG relative luminance; black wins above L = 0.179).
pub fn loader_button_text(accent: &str) -> &'static str {
    fn linear(channel: u8) -> f64 {
        let c = channel as f64 / 255.0;
        if c <= 0.039_28 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    }
    let hex = accent.trim().trim_start_matches('#');
    let (r, g, b) = match hex.len() {
        6 => (
            u8::from_str_radix(&hex[0..2], 16),
            u8::from_str_radix(&hex[2..4], 16),
            u8::from_str_radix(&hex[4..6], 16),
        ),
        3 => (
            u8::from_str_radix(&hex[0..1], 16).map(|v| v * 17),
            u8::from_str_radix(&hex[1..2], 16).map(|v| v * 17),
            u8::from_str_radix(&hex[2..3], 16).map(|v| v * 17),
        ),
        _ => return "#ffffff",
    };
    let (Ok(r), Ok(g), Ok(b)) = (r, g, b) else {
        return "#ffffff";
    };
    let luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    if luminance > 0.179 {
        "#000000"
    } else {
        "#ffffff"
    }
}

fn web_loader_style(loader: &WebLoaderConfig) -> String {
    let image = match &loader.image_data_url {
        Some(url) => format!("url(\"{}\")", escape_html(url)),
        None => "none".to_string(),
    };
    format!(
        "<style id=\"vn-loader-theme\">:root{{--vn-loader-bg:{};--vn-loader-text:{};--vn-loader-accent:{};--vn-loader-button-text:{};--vn-loader-image:{};}}</style>\n",
        escape_html(&loader.theme.background),
        escape_html(&loader.theme.text),
        escape_html(&loader.theme.accent),
        loader_button_text(&loader.theme.accent),
        image
    )
}

/// Set the page title, favicon and (when given) the loading-overlay look.
pub fn configure_web_html(
    html: &str,
    title: &str,
    favicon: Option<&str>,
    loader: Option<&WebLoaderConfig>,
) -> String {
    let mut html = set_html_title(html, title);
    if let Some(loader) = loader {
        html = set_loader_title(&html, title);
        let style = web_loader_style(loader);
        if let Some(head_end) = html.find("</head>") {
            let mut out = String::with_capacity(html.len() + style.len());
            out.push_str(&html[..head_end]);
            out.push_str(&style);
            out.push_str(&html[head_end..]);
            html = out;
        }
    }
    match favicon {
        Some(name) => {
            let link = format!("<link rel=\"icon\" href=\"{}\">", escape_html(name));
            if html.contains("<link rel=\"icon\" href=\"data:,\"") {
                html.replace("<link rel=\"icon\" href=\"data:,\" />", &link)
                    .replace("<link rel=\"icon\" href=\"data:,\">", &link)
            } else if let Some(head_end) = html.find("</head>") {
                let mut out = String::with_capacity(html.len() + link.len());
                out.push_str(&html[..head_end]);
                out.push_str(&link);
                out.push('\n');
                out.push_str(&html[head_end..]);
                out
            } else {
                html
            }
        }
        None => html,
    }
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn screens_role(
    font: &Option<vn_core::theme::FontRole>,
    default: vn_core::theme::FontRole,
) -> vn_core::theme::FontRole {
    font.unwrap_or(default)
}

/// Text that is actually rendered with each font role (dialogue/name/ui),
/// derived from the theme's effective `TextStyle.font` per category.
fn rendered_role_text(project: &vn_core::Project, theme: &vn_core::theme::Theme) -> [String; 3] {
    use vn_core::theme::FontRole;
    fn role_index(role: FontRole) -> usize {
        match role {
            FontRole::Dialogue => 0,
            FontRole::Name => 1,
            FontRole::Ui => 2,
        }
    }
    fn style_role(style: &vn_core::theme::TextStyle, default: FontRole) -> FontRole {
        style.font.unwrap_or(default)
    }
    fn add(out: &mut [String; 3], role: FontRole, text: &str) {
        if !text.is_empty() {
            out[role_index(role)].push_str(text);
            out[role_index(role)].push('\n');
        }
    }

    let mut out: [String; 3] = Default::default();
    let menu_style = &theme.menus.button.text;
    let heading_style = &theme.menus.heading;
    let hint_style = &theme.menus.hint;
    let quick_style = &theme.quick_bar.button.text;

    // Title screen: project title, subtitle, title button labels.
    add(
        &mut out,
        style_role(&theme.title.title_text, FontRole::Ui),
        &project.meta.title,
    );
    add(
        &mut out,
        style_role(&theme.title.subtitle_text, FontRole::Ui),
        &theme.strings.title.subtitle,
    );
    for button in &theme.title.buttons {
        let label = button.label.clone().unwrap_or_else(|| match button.action {
            vn_core::theme::TitleAction::NewGame => theme.strings.menu.new_game.clone(),
            vn_core::theme::TitleAction::Continue => theme.strings.menu.r#continue.clone(),
            vn_core::theme::TitleAction::Load => theme.strings.menu.load.clone(),
            vn_core::theme::TitleAction::Settings => theme.strings.menu.settings.clone(),
            vn_core::theme::TitleAction::Extras => theme.strings.menu.extras.clone(),
            vn_core::theme::TitleAction::Help => theme.strings.menu.help.clone(),
            vn_core::theme::TitleAction::Credits => theme.strings.menu.credits.clone(),
            vn_core::theme::TitleAction::Quit => theme.strings.menu.quit.clone(),
        });
        add(
            &mut out,
            style_role(&theme.title.button.text, FontRole::Ui),
            &label,
        );
    }

    // Names: all character display names and every speaker name on a line.
    let name_style = &theme.dialogue.name.text;
    for character in project.characters.values() {
        add(
            &mut out,
            style_role(name_style, FontRole::Name),
            &character.display_name,
        );
    }

    // Scene titles appear in save-slot UI; lines/backlog use the dialogue font,
    // choice options their own button style.
    for scene in project.scenes.values() {
        add(&mut out, style_role(menu_style, FontRole::Ui), &scene.title);
    }

    let strings = &theme.strings;
    let menu_role = style_role(menu_style, FontRole::Ui);
    for text in [
        &strings.menu.load,
        &strings.menu.settings,
        &strings.menu.resume,
        &strings.menu.save,
        &strings.menu.backlog,
        &strings.menu.title,
        &strings.menu.back,
        &strings.menu.empty_slot,
        &strings.menu.achievements,
        &strings.menu.jukebox,
        &strings.menu.jukebox_now_playing,
        &strings.menu.jukebox_play,
        &strings.menu.jukebox_stop,
        &strings.menu.jukebox_prev,
        &strings.menu.jukebox_next,
        &strings.menu.jukebox_loop,
        &strings.settings.text_speed,
        &strings.settings.auto_advance,
        &strings.settings.auto_delay,
        &strings.settings.skip_unread,
        &strings.settings.music_volume,
        &strings.settings.sound_volume,
        &strings.toasts.quick_saved,
        &strings.toasts.nothing_to_load,
        &strings.toasts.loaded_quick_save,
        &strings.toasts.no_saved_game,
        &strings.toasts.saved_slot,
        &strings.toasts.empty_slot,
        &strings.toasts.screenshot_saved,
        &strings.toasts.screenshot_downloaded,
        &strings.toasts.screenshot_failed,
        &strings.toasts.fullscreen,
        &strings.toasts.windowed,
    ] {
        add(&mut out, menu_role, text);
    }
    for text in [
        &strings.headings.pause,
        &strings.headings.save_game,
        &strings.headings.load_game,
        &strings.headings.settings,
        &strings.headings.backlog,
    ] {
        add(&mut out, style_role(heading_style, FontRole::Ui), text);
    }
    add(&mut out, FontRole::Dialogue, &strings.headings.the_end);
    for text in [
        &strings.hints.backlog,
        &strings.hints.save,
        &strings.hints.load,
        &strings.hints.settings,
    ] {
        add(&mut out, style_role(hint_style, FontRole::Ui), text);
    }
    add(&mut out, FontRole::Dialogue, &strings.hints.end);

    for text in [
        &strings.quick.backlog,
        &strings.quick.skip,
        &strings.quick.auto,
        &strings.quick.save,
        &strings.quick.load,
        &strings.quick.quicksave,
        &strings.quick.quickload,
        &strings.quick.settings,
        &strings.quick.menu,
    ] {
        add(&mut out, style_role(quick_style, FontRole::Ui), text);
    }
    if theme.dialogue.mode == vn_core::theme::DialogueMode::Adv {
        let adv = &theme.dialogue.adv;
        let adv_role = style_role(&adv.text_style, FontRole::Dialogue);
        add(&mut out, adv_role, &adv.quote_open);
        add(&mut out, adv_role, &adv.quote_close);
        add(&mut out, adv_role, &adv.continue_indicator.glyph);
    }
    for button in &theme.quick_bar.buttons {
        if let Some(label) = &button.label {
            add(&mut out, style_role(quick_style, FontRole::Ui), label);
        }
    }

    out
}

/// Subset every custom theme font in `files` to all rendered text.
/// Coverage warnings use only the text actually drawn with that font's roles.
#[derive(Clone, Debug)]
struct FontChunk {
    role: String,
    font_override: Option<String>,
    bold: bool,
    italic: bool,
    text: String,
}

fn style_label(style: &str) -> &'static str {
    match style {
        "bold" => "bold",
        "italic" => "italic",
        "bold_italic" => "bold italic",
        _ => "bold",
    }
}

fn role_name(role: vn_core::theme::FontRole) -> String {
    match role {
        vn_core::theme::FontRole::Dialogue => "dialogue".into(),
        vn_core::theme::FontRole::Name => "name".into(),
        vn_core::theme::FontRole::Ui => "ui".into(),
    }
}

fn rich_font_chunks(project: &vn_core::Project, theme: &vn_core::theme::Theme) -> Vec<FontChunk> {
    use vn_core::theme::FontRole;
    let dialogue_role = role_name(theme.dialogue.text.font.unwrap_or(FontRole::Dialogue));
    let name_role = role_name(theme.dialogue.name.text.font.unwrap_or(FontRole::Name));
    let choice_role = role_name(theme.choices.button.text.font.unwrap_or(FontRole::Dialogue));
    let mut chunks = Vec::new();
    fn add_rich(chunks: &mut Vec<FontChunk>, base: &str, text: &str) {
        for run in vn_core::rich::parse(text).runs {
            if run.text.is_empty() {
                continue;
            }
            chunks.push(FontChunk {
                role: base.to_string(),
                font_override: run.font.clone(),
                bold: run.bold,
                italic: run.italic,
                text: run.text,
            });
        }
    }
    for scene in project.scenes.values() {
        for step in &scene.steps {
            match step {
                vn_core::Step::Line {
                    speaker,
                    text,
                    presentation,
                    caption_style,
                    ..
                } => {
                    let base_role = if *presentation == vn_core::model::LinePresentation::Caption {
                        let style_id = caption_style.as_deref().unwrap_or("default");
                        theme
                            .captions
                            .styles
                            .get(style_id)
                            .and_then(|style| style.font)
                            .map(role_name)
                            .unwrap_or_else(|| dialogue_role.clone())
                    } else {
                        dialogue_role.clone()
                    };
                    add_rich(&mut chunks, &base_role, text);
                    if let Some(speaker) = speaker {
                        let resolved = project
                            .character(speaker)
                            .map(|character| character.display_name.as_str())
                            .unwrap_or(speaker);
                        chunks.push(FontChunk {
                            role: name_role.clone(),
                            font_override: None,
                            bold: false,
                            italic: false,
                            text: resolved.to_string(),
                        });
                    }
                }
                vn_core::Step::Choice { options, .. } => {
                    for option in options {
                        add_rich(&mut chunks, &choice_role, &option.label);
                    }
                }
                _ => {}
            }
        }
        if let vn_core::Exit::Choice { options } = &scene.exit {
            for option in options {
                add_rich(&mut chunks, &choice_role, &option.text);
            }
        }
    }
    chunks
}

fn font_spec_from_choice(
    choice: &vn_core::theme::PlayerFontChoice,
) -> Option<vn_core::theme::FontSpec> {
    let path = choice.path.as_ref()?;
    Some(vn_core::theme::FontSpec {
        path: path.clone(),
        license: choice.license.clone().unwrap_or_default(),
        bold: choice.bold.clone(),
        italic: choice.italic.clone(),
        bold_italic: choice.bold_italic.clone(),
    })
}

fn collect_all_theme_font_paths(
    theme: &vn_core::theme::Theme,
) -> std::collections::BTreeSet<String> {
    let mut paths = std::collections::BTreeSet::new();
    let mut add_spec = |spec: &vn_core::theme::FontSpec| {
        paths.insert(spec.path.clone());
        for face in [&spec.bold, &spec.italic, &spec.bold_italic]
            .into_iter()
            .flatten()
        {
            paths.insert(face.path.clone());
        }
    };
    for spec in [&theme.fonts.dialogue, &theme.fonts.name, &theme.fonts.ui]
        .into_iter()
        .flatten()
    {
        add_spec(spec);
    }
    for choice in &theme.fonts.player_choices {
        if let Some(spec) = font_spec_from_choice(choice) {
            add_spec(&spec);
        }
    }
    paths
}

/// Subset every custom theme font/face/player-choice to all rendered text.
/// Coverage is per font/face; missing bold/italic faces produce faux warnings.
fn subset_theme_fonts(
    files: &mut BTreeMap<String, Vec<u8>>,
    theme: &vn_core::theme::Theme,
    project: &vn_core::Project,
) -> Result<Vec<Issue>, ExportError> {
    use std::collections::BTreeSet;

    let dialogue = theme.fonts.dialogue.as_ref();
    let name = theme.fonts.name.as_ref().or(dialogue);
    let ui = theme.fonts.ui.as_ref().or(dialogue);
    let role_spec = |role: &str| -> Option<vn_core::theme::FontSpec> {
        match role {
            "dialogue" => dialogue.cloned(),
            "name" => name.cloned(),
            "ui" => ui.cloned(),
            other => theme
                .fonts
                .player_choices
                .iter()
                .find(|choice| choice.id == other)
                .and_then(font_spec_from_choice),
        }
    };

    // Subsetting covers every rendered character with rich tags stripped.
    let parsed_screens = files
        .get(vn_core::screens::SCREENS_FILE)
        .and_then(|bytes| std::str::from_utf8(bytes).ok())
        .and_then(|text| vn_core::screens::Screens::from_json(text).ok());
    let mut full_text = crate::collect_font_text_with_theme(project, Some(theme));
    if let Some(screens) = &parsed_screens {
        full_text.push_str(&screens.collect_text());
    }
    full_text.push_str(crate::UI_TEXT);
    let chars: BTreeSet<char> = full_text.chars().filter(|c| !c.is_control()).collect();
    let subset_text: String = chars.iter().collect();

    // Role-driven UI/plain text plus rich runs for lines/choices.
    let rendered = rendered_role_text(project, theme);
    let mut chunks: Vec<FontChunk> = Vec::new();
    for (index, role) in ["dialogue", "name", "ui"].into_iter().enumerate() {
        if !rendered[index].is_empty() {
            chunks.push(FontChunk {
                role: role.to_string(),
                font_override: None,
                bold: false,
                italic: false,
                text: rendered[index].clone(),
            });
        }
    }
    if let Some(screens) = &parsed_screens {
        use vn_core::theme::FontRole;
        let add = |chunks: &mut Vec<FontChunk>, role: FontRole, text: &str| {
            chunks.push(FontChunk {
                role: role_name(role),
                font_override: None,
                bold: false,
                italic: false,
                text: text.to_string(),
            });
        };
        let splash_role = screens_role(&theme.splash.text.font, FontRole::Ui);
        for entry in &screens.splash {
            add(&mut chunks, splash_role, &entry.text);
        }
        for section in &screens.help {
            add(
                &mut chunks,
                screens_role(&theme.help.row.key_style.font, FontRole::Ui),
                &section.title,
            );
            for row in &section.rows {
                add(
                    &mut chunks,
                    screens_role(&theme.help.row.key_style.font, FontRole::Ui),
                    &row.keys,
                );
                add(
                    &mut chunks,
                    screens_role(&theme.help.row.action_style.font, FontRole::Ui),
                    &row.action,
                );
            }
        }
        for section in &screens.credits {
            add(
                &mut chunks,
                screens_role(&theme.extras.credits.heading_style.font, FontRole::Ui),
                &section.title,
            );
            for block in &section.sections {
                add(
                    &mut chunks,
                    screens_role(&theme.extras.credits.heading_style.font, FontRole::Ui),
                    &block.heading,
                );
                add(
                    &mut chunks,
                    screens_role(&theme.extras.credits.body_style.font, FontRole::Ui),
                    &block.body,
                );
            }
        }
        for track in &screens.jukebox.tracks {
            add(
                &mut chunks,
                screens_role(&theme.extras.jukebox.now_playing_style.font, FontRole::Ui),
                &track.title,
            );
        }
        for achievement in &screens.achievements {
            add(
                &mut chunks,
                screens_role(
                    &theme.extras.achievements.card.title_style.font,
                    FontRole::Ui,
                ),
                &achievement.title,
            );
            add(
                &mut chunks,
                screens_role(
                    &theme.extras.achievements.card.preview_style.font,
                    FontRole::Ui,
                ),
                &achievement.description,
            );
        }
        add(
            &mut chunks,
            screens_role(
                &theme.extras.achievements.card.title_style.font,
                FontRole::Ui,
            ),
            &theme.extras.achievements.locked_text,
        );
    }
    chunks.extend(rich_font_chunks(project, theme));

    // Per font/face coverage: route each run by {font=...} and bold/italic.
    let mut coverage: BTreeMap<String, (BTreeSet<String>, String)> = BTreeMap::new();
    let mut faux: BTreeSet<(String, String)> = BTreeSet::new();
    let mut builtin_faux: BTreeSet<(String, String)> = BTreeSet::new();
    for chunk in &chunks {
        if chunk.text.is_empty() {
            continue;
        }
        let requested = chunk
            .font_override
            .as_deref()
            .unwrap_or(chunk.role.as_str());
        let mut targets: Vec<(vn_core::theme::FontSpec, String)> = Vec::new();
        if let Some(spec) = role_spec(requested) {
            targets.push((spec, requested.to_string()));
        } else if matches!(requested, "dialogue" | "name" | "ui") {
            let style_key = match (chunk.bold, chunk.italic) {
                (true, true) => Some("bold_italic"),
                (true, false) => Some("bold"),
                (false, true) => Some("italic"),
                (false, false) => None,
            };
            if let Some(style_key) = style_key {
                builtin_faux.insert((requested.to_string(), style_key.to_string()));
            }
        }
        if matches!(requested, "dialogue" | "name" | "ui") {
            for choice in &theme.fonts.player_choices {
                if choice
                    .roles
                    .iter()
                    .any(|role| role_name(*role) == requested)
                {
                    if let Some(spec) = font_spec_from_choice(choice) {
                        targets.push((spec, format!("font choice {}", choice.id)));
                    }
                }
            }
        }
        for (spec, label) in targets {
            let style = match (chunk.bold, chunk.italic) {
                (true, true) => Some(("bold_italic", spec.bold_italic.as_ref())),
                (true, false) => Some(("bold", spec.bold.as_ref())),
                (false, true) => Some(("italic", spec.italic.as_ref())),
                (false, false) => None,
            };
            let (path, label) = if let Some((style, face)) = style {
                if let Some(face) = face {
                    (face.path.clone(), format!("{label} {}", style_label(style)))
                } else {
                    faux.insert((spec.path.clone(), style.to_string()));
                    (
                        spec.path.clone(),
                        format!("{label} (faux {})", style_label(style)),
                    )
                }
            } else {
                (spec.path.clone(), label)
            };
            let entry = coverage.entry(path).or_default();
            entry.0.insert(label);
            entry.1.push_str(&chunk.text);
            entry.1.push('\n');
        }
    }

    let mut warnings = Vec::new();
    for (role, style) in builtin_faux {
        let label = style_label(&style);
        warnings.push(Issue {
            severity: Severity::Warning,
            kind: IssueKind::FontFallback,
            reason: Some("faux_builtin".into()),
            scene: None,
            step: None,
            field: "fonts".into(),
            params: [
                ("field".to_string(), "fonts".to_string()),
                ("value".to_string(), role.clone()),
                ("reason".to_string(), "faux_builtin".to_string()),
                ("style".to_string(), style),
            ]
            .into(),
            message: format!(
                "Built-in {role} font has no {label} face; faux {label} will be used."
            ),
            target: FixTarget::theme_field("fonts"),
        });
    }
    for (path, style) in faux {
        warnings.push(Issue {
            severity: Severity::Warning,
            kind: IssueKind::FontFallback,
            reason: Some("faux".into()),
            scene: None,
            step: None,
            field: "fonts".into(),
            params: [
                ("field".to_string(), "fonts".to_string()),
                ("value".to_string(), path.clone()),
                ("reason".to_string(), "faux".to_string()),
                ("style".to_string(), style.clone()),
            ]
            .into(),
            message: format!(
                "Custom font \"{path}\" has no {} face; faux {} will be used.",
                style_label(&style),
                style_label(&style)
            ),
            target: FixTarget::theme_field("fonts"),
        });
    }
    for (path, (labels, text)) in &coverage {
        let bytes = files.get(path).ok_or_else(|| ExportError::Font {
            path: path.clone(),
            message: "theme references a font that is not in the project assets".into(),
        })?;
        let coverable =
            crate::coverable_codepoints(bytes).map_err(|message| ExportError::Font {
                path: path.clone(),
                message,
            })?;
        let mut missing: Vec<char> = text
            .chars()
            .filter(|c| !c.is_control() && !coverable.contains(&(*c as u32)))
            .collect();
        missing.sort_unstable();
        missing.dedup();
        if !missing.is_empty() {
            let roles = labels.iter().cloned().collect::<Vec<_>>().join(", ");
            let list: Vec<String> = missing.iter().take(8).map(|c| format!("\"{c}\"")).collect();
            warnings.push(Issue {
                severity: Severity::Warning,
                kind: IssueKind::UnrenderableCharacters,
                reason: None,
                scene: None,
                step: None,
                field: "fonts".into(),
                params: [
                    ("field".to_string(), "fonts".to_string()),
                    ("value".to_string(), path.clone()),
                ]
                .into(),
                message: format!(
                    "Custom font \"{path}\" (roles: {roles}) cannot render: {}{}",
                    list.join(", "),
                    if missing.len() > 8 { "…" } else { "" }
                ),
                target: FixTarget::theme_field("fonts"),
            });
        }
    }

    for path in collect_all_theme_font_paths(theme) {
        let bytes = files.get(&path).ok_or_else(|| ExportError::Font {
            path: path.clone(),
            message: "theme references a font that is not in the project assets".into(),
        })?;
        let subset = crate::font::subset_font_for_text(bytes, &subset_text).map_err(|message| {
            ExportError::Font {
                path: path.clone(),
                message,
            }
        })?;
        files.insert(path, subset);
    }
    // Warn when custom player typefaces add more than ~2 MB to the bundle.
    let mut choice_paths = std::collections::BTreeSet::new();
    for choice in &theme.fonts.player_choices {
        if let Some(spec) = font_spec_from_choice(choice) {
            choice_paths.insert(spec.path);
            for face in [spec.bold, spec.italic, spec.bold_italic]
                .into_iter()
                .flatten()
            {
                choice_paths.insert(face.path);
            }
        }
    }
    let choice_bytes: usize = choice_paths
        .iter()
        .filter_map(|path| files.get(path).map(Vec::len))
        .sum();
    if choice_bytes > 2 * 1024 * 1024 {
        warnings.push(Issue {
            severity: Severity::Warning,
            kind: IssueKind::ThemeValue,
            reason: Some("player_font_size".into()),
            scene: None,
            step: None,
            field: "fonts.player_choices".into(),
            params: [
                ("field".to_string(), "fonts.player_choices".to_string()),
                ("value".to_string(), choice_bytes.to_string()),
                (
                    "reason".to_string(),
                    "player_font_size".to_string(),
                ),
            ]
            .into(),
            message: format!(
                "Player font choices add {:.1} MB of font data; consider fewer choices or lighter fonts.",
                choice_bytes as f64 / (1024.0 * 1024.0)
            ),
            target: FixTarget::theme_field("fonts.player_choices"),
        });
    }
    Ok(warnings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_names_are_filesystem_friendly() {
        assert_eq!(safe_file_name("The Rooftop"), "The_Rooftop");
        assert_eq!(safe_file_name("a/b:c"), "a_b_c");
        assert_eq!(safe_file_name("   "), "Game");
        assert_eq!(safe_file_name("Крыша"), "Крыша");
        assert_eq!(safe_file_name(".."), "Game");
        assert_eq!(safe_file_name("."), "Game");
        assert_eq!(safe_file_name("CON"), "Game");
        assert_eq!(safe_file_name("con.txt"), "Game");
        assert_eq!(safe_file_name("NUL "), "Game");
        assert_eq!(safe_file_name("Game..."), "Game");
    }

    #[test]
    fn html_title_is_replaced_and_escaped() {
        let html = "<head><title>old</title></head>";
        assert_eq!(
            set_html_title(html, "A & B"),
            "<head><title>A &amp; B</title></head>"
        );
        assert_eq!(set_html_title("<head></head>", "X"), "<head></head>");
    }

    #[test]
    fn web_loader_theme_maps_theme_colours_with_black_white_defaults() {
        let defaults = web_loader_theme(None);
        assert_eq!(
            defaults,
            WebLoaderTheme {
                background: "#000000".into(),
                text: "#ffffff".into(),
                accent: "#ffffff".into(),
            }
        );
        let mut theme = vn_core::theme::Theme::default();
        theme.title.background_color = "#112233".into();
        theme.menus.heading.color = "#445566".into();
        theme.menus.button.normal.border.color = Some("#778899".into());
        let mapped = web_loader_theme(Some(&theme));
        assert_eq!(mapped.background, "#112233");
        assert_eq!(mapped.text, "#445566");
        assert_eq!(mapped.accent, "#778899");
        theme.menus.button.normal.border.color = None;
        theme.menus.button.hover.color = "#abcdef".into();
        assert_eq!(web_loader_theme(Some(&theme)).accent, "#abcdef");
    }

    #[test]
    fn web_loader_title_is_escaped_in_page_and_overlay() {
        let html = "<html><head><title>old</title></head><body><h1 id=\"vn-loading-title\">VN-Maker</h1></body></html>";
        let loader = WebLoaderConfig {
            theme: WebLoaderTheme {
                background: "#000000".into(),
                text: "#ffffff".into(),
                accent: "#ff00ff".into(),
            },
            image_data_url: Some("data:image/png;base64,AAAA".into()),
        };
        let title = "<script>alert(\"x\")</script> & 'quoted'";
        let out = configure_web_html(html, title, None, Some(&loader));
        assert!(!out.contains("<script>alert"), "{out}");
        assert!(
            out.contains(
                "<title>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; 'quoted'</title>"
            ),
            "{out}"
        );
        assert!(out.contains("id=\"vn-loading-title\">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; 'quoted'</h1>"), "{out}");
        assert!(out.contains("--vn-loader-bg:#000000"), "{out}");
        assert!(out.contains("--vn-loader-accent:#ff00ff"), "{out}");
        assert!(out.contains("--vn-loader-button-text:#000000"), "{out}");
        assert!(
            out.contains("--vn-loader-image:url(\"data:image/png;base64,AAAA\")"),
            "{out}"
        );
    }

    #[test]
    fn reload_button_text_contrasts_with_light_and_dark_accents() {
        assert_eq!(loader_button_text("#ffffff"), "#000000");
        assert_eq!(loader_button_text("#ffe9b0"), "#000000");
        assert_eq!(loader_button_text("#ff9f43"), "#000000");
        assert_eq!(loader_button_text("#000000"), "#ffffff");
        assert_eq!(loader_button_text("#1a0e18"), "#ffffff");
        assert_eq!(loader_button_text("#6a3a2a"), "#ffffff");
        assert_eq!(loader_button_text("#abc"), "#000000");
        assert_eq!(loader_button_text("#333"), "#ffffff");
        assert_eq!(loader_button_text("not-a-colour"), "#ffffff");
    }

    #[test]
    fn base64_encodes_loading_images() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
        assert_eq!(
            web_loader_image_data_url("assets/bg.PNG", b"abc").as_deref(),
            Some("data:image/png;base64,YWJj")
        );
        assert_eq!(web_loader_image_data_url("assets/bg.bmp", b"abc"), None);
    }

    #[test]
    fn plist_string_values_are_replaced() {
        let plist = "<plist><dict>\
            <key>CFBundleExecutable</key><string>vn-player</string>\
            <key>CFBundleName</key><string>VN-Maker Game</string>\
            </dict></plist>";
        let out = set_plist_string(plist, "CFBundleExecutable", "My Game");
        assert!(out.contains("<key>CFBundleExecutable</key><string>My Game</string>"));
        let out = set_plist_string(&out, "CFBundleName", "A & B");
        assert!(out.contains("<key>CFBundleName</key><string>A &amp; B</string>"));
        assert_eq!(set_plist_string(plist, "Missing", "x"), plist);
    }

    #[test]
    fn target_parsing() {
        assert_eq!(ExportTarget::parse("linux"), Some(ExportTarget::Linux));
        assert_eq!(ExportTarget::parse("win"), Some(ExportTarget::Windows));
        assert_eq!(ExportTarget::parse("wasm"), Some(ExportTarget::Web));
        assert_eq!(ExportTarget::parse("mac"), Some(ExportTarget::Macos));
        assert_eq!(ExportTarget::parse("beos"), None);
    }
}

#[cfg(test)]
mod app_error_tests {
    use super::*;
    use vn_core::issues::FixTarget;

    #[test]
    fn export_errors_map_to_stable_app_error_codes_and_targets() {
        let validation = ExportError::Validation {
            errors: vec![Issue {
                severity: Severity::Error,
                kind: IssueKind::MissingAsset,
                reason: None,
                scene: Some("start".into()),
                step: Some(0),
                field: "asset".into(),
                message: "raw".into(),
                params: Default::default(),
                target: FixTarget::story_field("start", Some(0), None, "asset"),
            }],
        };
        let app = validation.to_app_error();
        assert_eq!(app.code, "export.validation");
        assert_eq!(app.params.get("count").map(String::as_str), Some("1"));
        assert_eq!(
            app.target.as_deref(),
            Some(&FixTarget::story_field("start", Some(0), None, "asset"))
        );
        assert!(app.details.as_deref().unwrap().contains("problem"));

        let outdated = ExportError::OutdatedTemplate {
            target: ExportTarget::Linux,
            path: PathBuf::from("/tmp/templates/linux/template.json"),
            message: "it supports format v7 but the project is v8; player 0.1.0".into(),
            layers: false,
        };
        let app = outdated.to_app_error();
        assert_eq!(app.code, "export.outdated_template");
        assert!(matches!(
            app.target.as_deref(),
            Some(FixTarget::ExportTarget { target: _, action: Some(action) })
                if action == "build_templates" || action == "reinstall"
        ));
        assert!(app.details.as_deref().unwrap().contains("format v7"));

        let missing = ExportError::MissingTemplate {
            target: ExportTarget::Web,
            path: PathBuf::from("/tmp/templates/web/vn-player.wasm"),
        };
        let app = missing.to_app_error();
        assert_eq!(app.code, "export.missing_templates");
        assert!(app.details.as_deref().unwrap().contains("vn-player.wasm"));

        let write = ExportError::Io {
            path: PathBuf::from("/tmp/out.zip"),
            message: "disk full".into(),
        };
        let app = write.to_app_error();
        assert_eq!(app.code, "export.write");
        assert!(app.details.as_deref().unwrap().contains("/tmp/out.zip"));
    }
}
