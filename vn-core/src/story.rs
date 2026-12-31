//! Story state machine over the v1 project format.
//!
//! Pure Rust, no graphics: the player calls [`Story::advance`] until it gets an
//! [`Event`] to present, and [`Story::choose`] when an [`Event::Choice`] is
//! pending. The player never reads `Step`/`Exit` itself.
//!
//! The whole mutable state lives in [`StoryState`], which is `Serialize` /
//! `Deserialize` so wave 2 can build save slots on top of it. The visual state
//! (background, sprites, music) is updated as events are produced, so restoring
//! a `StoryState` restores the screen.
#![allow(clippy::question_mark)]

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::model::{
    BranchCase, CompareOp, Comparison, Condition, Easing, Effect, Exit, HotspotComplete,
    HotspotCursor, HotspotThen, InsertPosition, InsertState, LinePresentation, Position, Project,
    Scene, SceneEffects, Step, StepPath, StepThen, Transition, Value,
};

/// Safety net for a transition cycle with no presentable steps in one
/// [`Story::advance`] call. A real story is far below this.
const MAX_TRANSITIONS_PER_ADVANCE: usize = 1_000;

/// Keep save slots small: only the most recent lines are kept.
pub const MAX_BACKLOG: usize = 200;

/// The next thing the player should show or play.
#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    Background {
        asset: String,
        transition: crate::transitions::ResolvedTransition,
    },
    Show {
        character: String,
        expression: String,
        position: Position,
        scale: f64,
        /// Resolved image path from the character library, if known.
        asset: Option<String>,
        /// A character already on the stage stays in their layer.
        keep_layer: bool,
        transition: crate::transitions::ResolvedTransition,
        move_transition: crate::transitions::ResolvedTransition,
        expression_transition: crate::transitions::ResolvedTransition,
    },
    Hide {
        character: String,
        transition: crate::transitions::ResolvedTransition,
    },
    /// A dialogue line. `key` is stable for this line (scene id + step index) so
    /// the player can mark it seen for skip-read-text. `speaker_name` and
    /// `name_color` are resolved from the character library when `speaker` is a
    /// character id; a free-form `speaker` is used as the name unchanged.
    Line {
        speaker: Option<String>,
        speaker_name: Option<String>,
        name_color: Option<String>,
        text: String,
        key: LineKey,
        presentation: LinePresentation,
        caption_style: Option<String>,
    },
    /// `asset: None` means stop the music.
    Music {
        asset: Option<String>,
        looping: bool,
    },
    Sound {
        asset: String,
    },
    /// The player must call [`Story::choose`] before advancing again.
    Choice {
        options: Vec<ChoiceView>,
    },
    /// Move the scene camera (final values; the runtime eases from its current
    /// camera). `duration_ms == 0` is an immediate cut.
    Camera {
        zoom: f64,
        x: f64,
        y: f64,
        duration_ms: u32,
        easing: Easing,
        wait: bool,
    },
    /// Transient camera shake; the persistent camera state is unchanged.
    CameraShake {
        strength: f64,
        duration_ms: u32,
    },
    /// Background filter settled values (runtime eases from current values).
    SceneEffect {
        effects: SceneEffects,
        duration_ms: u32,
        easing: Easing,
    },
    /// Show or replace an image insert (settled values; `transition` is the
    /// authored override, the player applies the theme default if `None`).
    InsertShow {
        insert: String,
        asset: Option<String>,
        character: Option<String>,
        expression: Option<String>,
        position: InsertPosition,
        width: f64,
        height: Option<f64>,
        style: String,
        z: i32,
        transition: Option<Transition>,
    },
    InsertHide {
        insert: String,
        transition: Option<Transition>,
    },
    /// The story moved to another scene; `transition` is fully resolved.
    SceneChange {
        from: String,
        to: String,
        transition: crate::transitions::ResolvedTransition,
    },
    /// Waiting for the player to choose a hotspot.
    Hotspots {
        hotspots: Vec<HotspotViewInfo>,
        view_id: Option<String>,
        progress: Option<(usize, usize)>,
        hint: Option<HotspotKey>,
    },
    /// The story has ended (or has nowhere left to go).
    End,
}

/// A visible hotspot in the current view, with visited state.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct HotspotViewInfo {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<crate::model::HotspotArea>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<crate::model::HotspotTarget>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tooltip: Option<String>,
    pub cursor: HotspotCursor,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hover_image: Option<String>,
    pub required: bool,
    pub visited: bool,
}

/// Stable identity of a visited hotspot (includes view id).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct HotspotKey {
    pub scene: String,
    #[serde(default)]
    pub step_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view_id: Option<String>,
    pub hotspot_id: String,
}

/// A zone click in the editor's «Как видит игрок» preview
/// ([`Story::preview_visit_hotspot`]): which zone, and where the game's own
/// completion rule leaves its step, so the editor can say what would happen.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct PreviewHotspotVisit {
    pub scene: String,
    /// Index of the hotspots step in the scene.
    pub step: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view_id: Option<String>,
    pub hotspot_id: String,
    /// The click completes the step (manual completion, or the last required
    /// zone): a `continue` would move the story on.
    pub step_complete: bool,
    /// Required zones of the step, in every view, still not visited.
    pub required_left: usize,
}

/// Pending hotspots screen. `step` is the hotspots step index; `step_id` is
/// stable when present. `current_view` is set for multi-view investigation.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PendingHotspots {
    pub scene: String,
    pub step: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_view: Option<String>,
}

/// Inline examine substeps running inside a hotspot activation.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ExamineState {
    pub scene: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view_id: Option<String>,
    pub hotspot_step: usize,
    #[serde(default)]
    pub hotspot_step_id: String,
    pub hotspot_id: String,
    pub substep: usize,
    pub pre_camera: CameraState,
    /// True when returning should complete an `all_required` hotspot step.
    #[serde(default)]
    pub complete_after: bool,
}

/// One selectable option, in display order. The index passed to
/// [`Story::choose`] is the position in this list.
#[derive(Clone, Debug, PartialEq)]
pub struct ChoiceView {
    pub text: String,
    pub target: String,
}

/// Stable identity of a dialogue line: scene id plus the index of the `line`
/// step in that scene. Survives saves and is used for skip-read-text.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LineKey {
    pub scene: String,
    /// Stable step id (v2); empty for legacy/hand-written keys.
    #[serde(default)]
    pub id: String,
    /// Step index cache (legacy v1 saves and old keys).
    #[serde(default)]
    pub step: usize,
    /// Nested step path cache (save v3); empty id falls back to `step`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<StepPath>,
}

impl LineKey {
    /// Legacy/raw constructor: no stable id, index only.
    pub fn new(scene: impl Into<String>, step: usize) -> Self {
        LineKey {
            scene: scene.into(),
            id: String::new(),
            step,
            path: None,
        }
    }

    /// Stable line identity: scene + step id (index kept as a cache).
    pub fn with_id(scene: impl Into<String>, id: impl Into<String>, step: usize) -> Self {
        LineKey {
            scene: scene.into(),
            id: id.into(),
            step,
            path: None,
        }
    }
}

impl LineKey {
    /// Identity key: stable id when present, otherwise the legacy index. The
    /// index is only a cache for v2 keys (inserting a step must not change it).
    fn identity(&self) -> (&str, bool, &str, usize) {
        (
            &self.scene,
            self.id.is_empty(),
            &self.id,
            if self.id.is_empty() { self.step } else { 0 },
        )
    }
}

impl PartialEq for LineKey {
    fn eq(&self, other: &Self) -> bool {
        self.identity() == other.identity()
    }
}
impl Eq for LineKey {}
impl PartialOrd for LineKey {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for LineKey {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.identity().cmp(&other.identity())
    }
}
impl std::hash::Hash for LineKey {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        self.identity().hash(state);
    }
}

impl fmt::Display for LineKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.id.is_empty() {
            write!(f, "{}#{}", self.scene, self.step)
        } else {
            write!(f, "{}#{}", self.scene, self.id)
        }
    }
}

/// A line that has been presented, in order. The player shows this as backlog.
/// It carries the resolved speaker name/colour so a loaded save can redraw the
/// backlog without reading the project.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BacklogLine {
    pub speaker: Option<String>,
    #[serde(default)]
    pub speaker_name: Option<String>,
    #[serde(default)]
    pub name_color: Option<String>,
    pub text: String,
    pub key: LineKey,
    /// Resolved presentation/caption metadata from the project step (never
    /// stored in saves; `none` fields are re-resolved on load).
    #[serde(skip)]
    pub presentation: LinePresentation,
    #[serde(skip)]
    pub caption_style: Option<String>,
}

/// A sprite currently on screen. `asset` is the resolved image path so a loaded
/// save can redraw it without reading the project.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SpriteState {
    pub expression: String,
    pub position: Position,
    #[serde(
        default = "crate::model::default_sprite_scale",
        skip_serializing_if = "crate::model::is_default_sprite_scale"
    )]
    pub scale: f64,
    #[serde(default)]
    pub asset: Option<String>,
}

/// Persistent camera state. `zoom` 1.0 shows the whole visible frame; `x`/`y`
/// are the focus point in **background image** coordinates (0..1 of the whole
/// cover-scaled image, 0.5/0.5 = image centre). Without a background the image
/// is the visible frame. The stored value is the requested focus; the runtime
/// clamps it to the aspect-dependent visible window when drawing.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct CameraState {
    pub zoom: f64,
    pub x: f64,
    pub y: f64,
}

impl Default for CameraState {
    fn default() -> Self {
        CameraState {
            zoom: 1.0,
            x: 0.5,
            y: 0.5,
        }
    }
}

/// Clamp only the stored ranges (zoom 1..=8, focus 0..=1). Aspect-dependent
/// clamping to the background happens at render time (`camera::clamp_to_view`)
/// so saves and `visual_state_at` keep the requested focus independent of the
/// window size.
pub fn clamp_camera(zoom: f64, x: f64, y: f64) -> (f64, f64, f64) {
    let zoom = if zoom.is_finite() { zoom } else { 1.0 }.clamp(1.0, 8.0);
    let clamp_focus = |value: f64| {
        if value.is_finite() {
            value.clamp(0.0, 1.0)
        } else {
            0.5
        }
    };
    (zoom, clamp_focus(x), clamp_focus(y))
}

/// Music currently playing.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MusicState {
    pub asset: String,
    pub looping: bool,
}

/// Derived screen state: what a save must restore to redraw the same frame.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct VisualState {
    pub background: Option<String>,
    /// Shown sprites, keyed by character id. Private so mutations stay in sync
    /// with `sprite_order`.
    sprites: BTreeMap<String, SpriteState>,
    /// Character ids in draw order, **back to front** (last = on top). A `show`
    /// of an already shown character moves it to the top; `hide` removes it.
    /// Kept alongside the map so saves restore the stacking. Old saves without
    /// this field load with an empty list and fall back to id order.
    #[serde(default)]
    sprite_order: Vec<String>,
    pub music: Option<MusicState>,
    /// Persistent scene camera; old saves without it load at the default.
    #[serde(default)]
    pub camera: CameraState,
    /// The line whose text box is currently on screen. Set by a `Line` event and
    /// cleared by the next non-line event (any other event, a choice or the end),
    /// so a save restores the text box exactly.
    pub current_line: Option<BacklogLine>,
    /// Settled background filter state; resets at scene start.
    #[serde(default)]
    pub effects: SceneEffects,
    /// Active image inserts, keyed by insert id; reset at scene start.
    #[serde(default)]
    pub inserts: BTreeMap<String, InsertState>,
    /// Insert show order (ties broken by z, stable within equal z).
    #[serde(default)]
    pub insert_order: Vec<String>,
}

impl VisualState {
    /// What a scene change resets: camera, effects and inserts belong to one
    /// scene; the background, characters and music carry over.
    pub fn enter_scene(&mut self) {
        self.camera = CameraState::default();
        self.effects = SceneEffects::default();
        self.inserts.clear();
        self.insert_order.clear();
    }

    /// Show/replace a sprite: it goes on top of every other sprite.
    pub fn show_sprite(&mut self, character: impl Into<String>, sprite: SpriteState) {
        let character = character.into();
        self.sprites.insert(character.clone(), sprite);
        self.normalize_sprite_order();
        self.sprite_order.retain(|id| id != &character);
        self.sprite_order.push(character);
    }

    /// Replace an already shown sprite in place, keeping its draw-order slot.
    /// Returns `false` when the character is not shown.
    pub fn replace_sprite(&mut self, character: &str, sprite: SpriteState) -> bool {
        self.normalize_sprite_order();
        let Some(slot) = self.sprites.get_mut(character) else {
            return false;
        };
        *slot = sprite;
        true
    }

    /// Remove a sprite and its place in the draw order.
    pub fn hide_sprite(&mut self, character: &str) {
        self.sprites.remove(character);
        self.normalize_sprite_order();
    }

    /// Move a shown sprite within the draw order (`0` = back, end = front).
    /// Returns `false` when the character is not shown.
    pub fn move_sprite_to(&mut self, character: &str, index: usize) -> bool {
        self.normalize_sprite_order();
        if !self.sprites.contains_key(character) {
            return false;
        }
        self.sprite_order.retain(|id| id != character);
        let index = index.min(self.sprite_order.len());
        self.sprite_order.insert(index, character.to_string());
        true
    }

    /// Change a shown sprite's expression (and resolved asset) in place.
    pub fn set_sprite_expression(
        &mut self,
        character: &str,
        expression: impl Into<String>,
        asset: Option<String>,
    ) -> bool {
        self.normalize_sprite_order();
        let Some(sprite) = self.sprites.get_mut(character) else {
            return false;
        };
        sprite.expression = expression.into();
        sprite.asset = asset;
        true
    }

