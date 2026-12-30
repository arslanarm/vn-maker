//! On-disk project format v1.
//!
//! The format is documented in the wiki page `spec/project-format`. This module
//! only defines the data: no reading, writing, validation or runtime here.
//!
//! One JSON document per entity (`project.json`, `characters/<id>.json`,
//! `scenes/<id>.json`), pretty-printed with a stable key order. Maps that can
//! grow (expressions) use [`BTreeMap`] so the output is deterministic.

use std::collections::BTreeMap;

use serde::de::{self, Deserializer};
use serde::{Deserialize, Serialize};

/// Current on-disk format version. Bump it when `project.json` changes shape
/// and add a migration step in [`crate::migrate`].
pub const FORMAT_VERSION: u32 = 11;

/// A complete project: metadata plus characters and scenes keyed by id.
///
/// The wire form is deserialised through [`ProjectWire`] so map keys must be
/// slugs that equal the entity's own `id`; otherwise `to_files` would write
/// paths outside `characters/`/`scenes/` or entities that cannot be loaded.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Project {
    /// Contents of `project.json`.
    pub meta: ProjectMeta,
    /// `characters/<id>.json`, keyed by id.
    pub characters: BTreeMap<String, Character>,
    /// `scenes/<id>.json`, keyed by id.
    pub scenes: BTreeMap<String, Scene>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProjectWire {
    meta: ProjectMeta,
    characters: BTreeMap<String, Character>,
    scenes: BTreeMap<String, Scene>,
}

impl<'de> Deserialize<'de> for Project {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> std::result::Result<Self, D::Error> {
        let wire = ProjectWire::deserialize(deserializer)?;
        for (key, character) in &wire.characters {
            check_entity_key::<D::Error>("character", key, &character.id)?;
        }
        for (key, scene) in &wire.scenes {
            check_entity_key::<D::Error>("scene", key, &scene.id)?;
        }
        Ok(Project {
            meta: wire.meta,
            characters: wire.characters,
            scenes: wire.scenes,
        })
    }
}

/// A map key is both the file name and the id; reject anything else up front.
fn check_entity_key<D: de::Error>(kind: &str, key: &str, id: &str) -> std::result::Result<(), D> {
    if !is_valid_id(key) {
        return Err(D::custom(format!(
            "invalid {kind} key `{key}`: expected a slug ([a-z0-9_]+)"
        )));
    }
    if key != id {
        return Err(D::custom(format!(
            "invalid {kind} key `{key}`: does not match its id `{id}`"
        )));
    }
    Ok(())
}

impl Project {
    /// Character with this id, if any.
    pub fn character(&self, id: &str) -> Option<&Character> {
        self.characters.get(id)
    }

    /// Whether a step keeps a character's layer (`keep_layer`): only then the
    /// player has to know the mark (`sprite_layer_version`).
    pub fn keeps_layers(&self) -> bool {
        self.scenes.values().any(|scene| {
            scene.steps.iter().any(|step| {
                matches!(
                    step,
                    Step::Show {
                        keep_layer: true,
                        ..
                    }
                )
            })
        })
    }

    /// Scene with this id, if any.
    pub fn scene(&self, id: &str) -> Option<&Scene> {
        self.scenes.get(id)
    }
}

/// `project.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct ProjectMeta {
    /// On-disk format version; see [`FORMAT_VERSION`].
    pub format_version: u32,
    pub title: String,
    /// Stable id for saves/keys, `[a-z0-9_]+`. Optional: old projects lack it
    /// (the player falls back to a title-derived id). Unlike the title, this
    /// must not change when the game is renamed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub game_id: Option<String>,
    /// Id of the scene the game starts in.
    pub start_scene: String,
    /// Story variables, in declaration order.
    #[serde(default)]
    pub variables: Vec<Variable>,
    /// Optional editor/player UI hints. Open-ended so new keys do not need a
    /// format bump; values round-trip untouched.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(type = "Record<string, unknown>"))]
    pub ui: Option<BTreeMap<String, serde_json::Value>>,
    /// Who made each asset file and under which licence (format v10),
    /// keyed by the project-relative asset path (`assets/images/bg.png`).
    /// Editor-only: the player never reads it. The writer drops entries with
    /// no data and omits the map when it is empty.
    #[serde(
        default,
        skip_serializing_if = "asset_credits_are_empty",
        serialize_with = "serialize_asset_credits"
    )]
    #[cfg_attr(
        feature = "ts",
        ts(optional, as = "Option<BTreeMap<String, AssetCredit>>")
    )]
    pub assets: BTreeMap<String, AssetCredit>,
}

