//! wasm-bindgen bridge for the editor mock: real `vn-core` validation in the
//! browser, with no filesystem access.
//!
//! JS contract (see `spec/editor` §3.4):
//! - `validate_project(project_json, assets) -> string`
//! - `validate_project_with_credit_context(project_json, theme_json, assets, animations_json, screens_json) -> string`
//! - `validate_theme(theme_json, assets) -> string`
//!
//! Success returns a JSON array of `Issue` (empty = clean); bad input returns
//! `{"error": "..."}` instead of throwing/panicking.

use serde_json::json;
use vn_core::screens::Screens;
use vn_core::theme;
use vn_core::{validate, AssetIndex, Project};

/// Validate a wire `Project` (`{meta, characters, scenes}`) against asset paths.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn validate_project(project_json: &str, assets: Vec<String>) -> String {
    let project: Project = match serde_json::from_str(project_json) {
        Ok(project) => project,
        Err(error) => return error_json(error),
    };
    let index = AssetIndex::from_paths(assets);
    match serde_json::to_string(&validate(&project, &index)) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

/// Like [`validate_project`], with the credit context (format v10): the
/// theme's fonts with licence files and each animation's parts need no credit
/// entry of their own. `theme_json` may be `""`/`"null"`; `animations_json`
/// maps `.anim.json` paths to their text (`{}` for none).
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn validate_project_with_credit_context(
    project_json: &str,
    theme_json: &str,
    assets: Vec<String>,
    animations_json: &str,
    screens_json: &str,
) -> String {
    let project: Project = match serde_json::from_str(project_json) {
        Ok(project) => project,
        Err(error) => return error_json(error),
    };
    let text = theme_json.trim();
    // A broken theme is reported by `validate_theme`; here it credits nothing.
    let theme = if text.is_empty() || text == "null" {
        None
    } else {
        theme::Theme::from_json(text).ok()
    };
    let animations: std::collections::BTreeMap<String, String> =
        match serde_json::from_str(if animations_json.trim().is_empty() {
            "{}"
        } else {
            animations_json
        }) {
            Ok(animations) => animations,
            Err(error) => return error_json(error),
        };
    let mut index = AssetIndex::from_paths(assets);
    vn_core::credits::add_credit_context(&mut index, theme.as_ref(), &animations);
    // Files screens.json uses count as used; a broken one is reported by
    // `validate_screens`.
    let screens_text = screens_json.trim();
    if !screens_text.is_empty() && screens_text != "null" {
        if let Ok(screens) = Screens::from_json(screens_text) {
            index.mark_used(vn_core::screens::screens_asset_paths(&screens));
        }
    }
    match serde_json::to_string(&validate(&project, &index)) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

/// Letters the game's fonts lack, as validation issues (`vn_core::letters`).
/// `game_json` and `second_json` are the letters of the default and the second
/// font as `[[first, last], …]` code point pairs. The theme's own font files
/// are not read here. Used by the browser mock; the editor reads the fonts.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn check_letters(
    project_json: &str,
    theme_json: &str,
    screens_json: &str,
    game_json: &str,
    second_json: &str,
) -> String {
    use vn_core::letters::{GameLetters, LetterSet};
    let letters = |json: &str| {
        serde_json::from_str::<Vec<(u32, u32)>>(json).map(|ranges| LetterSet::from_ranges(&ranges))
    };
    let (project, game, second) = match (
        serde_json::from_str::<Project>(project_json),
        letters(game_json),
        letters(second_json),
    ) {
        (Ok(project), Ok(game), Ok(second)) => (project, game, second),
        (Err(error), ..) | (_, Err(error), _) | (.., Err(error)) => return error_json(error),
    };
    // A broken theme or screens file is reported by its own validator.
    let theme = theme::Theme::from_json(theme_json).unwrap_or_default();
    let screens = Screens::from_json(screens_json).ok();
    let letters = GameLetters {
        game: Some(game),
        second: Some(second),
        ..GameLetters::default()
    };
    let report = vn_core::letters::check(&project, &theme, screens.as_ref(), &letters, "");
    serde_json::to_string(&report.issues).unwrap_or_else(error_json)
}

/// How long a sound file plays, in milliseconds; `None` when it can't be read.
/// Used by the browser mock; the editor reads the files itself.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn audio_length_ms(bytes: &[u8], extension: &str) -> Option<f64> {
    vn_core::audio_length::audio_duration_ms(bytes, Some(extension))
}

/// What a font's licence text says: author and licence, as an `AssetCredit`.
/// Used by the browser mock; the editor reads the files itself.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn font_licence_credit(text: &str) -> String {
    serde_json::to_string(&vn_core::credits::font_licence_credit(text)).unwrap_or_else(error_json)
}

/// The project with its theme's fonts credited. `licences_json` tells what
/// each licence file says: `{path: AssetCredit}`.
fn credited<'a>(
    project: &'a Project,
    theme: Option<&theme::Theme>,
    licences_json: &str,
) -> std::borrow::Cow<'a, Project> {
    let licences = serde_json::from_str(licences_json).unwrap_or_default();
    vn_core::credits::with_font_credits(project, theme, &licences)
}

/// The `licenses/CREDITS.md` export generates from the project's asset
/// credits and the theme's fonts, with `hand_written` (the credits file text) as "Other notes";
/// `None` when no entry has data (export copies the hand-written file then).
/// The browser mock records it for each export, like the native exporter writes it.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn credits_markdown(
    project_json: &str,
    theme_json: &str,
    licences_json: &str,
    hand_written: Option<String>,
) -> Option<String> {
    let project: Project = serde_json::from_str(project_json).ok()?;
    let theme = theme::Theme::from_json(theme_json).ok();
    let project = credited(&project, theme.as_ref(), licences_json);
    vn_core::credits::credits_markdown(&project, hand_written.as_deref())
}

/// The `asset_credits.json` text the exporter packs for the in-game asset
/// authors page; the editor preview sends it with each swap. `None` when the
/// theme leaves the page off, nothing is listed, or the input is invalid.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn asset_credits_screen(
    project_json: &str,
    theme_json: &str,
    licences_json: &str,
) -> Option<String> {
    let project: Project = serde_json::from_str(project_json).ok()?;
    let text = theme_json.trim();
    if text.is_empty() || text == "null" {
        return None;
    }
    let theme = vn_core::theme::Theme::from_json(text).ok()?;
    let project = credited(&project, Some(&theme), licences_json);
    vn_core::credits::asset_credits_screen(&project, Some(&theme))
}

/// The credits page (`CreditSection` JSON: title, headings, lines) the player
/// appends for an `asset_credits.json` text, with the theme's words. Used by
/// the browser mock player, which draws what the real player draws.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn asset_credits_page(asset_credits_json: &str, theme_json: &str) -> Option<String> {
    let screen = vn_core::credits::parse_asset_credits_screen(asset_credits_json).ok()?;
    let text = theme_json.trim();
    let theme = if text.is_empty() || text == "null" {
        vn_core::theme::Theme::default()
    } else {
        vn_core::theme::Theme::from_json(text).ok()?
    };
    serde_json::to_string(&vn_core::credits::asset_credits_page(&screen, &theme)).ok()
}

