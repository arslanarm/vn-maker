//! Stable issue codes, structured parameters and where-to-fix targets.
//!
//! Every editor-visible validation issue carries a stable dot code
//! (`kind` or `kind.reason`), structured `params` and a [`FixTarget`] that the
//! editor can turn into a jump. `ISSUE_CODE_MANIFEST` is the single generated
//! list guards iterate over; `message` on [`crate::validate::Issue`] remains a
//! legacy English/CLI fallback and is not the localized UI text.

use serde::{Deserialize, Serialize};

use crate::validate::IssueKind;

/// What kind of place a [`FixTarget`] points at (used by the manifest guard and
/// by the editor's target handler table in P3).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum FixTargetKind {
    StoryField,
    StoryScene,
    ThemeField,
    ThemeReset,
    ScreensField,
    ScreensElement,
    Asset,
    ProjectField,
    ExportTarget,
    ProjectFolder,
    None,
}

/// Where the artist can fix an issue. The editor maps each variant to an
/// existing jump/focus mechanism; the main error text never shows raw paths.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
#[cfg_attr(feature = "ts", ts(rename_all_fields = "camelCase"))]
pub enum FixTarget {
    StoryField {
        scene_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        step_id: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        step_index: Option<usize>,
        field: String,
    },
    StoryScene {
        scene_id: String,
    },
    ThemeField {
        path: String,
    },
    ThemeReset,
    ScreensField {
        path: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        element_id: Option<String>,
    },
    ScreensElement {
        element_id: String,
    },
    Asset {
        asset_path: String,
        /// A Library filter to turn on as well: `no_licence` (the "No
        /// licence" chip) for `asset_missing_licence`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        filter: Option<String>,
    },
    ProjectField {
        field: String,
    },
    ExportTarget {
        target: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        action: Option<String>,
    },
    ProjectFolder,
    None {
        reason: String,
    },
}

impl Default for FixTarget {
    fn default() -> Self {
        FixTarget::None {
            reason: "global".into(),
        }
    }
}

impl FixTarget {
    pub fn story_field(
        scene_id: impl Into<String>,
        step_index: Option<usize>,
        step_id: Option<String>,
        field: impl Into<String>,
    ) -> Self {
        FixTarget::StoryField {
            scene_id: scene_id.into(),
            step_id,
            step_index,
            field: field.into(),
        }
    }

    pub fn story_scene(scene_id: impl Into<String>) -> Self {
        FixTarget::StoryScene {
            scene_id: scene_id.into(),
        }
    }

    pub fn theme_field(path: impl Into<String>) -> Self {
        FixTarget::ThemeField { path: path.into() }
    }

    pub fn screens_field(path: impl Into<String>, element_id: Option<String>) -> Self {
        FixTarget::ScreensField {
            path: path.into(),
            element_id,
        }
    }

    pub fn asset(asset_path: impl Into<String>) -> Self {
        FixTarget::Asset {
            asset_path: asset_path.into(),
            filter: None,
        }
    }

    /// The Library on `asset_path` with a filter on (`no_licence`).
    pub fn asset_filtered(asset_path: impl Into<String>, filter: impl Into<String>) -> Self {
        FixTarget::Asset {
            asset_path: asset_path.into(),
            filter: Some(filter.into()),
        }
    }

    pub fn project_field(field: impl Into<String>) -> Self {
        FixTarget::ProjectField {
            field: field.into(),
        }
    }

    pub fn export_target(target: impl Into<String>, action: Option<&str>) -> Self {
        FixTarget::ExportTarget {
            target: target.into(),
            action: action.map(str::to_string),
        }
    }

    pub fn none(reason: impl Into<String>) -> Self {
        FixTarget::None {
            reason: reason.into(),
        }
    }

    pub fn kind(&self) -> FixTargetKind {
        match self {
            FixTarget::StoryField { .. } => FixTargetKind::StoryField,
            FixTarget::StoryScene { .. } => FixTargetKind::StoryScene,
            FixTarget::ThemeField { .. } => FixTargetKind::ThemeField,
            FixTarget::ThemeReset => FixTargetKind::ThemeReset,
            FixTarget::ScreensField { .. } => FixTargetKind::ScreensField,
            FixTarget::ScreensElement { .. } => FixTargetKind::ScreensElement,
            FixTarget::Asset { .. } => FixTargetKind::Asset,
            FixTarget::ProjectField { .. } => FixTargetKind::ProjectField,
            FixTarget::ExportTarget { .. } => FixTargetKind::ExportTarget,
            FixTarget::ProjectFolder => FixTargetKind::ProjectFolder,
            FixTarget::None { .. } => FixTargetKind::None,
        }
    }

    pub fn is_none(&self) -> bool {
        matches!(self, FixTarget::None { .. })
    }
}