    /// Change a shown sprite's scale in place. The caller validates the range.
    pub fn set_sprite_scale(&mut self, character: &str, scale: f64) -> bool {
        self.normalize_sprite_order();
        let Some(sprite) = self.sprites.get_mut(character) else {
            return false;
        };
        sprite.scale = scale;
        true
    }

    /// Move a shown sprite to a new position in place.
    pub fn set_sprite_position(&mut self, character: &str, position: Position) -> bool {
        self.normalize_sprite_order();
        let Some(sprite) = self.sprites.get_mut(character) else {
            return false;
        };
        sprite.position = position;
        true
    }

    /// Update a shown sprite's resolved asset in place.
    pub fn set_sprite_asset(&mut self, character: &str, asset: Option<String>) -> bool {
        self.normalize_sprite_order();
        let Some(sprite) = self.sprites.get_mut(character) else {
            return false;
        };
        sprite.asset = asset;
        true
    }

    /// Remove every sprite (and the draw order).
    pub fn clear_sprites(&mut self) {
        self.sprites.clear();
        self.sprite_order.clear();
    }

    /// Read one shown sprite by character id.
    pub fn sprite(&self, character: &str) -> Option<&SpriteState> {
        self.sprites.get(character)
    }

    /// Whether a character currently has a shown sprite.
    pub fn has_sprite(&self, character: &str) -> bool {
        self.sprites.contains_key(character)
    }

    /// Number of shown sprites.
    pub fn sprite_count(&self) -> usize {
        self.sprites.len()
    }

    /// Sprites in draw order (back to front). Any sprite missing from
    /// `sprite_order` (e.g. a hand-built state) is appended in id order, so
    /// nothing disappears.
    pub fn sprites_in_draw_order(&self) -> Vec<(&str, &SpriteState)> {
        let mut seen = BTreeSet::new();
        let mut order: Vec<&str> = self
            .sprite_order
            .iter()
            .map(String::as_str)
            .filter(|id| self.sprites.contains_key(*id))
            .filter(|id| seen.insert(*id))
            .collect();
        for id in self.sprites.keys() {
            if seen.insert(id.as_str()) {
                order.push(id.as_str());
            }
        }
        order
            .into_iter()
            .filter_map(|id| self.sprites.get(id).map(|sprite| (id, sprite)))
            .collect()
    }

    /// Repair a loaded order: drop ids without a sprite and append sprites that
    /// predate the `sprite_order` field in id order.
    pub(crate) fn normalize_sprite_order(&mut self) {
        let mut seen = BTreeSet::new();
        self.sprite_order
            .retain(|id| self.sprites.contains_key(id) && seen.insert(id.clone()));
        for id in self.sprites.keys() {
            if seen.insert(id.clone()) {
                self.sprite_order.push(id.clone());
            }
        }
    }

    pub(crate) fn normalize_insert_order(&mut self) {
        let mut seen = BTreeSet::new();
        self.insert_order
            .retain(|id| self.inserts.contains_key(id) && seen.insert(id.clone()));
        for id in self.inserts.keys() {
            if seen.insert(id.clone()) {
                self.insert_order.push(id.clone());
            }
        }
    }
}

/// Pending choice: the scene that posed it and the original indices of the
/// currently visible options (after condition filtering).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PendingChoice {
    pub scene: String,
    pub options: Vec<usize>,
    #[serde(default)]
    pub step: Option<usize>,
}

/// Complete resumable story state. Built by [`Story`] methods; serialisable for
/// save slots.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct StoryState {
    /// Current scene id.
    pub scene: String,
    /// Index of the next step to execute in `scene` (cache).
    pub step: usize,
    /// Stable id of the next step (`None` at end / legacy v1 saves); saves use
    /// this as the authoritative position.
    #[serde(default)]
    pub step_id: Option<String>,
    pub variables: BTreeMap<String, Value>,
    pub visual: VisualState,
    pub backlog: Vec<BacklogLine>,
    /// Present while a choice is awaiting [`Story::choose`].
    pub pending: Option<PendingChoice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pending_hotspots: Option<PendingHotspots>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub examine: Option<ExamineState>,
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub visited_hotspots: BTreeSet<HotspotKey>,
    pub finished: bool,
    /// Set when the story stopped because it hit a transition cycle (see
    /// [`Story::stuck_at`]); `finished` is also true in that case.
    pub stuck: Option<String>,
}

/// Something the project cannot do at runtime.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StoryError {
    UnknownScene { id: String },
    UnknownTarget { scene: String, target: String },
    NoPendingChoice,
    InvalidChoice { index: usize, count: usize },
    NoPendingHotspots,
    InvalidHotspot { index: usize, count: usize },
    UnknownView { id: String },
}

impl fmt::Display for StoryError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            StoryError::UnknownScene { id } => write!(f, "unknown scene `{id}`"),
            StoryError::UnknownTarget { scene, target } => {
                write!(f, "scene `{scene}` links to unknown scene `{target}`")
            }
            StoryError::NoPendingChoice => write!(f, "there is no choice to answer"),
            StoryError::InvalidChoice { index, count } => {
                write!(f, "choice index {index} is out of range (0..{count})")
            }
            StoryError::NoPendingHotspots => write!(f, "there are no hotspots to choose"),
            StoryError::InvalidHotspot { index, count } => {
                write!(f, "hotspot index {index} is out of range (0..{count})")
            }
            StoryError::UnknownView { id } => write!(f, "unknown hotspot view `{id}`"),
        }
    }
}

impl std::error::Error for StoryError {}

/// A running story. Immutable project plus mutable [`StoryState`].
#[derive(Debug)]
pub struct Story<'a> {
    project: &'a Project,
    state: StoryState,
    transition_defaults: Option<crate::transitions::TransitionDefaults>,
    pending_scene_change: Option<(String, String, crate::transitions::ResolvedTransition)>,
    scene_change_streak: usize,
    history: Vec<HistoryEntry>,
    history_pos: Option<usize>,
    history_limit: usize,
    /// Preview replays only: no jump in this scene before this step fires, so
    /// the replay stays in the scene up to a selected step.
    held_jumps: Option<(String, usize)>,
    /// Preview replays only: the jump at this step stops the replay when it
    /// leads back to its own scene, instead of running the scene in a circle.
    stops_at_own_jump: Option<usize>,
    /// Preview replays only: the story leaves this scene by this step, so it
    /// stops at that jump, or those zones, even when a condition would pass
    /// them over (see [`leaving_visual`]).
    leaves_at: Option<(String, usize)>,
    /// The step the story is at while it runs it (the scene's end: one past
    /// the last step), and the one it last left a scene from. For the still's
    /// notes only, never saved.
    running_step: usize,
    left_scene_at: Option<usize>,
    /// Editor stills only: the choice at this step of this scene offers every
    /// answer, whatever their conditions say (see [`editing_state_from`]).
    all_answers_at: Option<(String, usize)>,
}

/// Default rollback depth (one snapshot per visible stop). This is a technical
/// memory cap, not an author setting; `with_history_limit` exists for tests
/// and embedders that need a smaller or larger ring.
pub const DEFAULT_HISTORY_LIMIT: usize = 100;

#[derive(Clone, Debug, PartialEq)]
struct HistoryEntry {
    state: StoryState,
    event: Event,
}

impl<'a> Story<'a> {
    /// Start at the project's `start_scene` with default variables.
    pub fn new(project: &'a Project) -> Result<Self, StoryError> {
        Self::start_at(project, project.meta.start_scene.clone())
    }

    /// Start at a specific scene (editor "play from this scene") with default
    /// variables and a clean screen.
    pub fn start_at(project: &'a Project, scene_id: impl Into<String>) -> Result<Self, StoryError> {
        let scene_id = scene_id.into();
        validate_scene_graph(project, &scene_id)?;
        let variables = project
            .meta
            .variables
            .iter()
            .map(|v| (v.id.clone(), v.default.clone()))
            .collect();
        let step_id = project
            .scene(&scene_id)
            .and_then(|scene| scene.steps.first())
            .map(|step| step.id().to_string())
            .filter(|id| !id.is_empty());
        Ok(Story {
            project,
            transition_defaults: None,
            pending_scene_change: None,
            scene_change_streak: 0,
            history: Vec::new(),
            history_pos: None,
            history_limit: DEFAULT_HISTORY_LIMIT,
            held_jumps: None,
            stops_at_own_jump: None,
            leaves_at: None,
            running_step: 0,
            left_scene_at: None,
            all_answers_at: None,
            state: StoryState {
                scene: scene_id,
                step: 0,
                step_id,
                variables,
                visual: VisualState::default(),
                backlog: Vec::new(),
                pending: None,
                pending_hotspots: None,
                examine: None,
                visited_hotspots: BTreeSet::new(),
                finished: false,
                stuck: None,
            },
        })
    }

    /// Resume from a saved state (the scene must still exist).
    pub fn from_state(project: &'a Project, mut state: StoryState) -> Result<Self, StoryError> {
        if project.scene(&state.scene).is_none() {
            return Err(StoryError::UnknownScene {
                id: state.scene.clone(),
            });
        }
        state.visual.normalize_sprite_order();
        state.visual.normalize_insert_order();
        Ok(Story {
            project,
            state,
            transition_defaults: None,
            pending_scene_change: None,
            scene_change_streak: 0,
            history: Vec::new(),
            history_pos: None,
            history_limit: DEFAULT_HISTORY_LIMIT,
            held_jumps: None,
            stops_at_own_jump: None,
            leaves_at: None,
            running_step: 0,
            left_scene_at: None,
            all_answers_at: None,
        })
    }