/// The theme an older preview player can read: `gates_behind_json` is
/// `PreviewInfo.theme_gates_behind`. Returns `{ theme, left_out }`, with the
/// gates of the settings the preview doesn't show in table order.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn theme_for_player(theme_json: &str, gates_behind_json: &str) -> String {
    let behind = match serde_json::from_str(gates_behind_json) {
        Ok(behind) => behind,
        Err(error) => return error_json(error),
    };
    let for_player = vn_core::theme_gates::theme_for_player(theme_json, &behind);
    serde_json::to_string(&for_player).unwrap_or_else(error_json)
}

/// The gates of the theme (`gate` → newest version), in the order of the
/// preview's note.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn theme_gates() -> String {
    let gates: Vec<_> = vn_core::theme_gates::THEME_GATES
        .iter()
        .map(|row| json!({ "gate": row.gate, "version": row.version }))
        .collect();
    json!(gates).to_string()
}

/// Validate `theme.json` text (`""` or `"null"` means no theme) against assets.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn validate_theme(theme_json: &str, assets: Vec<String>) -> String {
    let text = theme_json.trim();
    if text.is_empty() || text == "null" {
        return "[]".to_string();
    }
    let theme = match theme::Theme::from_json(text) {
        Ok(theme) => theme,
        Err(error) => {
            return serde_json::to_string(&[theme::parse_error_issue_for(&error)])
                .unwrap_or_else(|_| "[]".into())
        }
    };
    let index = AssetIndex::from_paths(assets);
    match serde_json::to_string(&theme::validate(&theme, &index)) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

/// Validate `screens.json` text against the project variables/conditions and
/// asset paths. Empty or `"null"` means no screens file (`[]`).
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn validate_screens(screens_json: &str, project_json: &str, assets: Vec<String>) -> String {
    let text = screens_json.trim();
    if text.is_empty() || text == "null" {
        return "[]".to_string();
    }
    let screens = match Screens::from_json(text) {
        Ok(screens) => screens,
        Err(error) => return error_json(error),
    };
    let project: Project = match serde_json::from_str(project_json) {
        Ok(project) => project,
        Err(error) => return error_json(error),
    };
    let index = AssetIndex::from_paths(assets);
    match serde_json::to_string(&vn_core::screens::validate(&screens, &project, &index)) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

/// Canonical `screens.json` writer (omits defaults; reuses `Screens::to_json`).
/// Empty/`"null"` returns `"null"`; invalid input returns `{"error": "..."}`.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn canonical_screens(screens_json: &str) -> String {
    let text = screens_json.trim();
    if text.is_empty() || text == "null" {
        return "null".to_string();
    }
    match Screens::from_json(text).and_then(|screens| screens.to_json()) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

/// Visual state at a step for the editor's still preview (see `spec/editor`).
/// `lead_in`: the scenes leading into `scene`, oldest first, each `scene`,
/// `scene:step` or `scene:step:view` (`LeadIn`); the scene opens on the stage
/// they leave (empty: a clean stage). `all_answers`: the state for
/// the editing frame, where a choice offers every answer and `hidden_options`
/// lists the ones the player would not see (`editing_state_from`).
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn visual_state_at(
    project_json: &str,
    scene: &str,
    step_index: u32,
    lead_in: Vec<String>,
    all_answers: bool,
) -> String {
    let project: Project = match serde_json::from_str(project_json) {
        Ok(project) => project,
        Err(error) => return error_json(error),
    };
    let chain: Vec<&str> = lead_in.iter().map(String::as_str).collect();
    let start = match vn_core::story::carried_visual(&project, &chain) {
        Ok(start) => start,
        Err(error) => return error_json(error),
    };
    let step = step_index as usize;
    let found = if all_answers {
        vn_core::story::editing_state_from(&project, scene, step, start.as_ref())
    } else {
        vn_core::story::visual_state_from(&project, scene, step, start.as_ref())
    };
    let state = match found {
        Ok(state) => state,
        Err(error) => return error_json(error),
    };
    let mut visual = match serde_json::to_value(&state.visual) {
        Ok(value) => value,
        Err(error) => return error_json(error),
    };
    if let (Some(current), Some(resolved)) = (
        visual
            .get_mut("current_line")
            .and_then(serde_json::Value::as_object_mut),
        state.visual.current_line.as_ref(),
    ) {
        current.insert(
            "presentation".into(),
            serde_json::to_value(resolved.presentation).unwrap_or_default(),
        );
        current.insert(
            "caption_style".into(),
            serde_json::to_value(&resolved.caption_style).unwrap_or_default(),
        );
    }
    let mut line = match serde_json::to_value(&state.line) {
        Ok(value) => value,
        Err(error) => return error_json(error),
    };
    if let (Some(object), Some(resolved)) = (line.as_object_mut(), state.line.as_ref()) {
        object.insert(
            "presentation".into(),
            serde_json::to_value(resolved.presentation).unwrap_or_default(),
        );
        object.insert(
            "caption_style".into(),
            serde_json::to_value(&resolved.caption_style).unwrap_or_default(),
        );
    }
    let choice: Vec<serde_json::Value> = state
        .choice
        .unwrap_or_default()
        .into_iter()
        .map(|option| json!({"text": option.text, "target": option.target}))
        .collect();
    json!({
        "scene": state.scene,
        "step": state.step,
        "visual": visual,
        "line": line,
        "choice": choice,
        "choice_options": state.choice_options,
        "hidden_options": state.hidden_options,
        "assumed": state.assumed,
        "finished": state.finished,
    })
    .to_string()
}

/// Whether the step shows different backgrounds or characters after the ways
/// in `chains_json` (a list of `lead_in` lists): `true`, `false` or an error
/// object (`lead_ins_differ`).
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn lead_ins_differ(
    project_json: &str,
    scene: &str,
    step_index: u32,
    chains_json: &str,
) -> String {
    let project: Project = match serde_json::from_str(project_json) {
        Ok(project) => project,
        Err(error) => return error_json(error),
    };
    let chains: Vec<Vec<&str>> = match serde_json::from_str(chains_json) {
        Ok(chains) => chains,
        Err(error) => return error_json(error),
    };
    match vn_core::story::lead_ins_differ(&project, scene, step_index as usize, &chains) {
        Ok(differ) => differ.to_string(),
        Err(error) => error_json(error),
    }
}

/// The stage "Play from here" starts on at `step_id` of `scene` (empty: the
/// scene's start), on the stage the scenes in `lead_in` left (the chain the
/// still gets; `play_start_state`, the player's own start), for the browser
/// mock's player: `{"step": n, "background": .., "sprites": [ids in draw
/// order], "music": ..}`.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn play_start_stage(
    project_json: &str,
    scene: &str,
    step_id: &str,
    lead_in: Vec<String>,
) -> String {
    let project: Project = match serde_json::from_str(project_json) {
        Ok(project) => project,
        Err(error) => return error_json(error),
    };
    let index = if step_id.is_empty() {
        Some(0)
    } else {
        project
            .scene(scene)
            .and_then(|found| found.steps.iter().position(|step| step.id() == step_id))
    };
    let Some(index) = index else {
        return error_json(format!("unknown step `{step_id}` in scene `{scene}`"));
    };
    let chain: Vec<&str> = lead_in.iter().map(String::as_str).collect();
    let state = match vn_core::story::play_start_state(&project, scene, index, &chain) {
        Ok(state) => state,
        Err(error) => return error_json(error),
    };
    let sprites: Vec<&str> = state
        .visual
        .sprites_in_draw_order()
        .into_iter()
        .map(|(id, _)| id)
        .collect();
    json!({
        "step": state.step,
        "background": state.visual.background,
        "sprites": sprites,
        "music": state.visual.music.as_ref().map(|music| music.asset.clone()),
    })
    .to_string()
}

