//! Pure helpers behind the Editor v2 stage (preview-only, `visual_edit=1`):
//! what the live story shows and which step wrote it, typed live patches, and
//! the content-keyed cache of moment stills. No macroquad and no I/O, so every
//! decision here is unit-tested natively.

use std::collections::VecDeque;

use vn_core::model::{
    Exit, InsertPosition, Position, Step, SPRITE_SCALE_MAX, SPRITE_SCALE_MIN, SPRITE_X_MAX,
    SPRITE_X_MIN, SPRITE_Y_MAX, SPRITE_Y_MIN,
};
use vn_core::story::{StoryState, VisualState};
use vn_core::theme::Theme;
use vn_core::{AssetIndex, Project};

use crate::preview::PreviewScreen;
use crate::preview_states::PreviewGameState;

// ---------------------------------------------------------------------------
// What is on the stage
// ---------------------------------------------------------------------------

/// The story UI currently on screen.
#[derive(Clone, Debug, PartialEq)]
pub enum StageFrame {
    Blank,
    Line {
        speaker_name: Option<String>,
        caption: bool,
        /// Caption style id when the line is a caption.
        caption_style: Option<String>,
        /// Lines on the current page (ADV block height).
        lines: usize,
    },
    Choice(ShownChoice),
    End,
}

/// Which answers the choice buttons on screen stand for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ShownChoice {
    /// Original option index of every button, in the order they are drawn.
    pub options: Vec<usize>,
    /// The options among them that their condition hides from the player. Only
    /// the editor's editing frame (`?all_answers=1`) draws those.
    pub hidden: Vec<usize>,
    /// The choice the scene ends with, not one of its steps.
    pub exit: bool,
}

impl ShownChoice {
    /// The choice a running story waits at.
    pub fn from_pending(pending: &vn_core::story::PendingChoice) -> Self {
        ShownChoice {
            options: pending.options.clone(),
            hidden: Vec::new(),
            exit: pending.step.is_none(),
        }
    }

    /// Places of the hidden answers among the drawn buttons.
    pub fn hidden_places(&self) -> Vec<usize> {
        self.options
            .iter()
            .enumerate()
            .filter(|(_, option)| self.hidden.contains(option))
            .map(|(place, _)| place)
            .collect()
    }
}

/// A snapshot of the story the player is drawing right now.
#[derive(Clone, Debug, PartialEq)]
pub struct StageView {
    pub scene: String,
    /// Index of the step on screen (not the next one to run).
    pub step: Option<usize>,
    pub visual: VisualState,
    pub frame: StageFrame,
}

impl StageView {
    /// `state.step` is the *next* step to run; the one on screen is before it.
    pub fn from_state(state: &StoryState, frame: StageFrame) -> Self {
        StageView {
            scene: state.scene.clone(),
            step: state
                .pending
                .as_ref()
                .and_then(|pending| pending.step)
                .or_else(|| state.step.checked_sub(1)),
            visual: state.visual.clone(),
            frame,
        }
    }

    pub fn step_id(&self, project: &Project) -> Option<String> {
        let step = project.scene(&self.scene)?.steps.get(self.step?)?;
        non_empty(step.id())
    }
}

fn non_empty(id: &str) -> Option<String> {
    (!id.is_empty()).then(|| id.to_string())
}

/// Which part of the stage an element stands for.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum StagePart<'a> {
    Background,
    Sprite(&'a str),
    Insert(&'a str),
    Camera,
    /// The shown line (text or speaker).
    Line,
    /// The shown choice.
    Choice,
}

/// Id of the step in this scene that put `part` on screen: the last matching
/// step up to the shown one. `None` when nothing in the scene set it (default
/// camera, a background carried over from the previous scene, an exit choice).
pub fn origin_step(project: &Project, view: &StageView, part: StagePart) -> Option<String> {
    let scene = project.scene(&view.scene)?;
    let last = view.step?.min(scene.steps.len().checked_sub(1)?);
    let matches = |step: &Step| match (part, step) {
        (StagePart::Background, Step::Background { .. }) => true,
        (StagePart::Sprite(id), Step::Show { character, .. }) => character == id,
        (StagePart::Insert(id), Step::InsertShow { insert, .. }) => insert == id,
        (StagePart::Camera, Step::Camera { .. }) => true,
        _ => false,
    };
    match part {
        StagePart::Line => {
            matches!(scene.steps[last], Step::Line { .. }).then(|| scene.steps[last].id())
        }
        StagePart::Choice => {
            matches!(scene.steps[last], Step::Choice { .. }).then(|| scene.steps[last].id())
        }
        _ => scene.steps[..=last]
            .iter()
            .rev()
            .find(|step| matches(step))
            .map(Step::id),
    }
    .and_then(non_empty)
}

/// Field of a choice button relative to its step (or to the scene's exit).
/// The ending says so itself: the step on screen is then the scene's last one,
/// which may be a choice of its own (#chg7frkn).
pub fn choice_field(
    project: &Project,
    view: &StageView,
    option: usize,
) -> (Option<String>, String) {
    let ending = matches!(&view.frame, StageFrame::Choice(choice) if choice.exit);
    if ending {
        return (None, format!("exit.options[{option}].text"));
    }
    if let Some(step) = origin_step(project, view, StagePart::Choice) {
        return (Some(step), format!("options[{option}].label"));
    }
    let exit_choice = project
        .scene(&view.scene)
        .is_some_and(|scene| matches!(scene.exit, Exit::Choice { .. }));
    if exit_choice {
        (None, format!("exit.options[{option}].text"))
    } else {
        (None, format!("options[{option}].label"))
    }
}

// ---------------------------------------------------------------------------
// Live patches
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
struct SpritePatch {
    character: String,
    x: Option<f64>,
    y: Option<f64>,
    scale: Option<f64>,
}

#[derive(Clone, Debug, PartialEq)]
struct InsertPatch {
    insert: String,
    x: Option<f64>,
    y: Option<f64>,
}

#[derive(Clone, Debug, Default, PartialEq)]
struct CameraPatch {
    zoom: Option<f64>,
    x: Option<f64>,
    y: Option<f64>,
}

/// The new state after a patch; `None` parts did not change.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PatchOutcome {
    pub theme: Option<Theme>,
    pub visual: Option<VisualState>,
    pub camera_changed: bool,
    pub inserts_changed: bool,
}

