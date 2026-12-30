//! Project validation for the editor's problems panel.
//!
//! I/O-free: the caller supplies the set of existing asset paths
//! ([`AssetIndex`]); the core never lists files. Every [`Issue`] carries a
//! severity, a machine-usable location (`scene` + optional `step` + `field`) and
//! a stable, plain-language message an artist can act on.
#![allow(clippy::needless_borrows_for_generic_args)]

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::issues::{default_target, issue_code, FixTarget};
use crate::model::{
    is_valid_game_id, is_valid_id, Condition, Effect, Exit, Hotspot, HotspotThen, Project, Scene,
    Step, StepThen, Value, VariableKind,
};

/// How serious an issue is. `Error` breaks the game; `Warning` still runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum Severity {
    Warning,
    Error,
}

impl Severity {
    pub fn as_str(self) -> &'static str {
        match self {
            Severity::Warning => "warning",
            Severity::Error => "error",
        }
    }
}

impl fmt::Display for Severity {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// The kind of problem, for grouping/filtering in the editor.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum IssueKind {
    MissingStartScene,
    InvalidId,
    InvalidGameId,
    DuplicateId,
    UnreachableScene,
    DeadEnd,
    Cycle,
    MissingAsset,
    InvalidAssetPath,
    UnknownCharacter,
    UnknownExpression,
    UnknownVariable,
    /// Variable display `name` is empty, too long or duplicated.
    VariableName,
    TypeMismatch,
    UnrenderableCharacters,
    /// Assets exist but the project has no CREDITS.md/ASSETS.md.
    MissingCredits,
    /// Animation sidecar metadata is invalid.
    AnimationInvalid,
    /// Animation frames violate size/count/timing rules.
    AnimationFrames,
    /// A raw animated GIF should be imported as an animation asset.
    AnimatedGifRaw,
    /// `screens.json` content has an invalid id, asset, reference or value.
    ScreensInvalid,
    /// `scene_effect` value is outside its allowed range/format.
    SceneEffectValue,
    /// Insert id is invalid.
    InsertInvalidId,
    /// Insert image asset is missing.
    InsertMissingAsset,
    /// Insert image asset path is invalid.
    InsertInvalidAssetPath,
    /// Insert refers to an unknown theme style.
    InsertUnknownStyle,
    /// Insert step has an invalid field/transition.
    InsertValue,
    /// Insert show has neither an asset nor a linked character.
    InsertEmptyShow,
    /// Caption line refers to an unknown caption style.
    CaptionUnknownStyle,
    /// Box line sets `caption_style` (ignored with a warning).
    CaptionStyleIgnored,
    /// Caption line has a speaker (forbidden).
    CaptionSpeakerForbidden,
    /// Transition value/context is invalid.
    TransitionInvalid,
    /// Character show placement (`position.x`/`position.y`) or `scale` out of range.
    CharacterPlacement,
    /// Hotspots step/area/target/views/required invalid.
    HotspotInvalid,
    /// Rich text has malformed braces/nesting.
    RichTextSyntax,
    /// Rich text uses an unknown tag name.
    RichTextUnknownTag,
    /// Rich text tag has an invalid value.
    RichTextBadValue,
    /// A choice label contains a timing control tag.
    TextControlInChoice,
    /// Export-only: the exporter fell back to a font that cannot render all text.
    FontFallback,
    ThemeValue,
    ThemeMissingAsset,
    ThemeInvalidAssetPath,
    ThemeMissingFontLicense,
    /// A scene with nothing to show: no steps and no choice or branch to end it.
    EmptyScene,
    /// Files the game uses that have no licence (format v10 per-asset credits):
    /// one grouped warning.
    AssetMissingLicence,
}

impl IssueKind {
    pub fn as_str(self) -> &'static str {
        match self {
            IssueKind::MissingStartScene => "missing_start_scene",
            IssueKind::InvalidId => "invalid_id",
            IssueKind::InvalidGameId => "invalid_game_id",
            IssueKind::DuplicateId => "duplicate_id",
            IssueKind::UnreachableScene => "unreachable_scene",
            IssueKind::DeadEnd => "dead_end",
            IssueKind::Cycle => "cycle",
            IssueKind::MissingAsset => "missing_asset",
            IssueKind::InvalidAssetPath => "invalid_asset_path",
            IssueKind::UnknownCharacter => "unknown_character",
            IssueKind::UnknownExpression => "unknown_expression",
            IssueKind::UnknownVariable => "unknown_variable",
            IssueKind::VariableName => "variable_name",
            IssueKind::TypeMismatch => "type_mismatch",
            IssueKind::UnrenderableCharacters => "unrenderable_characters",
            IssueKind::MissingCredits => "missing_credits",
            IssueKind::AnimationInvalid => "animation_invalid",
            IssueKind::AnimationFrames => "animation_frames",
            IssueKind::AnimatedGifRaw => "animated_gif_raw",
            IssueKind::ScreensInvalid => "screens_invalid",
            IssueKind::SceneEffectValue => "scene_effect_value",
            IssueKind::InsertInvalidId => "insert_invalid_id",
            IssueKind::InsertMissingAsset => "insert_missing_asset",
            IssueKind::InsertInvalidAssetPath => "insert_invalid_asset_path",
            IssueKind::InsertUnknownStyle => "insert_unknown_style",
            IssueKind::InsertValue => "insert_value",
            IssueKind::InsertEmptyShow => "insert_empty_show",
            IssueKind::CaptionUnknownStyle => "caption_unknown_style",
            IssueKind::CaptionStyleIgnored => "caption_style_ignored",
            IssueKind::CaptionSpeakerForbidden => "caption_speaker_forbidden",
            IssueKind::TransitionInvalid => "transition_invalid",
            IssueKind::CharacterPlacement => "character_placement",
            IssueKind::HotspotInvalid => "hotspot_invalid",
            IssueKind::RichTextSyntax => "rich_text_syntax",
            IssueKind::RichTextUnknownTag => "rich_text_unknown_tag",
            IssueKind::RichTextBadValue => "rich_text_bad_value",
            IssueKind::TextControlInChoice => "text_control_in_choice",
            IssueKind::FontFallback => "font_fallback",
            IssueKind::ThemeValue => "theme_value",
            IssueKind::ThemeMissingAsset => "theme_missing_asset",
            IssueKind::ThemeInvalidAssetPath => "theme_invalid_asset_path",
            IssueKind::ThemeMissingFontLicense => "theme_missing_font_license",
            IssueKind::EmptyScene => "empty_scene",
            IssueKind::AssetMissingLicence => "asset_missing_licence",
        }
    }
}

impl fmt::Display for IssueKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// One validation problem, located precisely enough for the editor to jump to it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Issue {
    pub severity: Severity,
    pub kind: IssueKind,
    /// Stable reason subcode when this kind has one (`theme_value.range`,
    /// `screens_invalid.missing_asset`, …). Mirrors `params["reason"]`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// Scene id, when the issue belongs to a scene.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scene: Option<String>,
    /// Index into `scene.steps`, when it points at a step.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<usize>,
    /// Field path inside the scene (`asset`, `options[1].target`,
    /// `variables[2].id`, …).
    pub field: String,
    /// Stable, artist-facing sentence (legacy English/CLI fallback; the
    /// localized editor reads `code` + `params` through its catalog).
    pub message: String,
    /// Structured values mentioned by the message, for translated UI text.
    /// Keys currently include `field`, `scene`, `step` and `value`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, String>,
    /// Where the editor should take the artist to fix this issue.
    #[serde(default)]
    pub target: FixTarget,
}

impl Issue {
    /// Stable dot code: `kind` or `kind.reason`.
    pub fn code(&self) -> String {
        issue_code(self.kind, self.reason.as_deref())
    }
}

/// The set of asset files that exist in the project folder. The editor lists
/// `assets/…`; callers add paths as they see fit (usually everything under
/// `assets/`).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AssetIndex {
    paths: BTreeSet<String>,
    /// Files credited elsewhere (a theme font with its licence file):
    /// they need no `assets` entry.
    credited: BTreeSet<String>,
    /// Animation frame → the `.anim.json` that owns it: the frame shares the
    /// animation's credit entry.
    owners: BTreeMap<String, String>,
    /// Files the game uses outside the project (the theme's pictures and
    /// sounds), for `asset_missing_licence`; the project's own uses are found
    /// by the validator.
    used: BTreeSet<String>,
}

impl AssetIndex {
    pub fn new() -> Self {
        AssetIndex::default()
    }

    /// True when at least one file under `assets/` is present.
    pub fn has_assets(&self) -> bool {
        self.paths.iter().any(|path| path.starts_with("assets/"))
    }

    /// The project ships a credits file (`CREDITS.md`, else `ASSETS.md`).
    pub fn has_credits(&self) -> bool {
        self.paths.contains("CREDITS.md") || self.paths.contains("ASSETS.md")
    }

    pub fn from_paths<I, S>(paths: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        AssetIndex {
            paths: paths.into_iter().map(Into::into).collect(),
            ..AssetIndex::default()
        }
    }

    /// Marks files that are credited without an `assets` entry, such as
    /// [`crate::credits::theme_credited_paths`].
    pub fn credit<I, S>(&mut self, paths: I)
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.credited.extend(paths.into_iter().map(Into::into));
    }

    /// Marks files the game uses outside the project (see `used`).
    pub fn mark_used<I, S>(&mut self, paths: I)
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.used.extend(paths.into_iter().map(Into::into));
    }

    /// Files marked by [`AssetIndex::mark_used`].
    pub fn used(&self) -> impl Iterator<Item = &str> {
        self.used.iter().map(String::as_str)
    }

    /// Records that `frame` belongs to the animation `owner` (`.anim.json`).
    pub fn set_owner(&mut self, frame: impl Into<String>, owner: impl Into<String>) {
        self.owners.insert(frame.into(), owner.into());
    }

    /// Files under `assets/` that need a credit (not licence texts, not
    /// credited elsewhere), in path order.
    pub fn creditable(&self) -> impl Iterator<Item = &str> {
        self.paths
            .iter()
            .map(String::as_str)
            .filter(|path| path.starts_with("assets/"))
            .filter(|path| !crate::credits::is_licence_text(path))
            .filter(|path| !self.credited.contains(*path))
    }

    /// The animation that owns `frame`, if any.
    pub fn owner(&self, frame: &str) -> Option<&str> {
        self.owners.get(frame).map(String::as_str)
    }

    pub fn insert(&mut self, path: impl Into<String>) {
        self.paths.insert(path.into());
    }

    pub fn contains(&self, path: &str) -> bool {
        self.paths.contains(path)
    }

    pub fn len(&self) -> usize {
        self.paths.len()
    }

    pub fn is_empty(&self) -> bool {
        self.paths.is_empty()
    }
}

/// Validate a project. Returns issues sorted by location, so the editor panel is
/// stable across runs.
pub fn validate(project: &Project, assets: &AssetIndex) -> Vec<Issue> {
    validate_with_coverage(project, assets, None)
}

/// Like [`validate`], but also checks dialogue text against the code points the
/// game font can render. The caller provides the set (e.g. from the font's cmap);
/// `None` skips the check. Unrenderable characters are a **warning**, one issue
/// per line, because the game still runs (with tofu/blank glyphs).
pub fn validate_with_coverage(
    project: &Project,
    assets: &AssetIndex,
    coverable: Option<&BTreeSet<u32>>,
) -> Vec<Issue> {
    validate_with_animation_sources(project, assets, coverable, None)
}

/// Like [`validate_with_coverage`], and also validates `.anim.json` references
/// and sidecars using caller-supplied texts/dimensions.
pub fn validate_with_animations(
    project: &Project,
    assets: &AssetIndex,
    coverable: Option<&BTreeSet<u32>>,
    sources: &crate::animation::AnimationSources,
) -> Vec<Issue> {
    validate_with_animation_sources(project, assets, coverable, Some(sources))
}

fn validate_with_animation_sources(
    project: &Project,
    assets: &AssetIndex,
    coverable: Option<&BTreeSet<u32>>,
    sources: Option<&crate::animation::AnimationSources>,
) -> Vec<Issue> {
    validate_with_fonts(project, assets, coverable, sources, None)
}

/// Like [`validate_with_animations`], with extra `{font=<id>}` choices from the
/// theme's `fonts.player_choices`.
pub fn validate_with_fonts(
    project: &Project,
    assets: &AssetIndex,
    coverable: Option<&BTreeSet<u32>>,
    sources: Option<&crate::animation::AnimationSources>,
    extra_fonts: Option<&BTreeSet<String>>,
) -> Vec<Issue> {
    validate_with_context(project, assets, coverable, sources, extra_fonts, None, None)
}