/// Licence of one asset file, as picked in the editor's Library.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum Licence {
    /// CC0: no credit required.
    Cc0,
    /// CC BY 4.0: the author must be credited.
    CcBy,
    /// CC BY-SA 4.0: the author must be credited; share-alike.
    CcBySa,
    /// SIL Open Font License 1.1 (fonts only).
    Ofl,
    /// The artist's own work: not listed in the credits file.
    Own,
    /// Any other terms, described in `licence_text`.
    Other,
}

/// `project.json` `assets.<path>`: author, source and licence of one file.
/// Every field is optional; empty strings are omitted by the writer.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct AssetCredit {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub licence: Option<Licence>,
    /// Who made the file (needed for CC BY and CC BY-SA).
    #[serde(default, skip_serializing_if = "is_blank")]
    pub author: Option<String>,
    /// Where it came from: a URL or plain text.
    #[serde(default, skip_serializing_if = "is_blank")]
    pub source: Option<String>,
    /// The terms in the artist's words, for `licence: "other"`.
    #[serde(default, skip_serializing_if = "is_blank")]
    pub licence_text: Option<String>,
}

impl AssetCredit {
    /// True when the entry carries no data at all (the writer drops it).
    pub fn is_empty(&self) -> bool {
        self.licence.is_none()
            && is_blank(&self.author)
            && is_blank(&self.source)
            && is_blank(&self.licence_text)
    }
}

fn is_blank(value: &Option<String>) -> bool {
    value.as_deref().is_none_or(|text| text.trim().is_empty())
}

fn asset_credits_are_empty(map: &BTreeMap<String, AssetCredit>) -> bool {
    map.values().all(AssetCredit::is_empty)
}

fn serialize_asset_credits<S: serde::Serializer>(
    map: &BTreeMap<String, AssetCredit>,
    serializer: S,
) -> std::result::Result<S::Ok, S::Error> {
    use serde::ser::SerializeMap;
    let mut out = serializer.serialize_map(None)?;
    for (path, credit) in map.iter().filter(|(_, credit)| !credit.is_empty()) {
        out.serialize_entry(path, credit)?;
    }
    out.end()
}

/// A declared story variable.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Variable {
    pub id: String,
    /// Optional artist-facing display name (1-60 chars, trimmed). The id stays
    /// the stable key used by scenes, saves and conditions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub kind: VariableKind,
    #[cfg_attr(feature = "ts", ts(type = "boolean | number | string"))]
    pub default: Value,
}

/// Variable type as written in `project.json`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum VariableKind {
    Bool,
    Int,
    Text,
}

/// A typed story value (variable defaults, `set` steps, comparisons).
///
/// Serialises as a bare JSON bool/number/string, not as an object.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Value {
    Bool(bool),
    Int(i64),
    Text(String),
}

impl<'de> Deserialize<'de> for Value {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> std::result::Result<Self, D::Error> {
        match serde_json::Value::deserialize(deserializer)? {
            serde_json::Value::Bool(value) => Ok(Value::Bool(value)),
            serde_json::Value::String(value) => Ok(Value::Text(value)),
            serde_json::Value::Number(number) => number.as_i64().map(Value::Int).ok_or_else(|| {
                de::Error::custom(format!(
                    "invalid value {number}: expected a bool, an integer or text"
                ))
            }),
            other => Err(de::Error::custom(format!(
                "invalid value {other}: expected a bool, an integer or text"
            ))),
        }
    }
}

impl Default for Value {
    fn default() -> Self {
        Value::Bool(false)
    }
}

/// `characters/<id>.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Character {
    pub id: String,
    pub display_name: String,
    /// Optional name colour, e.g. `#ff88aa`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_color: Option<String>,
    /// Named expressions mapped to project-relative image paths.
    #[serde(default)]
    pub expressions: BTreeMap<String, String>,
    /// Optional talking-animation assets per expression (`.anim.json` path).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub talk: BTreeMap<String, String>,
}