/// Validate an animation sidecar; `dims_json` is `[[w,h], ...]` or empty.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn validate_animation_sidecar(path: &str, json: &str, dims_json: &str) -> String {
    let dims: Option<Vec<(u32, u32)>> = if dims_json.trim().is_empty() {
        None
    } else {
        match serde_json::from_str(dims_json) {
            Ok(dims) => Some(dims),
            Err(error) => return error_json(error),
        }
    };
    match serde_json::to_string(&vn_core::animation::validate_animation_with_dims(
        path,
        json,
        dims.as_deref(),
    )) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

fn parse_theme_and_screens(
    theme_json: &str,
    screens_json: &str,
) -> Result<(theme::Theme, Option<Screens>), String> {
    let theme_text = theme_json.trim();
    let theme = if theme_text.is_empty() || theme_text == "null" {
        theme::Theme::default()
    } else {
        theme::Theme::from_json(theme_text).map_err(|error| error.to_string())?
    };
    let screens_text = screens_json.trim();
    let screens = if screens_text.is_empty() || screens_text == "null" {
        None
    } else {
        Some(Screens::from_json(screens_text).map_err(|error| error.to_string())?)
    };
    Ok((theme, screens))
}

/// Resolve the editor's visual element registry for a theme and optional
/// `screens.json` (`""`/`"null"` means no screens file). Returns a JSON array.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn visual_elements(theme_json: &str, screens_json: &str) -> String {
    let (theme, screens) = match parse_theme_and_screens(theme_json, screens_json) {
        Ok(parsed) => parsed,
        Err(error) => return error_json(error),
    };
    match serde_json::to_string(&vn_core::visual_elements::visual_elements(
        &theme,
        screens.as_ref(),
    )) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

/// Resolve one visual element by its stable id, or `"null"` when unknown.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn visual_element(element_id: &str, theme_json: &str, screens_json: &str) -> String {
    let (theme, screens) = match parse_theme_and_screens(theme_json, screens_json) {
        Ok(parsed) => parsed,
        Err(error) => return error_json(error),
    };
    match vn_core::visual_elements::visual_element(element_id, &theme, screens.as_ref()) {
        Some(element) => match serde_json::to_string(&element) {
            Ok(json) => json,
            Err(error) => error_json(error),
        },
        None => "null".to_string(),
    }
}

fn parse_theme_input(theme_json: &str) -> Result<theme::Theme, String> {
    let text = theme_json.trim();
    if text.is_empty() || text == "null" {
        Ok(theme::Theme::default())
    } else {
        theme::Theme::from_json(text).map_err(|error| error.to_string())
    }
}

/// Parse and validate a `.vnstyle.json` style preset; returns canonical style
/// JSON or `{"error": "...", "code": "style.too_large"|"style.forbidden_key"|"style.parse"}`.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn parse_style(style_json: &str) -> String {
    match vn_core::style::StylePreset::from_json(style_json) {
        Ok(preset) => preset.to_json().unwrap_or_else(error_json),
        Err(error) => {
            let code = match error {
                vn_core::FormatError::StyleTooLarge { .. } => "style.too_large",
                vn_core::FormatError::StyleForbiddenKey { .. } => "style.forbidden_key",
                _ => "style.parse",
            };
            serde_json::to_string(&json!({ "error": error.to_string(), "code": code }))
                .unwrap_or_else(|_| error_json(error))
        }
    }
}

/// Validate a style preset against project asset paths (merged over the
/// default theme); returns a JSON array of Issues or `{"error": "..."}`.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn validate_style(style_json: &str, assets: Vec<String>) -> String {
    let preset = match vn_core::style::StylePreset::from_json(style_json) {
        Ok(preset) => preset,
        Err(error) => return error_json(error),
    };
    let index = AssetIndex::from_paths(assets);
    match vn_core::style::validate_style_preset(&preset, &index) {
        Ok(applied) => serde_json::to_string(&applied.issues).unwrap_or_else(error_json),
        Err(error) => error_json(error),
    }
}

/// Merge a style preset over a theme and validate the result. Returns
/// `{"theme": <Theme>, "issues": [Issue, ...], "kept": [field, ...],
/// "replaced": [field, ...]}` or `{"error": "..."}`. `kept`/`replaced` name
/// the artist's own files (title background, logo, fonts…) the style leaves
/// or swaps for its own. `previous_json`: the style the theme wears now, if
/// known; the files it brought are not the artist's.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn merge_style(
    style_json: &str,
    theme_json: &str,
    assets: Vec<String>,
    previous_json: Option<String>,
) -> String {
    let preset = match vn_core::style::StylePreset::from_json(style_json) {
        Ok(preset) => preset,
        Err(error) => return error_json(error),
    };
    // The style the theme wears now: the files it brought are its, not the artist's.
    let previous = match previous_json
        .as_deref()
        .map(vn_core::style::StylePreset::from_json)
    {
        None => None,
        Some(Ok(previous)) => Some(previous),
        Some(Err(error)) => return error_json(error),
    };
    let base = match parse_theme_input(theme_json) {
        Ok(theme) => theme,
        Err(error) => return error_json(error),
    };
    let index = AssetIndex::from_paths(assets);
    match vn_core::style::apply_style_preset_after(&base, &preset, previous.as_ref(), &index) {
        Ok(applied) => json!({
            "theme": applied.theme,
            "issues": applied.issues,
            "kept": applied.kept,
            "replaced": applied.replaced,
        })
        .to_string(),
        Err(error) => error_json(error),
    }
}