    /// The same story over another version of its project (the editor's preview
    /// takes an edit in place): everything it has reached stays. The scene it
    /// stands in must still exist and, as for a new story, every link must lead
    /// somewhere.
    pub fn with_project<'b>(&self, project: &'b Project) -> Result<Story<'b>, StoryError> {
        validate_scene_graph(project, &self.state.scene)?;
        Ok(Story {
            project,
            state: self.state.clone(),
            transition_defaults: self.transition_defaults.clone(),
            pending_scene_change: self.pending_scene_change.clone(),
            scene_change_streak: self.scene_change_streak,
            history: self.history.clone(),
            history_pos: self.history_pos,
            history_limit: self.history_limit,
            held_jumps: self.held_jumps.clone(),
            stops_at_own_jump: self.stops_at_own_jump,
            leaves_at: self.leaves_at.clone(),
            running_step: self.running_step,
            left_scene_at: self.left_scene_at,
            all_answers_at: self.all_answers_at.clone(),
        })
    }

    /// Cap the rollback history (at least one stop).
    pub fn with_history_limit(mut self, limit: usize) -> Self {
        self.history_limit = limit.max(1);
        if self.history.len() > self.history_limit {
            let drop = self.history.len() - self.history_limit;
            self.history.drain(0..drop);
            self.history_pos = self.history_pos.map(|pos| pos.saturating_sub(drop));
        }
        self
    }

    /// True when a previous player-visible stop can be restored.
    pub fn can_rollback(&self) -> bool {
        self.history_pos.is_some_and(|pos| pos > 0)
    }

    /// True when a rolled-back stop can be revisited without changing the story.
    pub fn can_rollback_forward(&self) -> bool {
        self.history_pos
            .is_some_and(|pos| pos + 1 < self.history.len())
    }

    /// Restore the previous player-visible stop and return its event.
    pub fn rollback(&mut self) -> Option<Event> {
        let pos = self.history_pos?;
        if pos == 0 {
            return None;
        }
        let target = pos - 1;
        self.history_pos = Some(target);
        let entry = self.history[target].clone();
        self.state = entry.state;
        self.pending_scene_change = None;
        self.scene_change_streak = 0;
        Some(entry.event)
    }

    /// Move forward again through rolled-back history while it is unchanged.
    pub fn rollback_forward(&mut self) -> Option<Event> {
        let pos = self.history_pos?;
        let target = pos + 1;
        let entry = self.history.get(target)?.clone();
        self.history_pos = Some(target);
        self.state = entry.state;
        self.pending_scene_change = None;
        self.scene_change_streak = 0;
        Some(entry.event)
    }

    fn record_stop(&mut self, event: &Event) {
        if !matches!(
            event,
            Event::Line { .. } | Event::Choice { .. } | Event::Hotspots { .. }
        ) {
            return;
        }
        let entry = HistoryEntry {
            state: self.state.clone(),
            event: event.clone(),
        };
        if let Some(pos) = self.history_pos {
            if self.history.get(pos) == Some(&entry) {
                return;
            }
            self.history.truncate(pos + 1);
        } else {
            self.history.clear();
        }
        self.history.push(entry);
        if self.history.len() > self.history_limit {
            let drop = self.history.len() - self.history_limit;
            self.history.drain(0..drop);
        }
        self.history_pos = Some(self.history.len() - 1);
    }

    /// Set theme transition defaults (scene/background/show/hide/expression).
    pub fn with_transition_defaults(mut self, transitions: &crate::theme::Transitions) -> Self {
        self.transition_defaults = Some(crate::transitions::TransitionDefaults::from_theme(
            transitions,
        ));
        self
    }

    fn scene_change_transition(
        &self,
        explicit: Option<&Transition>,
        from: &str,
        to: &str,
    ) -> crate::transitions::ResolvedTransition {
        let source_exit = self
            .project
            .scene(from)
            .and_then(|scene| scene.exit_transition.as_ref());
        let target_enter = self
            .project
            .scene(to)
            .and_then(|scene| scene.enter_transition.as_ref());
        let theme = self
            .transition_defaults
            .as_ref()
            .map(|defaults| &defaults.scene);
        crate::transitions::resolve_scene_change(explicit, source_exit, target_enter, theme)
    }

    fn theme_patch(
        &self,
        pick: impl Fn(&crate::transitions::TransitionDefaults) -> &Transition,
    ) -> Option<&Transition> {
        self.transition_defaults.as_ref().map(pick)
    }

    /// Current resumable state.
    pub fn state(&self) -> &StoryState {
        &self.state
    }

    /// Mutable visual state, only for the editor preview's live patches: nothing
    /// is checked here and the story itself does not change.
    pub fn visual_mut(&mut self) -> &mut VisualState {
        &mut self.state.visual
    }

    /// The project this story runs on.
    pub fn project(&self) -> &'a Project {
        self.project
    }

    pub fn current_scene(&self) -> &str {
        &self.state.scene
    }

    pub fn variables(&self) -> &BTreeMap<String, Value> {
        &self.state.variables
    }

    pub fn variable(&self, id: &str) -> Option<&Value> {
        self.state.variables.get(id)
    }

    /// Derived screen state (background, sprites, music).
    pub fn visual(&self) -> &VisualState {
        &self.state.visual
    }

    /// Lines presented so far, in order.
    pub fn backlog(&self) -> &[BacklogLine] {
        &self.state.backlog
    }

    /// The line the pending choice answers, for `choices.keep_last_line`: the
    /// last one read in the choice's scene, if only silent steps (pictures,
    /// music, camera, variables) stand between the two. Found from the project
    /// and the backlog, so a save made at a choice has it, however old.
    pub fn question_line(&self) -> Option<BacklogLine> {
        let pending = self.state.pending.as_ref()?;
        let line = self.question_line_at(&pending.scene, pending.step)?;
        // Not read when the story came into the scene past it.
        let last = self.state.backlog.last()?;
        (last.key == line.key && !is_nested(&last.key)).then_some(line)
    }

    /// [`Story::question_line`] of the choice at `step` of `scene_id` (`None`:
    /// the choice the scene ends with), for stills: they have no pending choice
    /// and no lines read, so the line before the choice counts as read.
    pub fn question_line_at(&self, scene_id: &str, step: Option<usize>) -> Option<BacklogLine> {
        let scene = self.project.scene(scene_id)?;
        let before = scene.steps.get(..step.unwrap_or(scene.steps.len()))?;
        for (index, step) in before.iter().enumerate().rev() {
            match step {
                Step::Line {
                    id,
                    speaker,
                    text,
                    presentation,
                    caption_style,
                } => {
                    let key = LineKey::with_id(scene_id, id.clone(), index);
                    // A caption is no dialogue box: it stands where answers do.
                    if *presentation == LinePresentation::Caption {
                        return None;
                    }
                    let (speaker_name, name_color) =
                        resolve_speaker(self.project, speaker.as_deref());
                    return Some(BacklogLine {
                        speaker: speaker.clone(),
                        speaker_name,
                        name_color,
                        text: text.clone(),
                        key,
                        presentation: *presentation,
                        caption_style: caption_style.clone(),
                    });
                }
                Step::Choice { .. } | Step::Hotspots { .. } => return None,
                _ => {}
            }
        }
        None
    }

    pub fn is_finished(&self) -> bool {
        self.state.finished
    }

    /// If [`Story::advance`] ended the story because it hit a transition cycle,
    /// the scene where it gave up. `None` for a normal ending.
    pub fn stuck_at(&self) -> Option<&str> {
        self.state.stuck.as_deref()
    }

    /// True when [`Story::choose`] is expected before the next advance.
    pub fn awaiting_choice(&self) -> bool {
        self.state.pending.is_some()
    }

    /// Produce the next presentation event, executing silent `set` steps and
    /// transitions along the way.
    ///
    /// While a choice is pending this returns the same [`Event::Choice`] again;
    /// after the story ended it keeps returning [`Event::End`].
    pub fn advance(&mut self) -> Event {
        let event = self.advance_inner();
        // A real presentation event breaks any run of silent scene changes, so
        // long stories with hubs/cycles never hit the scene-change cycle guard.
        if !matches!(event, Event::SceneChange { .. }) {
            self.scene_change_streak = 0;
        }
        self.record_stop(&event);
        event
    }

    fn advance_inner(&mut self) -> Event {
        let mut transitions = 0usize;
        loop {
            if let Some((from, to, transition)) = self.pending_scene_change.take() {
                self.scene_change_streak += 1;
                if self.scene_change_streak > MAX_TRANSITIONS_PER_ADVANCE {
                    return self.end_stuck();
                }
                return Event::SceneChange {
                    from,
                    to,
                    transition,
                };
            }
            if self.state.examine.is_some() {
                if let Some(event) = self.advance_examine() {
                    return event;
                }
                continue;
            }
            if self.state.pending_hotspots.is_some() {
                let pending = self.state.pending_hotspots.clone().unwrap();
                if let Some(event) = self.hotspots_event(&pending) {
                    return event;
                }
                self.state.pending_hotspots = None;
                continue;
            }
            if let Some(pending) = &self.state.pending {
                return self.pending_event(pending);
            }
            if self.state.finished {
                return Event::End;
            }

            let project = self.project;
            let scene = match project.scene(&self.state.scene) {
                Some(scene) => scene,
                None => {
                    // Only reachable through a save whose scene was deleted; stop
                    // with a reason rather than panicking.
                    self.state.stuck = Some(self.state.scene.clone());
                    self.state.finished = true;
                    self.state.visual.current_line = None;
                    return Event::End;
                }
            };

            self.running_step = self.state.step;
            if let Some(step) = scene.steps.get(self.state.step) {
                let index = self.state.step;
                self.state.step += 1;
                self.state.step_id = scene
                    .steps
                    .get(self.state.step)
                    .map(|step| step.id().to_string())
                    .filter(|id| !id.is_empty());
                match step {
                    Step::Hotspots { views, .. } => {
                        self.state.visual.current_line = None;
                        let view_id = views.first().map(|v| v.id.clone());
                        if let Some(view) = views.first() {
                            if let Some(bg) = &view.background {
                                self.state.visual.background = Some(bg.clone());
                            }
                            if let Some(cam) = &view.camera {
                                self.state.visual.camera = CameraState {
                                    zoom: cam.zoom,
                                    x: cam.x,
                                    y: cam.y,
                                };
                            }
                        }
                        let pending = PendingHotspots {
                            scene: self.state.scene.clone(),
                            step: index,
                            step_id: Some(hotspot_step_id(scene, index, step)),
                            current_view: view_id,
                        };
                        let visible = self.visible_hotspots(&pending);
                        if visible.is_empty() {
                            if self.leaves_from(index) {
                                return Event::End;
                            }
                            continue;
                        }
                        self.state.pending_hotspots = Some(pending.clone());
                        return self.hotspots_event(&pending).unwrap_or(Event::Hotspots {
                            hotspots: visible,
                            view_id: pending.current_view,
                            progress: None,
                            hint: None,
                        });
                    }
                    Step::Background {
                        asset,
                        transition: bg_transition,
                        ..
                    } => {
                        self.state.visual.background = Some(asset.clone());
                        self.state.visual.current_line = None;
                        return Event::Background {
                            asset: asset.clone(),
                            transition: crate::transitions::resolve(
                                &[bg_transition.as_ref()],
                                self.theme_patch(|d| &d.background),
                            ),
                        };
                    }
                    Step::Show {
                        character,
                        expression,
                        position,
                        scale,
                        keep_layer,
                        transition: show_transition,
                        move_transition,
                        expression_transition,
                        ..
                    } => {
                        let asset = project
                            .character(character)
                            .and_then(|known| known.expressions.get(expression).cloned());
                        let sprite = SpriteState {
                            expression: expression.clone(),
                            position: position.clone(),
                            scale: *scale,
                            asset: asset.clone(),
                        };
                        let kept = *keep_layer
                            && self.state.visual.replace_sprite(character, sprite.clone());
                        if !kept {
                            self.state.visual.show_sprite(character.clone(), sprite);
                        }
                        self.state.visual.current_line = None;
                        return Event::Show {
                            character: character.clone(),
                            expression: expression.clone(),
                            position: position.clone(),
                            scale: *scale,
                            asset,
                            keep_layer: *keep_layer,
                            transition: crate::transitions::resolve(
                                &[show_transition.as_ref()],
                                self.theme_patch(|d| &d.show),
                            ),
                            move_transition: crate::transitions::resolve(
                                &[move_transition.as_ref()],
                                self.theme_patch(|d| &d.r#move),
                            ),
                            expression_transition: crate::transitions::resolve(
                                &[expression_transition.as_ref()],
                                self.theme_patch(|d| &d.expression),
                            ),
                        };
                    }
                    Step::Hide {
                        character,
                        transition: hide_transition,
                        ..
                    } => {
                        self.state.visual.hide_sprite(character);
                        self.state.visual.current_line = None;
                        return Event::Hide {
                            character: character.clone(),
                            transition: crate::transitions::resolve(
                                &[hide_transition.as_ref()],
                                self.theme_patch(|d| &d.hide),
                            ),
                        };
                    }
                    Step::Line {
                        id,
                        speaker,
                        text,
                        presentation,
                        caption_style,
                    } => {
                        let key = LineKey::with_id(self.state.scene.clone(), id.clone(), index);
                        let (speaker_name, name_color) =
                            resolve_speaker(project, speaker.as_deref());
                        let line = BacklogLine {
                            speaker: speaker.clone(),
                            speaker_name: speaker_name.clone(),
                            name_color: name_color.clone(),
                            text: text.clone(),
                            key: key.clone(),
                            presentation: *presentation,
                            caption_style: caption_style.clone(),
                        };
                        self.push_backlog(line.clone());
                        self.state.visual.current_line = Some(line);
                        return Event::Line {
                            speaker: speaker.clone(),
                            speaker_name,
                            name_color,
                            text: text.clone(),
                            key,
                            presentation: *presentation,
                            caption_style: caption_style.clone(),
                        };
                    }
                    Step::Music { asset, looping, .. } => {
                        self.state.visual.music = asset.as_ref().map(|asset| MusicState {
                            asset: asset.clone(),
                            looping: *looping,
                        });
                        self.state.visual.current_line = None;
                        return Event::Music {
                            asset: asset.clone(),
                            looping: *looping,
                        };
                    }
                    Step::Sound { asset, .. } => {
                        self.state.visual.current_line = None;
                        return Event::Sound {
                            asset: asset.clone(),
                        };
                    }
                    Step::Choice { options, .. } => {
                        let visible = self.shown_answers(
                            index,
                            options.iter().map(|option| option.condition.as_ref()),
                        );
                        self.state.visual.current_line = None;
                        if visible.is_empty() {
                            // All options are hidden: behave like an implicit
                            // `continue` without effects.
                            continue;
                        }
                        let views = visible
                            .iter()
                            .map(|&option_index| {
                                let option = &options[option_index];
                                let target = match &option.then {
                                    StepThen::Goto { goto } => goto.clone(),
                                    StepThen::Continue(_) => self.state.scene.clone(),
                                };
                                ChoiceView {
                                    text: option.label.clone(),
                                    target,
                                }
                            })
                            .collect();
                        self.state.pending = Some(PendingChoice {
                            scene: self.state.scene.clone(),
                            options: visible,
                            step: Some(index),
                        });
                        return Event::Choice { options: views };
                    }
                    Step::Jump {
                        to,
                        when,
                        transition,
                        ..
                    } => {
                        if self.leaves_from(index) {
                            return Event::End;
                        }
                        // The scene is not chosen yet: the editor's preview goes past it.
                        if to.is_empty() {
                            continue;
                        }
                        let held = self.held_jumps.as_ref().is_some_and(|(scene, before)| {
                            *scene == self.state.scene && index < *before
                        });
                        if !held
                            && when.as_ref().is_none_or(|condition| {
                                evaluate_condition(&self.state.variables, condition)
                            })
                        {
                            if self.stops_at_own_jump == Some(index) && *to == self.state.scene {
                                return Event::End;
                            }
                            transitions += 1;
                            if transitions > MAX_TRANSITIONS_PER_ADVANCE {
                                return self.end_stuck();
                            }
                            self.state.visual.current_line = None;
                            let from = self.state.scene.clone();
                            let resolved =
                                self.scene_change_transition(transition.as_ref(), &from, to);
                            if !self.jump(to.clone()) {
                                return Event::End;
                            }
                            self.pending_scene_change = Some((from, to.clone(), resolved));
                        }
                        continue;
                    }
                    Step::Set {
                        variable, value, ..
                    } => {
                        self.state.variables.insert(variable.clone(), value.clone());
                        continue;
                    }
                    Step::Camera {
                        zoom,
                        x,
                        y,
                        duration_ms,
                        easing,
                        wait,
                        ..
                    } => {
                        let current = self.state.visual.camera;
                        let (zoom, x, y) = clamp_camera(
                            zoom.unwrap_or(current.zoom),
                            x.unwrap_or(current.x),
                            y.unwrap_or(current.y),
                        );
                        self.state.visual.camera = CameraState { zoom, x, y };
                        self.state.visual.current_line = None;
                        return Event::Camera {
                            zoom,
                            x,
                            y,
                            duration_ms: duration_ms.unwrap_or(0),
                            easing: easing.unwrap_or_default(),
                            wait: *wait,
                        };
                    }
                    Step::CameraShake {
                        strength,
                        duration_ms,
                        ..
                    } => {
                        self.state.visual.current_line = None;
                        return Event::CameraShake {
                            strength: strength.clamp(0.0, 1.0),
                            duration_ms: *duration_ms,
                        };
                    }
                    Step::SceneEffect {
                        blur,
                        dim,
                        tint,
                        tint_strength,
                        desaturate,
                        duration_ms,
                        easing,
                        ..
                    } => {
                        let effects = &mut self.state.visual.effects;
                        if let Some(blur) = blur {
                            effects.blur = blur.clamp(0.0, 24.0);
                        }
                        if let Some(dim) = dim {
                            effects.dim = dim.clamp(0.0, 1.0);
                        }
                        if let Some(tint) = tint {
                            effects.tint = Some(tint.clone());
                        }
                        if let Some(strength) = tint_strength {
                            effects.tint_strength = strength.clamp(0.0, 1.0);
                        }
                        if let Some(desaturate) = desaturate {
                            effects.desaturate = desaturate.clamp(0.0, 1.0);
                        }
                        let settled = effects.clone();
                        self.state.visual.current_line = None;
                        return Event::SceneEffect {
                            effects: settled,
                            duration_ms: duration_ms.unwrap_or(0),
                            easing: easing.unwrap_or_default(),
                        };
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
                        z,
                        transition,
                        ..
                    } => {
                        let resolved_asset = if let (Some(character), Some(expression)) =
                            (character.as_ref(), expression.as_ref())
                        {
                            project
                                .character(character)
                                .and_then(|known| known.expressions.get(expression).cloned())
                        } else {
                            asset.clone()
                        };
                        let resolved_width = width.clamp(0.01, 1.0);
                        let resolved_height = height.map(|h| h.clamp(0.01, 1.0));
                        let state = InsertState {
                            insert: insert.clone(),
                            asset: resolved_asset.clone(),
                            character: character.clone(),
                            expression: expression.clone(),
                            position: *position,
                            width: resolved_width,
                            height: resolved_height,
                            style: style.clone(),
                            z: *z,
                        };
                        self.state.visual.inserts.insert(insert.clone(), state);
                        if !self.state.visual.insert_order.contains(insert) {
                            self.state.visual.insert_order.push(insert.clone());
                        }
                        self.state.visual.current_line = None;
                        return Event::InsertShow {
                            insert: insert.clone(),
                            asset: resolved_asset,
                            character: character.clone(),
                            expression: expression.clone(),
                            position: *position,
                            width: resolved_width,
                            height: resolved_height,
                            style: style.clone(),
                            z: *z,
                            transition: transition.clone(),
                        };
                    }
                    Step::InsertHide {
                        insert, transition, ..
                    } => {
                        self.state.visual.inserts.remove(insert);
                        self.state.visual.insert_order.retain(|id| id != insert);
                        self.state.visual.current_line = None;
                        return Event::InsertHide {
                            insert: insert.clone(),
                            transition: transition.clone(),
                        };
                    }
                }
            }

            // End of the scene: take the exit.
            match scene.exit.clone() {
                Exit::Goto { scene: target } => {
                    transitions += 1;
                    if transitions > MAX_TRANSITIONS_PER_ADVANCE {
                        return self.end_stuck();
                    }
                    let from = self.state.scene.clone();
                    let resolved = self.scene_change_transition(None, &from, &target);
                    if !self.jump(target.clone()) {
                        return Event::End;
                    }
                    self.pending_scene_change = Some((from, target, resolved));
                }
                Exit::Branch { cases, default } => {
                    let target = pick_branch(&self.state.variables, &cases).unwrap_or(default);
                    transitions += 1;
                    if transitions > MAX_TRANSITIONS_PER_ADVANCE {
                        return self.end_stuck();
                    }
                    let from = self.state.scene.clone();
                    let resolved = self.scene_change_transition(None, &from, &target);
                    if !self.jump(target.clone()) {
                        return Event::End;
                    }
                    self.pending_scene_change = Some((from, target, resolved));
                }
                Exit::Choice { options } => {
                    let visible = self.shown_answers(
                        self.state.step,
                        options.iter().map(|option| option.condition.as_ref()),
                    );
                    self.state.visual.current_line = None;
                    if visible.is_empty() {
                        self.state.finished = true;
                        return Event::End;
                    }
                    let views = visible
                        .iter()
                        .map(|&index| ChoiceView {
                            text: options[index].text.clone(),
                            target: options[index].target.clone(),
                        })
                        .collect();
                    self.state.pending = Some(PendingChoice {
                        scene: self.state.scene.clone(),
                        options: visible,
                        step: None,
                    });
                    return Event::Choice { options: views };
                }
                Exit::End => {
                    self.state.visual.current_line = None;
                    self.state.finished = true;
                    return Event::End;
                }
            }
        }
    }

    /// Answer the pending choice with an index into the options last returned by
    /// [`Story::advance`]. Applies the option's effects and moves to its target.
    pub fn choose(&mut self, index: usize) -> Result<(), StoryError> {
        let pending = self
            .state
            .pending
            .clone()
            .ok_or(StoryError::NoPendingChoice)?;
        let count = pending.options.len();
        let original = *pending
            .options
            .get(index)
            .ok_or(StoryError::InvalidChoice { index, count })?;

        let project = self.project;
        let step = pending.step;
        let (effects, then) = if let Some(step_index) = step {
            let option = project
                .scene(&pending.scene)
                .and_then(|scene| match scene.steps.get(step_index) {
                    Some(Step::Choice { options, .. }) => options.get(original),
                    _ => None,
                })
                .ok_or_else(|| StoryError::UnknownScene {
                    id: pending.scene.clone(),
                })?;
            (option.effects.clone(), option.then.clone())
        } else {
            let option = project
                .scene(&pending.scene)
                .and_then(|scene| match &scene.exit {
                    Exit::Choice { options } => options.get(original),
                    _ => None,
                })
                .ok_or_else(|| StoryError::UnknownScene {
                    id: pending.scene.clone(),
                })?;
            (
                option.effects.clone(),
                StepThen::Goto {
                    goto: option.target.clone(),
                },
            )
        };

        for effect in effects {
            apply_effect(&mut self.state.variables, effect.clone());
        }
        self.state.pending = None;
        match then {
            StepThen::Goto { goto } => {
                let from = self.state.scene.clone();
                let transition = self
                    .project
                    .scene(&pending.scene)
                    .and_then(|scene| match &scene.exit {
                        Exit::Choice { options } if step.is_none() => options.get(original),
                        _ => None,
                    })
                    .and_then(|option| option.transition.as_ref())
                    .or_else(|| {
                        // step choice option transition
                        step.and_then(|step_index| {
                            self.project
                                .scene(&pending.scene)
                                .and_then(|scene| match scene.steps.get(step_index) {
                                    Some(Step::Choice { options, .. }) => options.get(original),
                                    _ => None,
                                })
                                .and_then(|option| option.transition.as_ref())
                        })
                    });
                let resolved = self.scene_change_transition(transition, &from, &goto);
                self.state.step = 0;
                if self.jump(goto.clone()) {
                    self.pending_scene_change = Some((from, goto, resolved));
                }
            }
            StepThen::Continue(_) => {
                let next = step.unwrap_or(0) + 1;
                self.state.step = next;
                self.state.step_id = project
                    .scene(&self.state.scene)
                    .and_then(|scene| scene.steps.get(next))
                    .map(|step| step.id().to_string())
                    .filter(|id| !id.is_empty());
            }
        }
        Ok(())
    }

    fn advance_examine(&mut self) -> Option<Event> {
        loop {
            let Some(mut examine) = self.state.examine.clone() else {
                return None;
            };
            let step_opt = self
                .project
                .scene(&examine.scene)
                .and_then(|scene| scene.steps.get(examine.hotspot_step))
                .cloned();
            let Some(step) = step_opt else {
                self.state.examine = None;
                self.state.pending_hotspots = None;
                return None;
            };
            let Step::Hotspots {
                views, hotspots, ..
            } = &step
            else {
                self.state.examine = None;
                return None;
            };
            let hotspot = hotspot_groups(views, hotspots)
                .into_iter()
                .flat_map(|(_, list)| list.iter())
                .find(|h| h.id == examine.hotspot_id)
                .cloned();
            let substeps = match hotspot.and_then(|h| match h.then {
                Some(HotspotThen::Examine { examine }) => Some(examine.steps),
                _ => None,
            }) {
                Some(steps) => steps,
                None => {
                    self.state.examine = None;
                    return None;
                }
            };
            if examine.substep >= substeps.len() {
                self.state.visual.camera = examine.pre_camera;
                self.state.examine = None;
                if examine.complete_after {
                    self.state.pending_hotspots = None;
                    if let Some(scene) = self.project.scene(&self.state.scene) {
                        self.state.step_id = scene
                            .steps
                            .get(self.state.step)
                            .map(|s| s.id().to_string())
                            .filter(|id| !id.is_empty());
                    }
                }
                return None;
            }
            let nested = substeps[examine.substep].clone();
            examine.substep += 1;
            self.state.examine = Some(examine.clone());
            match nested {
                Step::Line {
                    id,
                    speaker,
                    text,
                    presentation,
                    caption_style,
                } => {
                    let key =
                        LineKey::with_id(self.state.scene.clone(), id.clone(), examine.substep);
                    let (speaker_name, name_color) =
                        resolve_speaker(self.project, speaker.as_deref());
                    let line = BacklogLine {
                        speaker: speaker.clone(),
                        speaker_name: speaker_name.clone(),
                        name_color: name_color.clone(),
                        text: text.clone(),
                        key: key.clone(),
                        presentation,
                        caption_style: caption_style.clone(),
                    };
                    self.push_backlog(line.clone());
                    self.state.visual.current_line = Some(line);
                    return Some(Event::Line {
                        speaker,
                        speaker_name,
                        name_color,
                        text,
                        key,
                        presentation,
                        caption_style,
                    });
                }
                Step::Music { asset, looping, .. } => {
                    self.state.visual.music = asset.as_ref().map(|asset| MusicState {
                        asset: asset.clone(),
                        looping,
                    });
                    return Some(Event::Music { asset, looping });
                }
                Step::Sound { asset, .. } => return Some(Event::Sound { asset }),
                Step::Set {
                    variable, value, ..
                } => {
                    self.state.variables.insert(variable, value);
                    continue;
                }
                Step::SceneEffect {
                    blur,
                    dim,
                    tint,
                    tint_strength,
                    desaturate,
                    duration_ms,
                    easing,
                    ..
                } => {
                    let effects = &mut self.state.visual.effects;
                    if let Some(v) = blur {
                        effects.blur = v.clamp(0.0, 24.0);
                    }
                    if let Some(v) = dim {
                        effects.dim = v.clamp(0.0, 1.0);
                    }
                    if let Some(v) = tint {
                        effects.tint = Some(v);
                    }
                    if let Some(v) = tint_strength {
                        effects.tint_strength = v.clamp(0.0, 1.0);
                    }
                    if let Some(v) = desaturate {
                        effects.desaturate = v.clamp(0.0, 1.0);
                    }
                    return Some(Event::SceneEffect {
                        effects: effects.clone(),
                        duration_ms: duration_ms.unwrap_or(0),
                        easing: easing.unwrap_or_default(),
                    });
                }
                Step::Camera {
                    zoom,
                    x,
                    y,
                    duration_ms,
                    easing,
                    wait,
                    ..
                } => {
                    let current = self.state.visual.camera;
                    let (zoom, x, y) = clamp_camera(
                        zoom.unwrap_or(current.zoom),
                        x.unwrap_or(current.x),
                        y.unwrap_or(current.y),
                    );
                    self.state.visual.camera = CameraState { zoom, x, y };
                    return Some(Event::Camera {
                        zoom,
                        x,
                        y,
                        duration_ms: duration_ms.unwrap_or(0),
                        easing: easing.unwrap_or_default(),
                        wait,
                    });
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
                    z,
                    transition,
                    ..
                } => {
                    let resolved_asset =
                        if let (Some(c), Some(e)) = (character.as_ref(), expression.as_ref()) {
                            self.project
                                .character(c)
                                .and_then(|ch| ch.expressions.get(e).cloned())
                        } else {
                            asset.clone()
                        };
                    let width = width.clamp(0.01, 1.0);
                    let height = height.map(|h| h.clamp(0.01, 1.0));
                    self.state.visual.inserts.insert(
                        insert.clone(),
                        InsertState {
                            insert: insert.clone(),
                            asset: resolved_asset.clone(),
                            character: character.clone(),
                            expression: expression.clone(),
                            position,
                            width,
                            height,
                            style: style.clone(),
                            z,
                        },
                    );
                    if !self.state.visual.insert_order.contains(&insert) {
                        self.state.visual.insert_order.push(insert.clone());
                    }
                    return Some(Event::InsertShow {
                        insert,
                        asset: resolved_asset,
                        character,
                        expression,
                        position,
                        width,
                        height,
                        style,
                        z,
                        transition,
                    });
                }
                Step::InsertHide {
                    insert, transition, ..
                } => {
                    self.state.visual.inserts.remove(&insert);
                    self.state.visual.insert_order.retain(|id| id != &insert);
                    return Some(Event::InsertHide { insert, transition });
                }
                _ => continue,
            }
        }
    }

    fn visible_hotspots(&self, pending: &PendingHotspots) -> Vec<HotspotViewInfo> {
        let Some(scene) = self.project.scene(&pending.scene) else {
            return Vec::new();
        };
        let Some(step) = scene.steps.get(pending.step) else {
            return Vec::new();
        };
        let Step::Hotspots {
            hotspots, views, ..
        } = step
        else {
            return Vec::new();
        };
        let selected = if views.is_empty() {
            (None, hotspots.as_slice())
        } else {
            match pending
                .current_view
                .as_deref()
                .and_then(|id| views.iter().find(|v| v.id == id))
            {
                Some(view) => (Some(view.id.as_str()), view.hotspots.as_slice()),
                None => (None, &[][..]),
            }
        };
        let step_id = hotspot_step_id(scene, pending.step, step);
        let mut out = Vec::new();
        for h in selected.1 {
            let key = HotspotKey {
                scene: pending.scene.clone(),
                step_id: step_id.clone(),
                view_id: selected.0.map(str::to_string),
                hotspot_id: h.id.clone(),
            };
            if h.condition
                .as_ref()
                .is_some_and(|c| !evaluate_condition(&self.state.variables, c))
            {
                continue;
            }
            let visited = self.state.visited_hotspots.contains(&key);
            if h.once && visited {
                continue;
            }
            out.push(HotspotViewInfo {
                id: h.id.clone(),
                view_id: selected.0.map(str::to_string),
                area: h.area.clone(),
                target: h.target.clone(),
                tooltip: h.tooltip.clone(),
                cursor: h.cursor,
                hover_image: h.hover_image.clone(),
                required: h.required,
                visited,
            });
        }
        out
    }

    fn hotspots_event(&self, pending: &PendingHotspots) -> Option<Event> {
        let hotspots = self.visible_hotspots(pending);
        if hotspots.is_empty() {
            return None;
        }
        let Some(scene) = self.project.scene(&pending.scene) else {
            return None;
        };
        let Some(step) = scene.steps.get(pending.step) else {
            return None;
        };
        let Step::Hotspots {
            complete,
            hotspots: flat,
            views,
            ..
        } = step
        else {
            return None;
        };
        let progress = (*complete == HotspotComplete::AllRequired)
            .then(|| self.hotspot_progress_for_step(step));
        let hint = self.hint_target_for(pending, step, flat, views);
        Some(Event::Hotspots {
            hotspots,
            view_id: pending.current_view.clone(),
            progress,
            hint,
        })
    }

    fn all_hotspot_entries<'b>(
        &self,
        scene: &'b Scene,
        step: &'b Step,
        fallback_step: usize,
    ) -> Vec<(Option<String>, &'b crate::model::Hotspot)> {
        let Step::Hotspots {
            hotspots, views, ..
        } = step
        else {
            return Vec::new();
        };
        let step_id = hotspot_step_id(scene, fallback_step, step);
        let _ = step_id;
        let mut out = Vec::new();
        if views.is_empty() {
            out.extend(hotspots.iter().map(|h| (None, h)));
        } else {
            for v in views {
                out.extend(v.hotspots.iter().map(|h| (Some(v.id.clone()), h)));
            }
        }
        out
    }

    fn hotspot_progress_for(
        &self,
        scene: &Scene,
        step: &Step,
        step_index: usize,
    ) -> (usize, usize) {
        let step_id = hotspot_step_id(scene, step_index, step);
        let mut done = 0;
        let mut total = 0;
        for (view_id, h) in self.all_hotspot_entries(scene, step, step_index) {
            if !h.required {
                continue;
            }
            total += 1;
            if self.state.visited_hotspots.contains(&HotspotKey {
                scene: self.state.scene.clone(),
                step_id: step_id.clone(),
                view_id,
                hotspot_id: h.id.clone(),
            }) {
                done += 1;
            }
        }
        (done, total)
    }

    fn hotspot_progress_for_step(&self, step: &Step) -> (usize, usize) {
        let Some(scene) = self.project.scene(&self.state.scene) else {
            return (0, 0);
        };
        let index = self
            .state
            .pending_hotspots
            .as_ref()
            .map(|p| p.step)
            .unwrap_or(0);
        self.hotspot_progress_for(scene, step, index)
    }

    fn hint_target_for(
        &self,
        pending: &PendingHotspots,
        step: &Step,
        flat: &[crate::model::Hotspot],
        views: &[crate::model::HotspotView],
    ) -> Option<HotspotKey> {
        let scene = self.project.scene(&pending.scene)?;
        let step_id = hotspot_step_id(scene, pending.step, step);
        let mut view_order: Vec<Option<String>> = Vec::new();
        if views.is_empty() {
            view_order.push(None);
        } else {
            if let Some(cur) = &pending.current_view {
                view_order.push(Some(cur.clone()));
            }
            for v in views {
                if pending.current_view.as_deref() != Some(v.id.as_str()) {
                    view_order.push(Some(v.id.clone()));
                }
            }
        }
        for view_id in view_order {
            let list = match &view_id {
                Some(id) => views
                    .iter()
                    .find(|v| &v.id == id)
                    .map(|v| v.hotspots.as_slice())
                    .unwrap_or(&[]),
                None => flat,
            };
            for h in list {
                if !h.required {
                    continue;
                }
                let key = HotspotKey {
                    scene: pending.scene.clone(),
                    step_id: step_id.clone(),
                    view_id: view_id.clone(),
                    hotspot_id: h.id.clone(),
                };
                if self.state.visited_hotspots.contains(&key) {
                    continue;
                }
                if h.once && self.state.visited_hotspots.contains(&key) {
                    continue;
                }
                if h.condition
                    .as_ref()
                    .is_some_and(|c| !evaluate_condition(&self.state.variables, c))
                {
                    continue;
                }
                return Some(key);
            }
        }
        None
    }

    /// Visible hotspots of the current pending hotspots step.
    pub fn current_hotspots(&self) -> Option<Vec<HotspotViewInfo>> {
        let pending = self.state.pending_hotspots.as_ref()?;
        Some(self.visible_hotspots(pending))
    }

    /// Deterministic hint target for the current hotspots step.
    pub fn hint_target(&self) -> Option<HotspotKey> {
        let pending = self.state.pending_hotspots.as_ref()?;
        let scene = self.project.scene(&pending.scene)?;
        let step = scene.steps.get(pending.step)?;
        let Step::Hotspots {
            hotspots, views, ..
        } = step
        else {
            return None;
        };
        self.hint_target_for(pending, step, hotspots, views)
    }

    /// Required progress `(done, total)` for an all_required hotspots step.
    pub fn hotspot_progress(&self) -> Option<(usize, usize)> {
        let pending = self.state.pending_hotspots.as_ref()?;
        let scene = self.project.scene(&pending.scene)?;
        let step = scene.steps.get(pending.step)?;
        let Step::Hotspots { complete, .. } = step else {
            return None;
        };
        (*complete == HotspotComplete::AllRequired)
            .then(|| self.hotspot_progress_for(scene, step, pending.step))
    }

    /// Switch the current view of a pending multi-view hotspots step.
    pub fn switch_view(&mut self, view_id: &str) -> Result<(), StoryError> {
        let Some(pending) = self.state.pending_hotspots.clone() else {
            return Err(StoryError::NoPendingHotspots);
        };
        let scene = self
            .project
            .scene(&pending.scene)
            .ok_or_else(|| StoryError::UnknownScene {
                id: pending.scene.clone(),
            })?;
        let step = scene
            .steps
            .get(pending.step)
            .ok_or(StoryError::NoPendingHotspots)?;
        let Step::Hotspots { views, .. } = step else {
            return Err(StoryError::NoPendingHotspots);
        };
        let view =
            views
                .iter()
                .find(|v| v.id == view_id)
                .ok_or_else(|| StoryError::UnknownView {
                    id: view_id.to_string(),
                })?;
        self.state.pending_hotspots = Some(PendingHotspots {
            current_view: Some(view.id.clone()),
            ..pending
        });
        if let Some(bg) = &view.background {
            self.state.visual.background = Some(bg.clone());
        }
        if let Some(cam) = &view.camera {
            self.state.visual.camera = CameraState {
                zoom: cam.zoom,
                x: cam.x,
                y: cam.y,
            };
        }
        Ok(())
    }

    /// The editor's still of a zones moment shown «Как видит игрок»
    /// (#hmr64dus): step `index` of the current scene becomes the pending
    /// hotspots step, on its first view, as when play reaches it. The visual
    /// state stays as the still settled it. False when the step is not a
    /// hotspots step or none of its zones is visible.
    pub fn preview_pending_hotspots(&mut self, index: usize) -> bool {
        let Some(scene) = self.project.scene(&self.state.scene) else {
            return false;
        };
        let Some(step) = scene.steps.get(index) else {
            return false;
        };
        let Step::Hotspots { views, .. } = step else {
            return false;
        };
        let pending = PendingHotspots {
            scene: self.state.scene.clone(),
            step: index,
            step_id: Some(hotspot_step_id(scene, index, step)),
            current_view: views.first().map(|v| v.id.clone()),
        };
        if self.visible_hotspots(&pending).is_empty() {
            return false;
        }
        self.state.pending_hotspots = Some(pending);
        true
    }

    /// The editor's «Как видит игрок» preview: mark the hotspot at `index` (in
    /// the last emitted list) visited, as a click in the game would, without
    /// its effects or its `then`, so the preview stays on its step (#hmr64dus).
    ///
    /// Returns what the click did, so the editor can tell the artist what the
    /// game would do next (#zaukrwkt).
    pub fn preview_visit_hotspot(
        &mut self,
        index: usize,
    ) -> Result<PreviewHotspotVisit, StoryError> {
        let (key, _, step, pending) = self.chosen_hotspot(index)?;
        let scene = self
            .project
            .scene(&pending.scene)
            .ok_or_else(|| StoryError::UnknownScene {
                id: pending.scene.clone(),
            })?;
        self.state.visited_hotspots.insert(key.clone());
        let (step_complete, required_left) =
            self.hotspot_step_completion(scene, &step, pending.step);
        Ok(PreviewHotspotVisit {
            scene: key.scene,
            step: pending.step,
            view_id: key.view_id,
            hotspot_id: key.hotspot_id,
            step_complete,
            required_left,
        })
    }

    /// After a click on the pending step: whether the step is complete (as
    /// `choose_hotspot` decides for `continue`) and how many required hotspots
    /// are still unvisited, across all views.
    fn hotspot_step_completion(&self, scene: &Scene, step: &Step, index: usize) -> (bool, usize) {
        let Step::Hotspots { complete, .. } = step else {
            return (false, 0);
        };
        let (done, total) = self.hotspot_progress_for(scene, step, index);
        let step_complete = *complete == HotspotComplete::Manual || (total > 0 && done >= total);
        (step_complete, total.saturating_sub(done))
    }

    /// The hotspot at `index` in the last emitted list of the pending step: its
    /// visited key, its definition, the step and the pending step itself.
    fn chosen_hotspot(
        &self,
        index: usize,
    ) -> Result<(HotspotKey, crate::model::Hotspot, Step, PendingHotspots), StoryError> {
        if self.state.examine.is_some() {
            return Err(StoryError::NoPendingHotspots);
        }
        let Some(pending) = self.state.pending_hotspots.clone() else {
            return Err(StoryError::NoPendingHotspots);
        };
        let visible = self.visible_hotspots(&pending);
        let count = visible.len();
        let chosen = visible
            .get(index)
            .cloned()
            .ok_or(StoryError::InvalidHotspot { index, count })?;
        let scene = self
            .project
            .scene(&pending.scene)
            .ok_or_else(|| StoryError::UnknownScene {
                id: pending.scene.clone(),
            })?;
        let step = scene
            .steps
            .get(pending.step)
            .cloned()
            .ok_or(StoryError::NoPendingHotspots)?;
        if !matches!(step, Step::Hotspots { .. }) {
            return Err(StoryError::NoPendingHotspots);
        }
        let mut hotspot = None;
        for (view_id, h) in self.all_hotspot_entries(scene, &step, pending.step) {
            if view_id == chosen.view_id && h.id == chosen.id {
                hotspot = Some(h.clone());
                break;
            }
        }
        let hotspot = hotspot.ok_or(StoryError::NoPendingHotspots)?;
        let step_id = hotspot_step_id(scene, pending.step, &step);
        let key = HotspotKey {
            scene: pending.scene.clone(),
            step_id,
            view_id: chosen.view_id.clone(),
            hotspot_id: chosen.id.clone(),
        };
        Ok((key, hotspot, step, pending))
    }

    /// Answer a pending hotspots step with an index into the last emitted list.
    pub fn choose_hotspot(&mut self, index: usize) -> Result<(), StoryError> {
        let (key, hotspot, step, pending) = self.chosen_hotspot(index)?;
        let scene = self
            .project
            .scene(&pending.scene)
            .ok_or_else(|| StoryError::UnknownScene {
                id: pending.scene.clone(),
            })?;
        let Step::Hotspots { complete, .. } = &step else {
            return Err(StoryError::NoPendingHotspots);
        };
        self.state.visited_hotspots.insert(key.clone());
        for effect in &hotspot.effects {
            apply_effect(&mut self.state.variables, effect.clone());
        }
        let (step_complete, _) = self.hotspot_step_completion(scene, &step, pending.step);
        match hotspot
            .then
            .unwrap_or(HotspotThen::Continue(crate::model::ContinueWord::Continue))
        {
            HotspotThen::Goto { goto } => {
                let from = self.state.scene.clone();
                let resolved = self.scene_change_transition(None, &from, &goto);
                self.state.pending_hotspots = None;
                self.state.step = 0;
                if self.jump(goto.clone()) {
                    self.pending_scene_change = Some((from, goto, resolved));
                }
            }
            HotspotThen::Continue(_) => {
                if step_complete {
                    self.state.pending_hotspots = None;
                    self.state.step = pending.step + 1;
                    self.state.step_id = scene
                        .steps
                        .get(self.state.step)
                        .map(|s| s.id().to_string())
                        .filter(|id| !id.is_empty());
                }
            }
            HotspotThen::Examine { examine } => {
                let _ = examine;
                self.state.examine = Some(ExamineState {
                    scene: pending.scene.clone(),
                    view_id: key.view_id.clone(),
                    hotspot_step: pending.step,
                    hotspot_step_id: key.step_id.clone(),
                    hotspot_id: key.hotspot_id.clone(),
                    substep: 0,
                    pre_camera: self.state.visual.camera,
                    complete_after: *complete == HotspotComplete::AllRequired && step_complete,
                });
            }
        }
        Ok(())
    }

    /// Index of every answer the choice at `step` offers now (one past the
    /// last step is the choice the scene ends with).
    fn shown_answers<'c>(
        &self,
        step: usize,
        conditions: impl Iterator<Item = Option<&'c Condition>>,
    ) -> Vec<usize> {
        let all = self
            .all_answers_at
            .as_ref()
            .is_some_and(|(scene, at)| *scene == self.state.scene && *at == step);
        conditions
            .enumerate()
            .filter(|(_, condition)| all || self.answer_offered(*condition))
            .map(|(index, _)| index)
            .collect()
    }

    fn leaves_from(&self, step: usize) -> bool {
        self.leaves_at
            .as_ref()
            .is_some_and(|(scene, at)| *scene == self.state.scene && *at == step)
    }

    fn answer_offered(&self, condition: Option<&Condition>) -> bool {
        condition.is_none_or(|condition| evaluate_condition(&self.state.variables, condition))
    }

    fn pending_event(&self, pending: &PendingChoice) -> Event {
        let Some(scene) = self.project.scene(&pending.scene) else {
            return Event::End;
        };
        if let Some(step_index) = pending.step {
            let Some(Step::Choice { options, .. }) = scene.steps.get(step_index) else {
                return Event::End;
            };
            return Event::Choice {
                options: pending
                    .options
                    .iter()
                    .filter_map(|&index| options.get(index))
                    .map(|option| ChoiceView {
                        text: option.label.clone(),
                        target: match &option.then {
                            StepThen::Goto { goto } => goto.clone(),
                            StepThen::Continue(_) => pending.scene.clone(),
                        },
                    })
                    .collect(),
            };
        }
        let options = match &scene.exit {
            Exit::Choice { options } => options,
            _ => return Event::End,
        };
        Event::Choice {
            options: pending
                .options
                .iter()
                .filter_map(|&index| options.get(index))
                .map(|option| ChoiceView {
                    text: option.text.clone(),
                    target: option.target.clone(),
                })
                .collect(),
        }
    }

    /// Move to `target`, resetting the step. Returns false (and records why) if
    /// the scene is gone.
    fn jump(&mut self, target: String) -> bool {
        if self.project.scene(&target).is_none() {
            self.state.stuck = Some(target);
            self.state.finished = true;
            self.state.visual.current_line = None;
            return false;
        }
        self.left_scene_at = Some(self.running_step);
        self.state.scene = target;
        self.state.step = 0;
        self.state.visual.enter_scene();
        self.state.step_id = self
            .project
            .scene(&self.state.scene)
            .and_then(|scene| scene.steps.first())
            .map(|step| step.id().to_string())
            .filter(|id| !id.is_empty());
        true
    }

    /// Stop after exceeding the transition budget, recording the scene.
    fn end_stuck(&mut self) -> Event {
        self.state.stuck = Some(self.state.scene.clone());
        self.state.finished = true;
        self.state.visual.current_line = None;
        Event::End
    }

    fn push_backlog(&mut self, line: BacklogLine) {
        self.state.backlog.push(line);
        if self.state.backlog.len() > MAX_BACKLOG {
            let excess = self.state.backlog.len() - MAX_BACKLOG;
            self.state.backlog.drain(0..excess);
        }
    }
}