/// One code in the stable manifest (en/ru text catalogs in the editor must
/// cover every entry).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct IssueCodeManifestEntry {
    pub code: String,
    /// Present for validation issues; absent for host/AppError codes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<IssueKind>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub target_kind: FixTargetKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct IssueCodeSpec {
    pub code: &'static str,
    /// `None` for non-issue host/AppError codes.
    pub kind: Option<IssueKind>,
    pub reason: Option<&'static str>,
    pub target_kind: FixTargetKind,
}

impl IssueCodeSpec {
    pub const fn kind(kind: IssueKind, code: &'static str, target_kind: FixTargetKind) -> Self {
        Self {
            code,
            kind: Some(kind),
            reason: None,
            target_kind,
        }
    }

    pub const fn reason(
        kind: IssueKind,
        code: &'static str,
        reason: &'static str,
        target_kind: FixTargetKind,
    ) -> Self {
        Self {
            code,
            kind: Some(kind),
            reason: Some(reason),
            target_kind,
        }
    }

    pub const fn app(code: &'static str, target_kind: FixTargetKind) -> Self {
        Self {
            code,
            kind: None,
            reason: None,
            target_kind,
        }
    }
}

/// Default where-to-fix target for an issue produced by validation. Producers
/// with more context (export, theme reset, asset import) can override it.
pub fn default_target(
    kind: IssueKind,
    scene: Option<&str>,
    step_id: Option<String>,
    step_index: Option<usize>,
    field: &str,
    params: &std::collections::BTreeMap<String, String>,
) -> FixTarget {
    use FixTarget as T;
    use IssueKind as K;
    match kind {
        K::ThemeValue if field == "theme" => T::ThemeReset,
        K::ThemeValue
        | K::ThemeMissingAsset
        | K::ThemeInvalidAssetPath
        | K::ThemeMissingFontLicense
        | K::FontFallback => T::theme_field(field),
        K::AnimationInvalid | K::AnimationFrames | K::AnimatedGifRaw => {
            let path = params.get("path").map(String::as_str).unwrap_or(field);
            T::asset(path)
        }
        K::ScreensInvalid => T::screens_field(field, None),
        K::MissingCredits => match params.get("reason").map(String::as_str) {
            Some("author") | Some("licence_text") => {
                T::asset(params.get("asset").map(String::as_str).unwrap_or(field))
            }
            // The file is gone: the editor offers "Remove entry" instead of a jump.
            Some("unknown_asset") => T::none("credit_entry"),
            _ => T::ProjectFolder,
        },
        K::AssetMissingLicence => T::asset_filtered(
            params.get("asset").map(String::as_str).unwrap_or(field),
            "no_licence",
        ),
        K::EmptyScene => match scene {
            Some(scene) => T::story_scene(scene),
            None => T::project_field(field),
        },
        K::MissingStartScene => T::project_field("start_scene"),
        K::InvalidGameId => T::project_field("game_id"),
        K::UnreachableScene | K::Cycle => match scene {
            Some(scene) => T::story_scene(scene),
            None => T::project_field(field),
        },
        _ => match scene {
            Some(scene) => {
                if step_index.is_some() || !field.is_empty() {
                    T::story_field(scene, step_index, step_id, field)
                } else {
                    T::story_scene(scene)
                }
            }
            None => T::project_field(field),
        },
    }
}

/// Documented codes whose target may fall back to `none` when the player did
/// not report a concrete asset path (runtime/global warnings only).
pub const NONE_TARGET_EXCEPTIONS: &[(&str, &str)] = &[
    (
        "missing_asset.runtime_warning",
        "generic runtime warnings have no concrete asset path",
    ),
    (
        "missing_asset.runtime_audio_missing",
        "audio decoder warnings may have no single failed asset",
    ),
    (
        "missing_credits.unknown_asset",
        "the file is gone; the editor offers \"Remove entry\" instead of a jump",
    ),
];