/// Full validator context: extra rich-text font choices plus theme insert and
/// caption style ids.
pub fn validate_with_context(
    project: &Project,
    assets: &AssetIndex,
    coverable: Option<&BTreeSet<u32>>,
    sources: Option<&crate::animation::AnimationSources>,
    extra_fonts: Option<&BTreeSet<String>>,
    insert_styles: Option<&BTreeSet<String>>,
    caption_styles: Option<&BTreeSet<String>>,
) -> Vec<Issue> {
    let mut validator = Validator::new(
        project,
        assets,
        coverable,
        extra_fonts,
        insert_styles,
        caption_styles,
    );
    validator.run();
    let mut issues = validator.issues;
    if let Some(sources) = sources {
        issues.extend(check_animation_references(project, assets, sources));
    }
    issues.sort_by(|a, b| {
        (
            a.scene.as_deref().unwrap_or(""),
            a.step.unwrap_or(usize::MAX),
            a.field.as_str(),
            a.kind.as_str(),
            a.message.as_str(),
        )
            .cmp(&(
                b.scene.as_deref().unwrap_or(""),
                b.step.unwrap_or(usize::MAX),
                b.field.as_str(),
                b.kind.as_str(),
                b.message.as_str(),
            ))
    });
    issues
}

/// Whether an issue blocks starting the editor's preview. A step that is not
/// filled in yet is only a problem for export: the preview goes past it. That
/// is an empty hotspots step (the artist draws the first zone on the stage)
/// and a `set` step whose variable is not chosen.
pub fn issue_blocks_preview(issue: &Issue) -> bool {
    let empty_zones = issue.kind == IssueKind::HotspotInvalid
        && issue.reason.as_deref() == Some("empty_hotspots");
    let unset_variable = issue.kind == IssueKind::UnknownVariable
        && issue.step.is_some()
        && issue.field == "variable"
        && issue.reason.as_deref() == Some("unset");
    !(empty_zones || unset_variable)
}

/// Every animation asset referenced by the story frame (expressions + backgrounds;
/// v6 insert/talk references plug in here).
pub fn animation_references(project: &Project) -> Vec<String> {
    let mut refs: Vec<String> = Vec::new();
    for character in project.characters.values() {
        for path in character.expressions.values() {
            if crate::animation::is_animation_path(path) {
                refs.push(path.clone());
            }
        }
    }
    for scene in project.scenes.values() {
        for step in &scene.steps {
            if let Step::Background { asset, .. } = step {
                if crate::animation::is_animation_path(asset) {
                    refs.push(asset.clone());
                }
            }
        }
    }
    refs.sort();
    refs.dedup();
    refs
}

fn check_animation_references(
    project: &Project,
    assets: &AssetIndex,
    sources: &crate::animation::AnimationSources,
) -> Vec<Issue> {
    let refs = animation_references(project);
    let mut issues = Vec::new();
    let mut validated = BTreeSet::new();
    for path in refs.iter().map(String::as_str) {
        if let Some(issue) = crate::animation::check_animation_ref(assets, path) {
            issues.push(issue);
            continue;
        }
        if let Some(text) = sources.texts.get(path) {
            if let Ok(sidecar) = crate::animation::parse_sidecar(path, text) {
                let mut own: Vec<&str> = Vec::new();
                match &sidecar.source {
                    crate::animation::AnimationSource::File { path } => own.push(path),
                    crate::animation::AnimationSource::Sequence { frames, .. } => {
                        own.extend(frames.iter().map(String::as_str))
                    }
                }
                if let Some(issue) = crate::animation::animation_collision(path, &own, assets) {
                    issues.push(issue);
                }
            }
        }
        if validated.insert(path.to_string()) {
            if let Some(text) = sources.texts.get(path) {
                issues.extend(crate::animation::validate_animation_with_dims(
                    path,
                    text,
                    sources.dims.get(path).map(Vec::as_slice),
                ));
            } else {
                issues.push(Issue {
                    severity: Severity::Error,
                    kind: IssueKind::AnimationInvalid,
                    reason: Some("missing_sidecar".into()),
                    scene: None,
                    step: None,
                    field: path.to_string(),
                    message: format!("Animation sidecar `{path}` could not be read."),
                    params: [
                        ("field".to_string(), path.to_string()),
                        ("path".to_string(), path.to_string()),
                        ("reason".to_string(), "missing_sidecar".to_string()),
                    ]
                    .into(),
                    target: FixTarget::asset(path),
                });
            }
        }
    }
    issues
}

pub const HOTSPOT_REASONS: &[&str] = &[
    "hotspots_and_views",
    "view_count",
    "view_id",
    "duplicate_view",
    "view_background",
    "view_camera",
    "view_nav",
    "hotspot_count",
    "hotspot_id",
    "duplicate_hotspot",
    "area_target_xor",
    "rect_bounds",
    "polygon_points",
    "polygon_bounds",
    "polygon_self_intersection",
    "unknown_target",
    "hover_image",
    "required_goto",
    "missing_target",
    "empty_examine",
    "examine_step",
    "examine_nested",
    "missing_then",
    "empty_hotspots",
    "no_required",
    "conditional_required",
    "all_conditional",
    "all_hidden",
    "tiny_target",
    "overlap",
    "aspect_outside",
];

/// Files the project's story uses: character pictures and talk animations,
/// and every file a step names (backgrounds, music, sounds, pictures on top,
/// hotspot pictures and view backgrounds, steps inside an examine). The theme's
/// files come through [`AssetIndex::mark_used`].
pub fn project_asset_uses(project: &Project) -> BTreeSet<String> {
    fn steps(list: &[crate::model::Step], out: &mut BTreeSet<String>) {
        use crate::model::{HotspotThen, Step};
        fn hotspots_of(list: &[crate::model::Hotspot], out: &mut BTreeSet<String>) {
            for hotspot in list {
                if let Some(image) = &hotspot.hover_image {
                    out.insert(image.clone());
                }
                if let Some(HotspotThen::Examine { examine }) = &hotspot.then {
                    steps(&examine.steps, out);
                }
            }
        }
        for step in list {
            match step {
                Step::Background { asset, .. } | Step::Sound { asset, .. } => {
                    out.insert(asset.clone());
                }
                Step::Music {
                    asset: Some(asset), ..
                }
                | Step::InsertShow {
                    asset: Some(asset), ..
                } => {
                    out.insert(asset.clone());
                }
                Step::Hotspots {
                    hotspots, views, ..
                } => {
                    hotspots_of(hotspots, out);
                    for view in views {
                        if let Some(background) = &view.background {
                            out.insert(background.clone());
                        }
                        hotspots_of(&view.hotspots, out);
                    }
                }
                _ => {}
            }
        }
    }
    let mut out = BTreeSet::new();
    for character in project.characters.values() {
        out.extend(character.expressions.values().cloned());
        out.extend(character.talk.values().cloned());
    }
    for scene in project.scenes.values() {
        steps(&scene.steps, &mut out);
    }
    out.retain(|path| !path.trim().is_empty());
    out
}

struct Validator<'a> {
    project: &'a Project,
    assets: &'a AssetIndex,
    coverable: Option<&'a BTreeSet<u32>>,
    variables: BTreeMap<&'a str, VariableKind>,
    rich_fonts: BTreeSet<String>,
    insert_styles: BTreeSet<String>,
    caption_styles: BTreeSet<String>,
    issues: Vec<Issue>,
}

impl<'a> Validator<'a> {
    fn new(
        project: &'a Project,
        assets: &'a AssetIndex,
        coverable: Option<&'a BTreeSet<u32>>,
        extra_fonts: Option<&BTreeSet<String>>,
        insert_styles: Option<&BTreeSet<String>>,
        caption_styles: Option<&BTreeSet<String>>,
    ) -> Self {
        let mut rich_fonts = crate::rich::default_fonts();
        if let Some(extra) = extra_fonts {
            rich_fonts.extend(extra.iter().cloned());
        }
        let mut styles: BTreeSet<String> = ["default", "plain"]
            .into_iter()
            .map(str::to_string)
            .collect();
        if let Some(extra) = insert_styles {
            styles.extend(extra.iter().cloned());
        }
        let mut captures: BTreeSet<String> = ["default".to_string()].into_iter().collect();
        if let Some(extra) = caption_styles {
            captures.extend(extra.iter().cloned());
        }
        Validator {
            project,
            assets,
            coverable,
            variables: BTreeMap::new(),
            rich_fonts,
            insert_styles: styles,
            caption_styles: captures,
            issues: Vec::new(),
        }
    }

    fn check_rich_text(
        &mut self,
        scene: Option<&str>,
        step: Option<usize>,
        field: &str,
        text: &str,
        choice: bool,
    ) {
        // Rich text (and its `{` escaping migration) starts at format v6.
        // Older projects may still contain literal braces like "Hmm {sigh}".
        if self.project.meta.format_version < 6 {
            return;
        }
        let issues = crate::rich::validate_text(text, choice, Some(&self.rich_fonts));
        for issue in issues {
            let params: Vec<(&str, &str)> = issue
                .params
                .iter()
                .filter(|(key, _)| key.as_str() != "field")
                .map(|(key, value)| (key.as_str(), value.as_str()))
                .collect();
            self.push(
                Severity::Error,
                issue.kind,
                scene,
                step,
                field,
                issue.message,
                &params,
            );
        }
    }

    fn run(&mut self) {
        self.check_ids_and_variables();
        self.check_start_scene();
        self.check_renderable(None, None, "title", &self.project.meta.title.clone());
        self.check_characters();
        for scene in self.project.scenes.values() {
            self.check_scene(scene);
        }
        self.check_reachability();
        self.check_cycles();
        self.check_credits();
    }