/// A line of a hotspot, not of the scene itself. Loading a save writes the path
/// of either kind.
fn is_nested(key: &LineKey) -> bool {
    !matches!(key.path, None | Some(StepPath::Top { .. }))
}

fn hotspot_step_id(scene: &Scene, index: usize, step: &Step) -> String {
    let id = step.id();
    if id.is_empty() {
        format!("{}#{}", scene.id, index)
    } else {
        id.to_string()
    }
}

fn hotspot_groups<'a>(
    views: &'a [crate::model::HotspotView],
    flat: &'a [crate::model::Hotspot],
) -> Vec<(Option<&'a str>, &'a [crate::model::Hotspot])> {
    if views.is_empty() {
        vec![(None, flat)]
    } else {
        views
            .iter()
            .map(|v| (Some(v.id.as_str()), v.hotspots.as_slice()))
            .collect()
    }
}

/// Resolve a line's speaker against the character library. A free-form name that
/// is not a character id is used as-is with no colour.
pub(crate) fn resolve_speaker(
    project: &Project,
    speaker: Option<&str>,
) -> (Option<String>, Option<String>) {
    match speaker {
        None => (None, None),
        Some(id) => match project.character(id) {
            Some(character) => (
                Some(character.display_name.clone()),
                character.name_color.clone(),
            ),
            None => (Some(id.to_string()), None),
        },
    }
}