/// Every stable issue code (`kind` and `kind.reason`) with its target kind.
/// Guard tests assert uniqueness and that every code has en/ru text + a target.
pub const ISSUE_CODE_MANIFEST: &[IssueCodeSpec] = &[
    IssueCodeSpec::kind(
        IssueKind::MissingStartScene,
        "missing_start_scene",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InvalidId,
        "invalid_id",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InvalidGameId,
        "invalid_game_id",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::kind(
        IssueKind::DuplicateId,
        "duplicate_id",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::kind(
        IssueKind::UnreachableScene,
        "unreachable_scene",
        FixTargetKind::StoryScene,
    ),
    IssueCodeSpec::kind(IssueKind::DeadEnd, "dead_end", FixTargetKind::StoryScene),
    IssueCodeSpec::kind(IssueKind::Cycle, "cycle", FixTargetKind::StoryScene),
    IssueCodeSpec::kind(
        IssueKind::MissingAsset,
        "missing_asset",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InvalidAssetPath,
        "invalid_asset_path",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::UnknownCharacter,
        "unknown_character",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::UnknownExpression,
        "unknown_expression",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::UnknownVariable,
        "unknown_variable",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::UnknownVariable,
        "unknown_variable.unset",
        "unset",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::VariableName,
        "variable_name",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::VariableName,
        "variable_name.empty",
        "empty",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::VariableName,
        "variable_name.too_long",
        "too_long",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::VariableName,
        "variable_name.duplicate",
        "duplicate",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::kind(
        IssueKind::TypeMismatch,
        "type_mismatch",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::UnrenderableCharacters,
        "unrenderable_characters",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::MissingCredits,
        "missing_credits",
        FixTargetKind::ProjectFolder,
    ),
    IssueCodeSpec::reason(
        IssueKind::MissingCredits,
        "missing_credits.author",
        "author",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::MissingCredits,
        "missing_credits.licence_text",
        "licence_text",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::MissingCredits,
        "missing_credits.unknown_asset",
        "unknown_asset",
        FixTargetKind::None,
    ),
    IssueCodeSpec::kind(
        IssueKind::AnimationInvalid,
        "animation_invalid",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::kind(
        IssueKind::AnimationFrames,
        "animation_frames",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::kind(
        IssueKind::AnimatedGifRaw,
        "animated_gif_raw",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::kind(
        IssueKind::ScreensInvalid,
        "screens_invalid",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::kind(
        IssueKind::SceneEffectValue,
        "scene_effect_value",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InsertInvalidId,
        "insert_invalid_id",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InsertMissingAsset,
        "insert_missing_asset",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InsertInvalidAssetPath,
        "insert_invalid_asset_path",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InsertUnknownStyle,
        "insert_unknown_style",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InsertValue,
        "insert_value",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::InsertEmptyShow,
        "insert_empty_show",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::CaptionUnknownStyle,
        "caption_unknown_style",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::CaptionStyleIgnored,
        "caption_style_ignored",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::CaptionSpeakerForbidden,
        "caption_speaker_forbidden",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::TransitionInvalid,
        "transition_invalid",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::CharacterPlacement,
        "character_placement.x",
        "x",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::CharacterPlacement,
        "character_placement.y",
        "y",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::CharacterPlacement,
        "character_placement.scale",
        "scale",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::HotspotInvalid,
        "hotspot_invalid",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::RichTextSyntax,
        "rich_text_syntax",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::RichTextUnknownTag,
        "rich_text_unknown_tag",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextUnknownTag,
        "rich_text_unknown_tag.unknown_tag",
        "unknown_tag",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::TextControlInChoice,
        "text_control_in_choice",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::kind(
        IssueKind::FontFallback,
        "font_fallback",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::kind(
        IssueKind::ThemeValue,
        "theme_value",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::kind(
        IssueKind::ThemeMissingAsset,
        "theme_missing_asset",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::kind(
        IssueKind::ThemeInvalidAssetPath,
        "theme_invalid_asset_path",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::kind(
        IssueKind::ThemeMissingFontLicense,
        "theme_missing_font_license",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::kind(
        IssueKind::EmptyScene,
        "empty_scene",
        FixTargetKind::StoryScene,
    ),
    IssueCodeSpec::kind(
        IssueKind::AssetMissingLicence,
        "asset_missing_licence",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.version",
        "version",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.invalid_id",
        "invalid_id",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.duplicate_id",
        "duplicate_id",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.empty_text",
        "empty_text",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.text_too_long",
        "text_too_long",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.invalid_path",
        "invalid_path",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.missing_asset",
        "missing_asset",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.unknown_variable",
        "unknown_variable",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.bool_ordering",
        "bool_ordering",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.value_type",
        "value_type",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.empty_section",
        "empty_section",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.unlocks_immediately",
        "unlocks_immediately",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.unknown_achievement",
        "unknown_achievement",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.unknown_extra",
        "unknown_extra",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ScreensInvalid,
        "screens_invalid.range",
        "range",
        FixTargetKind::ScreensField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.hotspots_and_views",
        "hotspots_and_views",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.view_count",
        "view_count",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.view_id",
        "view_id",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.duplicate_view",
        "duplicate_view",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.view_background",
        "view_background",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.view_camera",
        "view_camera",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.view_nav",
        "view_nav",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.hotspot_count",
        "hotspot_count",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.hotspot_id",
        "hotspot_id",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.duplicate_hotspot",
        "duplicate_hotspot",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.area_target_xor",
        "area_target_xor",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.rect_bounds",
        "rect_bounds",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.polygon_points",
        "polygon_points",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.polygon_bounds",
        "polygon_bounds",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.polygon_self_intersection",
        "polygon_self_intersection",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.unknown_target",
        "unknown_target",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.hover_image",
        "hover_image",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.required_goto",
        "required_goto",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.missing_target",
        "missing_target",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.empty_examine",
        "empty_examine",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.examine_step",
        "examine_step",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.examine_nested",
        "examine_nested",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.missing_then",
        "missing_then",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.empty_hotspots",
        "empty_hotspots",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.no_required",
        "no_required",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.conditional_required",
        "conditional_required",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.all_conditional",
        "all_conditional",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.all_hidden",
        "all_hidden",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.tiny_target",
        "tiny_target",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.overlap",
        "overlap",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::HotspotInvalid,
        "hotspot_invalid.aspect_outside",
        "aspect_outside",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TransitionInvalid,
        "transition_invalid.kind",
        "kind",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TransitionInvalid,
        "transition_invalid.duration",
        "duration",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TransitionInvalid,
        "transition_invalid.wait",
        "wait",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TransitionInvalid,
        "transition_invalid.scale",
        "scale",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TransitionInvalid,
        "transition_invalid.phase",
        "phase",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TransitionInvalid,
        "transition_invalid.color",
        "color",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TransitionInvalid,
        "transition_invalid.direction",
        "direction",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TransitionInvalid,
        "transition_invalid.continue_transition",
        "continue_transition",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.unmatched_brace",
        "unmatched_brace",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.tag_count",
        "tag_count",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.invalid_tag",
        "invalid_tag",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.closing_value",
        "closing_value",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.unexpected_close",
        "unexpected_close",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.mismatched_close",
        "mismatched_close",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.depth",
        "depth",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.nested_motion",
        "nested_motion",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextSyntax,
        "rich_text_syntax.unclosed",
        "unclosed",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.unexpected_value",
        "unexpected_value",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.invalid_color",
        "invalid_color",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.invalid_size",
        "invalid_size",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.invalid_font",
        "invalid_font",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.unknown_font",
        "unknown_font",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.invalid_wait",
        "invalid_wait",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.invalid_speed",
        "invalid_speed",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.invalid_shake",
        "invalid_shake",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::RichTextBadValue,
        "rich_text_bad_value.invalid_wave",
        "invalid_wave",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.range",
        "range",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.color",
        "color",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.aspect",
        "aspect",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.too_long",
        "too_long",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.control_chars",
        "control_chars",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.empty",
        "empty",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.duplicate",
        "duplicate",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.extension",
        "extension",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.count",
        "count",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.min",
        "min",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.enum",
        "enum",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.not_allowed",
        "not_allowed",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.max_slots",
        "max_slots",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.storage",
        "storage",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.unused_tab",
        "unused_tab",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.omitted",
        "omitted",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.placeholder",
        "placeholder",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.parse",
        "parse",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.loader_image",
        "loader_image",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::ThemeValue,
        "theme_value.player_font_size",
        "player_font_size",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.parse",
        "parse",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.path",
        "path",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.version",
        "version",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.scale",
        "scale",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.source_path",
        "source_path",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.fps",
        "fps",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.collision",
        "collision",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.missing_animation",
        "missing_animation",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.not_animation",
        "not_animation",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationInvalid,
        "animation_invalid.missing_sidecar",
        "missing_sidecar",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.empty_frames",
        "empty_frames",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.frame_count",
        "frame_count",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.frame_count_warning",
        "frame_count_warning",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.frame_size",
        "frame_size",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.frame_size_mismatch",
        "frame_size_mismatch",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.delays_length",
        "delays_length",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.delays_empty",
        "delays_empty",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.delay_range",
        "delay_range",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.loop_start",
        "loop_start",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.rest_frame",
        "rest_frame",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.unreadable_frame",
        "unreadable_frame",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimationFrames,
        "animation_frames.budget",
        "budget",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::AnimatedGifRaw,
        "animated_gif_raw.raw_gif",
        "raw_gif",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::FontFallback,
        "font_fallback.detail",
        "detail",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::FontFallback,
        "font_fallback.faux",
        "faux",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::FontFallback,
        "font_fallback.faux_builtin",
        "faux_builtin",
        FixTargetKind::ThemeField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InvalidId,
        "invalid_id.start_scene",
        "start_scene",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InvalidId,
        "invalid_id.scene_id",
        "scene_id",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InvalidId,
        "invalid_id.character_id",
        "character_id",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InvalidId,
        "invalid_id.variable_id",
        "variable_id",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InvalidId,
        "invalid_id.step_id",
        "step_id",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::DeadEnd,
        "dead_end.no_options",
        "no_options",
        FixTargetKind::StoryScene,
    ),
    IssueCodeSpec::reason(
        IssueKind::DeadEnd,
        "dead_end.only_conditional",
        "only_conditional",
        FixTargetKind::StoryScene,
    ),
    IssueCodeSpec::reason(
        IssueKind::DeadEnd,
        "dead_end.missing_target",
        "missing_target",
        FixTargetKind::StoryScene,
    ),
    IssueCodeSpec::reason(
        IssueKind::DeadEnd,
        "dead_end.unset_target",
        "unset_target",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::DeadEnd,
        "dead_end.steps_after_jump",
        "steps_after_jump",
        FixTargetKind::StoryScene,
    ),
    IssueCodeSpec::reason(
        IssueKind::UnknownCharacter,
        "unknown_character.insert_character",
        "insert_character",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::UnknownExpression,
        "unknown_expression.talk",
        "talk",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::UnknownExpression,
        "unknown_expression.insert_expression",
        "insert_expression",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TypeMismatch,
        "type_mismatch.default",
        "default",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TypeMismatch,
        "type_mismatch.bool_ordering",
        "bool_ordering",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TypeMismatch,
        "type_mismatch.value",
        "value",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TypeMismatch,
        "type_mismatch.camera_zoom",
        "camera_zoom",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TypeMismatch,
        "type_mismatch.camera_focus",
        "camera_focus",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TypeMismatch,
        "type_mismatch.camera_focus_clamped",
        "camera_focus_clamped",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TypeMismatch,
        "type_mismatch.shake_strength",
        "shake_strength",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TypeMismatch,
        "type_mismatch.shake_duration",
        "shake_duration",
        FixTargetKind::ProjectField,
    ),
    IssueCodeSpec::reason(
        IssueKind::SceneEffectValue,
        "scene_effect_value.blur",
        "blur",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::SceneEffectValue,
        "scene_effect_value.dim",
        "dim",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::SceneEffectValue,
        "scene_effect_value.tint",
        "tint",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::SceneEffectValue,
        "scene_effect_value.tint_strength",
        "tint_strength",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::SceneEffectValue,
        "scene_effect_value.desaturate",
        "desaturate",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::SceneEffectValue,
        "scene_effect_value.duration",
        "duration",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertInvalidId,
        "insert_invalid_id.insert_id",
        "insert_id",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.asset_and_character",
        "asset_and_character",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.missing_expression",
        "missing_expression",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.position",
        "position",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.width",
        "width",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.height",
        "height",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.kind",
        "kind",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.duration",
        "duration",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.scale",
        "scale",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.phase",
        "phase",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.color",
        "color",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertValue,
        "insert_value.direction",
        "direction",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertUnknownStyle,
        "insert_unknown_style.unknown_style",
        "unknown_style",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertMissingAsset,
        "insert_missing_asset.missing_asset",
        "missing_asset",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertInvalidAssetPath,
        "insert_invalid_asset_path.invalid_path",
        "invalid_path",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::InsertEmptyShow,
        "insert_empty_show.empty_show",
        "empty_show",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::CaptionUnknownStyle,
        "caption_unknown_style.unknown_style",
        "unknown_style",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::CaptionStyleIgnored,
        "caption_style_ignored.ignored",
        "ignored",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::CaptionSpeakerForbidden,
        "caption_speaker_forbidden.caption_speaker",
        "caption_speaker",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::TextControlInChoice,
        "text_control_in_choice.control_in_choice",
        "control_in_choice",
        FixTargetKind::StoryField,
    ),
    IssueCodeSpec::reason(
        IssueKind::Cycle,
        "cycle.runtime_stuck",
        "runtime_stuck",
        FixTargetKind::StoryScene,
    ),
    IssueCodeSpec::reason(
        IssueKind::MissingAsset,
        "missing_asset.runtime_warning",
        "runtime_warning",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::MissingAsset,
        "missing_asset.runtime_image_failed",
        "runtime_image_failed",
        FixTargetKind::Asset,
    ),
    IssueCodeSpec::reason(
        IssueKind::MissingAsset,
        "missing_asset.runtime_audio_missing",
        "runtime_audio_missing",
        FixTargetKind::Asset,
    ),
    // Host/editor error codes (no IssueKind; rendered by presentError).
    IssueCodeSpec::app("format.missing_project", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("format.parse", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("format.serialize", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("format.unexpected_file", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("format.id_mismatch", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("format.invalid_id", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("format.unsupported_version", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("format.migration", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("io.open", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("io.save", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("io.read", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("io.write", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("io.reveal", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("style.too_large", FixTargetKind::None),
    IssueCodeSpec::app("style.parse", FixTargetKind::None),
    IssueCodeSpec::app("style.newer_version", FixTargetKind::None),
    IssueCodeSpec::app("style.forbidden_key", FixTargetKind::None),
    IssueCodeSpec::app("style.exists", FixTargetKind::None),
    IssueCodeSpec::app("style.io", FixTargetKind::None),
    IssueCodeSpec::app("style.missing_asset", FixTargetKind::None),
    IssueCodeSpec::app("style.cancelled", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.not_kind", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.not_font_or_licence", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.not_font", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.font_broken", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.font_too_big", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.licence_is_font", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.licence_not_text", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.exists", FixTargetKind::Asset),
    IssueCodeSpec::app("asset.import.unsafe_path", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.empty", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.font_required", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.licence_required", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.invalid_name", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.unsupported_source", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.bad_frame", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.mixed_frames", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.video_unsupported", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.undecodable", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.too_many_files", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.invalid_animation", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.failed", FixTargetKind::None),
    IssueCodeSpec::app("asset.import.source_unreadable", FixTargetKind::None),
    IssueCodeSpec::app("asset.rename.exists", FixTargetKind::Asset),
    IssueCodeSpec::app("asset.rename.invalid_name", FixTargetKind::Asset),
    IssueCodeSpec::app("asset.rename.not_kind", FixTargetKind::Asset),
    IssueCodeSpec::app("asset.rename.unsafe_path", FixTargetKind::Asset),
    IssueCodeSpec::app("asset.delete.unsafe_path", FixTargetKind::Asset),
    IssueCodeSpec::app("asset.delete.failed", FixTargetKind::Asset),
    IssueCodeSpec::app("asset.read.failed", FixTargetKind::Asset),
    IssueCodeSpec::app("recovery.too_large", FixTargetKind::None),
    IssueCodeSpec::app("recovery.write_failed", FixTargetKind::None),
    IssueCodeSpec::app("recovery.other_window", FixTargetKind::None),
    IssueCodeSpec::app("recovery.invalid", FixTargetKind::None),
    IssueCodeSpec::app("recovery.clear_failed", FixTargetKind::None),
    IssueCodeSpec::app("project.create.exists", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("project.create.invalid_title", FixTargetKind::ProjectFolder),
    IssueCodeSpec::app("project.open_first", FixTargetKind::None),
    IssueCodeSpec::app("preview.start", FixTargetKind::ProjectField),
    IssueCodeSpec::app("preview.template_missing", FixTargetKind::ExportTarget),
    IssueCodeSpec::app("preview.validation", FixTargetKind::None),
    IssueCodeSpec::app("tutorial.missing_resource", FixTargetKind::None),
    IssueCodeSpec::app("tutorial.io", FixTargetKind::None),
    IssueCodeSpec::app("tutorial.validation", FixTargetKind::None),
    IssueCodeSpec::app("example.missing_resource", FixTargetKind::None),
    IssueCodeSpec::app("example.io", FixTargetKind::None),
    IssueCodeSpec::app("example.validation", FixTargetKind::None),
    IssueCodeSpec::app("preview.invalid_snapshot", FixTargetKind::None),
    IssueCodeSpec::app("preview.invalid_generation", FixTargetKind::None),
    IssueCodeSpec::app("preview.internal", FixTargetKind::None),
    IssueCodeSpec::app("export.validation", FixTargetKind::None),
    IssueCodeSpec::app("export.outdated_template", FixTargetKind::ExportTarget),
    IssueCodeSpec::app(
        "export.outdated_template_layers",
        FixTargetKind::ExportTarget,
    ),
    IssueCodeSpec::app("export.missing_templates", FixTargetKind::ExportTarget),
    IssueCodeSpec::app("export.write", FixTargetKind::None),
    IssueCodeSpec::app("template.build_unavailable", FixTargetKind::None),
    IssueCodeSpec::app("template.unknown_target", FixTargetKind::None),
    IssueCodeSpec::app("template.macos_ci", FixTargetKind::None),
    IssueCodeSpec::app("template.build_script_missing", FixTargetKind::None),
    IssueCodeSpec::app("export.build_busy", FixTargetKind::None),
    IssueCodeSpec::app("export.build_start_failed", FixTargetKind::None),
    IssueCodeSpec::app("export.build_failed", FixTargetKind::None),
    IssueCodeSpec::app("export.unknown_target", FixTargetKind::None),
    IssueCodeSpec::app("export.busy", FixTargetKind::None),
    IssueCodeSpec::app("export.none_yet", FixTargetKind::None),
    IssueCodeSpec::app("export.output_missing", FixTargetKind::None),
    IssueCodeSpec::app("export.no_parent", FixTargetKind::None),
    IssueCodeSpec::app("export.open_failed", FixTargetKind::None),
    IssueCodeSpec::app("export.font_unreadable", FixTargetKind::None),
    IssueCodeSpec::app("app.unknown", FixTargetKind::None),
];

/// One non-issue host/editor error code in the stable manifest.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppErrorCodeManifestEntry {
    pub code: String,
    pub target_kind: FixTargetKind,
}

pub fn app_error_code_manifest() -> Vec<AppErrorCodeManifestEntry> {
    ISSUE_CODE_MANIFEST
        .iter()
        .filter(|spec| spec.kind.is_none())
        .map(|spec| AppErrorCodeManifestEntry {
            code: spec.code.to_string(),
            target_kind: spec.target_kind,
        })
        .collect()
}

/// Owned manifest for serialization to the editor / tests.
pub fn issue_code_manifest() -> Vec<IssueCodeManifestEntry> {
    ISSUE_CODE_MANIFEST
        .iter()
        .map(|spec| IssueCodeManifestEntry {
            code: spec.code.to_string(),
            kind: spec.kind,
            reason: spec.reason.map(str::to_string),
            target_kind: spec.target_kind,
        })
        .collect()
}

/// Stable dot code for a producer's `(kind, reason)` pair.
pub fn issue_code(kind: IssueKind, reason: Option<&str>) -> String {
    match reason {
        Some(reason) if !reason.is_empty() => format!("{}.{reason}", kind.as_str()),
        _ => kind.as_str().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::validate::Severity;
    use std::collections::BTreeSet;

    #[test]
    fn insert_family_does_not_claim_unreachable_transition_reasons() {
        // Insert transitions use TransitionContext::Insert; wait/continue_transition
        // are only emitted for scene/background/choice transitions.
        for reason in ["wait", "continue_transition"] {
            let code = format!("insert_value.{reason}");
            assert!(
                ISSUE_CODE_MANIFEST.iter().all(|entry| entry.code != code),
                "`{code}` must not be in the manifest until insert validation can emit it"
            );
        }
    }

    #[test]
    fn app_error_manifest_has_unique_codes() {
        let mut seen = BTreeSet::new();
        for entry in ISSUE_CODE_MANIFEST
            .iter()
            .filter(|entry| entry.kind.is_none())
        {
            assert!(
                seen.insert(entry.code),
                "duplicate app error code `{}`",
                entry.code
            );
        }
    }

    #[test]
    fn issue_code_manifest_has_unique_codes_and_target_kinds() {
        let mut seen = BTreeSet::new();
        for entry in ISSUE_CODE_MANIFEST {
            assert!(
                seen.insert(entry.code),
                "duplicate issue code `{}`",
                entry.code
            );
            if let Some(kind) = entry.kind {
                assert_eq!(
                    issue_code(kind, entry.reason),
                    entry.code,
                    "manifest code must match kind/reason for {}",
                    entry.code
                );
                if entry.target_kind == FixTargetKind::None {
                    assert!(
                        NONE_TARGET_EXCEPTIONS
                            .iter()
                            .any(|(code, reason)| *code == entry.code && !reason.is_empty()),
                        "manifest code `{}` has no documented none-target exception",
                        entry.code
                    );
                }
            } else {
                assert!(entry.reason.is_none());
                assert!(entry.code.contains('.'));
            }
        }
        for (code, reason) in NONE_TARGET_EXCEPTIONS {
            assert!(
                !reason.is_empty(),
                "none-target exception `{code}` needs a reason"
            );
            let entry = ISSUE_CODE_MANIFEST
                .iter()
                .find(|entry| entry.code == *code)
                .unwrap_or_else(|| panic!("none-target exception `{code}` is not in the manifest"));
            let expected = match *code {
                "missing_asset.runtime_warning" | "missing_asset.runtime_audio_missing" => {
                    FixTargetKind::Asset
                }
                _ => FixTargetKind::None,
            };
            assert_eq!(
                entry.target_kind, expected,
                "none-target exception `{code}` has the wrong primary target kind"
            );
        }
        for kind in ALL_ISSUE_KINDS {
            let base = kind.as_str().to_string();
            assert!(
                ISSUE_CODE_MANIFEST.iter().any(|entry| {
                    entry.kind == Some(kind) && entry.code == base && entry.reason.is_none()
                }),
                "manifest is missing base kind `{base}`"
            );
        }
    }

    #[test]
    fn every_manifest_code_has_a_non_none_default_target() {
        let params = std::collections::BTreeMap::new();
        for entry in ISSUE_CODE_MANIFEST {
            let Some(kind) = entry.kind else { continue };
            let target = default_target(
                kind,
                Some("start"),
                Some("s1".into()),
                Some(0),
                "field",
                &params,
            );
            assert!(!target.is_none(), "no target for {}", entry.code);
            let _ = entry.target_kind;
        }
    }

    #[test]
    fn detection_issues_carry_reason_target_and_params() {
        // Theme range.
        let theme = crate::theme::Theme::from_json(r#"{"screen":{"base_width":9999}}"#).unwrap();
        let theme_issues = crate::theme::validate(&theme, &crate::AssetIndex::new());
        let range = theme_issues
            .iter()
            .find(|issue| issue.code() == "theme_value.range")
            .expect("theme range issue");
        assert_eq!(range.reason.as_deref(), Some("range"));
        assert_eq!(range.target, FixTarget::theme_field("screen.base_width"));
        assert_eq!(range.params.get("min").map(String::as_str), Some("640"));
        assert_eq!(range.params.get("value").map(String::as_str), Some("9999"));

        // Screens missing asset.
        let screens = crate::screens::Screens::from_json(
            r#"{"screens_version":1,"jukebox":{"tracks":[{"id":"t","title":"T","asset":"assets/audio/missing.ogg"}]}}"#,
        )
        .unwrap();
        let mut project_files = std::collections::BTreeMap::new();
        project_files.insert(
            "project.json".to_string(),
            r#"{"format_version":7,"title":"T","start_scene":"s","variables":[]}"#.to_string(),
        );
        let project = crate::Project::from_files(project_files).unwrap();
        let screen_issues = crate::screens::validate(&screens, &project, &crate::AssetIndex::new());
        let missing = screen_issues
            .iter()
            .find(|issue| issue.code() == "screens_invalid.missing_asset")
            .expect("screens missing asset issue");
        assert_eq!(
            missing.target,
            FixTarget::screens_field("jukebox.tracks[0].asset", None)
        );
        assert_eq!(
            missing.params.get("asset").map(String::as_str),
            Some("assets/audio/missing.ogg")
        );

        // Animation version.
        let anim = crate::animation::validate_animation_with_dims(
            "assets/images/a.anim.json",
            r#"{"animation_version":2,"source":{"kind":"file","path":"assets/images/a.webp"}}"#,
            None,
        );
        let version = anim
            .iter()
            .find(|issue| issue.code() == "animation_invalid.version")
            .expect("animation version issue");
        assert_eq!(
            version.target,
            FixTarget::asset("assets/images/a.anim.json")
        );
        assert_eq!(version.params.get("actual").map(String::as_str), Some("2"));

        // Story: missing asset, rich text and transition issues.
        let mut files: std::collections::BTreeMap<String, String> =
            std::collections::BTreeMap::new();
        files.insert(
            "project.json".into(),
            r#"{"format_version":7,"title":"T","game_id":"t","start_scene":"start","variables":[]}"#.into(),
        );
        files.insert(
            "scenes/start.json".into(),
            r#"{"id":"start","title":"Start","graph_pos":{"x":0.0,"y":0.0},"steps":[
                {"type":"background","id":"s1","asset":"assets/images/missing.png"},
                {"type":"line","id":"s2","text":"{b}x{/i}"}
            ],"enter_transition":{"kind":"fade","duration_ms":99999},"exit":{"type":"end"}}"#
                .into(),
        );
        let project = crate::Project::from_files(files).unwrap();
        let story = crate::validate(&project, &crate::AssetIndex::new());
        let asset = story
            .iter()
            .find(|issue| issue.kind == crate::IssueKind::MissingAsset)
            .expect("missing asset issue");
        assert_eq!(
            asset.target,
            FixTarget::story_field("start", Some(0), Some("s1".into()), "asset")
        );
        assert_eq!(
            asset.params.get("asset").map(String::as_str),
            Some("assets/images/missing.png")
        );
        let rich = story
            .iter()
            .find(|issue| issue.kind == crate::IssueKind::RichTextSyntax)
            .expect("rich text issue");
        assert!(rich.reason.is_some());
        assert_eq!(
            rich.target,
            FixTarget::story_field("start", Some(1), Some("s2".into()), "text")
        );
        let transition = story
            .iter()
            .find(|issue| issue.code() == "transition_invalid.duration")
            .expect("transition duration issue");
        assert_eq!(
            transition.target,
            FixTarget::story_field("start", None, None, "enter_transition")
        );
        assert_eq!(transition.severity, Severity::Error);
    }

    const ALL_ISSUE_KINDS: [IssueKind; 43] = [
        IssueKind::MissingStartScene,
        IssueKind::InvalidId,
        IssueKind::InvalidGameId,
        IssueKind::DuplicateId,
        IssueKind::UnreachableScene,
        IssueKind::DeadEnd,
        IssueKind::Cycle,
        IssueKind::MissingAsset,
        IssueKind::InvalidAssetPath,
        IssueKind::UnknownCharacter,
        IssueKind::UnknownExpression,
        IssueKind::UnknownVariable,
        IssueKind::VariableName,
        IssueKind::TypeMismatch,
        IssueKind::UnrenderableCharacters,
        IssueKind::MissingCredits,
        IssueKind::AnimationInvalid,
        IssueKind::AnimationFrames,
        IssueKind::AnimatedGifRaw,
        IssueKind::ScreensInvalid,
        IssueKind::SceneEffectValue,
        IssueKind::InsertInvalidId,
        IssueKind::InsertMissingAsset,
        IssueKind::InsertInvalidAssetPath,
        IssueKind::InsertUnknownStyle,
        IssueKind::InsertValue,
        IssueKind::InsertEmptyShow,
        IssueKind::CaptionUnknownStyle,
        IssueKind::CaptionStyleIgnored,
        IssueKind::CaptionSpeakerForbidden,
        IssueKind::TransitionInvalid,
        IssueKind::HotspotInvalid,
        IssueKind::RichTextSyntax,
        IssueKind::RichTextUnknownTag,
        IssueKind::RichTextBadValue,
        IssueKind::TextControlInChoice,
        IssueKind::FontFallback,
        IssueKind::ThemeValue,
        IssueKind::ThemeMissingAsset,
        IssueKind::ThemeInvalidAssetPath,
        IssueKind::ThemeMissingFontLicense,
        IssueKind::EmptyScene,
        IssueKind::AssetMissingLicence,
    ];
}
