//! Save slots and the persistent (global) player data.
//!
//! I/O-free like the rest of `vn-core`: the player stores the returned text in a
//! file (native) or localStorage (web). Both blobs are versioned JSON with
//! migrations, so an older save keeps loading after the format changes.
#![allow(clippy::collapsible_if, clippy::collapsible_match)]

use std::collections::BTreeSet;
use std::fmt;

use serde::de::{DeserializeOwned, IntoDeserializer};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::model::{find_step, Exit, Project, Scene, Step, StepPath, StepThen};
use crate::story::{
    evaluate_condition, resolve_speaker, BacklogLine, LineKey, PendingChoice, Story, StoryError,
    StoryState, MAX_BACKLOG,
};

/// Version of the [`SaveSlot`] JSON.
pub const SAVE_FORMAT_VERSION: u32 = 4;
/// Version of the [`Persistent`] JSON.
pub const PERSISTENT_FORMAT_VERSION: u32 = 2;

/// A problem loading or saving player data.
#[derive(Clone, Debug, PartialEq)]
pub enum SaveError {
    /// The JSON did not parse or did not match the expected shape.
    Parse { message: String },
    /// Written by a newer version of the game.
    UnsupportedVersion { found: u32, supported: u32 },
    /// The save points at a scene the project no longer has.
    SceneMissing { scene: String },
    /// The story layer rejected the restored state.
    Story(StoryError),
}

impl fmt::Display for SaveError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SaveError::Parse { message } => write!(f, "invalid player data: {message}"),
            SaveError::UnsupportedVersion { found, supported } => write!(
                f,
                "save version {found} is newer than supported version {supported}"
            ),
            SaveError::SceneMissing { scene } => {
                write!(f, "saved scene `{scene}` no longer exists in the project")
            }
            SaveError::Story(error) => write!(f, "story: {error}"),
        }
    }
}

impl std::error::Error for SaveError {}

impl From<StoryError> for SaveError {
    fn from(error: StoryError) -> Self {
        SaveError::Story(error)
    }
}

/// One save slot: the complete story state plus a little metadata for the
/// save/load menu.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SaveSlot {
    pub format_version: u32,
    pub story_state: StoryState,
    /// Title of the saved scene (menu label).
    #[serde(default)]
    pub scene_title: String,
    /// Last shown line, for the menu preview.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_preview: Option<String>,
    /// Caller-provided (e.g. Unix seconds); the core never reads a clock.
    pub timestamp: i64,
    /// Optional reference to a thumbnail the player stored separately.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail: Option<String>,
}

impl SaveSlot {
    /// Serialise to pretty, versioned JSON (with a trailing newline).
    pub fn to_json(&self) -> Result<String, SaveError> {
        to_pretty(self)
    }

    /// Parse JSON, migrating older save shapes to the current version.
    pub fn from_json(text: &str) -> Result<SaveSlot, SaveError> {
        let value = parse(text)?;
        let from = read_version(&value)?;
        let value = migrate_save(value, from)?;
        let slot: SaveSlot = deserialize(value)?;
        if slot.format_version != SAVE_FORMAT_VERSION {
            return Err(SaveError::UnsupportedVersion {
                found: slot.format_version,
                supported: SAVE_FORMAT_VERSION,
            });
        }
        Ok(slot)
    }
}

impl<'a> Story<'a> {
    /// Build a save slot at the current position. `timestamp` is supplied by the
    /// caller (the core has no clock).
    pub fn to_save(&self, timestamp: i64) -> SaveSlot {
        let mut story_state = self.state().clone();
        story_state.step_id = self
            .project()
            .scene(&story_state.scene)
            .and_then(|scene| scene.steps.get(story_state.step))
            .map(|step| step.id().to_string())
            .filter(|id| !id.is_empty());
        let state = &story_state;
        let scene_title = self
            .project()
            .scene(&state.scene)
            .map(|scene| scene.title.clone())
            .unwrap_or_default();
        let line_preview = state
            .visual
            .current_line
            .as_ref()
            .map(|line| line.text.clone())
            .or_else(|| state.backlog.last().map(|line| line.text.clone()));
        SaveSlot {
            format_version: SAVE_FORMAT_VERSION,
            story_state,
            scene_title,
            line_preview,
            timestamp,
            thumbnail: None,
        }
    }