type JsonMap = serde_json::Map<String, serde_json::Value>;

fn object<'a>(value: &'a serde_json::Value, what: &str) -> Result<&'a JsonMap, String> {
    let object = value
        .as_object()
        .ok_or_else(|| format!("{what} must be an object"))?;
    if object.is_empty() {
        return Err(format!("{what} is empty"));
    }
    Ok(object)
}

fn only_keys(map: &JsonMap, allowed: &[&str], what: &str) -> Result<(), String> {
    match map.keys().find(|key| !allowed.contains(&key.as_str())) {
        Some(key) => Err(format!("{what} does not support `{key}`")),
        None => Ok(()),
    }
}

fn number(
    map: &JsonMap,
    key: &str,
    range: std::ops::RangeInclusive<f64>,
    what: &str,
) -> Result<Option<f64>, String> {
    let Some(value) = map.get(key) else {
        return Ok(None);
    };
    let value = value
        .as_f64()
        .ok_or_else(|| format!("{what} `{key}` must be a number"))?;
    if !range.contains(&value) {
        return Err(format!(
            "{what} `{key}` = {value} is outside {}..={}",
            range.start(),
            range.end()
        ));
    }
    Ok(Some(value))
}

/// Theme paths a live patch may touch: the dialogue box, the quick-bar mode,
/// the side-tab side, and every plain (non-list) field an element can be moved
/// or resized with. The list comes from the element registry, so a new movable
/// element is patchable without a second list to maintain.
fn theme_path_allowed(theme: &Theme, leaf: &str) -> bool {
    let owns = |owned: &str| {
        leaf == owned
            || leaf
                .strip_prefix(owned)
                .is_some_and(|rest| rest.starts_with('.'))
    };
    owns("dialogue.box")
        || leaf == "quick_bar.mode"
        || leaf == "menus.chrome.side_tab.side"
        || vn_core::visual_elements::visual_elements(theme, None)
            .iter()
            .flat_map(|element| element.move_fields.iter().chain(&element.resize_fields))
            .any(|field| !field.path.contains('[') && owns(&field.path))
}

fn patch_leaves(value: &serde_json::Value, path: &str, out: &mut Vec<String>) {
    match value.as_object() {
        Some(map) => {
            for (key, child) in map {
                let next = if path.is_empty() {
                    key.clone()
                } else {
                    format!("{path}.{key}")
                };
                patch_leaves(child, &next, out);
            }
        }
        None => out.push(path.to_string()),
    }
}

fn merge_json(target: &mut serde_json::Value, patch: &serde_json::Value) {
    match (target, patch) {
        (serde_json::Value::Object(target), serde_json::Value::Object(patch)) => {
            for (key, value) in patch {
                if value.is_null() {
                    target.remove(key);
                } else {
                    merge_json(
                        target
                            .entry(key.clone())
                            .or_insert(serde_json::Value::Object(Default::default())),
                        value,
                    );
                }
            }
        }
        (target, patch) => *target = patch.clone(),
    }
}

fn patched_theme(
    theme: &Theme,
    patch: &serde_json::Value,
    assets: &AssetIndex,
) -> Result<Theme, String> {
    object(patch, "theme patch")?;
    let mut leaves = Vec::new();
    patch_leaves(patch, "", &mut leaves);
    if leaves.is_empty() {
        return Err("theme patch is empty".into());
    }
    if let Some(leaf) = leaves.iter().find(|leaf| !theme_path_allowed(theme, leaf)) {
        return Err(format!("theme patch does not support `{leaf}`"));
    }
    let mut value = serde_json::to_value(theme).map_err(|error| error.to_string())?;
    merge_json(&mut value, patch);
    let next = Theme::from_json(&value.to_string()).map_err(|error| error.to_string())?;
    // Same rule as a project swap: never show a theme the editor could not save.
    match vn_core::theme::validate(&next, assets)
        .into_iter()
        .find(|issue| issue.severity == vn_core::validate::Severity::Error)
    {
        Some(issue) => Err(issue.message),
        None => Ok(next),
    }
}