/// Evaluate a structured condition against variable values. Missing variables
/// count as unequal; ordering only applies to two integers or two texts.
pub fn evaluate_condition(variables: &BTreeMap<String, Value>, condition: &Condition) -> bool {
    condition
        .all
        .iter()
        .all(|comparison| evaluate_comparison(variables, comparison))
}

fn evaluate_comparison(variables: &BTreeMap<String, Value>, comparison: &Comparison) -> bool {
    let current = variables.get(&comparison.variable);
    compare(current, comparison.op, &comparison.value)
}

fn compare(current: Option<&Value>, op: CompareOp, expected: &Value) -> bool {
    let Some(current) = current else {
        return matches!(op, CompareOp::Ne);
    };
    match op {
        CompareOp::Eq => current == expected,
        CompareOp::Ne => current != expected,
        CompareOp::Lt | CompareOp::Le | CompareOp::Gt | CompareOp::Ge => {
            match (current, expected) {
                (Value::Int(a), Value::Int(b)) => match op {
                    CompareOp::Lt => a < b,
                    CompareOp::Le => a <= b,
                    CompareOp::Gt => a > b,
                    CompareOp::Ge => a >= b,
                    _ => unreachable!(),
                },
                (Value::Text(a), Value::Text(b)) => match op {
                    CompareOp::Lt => a < b,
                    CompareOp::Le => a <= b,
                    CompareOp::Gt => a > b,
                    CompareOp::Ge => a >= b,
                    _ => unreachable!(),
                },
                _ => false,
            }
        }
    }
}