    /// Restore a story from a save slot.
    ///
    /// The saved state is reconciled with the current project: see
    /// `spec/project-format` (saves) for the fallback policy.
    pub fn from_save(project: &'a Project, slot: &SaveSlot) -> Result<Story<'a>, SaveError> {
        if slot.format_version != SAVE_FORMAT_VERSION {
            return Err(SaveError::UnsupportedVersion {
                found: slot.format_version,
                supported: SAVE_FORMAT_VERSION,
            });
        }
        let mut state = slot.story_state.clone();
        if project.scene(&state.scene).is_none() {
            return Err(SaveError::SceneMissing {
                scene: state.scene.clone(),
            });
        }
        reconcile(project, &mut state);
        Story::from_state(project, state).map_err(SaveError::from)
    }
}

/// Player settings, saved globally (not per slot).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Characters revealed per second.
    pub text_speed: f32,
    pub auto_advance: bool,
    /// Seconds to wait on a line in auto-advance mode.
    pub auto_delay: f32,
    /// Skip lines the player has not read yet (default false).
    pub skip_unread: bool,
    /// 0.0..=1.0.
    pub music_volume: f32,
    /// 0.0..=1.0.
    pub sound_volume: f32,
    /// Persistent v2 settings (defaults keep v1 behaviour).
    pub master_volume: f32,
    pub voice_volume: f32,
    pub mute_all: bool,
    pub fullscreen: bool,
    pub skip_after_choices: bool,
    /// Accessibility: skip scene-effect animations and show settled values.
    #[serde(default)]
    pub reduce_motion: bool,
    #[serde(default = "default_text_scale")]
    pub text_scale: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub player_font: Option<String>,
}

fn default_text_scale() -> f32 {
    1.0
}

pub const TEXT_SCALES: [f32; 3] = [1.0, 1.25, 1.5];

impl Default for Settings {
    fn default() -> Self {
        Settings {
            text_speed: 40.0,
            auto_advance: false,
            auto_delay: 2.0,
            skip_unread: false,
            music_volume: 0.8,
            sound_volume: 0.8,
            master_volume: 1.0,
            voice_volume: 1.0,
            mute_all: false,
            fullscreen: false,
            skip_after_choices: false,
            reduce_motion: false,
            text_scale: 1.0,
            player_font: None,
        }
    }
}

impl Settings {
    /// Lowest allowed text speed; never zero (the player may divide by it).
    pub const TEXT_SPEED_MIN: f32 = 1.0;
    /// Highest allowed text speed.
    pub const TEXT_SPEED_MAX: f32 = 1000.0;

    /// Clamp values loaded from user-editable storage to safe ranges. Volumes to
    /// `0..=1`, `text_speed` to `TEXT_SPEED_MIN..=TEXT_SPEED_MAX`, `auto_delay`
    /// to `>= 0`; NaN/infinite values fall back to the defaults.
    pub fn sanitized(&self) -> Settings {
        Settings {
            text_speed: finite_or(self.text_speed, Self::default().text_speed)
                .clamp(Self::TEXT_SPEED_MIN, Self::TEXT_SPEED_MAX),
            auto_advance: self.auto_advance,
            auto_delay: finite_or(self.auto_delay, Self::default().auto_delay).max(0.0),
            skip_unread: self.skip_unread,
            music_volume: finite_or(self.music_volume, Self::default().music_volume)
                .clamp(0.0, 1.0),
            sound_volume: finite_or(self.sound_volume, Self::default().sound_volume)
                .clamp(0.0, 1.0),
            master_volume: finite_or(self.master_volume, Self::default().master_volume)
                .clamp(0.0, 1.0),
            voice_volume: finite_or(self.voice_volume, Self::default().voice_volume)
                .clamp(0.0, 1.0),
            mute_all: self.mute_all,
            fullscreen: self.fullscreen,
            skip_after_choices: self.skip_after_choices,
            reduce_motion: self.reduce_motion,
            text_scale: nearest_text_scale(self.text_scale),
            player_font: self
                .player_font
                .as_ref()
                .map(|id| id.trim().to_string())
                .filter(|id| !id.is_empty()),
        }
    }
}

