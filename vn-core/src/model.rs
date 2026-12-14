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
pub const FORMAT_VERSION: u32 = 5;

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
}

/// A declared story variable.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub struct Variable {
    pub id: String,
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

/// How a line is presented: dialogue box (default) or centred caption.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../vn-editor/ui/src/gen/"))]
pub enum LinePresentation {
    #[default]
    Box,
    Caption,
}

fn is_box_presentation(value: &LinePresentation) -> bool {
    *value == LinePresentation::Box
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
    },
    /// Show (or move/restyle) a character sprite at a position.
    Show {
        #[serde(default)]
        id: String,
        character: String,
        expression: String,
        #[cfg_attr(
            feature = "ts",
            ts(type = "\"left\" | \"center\" | \"right\" | { x: number }")
        )]
        position: Position,
    },
    /// Hide a character sprite.
    Hide {
        #[serde(default)]
        id: String,
        character: String,
    },
    /// One dialogue line. `speaker` is a character id when it matches one,
    /// otherwise a literal display name; absent for narration.
    Line {
        #[serde(default)]
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        speaker: Option<String>,
        text: String,
        /// `box` (default) or `caption`; box is omitted canonically.
        #[serde(default, skip_serializing_if = "is_box_presentation")]
        #[cfg_attr(feature = "ts", ts(type = "\"box\" | \"caption\""))]
        presentation: LinePresentation,
        /// Theme caption style id (caption lines only; omitted for box).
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
            | Step::CameraShake { id, .. } => id,
        }
    }
}

/// Where a sprite sits on screen.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Position {
    /// `left`, `center` or `right`.
    Preset(PositionPreset),
    /// Horizontal position in `0..=1` (left edge to right edge).
    Free { x: f64 },
}

impl<'de> Deserialize<'de> for Position {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> std::result::Result<Self, D::Error> {
        const HELP: &str = r#"expected "left", "center", "right" or {"x": 0..1}"#;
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
                if let Some(extra) = map.keys().next() {
                    return Err(de::Error::custom(format!(
                        "invalid position: unknown field `{extra}`; {HELP}"
                    )));
                }
                let x = x.as_f64().ok_or_else(|| {
                    de::Error::custom(format!("invalid position: `x` must be a number; {HELP}"))
                })?;
                Ok(Position::Free { x })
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
    fn line_presentation_round_trips_and_box_is_omitted() {
        let box_line = Step::Line {
            id: "l1".into(),
            speaker: None,
            text: "Plain".into(),
            presentation: LinePresentation::Box,
            caption_style: None,
        };
        let json = serde_json::to_string(&box_line).unwrap();
        assert!(!json.contains("presentation"), "{json}");
        assert!(!json.contains("caption_style"), "{json}");

        let caption: Step = serde_json::from_str(
            r#"{"type":"line","id":"l2","text":"Hi","presentation":"caption","caption_style":"promise"}"#,
        )
        .unwrap();
        assert!(matches!(
            caption,
            Step::Line {
                presentation: LinePresentation::Caption,
                caption_style: Some(ref style),
                ..
            } if style == "promise"
        ));
        let round_trip = serde_json::to_string(&caption).unwrap();
        assert!(
            round_trip.contains(r#""presentation":"caption""#),
            "{round_trip}"
        );
        assert!(
            round_trip.contains(r#""caption_style":"promise""#),
            "{round_trip}"
        );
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
