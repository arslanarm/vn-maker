//! Optional root `screens.json` (v1): splash/help/credits/jukebox/achievements.
//!
//! Theme controls how screens look; this file owns their words and game data.
//! Unknown keys are rejected; validation checks ids, assets and conditions.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::error::{FormatError, Result};
use crate::issues::default_target;
use crate::model::{is_valid_id, CompareOp, Condition, Value, VariableKind};
use crate::validate::{AssetIndex, Issue, IssueKind, Severity};
use crate::Project;

pub const SCREENS_VERSION: u32 = 1;
pub const SCREENS_FILE: &str = "screens.json";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Screens {
    pub screens_version: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub splash: Vec<SplashEntry>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub help: Vec<HelpSection>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub credits: Vec<CreditSection>,
    #[serde(default, skip_serializing_if = "Jukebox::is_empty")]
    pub jukebox: Jukebox,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub achievements: Vec<Achievement>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extras_order: Option<Vec<String>>,
}

impl Default for Screens {
    fn default() -> Self {
        Screens {
            screens_version: SCREENS_VERSION,
            splash: Vec::new(),
            help: Vec::new(),
            credits: Vec::new(),
            jukebox: Jukebox::default(),
            achievements: Vec::new(),
            extras_order: None,
        }
    }
}

impl Screens {
    pub fn from_json(text: &str) -> Result<Screens> {
        let value: serde_json::Value =
            serde_json::from_str(text).map_err(|error| FormatError::Parse {
                path: SCREENS_FILE.into(),
                message: error.to_string(),
            })?;
        let version = value
            .get("screens_version")
            .and_then(serde_json::Value::as_u64)
            .map(|v| v.min(u32::MAX as u64) as u32)
            .unwrap_or(SCREENS_VERSION);
        if version > SCREENS_VERSION {
            return Err(FormatError::UnsupportedVersion {
                found: version,
                supported: SCREENS_VERSION,
            });
        }
        if version != SCREENS_VERSION {
            return Err(FormatError::Parse {
                path: SCREENS_FILE.into(),
                message: format!(
                    "screens_version {version} is not supported; expected {SCREENS_VERSION}."
                ),
            });
        }
        serde_json::from_value(value).map_err(|error| FormatError::Parse {
            path: SCREENS_FILE.into(),
            message: error.to_string(),
        })
    }

    pub fn to_json(&self) -> Result<String> {
        let mut text =
            serde_json::to_string_pretty(self).map_err(|error| FormatError::Serialize {
                path: SCREENS_FILE.into(),
                message: error.to_string(),
            })?;
        text.push('\n');
        Ok(text)
    }