fn nearest_text_scale(value: f32) -> f32 {
    if !value.is_finite() {
        return 1.0;
    }
    TEXT_SCALES
        .into_iter()
        .min_by(|a, b| (a - value).abs().partial_cmp(&(b - value).abs()).unwrap())
        .unwrap_or(1.0)
}

fn finite_or(value: f32, fallback: f32) -> f32 {
    if value.is_finite() {
        value
    } else {
        fallback
    }
}

/// Global, cross-slot data: seen lines (for skip-read-text) and settings.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Persistent {
    pub format_version: u32,
    #[serde(default)]
    pub seen_lines: BTreeSet<LineKey>,
    #[serde(default)]
    pub settings: Settings,
    #[serde(default)]
    pub achievements: BTreeSet<String>,
}

impl Default for Persistent {
    fn default() -> Self {
        Persistent {
            format_version: PERSISTENT_FORMAT_VERSION,
            seen_lines: BTreeSet::new(),
            settings: Settings::default(),
            achievements: BTreeSet::new(),
        }
    }
}

impl Persistent {
    pub fn to_json(&self) -> Result<String, SaveError> {
        to_pretty(self)
    }

    pub fn from_json(text: &str) -> Result<Persistent, SaveError> {
        let value = parse(text)?;
        let from = read_version(&value)?;
        let value = migrate_persistent(value, from)?;
        let mut persistent: Persistent = deserialize(value)?;
        // User-editable storage: never trust the numbers.
        persistent.settings = persistent.settings.sanitized();
        if persistent.format_version != PERSISTENT_FORMAT_VERSION {
            return Err(SaveError::UnsupportedVersion {
                found: persistent.format_version,
                supported: PERSISTENT_FORMAT_VERSION,
            });
        }
        Ok(persistent)
    }

    /// Map legacy index-only seen keys to stable step ids via the current
    /// project, so read-text marks survive the v1→v2 upgrade.
    pub fn reconcile(&mut self, project: &Project) {
        let mut resolved = std::collections::BTreeSet::new();
        for mut key in std::mem::take(&mut self.seen_lines) {
            if key.id.is_empty() {
                if let Some(Step::Line { id, .. }) = project
                    .scene(&key.scene)
                    .and_then(|scene| scene.steps.get(key.step))
                {
                    key.id = id.clone();
                }
            }
            resolved.insert(key);
        }
        self.seen_lines = resolved;
    }

    pub fn mark_seen(&mut self, key: LineKey) {
        self.seen_lines.insert(key);
    }

    pub fn is_seen(&self, key: &LineKey) -> bool {
        self.seen_lines.contains(key)
    }

    pub fn unlock_achievement(&mut self, id: impl Into<String>) -> bool {
        self.achievements.insert(id.into())
    }

    pub fn is_achievement_unlocked(&self, id: &str) -> bool {
        self.achievements.contains(id)
    }
}