/// The built-in style a changed or earlier look comes from (#82baaisc):
/// `{"origin": {id, edited, update?: {theme, kept}} | null}`.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn style_origin(theme_json: &str) -> String {
    match parse_theme_input(theme_json) {
        Ok(theme) => json!({ "origin": vn_core::style_versions::style_origin(&theme) }).to_string(),
        Err(error) => error_json(error),
    }
}

/// Export a theme's non-default look delta as a style patch object.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn style_patch(theme_json: &str) -> String {
    let theme = match parse_theme_input(theme_json) {
        Ok(theme) => theme,
        Err(error) => return error_json(error),
    };
    match vn_core::style::style_patch_from_theme(&theme) {
        Ok(patch) => serde_json::to_string(&patch).unwrap_or_else(error_json),
        Err(error) => error_json(error),
    }
}

/// Current theme version written into new `.vnstyle.json` metadata.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn current_theme_version() -> u32 {
    vn_core::theme::THEME_VERSION
}

/// The six bundled CC0 style presets as a JSON array.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn bundled_style_presets() -> String {
    serde_json::to_string(&vn_core::style::bundled_presets()).unwrap_or_else(error_json)
}

/// A new project's starter words in the editor's language: the first scene's
/// title and the theme JSON (QA D1). The mock's `projectCreate` uses it so the
/// browser editor makes the same project as the desktop one.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn starter_project(lang: &str, base_width: u32, base_height: u32) -> String {
    let theme = vn_core::starter::starter_theme(lang, base_width, base_height);
    match theme.to_json() {
        Ok(theme_json) => json!({
            "scene_title": vn_core::starter::starter_scene_title(lang),
            "theme": serde_json::from_str::<serde_json::Value>(&theme_json).unwrap_or_default(),
        })
        .to_string(),
        Err(error) => error_json(error),
    }
}

fn parse_screens_input(screens_json: &str) -> Result<Screens, String> {
    let text = screens_json.trim();
    if text.is_empty() || text == "null" {
        Ok(Screens::default())
    } else {
        Screens::from_json(text).map_err(|error| error.to_string())
    }
}

macro_rules! palette_json {
    ($result:expr) => {{
        let result: Result<_, String> = $result;
        match result {
            Ok(value) => serde_json::to_string(&value).unwrap_or_else(error_json),
            Err(error) => error_json(error),
        }
    }};
}