/// `scenes/<id>.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Scene {
    pub id: String,
    pub title: String,
    /// Position in the branching graph (editor-only; pixels).
    pub graph_pos: GraphPos,
    /// Ordered presentation steps.
    #[serde(default)]
    pub steps: Vec<Step>,
    /// What happens after the last step.
    pub exit: Exit,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enter_transition: Option<Transition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_transition: Option<Transition>,
}

/// Position in the branching graph.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct GraphPos {
    pub x: f64,
    pub y: f64,
}

/// One presentation step. Tagged by `"type"`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum Step {
    /// Change the background image.
    Background {
        #[serde(default)]
        id: String,
        asset: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        transition: Option<Transition>,
    },
    /// Show (or move/restyle) a character sprite at a position.
    Show {
        #[serde(default)]
        id: String,
        character: String,
        expression: String,
        #[cfg_attr(
            feature = "ts",
            ts(type = "\"left\" | \"center\" | \"right\" | { x: number; y?: number }")
        )]
        position: Position,
        /// Uniform size multiplier (1.0 = original 80% stage height).
        #[serde(
            default = "default_sprite_scale",
            skip_serializing_if = "is_default_sprite_scale"
        )]
        scale: f64,
        /// A character already on the stage stays in their layer (format v11).
        /// Without it, or when they are not on the stage, they come to the front.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        #[cfg_attr(feature = "ts", ts(optional, as = "Option<bool>"))]
        keep_layer: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        transition: Option<Transition>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        move_transition: Option<Transition>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        expression_transition: Option<Transition>,
    },
    /// Hide a character sprite.
    Hide {
        #[serde(default)]
        id: String,
        character: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        transition: Option<Transition>,
    },
    /// One dialogue line. `speaker` is a character id when it matches one,
    /// otherwise a literal display name; absent for narration.
    Line {
        #[serde(default)]
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        speaker: Option<String>,
        text: String,
        #[serde(default, skip_serializing_if = "is_box_presentation")]
        presentation: LinePresentation,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        caption_style: Option<String>,
    },
    /// Start looping background music, or stop it with `"asset": null`.
    Music {
        #[serde(default)]
        id: String,
        /// Canonical form always writes this key; `null` stops the music.
        #[serde(default)]
        asset: Option<String>,
        /// Omitted when false.
        #[serde(rename = "loop", default, skip_serializing_if = "is_false")]
        looping: bool,
    },
    /// Play a one-shot sound effect.
    Sound {
        #[serde(default)]
        id: String,
        asset: String,
    },
    /// Offer a choice in the middle of the scene.
    Choice {
        #[serde(default)]
        id: String,
        options: Vec<StepChoiceOption>,
    },
    /// Leave the scene immediately when `when` is absent or true.
    Jump {
        #[serde(default)]
        id: String,
        to: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        when: Option<Condition>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        transition: Option<Transition>,
    },
    /// Set a story variable.
    Set {
        #[serde(default)]
        id: String,
        variable: String,
        #[cfg_attr(feature = "ts", ts(type = "boolean | number | string"))]
        value: Value,
    },
    /// Move/zoom the scene camera (background and sprites together).
    Camera {
        #[serde(default)]
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        zoom: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        x: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        y: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        duration_ms: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        easing: Option<Easing>,
        #[serde(rename = "wait", default, skip_serializing_if = "is_false")]
        wait: bool,
    },
    /// Short camera shake effect; does not change the persistent camera state.
    CameraShake {
        #[serde(default)]
        id: String,
        strength: f64,
        duration_ms: u32,
    },
    /// Animated background-layer filter (blur/dim/tint/desaturate). Omitted
    /// fields keep their current value; effects reset at scene start.
    SceneEffect {
        #[serde(default)]
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        blur: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        dim: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tint: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tint_strength: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        desaturate: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        duration_ms: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        easing: Option<Easing>,
    },
    /// Show or replace an image insert. Linked character inserts omit `asset`
    /// and use `character` + `expression`.
    InsertShow {
        #[serde(default)]
        id: String,
        insert: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        asset: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        character: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        expression: Option<String>,
        #[serde(default)]
        position: InsertPosition,
        #[serde(default = "default_insert_width")]
        width: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        height: Option<f64>,
        #[serde(default = "default_insert_style")]
        style: String,
        #[serde(default)]
        z: i32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        transition: Option<Transition>,
    },
    /// Hide an active insert (unknown/inactive is a runtime no-op).
    InsertHide {
        #[serde(default)]
        id: String,
        insert: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        transition: Option<Transition>,
    },
    /// Point-and-click hotspots (flat list or multi-view investigation).
    Hotspots {
        #[serde(default)]
        id: String,
        #[serde(default)]
        complete: HotspotComplete,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        appear_transition: Option<Transition>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        hover_transition: Option<Transition>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        view_transition: Option<Transition>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        hotspots: Vec<Hotspot>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        views: Vec<HotspotView>,
    },
}