    /// `missing_credits` (format v10 adds per-asset reasons, `spec/asset-credits` §5).
    fn check_credits(&mut self) {
        let entries = &self.project.meta.assets;
        let has_licence = |path: &str| {
            entries
                .get(path)
                .or_else(|| self.assets.owner(path).and_then(|owner| entries.get(owner)))
                .is_some_and(|credit| credit.licence.is_some())
        };
        // Files the game uses (the story's and, through the index, the
        // theme's) that need a credit and have no licence: one warning.
        let mut used = project_asset_uses(self.project);
        used.extend(self.assets.used().map(str::to_string));
        let creditable: BTreeSet<&str> = self.assets.creditable().collect();
        let unlicensed: Vec<String> = used
            .into_iter()
            .filter(|path| creditable.contains(path.as_str()) && !has_licence(path))
            .collect();
        // A project that credits its files in CREDITS.md / ASSETS.md and
        // fills in no per-file licence keeps the old way: no warning.
        let old_style =
            self.assets.has_credits() && !entries.values().any(|credit| credit.licence.is_some());
        if let Some(first) = unlicensed.first().filter(|_| !old_style) {
            let count = unlicensed.len().to_string();
            let assets = unlicensed.join("\n");
            let names = unlicensed
                .iter()
                .map(|path| crate::credits::asset_display_name(path))
                .collect::<Vec<_>>()
                .join("\n");
            let first = first.clone();
            self.push(
                Severity::Warning,
                IssueKind::AssetMissingLicence,
                None,
                None,
                "assets",
                format!(
                    "{count} file(s) the game uses have no author or licence: {}. The game will export, but credit the authors before you publish.",
                    names.replace('\n', ", ")
                ),
                &[
                    ("count", count.as_str()),
                    ("asset", first.as_str()),
                    ("assets", assets.as_str()),
                    ("names", names.as_str()),
                ],
            );
        }
        let entries: Vec<(String, crate::model::AssetCredit)> = entries
            .iter()
            .filter(|(_, credit)| !credit.is_empty())
            .map(|(path, credit)| (path.clone(), credit.clone()))
            .collect();
        for (path, credit) in entries {
            let name = crate::credits::asset_display_name(&path);
            let field = format!("assets.{path}");
            if !is_valid_asset_path(&path) {
                self.push(
                    Severity::Error,
                    IssueKind::InvalidAssetPath,
                    None,
                    None,
                    field,
                    format!("The credit entry \"{path}\" is not a valid path inside assets/. Use a path like \"assets/images/bg.png\"."),
                    &[("asset", path.as_str()), ("name", name.as_str())],
                );
                continue;
            }
            if !self.assets.contains(&path) {
                self.push(
                    Severity::Warning,
                    IssueKind::MissingCredits,
                    None,
                    None,
                    field,
                    format!("There is a credit entry for \"{name}\", but the project has no such file. Remove the entry."),
                    &[("reason", "unknown_asset"), ("asset", path.as_str()), ("name", name.as_str())],
                );
                continue;
            }
            let blank =
                |value: &Option<String>| value.as_deref().is_none_or(|text| text.trim().is_empty());
            if let Some(licence) = credit.licence {
                if licence.needs_author() && blank(&credit.author) {
                    self.push(
                        Severity::Warning,
                        IssueKind::MissingCredits,
                        None,
                        None,
                        format!("{field}.author"),
                        format!(
                            "\"{name}\" is {} but has no author. Add the author.",
                            licence.label()
                        ),
                        &[
                            ("reason", "author"),
                            ("asset", path.as_str()),
                            ("name", name.as_str()),
                            ("licence", licence.label()),
                        ],
                    );
                }
                if licence == crate::model::Licence::Other && blank(&credit.licence_text) {
                    self.push(
                        Severity::Warning,
                        IssueKind::MissingCredits,
                        None,
                        None,
                        format!("{field}.licence_text"),
                        format!("\"{name}\" has an Other licence with no terms. Describe them."),
                        &[
                            ("reason", "licence_text"),
                            ("asset", path.as_str()),
                            ("name", name.as_str()),
                        ],
                    );
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn push(
        &mut self,
        severity: Severity,
        kind: IssueKind,
        scene: Option<&str>,
        step: Option<usize>,
        field: impl Into<String>,
        message: String,
        extra: &[(&str, &str)],
    ) {
        let field = field.into();
        let mut params = BTreeMap::new();
        params.insert("field".to_string(), field.clone());
        if let Some(scene_id) = scene {
            params.insert("scene".to_string(), scene_id.to_string());
            params.insert("scene_title".to_string(), self.label(scene_id));
        }
        if let Some(step) = step {
            params.insert("step".to_string(), (step + 1).to_string());
        }
        for (key, value) in extra {
            params.insert((*key).to_string(), (*value).to_string());
            if *key == "character" {
                let name = self
                    .project
                    .character(value)
                    .map(|character| character.display_name.clone())
                    .unwrap_or_else(|| (*value).to_string());
                params.insert("character_name".to_string(), name);
            }
        }
        if let Some(variable) = params.get("variable").cloned() {
            let label = self
                .project
                .meta
                .variables
                .iter()
                .find(|candidate| candidate.id == variable)
                .and_then(|candidate| candidate.name.as_deref())
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .unwrap_or(variable.as_str())
                .to_string();
            params.insert("variable_name".to_string(), label);
        }
        let reason = params.get("reason").cloned();
        let step_id = match (scene, step) {
            (Some(scene_id), Some(step_index)) => self
                .project
                .scene(scene_id)
                .and_then(|scene| scene.steps.get(step_index))
                .map(|step| step.id().to_string()),
            _ => None,
        };
        let target = default_target(kind, scene, step_id, step, &field, &params);
        self.issues.push(Issue {
            severity,
            kind,
            reason,
            scene: scene.map(str::to_string),
            step,
            field,
            message,
            params,
            target,
        });
    }

    fn label(&self, scene_id: &str) -> String {
        self.project
            .scene(scene_id)
            .map(|scene| {
                if scene.title.is_empty() {
                    scene.id.clone()
                } else {
                    scene.title.clone()
                }
            })
            .unwrap_or_else(|| scene_id.to_string())
    }

    fn check_ids_and_variables(&mut self) {
        if let Some(game_id) = &self.project.meta.game_id {
            // Empty/absent is fine (the player falls back); a non-empty id that
            // is not a slug is an error so packing refuses it.
            if !game_id.is_empty() && !is_valid_game_id(game_id) {
                self.push(
                    Severity::Error,
                    IssueKind::InvalidGameId,
                    None,
                    None,
                    "game_id",
                    format!(
                        "The game id \"{game_id}\" may only contain a-z, 0-9 and _ and must not be a Windows device name (con, prn, aux, nul, com1-9, lpt1-9). Fix it or leave it out so the editor generates one."
                    ),
                &[("id", game_id)]);
            }
        }

        if !is_valid_id(&self.project.meta.start_scene) {
            self.push(
                Severity::Error,
                IssueKind::InvalidId,
                None,
                None,
                "start_scene",
                format!(
                    "The start scene id \"{}\" is invalid. Use lowercase letters, digits and underscores (e.g. \"anna_room\").",
                    self.project.meta.start_scene
                ),
            &[("id", &self.project.meta.start_scene), ("reason", "start_scene")]);
        }

        for id in self.project.scenes.keys() {
            if !is_valid_id(id) {
                self.push(
                    Severity::Error,
                    IssueKind::InvalidId,
                    Some(id),
                    None,
                    "id",
                    format!(
                        "Scene id \"{id}\" is invalid. Use lowercase letters, digits and underscores (e.g. \"anna_room\")."
                    ),
                &[("id", id), ("reason", "scene_id")]);
            }
        }
        for id in self.project.characters.keys() {
            if !is_valid_id(id) {
                self.push(
                    Severity::Error,
                    IssueKind::InvalidId,
                    None,
                    None,
                    format!("characters/{id}.id"),
                    format!(
                        "Character id \"{id}\" is invalid. Use lowercase letters, digits and underscores (e.g. \"anna\")."
                    ),
                &[("id", id), ("reason", "character_id")]);
            }
        }

        let mut seen: BTreeSet<&str> = BTreeSet::new();
        let mut seen_names: std::collections::BTreeMap<&str, &str> =
            std::collections::BTreeMap::new();
        for (index, variable) in self.project.meta.variables.iter().enumerate() {
            if !is_valid_id(&variable.id) {
                self.push(
                    Severity::Error,
                    IssueKind::InvalidId,
                    None,
                    None,
                    format!("variables[{index}].id"),
                    format!(
                        "Variable id \"{}\" is invalid. Use lowercase letters, digits and underscores (e.g. \"met_anna\").",
                        variable.id
                    ),
                &[("id", &variable.id), ("reason", "variable_id")]);
            }
            if !seen.insert(variable.id.as_str()) {
                self.push(
                    Severity::Error,
                    IssueKind::DuplicateId,
                    None,
                    None,
                    format!("variables[{index}].id"),
                    format!(
                        "Variable \"{}\" is declared more than once. Give each variable a unique id.",
                        variable.id
                    ),
                &[("id", &variable.id)]);
            } else {
                self.variables.insert(variable.id.as_str(), variable.kind);
            }
            if let Some(name) = variable.name.as_deref() {
                let trimmed = name.trim();
                let length = trimmed.chars().count();
                if trimmed.is_empty() {
                    self.push(
                        Severity::Error,
                        IssueKind::VariableName,
                        None,
                        None,
                        format!("variables[{index}].name"),
                        format!(
                            "Variable \"{}\" has an empty name. Give it a name or remove the name.",
                            variable.id
                        ),
                        &[("variable", &variable.id), ("reason", "empty")],
                    );
                } else if length > 60 {
                    let length_text = length.to_string();
                    self.push(
                        Severity::Error,
                        IssueKind::VariableName,
                        None,
                        None,
                        format!("variables[{index}].name"),
                        format!(
                            "Variable \"{}\" name is {length} characters; use at most 60.",
                            variable.id
                        ),
                        &[
                            ("variable", &variable.id),
                            ("name", trimmed),
                            ("length", &length_text),
                            ("max", "60"),
                            ("reason", "too_long"),
                        ],
                    );
                } else if let Some(other) = seen_names.get(trimmed).copied() {
                    let _ = other;
                    self.push(
                        Severity::Warning,
                        IssueKind::VariableName,
                        None,
                        None,
                        format!("variables[{index}].name"),
                        format!(
                            "Variable \"{}\" uses the name \"{trimmed}\" more than once. Give each variable a unique name.",
                            variable.id
                        ),
                        &[
                            ("variable", &variable.id),
                            ("name", trimmed),
                            ("reason", "duplicate"),
                        ],
                    );
                } else {
                    seen_names.insert(trimmed, variable.id.as_str());
                }
            }
            if !value_matches(&variable.default, variable.kind) {
                self.push(
                    Severity::Error,
                    IssueKind::TypeMismatch,
                    None,
                    None,
                    format!("variables[{index}].default"),
                    format!(
                        "Variable \"{}\" is {}, but its default is {}. Use a matching default value.",
                        variable.id,
                        kind_name(variable.kind),
                        value_kind_name(&variable.default)
                    ),
                &[("variable", &variable.id), ("expected", kind_name(variable.kind)), ("actual", value_kind_name(&variable.default)), ("reason", "default")]);
            }
        }
    }

    fn check_start_scene(&mut self) {
        let start = self.project.meta.start_scene.as_str();
        if self.project.scene(start).is_none() {
            self.push(
                Severity::Error,
                IssueKind::MissingStartScene,
                None,
                None,
                "start_scene",
                format!(
                    "The start scene \"{start}\" does not exist. Choose an existing scene as the start scene."
                ),
            &[("id", start)]);
        }
    }

    fn check_characters(&mut self) {
        for (id, character) in &self.project.characters {
            let field = format!("characters/{id}.display_name");
            self.check_renderable(None, None, &field, &character.display_name);
            for (expression, path) in &character.talk {
                let field = format!("characters/{id}.talk.{expression}");
                if !character.expressions.contains_key(expression) {
                    self.push(
                        Severity::Error,
                        IssueKind::UnknownExpression,
                        None,
                        None,
                        &field,
                        format!(
                            "Character \"{}\" talk key \"{expression}\" is not an expression.",
                            character.display_name
                        ),
                        &[
                            ("character", id),
                            ("expression", expression),
                            ("reason", "talk"),
                        ],
                    );
                }
                if let Some(issue) = crate::animation::check_animation_ref(self.assets, path) {
                    self.issues.push(Issue {
                        field: field.clone(),
                        ..issue
                    });
                }
            }
            for (expression, path) in &character.expressions {
                if !is_valid_asset_path(path) {
                    self.push(
                        Severity::Error,
                        IssueKind::InvalidAssetPath,
                        None,
                        None,
                        format!("characters/{id}.expressions.{expression}"),
                        format!(
                            "Character \"{}\" expression \"{expression}\" uses the path \"{path}\", which is not a valid path inside assets/. Use a path like \"assets/images/anna.png\".",
                            character.display_name
                        ),
                    &[("character", id), ("expression", expression), ("asset", path)]);
                } else if !self.assets.contains(path) {
                    self.push(
                        Severity::Error,
                        IssueKind::MissingAsset,
                        None,
                        None,
                        format!("characters/{id}.expressions.{expression}"),
                        format!(
                            "Character \"{}\" expression \"{expression}\" points at missing asset \"{path}\". Import it or fix the path.",
                            character.display_name
                        ),
                    &[("character", id), ("expression", expression), ("asset", path)]);
                }
            }
        }
    }

    fn check_scene(&mut self, scene: &'a Scene) {
        let scene_id = scene.id.as_str();
        self.check_renderable(Some(scene_id), None, "title", &scene.title);
        // The story ends on arrival: no moments and the exit is `end`. Answers,
        // a jump or a condition carry the player on. A project with no moments
        // anywhere is not written yet and gets no warning.
        if scene.steps.is_empty()
            && matches!(scene.exit, crate::model::Exit::End)
            && self
                .project
                .scenes
                .values()
                .any(|other| !other.steps.is_empty())
        {
            self.push(
                Severity::Warning,
                IssueKind::EmptyScene,
                Some(scene_id),
                None,
                "",
                format!(
                    "Scene \"{}\" has no moments: the story ends as soon as it gets here.",
                    self.label(scene_id)
                ),
                &[],
            );
        }
        if let Some(t) = &scene.enter_transition {
            self.check_transition(
                scene_id,
                None,
                "enter_transition",
                t,
                crate::transitions::TransitionContext::Scene,
            );
        }
        if let Some(t) = &scene.exit_transition {
            self.check_transition(
                scene_id,
                None,
                "exit_transition",
                t,
                crate::transitions::TransitionContext::Scene,
            );
        }

        let mut step_ids = BTreeSet::new();
        let mut scene_camera = crate::story::CameraState::default();
        for (index, step) in scene.steps.iter().enumerate() {
            if let Step::Camera { zoom, x, y, .. } = step {
                let (z, x, y) = crate::story::clamp_camera(
                    zoom.unwrap_or(scene_camera.zoom),
                    x.unwrap_or(scene_camera.x),
                    y.unwrap_or(scene_camera.y),
                );
                scene_camera = crate::story::CameraState { zoom: z, x, y };
            }
            self.check_step_transitions(scene_id, index, step);
            self.check_hotspots(scene_id, index, step, scene_camera);
            let id = step.id();
            if !is_valid_id(id) {
                self.push(
                    Severity::Error,
                    IssueKind::InvalidId,
                    Some(scene_id),
                    Some(index),
                    "id",
                    format!(
                        "Scene \"{}\" step {} has an empty or invalid id \"{id}\". Use lowercase letters, digits and underscores.",
                        self.label(scene_id),
                        index + 1
                    ),
                &[("id", id), ("reason", "step_id")]);
            } else if !step_ids.insert(id) {
                self.push(
                    Severity::Error,
                    IssueKind::DuplicateId,
                    Some(scene_id),
                    Some(index),
                    "id",
                    format!(
                        "Scene \"{}\" uses the step id \"{id}\" more than once. Give each step a unique id.",
                        self.label(scene_id)
                    ),
                &[("id", id)]);
            }
        }
        for (index, step) in scene.steps.iter().enumerate() {
            match step {
                Step::Background { asset, .. } => {
                    self.check_asset(scene_id, Some(index), "asset", asset);
                }
                Step::Show {
                    character,
                    expression,
                    position,
                    scale,
                    ..
                } => {
                    let (x, y) = position.point();
                    let finite_range = |value: f64, min: f64, max: f64| {
                        value.is_finite() && (min..=max).contains(&value)
                    };
                    if !finite_range(x, crate::model::SPRITE_X_MIN, crate::model::SPRITE_X_MAX) {
                        let value = x.to_string();
                        self.push(
                            Severity::Error,
                            IssueKind::CharacterPlacement,
                            Some(scene_id),
                            Some(index),
                            "position.x",
                            format!(
                                "Scene \"{}\" places \"{character}\" at x = {x}; x must be between {} and {} (fractions of the stage).",
                                self.label(scene_id),
                                crate::model::SPRITE_X_MIN,
                                crate::model::SPRITE_X_MAX
                            ),
                            &[
                                ("character", character),
                                ("field", "position.x"),
                                ("value", &value),
                                ("min", "-0.5"),
                                ("max", "1.5"),
                                ("reason", "x"),
                            ],
                        );
                    }
                    if !finite_range(y, crate::model::SPRITE_Y_MIN, crate::model::SPRITE_Y_MAX) {
                        let value = y.to_string();
                        self.push(
                            Severity::Error,
                            IssueKind::CharacterPlacement,
                            Some(scene_id),
                            Some(index),
                            "position.y",
                            format!(
                                "Scene \"{}\" places \"{character}\" at y = {y}; y must be between {} and {} (fractions of the stage).",
                                self.label(scene_id),
                                crate::model::SPRITE_Y_MIN,
                                crate::model::SPRITE_Y_MAX
                            ),
                            &[
                                ("character", character),
                                ("field", "position.y"),
                                ("value", &value),
                                ("min", "0"),
                                ("max", "3.0"),
                                ("reason", "y"),
                            ],
                        );
                    }
                    if !finite_range(
                        *scale,
                        crate::model::SPRITE_SCALE_MIN,
                        crate::model::SPRITE_SCALE_MAX,
                    ) {
                        let value = scale.to_string();
                        self.push(
                            Severity::Error,
                            IssueKind::CharacterPlacement,
                            Some(scene_id),
                            Some(index),
                            "scale",
                            format!(
                                "Scene \"{}\" sets \"{character}\" scale to {scale}; scale must be between {} and {}.",
                                self.label(scene_id),
                                crate::model::SPRITE_SCALE_MIN,
                                crate::model::SPRITE_SCALE_MAX
                            ),
                            &[
                                ("character", character),
                                ("field", "scale"),
                                ("value", &value),
                                ("min", "0.1"),
                                ("max", "4.0"),
                                ("reason", "scale"),
                            ],
                        );
                    }
                    let known = self.project.character(character);
                    if known.is_none() {
                        self.push(
                            Severity::Error,
                            IssueKind::UnknownCharacter,
                            Some(scene_id),
                            Some(index),
                            "character",
                            format!(
                                "Scene \"{}\" uses character \"{character}\", which is not in the character library. Add the character or fix the id.",
                                self.label(scene_id)
                            ),
                        &[("character", character)]);
                    } else if let Some(known) = known {
                        if !known.expressions.contains_key(expression) {
                            self.push(
                                Severity::Error,
                                IssueKind::UnknownExpression,
                                Some(scene_id),
                                Some(index),
                                "expression",
                                format!(
                                    "Character \"{}\" has no expression \"{expression}\" (used in scene \"{}\"). Add the expression or choose another one.",
                                    known.display_name,
                                    self.label(scene_id)
                                ),
                            &[("character", &known.id), ("expression", expression)]);
                        }
                    }
                }
                Step::Hide { character, .. } => {
                    if self.project.character(character).is_none() {
                        self.push(
                            Severity::Error,
                            IssueKind::UnknownCharacter,
                            Some(scene_id),
                            Some(index),
                            "character",
                            format!(
                                "Scene \"{}\" hides character \"{character}\", which is not in the character library. Add the character or fix the id.",
                                self.label(scene_id)
                            ),
                        &[("character", character)]);
                    }
                }
                Step::Line {
                    speaker,
                    text,
                    presentation,
                    caption_style,
                    ..
                } => {
                    self.check_renderable(Some(scene_id), Some(index), "text", text);
                    self.check_rich_text(Some(scene_id), Some(index), "text", text, false);
                    if *presentation == crate::model::LinePresentation::Caption {
                        if let Some(speaker) = speaker {
                            self.push(
                                Severity::Error,
                                IssueKind::CaptionSpeakerForbidden,
                                Some(scene_id),
                                Some(index),
                                "speaker",
                                format!(
                                    "Caption line in scene \"{}\" cannot have a speaker \"{speaker}\".",
                                    self.label(scene_id)
                                ),
                                &[("speaker", speaker), ("reason", "caption_speaker")],
                            );
                        }
                        let style = caption_style.as_deref().unwrap_or("default");
                        if !self.caption_styles.contains(style) {
                            self.push(
                                Severity::Error,
                                IssueKind::CaptionUnknownStyle,
                                Some(scene_id),
                                Some(index),
                                "caption_style",
                                format!("Caption style \"{style}\" is not defined in the theme."),
                                &[("style", style), ("reason", "unknown_style")],
                            );
                        }
                    } else if let Some(style) = caption_style {
                        self.push(
                            Severity::Warning,
                            IssueKind::CaptionStyleIgnored,
                            Some(scene_id),
                            Some(index),
                            "caption_style",
                            format!("caption_style \"{style}\" is ignored on a box line."),
                            &[("style", style), ("reason", "ignored")],
                        );
                    }
                    if let Some(speaker) = speaker {
                        if self.project.character(speaker).is_none() {
                            self.check_renderable(Some(scene_id), Some(index), "speaker", speaker);
                        }
                    }
                }
                Step::Music { asset, .. } => {
                    if let Some(asset) = asset {
                        self.check_asset(scene_id, Some(index), "asset", asset);
                    }
                }
                Step::Sound { asset, .. } => {
                    self.check_asset(scene_id, Some(index), "asset", asset);
                }
                Step::Choice { options, .. } => {
                    if options.is_empty() {
                        self.push(
                            Severity::Error,
                            IssueKind::DeadEnd,
                            Some(scene_id),
                            Some(index),
                            "options",
                            format!(
                                "Scene \"{}\" has a mid-scene choice with no options, so the story stops there.",
                                self.label(scene_id)
                            ),
                        &[("reason", "no_options")]);
                    } else if options.iter().all(|option| option.condition.is_some()) {
                        self.push(
                            Severity::Warning,
                            IssueKind::DeadEnd,
                            Some(scene_id),
                            Some(index),
                            "options",
                            format!(
                                "Scene \"{}\" only offers conditional mid-scene choices; add an unconditional fallback.",
                                self.label(scene_id)
                            ),
                        &[("reason", "only_conditional")]);
                    }
                    for (option_index, option) in options.iter().enumerate() {
                        if let StepThen::Goto { goto } = &option.then {
                            if self.project.scene(goto).is_none() {
                                self.push(
                                    Severity::Error,
                                    IssueKind::DeadEnd,
                                    Some(scene_id),
                                    Some(index),
                                    format!("options[{option_index}].then.goto"),
                                    format!(
                                        "Scene \"{}\" choice jumps to \"{goto}\", which does not exist.",
                                        self.label(scene_id)
                                    ),
                                &[("target", goto), ("reason", "missing_target")]);
                            }
                        }
                        self.check_rich_text(
                            Some(scene_id),
                            Some(index),
                            &format!("options[{option_index}].label"),
                            &option.label,
                            true,
                        );
                        if let Some(condition) = &option.condition {
                            self.check_condition(
                                scene_id,
                                Some(index),
                                &format!("options[{option_index}].condition"),
                                condition,
                            );
                        }
                        self.check_effects(
                            scene_id,
                            &format!("options[{option_index}]"),
                            &option.effects,
                        );
                    }
                }
                Step::Jump { to, when, .. } => {
                    if when.is_none() && index + 1 < scene.steps.len() {
                        self.push(
                            Severity::Warning,
                            IssueKind::DeadEnd,
                            Some(scene_id),
                            Some(index + 1),
                            "steps",
                            format!(
                                "Scene \"{}\" has steps after an unconditional jump; they can never run. Remove them or add a condition to the jump.",
                                self.label(scene_id)
                            ),
                        &[("reason", "steps_after_jump")]);
                    }
                    if self.project.scene(to).is_none() {
                        self.push(
                            Severity::Error,
                            IssueKind::DeadEnd,
                            Some(scene_id),
                            Some(index),
                            "to",
                            format!(
                                "Scene \"{}\" jumps to \"{to}\", which does not exist. Fix the target or add that scene.",
                                self.label(scene_id)
                            ),
                        &[("target", to), ("reason", "missing_target")]);
                    }
                    if let Some(condition) = when {
                        self.check_condition(scene_id, Some(index), "when", condition);
                    }
                }
                Step::Set {
                    variable, value, ..
                } => {
                    let _ = self.check_variable_use(
                        scene_id,
                        Some(index),
                        "variable",
                        variable,
                        Some(("value", value)),
                    );
                }
                Step::Camera { zoom, x, y, .. } => {
                    if let Some(zoom) = zoom {
                        if !(1.0..=8.0).contains(zoom) {
                            self.push(
                                Severity::Error,
                                IssueKind::TypeMismatch,
                                Some(scene_id),
                                Some(index),
                                "zoom",
                                format!(
                                    "Scene \"{}\" step {} has camera zoom {zoom}; use 1.0 (whole background) up to 8.0.",
                                    self.label(scene_id),
                                    index + 1
                                ),
                            &[("field", "zoom"), ("actual", &zoom.to_string()), ("reason", "camera_zoom")]);
                        }
                    }
                    for (field, value) in [("x", x), ("y", y)] {
                        if let Some(value) = value {
                            if !(0.0..=1.0).contains(value) {
                                self.push(
                                    Severity::Error,
                                    IssueKind::TypeMismatch,
                                    Some(scene_id),
                                    Some(index),
                                    field,
                                    format!(
                                        "Scene \"{}\" step {} camera {field} must be between 0 and 1 (got {value}).",
                                        self.label(scene_id),
                                        index + 1
                                    ),
                                &[("field", field), ("actual", &value.to_string()), ("reason", "camera_focus")]);
                            }
                        }
                    }
                    let effective_zoom = zoom.unwrap_or(1.0);
                    if (1.0..=8.0).contains(&effective_zoom) {
                        let half = 0.5 / effective_zoom;
                        for (field, value) in [("x", x), ("y", y)] {
                            if let Some(value) = value {
                                if *value >= 0.0
                                    && *value <= 1.0
                                    && (*value < half || *value > 1.0 - half)
                                {
                                    self.push(
                                        Severity::Warning,
                                        IssueKind::TypeMismatch,
                                        Some(scene_id),
                                        Some(index),
                                        field,
                                        format!(
                                            "Scene \"{}\" step {} camera focus {field}={value} may be clamped at zoom {effective_zoom}; the exact range depends on the window/background aspect (approximately {half:.2}..={:.2}).",
                                            self.label(scene_id),
                                            index + 1,
                                            1.0 - half
                                        ),
                                    &[("field", field), ("actual", &value.to_string()), ("zoom", &effective_zoom.to_string()), ("reason", "camera_focus_clamped")]);
                                }
                            }
                        }
                    }
                }
                Step::CameraShake {
                    strength,
                    duration_ms,
                    ..
                } => {
                    if !(0.0..=1.0).contains(strength) {
                        self.push(
                            Severity::Error,
                            IssueKind::TypeMismatch,
                            Some(scene_id),
                            Some(index),
                            "strength",
                            format!(
                                "Scene \"{}\" step {} camera shake strength must be between 0 and 1 (got {strength}).",
                                self.label(scene_id),
                                index + 1
                            ),
                        &[("field", "strength"), ("actual", &strength.to_string()), ("reason", "shake_strength")]);
                    }
                    if *duration_ms == 0 {
                        self.push(
                            Severity::Warning,
                            IssueKind::TypeMismatch,
                            Some(scene_id),
                            Some(index),
                            "duration_ms",
                            format!(
                                "Scene \"{}\" step {} camera shake duration is 0 ms; it will not be visible.",
                                self.label(scene_id),
                                index + 1
                            ),
                        &[("field", "duration_ms"), ("actual", "0 ms"), ("reason", "shake_duration")]);
                    }
                }
                Step::SceneEffect {
                    blur,
                    dim,
                    tint,
                    tint_strength,
                    desaturate,
                    duration_ms,
                    ..
                } => {
                    let field = |name: &str| format!("steps[{index}].{name}");
                    if let Some(blur) = blur {
                        if !(0.0..=24.0).contains(blur) {
                            self.push(
                                Severity::Error,
                                IssueKind::SceneEffectValue,
                                Some(scene_id),
                                Some(index),
                                &field("blur"),
                                format!("Scene effect blur must be 0..=24 (got {blur})."),
                                &[("value", &blur.to_string()), ("reason", "blur")],
                            );
                        }
                    }
                    if let Some(dim) = dim {
                        if !(0.0..=1.0).contains(dim) {
                            self.push(
                                Severity::Error,
                                IssueKind::SceneEffectValue,
                                Some(scene_id),
                                Some(index),
                                &field("dim"),
                                format!("Scene effect dim must be 0..=1 (got {dim})."),
                                &[("value", &dim.to_string()), ("reason", "dim")],
                            );
                        }
                    }
                    if let Some(tint) = tint {
                        let color = tint.strip_prefix('#').is_some_and(|hex| {
                            (hex.len() == 3 || hex.len() == 6)
                                && hex.chars().all(|c| c.is_ascii_hexdigit())
                        });
                        if !color {
                            self.push(
                                Severity::Error,
                                IssueKind::SceneEffectValue,
                                Some(scene_id),
                                Some(index),
                                &field("tint"),
                                format!("Scene effect tint \"{tint}\" must be #rgb or #rrggbb."),
                                &[("value", tint.as_str()), ("reason", "tint")],
                            );
                        }
                    }
                    if let Some(strength) = tint_strength {
                        if !(0.0..=1.0).contains(strength) {
                            self.push(
                                Severity::Error,
                                IssueKind::SceneEffectValue,
                                Some(scene_id),
                                Some(index),
                                &field("tint_strength"),
                                format!(
                                    "Scene effect tint_strength must be 0..=1 (got {strength})."
                                ),
                                &[
                                    ("value", &strength.to_string()),
                                    ("reason", "tint_strength"),
                                ],
                            );
                        }
                    }
                    if let Some(desaturate) = desaturate {
                        if !(0.0..=1.0).contains(desaturate) {
                            self.push(
                                Severity::Error,
                                IssueKind::SceneEffectValue,
                                Some(scene_id),
                                Some(index),
                                &field("desaturate"),
                                format!(
                                    "Scene effect desaturate must be 0..=1 (got {desaturate})."
                                ),
                                &[("value", &desaturate.to_string()), ("reason", "desaturate")],
                            );
                        }
                    }
                    if let Some(duration) = duration_ms {
                        if *duration > 5000 {
                            self.push(
                                Severity::Error,
                                IssueKind::SceneEffectValue,
                                Some(scene_id),
                                Some(index),
                                &field("duration_ms"),
                                format!(
                                    "Scene effect duration_ms must be 0..=5000 (got {duration})."
                                ),
                                &[("value", &duration.to_string()), ("reason", "duration")],
                            );
                        }
                    }
                }
                Step::InsertShow {
                    insert,
                    asset,
                    character,
                    expression,
                    position,
                    width,
                    height,
                    style,
                    transition,
                    ..
                } => {
                    self.check_insert_id(scene_id, Some(index), insert);
                    if let Some(character) = character {
                        if asset.is_some() {
                            self.push(
                                Severity::Error,
                                IssueKind::InsertValue,
                                Some(scene_id),
                                Some(index),
                                "asset",
                                "A character-linked insert must not also set `asset`.".into(),
                                &[("reason", "asset_and_character")],
                            );
                        }
                        match expression {
                            None => self.push(
                                Severity::Error,
                                IssueKind::InsertValue,
                                Some(scene_id),
                                Some(index),
                                "expression",
                                "A character-linked insert requires `expression`.".into(),
                                &[("reason", "missing_expression")],
                            ),
                            Some(expression) => {
                                if self.project.character(character).is_none() {
                                    self.push(
                                        Severity::Error,
                                        IssueKind::UnknownCharacter,
                                        Some(scene_id),
                                        Some(index),
                                        "character",
                                        format!("Insert uses unknown character \"{character}\"."),
                                        &[
                                            ("character", character.as_str()),
                                            ("reason", "insert_character"),
                                        ],
                                    );
                                } else if !self
                                    .project
                                    .character(character)
                                    .is_some_and(|c| c.expressions.contains_key(expression))
                                {
                                    self.push(Severity::Error, IssueKind::UnknownExpression, Some(scene_id), Some(index), "expression", format!("Character \"{character}\" has no expression \"{expression}\"."), &[("character", character.as_str()), ("expression", expression.as_str()), ("reason", "insert_expression")]);
                                }
                            }
                        }
                    } else {
                        match asset {
                            None => self.push(Severity::Error, IssueKind::InsertEmptyShow, Some(scene_id), Some(index), "asset", "Insert show needs an `asset` or a linked `character` + `expression`.".into(), &[("reason", "empty_show")]),
                            Some(asset) => {
                                if !is_valid_asset_path(asset) {
                                    self.push(Severity::Error, IssueKind::InsertInvalidAssetPath, Some(scene_id), Some(index), "asset", format!("Insert asset \"{asset}\" is not a valid assets/ path."), &[("asset", asset.as_str()), ("reason", "invalid_path")]);
                                } else if !self.assets.contains(asset) {
                                    self.push(Severity::Error, IssueKind::InsertMissingAsset, Some(scene_id), Some(index), "asset", format!("Insert asset \"{asset}\" is missing."), &[("asset", asset.as_str()), ("reason", "missing_asset")]);
                                }
                            }
                        }
                    }
                    if !self.insert_styles.contains(style) {
                        self.push(
                            Severity::Error,
                            IssueKind::InsertUnknownStyle,
                            Some(scene_id),
                            Some(index),
                            "style",
                            format!("Insert style \"{style}\" is not defined in the theme."),
                            &[("style", style.as_str()), ("reason", "unknown_style")],
                        );
                    }
                    if !(0.0..=1.0).contains(&position.x) || !(0.0..=1.0).contains(&position.y) {
                        self.push(
                            Severity::Error,
                            IssueKind::InsertValue,
                            Some(scene_id),
                            Some(index),
                            "position",
                            "Insert position x/y must be 0..=1.".into(),
                            &[("reason", "position")],
                        );
                    }
                    if !(0.01..=1.0).contains(width) {
                        self.push(
                            Severity::Error,
                            IssueKind::InsertValue,
                            Some(scene_id),
                            Some(index),
                            "width",
                            format!("Insert width must be 0.01..=1 (got {width})."),
                            &[("value", &width.to_string()), ("reason", "width")],
                        );
                    }
                    if let Some(height) = height {
                        if !(0.01..=1.0).contains(height) {
                            self.push(
                                Severity::Error,
                                IssueKind::InsertValue,
                                Some(scene_id),
                                Some(index),
                                "height",
                                format!("Insert height must be 0.01..=1 (got {height})."),
                                &[("value", &height.to_string()), ("reason", "height")],
                            );
                        }
                    }
                    if let Some(transition) = transition {
                        self.check_insert_transition(
                            scene_id,
                            Some(index),
                            "transition",
                            transition,
                        );
                        self.check_show_scale_to_warning(
                            scene_id,
                            Some(index),
                            "transition",
                            transition,
                        );
                    }
                }
                Step::InsertHide {
                    insert, transition, ..
                } => {
                    self.check_insert_id(scene_id, Some(index), insert);
                    if let Some(transition) = transition {
                        self.check_insert_transition(
                            scene_id,
                            Some(index),
                            "transition",
                            transition,
                        );
                    }
                }

                Step::Hotspots { .. } => {}
            }
        }

        self.check_exit(scene);
    }

    fn check_transition(
        &mut self,
        scene: &str,
        step: Option<usize>,
        field: &str,
        transition: &crate::model::Transition,
        context: crate::transitions::TransitionContext,
    ) {
        for problem in crate::transitions::validate(transition, context) {
            let mut params = vec![("reason", problem.reason)];
            if let Some(value) = problem.value.as_deref() {
                params.push(("value", value));
            }
            self.push(
                Severity::Error,
                IssueKind::TransitionInvalid,
                Some(scene),
                step,
                field,
                problem.message,
                &params,
            );
        }
    }

    /// Show transitions always settle at scale 1.0; an explicit `scale_to`
    /// != 1 is ignored (hide still uses `scale_to` exactly).
    fn check_show_scale_to_warning(
        &mut self,
        scene: &str,
        step: Option<usize>,
        field: &str,
        transition: &crate::model::Transition,
    ) {
        use crate::model::TransitionKind;
        if !matches!(
            transition.kind,
            Some(TransitionKind::Zoom | TransitionKind::FadeZoom)
        ) {
            return;
        }
        if let Some(to) = transition.scale_to {
            if (to - 1.0).abs() > 1e-9 {
                self.push(
                    Severity::Warning,
                    IssueKind::TransitionInvalid,
                    Some(scene),
                    step,
                    field,
                    "scale_to is ignored for show transitions; shown elements settle at scale 1.0."
                        .into(),
                    &[("reason", "show_scale_to"), ("value", &to.to_string())],
                );
            }
        }
    }

    fn check_step_transitions(&mut self, scene: &str, index: usize, step: &Step) {
        use crate::model::TransitionKind;
        use crate::transitions::TransitionContext;
        let field = |name: &str| format!("steps[{index}].{name}");
        match step {
            Step::Background {
                transition: Some(t),
                ..
            } => self.check_transition(
                scene,
                Some(index),
                &field("transition"),
                t,
                TransitionContext::Background,
            ),
            Step::Show {
                transition,
                move_transition,
                expression_transition,
                ..
            } => {
                if let Some(t) = transition {
                    let field = field("transition");
                    self.check_transition(scene, Some(index), &field, t, TransitionContext::Show);
                    self.check_show_scale_to_warning(scene, Some(index), &field, t);
                }
                if let Some(t) = move_transition {
                    self.check_transition(
                        scene,
                        Some(index),
                        &field("move_transition"),
                        t,
                        TransitionContext::Move,
                    );
                }
                if let Some(t) = expression_transition {
                    self.check_transition(
                        scene,
                        Some(index),
                        &field("expression_transition"),
                        t,
                        TransitionContext::Expression,
                    );
                }
            }
            Step::Hide {
                transition: Some(t),
                ..
            } => self.check_transition(
                scene,
                Some(index),
                &field("transition"),
                t,
                TransitionContext::Hide,
            ),
            Step::Jump {
                transition: Some(t),
                ..
            } => self.check_transition(
                scene,
                Some(index),
                &field("transition"),
                t,
                TransitionContext::Scene,
            ),
            Step::Choice { options, .. } => {
                for (i, option) in options.iter().enumerate() {
                    if let Some(t) = &option.transition {
                        self.check_transition(
                            scene,
                            Some(index),
                            &format!("options[{i}].transition"),
                            t,
                            TransitionContext::Scene,
                        );
                        if matches!(option.then, crate::model::StepThen::Continue(_))
                            && t.kind.is_some_and(|kind| kind != TransitionKind::None)
                        {
                            self.push(
                                Severity::Warning,
                                IssueKind::TransitionInvalid,
                                Some(scene),
                                Some(index),
                                format!("options[{i}].transition"),
                                "Transition on a `continue` choice option is ignored.".into(),
                                &[("reason", "continue_transition")],
                            );
                        }
                    }
                }
            }
            _ => {}
        }
    }

    fn check_hotspots(
        &mut self,
        scene: &str,
        step_index: usize,
        step: &Step,
        scene_camera: crate::story::CameraState,
    ) {
        let Step::Hotspots {
            complete,
            appear_transition,
            hover_transition,
            view_transition,
            hotspots,
            views,
            ..
        } = step
        else {
            return;
        };
        let base = format!("steps[{step_index}]");
        use crate::model::{HotspotArea, HotspotComplete, HotspotTarget, HotspotThen, Step as S};
        let element = crate::transitions::TransitionContext::Show;
        if let Some(t) = appear_transition {
            let field = format!("{base}.appear_transition");
            self.check_transition(scene, Some(step_index), &field, t, element);
            self.check_show_scale_to_warning(scene, Some(step_index), &field, t);
        }
        if let Some(t) = hover_transition {
            self.check_transition(
                scene,
                Some(step_index),
                &format!("{base}.hover_transition"),
                t,
                element,
            );
        }
        if !views.is_empty() && !hotspots.is_empty() {
            self.push(
                Severity::Error,
                IssueKind::HotspotInvalid,
                Some(scene),
                Some(step_index),
                format!("{base}.hotspots"),
                "A hotspots step must use either `hotspots` or `views`, not both.".into(),
                &[("reason", "hotspots_and_views")],
            );
        }
        if views.is_empty() {
            if let Some(t) = view_transition {
                self.check_transition(
                    scene,
                    Some(step_index),
                    &format!("{base}.view_transition"),
                    t,
                    crate::transitions::TransitionContext::Scene,
                );
            }
        } else if let Some(t) = view_transition {
            self.check_transition(
                scene,
                Some(step_index),
                &format!("{base}.view_transition"),
                t,
                crate::transitions::TransitionContext::Scene,
            );
        }
        // Collect hotspot lists and view checks.
        let mut all_groups: Vec<(
            String,
            &Vec<crate::model::Hotspot>,
            crate::story::CameraState,
        )> = Vec::new();
        if !views.is_empty() {
            if views.len() > 16 {
                self.push(
                    Severity::Error,
                    IssueKind::HotspotInvalid,
                    Some(scene),
                    Some(step_index),
                    format!("{base}.views"),
                    format!("A hotspots step allows 1..=16 views (got {}).", views.len()),
                    &[("reason", "view_count")],
                );
            }
            let mut view_ids = BTreeSet::new();
            for (vi, view) in views.iter().enumerate() {
                let vf = format!("{base}.views[{vi}]");
                if !is_valid_id(&view.id) {
                    self.push(
                        Severity::Error,
                        IssueKind::HotspotInvalid,
                        Some(scene),
                        Some(step_index),
                        format!("{vf}.id"),
                        format!("View id \"{}\" is invalid.", view.id),
                        &[("reason", "view_id")],
                    );
                } else if !view_ids.insert(view.id.as_str()) {
                    self.push(
                        Severity::Error,
                        IssueKind::HotspotInvalid,
                        Some(scene),
                        Some(step_index),
                        format!("{vf}.id"),
                        format!("Duplicate view id \"{}\".", view.id),
                        &[("reason", "duplicate_view")],
                    );
                }
                if let Some(bg) = &view.background {
                    if !is_valid_asset_path(bg) {
                        self.push(
                            Severity::Error,
                            IssueKind::HotspotInvalid,
                            Some(scene),
                            Some(step_index),
                            format!("{vf}.background"),
                            format!("View background \"{bg}\" is not a valid assets/ path."),
                            &[("asset", bg.as_str()), ("reason", "view_background")],
                        );
                    } else if !self.assets.contains(bg) {
                        self.push(
                            Severity::Error,
                            IssueKind::HotspotInvalid,
                            Some(scene),
                            Some(step_index),
                            format!("{vf}.background"),
                            format!("View background \"{bg}\" is missing."),
                            &[("asset", bg.as_str()), ("reason", "view_background")],
                        );
                    }
                }
                if let Some(cam) = &view.camera {
                    if !(1.0..=8.0).contains(&cam.zoom)
                        || cam.zoom.is_nan()
                        || !(0.0..=1.0).contains(&cam.x)
                        || !(0.0..=1.0).contains(&cam.y)
                    {
                        self.push(
                            Severity::Error,
                            IssueKind::HotspotInvalid,
                            Some(scene),
                            Some(step_index),
                            format!("{vf}.camera"),
                            "View camera must have zoom 1..=8 and x/y 0..=1.".into(),
                            &[("reason", "view_camera")],
                        );
                    }
                }
                let cam = view
                    .camera
                    .as_ref()
                    .map(|c| crate::story::CameraState {
                        zoom: c.zoom,
                        x: c.x,
                        y: c.y,
                    })
                    .unwrap_or(scene_camera);
                all_groups.push((format!("{vf}.hotspots"), &view.hotspots, cam));
            }
            // nav links after all view ids are known
            for (vi, view) in views.iter().enumerate() {
                if let Some(nav) = &view.nav {
                    for (side, target) in [
                        ("left", &nav.left),
                        ("right", &nav.right),
                        ("up", &nav.up),
                        ("down", &nav.down),
                    ] {
                        if let Some(target) = target {
                            if target == &view.id || !view_ids.contains(target.as_str()) {
                                self.push(
                                    Severity::Error,
                                    IssueKind::HotspotInvalid,
                                    Some(scene),
                                    Some(step_index),
                                    format!("{base}.views[{vi}].nav.{side}"),
                                    format!(
                                        "View nav {side} references invalid view \"{target}\"."
                                    ),
                                    &[("value", target.as_str()), ("reason", "view_nav")],
                                );
                            }
                        }
                    }
                }
            }
        } else {
            all_groups.push((format!("{base}.hotspots"), hotspots, scene_camera));
        }
        let mut hotspot_ids = BTreeSet::new();
        let mut required_count = 0usize;
        let mut conditional_required = 0usize;
        let mut total_hotspots = 0usize;
        for (prefix, group, group_camera) in &all_groups {
            total_hotspots += group.len();
            let mut rects: Vec<(String, f64, f64, f64, f64)> = Vec::new();
            if group.len() > 64 {
                self.push(
                    Severity::Error,
                    IssueKind::HotspotInvalid,
                    Some(scene),
                    Some(step_index),
                    prefix,
                    format!("A view allows at most 64 hotspots (got {}).", group.len()),
                    &[("reason", "hotspot_count")],
                );
            }
            for (hi, h) in group.iter().enumerate() {
                let hf = format!("{prefix}[{hi}]");
                if !is_valid_id(&h.id) {
                    self.push(
                        Severity::Error,
                        IssueKind::HotspotInvalid,
                        Some(scene),
                        Some(step_index),
                        format!("{hf}.id"),
                        format!("Hotspot id \"{}\" is invalid.", h.id),
                        &[("reason", "hotspot_id")],
                    );
                } else if !hotspot_ids.insert(h.id.as_str()) {
                    self.push(
                        Severity::Error,
                        IssueKind::HotspotInvalid,
                        Some(scene),
                        Some(step_index),
                        format!("{hf}.id"),
                        format!("Hotspot id \"{}\" is not unique within the step.", h.id),
                        &[("id", h.id.as_str()), ("reason", "duplicate_hotspot")],
                    );
                }
                if h.area.is_some() == h.target.is_some() {
                    self.push(
                        Severity::Error,
                        IssueKind::HotspotInvalid,
                        Some(scene),
                        Some(step_index),
                        &hf,
                        "Hotspot needs exactly one of `area` or `target`.".into(),
                        &[("reason", "area_target_xor")],
                    );
                }
                match &h.area {
                    Some(HotspotArea::Rect { x, y, w, h: height }) => {
                        if !(0.0..=1.0).contains(x)
                            || !(0.0..=1.0).contains(y)
                            || *w <= 0.0
                            || *height <= 0.0
                            || x + w > 1.000001
                            || y + height > 1.000001
                        {
                            self.push(
                                Severity::Error,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                format!("{hf}.area"),
                                "Hotspot rect must be inside 0..1 with positive width/height."
                                    .into(),
                                &[("reason", "rect_bounds")],
                            );
                        }
                    }
                    Some(HotspotArea::Polygon { points }) => {
                        if !(3..=64).contains(&points.len()) {
                            self.push(
                                Severity::Error,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                format!("{hf}.area.points"),
                                format!("Polygon needs 3..=64 points (got {}).", points.len()),
                                &[("reason", "polygon_points")],
                            );
                        }
                        if points
                            .iter()
                            .any(|p| !(0.0..=1.0).contains(&p.x) || !(0.0..=1.0).contains(&p.y))
                        {
                            self.push(
                                Severity::Error,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                format!("{hf}.area.points"),
                                "Polygon points must be 0..=1.".into(),
                                &[("reason", "polygon_bounds")],
                            );
                        } else if points.len() >= 3 && polygon_self_intersects(points) {
                            self.push(
                                Severity::Error,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                format!("{hf}.area.points"),
                                "Polygon edges must not self-intersect.".into(),
                                &[("reason", "polygon_self_intersection")],
                            );
                        }
                    }
                    None => {}
                }
                match &h.area {
                    Some(HotspotArea::Rect { x, y, w, h: hh }) => {
                        if w * 1280.0 < 24.0 || hh * 720.0 < 24.0 {
                            self.push(
                                Severity::Warning,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                &format!("{hf}.area"),
                                "Hotspot is smaller than 24x24 px at 1280x720.".into(),
                                &[("id", h.id.as_str()), ("reason", "tiny_target")],
                            );
                        }
                        if aspect_outside(*x, *y, x + w, y + hh, *group_camera) {
                            self.push(
                                Severity::Warning,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                &format!("{hf}.area"),
                                "Hotspot may be outside the visible frame at 4:3 or 21:9.".into(),
                                &[("id", h.id.as_str()), ("reason", "aspect_outside")],
                            );
                        }
                    }
                    Some(HotspotArea::Polygon { points }) if !points.is_empty() => {
                        let minx = points.iter().map(|p| p.x).fold(f64::INFINITY, f64::min);
                        let maxx = points.iter().map(|p| p.x).fold(f64::NEG_INFINITY, f64::max);
                        let miny = points.iter().map(|p| p.y).fold(f64::INFINITY, f64::min);
                        let maxy = points.iter().map(|p| p.y).fold(f64::NEG_INFINITY, f64::max);
                        if (maxx - minx) * 1280.0 < 24.0 || (maxy - miny) * 720.0 < 24.0 {
                            self.push(
                                Severity::Warning,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                &format!("{hf}.area"),
                                "Hotspot is smaller than 24x24 px at 1280x720.".into(),
                                &[("id", h.id.as_str()), ("reason", "tiny_target")],
                            );
                        }
                        if aspect_outside(minx, miny, maxx, maxy, *group_camera) {
                            self.push(
                                Severity::Warning,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                &format!("{hf}.area"),
                                "Hotspot may be outside the visible frame at 4:3 or 21:9.".into(),
                                &[("id", h.id.as_str()), ("reason", "aspect_outside")],
                            );
                        }
                    }
                    _ => {}
                }
                if let Some(HotspotArea::Rect { x, y, w, h: hh }) = &h.area {
                    for (oid, ox, oy, ow, oh) in &rects {
                        if *x < ox + ow && ox < &(*x + *w) && *y < oy + oh && oy < &(*y + *hh) {
                            self.push(
                                Severity::Warning,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                &format!("{prefix}[{hi}].area"),
                                format!("Hotspot overlaps \"{oid}\"."),
                                &[
                                    ("id", h.id.as_str()),
                                    ("value", oid.as_str()),
                                    ("reason", "overlap"),
                                ],
                            );
                        }
                    }
                    rects.push((h.id.clone(), *x, *y, *w, *hh));
                }
                if let Some(HotspotTarget::Sprite { character }) = &h.target {
                    if self.project.character(character).is_none() {
                        self.push(
                            Severity::Warning,
                            IssueKind::HotspotInvalid,
                            Some(scene),
                            Some(step_index),
                            format!("{hf}.target"),
                            format!("Hotspot targets unknown character \"{character}\"."),
                            &[("value", character.as_str()), ("reason", "unknown_target")],
                        );
                    }
                } else if let Some(HotspotTarget::Insert { insert }) = &h.target {
                    if insert.trim().is_empty() {
                        self.push(
                            Severity::Warning,
                            IssueKind::HotspotInvalid,
                            Some(scene),
                            Some(step_index),
                            format!("{hf}.target"),
                            "Hotspot targets an empty insert id.".into(),
                            &[("reason", "unknown_target")],
                        );
                    }
                }
                if let Some(image) = &h.hover_image {
                    if !is_valid_asset_path(image) || !self.assets.contains(image) {
                        self.push(
                            Severity::Error,
                            IssueKind::HotspotInvalid,
                            Some(scene),
                            Some(step_index),
                            format!("{hf}.hover_image"),
                            format!("Hotspot hover_image \"{image}\" is missing or invalid."),
                            &[("asset", image.as_str()), ("reason", "hover_image")],
                        );
                    }
                }
                if h.required {
                    required_count += 1;
                    if h.condition.is_some() {
                        conditional_required += 1;
                    }
                    if matches!(h.then, Some(HotspotThen::Goto { .. })) {
                        self.push(
                            Severity::Warning,
                            IssueKind::HotspotInvalid,
                            Some(scene),
                            Some(step_index),
                            format!("{hf}.then"),
                            "Required hotspot with goto ends the step before completion.".into(),
                            &[("reason", "required_goto")],
                        );
                    }
                }
                match &h.then {
                    Some(HotspotThen::Goto { goto }) => {
                        if self.project.scene(goto).is_none() {
                            self.push(
                                Severity::Error,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                format!("{hf}.then.goto"),
                                format!("Hotspot jumps to unknown scene \"{goto}\"."),
                                &[("target", goto.as_str()), ("reason", "missing_target")],
                            );
                        }
                    }
                    Some(HotspotThen::Examine { examine }) => {
                        if examine.steps.is_empty() {
                            self.push(
                                Severity::Warning,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                format!("{hf}.then.examine"),
                                "Examine has no steps.".into(),
                                &[("reason", "empty_examine")],
                            );
                        }
                        let mut nested = false;
                        for (si, s) in examine.steps.iter().enumerate() {
                            if let S::Line { speaker, text, .. } = s {
                                if let Some(speaker) = speaker {
                                    if !speaker.trim().is_empty()
                                        && self.project.character(speaker).is_none()
                                    {
                                        self.push(
                                            Severity::Error,
                                            IssueKind::UnknownCharacter,
                                            Some(scene),
                                            Some(step_index),
                                            format!("{hf}.then.examine.steps[{si}].speaker"),
                                            format!(
                                                "Examine line in scene \"{}\" uses character \"{speaker}\", which is not in the character library. Add the character or fix the id.",
                                                self.label(scene)
                                            ),
                                            &[("character", speaker.as_str())],
                                        );
                                    }
                                }
                                self.check_rich_text(
                                    Some(scene),
                                    Some(step_index),
                                    &format!("{hf}.then.examine.steps[{si}].text"),
                                    text,
                                    false,
                                );
                            }
                            match s {
                                S::Line { .. }
                                | S::InsertShow { .. }
                                | S::InsertHide { .. }
                                | S::SceneEffect { .. }
                                | S::Camera { .. }
                                | S::Set { .. }
                                | S::Music { .. }
                                | S::Sound { .. } => {}
                                S::Hotspots { .. } | S::Choice { .. } => {
                                    nested = true;
                                }
                                _ => {
                                    self.push(Severity::Error, IssueKind::HotspotInvalid, Some(scene), Some(step_index), format!("{hf}.then.examine.steps"), "Examine allows only line/insert_show/insert_hide/scene_effect/camera/set/music/sound.".into(), &[("reason", "examine_step")]);
                                }
                            }
                        }
                        if nested {
                            self.push(
                                Severity::Error,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                format!("{hf}.then.examine.steps"),
                                "Nested interactive steps are not allowed in examine.".into(),
                                &[("reason", "examine_nested")],
                            );
                        }
                    }
                    Some(HotspotThen::Continue(_)) | None => {
                        if h.then.is_none() {
                            self.push(
                                Severity::Error,
                                IssueKind::HotspotInvalid,
                                Some(scene),
                                Some(step_index),
                                format!("{hf}.then"),
                                "Hotspot is missing `then`.".into(),
                                &[("reason", "missing_then")],
                            );
                        }
                    }
                }
                if let Some(condition) = &h.condition {
                    self.check_condition(
                        scene,
                        Some(step_index),
                        &format!("{hf}.condition"),
                        condition,
                    );
                }
                self.check_effects(scene, &hf, &h.effects);
            }
        }
        if views.is_empty() && total_hotspots == 0 {
            self.push(
                Severity::Error,
                IssueKind::HotspotInvalid,
                Some(scene),
                Some(step_index),
                format!("{base}.hotspots"),
                "Hotspots step has no hotspots.".into(),
                &[("reason", "empty_hotspots")],
            );
        }
        if *complete == HotspotComplete::AllRequired {
            if required_count == 0 {
                self.push(
                    Severity::Error,
                    IssueKind::HotspotInvalid,
                    Some(scene),
                    Some(step_index),
                    &base,
                    "complete: all_required needs at least one required hotspot.".into(),
                    &[("reason", "no_required")],
                );
            }
            if conditional_required > 0 {
                self.push(
                    Severity::Warning,
                    IssueKind::HotspotInvalid,
                    Some(scene),
                    Some(step_index),
                    &base,
                    "A required hotspot has a condition; completion may be impossible.".into(),
                    &[("reason", "conditional_required")],
                );
            }
        }
        let all_conditional = total_hotspots > 0
            && all_groups
                .iter()
                .all(|(_, g, _)| g.iter().all(|h| h.condition.is_some()));
        if all_conditional {
            self.push(
                Severity::Warning,
                IssueKind::HotspotInvalid,
                Some(scene),
                Some(step_index),
                &base,
                "All hotspots are conditional; the step may be skipped when none are visible."
                    .into(),
                &[("reason", "all_conditional")],
            );
        }
    }

    fn check_insert_id(&mut self, scene: &str, step: Option<usize>, insert: &str) {
        if !is_valid_id(insert) {
            self.push(
                Severity::Error,
                IssueKind::InsertInvalidId,
                Some(scene),
                step,
                "insert",
                format!("Insert id \"{insert}\" is invalid; use lowercase letters, digits and underscores."),
                &[("id", insert), ("reason", "insert_id")],
            );
        }
    }

    fn check_insert_transition(
        &mut self,
        scene: &str,
        step: Option<usize>,
        field: &str,
        t: &crate::model::Transition,
    ) {
        for problem in
            crate::transitions::validate(t, crate::transitions::TransitionContext::Insert)
        {
            let mut params = vec![("reason", problem.reason)];
            if let Some(value) = problem.value.as_deref() {
                params.push(("value", value));
            }
            self.push(
                Severity::Error,
                IssueKind::InsertValue,
                Some(scene),
                step,
                field,
                problem.message,
                &params,
            );
        }
    }

    fn check_renderable(
        &mut self,
        scene: Option<&str>,
        step: Option<usize>,
        field: &str,
        text: &str,
    ) {
        let Some(coverable) = self.coverable else {
            return;
        };
        let mut missing: Vec<char> = Vec::new();
        let mut truncated = false;
        for character in text.chars() {
            if character.is_control() {
                continue;
            }
            if !coverable.contains(&(character as u32)) && !missing.contains(&character) {
                if missing.len() == 8 {
                    truncated = true;
                    break;
                }
                missing.push(character);
            }
        }
        if missing.is_empty() {
            return;
        }
        let mut list: Vec<String> = missing.iter().map(|c| format!("\"{c}\"")).collect();
        if truncated {
            list.push("…".into());
        }
        let where_ = match scene {
            Some(scene) => format!("Scene \"{}\"", self.label(scene)),
            None => "The project".to_string(),
        };
        self.push(
            Severity::Warning,
            IssueKind::UnrenderableCharacters,
            scene,
            step,
            field,
            format!(
                "{where_} uses characters the game font can't show: {}. Add a different font or change the text.",
                list.join(", ")
            ),
        &[("chars", &list.join(", "))]);
    }

    fn check_asset(&mut self, scene: &str, step: Option<usize>, field: &str, asset: &str) {
        if !is_valid_asset_path(asset) {
            self.push(
                Severity::Error,
                IssueKind::InvalidAssetPath,
                Some(scene),
                step,
                field,
                format!(
                    "Scene \"{}\" uses asset path \"{asset}\", which is not a valid path inside assets/. Use a path like \"assets/images/bg.png\".",
                    self.label(scene)
                ),
            &[("asset", asset)]);
        } else if !self.assets.contains(asset) {
            self.push(
                Severity::Error,
                IssueKind::MissingAsset,
                Some(scene),
                step,
                field,
                format!(
                    "Scene \"{}\" uses missing asset \"{asset}\". Import it or choose another file.",
                    self.label(scene)
                ),
            &[("asset", asset)]);
        }
    }

    fn check_exit(&mut self, scene: &'a Scene) {
        let scene_id = scene.id.as_str();
        let label = self.label(scene_id);
        match &scene.exit {
            Exit::Goto { scene: target } => {
                if self.project.scene(target).is_none() {
                    self.push(
                        Severity::Error,
                        IssueKind::DeadEnd,
                        Some(scene_id),
                        None,
                        "target",
                        format!(
                            "Scene \"{label}\" jumps to \"{target}\", which does not exist. Fix the target or add that scene."
                        ),
                    &[("target", target), ("reason", "missing_target")]);
                }
            }
            Exit::Choice { options } => {
                if options.is_empty() {
                    self.push(
                        Severity::Error,
                        IssueKind::DeadEnd,
                        Some(scene_id),
                        None,
                        "options",
                        format!(
                            "Scene \"{label}\" has a choice with no options, so the story stops there. Add at least one option."
                        ),
                    &[("reason", "no_options")]);
                } else if options.iter().all(|option| option.condition.is_some()) {
                    self.push(
                        Severity::Warning,
                        IssueKind::DeadEnd,
                        Some(scene_id),
                        None,
                        "options",
                        format!(
                            "Scene \"{label}\" only offers conditional choices. If no condition is true the story stops. Add an option without a condition as a fallback."
                        ),
                    &[("reason", "only_conditional")]);
                }
                for (index, option) in options.iter().enumerate() {
                    if self.project.scene(&option.target).is_none() {
                        self.push(
                            Severity::Error,
                            IssueKind::DeadEnd,
                            Some(scene_id),
                            None,
                            format!("options[{index}].target"),
                            format!(
                                "Scene \"{label}\" option {} goes to \"{}\", which does not exist. Fix the target or add that scene.",
                                index + 1,
                                option.target
                            ),
                        &[("target", &option.target), ("reason", "missing_target")]);
                    }
                    self.check_renderable(
                        Some(scene_id),
                        None,
                        &format!("options[{index}].text"),
                        &option.text,
                    );
                    if let Some(transition) = &option.transition {
                        self.check_transition(
                            scene_id,
                            None,
                            &format!("options[{index}].transition"),
                            transition,
                            crate::transitions::TransitionContext::Scene,
                        );
                    }
                    self.check_rich_text(
                        Some(scene_id),
                        None,
                        &format!("options[{index}].text"),
                        &option.text,
                        true,
                    );
                    if let Some(condition) = &option.condition {
                        self.check_condition(
                            scene_id,
                            None,
                            &format!("options[{index}].condition"),
                            condition,
                        );
                    }
                    self.check_effects(scene_id, &format!("options[{index}]"), &option.effects);
                }
            }
            Exit::Branch { cases, default } => {
                for (index, case) in cases.iter().enumerate() {
                    if self.project.scene(&case.target).is_none() {
                        self.push(
                            Severity::Error,
                            IssueKind::DeadEnd,
                            Some(scene_id),
                            None,
                            format!("cases[{index}].target"),
                            format!(
                                "Scene \"{label}\" branch case {} goes to \"{}\", which does not exist. Fix the target or add that scene.",
                                index + 1,
                                case.target
                            ),
                        &[("target", &case.target), ("reason", "missing_target")]);
                    }
                    self.check_condition(
                        scene_id,
                        None,
                        &format!("cases[{index}].condition"),
                        &case.condition,
                    );
                }
                if self.project.scene(default).is_none() {
                    self.push(
                        Severity::Error,
                        IssueKind::DeadEnd,
                        Some(scene_id),
                        None,
                        "default",
                        format!(
                            "Scene \"{label}\" branch fallback goes to \"{default}\", which does not exist. Fix the target or add that scene."
                        ),
                    &[("target", default), ("reason", "missing_target")]);
                }
            }
            Exit::End => {}
        }
    }

    fn check_effects(&mut self, scene: &str, base: &str, effects: &[Effect]) {
        for (index, effect) in effects.iter().enumerate() {
            match effect {
                Effect::Set { variable, value } => {
                    let _ = self.check_variable_use(
                        scene,
                        None,
                        &format!("{base}.effects[{index}].variable"),
                        variable,
                        Some((&format!("{base}.effects[{index}].value"), value)),
                    );
                }
            }
        }
    }

    fn check_condition(
        &mut self,
        scene: &str,
        step: Option<usize>,
        base: &str,
        condition: &Condition,
    ) {
        for (index, comparison) in condition.all.iter().enumerate() {
            let kind = self.check_variable_use(
                scene,
                step,
                &format!("{base}.all[{index}].variable"),
                &comparison.variable,
                Some((&format!("{base}.all[{index}].value"), &comparison.value)),
            );
            if kind == Some(VariableKind::Bool) && is_ordering(comparison.op) {
                self.push(
                    Severity::Error,
                    IssueKind::TypeMismatch,
                    Some(scene),
                    step,
                    format!("{base}.all[{index}].op"),
                    format!(
                        "Variable \"{}\" is a yes/no variable; it can only be compared with \"is\" or \"is not\".",
                        comparison.variable
                    ),
                &[("variable", &comparison.variable), ("reason", "bool_ordering")]);
            }
        }
    }

    /// Check a variable reference and, when `value` is given, that the value has
    /// the variable's declared type. Returns the variable's kind when known.
    fn check_variable_use(
        &mut self,
        scene: &str,
        step: Option<usize>,
        field: &str,
        variable: &str,
        value: Option<(&str, &Value)>,
    ) -> Option<VariableKind> {
        if variable.is_empty() {
            self.push(
                Severity::Error,
                IssueKind::UnknownVariable,
                Some(scene),
                step,
                field,
                format!(
                    "Scene \"{}\" has a place where no variable is chosen. Choose one or declare a new one.",
                    self.label(scene)
                ),
                &[("variable", variable), ("reason", "unset")],
            );
            return None;
        }
        let Some(kind) = self.variables.get(variable).copied() else {
            self.push(
                Severity::Error,
                IssueKind::UnknownVariable,
                Some(scene),
                step,
                field,
                format!(
                    "Scene \"{}\" uses variable \"{variable}\", which is not declared. Declare the variable or fix the name.",
                    self.label(scene)
                ),
            &[("variable", variable)]);
            return None;
        };
        let Some((value_field, value)) = value else {
            return Some(kind);
        };
        let found = value_kind_name(value);
        let expected = kind_name(kind);
        if !value_matches(value, kind) {
            self.push(
                Severity::Error,
                IssueKind::TypeMismatch,
                Some(scene),
                step,
                value_field.to_string(),
                format!(
                    "Variable \"{variable}\" is {expected}, but this value is {found}. Use a matching value."
                ),
            &[("variable", variable), ("expected", expected), ("actual", found), ("reason", "value")]);
        }
        Some(kind)
    }

    fn check_reachability(&mut self) {
        let start = self.project.meta.start_scene.as_str();
        if self.project.scene(start).is_none() {
            return;
        }
        let mut reachable = BTreeSet::new();
        let mut stack = vec![start.to_string()];
        while let Some(id) = stack.pop() {
            if !reachable.insert(id.clone()) {
                continue;
            }
            let Some(scene) = self.project.scene(&id) else {
                continue;
            };
            let mut step_targets = Vec::new();
            for step in &scene.steps {
                collect_step_targets(step, &mut step_targets);
            }
            for target in step_targets.into_iter().chain(all_targets(&scene.exit)) {
                if self.project.scene(target).is_some() {
                    stack.push(target.to_string());
                }
            }
        }

        for id in self.project.scenes.keys() {
            if !reachable.contains(id) {
                self.push(
                    Severity::Warning,
                    IssueKind::UnreachableScene,
                    Some(id),
                    None,
                    "scene",
                    format!(
                        "Scene \"{}\" cannot be reached from the start scene. Link it from another scene or delete it.",
                        self.label(id)
                    ),
                &[]);
            }
        }
    }

    /// Silent scenes (only `set` steps or none) joined by `goto`/`branch` exits
    /// can loop without ever presenting anything; the runtime stops with
    /// `stuck_at()`. Flag every scene that is part of such a cycle.
    fn check_cycles(&mut self) {
        let silent: BTreeSet<String> = self
            .project
            .scenes
            .values()
            .filter(|scene| is_silent(scene))
            .map(|scene| scene.id.clone())
            .collect();

        let mut flagged = BTreeSet::new();
        for id in self.project.scenes.keys() {
            if !silent.contains(id) || !self.reaches_itself(id, &silent) {
                continue;
            }
            if flagged.insert(id.clone()) {
                self.push(
                    Severity::Warning,
                    IssueKind::Cycle,
                    Some(id),
                    None,
                    "exit",
                    format!(
                        "Scene \"{}\" loops forever without any dialogue or choice. Add a line, a choice or an ending to break the loop.",
                        self.label(id)
                    ),
                &[]);
            }
        }
    }

    fn reaches_itself(&self, start: &str, silent: &BTreeSet<String>) -> bool {
        let mut seen = BTreeSet::new();
        let mut stack: Vec<String> = Vec::new();
        if let Some(scene) = self.project.scene(start) {
            for target in silent_targets(scene) {
                if silent.contains(target) {
                    stack.push(target.to_string());
                }
            }
        }
        while let Some(id) = stack.pop() {
            if id == start {
                return true;
            }
            if !seen.insert(id.clone()) {
                continue;
            }
            if let Some(scene) = self.project.scene(&id) {
                for target in silent_targets(scene) {
                    if silent.contains(target) {
                        stack.push(target.to_string());
                    }
                }
            }
        }
        false
    }
}

fn is_silent(scene: &Scene) -> bool {
    // Only steps before the first unconditional jump are reachable; a line
    // after such a jump never presents anything.
    !scene
        .steps
        .iter()
        .take_while(|step| !matches!(step, Step::Jump { when: None, .. }))
        .any(|step| matches!(step, Step::Line { .. } | Step::Choice { .. }))
}

/// Targets followed without player interaction: jumps plus goto/branch exits.
fn silent_targets(scene: &Scene) -> Vec<&str> {
    scene
        .steps
        .iter()
        .flat_map(|step| match step {
            Step::Jump { to, .. } => vec![to.as_str()],
            Step::Choice { options, .. } => options
                .iter()
                .filter_map(|option| match &option.then {
                    StepThen::Goto { goto } => Some(goto.as_str()),
                    StepThen::Continue(_) => None,
                })
                .collect(),
            _ => Vec::new(),
        })
        .chain(exit_targets(&scene.exit))
        .collect()
}

fn is_ordering(op: crate::model::CompareOp) -> bool {
    matches!(
        op,
        crate::model::CompareOp::Lt
            | crate::model::CompareOp::Le
            | crate::model::CompareOp::Gt
            | crate::model::CompareOp::Ge
    )
}

fn is_valid_asset_path(path: &str) -> bool {
    path.starts_with("assets/") && crate::bundle::validate_entry_path(path).is_ok()
}

/// Every scene a step can lead to, including hotspot goto (top-level, views and examine substeps).
fn collect_step_targets<'a>(step: &'a Step, out: &mut Vec<&'a str>) {
    match step {
        Step::Jump { to, .. } => out.push(to.as_str()),
        Step::Choice { options, .. } => {
            for option in options {
                if let StepThen::Goto { goto } = &option.then {
                    out.push(goto.as_str());
                }
            }
        }
        Step::Hotspots {
            hotspots, views, ..
        } => {
            collect_hotspot_targets(hotspots, out);
            for view in views {
                collect_hotspot_targets(&view.hotspots, out);
            }
        }
        _ => {}
    }
}

fn collect_hotspot_targets<'a>(hotspots: &'a [Hotspot], out: &mut Vec<&'a str>) {
    for hotspot in hotspots {
        match &hotspot.then {
            Some(HotspotThen::Goto { goto }) => out.push(goto.as_str()),
            Some(HotspotThen::Examine { examine }) => {
                for step in &examine.steps {
                    collect_step_targets(step, out);
                }
            }
            _ => {}
        }
    }
}

/// Targets reachable from an exit without any player interaction.
fn exit_targets(exit: &Exit) -> Vec<&str> {
    match exit {
        Exit::Goto { scene } => vec![scene.as_str()],
        Exit::Branch { cases, default } => cases
            .iter()
            .map(|case| case.target.as_str())
            .chain(std::iter::once(default.as_str()))
            .collect(),
        // A choice presents something (the choice), and `end` stops.
        Exit::Choice { .. } | Exit::End => Vec::new(),
    }
}

/// Every scene an exit can lead to, ignoring conditions and player choice.
fn all_targets(exit: &Exit) -> Vec<&str> {
    match exit {
        Exit::Goto { scene } => vec![scene.as_str()],
        Exit::Choice { options } => options
            .iter()
            .map(|option| option.target.as_str())
            .collect(),
        Exit::Branch { cases, default } => cases
            .iter()
            .map(|case| case.target.as_str())
            .chain(std::iter::once(default.as_str()))
            .collect(),
        Exit::End => Vec::new(),
    }
}

fn value_matches(value: &Value, kind: VariableKind) -> bool {
    matches!(
        (value, kind),
        (Value::Bool(_), VariableKind::Bool)
            | (Value::Int(_), VariableKind::Int)
            | (Value::Text(_), VariableKind::Text)
    )
}

fn kind_name(kind: VariableKind) -> &'static str {
    match kind {
        VariableKind::Bool => "a yes/no variable",
        VariableKind::Int => "an integer variable",
        VariableKind::Text => "a text variable",
    }
}

fn value_kind_name(value: &Value) -> &'static str {
    match value {
        Value::Bool(_) => "a bool",
        Value::Int(_) => "an integer",
        Value::Text(_) => "text",
    }
}