/// Bring saved story state in line with the current project.
///
/// Policy (documented in `spec/project-format`): the scene must still exist;
/// otherwise loading fails. A `step` past the (shrunk) scene falls back to the
/// scene start. A stale current line is cleared. Pending choice options are
/// filtered to those that still exist, still satisfy their conditions under the
/// saved variables and still point at an existing scene; if none remain the
/// pending choice is cleared and the next `advance` re-evaluates the scene exit.
/// Newly declared variables get their defaults; the backlog is capped.
fn reconcile(project: &Project, state: &mut StoryState) {
    let Some(scene) = project.scene(&state.scene) else {
        return;
    };

    // v2 saves carry the stable step id; it wins over the cached index.
    if let Some(step_id) = state.step_id.clone().filter(|id| !id.is_empty()) {
        if let Some(index) = scene.steps.iter().position(|step| step.id() == step_id) {
            state.step = index;
        }
    }
    state.step_id = scene
        .steps
        .get(state.step)
        .map(|step| step.id().to_string())
        .filter(|id| !id.is_empty());

    if state.step > scene.steps.len() {
        state.step = 0;
        state.visual.current_line = None;
        state.pending = None;
    }

    for line in state.backlog.iter_mut() {
        resolve_line_key(project, line);
    }
    if let Some(line) = state.visual.current_line.as_mut() {
        resolve_line_key(project, line);
    }

    if let Some(line) = state.visual.current_line.clone() {
        let matched = (line.key.scene == state.scene)
            .then(|| {
                if !line.key.id.is_empty() {
                    find_step(scene, &line.key.id)
                } else if let Some(path) = line.key.path.as_ref() {
                    Some(path.clone())
                } else {
                    Some(StepPath::Top {
                        index: line.key.step,
                    })
                }
            })
            .flatten()
            .and_then(|path| step_at_path(scene, &path))
            .and_then(|step| match step {
                Step::Line {
                    text,
                    presentation,
                    caption_style,
                    ..
                } if *text == line.text => Some((*presentation, caption_style.clone())),
                _ => None,
            });
        if let Some((presentation, caption_style)) = matched {
            if let Some(current) = state.visual.current_line.as_mut() {
                current.presentation = presentation;
                current.caption_style = caption_style;
            }
        } else {
            state.visual.current_line = None;
        }
    }

    if let Some(mut pending) = state.pending_hotspots.clone() {
        if let Some(id) = pending.step_id.as_deref().filter(|id| !id.is_empty()) {
            if let Some(index) = scene.steps.iter().position(|step| step.id() == id) {
                pending.step = index;
            }
        }
        if let Some(step) = scene.steps.get(pending.step) {
            if let Step::Hotspots { views, .. } = step {
                if !views.is_empty() {
                    let valid = pending
                        .current_view
                        .as_deref()
                        .is_some_and(|id| views.iter().any(|v| v.id == id));
                    if !valid {
                        pending.current_view = views.first().map(|v| v.id.clone());
                    }
                } else {
                    pending.current_view = None;
                }
                state.pending_hotspots = Some(pending);
            } else {
                state.pending_hotspots = None;
            }
        } else {
            state.pending_hotspots = None;
        }
    }
    if let Some(mut examine) = state.examine.clone() {
        if let Some(scene) = project.scene(&examine.scene) {
            if !examine.hotspot_step_id.is_empty() {
                if let Some(index) = scene
                    .steps
                    .iter()
                    .position(|step| step.id() == examine.hotspot_step_id)
                {
                    examine.hotspot_step = index;
                }
            }
        }
        let valid = project
            .scene(&examine.scene)
            .and_then(|scene| {
                let step = scene.steps.get(examine.hotspot_step)?;
                let Step::Hotspots {
                    hotspots, views, ..
                } = step
                else {
                    return None;
                };
                let list = match &examine.view_id {
                    Some(id) => &views.iter().find(|v| &v.id == id)?.hotspots,
                    None => hotspots,
                };
                let hotspot = list.iter().find(|h| h.id == examine.hotspot_id)?;
                let crate::model::HotspotThen::Examine { examine: ex } = hotspot.then.as_ref()?
                else {
                    return None;
                };
                (examine.substep <= ex.steps.len()).then_some(())
            })
            .is_some();
        if valid {
            state.examine = Some(examine);
        } else {
            state.examine = None;
        }
    }

    if let Some(pending) = state.pending.clone() {
        let step_choice = pending.step.and_then(|index| {
            project
                .scene(&pending.scene)
                .and_then(|scene| match scene.steps.get(index) {
                    Some(Step::Choice { options, .. }) => Some(options.as_slice()),
                    _ => None,
                })
        });
        let valid: Vec<usize> = if let Some(options) = step_choice {
            pending
                .options
                .iter()
                .copied()
                .filter(|&index| {
                    options.get(index).is_some_and(|option| {
                        option
                            .condition
                            .as_ref()
                            .is_none_or(|c| evaluate_condition(&state.variables, c))
                            && match &option.then {
                                StepThen::Goto { goto } => project.scene(goto).is_some(),
                                StepThen::Continue(_) => true,
                            }
                    })
                })
                .collect()
        } else if pending.step.is_some() {
            Vec::new()
        } else {
            match project.scene(&pending.scene).map(|scene| &scene.exit) {
                Some(Exit::Choice { options }) => pending
                    .options
                    .iter()
                    .copied()
                    .filter(|&index| {
                        options.get(index).is_some_and(|option| {
                            option
                                .condition
                                .as_ref()
                                .is_none_or(|c| evaluate_condition(&state.variables, c))
                                && project.scene(&option.target).is_some()
                        })
                    })
                    .collect(),
                _ => Vec::new(),
            }
        };
        state.pending = if valid.is_empty() {
            None
        } else {
            Some(PendingChoice {
                scene: pending.scene,
                options: valid,
                step: pending.step,
            })
        };
    }
    for variable in &project.meta.variables {
        state
            .variables
            .entry(variable.id.clone())
            .or_insert_with(|| variable.default.clone());
    }

    resolve_presentation_data(project, state);

    if state.backlog.len() > MAX_BACKLOG {
        let excess = state.backlog.len() - MAX_BACKLOG;
        state.backlog.drain(0..excess);
    }
}