fn pick_branch(variables: &BTreeMap<String, Value>, cases: &[BranchCase]) -> Option<String> {
    cases
        .iter()
        .find(|case| evaluate_condition(variables, &case.condition))
        .map(|case| case.target.clone())
}

fn apply_effect(variables: &mut BTreeMap<String, Value>, effect: Effect) {
    match effect {
        Effect::Set { variable, value } => {
            variables.insert(variable, value);
        }
    }
}

/// Ensure the start scene and every link reachable from it exists, so `advance`
/// can rely on the reachable graph being intact. Scenes that cannot be reached
/// from `start` are not checked (an unfinished scene elsewhere must not block
/// "play from this scene").
fn validate_scene_graph(project: &Project, start: &str) -> Result<(), StoryError> {
    if project.scene(start).is_none() {
        return Err(StoryError::UnknownScene {
            id: start.to_string(),
        });
    }
    let mut visited = BTreeSet::new();
    let mut stack = vec![start.to_string()];
    while let Some(id) = stack.pop() {
        if !visited.insert(id.clone()) {
            continue;
        }
        let Some(scene) = project.scene(&id) else {
            continue;
        };
        let mut targets: Vec<&str> = scene
            .steps
            .iter()
            .flat_map(|step| match step {
                Step::Jump { to, .. } if !to.is_empty() => vec![to.as_str()],
                Step::Choice { options, .. } => options
                    .iter()
                    .filter_map(|option| match &option.then {
                        StepThen::Goto { goto } => Some(goto.as_str()),
                        StepThen::Continue(_) => None,
                    })
                    .collect(),
                _ => Vec::new(),
            })
            .collect();
        targets.extend(match &scene.exit {
            Exit::Goto { scene } => vec![scene.as_str()],
            Exit::Choice { options } => options.iter().map(|o| o.target.as_str()).collect(),
            Exit::Branch { cases, default } => cases
                .iter()
                .map(|c| c.target.as_str())
                .chain(std::iter::once(default.as_str()))
                .collect(),
            Exit::End => Vec::new(),
        });
        for target in targets {
            if project.scene(target).is_none() {
                return Err(StoryError::UnknownTarget {
                    scene: id.clone(),
                    target: target.to_string(),
                });
            }
            stack.push(target.to_string());
        }
    }
    Ok(())
}

/// A set of seen lines, for skip-read-text. Global and separate from save slots.
pub type SeenLines = BTreeSet<LineKey>;

#[cfg(test)]
mod tests {
    use super::*;