/// Validate `{theme?, sprites?, inserts?, camera?}` and return the patched
/// state. Nothing is mutated here: on `Err` the caller keeps what it has.
pub fn apply_patch(
    theme: &Theme,
    visual: &VisualState,
    assets: &AssetIndex,
    patch: &serde_json::Value,
) -> Result<PatchOutcome, String> {
    let root = object(patch, "live patch")?;
    only_keys(
        root,
        &["theme", "sprites", "inserts", "camera"],
        "live patch",
    )?;
    let mut sprites = Vec::new();
    if let Some(value) = root.get("sprites") {
        for (character, raw) in object(value, "`sprites`")? {
            let what = format!("character `{character}`");
            let map = object(raw, &what)?;
            only_keys(map, &["x", "y", "scale"], &what)?;
            if !visual.has_sprite(character) {
                return Err(format!("{what} is not on the stage"));
            }
            sprites.push(SpritePatch {
                character: character.clone(),
                x: number(map, "x", SPRITE_X_MIN..=SPRITE_X_MAX, &what)?,
                y: number(map, "y", SPRITE_Y_MIN..=SPRITE_Y_MAX, &what)?,
                scale: number(map, "scale", SPRITE_SCALE_MIN..=SPRITE_SCALE_MAX, &what)?,
            });
        }
    }
    let mut inserts = Vec::new();
    if let Some(value) = root.get("inserts") {
        for (insert, raw) in object(value, "`inserts`")? {
            let what = format!("insert `{insert}`");
            let map = object(raw, &what)?;
            only_keys(map, &["x", "y"], &what)?;
            if !visual.inserts.contains_key(insert) {
                return Err(format!("{what} is not on the stage"));
            }
            inserts.push(InsertPatch {
                insert: insert.clone(),
                x: number(map, "x", 0.0..=1.0, &what)?,
                y: number(map, "y", 0.0..=1.0, &what)?,
            });
        }
    }
    let camera = match root.get("camera") {
        Some(value) => {
            let map = object(value, "`camera`")?;
            only_keys(map, &["zoom", "x", "y"], "`camera`")?;
            Some(CameraPatch {
                zoom: number(map, "zoom", 1.0..=8.0, "camera")?,
                x: number(map, "x", 0.0..=1.0, "camera")?,
                y: number(map, "y", 0.0..=1.0, "camera")?,
            })
        }
        None => None,
    };
    let next_theme = match root.get("theme") {
        Some(value) => Some(patched_theme(theme, value, assets)?),
        None => None,
    };

    let mut outcome = PatchOutcome {
        theme: next_theme,
        camera_changed: camera.is_some(),
        inserts_changed: !inserts.is_empty(),
        visual: None,
    };
    if sprites.is_empty() && inserts.is_empty() && camera.is_none() {
        return Ok(outcome);
    }
    let mut next = visual.clone();
    for patch in sprites {
        if patch.x.is_some() || patch.y.is_some() {
            let (x, y) = visual
                .sprite(&patch.character)
                .map(|sprite| sprite.position.point())
                .unwrap_or((0.5, vn_core::model::DEFAULT_SPRITE_Y));
            next.set_sprite_position(
                &patch.character,
                Position::Point {
                    x: patch.x.unwrap_or(x),
                    y: patch.y.unwrap_or(y),
                },
            );
        }
        if let Some(scale) = patch.scale {
            next.set_sprite_scale(&patch.character, scale);
        }
    }
    for patch in inserts {
        if let Some(state) = next.inserts.get_mut(&patch.insert) {
            state.position = InsertPosition {
                x: patch.x.unwrap_or(state.position.x),
                y: patch.y.unwrap_or(state.position.y),
            };
        }
    }
    if let Some(camera) = camera {
        next.camera.zoom = camera.zoom.unwrap_or(next.camera.zoom);
        next.camera.x = camera.x.unwrap_or(next.camera.x);
        next.camera.y = camera.y.unwrap_or(next.camera.y);
    }
    outcome.visual = Some(next);
    Ok(outcome)
}

/// Answer to one live patch. `frame_ms` is the time from reading the patch to
/// the end of the frame that draws it.
pub fn live_ack(seq: u64, revision: u64, result: Result<f64, &str>) -> serde_json::Value {
    let mut ack = serde_json::json!({
        "type": "vn-preview-live-result",
        "seq": seq,
        "revision": revision,
    });
    match result {
        Ok(frame_ms) => ack["frame_ms"] = serde_json::json!(frame_ms),
        Err(error) => ack["error"] = serde_json::json!(error),
    }
    ack
}

// ---------------------------------------------------------------------------
// Text overlay
// ---------------------------------------------------------------------------