/// Refresh resolved drawing data (sprite image paths, speaker names/colours)
/// from the current project, so the player can redraw the screen and backlog
/// after loading without reading the format, and so renamed expressions or
/// characters point at the new values. Missing assets become `None`.
/// Keep a line key valid against the current project: stable-id keys refresh
/// their index cache (survives inserted steps), legacy index keys gain the id.
fn resolve_line_key(project: &Project, line: &mut BacklogLine) {
    let scene_id = line.key.scene.clone();
    let Some(scene) = project.scene(&scene_id) else {
        return;
    };
    if line.key.id.is_empty() {
        if let Some(Step::Line { id, .. }) = scene.steps.get(line.key.step) {
            line.key.id = id.clone();
            line.key.path = Some(StepPath::Top {
                index: line.key.step,
            });
        }
    } else if let Some(path) = find_step(scene, &line.key.id) {
        match &path {
            StepPath::Top { index } => line.key.step = *index,
            StepPath::Examine { hotspot_step, .. } => line.key.step = *hotspot_step,
        }
        line.key.path = Some(path);
    }
}

fn step_at_path<'a>(scene: &'a Scene, path: &StepPath) -> Option<&'a Step> {
    match path {
        StepPath::Top { index } => scene.steps.get(*index),
        StepPath::Examine {
            view_id,
            hotspot_step,
            hotspot_id,
            substep,
        } => {
            let Step::Hotspots {
                hotspots, views, ..
            } = scene.steps.get(*hotspot_step)?
            else {
                return None;
            };
            let list = match view_id {
                Some(id) => &views.iter().find(|v| &v.id == id)?.hotspots,
                None => hotspots,
            };
            let hotspot = list.iter().find(|h| &h.id == hotspot_id)?;
            let crate::model::HotspotThen::Examine { examine } = hotspot.then.as_ref()? else {
                return None;
            };
            examine.steps.get(*substep)
        }
    }
}

fn resolve_presentation_data(project: &Project, state: &mut StoryState) {
    let ids: Vec<String> = state
        .visual
        .sprites_in_draw_order()
        .into_iter()
        .map(|(id, _)| id.to_string())
        .collect();
    for character_id in ids {
        let asset = state.visual.sprite(&character_id).and_then(|sprite| {
            project
                .character(&character_id)
                .and_then(|character| character.expressions.get(&sprite.expression).cloned())
        });
        state.visual.set_sprite_asset(&character_id, asset);
    }
    for line in &mut state.backlog {
        resolve_line(project, line);
    }
    if let Some(line) = state.visual.current_line.as_mut() {
        resolve_line(project, line);
    }
}