    fn vars(pairs: &[(&str, Value)]) -> BTreeMap<String, Value> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect()
    }

    fn comparison(variable: &str, op: CompareOp, value: Value) -> Condition {
        Condition {
            all: vec![Comparison {
                variable: variable.into(),
                op,
                value,
            }],
        }
    }

    #[test]
    fn compares_all_ops_on_ints() {
        let v = vars(&[("score", Value::Int(5))]);
        assert!(evaluate_condition(
            &v,
            &comparison("score", CompareOp::Eq, Value::Int(5))
        ));
        assert!(evaluate_condition(
            &v,
            &comparison("score", CompareOp::Ne, Value::Int(4))
        ));
        assert!(evaluate_condition(
            &v,
            &comparison("score", CompareOp::Lt, Value::Int(6))
        ));
        assert!(evaluate_condition(
            &v,
            &comparison("score", CompareOp::Le, Value::Int(5))
        ));
        assert!(evaluate_condition(
            &v,
            &comparison("score", CompareOp::Gt, Value::Int(4))
        ));
        assert!(evaluate_condition(
            &v,
            &comparison("score", CompareOp::Ge, Value::Int(5))
        ));
        assert!(!evaluate_condition(
            &v,
            &comparison("score", CompareOp::Lt, Value::Int(5))
        ));
    }

    #[test]
    fn compares_text_and_bool() {
        let v = vars(&[
            ("name", Value::Text("ann".into())),
            ("met", Value::Bool(true)),
        ]);
        assert!(evaluate_condition(
            &v,
            &comparison("name", CompareOp::Lt, Value::Text("bob".into()))
        ));
        assert!(evaluate_condition(
            &v,
            &comparison("met", CompareOp::Eq, Value::Bool(true))
        ));
        // Ordering is not defined for bools.
        assert!(!evaluate_condition(
            &v,
            &comparison("met", CompareOp::Ge, Value::Bool(false))
        ));
    }

    #[test]
    fn missing_variable_is_only_not_equal() {
        let v = BTreeMap::new();
        assert!(!evaluate_condition(
            &v,
            &comparison("x", CompareOp::Eq, Value::Bool(false))
        ));
        assert!(evaluate_condition(
            &v,
            &comparison("x", CompareOp::Ne, Value::Bool(false))
        ));
        assert!(!evaluate_condition(
            &v,
            &comparison("x", CompareOp::Lt, Value::Int(1))
        ));
    }

    #[test]
    fn empty_condition_is_true_and_all_must_hold() {
        let v = vars(&[("a", Value::Int(1)), ("b", Value::Int(2))]);
        assert!(evaluate_condition(&v, &Condition::default()));
        let both = Condition {
            all: vec![
                Comparison {
                    variable: "a".into(),
                    op: CompareOp::Eq,
                    value: Value::Int(1),
                },
                Comparison {
                    variable: "b".into(),
                    op: CompareOp::Eq,
                    value: Value::Int(2),
                },
            ],
        };
        assert!(evaluate_condition(&v, &both));
        let one_false = Condition {
            all: vec![
                Comparison {
                    variable: "a".into(),
                    op: CompareOp::Eq,
                    value: Value::Int(1),
                },
                Comparison {
                    variable: "b".into(),
                    op: CompareOp::Eq,
                    value: Value::Int(3),
                },
            ],
        };
        assert!(!evaluate_condition(&v, &one_false));
    }

    #[test]
    fn show_moves_to_top_and_hide_removes() {
        let mut visual = VisualState::default();
        let sprite = |expression: &str| SpriteState {
            expression: expression.into(),
            position: Position::Free { x: 0.5 },
            scale: 1.0,
            asset: None,
        };
        visual.show_sprite("anna", sprite("neutral"));
        visual.show_sprite("mira", sprite("neutral"));
        visual.show_sprite("anna", sprite("smile"));

        let ids: Vec<&str> = visual
            .sprites_in_draw_order()
            .iter()
            .map(|(id, _)| *id)
            .collect();
        assert_eq!(ids, ["mira", "anna"], "re-shown sprite goes on top");
        assert_eq!(visual.sprites_in_draw_order()[1].1.expression, "smile");

        // A state without order info (an old save) falls back to id order.
        visual.sprite_order.clear();
        let ids: Vec<&str> = visual
            .sprites_in_draw_order()
            .iter()
            .map(|(id, _)| *id)
            .collect();
        assert_eq!(ids, ["anna", "mira"]);

        visual.hide_sprite("mira");
        let ids: Vec<&str> = visual
            .sprites_in_draw_order()
            .iter()
            .map(|(id, _)| *id)
            .collect();
        assert_eq!(ids, ["anna"]);
    }

    #[test]
    fn sprite_mutations_keep_map_and_draw_order_consistent() {
        let sprite = |expression: &str, x: f64| SpriteState {
            expression: expression.into(),
            position: Position::Free { x },
            scale: 1.0,
            asset: None,
        };
        let ids = |visual: &VisualState| -> Vec<String> {
            visual
                .sprites_in_draw_order()
                .into_iter()
                .map(|(id, _)| id.to_string())
                .collect()
        };
        let assert_consistent = |visual: &VisualState| {
            assert_eq!(visual.sprite_order.len(), visual.sprites.len());
            let mut seen = BTreeSet::new();
            for id in &visual.sprite_order {
                assert!(visual.sprites.contains_key(id), "order has ghost `{id}`");
                assert!(seen.insert(id.clone()), "duplicate `{id}` in order");
            }
            let draw_ids: Vec<&str> = visual
                .sprites_in_draw_order()
                .into_iter()
                .map(|(id, _)| id)
                .collect();
            let order_ids: Vec<&str> = visual.sprite_order.iter().map(String::as_str).collect();
            assert_eq!(draw_ids, order_ids);
        };

        // Hide then show keeps a single entry and no duplicate order id.
        let mut visual = VisualState::default();
        visual.show_sprite("anna", sprite("neutral", 0.5));
        visual.hide_sprite("anna");
        visual.hide_sprite("anna");
        visual.show_sprite("anna", sprite("smile", 0.6));
        assert_eq!(visual.sprite_count(), 1);
        assert_eq!(ids(&visual), ["anna"]);
        assert_eq!(visual.sprite("anna").unwrap().expression, "smile");
        assert!(visual.has_sprite("anna"));
        assert_consistent(&visual);

        // Replace keeps the z-position (anna stays below mira).
        visual.show_sprite("mira", sprite("neutral", 0.8));
        assert!(visual.replace_sprite("anna", sprite("happy", 0.5)));
        assert_eq!(ids(&visual), ["anna", "mira"]);
        assert_eq!(visual.sprite("anna").unwrap().expression, "happy");
        assert!(!visual.replace_sprite("ghost", sprite("neutral", 0.1)));
        assert_eq!(visual.sprite_count(), 2);
        assert_consistent(&visual);

        // Move, expression/position updates and clear stay consistent.
        assert!(visual.move_sprite_to("anna", usize::MAX));
        assert_eq!(ids(&visual), ["mira", "anna"]);
        assert!(visual.move_sprite_to("mira", 0));
        assert_eq!(ids(&visual), ["mira", "anna"]);
        assert!(!visual.move_sprite_to("ghost", 0));
        assert!(visual.set_sprite_expression("anna", "sad", Some("assets/anna_sad.png".into())));
        assert!(visual.set_sprite_position("anna", Position::Free { x: 0.25 }));
        let anna = visual.sprite("anna").unwrap();
        assert_eq!(anna.expression, "sad");
        assert_eq!(anna.asset.as_deref(), Some("assets/anna_sad.png"));
        assert_eq!(anna.position, Position::Free { x: 0.25 });
        assert_eq!(ids(&visual), ["mira", "anna"]);
        assert_consistent(&visual);
        visual.clear_sprites();
        assert_eq!(visual.sprite_count(), 0);
        assert!(ids(&visual).is_empty());
        assert_consistent(&visual);
    }

    #[test]
    fn line_key_displays_and_orders() {
        let a = LineKey::new("scene", 1);
        let b = LineKey::new("scene", 2);
        assert_eq!(a.to_string(), "scene#1");
        assert!(a < b);
        let mut seen = SeenLines::new();
        seen.insert(a.clone());
        assert!(seen.contains(&a));
    }

    fn demo_project() -> Project {
        crate::files::from_files([
            (
                "project.json",
                include_str!("../../examples/demo/project.json"),
            ),
            (
                "characters/anna.json",
                include_str!("../../examples/demo/characters/anna.json"),
            ),
            (
                "characters/mira.json",
                include_str!("../../examples/demo/characters/mira.json"),
            ),
            (
                "scenes/rooftop.json",
                include_str!("../../examples/demo/scenes/rooftop.json"),
            ),
            (
                "scenes/talk.json",
                include_str!("../../examples/demo/scenes/talk.json"),
            ),
            (
                "scenes/hallway.json",
                include_str!("../../examples/demo/scenes/hallway.json"),
            ),
        ])
        .expect("demo project")
    }

    /// QA F2 (#nxnj7eyy): "Play from here" at Rooftop's moment 2 opened on a
    /// black stage. Started just before a step, the story stands on the
    /// stage the still of the moment before shows, then runs that step.
    #[test]
    fn play_starts_on_the_stage_the_still_shows_including_the_lead_in() {
        let project = demo_project();
        // Talking with Anna opens on Rooftop's stage (its still says so).
        let still = visual_state_from(
            &project,
            "talk",
            2,
            carried_visual(&project, &["rooftop"]).unwrap().as_ref(),
        )
        .unwrap();
        assert_eq!(
            still.visual.background.as_deref(),
            Some("assets/images/bg_rooftop.png")
        );
        // Moment 1 (the scene's start) and a later step stand on that stage.
        let start = play_start_state(&project, "talk", 0, &["rooftop"]).unwrap();
        assert_eq!(start.step, 0);
        assert_eq!(start.visual.background, still.visual.background);
        let later = play_start_state(&project, "talk", 2, &["rooftop"]).unwrap();
        assert_eq!(later.visual.background, still.visual.background);
        let ids = |visual: &VisualState| {
            visual
                .sprites_in_draw_order()
                .into_iter()
                .map(|(id, _)| id.to_string())
                .collect::<Vec<_>>()
        };
        assert_eq!(ids(&later.visual), ids(&still.visual));
        // Without a lead-in nothing changes: the same as before.
        assert_eq!(
            play_start_state(&project, "rooftop", 4, &[]).unwrap(),
            story_state_before(&project, "rooftop", 4, None).unwrap()
        );
        assert_eq!(
            play_start_state(&project, "talk", 0, &[])
                .unwrap()
                .visual
                .background,
            None
        );
        assert!(play_start_state(&project, "talk", 0, &["nowhere"]).is_err());
    }

    #[test]
    fn a_story_started_mid_scene_stands_on_the_stage_the_earlier_steps_built() {
        let project = demo_project();
        let at = project
            .scene("rooftop")
            .unwrap()
            .steps
            .iter()
            .position(|step| step.id() == "s5")
            .unwrap();
        let state = story_state_before(&project, "rooftop", at, None).unwrap();
        let still = visual_state_at(&project, "rooftop", at).unwrap();
        assert_eq!(state.step, at);
        assert_eq!(state.step_id.as_deref(), Some("s5"));
        assert_eq!(
            state.visual.background.as_deref(),
            Some("assets/images/bg_rooftop.png")
        );
        assert_eq!(state.visual.background, still.visual.background);
        assert_eq!(
            state.visual.sprites_in_draw_order(),
            still.visual.sprites_in_draw_order()
        );
        assert!(
            state.visual.sprite("anna").is_some(),
            "Anna is on the stage"
        );
        assert_eq!(
            state
                .visual
                .music
                .as_ref()
                .map(|music| music.asset.as_str()),
            Some("assets/audio/theme.ogg")
        );
        assert!(state.pending.is_none() && !state.finished);

        // Running it shows the moment's own line on that stage.
        let mut story = Story::from_state(&project, state).unwrap();
        assert!(matches!(story.advance(), Event::Line { .. }));
        assert_eq!(story.state().visual.background, still.visual.background);

        // At the first step: the clean stage, as before.
        let first = story_state_before(&project, "rooftop", 0, None).unwrap();
        assert_eq!(first.step, 0);
        assert!(first.visual.background.is_none());
        // Past the end of an unknown scene: a plain error.
        assert!(story_state_before(&project, "nope", 1, None).is_err());
    }
}

/// State of the stage at a given step (for the editor's still preview).
#[derive(Clone, Debug, PartialEq)]
pub struct StateAt {
    pub scene: String,
    pub step: usize,
    pub visual: VisualState,
    pub line: Option<BacklogLine>,
    pub choice: Option<Vec<ChoiceView>>,
    /// Index of every shown choice in the step's `options` (options hidden by
    /// a condition are skipped in `choice`).
    pub choice_options: Vec<usize>,
    /// The answers among `choice_options` that their condition hides from the
    /// player here. Only [`editing_state_from`] shows such answers; empty
    /// otherwise.
    pub hidden_options: Vec<usize>,
    /// Assumptions made while replaying conditional steps (first visible path).
    pub assumed: Vec<String>,
    pub finished: bool,
}

/// Replay a scene from its start to `step_index` with default variables and
/// return what the player sees there. Pure: no I/O, no timers, no audio.
///
/// The first replay takes the first visible answer at every earlier choice,
/// as before. When that path never shows the selected step (it leaves the
/// scene, ends, or stops at another choice), the selected step still wins: a
/// second replay stays in the scene, so a selected choice shows its own
/// answers. Every assumption is listed in `assumed`.
pub fn visual_state_at(
    project: &Project,
    scene_id: &str,
    step_index: usize,
) -> Result<StateAt, StoryError> {
    visual_state_from(project, scene_id, step_index, None)
}

/// [`visual_state_at`] for a scene that opens on `start`: the stage as the
/// scene leading into it left it (see [`carried_visual`]). `None` opens on a
/// clean stage, as the start scene does.
pub fn visual_state_from(
    project: &Project,
    scene_id: &str,
    step_index: usize,
    start: Option<&VisualState>,
) -> Result<StateAt, StoryError> {
    state_from(project, scene_id, step_index, start, false)
}

/// [`visual_state_from`] for the editor's stage: a choice at `step_index`
/// offers all its answers, each in its own place, and `hidden_options` lists
/// those the player would not see there. The game never uses it.
pub fn editing_state_from(
    project: &Project,
    scene_id: &str,
    step_index: usize,
    start: Option<&VisualState>,
) -> Result<StateAt, StoryError> {
    state_from(project, scene_id, step_index, start, true)
}

fn state_from(
    project: &Project,
    scene_id: &str,
    step_index: usize,
    start: Option<&VisualState>,
    all_answers: bool,
) -> Result<StateAt, StoryError> {
    if let Some(scene) = project.scene(scene_id) {
        if scene
            .steps
            .get(step_index)
            .is_some_and(hotspots_step_is_empty)
        {
            return empty_hotspots_state(project, scene, step_index, start);
        }
    }
    let (first, first_choice) = replay_to(
        project,
        scene_id,
        step_index,
        start,
        false,
        all_answers,
        false,
    )?;
    if reaches_step(project, scene_id, step_index, &first, first_choice) {
        return Ok(first);
    }
    let (mut stayed, stayed_choice) = replay_to(
        project,
        scene_id,
        step_index,
        start,
        true,
        all_answers,
        false,
    )?;
    let jumps_before = project.scene(scene_id).is_some_and(|scene| {
        scene
            .steps
            .iter()
            .take(step_index)
            .any(|step| matches!(step, Step::Jump { .. }))
    });
    if jumps_before {
        stayed.assumed.insert(
            0,
            "stayed in this scene: no jump before the selected step was taken".into(),
        );
    }
    Ok(
        if reaches_step(project, scene_id, step_index, &stayed, stayed_choice) {
            stayed
        } else {
            first
        },
    )
}

/// A hotspots step with no zone to show: the story consumes it as a silent
/// step, but the editor's preview still stops at it and shows its scene.
fn hotspots_step_is_empty(step: &Step) -> bool {
    let Step::Hotspots {
        hotspots, views, ..
    } = step
    else {
        return false;
    };
    if views.is_empty() {
        hotspots.is_empty()
    } else {
        views.iter().all(|view| view.hotspots.is_empty())
    }
}

fn empty_hotspots_state(
    project: &Project,
    scene: &crate::model::Scene,
    step_index: usize,
    start: Option<&VisualState>,
) -> Result<StateAt, StoryError> {
    let mut at = if step_index == 0 {
        let story = Story::start_at(project, &scene.id)?;
        StateAt {
            scene: scene.id.clone(),
            step: 0,
            visual: start.cloned().unwrap_or_else(|| story.state.visual.clone()),
            line: None,
            choice: None,
            choice_options: Vec::new(),
            hidden_options: Vec::new(),
            assumed: Vec::new(),
            finished: false,
        }
    } else {
        let mut at = visual_state_from(project, &scene.id, step_index - 1, start)?;
        at.step = step_index;
        at.line = None;
        at.choice = None;
        at.choice_options.clear();
        at.hidden_options.clear();
        at.finished = false;
        at
    };
    at.visual.current_line = None;
    if let Some(Step::Hotspots { views, .. }) = scene.steps.get(step_index) {
        if let Some(view) = views.first() {
            if let Some(background) = &view.background {
                at.visual.background = Some(background.clone());
            }
            if let Some(camera) = &view.camera {
                at.visual.camera = CameraState {
                    zoom: camera.zoom,
                    x: camera.x,
                    y: camera.y,
                };
            }
        }
    }
    Ok(at)
}

/// One scene of a lead-in chain and where the story leaves it. Written as
/// `scene` (at its end), `scene:step` (from that jump, choice or zones step)
/// or `scene:step:view` (from a zone in that view). Ids never hold a `:`.
/// A step the scene no longer has means its end.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LeadIn<'a> {
    pub scene: &'a str,
    pub step: Option<&'a str>,
    pub view: Option<&'a str>,
}

impl<'a> LeadIn<'a> {
    pub fn parse(entry: &'a str) -> Self {
        let mut parts = entry.splitn(3, ':');
        LeadIn {
            scene: parts.next().unwrap_or_default(),
            step: parts.next().filter(|id| !id.is_empty()),
            view: parts.next().filter(|id| !id.is_empty()),
        }
    }
}