/// Insert a new splash message; returns `ScreensInsertion` JSON or `{"error"}`.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_splash(screens_json: &str) -> String {
    let screens = match parse_screens_input(screens_json) {
        Ok(screens) => screens,
        Err(error) => return error_json(error),
    };
    palette_json!(Ok(vn_core::palette::insert_splash(&screens)))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_help_section(screens_json: &str) -> String {
    let screens = match parse_screens_input(screens_json) {
        Ok(screens) => screens,
        Err(error) => return error_json(error),
    };
    palette_json!(Ok(vn_core::palette::insert_help_section(&screens)))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_help_row(screens_json: &str, section_index: u32) -> String {
    let screens = match parse_screens_input(screens_json) {
        Ok(screens) => screens,
        Err(error) => return error_json(error),
    };
    palette_json!(vn_core::palette::insert_help_row(
        &screens,
        section_index as usize,
    ))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_credit_page(screens_json: &str) -> String {
    let screens = match parse_screens_input(screens_json) {
        Ok(screens) => screens,
        Err(error) => return error_json(error),
    };
    palette_json!(Ok(vn_core::palette::insert_credit_page(&screens)))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_credit_block(screens_json: &str, page_index: u32) -> String {
    let screens = match parse_screens_input(screens_json) {
        Ok(screens) => screens,
        Err(error) => return error_json(error),
    };
    palette_json!(vn_core::palette::insert_credit_block(
        &screens,
        page_index as usize,
    ))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_jukebox_track(screens_json: &str, asset: &str) -> String {
    let screens = match parse_screens_input(screens_json) {
        Ok(screens) => screens,
        Err(error) => return error_json(error),
    };
    palette_json!(vn_core::palette::insert_jukebox_track(&screens, asset))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_achievement(screens_json: &str) -> String {
    let screens = match parse_screens_input(screens_json) {
        Ok(screens) => screens,
        Err(error) => return error_json(error),
    };
    palette_json!(Ok(vn_core::palette::insert_achievement(&screens)))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_title_decoration(theme_json: &str) -> String {
    let theme = match parse_theme_input(theme_json) {
        Ok(theme) => theme,
        Err(error) => return error_json(error),
    };
    palette_json!(Ok(vn_core::palette::insert_title_decoration(&theme)))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_menu_chrome_decoration(theme_json: &str) -> String {
    let theme = match parse_theme_input(theme_json) {
        Ok(theme) => theme,
        Err(error) => return error_json(error),
    };
    palette_json!(Ok(vn_core::palette::insert_menu_chrome_decoration(&theme)))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_title_button(theme_json: &str, action: &str) -> String {
    let theme = match parse_theme_input(theme_json) {
        Ok(theme) => theme,
        Err(error) => return error_json(error),
    };
    let Some(action) = vn_core::palette::title_action_from_key(action) else {
        return error_json(format!("unknown title button action `{action}`"));
    };
    palette_json!(Ok(vn_core::palette::insert_title_button(&theme, action)))
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn insert_quick_button(theme_json: &str, action: &str) -> String {
    let theme = match parse_theme_input(theme_json) {
        Ok(theme) => theme,
        Err(error) => return error_json(error),
    };
    let Some(action) = vn_core::palette::quick_action_from_key(action) else {
        return error_json(format!("unknown quick button action `{action}`"));
    };
    palette_json!(Ok(vn_core::palette::insert_quick_button(&theme, action)))
}

/// Plain "not supported yet" notice for palette kinds that need a format bump.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn palette_not_supported(kind: &str) -> String {
    palette_json!(Ok(vn_core::palette::not_supported_yet(kind)))
}

/// Stable issue-code manifest for the editor text/target guards.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn issue_code_manifest() -> String {
    serde_json::to_string(&vn_core::issues::issue_code_manifest()).unwrap_or_else(error_json)
}

/// Stable non-issue host/error code manifest for the presenter parity guard.
/// Field inventory of Theme/Screens used by the settings catalog guard.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn settings_field_schema() -> String {
    vn_core::settings_schema::settings_field_schema_json()
}

#[wasm_bindgen::prelude::wasm_bindgen]
pub fn app_error_code_manifest() -> String {
    serde_json::to_string(&vn_core::issues::app_error_code_manifest()).unwrap_or_else(error_json)
}

/// Codes allowed to fall back to a `none` target when no concrete path exists.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn none_target_exceptions() -> String {
    serde_json::to_string(vn_core::issues::NONE_TARGET_EXCEPTIONS).unwrap_or_else(error_json)
}

fn resolved_transition_json(resolved: vn_core::transitions::ResolvedTransition) -> String {
    json!({
        "kind": resolved.kind,
        "duration_ms": resolved.duration_ms,
        "easing": resolved.easing,
        "direction": resolved.direction,
        "color": resolved.color,
        "phase": resolved.phase,
        "scale_from": resolved.scale_from,
        "scale_to": resolved.scale_to,
        "skippable": resolved.skippable,
        "wait": resolved.wait,
    })
    .to_string()
}

/// Resolve transition patches (JSON array of project Transition objects/nulls)
/// and an optional theme default patch via core `transitions::resolve`.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn resolve_transition(patches_json: &str, theme_default_json: &str) -> String {
    let patches: Vec<Option<vn_core::Transition>> = match serde_json::from_str(patches_json) {
        Ok(value) => value,
        Err(error) => return error_json(error),
    };
    let theme: Option<vn_core::Transition> =
        if theme_default_json.trim().is_empty() || theme_default_json.trim() == "null" {
            None
        } else {
            match serde_json::from_str(theme_default_json) {
                Ok(Some(value)) => Some(value),
                Ok(None) => None,
                Err(error) => return error_json(error),
            }
        };
    let refs: Vec<Option<&vn_core::Transition>> = patches.iter().map(|p| p.as_ref()).collect();
    let resolved = vn_core::transitions::resolve(&refs, theme.as_ref());
    resolved_transition_json(resolved)
}

/// Validate present fields of a project transition patch in a context
/// (scene/background/show/hide/move/expression/insert).
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn validate_transition(patch_json: &str, context: &str) -> String {
    use vn_core::transitions::TransitionContext;
    let patch: vn_core::Transition = if patch_json.trim().is_empty() || patch_json.trim() == "null"
    {
        vn_core::Transition::default()
    } else {
        match serde_json::from_str(patch_json) {
            Ok(value) => value,
            Err(error) => return error_json(error),
        }
    };
    let ctx = match context {
        "scene" => TransitionContext::Scene,
        "background" => TransitionContext::Background,
        "show" => TransitionContext::Show,
        "hide" => TransitionContext::Hide,
        "move" => TransitionContext::Move,
        "expression" => TransitionContext::Expression,
        "insert" => TransitionContext::Insert,
        _ => return error_json(format!("unknown transition context `{context}`")),
    };
    let problems: Vec<serde_json::Value> = vn_core::transitions::validate(&patch, ctx)
        .into_iter()
        .map(|problem| {
            json!({
                "reason": problem.reason,
                "message": problem.message,
                "value": problem.value,
            })
        })
        .collect();
    serde_json::to_string(&problems).unwrap_or_else(error_json)
}

/// Theme transitions category patch (or the insert fallback: theme show with
/// built-in fade 200 only when there is no theme); JSON project Transition.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn transition_theme_patch(theme_json: &str, category: &str) -> String {
    let text = theme_json.trim();
    let theme = if text.is_empty() || text == "null" {
        None
    } else {
        match vn_core::theme::Theme::from_json(text) {
            Ok(theme) => Some(theme),
            Err(error) => return error_json(error),
        }
    };
    let patch = if category == "insert" {
        let show = theme
            .as_ref()
            .and_then(|t| vn_core::transitions::theme_category_patch(&t.transitions, "show"));
        vn_core::transitions::insert_fallback(show.as_ref())
    } else {
        match theme
            .as_ref()
            .and_then(|t| vn_core::transitions::theme_category_patch(&t.transitions, category))
        {
            Some(patch) => patch,
            None => return "null".to_string(),
        }
    };
    serde_json::to_string(&patch).unwrap_or_else(error_json)
}

/// Core info hint for a raw animated GIF (`animated_gif_hint`), as JSON Issue.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn animated_gif_hint(path: &str, frames: u32) -> String {
    match serde_json::to_string(&vn_core::animation::animated_gif_hint(path, frames)) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

/// Parse rich text leniently into runs, controls, tags, plain text and
/// diagnostics with source spans. Always returns JSON for the editor.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn parse_rich_text(text: &str) -> String {
    match serde_json::to_string(&vn_core::rich::parse(text)) {
        Ok(json) => json,
        Err(error) => error_json(error),
    }
}

/// Validate rich text: `choice` rejects timing control tags; `font_choices`
/// are extra player-choice ids allowed in `{font=...}`.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn validate_rich_text(text: &str, choice: bool, font_choices: Vec<String>) -> String {
    let mut fonts = vn_core::rich::default_fonts();
    fonts.extend(font_choices);
    let issues: Vec<serde_json::Value> = vn_core::rich::validate_text(text, choice, Some(&fonts))
        .into_iter()
        .map(|issue| {
            json!({
                "kind": issue.kind.as_str(),
                "severity": "error",
                "message": issue.message,
                "params": issue.params,
            })
        })
        .collect();
    serde_json::to_string(&issues).unwrap_or_else(error_json)
}

fn error_json(message: impl std::fmt::Display) -> String {
    json!({ "error": message.to_string() }).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credits_markdown_is_the_exporter_text() {
        let project = r#"{"meta":{"format_version":10,"title":"T","start_scene":"s","assets":{"assets/images/a.png":{"licence":"cc_by","author":"Jane"}}},"characters":{},"scenes":{"s":{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}}}"#;
        let parsed: Project = serde_json::from_str(project).unwrap();
        let text = credits_markdown(project, "null", "{}", Some("Thanks.".into())).unwrap();
        assert_eq!(
            Some(text.clone()),
            vn_core::credits::credits_markdown(&parsed, Some("Thanks."))
        );
        assert!(text.contains("- assets/images/a.png — Jane"), "{text}");
        assert!(text.ends_with("## Other notes\n\nThanks.\n"), "{text}");
        let none = project.replace(
            r#","assets":{"assets/images/a.png":{"licence":"cc_by","author":"Jane"}}"#,
            "",
        );
        assert_eq!(credits_markdown(&none, "null", "{}", None), None);
        assert_eq!(credits_markdown("not json", "null", "{}", None), None);
    }

    #[test]
    fn asset_credits_screen_is_the_exporter_file() {
        let project = r#"{"meta":{"format_version":10,"title":"T","start_scene":"s","assets":{"assets/images/a.png":{"licence":"cc_by","author":"Jane"}}},"characters":{},"scenes":{"s":{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}}}"#;
        let on = r#"{"theme_version":4,"extras":{"credits":{"asset_credits":true}}}"#;
        let parsed: Project = serde_json::from_str(project).unwrap();
        let theme = vn_core::theme::Theme::from_json(on).unwrap();
        let text = asset_credits_screen(project, on, "{}").unwrap();
        assert_eq!(
            Some(text.clone()),
            vn_core::credits::asset_credits_screen(&parsed, Some(&theme))
        );
        assert!(text.contains(r#""author": "Jane""#), "{text}");
        assert_eq!(
            asset_credits_screen(project, r#"{"theme_version":4}"#, "{}"),
            None
        );
        assert_eq!(asset_credits_screen(project, "null", "{}"), None);
        assert_eq!(asset_credits_screen("not json", on, "{}"), None);

        let page: serde_json::Value =
            serde_json::from_str(&asset_credits_page(&text, "null").unwrap()).unwrap();
        assert_eq!(page["title"], "Asset credits");
        assert_eq!(page["sections"][0]["heading"], "CC BY 4.0");
        assert_eq!(page["sections"][0]["body"], "a — Jane");
        assert_eq!(asset_credits_page("{}", "null"), None);
    }

    #[test]
    fn credit_context_counts_theme_fonts_and_animation_parts_as_credited() {
        let project = r#"{"meta":{"format_version":10,"title":"T","start_scene":"s","assets":{"assets/images/run.anim.json":{"licence":"own"}}},"characters":{},"scenes":{"s":{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}}}"#;
        let assets = vec![
            "assets/fonts/Game.ttf".to_string(),
            "assets/fonts/Game-LICENSE.txt".to_string(),
            "assets/images/run.anim.json".to_string(),
            "assets/images/run/0001.png".to_string(),
        ];
        let codes = |json: String| -> Vec<String> {
            let issues: Vec<vn_core::Issue> = serde_json::from_str(&json).unwrap();
            issues.iter().map(|issue| issue.code()).collect()
        };
        // Nothing in the story uses the font or the frame: no warning.
        assert!(codes(validate_project(project, assets.clone())).is_empty());
        let theme = r#"{"theme_version":4,"fonts":{"dialogue":{"path":"assets/fonts/Game.ttf","license":"assets/fonts/Game-LICENSE.txt"}}}"#;
        let animations = r#"{"assets/images/run.anim.json":"{\"source\":{\"frames\":[\"assets/images/run/0001.png\"]}}"}"#;
        // The theme uses the font and its licence file credits it.
        assert!(codes(validate_project_with_credit_context(
            project,
            theme,
            assets.clone(),
            animations,
            ""
        ))
        .is_empty());
        // A theme font with no licence file: used and uncredited.
        let bare = r#"{"theme_version":4,"fonts":{"dialogue":{"path":"assets/fonts/Game.ttf"}}}"#;
        assert_eq!(
            codes(validate_project_with_credit_context(
                project, bare, assets, animations, ""
            )),
            ["asset_missing_licence"]
        );
        assert!(validate_project_with_credit_context("{", "", vec![], "{}", "").contains("error"));
    }

    fn project_json(asset: &str) -> String {
        json!({
            "meta": {
                "format_version": 2,
                "title": "T",
                "start_scene": "start",
                "variables": []
            },
            "characters": {},
            "scenes": {
                "start": {
                    "id": "start",
                    "title": "Start",
                    "graph_pos": {"x": 0.0, "y": 0.0},
                    "steps": [
                        {"type": "background", "id": "s1", "asset": asset}
                    ],
                    "exit": {"type": "end"}
                }
            }
        })
        .to_string()
    }

    #[test]
    fn valid_project_is_clean_and_missing_asset_is_an_issue() {
        let assets = vec!["assets/images/bg.png".to_string(), "ASSETS.md".to_string()];
        assert_eq!(
            validate_project(&project_json("assets/images/bg.png"), assets.clone()),
            "[]"
        );

        let issues: serde_json::Value = serde_json::from_str(&validate_project(
            &project_json("assets/images/bg.png"),
            vec![],
        ))
        .unwrap();
        assert_eq!(issues[0]["kind"], "missing_asset");
    }

    #[test]
    fn bad_input_returns_error_json_not_a_panic() {
        let error: serde_json::Value =
            serde_json::from_str(&validate_project("not json", vec![])).unwrap();
        assert!(error["error"].as_str().is_some());
    }

    #[test]
    fn theme_null_is_clean_and_bad_theme_is_an_issue() {
        assert_eq!(validate_theme("", vec![]), "[]");
        assert_eq!(validate_theme("null", vec![]), "[]");
        let issues: serde_json::Value = serde_json::from_str(&validate_theme("{", vec![])).unwrap();
        assert_eq!(issues.as_array().unwrap().len(), 1);
        assert_eq!(issues[0]["kind"], "theme_value");
        assert_eq!(issues[0]["params"]["reason"], "parse");
        assert!(!issues[0]["params"]["detail"].as_str().unwrap().is_empty());
    }
    #[test]
    fn screens_validation_and_canonical_writer() {
        let project = project_json("assets/images/bg.png");
        let assets = vec!["assets/images/bg.png".to_string()];
        assert_eq!(validate_screens("", &project, assets.clone()), "[]");
        assert_eq!(validate_screens("null", &project, assets.clone()), "[]");
        let clean = r#"{"screens_version":1,"splash":[{"id":"s","text":"Hi"}],"achievements":[{"id":"a","title":"A","description":"D","condition":{"all":[]}}]}"#;
        let clean_issues: serde_json::Value =
            serde_json::from_str(&validate_screens(clean, &project, assets.clone())).unwrap();
        assert!(clean_issues
            .as_array()
            .unwrap()
            .iter()
            .all(|issue| issue["severity"] != "error"));
        let broken = r#"{"screens_version":1,"splash":[{"id":"bad id","text":" "}],"jukebox":{"tracks":[{"id":"t","title":"T","asset":"assets/audio/missing.ogg","requires_achievement":"nope"}]},"extras_order":["bogus"]}"#;
        let issues: serde_json::Value =
            serde_json::from_str(&validate_screens(broken, &project, assets)).unwrap();
        assert!(issues
            .as_array()
            .unwrap()
            .iter()
            .all(|issue| issue["kind"] == "screens_invalid"));
        assert!(issues
            .as_array()
            .unwrap()
            .iter()
            .any(|issue| issue["params"]["reason"] == "invalid_id"));
        let error: serde_json::Value =
            serde_json::from_str(&validate_screens("{", &project, vec![])).unwrap();
        assert!(error["error"].as_str().is_some());

        let canonical = canonical_screens(clean);
        assert!(!canonical.contains("click_to_continue"), "{canonical}");
        assert!(!canonical.contains("hidden"), "{canonical}");
        assert!(canonical.ends_with('\n'));
        assert_eq!(
            canonical,
            Screens::from_json(clean).unwrap().to_json().unwrap()
        );
        assert_eq!(canonical_screens("null"), "null");
        assert_eq!(canonical_screens(""), "null");
        let error: serde_json::Value = serde_json::from_str(&canonical_screens("{")).unwrap();
        assert!(error["error"].as_str().is_some());
    }

    #[test]
    fn rich_text_wasm_parses_and_validates() {
        let parsed: serde_json::Value =
            serde_json::from_str(&parse_rich_text("Hi {b}B{/b} {w=0.5}{{x}")).unwrap();
        assert_eq!(parsed["plain_text"], "Hi B {x}");
        assert!(parsed["runs"][1]["bold"].as_bool().unwrap());
        assert_eq!(parsed["controls"][0]["kind"], "wait");
        let bad: serde_json::Value =
            serde_json::from_str(&validate_rich_text("{foo} {color=red}", false, vec![])).unwrap();
        assert!(bad
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["kind"] == "rich_text_unknown_tag"));
        assert!(bad
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["kind"] == "rich_text_bad_value"));
        let choice: serde_json::Value =
            serde_json::from_str(&validate_rich_text("{w=1}x", true, vec![])).unwrap();
        assert!(choice
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["kind"] == "text_control_in_choice"));
        assert_eq!(
            validate_rich_text("{font=reader}x{/font}", false, vec!["reader".into()]),
            "[]"
        );
    }

    #[test]
    fn validate_theme_reports_parse_errors_as_issues() {
        let issues: serde_json::Value = serde_json::from_str(&validate_theme(
            r#"{"theme_version":3,"extras":{"tabs":{"orientation":"left"}}}"#,
            vec![],
        ))
        .unwrap();
        let list = issues.as_array().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["kind"], "theme_value");
        assert_eq!(list[0]["params"]["reason"], "enum");
        assert_eq!(list[0]["params"]["value"], "left");
        let allowed = list[0]["params"]["allowed"].as_str().unwrap();
        assert!(allowed.contains("horizontal"), "{allowed}");
        assert!(allowed.contains("vertical"), "{allowed}");
        assert!(list[0]["message"]
            .as_str()
            .unwrap()
            .contains("unknown variant"));
    }
    #[test]
    fn validate_theme_reports_broken_placement_with_reasons() {
        let issues: serde_json::Value = serde_json::from_str(&validate_theme(
            include_str!("../../vn-core/tests/fixtures/theme-v3-broken-positioning.json"),
            vec![],
        ))
        .unwrap();
        let list = issues.as_array().unwrap();
        let find = |field: &str, reason: &str| {
            list.iter()
                .find(|i| {
                    i["kind"] == "theme_value"
                        && i["field"] == field
                        && i["params"]["reason"] == reason
                })
                .unwrap_or_else(|| panic!("missing {field} {reason}: {issues:#?}"))
        };
        let offset = find("dialogue.box.positioning.offset.x", "range");
        assert_eq!(offset["params"]["value"], "20000");
        assert_eq!(offset["params"]["min"], "-10000");
        assert_eq!(offset["params"]["max"], "10000");
        let size = find("toasts.size", "range");
        assert_eq!(size["params"]["min"], "8");
        let color = find("toasts.color", "color");
        assert_eq!(color["params"]["value"], "red");
    }

    #[test]
    fn visual_registry_wasm_lists_and_resolves_keyed_elements() {
        let theme = include_str!("../../examples/demo/theme.json");
        let screens = include_str!("../../examples/demo/screens.json");
        let list: serde_json::Value =
            serde_json::from_str(&visual_elements(theme, screens)).unwrap();
        let array = list.as_array().unwrap();
        assert!(array.iter().any(|e| e["id"] == "game.dialogue.box"));
        assert!(array.iter().any(|e| e["id"] == "title.button.new_game"));
        assert!(array
            .iter()
            .any(|e| e["id"] == "extras.jukebox.track.crystal_cave"));
        let one: serde_json::Value =
            serde_json::from_str(&visual_element("game.dialogue.box", theme, screens)).unwrap();
        assert_eq!(one["geometry"], "dialogue_geometry");
        assert_eq!(visual_element("no.such.element", theme, screens), "null");
        assert!(visual_elements("", "").starts_with('['));
        let bad: serde_json::Value = serde_json::from_str(&visual_elements("{", "")).unwrap();
        assert!(bad["error"].as_str().is_some());
    }
    #[test]
    fn issue_code_manifest_is_exposed_to_the_editor() {
        let manifest: serde_json::Value = serde_json::from_str(&issue_code_manifest()).unwrap();
        let entries = manifest.as_array().unwrap();
        assert!(entries.len() > 100);
        assert!(entries
            .iter()
            .all(|entry| entry["target_kind"].as_str().is_some()));
        assert!(none_target_exceptions().contains("missing_asset.runtime_warning"));
        assert!(entries.iter().any(|entry| {
            entry["code"] == "missing_asset.runtime_warning" && entry["target_kind"] == "asset"
        }));
        assert!(entries.iter().any(|entry| {
            entry["code"] == "format.parse"
                && entry.get("kind").is_none()
                && entry["target_kind"] == "project_folder"
        }));
        assert!(entries.iter().any(|entry| {
            entry["code"] == "theme_value.range"
                && entry["kind"] == "theme_value"
                && entry["target_kind"] == "theme_field"
        }));
        assert!(entries
            .iter()
            .any(|entry| entry["code"] == "screens_invalid.missing_asset"));
        assert!(entries.iter().any(|entry| {
            entry["code"] == "cycle.runtime_stuck" && entry["target_kind"] == "story_scene"
        }));
        assert!(entries
            .iter()
            .any(|entry| entry["code"] == "missing_asset.runtime_warning"));
    }

    #[test]
    fn style_wasm_parses_validates_merges_and_lists_presets() {
        let preset = include_str!("../../presets/paper.vnstyle.json");
        let canonical: serde_json::Value = serde_json::from_str(&parse_style(preset)).unwrap();
        assert_eq!(canonical["id"], "paper");
        assert_eq!(canonical["license"], "CC0-1.0");
        let issues: serde_json::Value =
            serde_json::from_str(&validate_style(preset, vec![])).unwrap();
        assert_eq!(issues.as_array().unwrap().len(), 0);
        let merged: serde_json::Value =
            serde_json::from_str(&merge_style(preset, "", vec![], None)).unwrap();
        assert_eq!(merged["theme"]["dialogue"]["box"]["color"], "#fffaf0");
        assert_eq!(merged["issues"].as_array().unwrap().len(), 0);

        // #cy9e4fyb: the artist's title background stays under Paper's null
        // (and is reported kept); one the previous style brought is cleared.
        let art = r#"{"style_version":1,"id":"art","name":"Art","license":"MIT","theme":{"title":{"background":"assets/images/bg.png"}}}"#;
        let own = r#"{"title":{"background":"assets/images/bg.png"}}"#;
        let kept: serde_json::Value =
            serde_json::from_str(&merge_style(preset, own, vec![], None)).unwrap();
        assert_eq!(kept["theme"]["title"]["background"], "assets/images/bg.png");
        assert_eq!(kept["kept"], serde_json::json!(["title.background"]));
        let cleared: serde_json::Value =
            serde_json::from_str(&merge_style(preset, own, vec![], Some(art.into()))).unwrap();
        assert!(cleared["theme"]["title"]
            .get("background")
            .is_none_or(|v| v.is_null()));
        assert_eq!(cleared["kept"], serde_json::json!([]));
        let bad: serde_json::Value =
            serde_json::from_str(&merge_style(preset, own, vec![], Some("{".into()))).unwrap();
        assert!(bad["error"].is_string());
        let bundled: serde_json::Value = serde_json::from_str(&bundled_style_presets()).unwrap();
        assert_eq!(bundled.as_array().unwrap().len(), 6);
        let patch: serde_json::Value = serde_json::from_str(&style_patch(
            r##"{"dialogue":{"box":{"color":"#112233"}}}"##,
        ))
        .unwrap();
        assert_eq!(patch["dialogue"]["box"]["color"], "#112233");

        let missing = r#"{"style_version":1,"id":"missing","name":"Missing","license":"MIT","theme":{"dialogue":{"box":{"image":"assets/images/missing.png"}}}}"#;
        let issues: serde_json::Value =
            serde_json::from_str(&validate_style(missing, vec![])).unwrap();
        assert!(issues
            .as_array()
            .unwrap()
            .iter()
            .any(|i| { i["kind"] == "theme_missing_asset" && i["field"] == "dialogue.box.image" }));
        let bad: serde_json::Value = serde_json::from_str(&parse_style(
            r#"{"style_version":1,"id":"a","name":"A","license":"MIT","theme":{},"bogus":1}"#,
        ))
        .unwrap();
        assert!(bad["error"].as_str().is_some());
        assert_eq!(bad["code"], "style.parse");
        let forbidden: serde_json::Value = serde_json::from_str(&parse_style(
            r#"{"style_version":1,"id":"a","name":"A","license":"MIT","theme":{"screen":{"base_width":1920}}}"#,
        ))
        .unwrap();
        assert_eq!(forbidden["code"], "style.forbidden_key");
        let bad_merge: serde_json::Value =
            serde_json::from_str(&merge_style(preset, "{", vec![], None)).unwrap();
        assert!(bad_merge["error"].as_str().is_some());
    }
    #[test]
    fn palette_wasm_inserts_screens_and_theme_items() {
        let screens = include_str!("../../examples/demo/screens.json");
        let theme = include_str!("../../examples/demo/theme.json");
        let splash: serde_json::Value = serde_json::from_str(&insert_splash(screens)).unwrap();
        assert_eq!(splash["item_id"], "new_splash_message");
        assert_eq!(splash["element_id"], "splash.text.new_splash_message");
        assert!(splash["editor_path"]
            .as_str()
            .unwrap()
            .starts_with("splash["));
        assert_eq!(
            splash["value"]["splash"]
                .as_array()
                .unwrap()
                .last()
                .unwrap()["id"],
            "new_splash_message"
        );
        let help: serde_json::Value = serde_json::from_str(&insert_help_section(screens)).unwrap();
        assert_eq!(help["element_id"], "help.section.new_help_section");
        let row: serde_json::Value = serde_json::from_str(&insert_help_row(screens, 0)).unwrap();
        assert_eq!(row["editor_path"], "help[0].rows[5]");
        let credit: serde_json::Value = serde_json::from_str(&insert_credit_page(screens)).unwrap();
        let credits = credit["value"]["credits"].as_array().unwrap();
        let page_index = credits.len() - 1;
        assert_eq!(credit["element_id"], "extras.credits.new_credits_page");
        let block: serde_json::Value = serde_json::from_str(&insert_credit_block(
            &serde_json::to_string(&credit["value"]).unwrap(),
            page_index as u32,
        ))
        .unwrap();
        assert_eq!(
            block["editor_path"],
            format!("credits[{page_index}].sections[1]")
        );
        let track: serde_json::Value =
            serde_json::from_str(&insert_jukebox_track(screens, "assets/audio/theme.ogg")).unwrap();
        assert_eq!(track["element_id"], "extras.jukebox.track.new_track");
        let achievement: serde_json::Value =
            serde_json::from_str(&insert_achievement(screens)).unwrap();
        assert_eq!(
            achievement["element_id"],
            "extras.achievement.new_achievement"
        );
        let deco: serde_json::Value =
            serde_json::from_str(&insert_title_decoration(theme)).unwrap();
        assert!(deco["element_id"]
            .as_str()
            .unwrap()
            .starts_with("title.decoration."));
        let chrome: serde_json::Value =
            serde_json::from_str(&insert_menu_chrome_decoration(theme)).unwrap();
        assert!(chrome["element_id"]
            .as_str()
            .unwrap()
            .starts_with("menus.chrome.decoration."));
        let title_button: serde_json::Value =
            serde_json::from_str(&insert_title_button(theme, "help")).unwrap();
        assert_eq!(title_button["element_id"], "title.button.help");
        let quick_button: serde_json::Value =
            serde_json::from_str(&insert_quick_button(theme, "hint")).unwrap();
        assert_eq!(quick_button["element_id"], "game.quick.button.hint");
        let notice: serde_json::Value =
            serde_json::from_str(&palette_not_supported("nvl")).unwrap();
        assert_eq!(notice["kind"], "nvl");
        assert_eq!(notice["message"], "Not supported yet");
        let bad: serde_json::Value =
            serde_json::from_str(&insert_title_button(theme, "bogus")).unwrap();
        assert!(bad["error"].as_str().is_some());
        let bad_row: serde_json::Value =
            serde_json::from_str(&insert_help_row(screens, 999)).unwrap();
        assert!(bad_row["error"].as_str().is_some());
    }

    /// The mock player names answers by `choice_options`, as the real one does.
    #[test]
    fn a_still_says_which_answers_it_shows() {
        let hidden = r#"{"all":[{"variable":"key","op":"eq","value":true}]}"#;
        let project = format!(
            r#"{{"meta":{{"format_version":10,"title":"T","start_scene":"s","variables":[{{"id":"key","name":"Key","kind":"bool","default":false}}]}},"characters":{{}},"scenes":{{"s":{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{{"type":"choice","id":"c","options":[{{"label":"A","then":"continue","condition":{hidden}}},{{"label":"B","then":"continue"}}]}}],"exit":{{"type":"end"}}}}}}}}"#
        );
        let state: serde_json::Value =
            serde_json::from_str(&visual_state_at(&project, "s", 0, Vec::new(), false)).unwrap();
        assert_eq!(state["choice"].as_array().unwrap().len(), 1, "{state}");
        assert_eq!(state["choice"][0]["text"], "B");
        assert_eq!(state["choice_options"], json!([1]));
        assert_eq!(state["hidden_options"], json!([]));
        let editing: serde_json::Value =
            serde_json::from_str(&visual_state_at(&project, "s", 0, Vec::new(), true)).unwrap();
        assert_eq!(editing["choice"][0]["text"], "A");
        assert_eq!(editing["choice_options"], json!([0, 1]));
        assert_eq!(editing["hidden_options"], json!([0]));
    }
}