fn resolve_line(project: &Project, line: &mut BacklogLine) {
    let (speaker_name, name_color) = resolve_speaker(project, line.speaker.as_deref());
    line.speaker_name = speaker_name;
    line.name_color = name_color;
}

fn parse(text: &str) -> Result<Value, SaveError> {
    serde_json::from_str(text).map_err(|e| SaveError::Parse {
        message: e.to_string(),
    })
}

fn deserialize<T: DeserializeOwned>(value: Value) -> Result<T, SaveError> {
    let deserializer = value.into_deserializer();
    serde_path_to_error::deserialize(deserializer).map_err(|e| {
        let field_path = e.path().to_string();
        let inner = e.into_inner().to_string();
        SaveError::Parse {
            message: if field_path.is_empty() {
                inner
            } else {
                format!("{field_path}: {inner}")
            },
        }
    })
}

fn to_pretty<T: Serialize>(value: &T) -> Result<String, SaveError> {
    let mut text = serde_json::to_string_pretty(value).map_err(|e| SaveError::Parse {
        message: e.to_string(),
    })?;
    text.push('\n');
    Ok(text)
}

fn read_version(value: &Value) -> Result<u32, SaveError> {
    match value.get("format_version") {
        None => Ok(0),
        Some(raw) => raw
            .as_u64()
            .map(|n| n.min(u32::MAX as u64) as u32)
            .ok_or_else(|| SaveError::Parse {
                message: format!(
                    "field `format_version` must be a non-negative integer, got {raw}"
                ),
            }),
    }
}

fn migrate_save(value: Value, from: u32) -> Result<Value, SaveError> {
    if from > SAVE_FORMAT_VERSION {
        return Err(SaveError::UnsupportedVersion {
            found: from,
            supported: SAVE_FORMAT_VERSION,
        });
    }
    let mut value = value;
    let mut version = from;
    while version < SAVE_FORMAT_VERSION {
        value = match version {
            0 => migrate_save_0_to_1(value)?,
            1 => migrate_save_1_to_2(value)?,
            2 => migrate_save_2_to_3(value)?,
            3 => migrate_save_3_to_4(value)?,
            other => {
                return Err(SaveError::Parse {
                    message: format!("no save migration from version {other}"),
                })
            }
        };
        version += 1;
    }
    Ok(value)
}

/// v0 saves had `state` instead of `story_state` and no `format_version`.
fn migrate_save_0_to_1(value: Value) -> Result<Value, SaveError> {
    let Value::Object(mut map) = value else {
        return Err(SaveError::Parse {
            message: "a save slot must be a JSON object".into(),
        });
    };
    if let Some(state) = map.remove("state") {
        map.insert("story_state".into(), state);
    }
    map.insert("format_version".into(), Value::from(1));
    Ok(Value::Object(map))
}

/// v1 → v2 escapes literal `{` in the saved dialogue text (`backlog[].text`
/// and `visual.current_line.text`) with the same helper as project v5→v6.
fn migrate_save_1_to_2(value: Value) -> Result<Value, SaveError> {
    let Value::Object(mut map) = value else {
        return Err(SaveError::Parse {
            message: "a save slot must be a JSON object".into(),
        });
    };
    map.insert("format_version".into(), Value::from(2));
    if let Some(Value::Object(state)) = map.get_mut("story_state") {
        if let Some(Value::Array(backlog)) = state.get_mut("backlog") {
            for line in backlog {
                if let Some(Value::String(text)) = line.get_mut("text") {
                    *text = crate::rich::escape_braces(text);
                }
            }
        }
        if let Some(Value::Object(visual)) = state.get_mut("visual") {
            if let Some(Value::Object(line)) = visual.get_mut("current_line") {
                if let Some(Value::String(text)) = line.get_mut("text") {
                    *text = crate::rich::escape_braces(text);
                }
            }
        }
    }
    Ok(Value::Object(map))
}