    /// True when the file contributes no screen content (absent/empty needs no
    /// template support). `extras_order` alone is not content.
    pub fn is_empty(&self) -> bool {
        self.splash.is_empty()
            && self.help.is_empty()
            && self.credits.is_empty()
            && self.jukebox.tracks.is_empty()
            && self.achievements.is_empty()
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct SplashEntry {
    pub id: String,
    pub text: String,
    #[serde(default = "default_true", skip_serializing_if = "is_true")]
    pub click_to_continue: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u32>,
}

impl Default for SplashEntry {
    fn default() -> Self {
        SplashEntry {
            id: String::new(),
            text: String::new(),
            click_to_continue: true,
            duration_ms: None,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct HelpRow {
    pub keys: String,
    pub action: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct HelpSection {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rows: Vec<HelpRow>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct CreditBlock {
    pub heading: String,
    pub body: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct CreditSection {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sections: Vec<CreditBlock>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Jukebox {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tracks: Vec<JukeboxTrack>,
}

impl Jukebox {
    pub fn is_empty(&self) -> bool {
        self.tracks.is_empty()
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct JukeboxTrack {
    pub id: String,
    pub title: String,
    pub asset: String,
    #[serde(default = "default_true", skip_serializing_if = "is_true")]
    pub r#loop: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requires_achievement: Option<String>,
}

impl Default for JukeboxTrack {
    fn default() -> Self {
        JukeboxTrack {
            id: String::new(),
            title: String::new(),
            asset: String::new(),
            r#loop: true,
            requires_achievement: None,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Achievement {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default, skip_serializing_if = "is_false")]
    pub hidden: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default)]
    pub condition: Condition,
}

fn is_true(value: &bool) -> bool {
    *value
}

fn default_true() -> bool {
    true
}

fn is_false(value: &bool) -> bool {
    !*value
}

fn issue(
    severity: Severity,
    kind: IssueKind,
    field: &str,
    reason: &str,
    message: String,
    extra: &[(&str, &str)],
) -> Issue {
    let mut params = BTreeMap::new();
    params.insert("field".to_string(), field.to_string());
    params.insert("reason".to_string(), reason.to_string());
    for (key, value) in extra {
        params.insert((*key).to_string(), (*value).to_string());
    }
    let target = default_target(kind, None, None, None, field, &params);
    Issue {
        severity,
        kind,
        reason: Some(reason.to_string()),
        scene: None,
        step: None,
        field: field.to_string(),
        message,
        params,
        target,
    }
}

fn text_limit(issues: &mut Vec<Issue>, field: &str, value: &str, max: usize) {
    if value.trim().is_empty() {
        issues.push(issue(
            Severity::Error,
            IssueKind::ScreensInvalid,
            field,
            "empty_text",
            format!("{field} must not be empty."),
            &[("field", field)],
        ));
    } else if value.chars().count() > max {
        issues.push(issue(
            Severity::Error,
            IssueKind::ScreensInvalid,
            field,
            "text_too_long",
            format!("{field} must be at most {max} characters."),
            &[("actual", &value.chars().count().to_string())],
        ));
    }
}

fn slug(issues: &mut Vec<Issue>, field: &str, id: &str, seen: &mut BTreeSet<String>) {
    if !is_valid_id(id) {
        issues.push(issue(
            Severity::Error,
            IssueKind::ScreensInvalid,
            field,
            "invalid_id",
            format!("{field} \"{id}\" is not a valid id (use lowercase letters, digits and underscores)."),
            &[("id", id), ("value", id)],
        ));
    } else if !seen.insert(id.to_string()) {
        issues.push(issue(
            Severity::Error,
            IssueKind::ScreensInvalid,
            field,
            "duplicate_id",
            format!("{field} repeats id \"{id}\"."),
            &[("id", id), ("value", id)],
        ));
    }
}

fn asset(issues: &mut Vec<Issue>, assets: &AssetIndex, field: &str, path: &str, prefix: &str) {
    let safe = path.starts_with(prefix) && crate::bundle::validate_entry_path(path).is_ok();
    if !safe {
        issues.push(issue(
            Severity::Error,
            IssueKind::ScreensInvalid,
            field,
            "invalid_path",
            format!("{field} \"{path}\" must be a project-relative path under {prefix}."),
            &[("asset", path)],
        ));
    } else if !assets.contains(path) {
        issues.push(issue(
            Severity::Error,
            IssueKind::ScreensInvalid,
            field,
            "missing_asset",
            format!("{field} points at missing asset \"{path}\"."),
            &[("asset", path)],
        ));
    }
}

/// A file `screens.json` points at: the field, the path and the folder it
/// must sit in.
struct AssetRef<'a> {
    field: String,
    path: &'a str,
    prefix: &'static str,
}

/// The one walk over every file `screens.json` points at (achievement icons
/// in the Extras gallery, jukebox tracks). `validate` checks each path,
/// [`screens_asset_paths`] counts them as used.
fn asset_refs(screens: &Screens) -> Vec<AssetRef<'_>> {
    let icons = screens
        .achievements
        .iter()
        .enumerate()
        .filter_map(|(i, achievement)| {
            achievement.icon.as_deref().map(|path| AssetRef {
                field: format!("achievements[{i}].icon"),
                path,
                prefix: "assets/images/",
            })
        });
    let tracks = screens
        .jukebox
        .tracks
        .iter()
        .enumerate()
        .map(|(i, track)| AssetRef {
            field: format!("jukebox.tracks[{i}].asset"),
            path: &track.asset,
            prefix: "assets/audio/",
        });
    icons.chain(tracks).collect()
}

/// Files `screens.json` uses, for `asset_missing_licence`
/// ([`crate::AssetIndex::mark_used`]).
pub fn screens_asset_paths(screens: &Screens) -> Vec<String> {
    let mut out: Vec<String> = asset_refs(screens)
        .into_iter()
        .map(|reference| reference.path.to_string())
        .filter(|path| !path.trim().is_empty())
        .collect();
    out.sort();
    out.dedup();
    out
}

/// Every reason `screens::validate` can emit (kept in sync with i18n tests).
pub const SCREENS_REASONS: &[&str] = &[
    "version",
    "invalid_id",
    "duplicate_id",
    "empty_text",
    "text_too_long",
    "invalid_path",
    "missing_asset",
    "unknown_variable",
    "bool_ordering",
    "value_type",
    "empty_section",
    "unlocks_immediately",
    "unknown_achievement",
    "unknown_extra",
    "range",
];

/// Validate `screens.json` against project variables and project assets.
/// Achievement ids whose conditions hold in `state` and which are not in
/// `unlocked` yet. Already-unlocked ids are never re-evaluated; hidden only
/// affects the gallery presentation, not unlocking.
pub fn newly_unlocked(
    screens: &Screens,
    state: &crate::story::StoryState,
    unlocked: &BTreeSet<String>,
) -> Vec<String> {
    screens
        .achievements
        .iter()
        .filter(|achievement| !unlocked.contains(&achievement.id))
        .filter(|achievement| {
            crate::story::evaluate_condition(&state.variables, &achievement.condition)
        })
        .map(|achievement| achievement.id.clone())
        .collect()
}

pub fn validate(screens: &Screens, project: &Project, assets: &AssetIndex) -> Vec<Issue> {
    let mut issues = Vec::new();
    let refs = asset_refs(screens);
    // The files of one achievement or track, checked where they always were.
    let check_files = |issues: &mut Vec<Issue>, base: &str| {
        let owner = format!("{base}.");
        for reference in refs.iter().filter(|r| r.field.starts_with(&owner)) {
            asset(
                issues,
                assets,
                &reference.field,
                reference.path,
                reference.prefix,
            );
        }
    };
    if screens.screens_version != SCREENS_VERSION {
        issues.push(issue(
            Severity::Error,
            IssueKind::ScreensInvalid,
            "screens_version",
            "version",
            format!(
                "screens_version {} is not supported; expected {SCREENS_VERSION}.",
                screens.screens_version
            ),
            &[("actual", &screens.screens_version.to_string())],
        ));
    }
    let variables: BTreeMap<&str, VariableKind> = project
        .meta
        .variables
        .iter()
        .map(|v| (v.id.as_str(), v.kind))
        .collect();
    let mut achievement_ids = BTreeSet::new();
    for (i, achievement) in screens.achievements.iter().enumerate() {
        let base = format!("achievements[{i}]");
        slug(
            &mut issues,
            &format!("{base}.id"),
            &achievement.id,
            &mut achievement_ids,
        );
        text_limit(
            &mut issues,
            &format!("{base}.title"),
            &achievement.title,
            120,
        );
        text_limit(
            &mut issues,
            &format!("{base}.description"),
            &achievement.description,
            500,
        );
        check_files(&mut issues, &base);
        if achievement.condition.all.is_empty() {
            issues.push(issue(
                Severity::Warning,
                IssueKind::ScreensInvalid,
                &format!("{base}.condition"),
                "unlocks_immediately",
                format!(
                    "Achievement \"{}\" has no condition and unlocks immediately.",
                    achievement.id
                ),
                &[("id", &achievement.id)],
            ));
        }
        for (ci, comparison) in achievement.condition.all.iter().enumerate() {
            let field = format!("{base}.condition.all[{ci}]");
            let Some(kind) = variables.get(comparison.variable.as_str()).copied() else {
                issues.push(issue(
                    Severity::Error,
                    IssueKind::ScreensInvalid,
                    &format!("{field}.variable"),
                    "unknown_variable",
                    format!(
                        "Achievement \"{}\" uses unknown variable \"{}\".",
                        achievement.id, comparison.variable
                    ),
                    &[("variable", &comparison.variable)],
                ));
                continue;
            };
            if kind == VariableKind::Bool
                && matches!(
                    comparison.op,
                    CompareOp::Lt | CompareOp::Le | CompareOp::Gt | CompareOp::Ge
                )
            {
                issues.push(issue(
                    Severity::Error,
                    IssueKind::ScreensInvalid,
                    &format!("{field}.op"),
                    "bool_ordering",
                    format!(
                        "Variable \"{}\" is yes/no; use is / is not.",
                        comparison.variable
                    ),
                    &[("variable", &comparison.variable)],
                ));
            }
            let matches = matches!(
                (kind, &comparison.value),
                (VariableKind::Bool, Value::Bool(_))
                    | (VariableKind::Int, Value::Int(_))
                    | (VariableKind::Text, Value::Text(_))
            );
            if !matches {
                issues.push(issue(
                    Severity::Error,
                    IssueKind::ScreensInvalid,
                    &format!("{field}.value"),
                    "value_type",
                    format!("Achievement \"{}\" compares variable \"{}\" with a value of the wrong type.", achievement.id, comparison.variable),
                    &[("variable", &comparison.variable)],
                ));
            }
        }
    }
    let mut splash_ids = BTreeSet::new();
    for (i, entry) in screens.splash.iter().enumerate() {
        let base = format!("splash[{i}]");
        slug(
            &mut issues,
            &format!("{base}.id"),
            &entry.id,
            &mut splash_ids,
        );
        text_limit(&mut issues, &format!("{base}.text"), &entry.text, 2000);
        if let Some(duration) = entry.duration_ms {
            if duration > 60_000 {
                issues.push(issue(
                    Severity::Error,
                    IssueKind::ScreensInvalid,
                    &format!("{base}.duration_ms"),
                    "range",
                    format!("{base}.duration_ms must be 0..=60000."),
                    &[("actual", &duration.to_string())],
                ));
            }
        }
    }
    let mut help_ids = BTreeSet::new();
    for (i, section) in screens.help.iter().enumerate() {
        let base = format!("help[{i}]");
        slug(
            &mut issues,
            &format!("{base}.id"),
            &section.id,
            &mut help_ids,
        );
        text_limit(&mut issues, &format!("{base}.title"), &section.title, 120);
        if section.rows.is_empty() {
            issues.push(issue(
                Severity::Warning,
                IssueKind::ScreensInvalid,
                &format!("{base}.rows"),
                "empty_section",
                format!("Help section \"{}\" has no rows.", section.id),
                &[("id", &section.id)],
            ));
        }
        for (ri, row) in section.rows.iter().enumerate() {
            text_limit(
                &mut issues,
                &format!("{base}.rows[{ri}].keys"),
                &row.keys,
                120,
            );
            text_limit(
                &mut issues,
                &format!("{base}.rows[{ri}].action"),
                &row.action,
                300,
            );
        }
    }
    let mut credit_ids = BTreeSet::new();
    for (i, section) in screens.credits.iter().enumerate() {
        let base = format!("credits[{i}]");
        slug(
            &mut issues,
            &format!("{base}.id"),
            &section.id,
            &mut credit_ids,
        );
        text_limit(&mut issues, &format!("{base}.title"), &section.title, 120);
        if section.sections.is_empty() {
            issues.push(issue(
                Severity::Warning,
                IssueKind::ScreensInvalid,
                &format!("{base}.sections"),
                "empty_section",
                format!("Credits section \"{}\" has no blocks.", section.id),
                &[("id", &section.id)],
            ));
        }
        for (bi, block) in section.sections.iter().enumerate() {
            text_limit(
                &mut issues,
                &format!("{base}.sections[{bi}].heading"),
                &block.heading,
                120,
            );
            text_limit(
                &mut issues,
                &format!("{base}.sections[{bi}].body"),
                &block.body,
                5000,
            );
        }
    }
    let mut track_ids = BTreeSet::new();
    for (i, track) in screens.jukebox.tracks.iter().enumerate() {
        let base = format!("jukebox.tracks[{i}]");
        slug(
            &mut issues,
            &format!("{base}.id"),
            &track.id,
            &mut track_ids,
        );
        text_limit(&mut issues, &format!("{base}.title"), &track.title, 120);
        check_files(&mut issues, &base);
        if let Some(achievement) = &track.requires_achievement {
            if !achievement_ids.contains(achievement) {
                issues.push(issue(
                    Severity::Error,
                    IssueKind::ScreensInvalid,
                    &format!("{base}.requires_achievement"),
                    "unknown_achievement",
                    format!(
                        "Track \"{}\" unlocks by unknown achievement \"{achievement}\".",
                        track.id
                    ),
                    &[("value", achievement)],
                ));
            }
        }
    }
    if let Some(order) = &screens.extras_order {
        let mut seen = BTreeSet::new();
        for (i, item) in order.iter().enumerate() {
            if !matches!(item.as_str(), "jukebox" | "achievements" | "credits") {
                issues.push(issue(
                    Severity::Error,
                    IssueKind::ScreensInvalid,
                    &format!("extras_order[{i}]"),
                    "unknown_extra",
                    format!("extras_order contains unknown collection \"{item}\"."),
                    &[("value", item)],
                ));
            } else if !seen.insert(item.as_str()) {
                issues.push(issue(
                    Severity::Error,
                    IssueKind::ScreensInvalid,
                    &format!("extras_order[{i}]"),
                    "duplicate_id",
                    format!("extras_order repeats \"{item}\"."),
                    &[("id", item), ("value", item)],
                ));
            }
        }
    }
    issues
}

impl Screens {
    /// All human-visible text for font subsetting/coverage.
    pub fn collect_text(&self) -> String {
        let mut text = String::new();
        for entry in &self.splash {
            text.push_str(&entry.text);
            text.push('\n');
        }
        for section in &self.help {
            text.push_str(&section.title);
            text.push('\n');
            for row in &section.rows {
                text.push_str(&row.keys);
                text.push('\n');
                text.push_str(&row.action);
                text.push('\n');
            }
        }
        for section in &self.credits {
            text.push_str(&section.title);
            text.push('\n');
            for block in &section.sections {
                text.push_str(&block.heading);
                text.push('\n');
                text.push_str(&block.body);
                text.push('\n');
            }
        }
        for track in &self.jukebox.tracks {
            text.push_str(&track.title);
            text.push('\n');
        }
        for achievement in &self.achievements {
            text.push_str(&achievement.title);
            text.push('\n');
            text.push_str(&achievement.description);
            text.push('\n');
        }
        text
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn project() -> Project {
        let mut files: std::collections::BTreeMap<String, String> = BTreeMap::new();
        files.insert(
            "project.json".into(),
            r#"{"format_version":5,"title":"T","start_scene":"s","variables":[
                {"id":"met_anna","kind":"bool","default":false},
                {"id":"score","kind":"int","default":0},
                {"id":"name","kind":"text","default":""}
            ]}"#
            .into(),
        );
        files.insert(
            "scenes/s.json".into(),
            r#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.into(),
        );
        Project::from_files(files).unwrap()
    }

    #[test]
    fn screens_asset_paths_lists_icons_and_tracks() {
        let screens = Screens::from_json(
            r#"{"screens_version":1,
          "jukebox": {"tracks":[{"id":"a","title":"A","asset":"assets/audio/theme.ogg"},{"id":"b","title":"B","asset":"assets/audio/theme.ogg"}]},
          "achievements": [{"id":"r","title":"R","description":"D","icon":"assets/images/icon.png","condition":{"all":[]}},
                           {"id":"s","title":"S","description":"D","condition":{"all":[]}}]}"#,
        )
        .unwrap();
        assert_eq!(
            screens_asset_paths(&screens),
            ["assets/audio/theme.ogg", "assets/images/icon.png"]
        );
        assert!(screens_asset_paths(&Screens::default()).is_empty());
    }

    fn assets() -> AssetIndex {
        AssetIndex::from_paths([
            "assets/audio/theme.ogg",
            "assets/images/icon.png",
            "assets/images/missing.png",
        ])
    }

    #[test]
    fn parse_round_trip_and_unknown_or_newer_rejected() {
        let text = r#"{
          "screens_version": 1,
          "splash": [{"id":"disclaimer","text":"Fiction","click_to_continue":true}],
          "help": [{"id":"keyboard","title":"Keyboard","rows":[{"keys":"Space","action":"Advance"}]}],
          "credits": [{"id":"main","title":"Credits","sections":[{"heading":"Story","body":"Me"}]}],
          "extras_order": ["jukebox","achievements","credits"],
          "jukebox": {"tracks":[{"id":"theme","title":"Main","asset":"assets/audio/theme.ogg","loop":true,"requires_achievement":"reached"}]},
          "achievements": [{"id":"reached","title":"Reached","description":"Done","hidden":true,"icon":"assets/images/icon.png",
            "condition":{"all":[{"variable":"met_anna","op":"eq","value":true}]}}]
        }"#;
        let screens = Screens::from_json(text).unwrap();
        assert!(!screens.is_empty());
        let json = screens.to_json().unwrap();
        assert_eq!(json, Screens::from_json(&json).unwrap().to_json().unwrap());
        assert!(Screens::from_json(r#"{"screens_version":1,"bogus":1}"#).is_err());
        assert!(matches!(
            Screens::from_json(r#"{"screens_version":2}"#).unwrap_err(),
            FormatError::UnsupportedVersion {
                found: 2,
                supported: 1
            }
        ));
        assert!(Screens::from_json("{}").unwrap().is_empty());
        // extras_order alone is not content: empty collections + order is empty.
        let order_only = Screens::from_json(
            r#"{"screens_version":1,"extras_order":["jukebox","achievements","credits"]}"#,
        )
        .unwrap();
        assert!(order_only.is_empty());
        let mut with_collection = order_only.clone();
        with_collection.splash.push(SplashEntry {
            id: "s".into(),
            text: "Hello".into(),
            ..SplashEntry::default()
        });
        assert!(!with_collection.is_empty());
    }

    #[test]
    fn extras_order_alone_is_not_content() {
        let order_only = Screens::from_json(
            r#"{"screens_version":1,"extras_order":["jukebox","achievements","credits"]}"#,
        )
        .unwrap();
        assert!(order_only.is_empty());
        let mut with_content = order_only;
        with_content.help.push(HelpSection {
            id: "h".into(),
            title: "Help".into(),
            rows: Vec::new(),
        });
        assert!(!with_content.is_empty());
    }

    #[test]
    fn canonical_json_omits_defaults_and_round_trips() {
        let text = r#"{
          "screens_version": 1,
          "splash": [{"id":"s","text":"Hello"}],
          "jukebox": {"tracks": [{"id":"t","title":"T","asset":"assets/audio/theme.ogg"}]},
          "achievements": [{"id":"a","title":"A","condition":{"all":[]}}]
        }"#;
        let screens = Screens::from_json(text).unwrap();
        let json = screens.to_json().unwrap();
        assert!(!json.contains("click_to_continue"), "{json}");
        assert!(!json.contains("\"loop\""), "{json}");
        assert!(!json.contains("description"), "{json}");
        assert!(!json.contains("hidden"), "{json}");
        assert_eq!(Screens::from_json(&json).unwrap(), screens);
        assert_eq!(Screens::from_json(&json).unwrap().to_json().unwrap(), json);
        let empty = Screens::default();
        assert!(!empty.to_json().unwrap().contains("jukebox"));
        assert_eq!(empty.to_json().unwrap(), "{\n  \"screens_version\": 1\n}\n");
    }

    #[test]
    fn validation_rules() {
        let proj = project();
        let assets = assets();
        let valid = Screens::from_json(r#"{
          "jukebox":{"tracks":[{"id":"theme","title":"T","asset":"assets/audio/theme.ogg","requires_achievement":"a"}]},
          "achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[{"variable":"met_anna","op":"eq","value":true}]}}]
        }"#).unwrap();
        assert!(validate(&valid, &proj, &assets)
            .iter()
            .all(|i| i.severity != Severity::Error));

        let cases = [
            (
                r#"{"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[]}},{"id":"a","title":"B","description":"E","condition":{"all":[]}}]}"#,
                "duplicate_id",
            ),
            (
                r#"{"achievements":[{"id":"Bad Id","title":"A","description":"D","condition":{"all":[]}}]}"#,
                "invalid_id",
            ),
            (r#"{"splash":[{"id":"s","text":" "}]}"#, "empty_text"),
            (
                r#"{"achievements":[{"id":"a","title":"A","description":"D","icon":"assets/images/nope.png","condition":{"all":[]}}]}"#,
                "missing_asset",
            ),
            (
                r#"{"achievements":[{"id":"a","title":"A","description":"D","icon":"images/x.png","condition":{"all":[]}}]}"#,
                "invalid_path",
            ),
            (
                r#"{"jukebox":{"tracks":[{"id":"t","title":"T","asset":"assets/audio/missing.ogg"}]}}"#,
                "missing_asset",
            ),
            (
                r#"{"jukebox":{"tracks":[{"id":"t","title":"T","asset":"assets/images/icon.png"}]}}"#,
                "invalid_path",
            ),
            (
                r#"{"jukebox":{"tracks":[{"id":"t","title":"T","asset":"assets/audio/theme.ogg","requires_achievement":"nope"}]}}"#,
                "unknown_achievement",
            ),
            (
                r#"{"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[{"variable":"nope","op":"eq","value":true}]}}]}"#,
                "unknown_variable",
            ),
            (
                r#"{"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[{"variable":"score","op":"eq","value":true}]}}]}"#,
                "value_type",
            ),
            (
                r#"{"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[{"variable":"met_anna","op":"gt","value":true}]}}]}"#,
                "bool_ordering",
            ),
            (
                r#"{"extras_order":["jukebox","bogus","jukebox"]}"#,
                "unknown_extra",
            ),
            (r#"{"extras_order":["jukebox","jukebox"]}"#, "duplicate_id"),
            (
                r#"{"splash":[{"id":"s","text":"x","duration_ms":70000}]}"#,
                "range",
            ),
        ];
        for (json, reason) in cases {
            let screens = Screens::from_json(json).unwrap();
            let issues = validate(&screens, &proj, &assets);
            assert!(
                issues.iter().any(
                    |i| i.params.get("reason").map(String::as_str) == Some(reason)
                        && i.severity == Severity::Error
                ),
                "{reason}: {issues:?}"
            );
        }
        let screens = Screens::from_json(r#"{"help":[{"id":"h","title":"H","rows":[]}],"credits":[{"id":"c","title":"C","sections":[]}],"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[]}}]}"#).unwrap();
        let issues = validate(&screens, &proj, &assets);
        assert_eq!(
            issues
                .iter()
                .filter(|i| i.severity == Severity::Warning)
                .count(),
            3
        );
        assert!(issues
            .iter()
            .any(|i| i.params.get("reason").map(String::as_str) == Some("unlocks_immediately")));
        let mut s = Screens::default();
        s.splash.push(SplashEntry {
            id: "s".into(),
            text: "x".into(),
            ..SplashEntry::default()
        });
        assert!(!s.is_empty());
        s.splash.clear();
        assert!(s.is_empty());
    }
    #[test]
    fn screens_reasons_constant_matches_every_reason_validate_emits() {
        let proj = project();
        let assets = assets();
        let mut reasons = std::collections::BTreeSet::new();
        let mut collect = |screens: &Screens| {
            for issue in validate(screens, &proj, &assets) {
                if let Some(reason) = issue.params.get("reason") {
                    reasons.insert(reason.clone());
                }
            }
        };
        let bad_version = Screens {
            screens_version: 0,
            ..Screens::default()
        };
        collect(&bad_version);
        let long = "x".repeat(2100);
        let cases = [
            r#"{"help":[{"id":"h","title":"H","rows":[]}],"credits":[{"id":"c","title":"C","sections":[]}],"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[]}}]}"#.to_string(),
            r#"{"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[]}},{"id":"a","title":"B","description":"E","condition":{"all":[]}}]}"#.into(),
            r#"{"achievements":[{"id":"Bad Id","title":"A","description":"D","condition":{"all":[]}}]}"#.into(),
            r#"{"splash":[{"id":"s","text":" "}]}"#.into(),
            r#"{"achievements":[{"id":"a","title":"A","description":"D","icon":"assets/images/nope.png","condition":{"all":[]}}]}"#.into(),
            r#"{"achievements":[{"id":"a","title":"A","description":"D","icon":"images/x.png","condition":{"all":[]}}]}"#.into(),
            r#"{"jukebox":{"tracks":[{"id":"t","title":"T","asset":"assets/audio/missing.ogg","requires_achievement":"nope"}]}}"#.into(),
            r#"{"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[{"variable":"nope","op":"eq","value":true}]}}]}"#.into(),
            r#"{"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[{"variable":"score","op":"eq","value":true}]}}]}"#.into(),
            r#"{"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[{"variable":"met_anna","op":"gt","value":true}]}}]}"#.into(),
            r#"{"extras_order":["bogus"]}"#.into(),
            r#"{"extras_order":["jukebox","jukebox"]}"#.into(),
            r#"{"splash":[{"id":"s","text":"x","duration_ms":70000}]}"#.into(),
            format!(r#"{{"splash":[{{"id":"s","text":"{long}"}}]}}"#),
        ];
        for case in cases {
            collect(&Screens::from_json(&case).unwrap());
        }
        let expected: std::collections::BTreeSet<String> = SCREENS_REASONS
            .iter()
            .map(|reason| (*reason).to_string())
            .collect();
        assert_eq!(
            reasons, expected,
            "SCREENS_REASONS must match emitted reasons"
        );
    }
}