/// Styled runs of `source` in plain-text character offsets (`start..end`), the
/// same offsets `lines` uses. `size` is the percentage the player really draws.
pub fn text_spans(
    source: &str,
    faux: impl Fn(Option<&str>, bool, bool) -> (bool, bool),
) -> Vec<serde_json::Value> {
    let mut start = 0usize;
    vn_core::rich::parse(source)
        .runs
        .iter()
        .filter(|run| !run.text.is_empty())
        .map(|run| {
            let end = start + run.text.chars().count();
            let (faux_bold, faux_italic) = faux(run.font.as_deref(), run.bold, run.italic);
            let span = serde_json::json!({
                "start": start,
                "end": end,
                "bold": run.bold,
                "italic": run.italic,
                "faux_bold": faux_bold,
                "faux_italic": faux_italic,
                "underline": run.underline,
                "strike": run.strike,
                "color": run.color,
                "size": crate::rich_layout::clamp_size_percent(run.size.unwrap_or(100.0)),
                "font": run.font,
            });
            start = end;
            span
        })
        .collect()
}

/// Every font file a theme names (the only files a font request may read).
pub fn theme_font_files(theme: &Theme) -> impl Iterator<Item = &str> {
    let fonts = &theme.fonts;
    [&fonts.dialogue, &fonts.name, &fonts.ui]
        .into_iter()
        .flatten()
        .flat_map(|spec| {
            [&spec.bold, &spec.italic, &spec.bold_italic]
                .into_iter()
                .flatten()
                .map(|face| face.path.as_str())
                .chain([spec.path.as_str()])
        })
}

/// Larger fonts are not copied into the editor, which then uses its own UI font.
pub const MAX_STAGE_FONT_BYTES: usize = 16 * 1024 * 1024;

/// What to do with a font request. `hash` is the file's content hash, `None` for
/// a file that is no font of this game.
#[derive(Clone, Debug, PartialEq)]
pub enum FontPlan {
    /// The editor already holds this content.
    Unchanged,
    Send,
    Refuse(String),
}

pub fn plan_font(file: &str, hash: Option<&str>, have: Option<&str>, size: usize) -> FontPlan {
    let Some(hash) = hash else {
        return FontPlan::Refuse(format!("`{file}` is not a font of this game"));
    };
    if have == Some(hash) {
        return FontPlan::Unchanged;
    }
    if size > MAX_STAGE_FONT_BYTES {
        return FontPlan::Refuse(format!(
            "`{file}` is too large to edit text with it ({} MB, the limit is {} MB)",
            size.div_ceil(1024 * 1024),
            MAX_STAGE_FONT_BYTES / (1024 * 1024)
        ));
    }
    FontPlan::Send
}

// ---------------------------------------------------------------------------
// Moment stills
// ---------------------------------------------------------------------------