/// v2 → v3 adds hotspots/examine/visited defaults (serde defaults); only the
/// version marker changes.
fn migrate_save_2_to_3(value: Value) -> Result<Value, SaveError> {
    let Value::Object(mut map) = value else {
        return Err(SaveError::Parse {
            message: "a save slot must be a JSON object".into(),
        });
    };
    map.insert("format_version".into(), Value::from(3));
    Ok(Value::Object(map))
}

/// v3 → v4 normalizes each saved sprite's position to the v8 point form
/// (`{x, y}`, default y 0.92) and adds the default `scale = 1.0`; old slots and
/// `{x}` therefore restore the same placement/scale.
fn migrate_save_3_to_4(value: Value) -> Result<Value, SaveError> {
    let Value::Object(mut map) = value else {
        return Err(SaveError::Parse {
            message: "a save slot must be a JSON object".into(),
        });
    };
    map.insert("format_version".into(), Value::from(4));
    if let Some(Value::Object(state)) = map.get_mut("story_state") {
        if let Some(Value::Object(visual)) = state.get_mut("visual") {
            if let Some(Value::Object(sprites)) = visual.get_mut("sprites") {
                for sprite in sprites.values_mut() {
                    let Value::Object(sprite) = sprite else {
                        continue;
                    };
                    let (x, y) = match sprite.get("position") {
                        Some(Value::String(name)) => match name.as_str() {
                            "left" => (0.18, crate::model::DEFAULT_SPRITE_Y),
                            "center" => (0.5, crate::model::DEFAULT_SPRITE_Y),
                            "right" => (0.82, crate::model::DEFAULT_SPRITE_Y),
                            // Unknown legacy preset names have no geometric
                            // mapping; fall back explicitly to screen centre.
                            _ => (0.5, crate::model::DEFAULT_SPRITE_Y),
                        },
                        Some(Value::Object(position)) => {
                            let x = position.get("x").and_then(Value::as_f64).unwrap_or(0.5);
                            let y = position
                                .get("y")
                                .and_then(Value::as_f64)
                                .unwrap_or(crate::model::DEFAULT_SPRITE_Y);
                            (x, y)
                        }
                        _ => (0.5, crate::model::DEFAULT_SPRITE_Y),
                    };
                    let mut position = serde_json::Map::new();
                    position.insert("x".into(), Value::from(x));
                    position.insert("y".into(), Value::from(y));
                    sprite.insert("position".into(), Value::Object(position));
                    sprite
                        .entry("scale".to_string())
                        .or_insert_with(|| Value::from(1.0));
                }
            }
        }
    }
    Ok(Value::Object(map))
}

fn migrate_persistent(value: Value, from: u32) -> Result<Value, SaveError> {
    if from > PERSISTENT_FORMAT_VERSION {
        return Err(SaveError::UnsupportedVersion {
            found: from,
            supported: PERSISTENT_FORMAT_VERSION,
        });
    }
    let mut value = value;
    let mut version = from;
    while version < PERSISTENT_FORMAT_VERSION {
        value = match version {
            0 => migrate_persistent_0_to_1(value)?,
            1 => migrate_persistent_1_to_2(value)?,
            other => {
                return Err(SaveError::Parse {
                    message: format!("no persistent-data migration from version {other}"),
                })
            }
        };
        version += 1;
    }
    Ok(value)
}

/// v0 persistent data had `seen` and no `format_version`.
fn migrate_persistent_0_to_1(value: Value) -> Result<Value, SaveError> {
    let Value::Object(mut map) = value else {
        return Err(SaveError::Parse {
            message: "persistent data must be a JSON object".into(),
        });
    };
    if let Some(seen) = map.remove("seen") {
        map.insert("seen_lines".into(), seen);
    }
    map.insert("format_version".into(), Value::from(1));
    Ok(Value::Object(map))
}

/// v1 → v2 adds the new settings and achievements; serde defaults fill them.
fn migrate_persistent_1_to_2(value: Value) -> Result<Value, SaveError> {
    let Value::Object(mut map) = value else {
        return Err(SaveError::Parse {
            message: "persistent data must be a JSON object".into(),
        });
    };
    map.insert("format_version".into(), Value::from(2));
    Ok(Value::Object(map))
}