/// Visible frame at 16:9 is the full 0..1 image; 4:3 shows x 0.125..0.875
/// and 21:9 shows y 0.119..0.881 of the 16:9 cover image. Warn when the area
/// is not fully visible at some aspect ratio.
fn aspect_outside(x1: f64, y1: f64, x2: f64, y2: f64, camera: crate::story::CameraState) -> bool {
    let zoom = camera.zoom.clamp(1.0, 8.0);
    let half_x_16_9 = 0.5 / zoom;
    let half_y_16_9 = 0.5 / zoom;
    let half_x_4_3 = half_x_16_9 * 0.75;
    let half_y_21_9 = half_y_16_9 * (16.0 / 21.0);
    let in_4_3 = x1 >= camera.x - half_x_4_3
        && x2 <= camera.x + half_x_4_3
        && y1 >= camera.y - half_y_16_9
        && y2 <= camera.y + half_y_16_9;
    let in_21_9 = x1 >= camera.x - half_x_16_9
        && x2 <= camera.x + half_x_16_9
        && y1 >= camera.y - half_y_21_9
        && y2 <= camera.y + half_y_21_9;
    !in_4_3 || !in_21_9
}

fn polygon_self_intersects(points: &[crate::model::FractionPoint]) -> bool {
    fn orient(
        a: &crate::model::FractionPoint,
        b: &crate::model::FractionPoint,
        c: &crate::model::FractionPoint,
    ) -> f64 {
        (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    }
    fn seg(
        a: &crate::model::FractionPoint,
        b: &crate::model::FractionPoint,
        c: &crate::model::FractionPoint,
        d: &crate::model::FractionPoint,
    ) -> bool {
        let o1 = orient(a, b, c);
        let o2 = orient(a, b, d);
        let o3 = orient(c, d, a);
        let o4 = orient(c, d, b);
        (o1 > 0.0) != (o2 > 0.0) && (o3 > 0.0) != (o4 > 0.0)
    }
    let n = points.len();
    for i in 0..n {
        for j in (i + 2)..n {
            if i == 0 && j == n - 1 {
                continue;
            }
            if seg(
                &points[i],
                &points[(i + 1) % n],
                &points[j],
                &points[(j + 1) % n],
            ) {
                return true;
            }
        }
    }
    false
}

#[cfg(test)]
mod params_tests {
    use super::*;
    use crate::model::{ProjectMeta, FORMAT_VERSION};

    #[test]
    fn every_issue_kind_carries_params_for_its_message() {
        let project = Project {
            meta: ProjectMeta {
                format_version: FORMAT_VERSION,
                title: "T".into(),
                game_id: None,
                start_scene: "start".into(),
                variables: vec![],
                ui: None,
                assets: Default::default(),
            },
            characters: Default::default(),
            scenes: Default::default(),
        };
        let assets = AssetIndex::new();
        let mut validator = Validator::new(&project, &assets, None, None, None, None);
        let kinds = [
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
            IssueKind::TypeMismatch,
            IssueKind::UnrenderableCharacters,
            IssueKind::MissingCredits,
            IssueKind::FontFallback,
            IssueKind::ThemeValue,
            IssueKind::ThemeMissingAsset,
            IssueKind::ThemeInvalidAssetPath,
            IssueKind::ThemeMissingFontLicense,
        ];
        for kind in kinds {
            validator.push(
                Severity::Warning,
                kind,
                Some("start"),
                Some(0),
                "field",
                format!("Problem \"value\" for {}.", kind.as_str()),
                &[("value", "value")],
            );
        }
        assert!(validator.issues.iter().all(|issue| {
            issue.params.get("value").map(String::as_str) == Some("value")
                && issue.message.contains("value")
                && issue.params.get("scene_title").map(String::as_str) == Some("start")
        }));
    }
}