/// 64-bit FNV-1a over length-prefixed parts (so `("ab","c") != ("a","bc")`).
pub fn content_key<'a>(parts: impl IntoIterator<Item = &'a str>) -> String {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    let mut feed = |bytes: &[u8]| {
        for byte in bytes {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    for part in parts {
        feed(&(part.len() as u64).to_le_bytes());
        feed(part.as_bytes());
    }
    format!("{hash:016x}")
}

/// Content hashes of the assets a still can show: those named in its documents.
pub fn referenced_assets<'a>(
    documents: &[&str],
    entries: impl Iterator<Item = (&'a str, &'a str)>,
) -> String {
    let mut out = String::new();
    for (path, hash) in entries {
        if documents.iter().any(|text| text.contains(path)) {
            out.push_str(path);
            out.push('=');
            out.push_str(hash);
            out.push('\n');
        }
    }
    out
}

/// What a still shows.
#[derive(Clone, Debug, PartialEq)]
pub enum StillSubject {
    /// A story step; without one the first step of the scene. `lead_in`
    /// (`still_lead_in_version`): the scenes leading into `scene`, oldest
    /// first, whose stage the scene opens on; empty for a clean stage.
    Moment {
        scene: String,
        step: Option<String>,
        lead_in: Vec<String>,
    },
    /// The choice a scene ends with.
    ExitChoice { scene: String, lead_in: Vec<String> },
    /// A whole screen as the editor preview shows it; `state` is for the game.
    Screen {
        screen: PreviewScreen,
        state: PreviewGameState,
    },
}

/// One `vn-preview-moment-still` request.
#[derive(Clone, Debug, PartialEq)]
pub struct StillRequest {
    pub subject: StillSubject,
    /// Draw with this theme instead of the running one (a style card, or a
    /// strip that must not follow the style being tried on).
    pub theme: Option<Theme>,
    pub large: bool,
}

/// `lead_in?`: the scene ids leading into the still's scene, oldest first.
fn lead_in_of(request: &serde_json::Value) -> Result<Vec<String>, String> {
    match request.get("lead_in") {
        None | Some(serde_json::Value::Null) => Ok(Vec::new()),
        Some(serde_json::Value::Array(items)) => items
            .iter()
            .map(|item| {
                item.as_str()
                    .map(str::to_string)
                    .ok_or_else(|| "`lead_in` lists scene ids".to_string())
            })
            .collect(),
        Some(_) => Err("`lead_in` lists scene ids".into()),
    }
}

/// Read `{scene, step?, lead_in?}`, `{scene, exit: true, lead_in?}` or `{screen, state?}`, each with `theme?` and `large?`.
/// `theme: null` is the default theme, like in a project swap.
pub fn parse_still(
    request: &serde_json::Value,
    assets: &AssetIndex,
) -> Result<StillRequest, String> {
    let subject = match request["screen"].as_str() {
        Some(id) => StillSubject::Screen {
            screen: PreviewScreen::from_id(id)
                .ok_or_else(|| format!("unknown preview screen `{id}`"))?,
            state: match request["state"].as_str() {
                None => PreviewGameState::Normal,
                Some(id) => PreviewGameState::from_id(id)
                    .ok_or_else(|| format!("unknown preview state `{id}`"))?,
            },
        },
        None if request["exit"] == true => StillSubject::ExitChoice {
            scene: request["scene"].as_str().unwrap_or_default().to_string(),
            lead_in: lead_in_of(request)?,
        },
        None => StillSubject::Moment {
            scene: request["scene"].as_str().unwrap_or_default().to_string(),
            step: request["step"].as_str().map(str::to_string),
            lead_in: lead_in_of(request)?,
        },
    };
    let theme = match request.get("theme") {
        None => None,
        Some(serde_json::Value::Null) => Some(Theme::default()),
        Some(value) => {
            let theme = Theme::from_json(&value.to_string()).map_err(|error| error.to_string())?;
            // Same rule as a project swap: never show a theme the editor could not save.
            if let Some(issue) = vn_core::theme::validate(&theme, assets)
                .into_iter()
                .find(|issue| issue.severity == vn_core::validate::Severity::Error)
            {
                return Err(issue.message);
            }
            Some(theme)
        }
    };
    Ok(StillRequest {
        subject,
        theme,
        large: request["large"].as_bool().unwrap_or(false),
    })
}

const STILL_CACHE_BYTES: usize = 4 * 1024 * 1024;

/// Rendered stills by content key; least recently used go first.
#[derive(Debug, Default)]
pub struct StillCache {
    entries: VecDeque<(String, Vec<u8>)>,
    bytes: usize,
}

impl StillCache {
    pub fn get(&mut self, key: &str) -> Option<Vec<u8>> {
        let index = self.entries.iter().position(|(name, _)| name == key)?;
        let entry = self.entries.remove(index)?;
        let bytes = entry.1.clone();
        self.entries.push_back(entry);
        Some(bytes)
    }

    pub fn insert(&mut self, key: String, bytes: Vec<u8>) {
        if let Some(index) = self.entries.iter().position(|(name, _)| *name == key) {
            if let Some((_, old)) = self.entries.remove(index) {
                self.bytes -= old.len();
            }
        }
        self.bytes += bytes.len();
        self.entries.push_back((key, bytes));
        while self.bytes > STILL_CACHE_BYTES && self.entries.len() > 1 {
            if let Some((_, old)) = self.entries.pop_front() {
                self.bytes -= old.len();
            }
        }
    }
}

/// What to do with a still request once its content key is known.
#[derive(Clone, Debug, PartialEq)]
pub enum StillPlan {
    /// The editor already holds this content.
    Unchanged,
    Cached(Vec<u8>),
    Render,
}

pub fn plan_still(cache: &mut StillCache, key: &str, have: Option<&str>) -> StillPlan {
    if have == Some(key) {
        return StillPlan::Unchanged;
    }
    match cache.get(key) {
        Some(bytes) => StillPlan::Cached(bytes),
        None => StillPlan::Render,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn project() -> Project {
        serde_json::from_value(json!({
            "meta": {"format_version": 8, "title": "P", "start_scene": "s",
                "variables": [{"id": "v", "kind": "bool", "default": false}]},
            "characters": {"anna": {"id": "anna", "display_name": "Anna", "name_color": "#ffffff",
                "expressions": {"neutral": "assets/a.png"}}},
            "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0},
                "steps": [
                    {"type": "background", "id": "bg", "asset": "assets/bg.png"},
                    {"type": "show", "id": "a1", "character": "anna", "expression": "neutral", "position": "left"},
                    {"type": "insert_show", "id": "i1", "insert": "default", "asset": "assets/i.png"},
                    {"type": "line", "id": "l1", "text": "One"},
                    {"type": "show", "id": "a2", "character": "anna", "expression": "neutral", "position": "right"},
                    {"type": "choice", "id": "c1", "options": [
                        {"label": "Hidden", "then": "continue", "condition":
                            {"all": [{"variable": "v", "op": "eq", "value": true}]}},
                        {"label": "Shown", "then": "continue"}
                    ]}
                ],
                "exit": {"type": "end"}}}
        }))
        .unwrap()
    }

    fn view(step: usize) -> StageView {
        let project = project();
        let at = vn_core::story::visual_state_at(&project, "s", step).unwrap();
        StageView {
            scene: "s".into(),
            step: Some(step),
            visual: at.visual,
            frame: StageFrame::Blank,
        }
    }

    #[test]
    fn origin_is_the_last_step_that_set_the_thing_up_to_the_shown_one() {
        let project = project();
        let sprite = |step| origin_step(&project, &view(step), StagePart::Sprite("anna"));
        assert_eq!(
            sprite(3).as_deref(),
            Some("a1"),
            "a later show is not the origin yet"
        );
        assert_eq!(sprite(4).as_deref(), Some("a2"));
        let at = view(3);
        assert_eq!(
            origin_step(&project, &at, StagePart::Background).as_deref(),
            Some("bg")
        );
        assert_eq!(
            origin_step(&project, &at, StagePart::Insert("default")).as_deref(),
            Some("i1")
        );
        assert_eq!(
            origin_step(&project, &at, StagePart::Line).as_deref(),
            Some("l1")
        );
        assert_eq!(origin_step(&project, &at, StagePart::Camera), None);
        assert_eq!(origin_step(&project, &view(4), StagePart::Line), None);
    }

    #[test]
    fn shown_step_is_the_one_before_the_next_step() {
        let project = project();
        let mut state = vn_core::story::Story::new(&project)
            .unwrap()
            .state()
            .clone();
        state.step = 4;
        let view = StageView::from_state(&state, StageFrame::Blank);
        assert_eq!(view.step_id(&project).as_deref(), Some("l1"));
        state.step = 0;
        assert_eq!(StageView::from_state(&state, StageFrame::Blank).step, None);
    }

    #[test]
    fn hidden_options_do_not_shift_the_option_index() {
        let project = project();
        let at = vn_core::story::visual_state_at(&project, "s", 5).unwrap();
        assert_eq!(at.choice.as_ref().unwrap().len(), 1);
        assert_eq!(at.choice_options, vec![1]);
        assert_eq!(
            choice_field(&project, &view(5), at.choice_options[0]),
            (Some("c1".into()), "options[1].label".into())
        );
    }

    /// #chg7frkn: the scene ends with a choice right after a choice step. The
    /// step on screen is then that step, but the buttons are the ending's.
    #[test]
    fn an_ending_after_a_choice_step_names_its_own_answers() {
        let mut project = project();
        project.scenes.get_mut("s").unwrap().exit = serde_json::from_value(json!({
            "type": "choice", "options": [
                {"text": "One", "target": "s"}, {"text": "Two", "target": "s"}]
        }))
        .unwrap();
        let steps = project.scene("s").unwrap().steps.len();
        let at = |step: usize, exit: bool| {
            let state = vn_core::story::visual_state_at(&project, "s", step).unwrap();
            let mut at = view(steps - 1);
            at.frame = StageFrame::Choice(ShownChoice {
                options: state.choice_options,
                hidden: Vec::new(),
                exit,
            });
            at
        };
        let ending = at(steps, true);
        assert_eq!(
            choice_field(&project, &ending, 0),
            (None, "exit.options[0].text".into())
        );
        assert_eq!(
            choice_field(&project, &ending, 1),
            (None, "exit.options[1].text".into())
        );
        assert_eq!(
            choice_field(&project, &at(steps - 1, false), 1),
            (Some("c1".into()), "options[1].label".into())
        );
    }

    #[test]
    fn a_running_choice_knows_whether_it_ends_the_scene() {
        let pending = |step| vn_core::story::PendingChoice {
            scene: "s".into(),
            options: vec![0, 2],
            step,
        };
        let ending = ShownChoice::from_pending(&pending(None));
        assert!(ending.exit && ending.hidden.is_empty());
        assert_eq!(ending.options, [0, 2]);
        assert!(!ShownChoice::from_pending(&pending(Some(4))).exit);
    }

    #[test]
    fn hidden_places_count_the_drawn_buttons() {
        let choice = ShownChoice {
            options: vec![1, 2, 4],
            hidden: vec![2, 4],
            exit: false,
        };
        assert_eq!(choice.hidden_places(), [1, 2]);
    }

    fn patch(value: serde_json::Value) -> Result<PatchOutcome, String> {
        apply_patch(
            &Theme::default(),
            &view(3).visual,
            &AssetIndex::default(),
            &value,
        )
    }

    #[test]
    fn scene_patches_use_the_format_ranges() {
        let out = patch(json!({
            "sprites": {"anna": {"x": -0.5, "y": 3.0, "scale": 4.0}},
            "inserts": {"default": {"x": 0.25}},
            "camera": {"zoom": 2.0, "x": 0.4}
        }))
        .unwrap();
        let visual = out.visual.unwrap();
        let sprite = visual.sprite("anna").unwrap();
        assert_eq!((sprite.position.point(), sprite.scale), ((-0.5, 3.0), 4.0));
        assert_eq!(
            visual.inserts["default"].position,
            InsertPosition { x: 0.25, y: 0.43 }
        );
        assert_eq!(
            (visual.camera.zoom, visual.camera.x, visual.camera.y),
            (2.0, 0.4, 0.5)
        );
        assert!(out.camera_changed && out.inserts_changed && out.theme.is_none());
        // One coordinate keeps the other.
        let visual = patch(json!({"sprites": {"anna": {"x": 0.3}}}))
            .unwrap()
            .visual
            .unwrap();
        assert_eq!(
            visual.sprite("anna").unwrap().position.point(),
            (0.3, vn_core::model::DEFAULT_SPRITE_Y)
        );
    }

    #[test]
    fn bad_patches_are_refused_as_a_whole() {
        for bad in [
            json!("text"),
            json!({}),
            json!({"dialogue": {"box": {"color": "#112233"}}}),
            json!({"sprites": {}}),
            json!({"sprites": {"anna": {}}}),
            json!({"sprites": {"bob": {"x": 0.5}}}),
            json!({"sprites": {"anna": {"x": 1.6}}}),
            json!({"sprites": {"anna": {"y": -0.1}}}),
            json!({"sprites": {"anna": {"scale": 0.05}}}),
            json!({"sprites": {"anna": {"x": "0.5"}}}),
            json!({"sprites": {"anna": {"rotate": 1}}}),
            json!({"inserts": {"default": {"x": 1.1}}}),
            json!({"inserts": {"none": {"x": 0.5}}}),
            json!({"camera": {"zoom": 0.5}}),
            json!({"camera": {"zoom": 9}}),
            json!({"theme": {}}),
            json!({"theme": {"dialogue": {}}}),
            json!({"theme": {"dialogue": {"text": {"size": 99}}}}),
            json!({"theme": {"dialogue": {"box": {"color": 42}}}}),
            json!({"theme": {"dialogue": {"box": {"color": "not a colour"}}}}),
            json!({"theme": {"dialogue": {"box": {"nope": 1}}}}),
            // One good part does not rescue a bad one.
            json!({"sprites": {"anna": {"x": 0.5}}, "camera": {"zoom": 99}}),
            json!({"theme": {"dialogue": {"box": {"color": "#112233"}}}, "sprites": {"bob": {"x": 0.5}}}),
        ] {
            assert!(patch(bad.clone()).is_err(), "{bad} must be refused");
        }
    }

    #[test]
    fn theme_patches_cover_the_box_and_every_movable_element() {
        let out = patch(json!({"theme": {"dialogue": {"box": {"color": "#112233"}}}})).unwrap();
        assert_eq!(out.theme.unwrap().dialogue.r#box.color, "#112233");
        assert!(out.visual.is_none());
        let place = json!({"anchor": "center", "offset": {"x": 2, "y": 0}});
        for ok in [
            json!({"dialogue": {"box": {"positioning": place}}}),
            json!({"quick_bar": {"positioning": place}}),
            json!({"toasts": {"positioning": place}}),
            json!({"title": {"logo_positioning": place}}),
            json!({"title": {"title_positioning": place}}),
            json!({"title": {"subtitle_positioning": place}}),
            json!({"dialogue": {"continue_indicator": {"positioning": place}}}),
        ] {
            patch(json!({ "theme": ok })).unwrap_or_else(|error| panic!("{ok}: {error}"));
        }
        // Cards of saved games have a place, the rows of a list do not.
        let slots = json!({"theme": {"save_slots": {"grid_positioning": place}}});
        assert!(patch(slots.clone()).is_err());
        let mut cards = Theme::default();
        cards.save_slots.layout = vn_core::theme::SaveLayout::Grid;
        let visual = VisualState::default();
        apply_patch(&cards, &visual, &AssetIndex::default(), &slots).unwrap();
        // `null` returns a field to its default (undoing a drag).
        let moved = patch(json!({"theme": {"dialogue": {"box": {"positioning": place}}}}))
            .unwrap()
            .theme
            .unwrap();
        let back = apply_patch(
            &moved,
            &VisualState::default(),
            &AssetIndex::default(),
            &json!({"theme": {"dialogue": {"box": {"positioning": null}}}}),
        )
        .unwrap();
        assert_eq!(back.theme.unwrap(), Theme::default());
    }

    #[test]
    fn acks_carry_either_the_frame_time_or_the_error() {
        assert_eq!(
            live_ack(7, 3, Ok(1.5)),
            json!({"type": "vn-preview-live-result", "seq": 7, "revision": 3, "frame_ms": 1.5})
        );
        assert_eq!(
            live_ack(7, 3, Err("bad")),
            json!({"type": "vn-preview-live-result", "seq": 7, "revision": 3, "error": "bad"})
        );
    }

    #[test]
    fn spans_are_plain_text_ranges_with_the_drawn_size() {
        let spans = text_spans(
            "{b}Hi{/b} plain {color=#ff0000}ré{size=200%}{size=200%}d{/size}{/size}{/color}",
            |_, bold, italic| (bold, italic),
        );
        let ranges: Vec<_> = spans
            .iter()
            .map(|s| (s["start"].as_u64().unwrap(), s["end"].as_u64().unwrap()))
            .collect();
        assert_eq!(ranges, vec![(0, 2), (2, 9), (9, 11), (11, 12)]);
        assert_eq!(
            (&spans[0]["bold"], &spans[0]["faux_bold"]),
            (&json!(true), &json!(true))
        );
        assert_eq!(spans[1]["size"], json!(100.0));
        assert_eq!(spans[2]["color"], json!("#ff0000"));
        assert_eq!(
            spans[3]["size"],
            json!(200.0),
            "the player clamps sizes to 50..200%"
        );
    }

    #[test]
    fn fonts_are_sent_once_per_content_and_only_up_to_the_cap() {
        assert_eq!(plan_font("f.ttf", Some("h"), None, 10), FontPlan::Send);
        assert_eq!(
            plan_font("f.ttf", Some("h"), Some("h"), 10),
            FontPlan::Unchanged
        );
        assert_eq!(
            plan_font("f.ttf", Some("new"), Some("h"), MAX_STAGE_FONT_BYTES),
            FontPlan::Send
        );
        for (hash, size) in [(None, 10), (Some("h"), MAX_STAGE_FONT_BYTES + 1)] {
            let FontPlan::Refuse(reason) = plan_font("f.ttf", hash, None, size) else {
                panic!("{hash:?} {size}");
            };
            assert!(reason.contains("f.ttf"), "{reason}");
        }
    }

    #[test]
    fn still_keys_follow_content_and_only_the_assets_it_names() {
        assert_ne!(content_key(["ab", "c"]), content_key(["a", "bc"]));
        assert_eq!(content_key(["a"]), content_key(["a"]));
        let docs = ["{\"background\":\"assets/bg.png\"}", "{}"];
        let named = |hash| {
            referenced_assets(
                &docs,
                [("assets/bg.png", hash), ("assets/x.png", "9")].into_iter(),
            )
        };
        assert_eq!(named("1"), "assets/bg.png=1\n");
        assert_ne!(
            content_key([named("1").as_str()]),
            content_key([named("2").as_str()])
        );
    }

    #[test]
    fn still_cache_reuses_content_and_stays_bounded() {
        let mut cache = StillCache::default();
        assert_eq!(plan_still(&mut cache, "k", None), StillPlan::Render);
        cache.insert("k".into(), vec![1, 2]);
        assert_eq!(
            plan_still(&mut cache, "k", None),
            StillPlan::Cached(vec![1, 2])
        );
        assert_eq!(plan_still(&mut cache, "k", Some("k")), StillPlan::Unchanged);
        assert_eq!(
            plan_still(&mut cache, "k", Some("old")),
            StillPlan::Cached(vec![1, 2])
        );
        // Same key twice is counted once.
        cache.insert("k".into(), vec![3]);
        assert_eq!(cache.bytes, 1);
        for index in 0..40 {
            cache.insert(format!("big{index}"), vec![0; 120 * 1024]);
            cache.get("k");
        }
        assert!(cache.bytes <= STILL_CACHE_BYTES);
        assert!(cache.get("k").is_some(), "recently used entries survive");
        assert!(cache.get("big0").is_none());
    }

    #[test]
    fn still_requests_name_a_moment_or_a_screen() {
        let assets = AssetIndex::from_paths(Vec::<String>::new());
        let parse = |value| parse_still(&value, &assets);
        let moment = parse(json!({"scene": "s", "step": "l1", "large": true})).unwrap();
        assert_eq!(
            moment,
            StillRequest {
                subject: StillSubject::Moment {
                    scene: "s".into(),
                    step: Some("l1".into()),
                    lead_in: Vec::new(),
                },
                theme: None,
                large: true
            }
        );
        assert_eq!(
            parse(json!({"scene": "s", "exit": true})).unwrap().subject,
            StillSubject::ExitChoice {
                scene: "s".into(),
                lead_in: Vec::new()
            }
        );
        // `lead_in` (still_lead_in_version): the scenes leading in, oldest first.
        assert_eq!(
            parse(json!({"scene": "c", "step": "l1", "lead_in": ["a", "b"]}))
                .unwrap()
                .subject,
            StillSubject::Moment {
                scene: "c".into(),
                step: Some("l1".into()),
                lead_in: vec!["a".into(), "b".into()],
            }
        );
        assert_eq!(
            parse(json!({"scene": "c", "exit": true, "lead_in": ["a"]}))
                .unwrap()
                .subject,
            StillSubject::ExitChoice {
                scene: "c".into(),
                lead_in: vec!["a".into()]
            }
        );
        assert!(parse(json!({"scene": "c", "lead_in": "a"})).is_err());
        assert!(parse(json!({"scene": "c", "lead_in": [1]})).is_err());
        let screen = |screen, state| StillSubject::Screen { screen, state };
        assert_eq!(
            parse(json!({"screen": "pause"})).unwrap().subject,
            screen(PreviewScreen::Pause, PreviewGameState::Normal)
        );
        assert_eq!(
            parse(json!({"screen": "game", "state": "choice"}))
                .unwrap()
                .subject,
            screen(PreviewScreen::Game, PreviewGameState::Choice)
        );
        assert!(parse(json!({"screen": "nope"})).is_err());
        assert!(parse(json!({"screen": "game", "state": "nope"})).is_err());
    }

    #[test]
    fn a_still_theme_is_checked_like_a_swapped_one() {
        let assets = AssetIndex::from_paths(["assets/bg.png".to_string()]);
        let parse = |theme| parse_still(&json!({"screen": "title", "theme": theme}), &assets);
        assert_eq!(parse(json!(null)).unwrap().theme, Some(Theme::default()));
        let mut theme = Theme::default();
        theme.title.background = Some("assets/bg.png".into());
        let value = serde_json::to_value(&theme).unwrap();
        assert_eq!(parse(value).unwrap().theme, Some(theme.clone()));
        theme.title.background = Some("assets/gone.png".into());
        assert!(parse(serde_json::to_value(&theme).unwrap()).is_err());
        assert!(parse(json!({"bogus": 1})).is_err());
    }
}