/// Location of a step id inside a scene (top-level or nested in an examine).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StepPath {
    Top {
        index: usize,
    },
    Examine {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        view_id: Option<String>,
        hotspot_step: usize,
        hotspot_id: String,
        substep: usize,
    },
}

/// Locate a step id in a scene, including steps nested in hotspot examine.
pub fn find_step(scene: &Scene, id: &str) -> Option<StepPath> {
    if id.is_empty() {
        return None;
    }
    for (index, step) in scene.steps.iter().enumerate() {
        if step.id() == id {
            return Some(StepPath::Top { index });
        }
        if let Step::Hotspots {
            hotspots, views, ..
        } = step
        {
            let search = |view_id: Option<&str>, list: &[Hotspot]| -> Option<StepPath> {
                for hotspot in list {
                    if let Some(HotspotThen::Examine { examine }) = &hotspot.then {
                        for (substep, nested) in examine.steps.iter().enumerate() {
                            if nested.id() == id {
                                return Some(StepPath::Examine {
                                    view_id: view_id.map(str::to_string),
                                    hotspot_step: index,
                                    hotspot_id: hotspot.id.clone(),
                                    substep,
                                });
                            }
                        }
                    }
                }
                None
            };
            if let Some(found) = search(None, hotspots) {
                return Some(found);
            }
            for view in views {
                if let Some(found) = search(Some(&view.id), &view.hotspots) {
                    return Some(found);
                }
            }
        }
    }
    None
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum HotspotComplete {
    #[default]
    Manual,
    AllRequired,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum HotspotCursor {
    #[default]
    Pointer,
    Default,
    Crosshair,
    Help,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct FractionPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum HotspotArea {
    Rect { x: f64, y: f64, w: f64, h: f64 },
    Polygon { points: Vec<FractionPoint> },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum HotspotTarget {
    Sprite { character: String },
    Insert { insert: String },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum HotspotThen {
    Goto { goto: String },
    Continue(ContinueWord),
    Examine { examine: Examine },
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Examine {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<Step>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Hotspot {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub area: Option<HotspotArea>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<HotspotTarget>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tooltip: Option<String>,
    pub cursor: HotspotCursor,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hover_image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub effects: Vec<Effect>,
    pub once: bool,
    pub required: bool,
    pub then: Option<HotspotThen>,
}

impl Default for Hotspot {
    fn default() -> Self {
        Hotspot {
            id: String::new(),
            area: None,
            target: None,
            tooltip: None,
            cursor: HotspotCursor::Pointer,
            hover_image: None,
            condition: None,
            effects: Vec::new(),
            once: false,
            required: false,
            then: None,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct HotspotNav {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub right: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub up: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub down: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct HotspotCamera {
    pub zoom: f64,
    pub x: f64,
    pub y: f64,
}

impl Default for HotspotCamera {
    fn default() -> Self {
        HotspotCamera {
            zoom: 1.0,
            x: 0.5,
            y: 0.5,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct HotspotView {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub camera: Option<HotspotCamera>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nav: Option<HotspotNav>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub hotspots: Vec<Hotspot>,
}

fn is_box_presentation(value: &LinePresentation) -> bool {
    *value == LinePresentation::Box
}
fn default_insert_width() -> f64 {
    0.24
}
fn default_insert_style() -> String {
    "default".into()
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum LinePresentation {
    #[default]
    Box,
    Caption,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct InsertPosition {
    pub x: f64,
    pub y: f64,
}

impl Default for InsertPosition {
    fn default() -> Self {
        InsertPosition { x: 0.5, y: 0.43 }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum TransitionKind {
    #[default]
    None,
    Fade,
    Dissolve,
    Slide,
    Push,
    Wipe,
    Zoom,
    FadeZoom,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum TransitionDirection {
    Left,
    Right,
    Up,
    Down,
    In,
    Out,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum TransitionPhase {
    OutIn,
    In,
}

/// Shared transition patch folded into project v6/v7. Absent fields are
/// `None` and inherit field-wise from lower-priority patches/theme defaults.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Transition {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<TransitionKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub easing: Option<Easing>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub direction: Option<TransitionDirection>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<TransitionPhase>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale_from: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale_to: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skippable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wait: Option<bool>,
}

/// Settled background filter state.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SceneEffects {
    pub blur: f64,
    pub dim: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tint: Option<String>,
    pub tint_strength: f64,
    pub desaturate: f64,
}

/// Resolved active insert state.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct InsertState {
    pub insert: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub character: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expression: Option<String>,
    pub position: InsertPosition,
    pub width: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    pub style: String,
    pub z: i32,
}

impl Default for InsertState {
    fn default() -> Self {
        InsertState {
            insert: String::new(),
            asset: None,
            character: None,
            expression: None,
            position: InsertPosition::default(),
            width: 0.24,
            height: None,
            style: "default".into(),
            z: 0,
        }
    }
}

/// Easing for a camera move.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum Easing {
    #[default]
    Linear,
    EaseIn,
    EaseOut,
    EaseInOut,
}

impl Step {
    /// Stable per-scene step id (empty for old/hand-written v2 files).
    pub fn id(&self) -> &str {
        match self {
            Step::Background { id, .. }
            | Step::Show { id, .. }
            | Step::Hide { id, .. }
            | Step::Line { id, .. }
            | Step::Music { id, .. }
            | Step::Sound { id, .. }
            | Step::Choice { id, .. }
            | Step::Jump { id, .. }
            | Step::Set { id, .. }
            | Step::Camera { id, .. }
            | Step::CameraShake { id, .. }
            | Step::SceneEffect { id, .. }
            | Step::InsertShow { id, .. }
            | Step::InsertHide { id, .. }
            | Step::Hotspots { id, .. } => id,
        }
    }
}

/// Default feet baseline as a fraction of the stage height (the old sprite
/// bottom line: `center`/`left`/`right` and `{x}` all sit here).
pub const DEFAULT_SPRITE_Y: f64 = 0.92;
/// Default uniform character scale.
pub const DEFAULT_SPRITE_SCALE: f64 = 1.0;
/// Accepted placement/scale ranges (v8).
pub const SPRITE_X_MIN: f64 = -0.5;
pub const SPRITE_X_MAX: f64 = 1.5;
pub const SPRITE_Y_MIN: f64 = 0.0;
pub const SPRITE_Y_MAX: f64 = 3.0;
pub const SPRITE_SCALE_MIN: f64 = 0.1;
pub const SPRITE_SCALE_MAX: f64 = 4.0;

pub fn default_sprite_scale() -> f64 {
    DEFAULT_SPRITE_SCALE
}

pub fn is_default_sprite_scale(scale: &f64) -> bool {
    *scale == DEFAULT_SPRITE_SCALE
}

/// Where a sprite sits on screen (v8: optional free `y`; legacy slots and
/// `{x}` stay valid and canonical).
#[derive(Clone, Debug, PartialEq)]
pub enum Position {
    /// `left`, `center` or `right`.
    Preset(PositionPreset),
    /// Horizontal position only: `x` fraction, `y = DEFAULT_SPRITE_Y`.
    Free { x: f64 },
    /// Free position with an explicit non-default `y` fraction.
    Point { x: f64, y: f64 },
}

impl Position {
    /// Resolved `(x, y)` fractions of the stage.
    pub fn point(&self) -> (f64, f64) {
        match self {
            Position::Preset(PositionPreset::Left) => (0.18, DEFAULT_SPRITE_Y),
            Position::Preset(PositionPreset::Center) => (0.5, DEFAULT_SPRITE_Y),
            Position::Preset(PositionPreset::Right) => (0.82, DEFAULT_SPRITE_Y),
            Position::Free { x } => (*x, DEFAULT_SPRITE_Y),
            Position::Point { x, y } => (*x, *y),
        }
    }

    /// True when an explicit non-default `y` is stored (needs the v1 character
    /// placement template gate).
    pub fn has_custom_y(&self) -> bool {
        matches!(self, Position::Point { y, .. } if *y != DEFAULT_SPRITE_Y)
    }
}

impl Serialize for Position {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        match self {
            Position::Preset(preset) => preset.serialize(serializer),
            Position::Free { x } => {
                let mut map = serde_json::Map::new();
                map.insert("x".into(), serde_json::json!(x));
                serde_json::Value::Object(map).serialize(serializer)
            }
            Position::Point { x, y } if *y == DEFAULT_SPRITE_Y => {
                let mut map = serde_json::Map::new();
                map.insert("x".into(), serde_json::json!(x));
                serde_json::Value::Object(map).serialize(serializer)
            }
            Position::Point { x, y } => {
                let mut map = serde_json::Map::new();
                map.insert("x".into(), serde_json::json!(x));
                map.insert("y".into(), serde_json::json!(y));
                serde_json::Value::Object(map).serialize(serializer)
            }
        }
    }
}

impl<'de> Deserialize<'de> for Position {
    fn deserialize<D>(deserializer: D) -> std::result::Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        const HELP: &str = r#"expected "left", "center", "right" or {"x": number, "y"?: number}"#;
        match serde_json::Value::deserialize(deserializer)? {
            serde_json::Value::String(name) => match name.as_str() {
                "left" => Ok(Position::Preset(PositionPreset::Left)),
                "center" => Ok(Position::Preset(PositionPreset::Center)),
                "right" => Ok(Position::Preset(PositionPreset::Right)),
                other => Err(de::Error::custom(format!(
                    "invalid position `{other}`: {HELP}"
                ))),
            },
            serde_json::Value::Object(mut map) => {
                let x = map.remove("x").ok_or_else(|| {
                    de::Error::custom(format!("invalid position: object form needs `x`; {HELP}"))
                })?;
                let y = map.remove("y");
                if let Some(extra) = map.keys().next() {
                    return Err(de::Error::custom(format!(
                        "invalid position: unknown field `{extra}`; {HELP}"
                    )));
                }
                let x = x.as_f64().ok_or_else(|| {
                    de::Error::custom(format!("invalid position: `x` must be a number; {HELP}"))
                })?;
                match y {
                    None => Ok(Position::Free { x }),
                    Some(y) => {
                        let y = y.as_f64().ok_or_else(|| {
                            de::Error::custom(format!(
                                "invalid position: `y` must be a number; {HELP}"
                            ))
                        })?;
                        if y == DEFAULT_SPRITE_Y {
                            Ok(Position::Free { x })
                        } else {
                            Ok(Position::Point { x, y })
                        }
                    }
                }
            }
            other => Err(de::Error::custom(format!(
                "invalid position {other}: {HELP}"
            ))),
        }
    }
}

/// Named horizontal positions.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum PositionPreset {
    Left,
    Center,
    Right,
}

/// One option of a mid-scene `choice` step.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct StepChoiceOption {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub effects: Vec<Effect>,
    pub then: StepThen,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition: Option<Transition>,
}

/// What follows a mid-scene choice option.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum StepThen {
    Goto { goto: String },
    Continue(ContinueWord),
}

/// Serialises as the bare string `"continue"`.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum ContinueWord {
    Continue,
}

/// What happens after a scene's last step. Tagged by `"type"`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum Exit {
    /// Unconditionally continue in another scene.
    Goto { scene: String },
    /// Let the player pick an option.
    Choice { options: Vec<ChoiceOption> },
    /// First matching case wins; `default` is used when none match.
    Branch {
        cases: Vec<BranchCase>,
        default: String,
    },
    /// The story is over.
    End,
}

/// One option of a `choice` exit.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct ChoiceOption {
    pub text: String,
    pub target: String,
    /// When present and false, the option is hidden.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
    /// Variable assignments applied when this option is chosen.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub effects: Vec<Effect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition: Option<Transition>,
}

/// One case of a `branch` exit.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct BranchCase {
    pub condition: Condition,
    pub target: String,
}

/// A structured condition, never parsed from a string: all comparisons must
/// hold (an empty list is true).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Condition {
    #[serde(default)]
    pub all: Vec<Comparison>,
}

/// One `variable op value` comparison.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Comparison {
    pub variable: String,
    pub op: CompareOp,
    #[cfg_attr(feature = "ts", ts(type = "boolean | number | string"))]
    pub value: Value,
}

/// Comparison operator.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum CompareOp {
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
}

/// A side effect of a choice option. Tagged by `"type"`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum Effect {
    Set {
        variable: String,
        #[cfg_attr(feature = "ts", ts(type = "boolean | number | string"))]
        value: Value,
    },
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// Generate a stable, valid `game_id` from a title plus caller-provided
/// entropy (the editor passes random bytes / a timestamp). Lowercase ASCII
/// alphanumerics are kept, other runs collapse to `_`, and a short hash suffix
/// keeps same-titled projects apart. The result matches `[a-z0-9_]+`.
pub fn generate_game_id(title: &str, seed: &[u8]) -> String {
    let mut slug = String::new();
    for character in title.chars() {
        if character.is_ascii_alphanumeric() {
            slug.push(character.to_ascii_lowercase());
        } else if !slug.ends_with('_') {
            slug.push('_');
        }
        if slug.len() >= 40 {
            break;
        }
    }
    let slug = slug.trim_matches('_');
    let slug = if slug.is_empty() { "game" } else { slug };

    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in seed.iter().chain(title.as_bytes()) {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{slug}_{:08x}", (hash >> 32) as u32)
}

/// Windows reserves these device names even with an extension (`con.json`,
/// `lpt1.ogg` are not writable files). Such ids would break a Windows export.
pub fn is_windows_reserved_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if matches!(lower.as_str(), "con" | "prn" | "aux" | "nul") {
        return true;
    }
    lower.len() == 4
        && (lower.starts_with("com") || lower.starts_with("lpt"))
        && matches!(lower.as_bytes()[3], b'1'..=b'9')
}

/// A valid `game_id`: a slug that is also safe as a Windows file name.
pub fn is_valid_game_id(id: &str) -> bool {
    is_valid_id(id) && !is_windows_reserved_name(id)
}

/// Ids are stable slugs used as filenames: `[a-z0-9_]+`.
pub fn is_valid_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_follow_slug_rule() {
        assert!(is_valid_id("anna"));
        assert!(is_valid_id("scene_2"));
        assert!(is_valid_id("2d"));
        assert!(!is_valid_id(""));
        assert!(!is_valid_id("Anna"));
        assert!(!is_valid_id("has-dash"));
        assert!(!is_valid_id("has space"));
        assert!(!is_valid_id("has/slash"));
    }

    #[test]
    fn windows_reserved_names_are_not_game_ids() {
        for reserved in ["con", "prn", "aux", "nul", "com1", "com9", "lpt1", "lpt9"] {
            assert!(is_valid_id(reserved), "{reserved} is a slug");
            assert!(!is_valid_game_id(reserved), "{reserved} must be reserved");
            assert!(is_windows_reserved_name(reserved));
        }
        assert!(is_valid_game_id("com0"));
        assert!(is_valid_game_id("console"));
        assert!(is_valid_game_id("null"));
        assert!(is_valid_game_id("krysha_demo"));
    }

    #[test]
    fn generated_game_ids_are_valid_and_stable() {
        let first = generate_game_id("The Rooftop", b"seed-1");
        let again = generate_game_id("The Rooftop", b"seed-1");
        let other_seed = generate_game_id("The Rooftop", b"seed-2");
        assert_eq!(first, again);
        assert_ne!(first, other_seed);
        assert!(is_valid_id(&first), "got {first}");
        assert!(first.starts_with("the_rooftop_"));
        // A title with no ASCII letters still yields a valid id.
        let cyrillic = generate_game_id("Крыша", b"seed");
        assert!(cyrillic.starts_with("game_"), "got {cyrillic}");
        assert!(is_valid_id(&cyrillic));
    }

    #[test]
    fn value_serialises_as_bare_json() {
        assert_eq!(serde_json::to_string(&Value::Bool(true)).unwrap(), "true");
        assert_eq!(serde_json::to_string(&Value::Int(-3)).unwrap(), "-3");
        assert_eq!(
            serde_json::to_string(&Value::Text("hi".into())).unwrap(),
            "\"hi\""
        );
    }
}