/// The stage as the story leaves a scene at `lead`, which opened on `start`:
/// what stands there when the jump runs, the answer is picked, the zone is
/// clicked or the scene ends. The answers' conditions do not matter: this path
/// is the one taken.
pub fn leaving_visual(
    project: &Project,
    lead: LeadIn,
    start: Option<&VisualState>,
) -> Result<VisualState, StoryError> {
    let scene = project
        .scene(lead.scene)
        .ok_or_else(|| StoryError::UnknownScene {
            id: lead.scene.to_string(),
        })?;
    let left_from = lead
        .step
        .and_then(|id| scene.steps.iter().position(|step| step.id() == id));
    let Some(index) = left_from else {
        return scene_end_visual(project, scene, start);
    };
    let (mut at, _) = replay_to(project, lead.scene, index, start, false, true, true)?;
    if at.scene != lead.scene || at.finished {
        // An earlier jump or answer left first: stay in the scene up to here.
        at = replay_to(project, lead.scene, index, start, true, true, true)?.0;
    }
    let mut visual = at.visual;
    if let Step::Hotspots { views, .. } = &scene.steps[index] {
        let view = lead
            .view
            .and_then(|id| views.iter().find(|view| view.id == id));
        if let Some(background) = view.and_then(|view| view.background.as_ref()) {
            visual.background = Some(background.clone());
        }
    }
    Ok(visual)
}

/// The stage at the end of `scene`. The first answer or zone may leave the
/// scene before its end; the end is then reached by staying in it, as the
/// stills of its last steps do.
fn scene_end_visual(
    project: &Project,
    scene: &crate::model::Scene,
    start: Option<&VisualState>,
) -> Result<VisualState, StoryError> {
    let stay = match scene.steps.len().checked_sub(1) {
        Some(last) => {
            let (at, choice) = replay_to(project, &scene.id, last, start, false, false, false)?;
            !reaches_step(project, &scene.id, last, &at, choice)
        }
        None => false,
    };
    let (end, _) = replay_to(
        project,
        &scene.id,
        scene.steps.len(),
        start,
        stay,
        false,
        false,
    )?;
    Ok(end.visual)
}

/// The stage a scene opens on when `chain` leads into it, oldest scene first:
/// each scene is replayed to its end (the same path [`visual_state_at`] takes
/// for the scene's end) on the stage the one before it left, and a scene
/// change then resets what a jump resets (camera, effects, inserts, the line).
/// An empty chain is the clean stage of the start scene (`None`).
///
/// An entry may also say where the story leaves the scene (see [`LeadIn`]): a
/// jump, an answer or a zone in the middle carries the stage of that step, not
/// of the scene's end (#wwv3udgy).
pub fn carried_visual(
    project: &Project,
    chain: &[&str],
) -> Result<Option<VisualState>, StoryError> {
    let mut carried: Option<VisualState> = None;
    for entry in chain {
        let mut visual = leaving_visual(project, LeadIn::parse(entry), carried.as_ref())?;
        visual.enter_scene();
        visual.current_line = None;
        carried = Some(visual);
    }
    Ok(carried)
}

/// Whether step `step_index` of `scene_id` shows another background or other
/// characters after one of `chains` than after the first: then a still of one
/// way in says it is only one of them (#wwv3udgy).
pub fn lead_ins_differ(
    project: &Project,
    scene_id: &str,
    step_index: usize,
    chains: &[Vec<&str>],
) -> Result<bool, StoryError> {
    let mut first: Option<VisualState> = None;
    for chain in chains {
        let start = carried_visual(project, chain)?;
        let at = editing_state_from(project, scene_id, step_index, start.as_ref())?.visual;
        match &first {
            Some(first) => {
                if first.background != at.background
                    || first.sprites_in_draw_order() != at.sprites_in_draw_order()
                {
                    return Ok(true);
                }
            }
            None => first = Some(at),
        }
    }
    Ok(false)
}

/// The story standing just before step `step_index` of `scene_id`, ready to
/// run it: the stage the earlier steps built (the same replay as
/// [`visual_state_from`], so it matches the still of the moment before) and
/// the last line in the backlog. "Play from here" and the editor's scrub both
/// start here, so neither opens on a stage the still does not show.
/// `start` is the stage the scene opens on (`None`: a clean stage). Variables
/// keep their defaults, as in the still.
pub fn story_state_before(
    project: &Project,
    scene_id: &str,
    step_index: usize,
    start: Option<&VisualState>,
) -> Result<StoryState, StoryError> {
    let scene = project
        .scene(scene_id)
        .ok_or_else(|| StoryError::UnknownScene {
            id: scene_id.to_string(),
        })?;
    let mut state = Story::start_at(project, scene_id)?.state.clone();
    if let Some(start) = start {
        state.visual = start.clone();
    }
    if step_index == 0 {
        return Ok(state);
    }
    let before = visual_state_from(project, scene_id, step_index - 1, start)?;
    state.step = step_index.min(scene.steps.len());
    state.step_id = scene
        .steps
        .get(state.step)
        .map(|step| step.id().to_string())
        .filter(|id| !id.is_empty());
    state.visual = before.visual;
    state.backlog = before.line.into_iter().collect();
    state.pending = None;
    state.finished = false;
    Ok(state)
}

/// The story "Play from here" and the editor's scrub start from: the stage
/// the scenes leading in left ([`carried_visual`] of `lead_in`, the same chain
/// and function the still uses), then the steps before `step_index`
/// ([`story_state_before`]). An empty chain is a clean stage, as before
/// (#f7na4bzp).
pub fn play_start_state(
    project: &Project,
    scene_id: &str,
    step_index: usize,
    lead_in: &[&str],
) -> Result<StoryState, StoryError> {
    let start = carried_visual(project, lead_in)?;
    story_state_before(project, scene_id, step_index, start.as_ref())
}

/// Whether a replay shows the selected step: it is still in the scene and, at
/// a step that waits (a line, a choice, active zones, the end choice), it is
/// that step that waits. `choice_step` is the step of the shown choice
/// (`None` for the scene's end choice or no choice).
pub fn reaches_step(
    project: &Project,
    scene_id: &str,
    step_index: usize,
    at: &StateAt,
    choice_step: Option<usize>,
) -> bool {
    let Some(scene) = project.scene(scene_id) else {
        return false;
    };
    if at.scene != scene_id {
        return false;
    }
    match scene.steps.get(step_index) {
        Some(Step::Choice { options, .. }) => {
            (at.choice.is_some() && choice_step == Some(step_index)) || options.is_empty()
        }
        Some(Step::Line { .. }) => at.line.is_some() && !at.finished,
        Some(Step::Hotspots { .. }) => !at.finished && at.choice.is_none(),
        Some(_) => !at.finished || step_index + 1 >= scene.steps.len(),
        None => match scene.exit {
            Exit::Choice { .. } => at.choice.is_some() && choice_step.is_none(),
            _ => true,
        },
    }
}

/// Which answers of the pending choice their condition hides right now.
fn hidden_answers(story: &Story) -> Vec<usize> {
    let Some(pending) = story.state.pending.as_ref() else {
        return Vec::new();
    };
    let Some(scene) = story.project.scene(&pending.scene) else {
        return Vec::new();
    };
    let conditions: Vec<Option<&Condition>> = match pending.step {
        Some(step) => match scene.steps.get(step) {
            Some(Step::Choice { options, .. }) => {
                options.iter().map(|o| o.condition.as_ref()).collect()
            }
            _ => Vec::new(),
        },
        None => match &scene.exit {
            Exit::Choice { options } => options.iter().map(|o| o.condition.as_ref()).collect(),
            _ => Vec::new(),
        },
    };
    pending
        .options
        .iter()
        .copied()
        .filter(|&index| {
            conditions
                .get(index)
                .is_some_and(|condition| !story.answer_offered(*condition))
        })
        .collect()
}

/// `stay`: the second replay, which keeps to the scene up to the selected
/// step (no earlier jump fires, choices and zones that leave are passed over).
/// `all_answers`: see [`editing_state_from`]. `leaves`: the scene is left by
/// the selected step (`Story::leaves_at`).
fn replay_to(
    project: &Project,
    scene_id: &str,
    step_index: usize,
    start: Option<&VisualState>,
    stay: bool,
    all_answers: bool,
    leaves: bool,
) -> Result<(StateAt, Option<usize>), StoryError> {
    let mut story = Story::start_at(project, scene_id)?;
    if let Some(start) = start {
        story.state.visual = start.clone();
    }
    story.stops_at_own_jump = Some(step_index);
    if stay {
        story.held_jumps = Some((scene_id.to_string(), step_index));
    }
    if leaves {
        story.leaves_at = Some((scene_id.to_string(), step_index));
    }
    if all_answers {
        story.all_answers_at = Some((scene_id.to_string(), step_index));
    }
    let steps = project
        .scene(scene_id)
        .map(|scene| scene.steps.as_slice())
        .unwrap_or(&[]);
    let mut assumed = Vec::new();
    let mut guard = 0usize;
    let shown_options = |story: &Story| {
        story
            .state
            .pending
            .as_ref()
            .map(|pending| pending.options.clone())
            .unwrap_or_default()
    };
    while !story.state.finished && story.state.scene == scene_id && story.state.step <= step_index {
        guard += 1;
        if guard > MAX_TRANSITIONS_PER_ADVANCE {
            assumed.push("stopped after too many transitions".into());
            break;
        }
        let event = story.advance();
        // Silent steps (set, and others that do not stop the player) are
        // consumed inside one advance, so `before` can be earlier than the
        // step that actually produced the event.
        let event_step = match &event {
            // A step choice stores its own index; the scene's exit choice has
            // no step and sits at the end of the step list.
            Event::Choice { .. } => story
                .state
                .pending
                .as_ref()
                .map(|pending| pending.step.unwrap_or(story.state.step))
                .unwrap_or_else(|| story.state.step.saturating_sub(1)),
            _ => story.state.step.saturating_sub(1),
        };
        match event {
            Event::Choice { options } if event_step == step_index => {
                return Ok((
                    StateAt {
                        scene: story.state.scene.clone(),
                        step: step_index,
                        visual: story.state.visual.clone(),
                        line: story.state.visual.current_line.clone(),
                        choice: Some(options),
                        choice_options: shown_options(&story),
                        hidden_options: if all_answers {
                            hidden_answers(&story)
                        } else {
                            Vec::new()
                        },
                        assumed,
                        finished: false,
                    },
                    Some(step_index),
                ));
            }
            Event::Choice { .. } if stay => {
                // The first answer that goes on in this scene; with none, the
                // choice is passed over.
                let stays = story.state.pending.as_ref().and_then(|pending| {
                    let Some(Step::Choice { options, .. }) = steps.get(pending.step?) else {
                        return None;
                    };
                    pending.options.iter().position(|&original| {
                        matches!(
                            options.get(original).map(|option| &option.then),
                            Some(StepThen::Continue(_))
                        )
                    })
                });
                match stays {
                    Some(visible) => {
                        assumed.push(format!(
                            "step {event_step}: took answer {} to stay in this scene",
                            visible + 1
                        ));
                        let _ = story.choose(visible);
                    }
                    None => {
                        assumed.push(format!(
                            "step {event_step}: passed over the choice to stay in this scene"
                        ));
                        story.state.pending = None;
                        story.state.step = event_step + 1;
                    }
                }
            }
            Event::Choice { .. } => {
                assumed.push(format!(
                    "step {event_step}: took the first visible choice option"
                ));
                let _ = story.choose(0);
            }
            Event::Hotspots { .. } if event_step == step_index => {
                return Ok((
                    StateAt {
                        scene: story.state.scene.clone(),
                        step: step_index,
                        visual: story.state.visual.clone(),
                        line: None,
                        choice: None,
                        choice_options: Vec::new(),
                        hidden_options: Vec::new(),
                        assumed,
                        finished: false,
                    },
                    None,
                ));
            }
            Event::Hotspots { .. } if stay => {
                assumed.push(format!(
                    "step {event_step}: passed over the active zones to stay in this scene"
                ));
                story.state.pending_hotspots = None;
                story.state.step = event_step + 1;
            }
            Event::Hotspots { .. } => {
                assumed.push(format!("step {event_step}: took the first visible hotspot"));
                let _ = story.choose_hotspot(0);
            }
            Event::Line { .. } if event_step == step_index => {
                return Ok((
                    StateAt {
                        scene: story.state.scene.clone(),
                        step: step_index,
                        visual: story.state.visual.clone(),
                        line: story.state.visual.current_line.clone(),
                        choice: None,
                        choice_options: Vec::new(),
                        hidden_options: Vec::new(),
                        assumed,
                        finished: false,
                    },
                    None,
                ));
            }
            Event::End => break,
            _ => {}
        }
        if story.state.scene != scene_id {
            // `event_step` counts in the scene the story is in now: name the
            // step it left this scene from.
            let left_at = story.left_scene_at.unwrap_or(event_step);
            assumed.push(format!(
                "step {left_at} jumped to scene \"{}\"",
                story.state.scene
            ));
            break;
        }
    }
    let choice = story.state.pending.as_ref().map(|pending| {
        let scene = story.project.scene(&story.state.scene);
        pending
            .options
            .iter()
            .filter_map(|&index| {
                let step = scene?.steps.get(pending.step?)?;
                let Step::Choice { options, .. } = step else {
                    return None;
                };
                let option = options.get(index)?;
                Some(ChoiceView {
                    text: option.label.clone(),
                    target: match &option.then {
                        StepThen::Goto { goto } => goto.clone(),
                        StepThen::Continue(_) => story.state.scene.clone(),
                    },
                })
            })
            .collect::<Vec<_>>()
    });
    let choice_step = story
        .state
        .pending
        .as_ref()
        .and_then(|pending| pending.step);
    Ok((
        StateAt {
            scene: story.state.scene.clone(),
            step: step_index,
            visual: story.state.visual.clone(),
            line: story.state.visual.current_line.clone(),
            choice_options: choice
                .as_ref()
                .map(|_| shown_options(&story))
                .unwrap_or_default(),
            hidden_options: Vec::new(),
            choice,
            assumed,
            finished: story.state.finished,
        },
        choice_step,
    ))
}
