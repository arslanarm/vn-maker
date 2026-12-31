//! Editor preview bridge (web build only): start scene/step from the URL and
//! report the end/stuck/error state to the wrapper page.
//!
//! The JS side lives in `vn-player/web/vn_preview.js`. Native builds ignore all
//! of this (`requested` is `None`, `report_end` is a no-op), and exported web
//! games without a query string behave exactly as before.

/// A queued `swap_project` request (project/theme snapshots; assets stay in the
/// prepared bundle directory). Limited to 8 MB by the JS bridge and parser.
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SwapRequest {
    pub project_json: String,
    #[serde(default)]
    pub theme_json: Option<String>,
    /// Current editor `screens.json` snapshot (`"null"`/empty means no screens
    /// content). Omitted by old callers, which forces a safe reload when the
    /// loaded bundle has screens.
    #[serde(default)]
    pub screens_json: Option<String>,
    /// The editor's `asset_credits.json` text (`vn_core::credits::asset_credits_screen`),
    /// or omitted/`"null"` when the asset authors page is off or empty. The
    /// page is appended to the credits as `Bundle::open` does for an export.
    #[serde(default)]
    pub asset_credits_json: Option<String>,
}

/// The title and the line on the sample saves of the Screens preview: the
/// novel's own start scene and its first line, so they are in its language.
pub fn sample_save_words(project: &vn_core::Project) -> (String, Option<String>) {
    let Some(scene) = project.scenes.get(&project.meta.start_scene) else {
        return (project.meta.title.clone(), None);
    };
    let line = scene.steps.iter().find_map(|step| match step {
        vn_core::Step::Line { text, .. } if !text.trim().is_empty() => Some(text.clone()),
        _ => None,
    });
    (scene.title.clone(), line)
}

pub const SWAP_LIMIT_BYTES: usize = 8 * 1024 * 1024;

/// Parse a swap payload, rejecting oversized payloads with a readable error.
pub fn parse_swap_request(text: &str) -> Result<SwapRequest, String> {
    if text.len() > SWAP_LIMIT_BYTES {
        return Err("Preview swap rejected: payload is larger than 8 MB; reloading.".into());
    }
    let request: SwapRequest = serde_json::from_str(text)
        .map_err(|error| format!("Preview swap payload is invalid: {error}"))?;
    let total = request.project_json.len()
        + request.theme_json.as_deref().unwrap_or("").len()
        + request.screens_json.as_deref().unwrap_or("").len()
        + request.asset_credits_json.as_deref().unwrap_or("").len();
    if total > SWAP_LIMIT_BYTES {
        return Err("Preview swap rejected: payload is larger than 8 MB; reloading.".into());
    }
    Ok(request)
}

/// Maximum hot-swaps in one loaded preview before asking the editor to reload
/// (bounds the preview-only project storage).
pub const MAX_SWAPS_PER_PREVIEW: usize = 24;

/// Test-only state probe payload (`?debug_state=1` in an exported game).
/// Extra fields such as hidden/drawer/playing let smoke tests wait on real
/// runtime state instead of fixed timeouts or pixels.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct DebugState {
    pub screen: String,
    pub scene: Option<String>,
    pub step: Option<usize>,
    pub label: Option<String>,
    pub hidden: bool,
    pub drawer: bool,
    pub playing: bool,
    /// A pending hotspots step: what its zones show (#hmr64dus). Absent
    /// otherwise, so other payloads are unchanged.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hotspots: Option<HotspotsDebug>,
}

/// The zones of a pending hotspots step, as drawn in the last frame.
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct HotspotsDebug {
    /// Id of the zone under the mouse (or keyboard focus).
    pub hovered: Option<String>,
    /// The tooltip text drawn this frame.
    pub tooltip: Option<String>,
    /// Ids of the shown zones that are visited.
    pub visited: Vec<String>,
    /// All zones shown at once (Space held, or toggled).
    pub show_all: bool,
}

/// Build the debug-state payload. `None` when the page did not opt in with
/// `?debug_state=1`, so normal games and the editor preview emit nothing.
pub fn debug_state_payload(enabled: bool, state: &DebugState) -> Option<String> {
    if !enabled {
        return None;
    }
    serde_json::to_string(state).ok()
}

/// Whether the URL query explicitly enables the debug state probe.
pub fn debug_state_requested(query: &str) -> bool {
    let query = query.strip_prefix('?').unwrap_or(query);
    query.split('&').any(|pair| {
        let Some((key, value)) = pair.split_once('=') else {
            return false;
        };
        key == "debug_state" && (value == "1" || value.eq_ignore_ascii_case("true"))
    })
}

/// True when the web page URL has `?debug_state=1`; always false natively.
pub fn debug_enabled() -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        let len = unsafe { ffi::vn_preview_query_len() };
        if len <= 0 {
            return false;
        }
        let mut buf = vec![0u8; len as usize];
        let written = unsafe { ffi::vn_preview_query(buf.as_mut_ptr(), buf.len() as u32) };
        if written < 0 {
            return false;
        }
        buf.truncate(written as usize);
        debug_state_requested(&String::from_utf8_lossy(&buf))
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        false
    }
}

/// Whether the preview URL explicitly enables the editor visual-edit channel.
/// Pure parser; absent/false keeps the channel completely inert (exports).
pub fn visual_edit_requested(query: &str) -> bool {
    let query = query.strip_prefix('?').unwrap_or(query);
    query.split('&').any(|pair| {
        let Some((key, value)) = pair.split_once('=') else {
            return false;
        };
        key == "visual_edit" && (value == "1" || value.eq_ignore_ascii_case("true"))
    })
}

/// True when the web page URL carries `?visual_edit=1`; always false natively.
pub fn visual_edit_enabled() -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        let len = unsafe { ffi::vn_preview_query_len() };
        if len <= 0 {
            return false;
        }
        let mut buf = vec![0u8; len as usize];
        let written = unsafe { ffi::vn_preview_query(buf.as_mut_ptr(), buf.len() as u32) };
        if written < 0 {
            return false;
        }
        buf.truncate(written as usize);
        visual_edit_requested(&String::from_utf8_lossy(&buf))
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        false
    }
}

/// Pop one queued visual query request JSON from `vn_preview.js` (wasm only).
#[cfg(target_arch = "wasm32")]
pub fn take_visual_request() -> Option<String> {
    let len = unsafe { ffi::vn_preview_visual_len() };
    if len <= 0 {
        return None;
    }
    let mut buf = vec![0u8; len as usize];
    let written = unsafe { ffi::vn_preview_visual_read(buf.as_mut_ptr(), buf.len() as u32) };
    if written < 0 {
        return None;
    }
    buf.truncate(written as usize);
    Some(String::from_utf8_lossy(&buf).into_owned())
}

#[cfg(not(target_arch = "wasm32"))]
pub fn take_visual_request() -> Option<String> {
    None
}

/// Send one visual query response JSON to the parent editor (wasm only).
pub fn emit_visual_result(payload: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        unsafe { ffi::vn_preview_visual_result(payload.as_ptr(), payload.len() as u32) };
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = payload;
    }
}

/// Queues of the editor stage filled by `vn_preview.js` (wasm only).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum StageQueue {
    LivePatch = 0,
    MomentStill = 1,
    Font = 2,
    /// The editor's scrub bar: a step's effect part-way.
    Scrub = 3,
}

/// Pop one queued stage request JSON; always `None` natively.
pub fn take_stage_request(queue: StageQueue) -> Option<String> {
    #[cfg(target_arch = "wasm32")]
    {
        let len = unsafe { ffi::vn_preview_stage_len(queue as u32) };
        if len <= 0 {
            return None;
        }
        let mut buf = vec![0u8; len as usize];
        let written =
            unsafe { ffi::vn_preview_stage_read(queue as u32, buf.as_mut_ptr(), buf.len() as u32) };
        if written < 0 {
            return None;
        }
        buf.truncate(written as usize);
        Some(String::from_utf8_lossy(&buf).into_owned())
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = queue;
        None
    }
}

/// Send a stage answer with a binary part (`bytes: ArrayBuffer` on the JS side)
/// to the parent editor (wasm only).
pub fn emit_stage_bytes(payload: &str, bytes: &[u8]) {
    #[cfg(target_arch = "wasm32")]
    {
        unsafe {
            ffi::vn_preview_stage_bytes(
                payload.as_ptr(),
                payload.len() as u32,
                bytes.as_ptr(),
                bytes.len() as u32,
            )
        };
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = (payload, bytes);
    }
}

/// Push one state-probe payload to the web page (no-op natively / when the
/// page did not opt in; the JS bridge also guards on `?debug_state=1`).
pub fn emit_debug_state(payload: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if debug_enabled() {
            unsafe {
                ffi::vn_preview_debug_state(payload.as_ptr(), payload.len() as u32);
            }
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = payload;
    }
}

/// Packing turns MP3 files into OGG and renames them; the editor's snapshot still
/// has the project's own names.
fn packed_audio(bundle: &vn_core::bundle::Bundle, path: &mut String) {
    let Some((stem, extension)) = path.rsplit_once('.') else {
        return;
    };
    if !extension.eq_ignore_ascii_case("mp3") || bundle.entry_hash(path).is_some() {
        return;
    }
    let ogg = format!("{stem}.ogg");
    if bundle.entry_hash(&ogg).is_some() {
        *path = ogg;
    }
}

/// Parse + validate the request's `screens_json` snapshot. Empty/`"null"` and
/// an all-empty `Screens` value normalize to `None` (no screens content).
pub fn swap_screens(
    bundle: &vn_core::bundle::Bundle,
    project: &vn_core::Project,
    request: &SwapRequest,
) -> Result<Option<vn_core::screens::Screens>, String> {
    let text = request.screens_json.as_deref().unwrap_or("null").trim();
    if text.is_empty() || text == "null" {
        return Ok(None);
    }
    let mut screens = vn_core::screens::Screens::from_json(text)
        .map_err(|error| format!("Preview swap failed: invalid screens snapshot: {error}"))?;
    if screens.is_empty() {
        return Ok(None);
    }
    for track in &mut screens.jukebox.tracks {
        packed_audio(bundle, &mut track.asset);
    }
    let assets = vn_core::AssetIndex::from_paths(bundle.paths().map(str::to_string));
    if let Some(issue) = vn_core::screens::validate(&screens, project, &assets)
        .into_iter()
        .find(|issue| issue.severity == vn_core::validate::Severity::Error)
    {
        return Err(format!("Preview swap failed: {}", issue.message));
    }
    Ok(Some(screens))
}

/// Append the request's asset authors page to the swapped screens, the same
/// way `Bundle::open` does for an exported `asset_credits.json`.
pub fn swap_asset_credits(
    screens: Option<vn_core::screens::Screens>,
    theme: &vn_core::theme::Theme,
    request: &SwapRequest,
) -> Result<Option<vn_core::screens::Screens>, String> {
    let text = request
        .asset_credits_json
        .as_deref()
        .unwrap_or("null")
        .trim();
    if text.is_empty() || text == "null" {
        return Ok(screens);
    }
    let page = vn_core::credits::parse_asset_credits_screen(text)
        .map_err(|error| format!("Preview swap failed: invalid asset credits: {error}"))?;
    Ok(Some(vn_core::credits::screens_with_asset_credits(
        screens, &page, theme,
    )))
}

/// True when applying this swap would change the loaded bundle's screens data.
/// The player cannot swap screens in place safely (menus read `bundle.screens()`
/// and cache labels/durations), so a changed screens snapshot asks the editor
/// to reload the bundle instead.
pub fn swap_changes_screens(
    bundle: &vn_core::bundle::Bundle,
    swapped: Option<&vn_core::screens::Screens>,
) -> bool {
    swapped != bundle.screens()
}

/// Parse + validate a swap request against the loaded bundle assets. Returns
/// owned project/theme/screens only on success; callers keep old state on `Err`.
pub fn validate_swap(
    bundle: &vn_core::bundle::Bundle,
    request: &SwapRequest,
) -> Result<
    (
        vn_core::Project,
        vn_core::theme::Theme,
        Option<vn_core::screens::Screens>,
    ),
    String,
> {
    let mut project: vn_core::Project = serde_json::from_str(&request.project_json)
        .map_err(|error| format!("Preview swap failed: invalid project snapshot: {error}"))?;
    for step in project
        .scenes
        .values_mut()
        .flat_map(|scene| &mut scene.steps)
    {
        match step {
            vn_core::Step::Music {
                asset: Some(path), ..
            } => packed_audio(bundle, path),
            vn_core::Step::Sound { asset, .. } => packed_audio(bundle, asset),
            _ => {}
        }
    }
    let theme_text = request.theme_json.as_deref().unwrap_or("null").trim();
    let theme = if theme_text.is_empty() || theme_text == "null" {
        vn_core::theme::Theme::default()
    } else {
        vn_core::theme::Theme::from_json(theme_text)
            .map_err(|error| format!("Preview swap failed: invalid theme snapshot: {error}"))?
    };
    let assets = vn_core::AssetIndex::from_paths(bundle.paths().map(str::to_string));
    if let Some(issue) = vn_core::validate(&project, &assets)
        .into_iter()
        .find(|issue| {
            issue.severity == vn_core::validate::Severity::Error
                && vn_core::validate::issue_blocks_preview(issue)
        })
    {
        return Err(format!("Preview swap failed: {}", issue.message));
    }
    if let Some(issue) = vn_core::theme::validate(&theme, &assets)
        .into_iter()
        .find(|issue| issue.severity == vn_core::validate::Severity::Error)
    {
        return Err(format!("Preview swap failed: {}", issue.message));
    }
    let screens = swap_screens(bundle, &project, request)?;
    let screens = swap_asset_credits(screens, &theme, request)?;
    Ok((project, theme, screens))
}

/// A parsed `?scene=`/`?step=` request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PreviewStart {
    pub scene: String,
    pub step: Option<String>,
    /// `?audio=0` mutes the preview: sounds are not loaded or played.
    pub audio: bool,
    /// `?still=1` renders a still frame (no timers/typewriter/audio/animation).
    pub still: bool,
    /// `?exit=1`: the choice the scene ends with, one past its last step.
    pub exit: bool,
    /// `?play=1` (`still_play_version`): «Как видит игрок» in the editor. The
    /// still takes the player's mouse and keys on its hotspots (see
    /// [`still_input`]). Never set together with `exit`.
    pub play: bool,
    /// `?all_answers=1`: the editor's editing frame. A choice shows every answer
    /// in its own place, the ones their condition hides dimmed. Only for a
    /// still that is not played; without it a still is what the player sees.
    pub all_answers: bool,
    /// `?lead_in=a,b` (`still_lead_in_version`): the scenes that lead into
    /// `scene`, oldest first. The still opens on the stage they leave, as in
    /// play; empty opens on a clean stage.
    pub lead_in: Vec<String>,
}

/// Screen shown directly by an editor preview (`?screen=<id>`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PreviewScreen {
    Title,
    Settings,
    Save,
    Load,
    Extras,
    Help,
    Splash,
    Game,
    Pause,
    Backlog,
}

/// In-game preview states for the drawer availability rules.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PreviewState {
    Normal,
    Choice,
    End,
    NoQuicksave,
    EmptyBacklog,
    NothingToSkip,
    Toast,
}

/// Whether the editor preview should draw the game's drawer quick bar open:
/// only for an In-game preview whose theme uses `quick_bar.mode = drawer`.
/// Normal games and the inline/hidden quick bars are unaffected.
pub fn game_preview_drawer_open(
    mode: vn_core::theme::QuickMode,
    screen: Option<PreviewScreen>,
) -> bool {
    screen == Some(PreviewScreen::Game) && mode == vn_core::theme::QuickMode::Drawer
}

/// All six in-game preview states are implemented by `preview_states`.
pub fn state_supported(_state: PreviewState) -> bool {
    true
}

impl PreviewScreen {
    /// Stable query id, also sent in the preview-ready message.
    pub fn id(self) -> &'static str {
        match self {
            PreviewScreen::Title => "title",
            PreviewScreen::Settings => "settings",
            PreviewScreen::Save => "save",
            PreviewScreen::Load => "load",
            PreviewScreen::Extras => "extras",
            PreviewScreen::Help => "help",
            PreviewScreen::Splash => "splash",
            PreviewScreen::Game => "game",
            PreviewScreen::Pause => "pause",
            PreviewScreen::Backlog => "backlog",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        [
            PreviewScreen::Title,
            PreviewScreen::Settings,
            PreviewScreen::Save,
            PreviewScreen::Load,
            PreviewScreen::Extras,
            PreviewScreen::Help,
            PreviewScreen::Splash,
            PreviewScreen::Game,
            PreviewScreen::Pause,
            PreviewScreen::Backlog,
        ]
        .into_iter()
        .find(|screen| screen.id() == id)
    }
}

/// First dialogue/choice step of a scene, used for the In-game preview so the
/// first frame is a real dialogue line rather than a background-only step.
pub fn first_narrative_step_id(project: &vn_core::Project, scene_id: &str) -> Option<String> {
    let scene = project.scene(scene_id)?;
    scene.steps.iter().find_map(|step| {
        let id = step.id();
        (matches!(
            step,
            vn_core::model::Step::Line { .. } | vn_core::model::Step::Choice { .. }
        ) && !id.is_empty())
        .then(|| id.to_string())
    })
}

/// The parsed editor preview intent for a screen preview.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ScreenIntent {
    Show {
        screen: PreviewScreen,
        state: Option<PreviewState>,
        audio: bool,
        still: bool,
        warning: Option<String>,
    },
    Error(String),
}

/// Parse `?screen=<id>&state=<state>` into a screen preview intent.
/// `None` when no `screen` key is present (normal game/step preview).
/// Unknown screen id is a plain error; `state` on a non-game screen (or an
/// unknown state) is ignored with a warning.
pub fn parse_screen_intent(query: &str) -> Option<ScreenIntent> {
    let query = query.strip_prefix('?').unwrap_or(query);
    let mut screen = None;
    let mut state = None;
    let mut audio = true;
    let mut still = true;
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        let value = percent_decode(value);
        match key {
            "screen" if !value.is_empty() => screen = Some(value),
            "state" if !value.is_empty() => state = Some(value),
            "audio" => audio = value != "0" && value != "false",
            "still" => still = value == "1" || value == "true",
            _ => {}
        }
    }
    let id = screen?;
    let Some(screen) = PreviewScreen::from_id(&id) else {
        return Some(ScreenIntent::Error(format!(
            "Unknown preview screen `{id}`. Use title, settings, save, load, extras, help, splash, game, pause or backlog."
        )));
    };
    let mut warning = None;
    let parsed_state = match state.as_deref() {
        None => None,
        Some(raw) if screen != PreviewScreen::Game => {
            warning = Some(format!(
                "Preview state `{raw}` is only used with screen=game; ignored."
            ));
            None
        }
        Some("normal") => Some(PreviewState::Normal),
        Some("choice") => Some(PreviewState::Choice),
        Some("end") => Some(PreviewState::End),
        Some("no_quicksave") => Some(PreviewState::NoQuicksave),
        Some("empty_backlog") => Some(PreviewState::EmptyBacklog),
        Some("nothing_to_skip") => Some(PreviewState::NothingToSkip),
        Some("toast") => Some(PreviewState::Toast),
        Some(raw) => {
            warning = Some(format!("Unknown preview state `{raw}`; using normal."));
            Some(PreviewState::Normal)
        }
    };
    Some(ScreenIntent::Show {
        screen,
        state: parsed_state,
        audio: audio && !still,
        still,
        warning,
    })
}

/// Parse the URL query string (`?scene=s&step=opt`) into a start request.
/// Unknown keys are ignored; `step` only makes sense with `scene`.
pub fn parse_query(query: &str) -> Option<PreviewStart> {
    let query = query.strip_prefix('?').unwrap_or(query);
    let mut scene = None;
    let mut step = None;
    let mut audio = true;
    let mut still = false;
    let mut exit = false;
    let mut play = false;
    let mut all_answers = false;
    let mut lead_in = Vec::new();
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        if key == "lead_in" {
            lead_in = value
                .split(',')
                .map(percent_decode)
                .filter(|scene| !scene.is_empty())
                .collect();
            continue;
        }
        let value = percent_decode(value);
        match key {
            "scene" => scene = Some(value),
            "step" => step = Some(value),
            "audio" => audio = value != "0" && value != "false",
            "still" => still = value == "1" || value == "true",
            "exit" => exit = value == "1" || value == "true",
            "play" => play = value == "1" || value == "true",
            "all_answers" => all_answers = value == "1" || value == "true",
            _ => {}
        }
    }
    let scene = scene.filter(|scene| !scene.is_empty())?;
    let step = step.filter(|step| !step.is_empty());
    Some(PreviewStart {
        scene,
        step,
        audio: audio && !still,
        still,
        exit,
        // The scene's closing choice has no hotspots step to play.
        play: play && still && !exit,
        all_answers: all_answers && still && !play,
        lead_in,
    })
}

/// What a still frame does with the mouse and keys.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StillInput {
    /// A picture: nothing reacts (the editor's own stage handles the input).
    Ignore,
    /// «Как видит игрок» on a hotspots moment: hover, tooltips, Tab and a
    /// click marking a zone visited, as in the game; the zone's action does not
    /// run, so the still stays on its step (#hmr64dus).
    Hotspots,
}

/// Input in a still frame: only with `play`, only on a pending hotspots step
/// and only while no menu covers it.
pub fn still_input(play: bool, hotspots_active: bool, menu_open: bool) -> StillInput {
    if play && hotspots_active && !menu_open {
        StillInput::Hotspots
    } else {
        StillInput::Ignore
    }
}

/// Start request for the player: an explicit CLI `--start-scene` wins over the
/// preview query (the editor's preview never passes the CLI argument).
pub fn merge_start(
    cli_scene: Option<String>,
    preview: Option<PreviewStart>,
) -> (Option<String>, Option<String>) {
    match (cli_scene, preview) {
        (Some(scene), _) => (Some(scene), None),
        (None, Some(preview)) => (Some(preview.scene), preview.step),
        (None, None) => (None, None),
    }
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'%' if index + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).ok();
                if let Some(byte) = hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                    out.push(byte);
                    index += 3;
                    continue;
                }
                out.push(b'%');
                index += 1;
            }
            b'+' => {
                out.push(b' ');
                index += 1;
            }
            byte => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Read the preview start request from the page URL (web build only).
#[cfg(target_arch = "wasm32")]
pub fn requested() -> Option<PreviewStart> {
    let len = unsafe { ffi::vn_preview_query_len() };
    if len <= 0 {
        return None;
    }
    let mut buf = vec![0u8; len as usize];
    let written = unsafe { ffi::vn_preview_query(buf.as_mut_ptr(), buf.len() as u32) };
    if written < 0 {
        return None;
    }
    buf.truncate(written as usize);
    parse_query(&String::from_utf8_lossy(&buf))
}

#[cfg(not(target_arch = "wasm32"))]
pub fn requested() -> Option<PreviewStart> {
    None
}

/// Parse the page URL's `?screen=` intent (web build only).
#[cfg(target_arch = "wasm32")]
pub fn requested_screen_intent() -> Option<ScreenIntent> {
    let len = unsafe { ffi::vn_preview_query_len() };
    if len <= 0 {
        return None;
    }
    let mut buf = vec![0u8; len as usize];
    let written = unsafe { ffi::vn_preview_query(buf.as_mut_ptr(), buf.len() as u32) };
    if written < 0 {
        return None;
    }
    buf.truncate(written as usize);
    parse_screen_intent(&String::from_utf8_lossy(&buf))
}

#[cfg(not(target_arch = "wasm32"))]
pub fn requested_screen_intent() -> Option<ScreenIntent> {
    None
}

fn extras_tab_requested(query: &str, tab: &str) -> bool {
    let query = query.strip_prefix('?').unwrap_or(query);
    let has = |wanted: &str| query.split('&').any(|pair| pair == wanted);
    has("screen=extras") && has(&format!("tab={tab}"))
}

/// Whether the Extras preview opens its Credits tab (`?screen=extras&tab=credits`).
pub fn credits_tab_requested(query: &str) -> bool {
    extras_tab_requested(query, "credits")
}

/// Whether the Extras preview opens its Achievements tab
/// (`?screen=extras&tab=achievements`).
pub fn achievements_tab_requested(query: &str) -> bool {
    extras_tab_requested(query, "achievements")
}

/// True when the editor preview asks for the Credits tab; always false natively.
pub fn credits_tab() -> bool {
    credits_tab_requested(&preview_query_text())
}

/// True when the editor preview asks for the Achievements tab; always false natively.
pub fn achievements_tab() -> bool {
    achievements_tab_requested(&preview_query_text())
}

/// The help section the preview asks for (`?screen=help&help_tab=<n>`); 0
/// when absent, not a help preview, or not a number.
pub fn help_tab_requested(query: &str) -> usize {
    let query = query.strip_prefix('?').unwrap_or(query);
    let mut help = false;
    let mut tab = 0usize;
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        match key {
            "screen" if value == "help" => help = true,
            "help_tab" => tab = value.parse().unwrap_or(0),
            _ => {}
        }
    }
    if help {
        tab
    } else {
        0
    }
}

/// The settings tab the preview asks for (`?screen=settings&options_tab=<n>`);
/// 0 when absent, not a settings preview, or not a number.
pub fn options_tab_requested(query: &str) -> usize {
    let query = query.strip_prefix('?').unwrap_or(query);
    let mut settings = false;
    let mut tab = 0usize;
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        match key {
            "screen" if value == "settings" => settings = true,
            "options_tab" => tab = value.parse().unwrap_or(0),
            _ => {}
        }
    }
    if settings {
        tab
    } else {
        0
    }
}

/// The settings tab requested by the running preview; always 0 natively.
pub fn options_tab() -> usize {
    #[cfg(target_arch = "wasm32")]
    {
        let len = unsafe { ffi::vn_preview_query_len() };
        if len <= 0 {
            return 0;
        }
        let mut buf = vec![0u8; len as usize];
        let written = unsafe { ffi::vn_preview_query(buf.as_mut_ptr(), buf.len() as u32) };
        if written < 0 {
            return 0;
        }
        buf.truncate(written as usize);
        options_tab_requested(&String::from_utf8_lossy(&buf))
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        0
    }
}

/// The help section requested by the running preview; always 0 natively.
pub fn help_tab() -> usize {
    #[cfg(target_arch = "wasm32")]
    {
        let len = unsafe { ffi::vn_preview_query_len() };
        if len <= 0 {
            return 0;
        }
        let mut buf = vec![0u8; len as usize];
        let written = unsafe { ffi::vn_preview_query(buf.as_mut_ptr(), buf.len() as u32) };
        if written < 0 {
            return 0;
        }
        buf.truncate(written as usize);
        help_tab_requested(&String::from_utf8_lossy(&buf))
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        0
    }
}

/// The splash entry the preview asks for (`?screen=splash&splash_entry=<n>`); 0 otherwise.
pub fn splash_entry_requested(query: &str) -> usize {
    let query = query.strip_prefix('?').unwrap_or(query);
    let mut splash = false;
    let mut entry = 0usize;
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        match key {
            "screen" if value == "splash" => splash = true,
            "splash_entry" => entry = value.parse().unwrap_or(0),
            _ => {}
        }
    }
    if splash {
        entry
    } else {
        0
    }
}

/// The credits entry the preview asks to scroll to (`credits_entry=<part>:<entry>`).
pub fn credits_entry_requested(query: &str) -> Option<(usize, usize)> {
    let query = query.strip_prefix('?').unwrap_or(query);
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        if key != "credits_entry" {
            continue;
        }
        let (part, entry) = value.split_once(':')?;
        return Some((part.parse().ok()?, entry.parse().ok()?));
    }
    None
}

fn preview_query_text() -> String {
    #[cfg(target_arch = "wasm32")]
    {
        let len = unsafe { ffi::vn_preview_query_len() };
        if len <= 0 {
            return String::new();
        }
        let mut buf = vec![0u8; len as usize];
        let written = unsafe { ffi::vn_preview_query(buf.as_mut_ptr(), buf.len() as u32) };
        if written < 0 {
            return String::new();
        }
        buf.truncate(written as usize);
        String::from_utf8_lossy(&buf).into_owned()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        String::new()
    }
}

pub fn splash_entry() -> usize {
    splash_entry_requested(&preview_query_text())
}

pub fn credits_entry() -> Option<(usize, usize)> {
    credits_entry_requested(&preview_query_text())
}

/// Whether the page URL asks for any editor preview (scene or screen).
pub fn preview_active() -> bool {
    requested().is_some() || requested_screen_intent().is_some()
}

/// Pop one `show_state` request queued by `vn_preview.js` (web preview only).
pub fn take_request() -> Option<PreviewStart> {
    #[cfg(target_arch = "wasm32")]
    {
        let len = unsafe { ffi::vn_preview_request_len() };
        if len <= 0 {
            return None;
        }
        let mut buf = vec![0u8; len as usize];
        let written = unsafe { ffi::vn_preview_request_read(buf.as_mut_ptr(), buf.len() as u32) };
        if written < 0 {
            return None;
        }
        buf.truncate(written as usize);
        parse_query(&String::from_utf8_lossy(&buf))
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        None
    }
}

/// Pop one queued `swap_project` request (web preview only).
pub fn take_swap_request() -> Result<Option<SwapRequest>, String> {
    #[cfg(target_arch = "wasm32")]
    {
        let len = unsafe { ffi::vn_preview_swap_len() };
        if len <= 0 {
            return Ok(None);
        }
        let mut buf = vec![0u8; len as usize];
        let written = unsafe { ffi::vn_preview_swap_read(buf.as_mut_ptr(), buf.len() as u32) };
        if written < 0 {
            return Err("Preview swap payload could not be read.".into());
        }
        buf.truncate(written as usize);
        parse_swap_request(&String::from_utf8_lossy(&buf)).map(Some)
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        Ok(None)
    }
}

/// Whether the preview may load and play sounds. Native builds and exported
/// games always may; the editor passes `?audio=0` when no GStreamer sink exists.
pub fn audio_enabled() -> bool {
    if let Some(ScreenIntent::Show { audio, .. }) = requested_screen_intent() {
        return audio;
    }
    requested().map(|start| start.audio).unwrap_or(true)
}

/// Whether the preview is a still frame (no timers, typewriter or animation).
pub fn still() -> bool {
    if let Some(ScreenIntent::Show { still, .. }) = requested_screen_intent() {
        return still;
    }
    requested().map(|start| start.still).unwrap_or(false)
}

/// Tell the wrapper page that the requested preview screen has drawn its
/// first frame. No-op outside a screen preview.
pub fn report_ready(screen: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if matches!(requested_screen_intent(), Some(ScreenIntent::Show { .. })) {
            unsafe {
                ffi::vn_preview_ready(screen.as_ptr(), screen.len() as u32);
            }
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = screen;
    }
}

/// The JSON `vn_preview.js` forwards to the editor as
/// `{type:"vn-preview-hotspot-visit", …}` (still_play_version 2, #zaukrwkt).
pub fn hotspot_visit_payload(visit: &vn_core::story::PreviewHotspotVisit) -> String {
    serde_json::to_string(visit).unwrap_or_default()
}

/// Tell the editor which zone a «Как видит игрок» click visited.
pub fn report_hotspot_visit(visit: &vn_core::story::PreviewHotspotVisit) {
    let payload = hotspot_visit_payload(visit);
    #[cfg(target_arch = "wasm32")]
    {
        if preview_active() && !payload.is_empty() {
            unsafe {
                ffi::vn_preview_hotspot_visit(payload.as_ptr(), payload.len() as u32);
            }
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = payload;
    }
}

/// Tell the wrapper page that the player could not start or run the story.
/// No-op on native.
pub fn report_error(message: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if preview_active() {
            unsafe {
                ffi::vn_preview_error(message.as_ptr(), message.len() as u32);
            }
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = message;
    }
}

/// Number of audio buffers the browser failed to decode (WebKitGTK without a
/// GStreamer OGG decoder, for example). Always 0 outside the wasm preview.
pub fn audio_failures() -> u32 {
    #[cfg(target_arch = "wasm32")]
    {
        unsafe { ffi::vn_preview_audio_failed_count() }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        0
    }
}

/// Report one structured non-fatal preview warning to the editor bridge.
/// No-op in exported games (no preview query) and on native.
pub fn report_warning(code: &str, asset_path: Option<&str>, message: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        if preview_active() {
            let path = asset_path.unwrap_or("");
            unsafe {
                ffi::vn_preview_warning(
                    code.as_ptr(),
                    code.len() as u32,
                    path.as_ptr(),
                    path.len() as u32,
                    message.as_ptr(),
                    message.len() as u32,
                )
            };
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = (code, asset_path, message);
    }
}

/// Tell the editor preview that the game continues without sound. No-op in
/// exported games (no `?scene=` request) and on native.
pub fn report_audio_warning(message: &str, failed_asset: Option<&str>) {
    report_warning("missing_asset.runtime_audio_missing", failed_asset, message);
}

/// Tell the wrapper page how the story ended. `Some(scene)` = stuck in a loop;
/// `None` = normal end. No-op on native.
pub fn report_end(stuck: Option<&str>) {
    #[cfg(target_arch = "wasm32")]
    unsafe {
        match stuck {
            Some(scene) => ffi::vn_preview_stuck(scene.as_ptr(), scene.len() as u32),
            None => ffi::vn_preview_end(),
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = stuck;
    }
}

#[cfg(target_arch = "wasm32")]
mod ffi {
    extern "C" {
        pub fn vn_preview_query_len() -> i32;
        pub fn vn_preview_query(out_ptr: *mut u8, out_cap: u32) -> i32;
        pub fn vn_preview_stuck(scene_ptr: *const u8, scene_len: u32);
        pub fn vn_preview_end();
        pub fn vn_preview_error(message_ptr: *const u8, message_len: u32);
        pub fn vn_preview_ready(screen_ptr: *const u8, screen_len: u32);
        pub fn vn_preview_audio_failed_count() -> u32;
        pub fn vn_preview_warning(
            code_ptr: *const u8,
            code_len: u32,
            path_ptr: *const u8,
            path_len: u32,
            message_ptr: *const u8,
            message_len: u32,
        );
        pub fn vn_preview_request_len() -> i32;
        pub fn vn_preview_request_read(out_ptr: *mut u8, out_cap: u32) -> i32;
        pub fn vn_preview_swap_len() -> i32;
        pub fn vn_preview_swap_read(out_ptr: *mut u8, out_cap: u32) -> i32;
        pub fn vn_preview_debug_state(state_ptr: *const u8, state_len: u32);
        pub fn vn_preview_hotspot_visit(payload_ptr: *const u8, payload_len: u32);
        pub fn vn_preview_visual_len() -> i32;
        pub fn vn_preview_visual_read(out_ptr: *mut u8, out_cap: u32) -> i32;
        pub fn vn_preview_visual_result(payload_ptr: *const u8, payload_len: u32);
        pub fn vn_preview_stage_len(queue: u32) -> i32;
        pub fn vn_preview_stage_read(queue: u32, out_ptr: *mut u8, out_cap: u32) -> i32;
        pub fn vn_preview_stage_bytes(
            payload_ptr: *const u8,
            payload_len: u32,
            bytes_ptr: *const u8,
            bytes_len: u32,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sample_saves_speak_the_words_of_the_novel() {
        let mut project: vn_core::Project = serde_json::from_value(serde_json::json!({
            "meta": {"format_version": vn_core::FORMAT_VERSION, "title": "Новелла", "start_scene": "a", "variables": []},
            "characters": {},
            "scenes": {"a": {
                "id": "a", "title": "Начало", "graph_pos": {"x": 0.0, "y": 0.0},
                "steps": [
                    {"type": "line", "id": "s1", "speaker": null, "text": " "},
                    {"type": "line", "id": "s2", "speaker": null, "text": "Привет!"}
                ],
                "exit": {"type": "end"}
            }}
        }))
        .unwrap();
        assert_eq!(
            sample_save_words(&project),
            ("Начало".into(), Some("Привет!".into()))
        );
        project.scenes.get_mut("a").unwrap().steps.clear();
        assert_eq!(sample_save_words(&project), ("Начало".into(), None));
        project.meta.start_scene = "gone".into();
        assert_eq!(sample_save_words(&project), ("Новелла".into(), None));
    }

    #[test]
    fn the_language_of_the_loading_screen_is_not_the_players_business() {
        assert_eq!(
            parse_query("?scene=s&still=1&lang=ru"),
            parse_query("?scene=s&still=1")
        );
    }

    #[test]
    fn play_is_read_only_for_a_still() {
        let start = parse_query("?scene=s&step=h&still=1&audio=0&play=1").unwrap();
        assert!(start.still && start.play);
        assert!(!parse_query("?scene=s&step=h&still=1").unwrap().play);
        // A running preview plays anyway; the flag means nothing there.
        assert!(!parse_query("?scene=s&play=1").unwrap().play);
        // The closing choice (`exit`) has no zones: the first frame and a
        // queued still read the same flag, so neither makes a step pending.
        assert!(!parse_query("?scene=s&still=1&exit=1&play=1").unwrap().play);
    }

    #[test]
    fn a_zone_click_tells_the_editor_which_zone_and_what_is_left() {
        let visit = vn_core::story::PreviewHotspotVisit {
            scene: "rooftop".into(),
            step: 2,
            view_id: None,
            hotspot_id: "door".into(),
            step_complete: false,
            required_left: 1,
        };
        assert_eq!(
            hotspot_visit_payload(&visit),
            r#"{"scene":"rooftop","step":2,"hotspot_id":"door","step_complete":false,"required_left":1}"#
        );
        let side = vn_core::story::PreviewHotspotVisit {
            view_id: Some("side".into()),
            ..visit
        };
        assert!(hotspot_visit_payload(&side).contains(r#""view_id":"side""#));
    }

    #[test]
    fn a_still_takes_input_only_as_the_player_sees_it_on_hotspots() {
        // #hmr64dus: «Как видит игрок» on a hotspots moment.
        assert_eq!(still_input(true, true, false), StillInput::Hotspots);
        // A picture of a moment: the editor's stage owns the mouse.
        assert_eq!(still_input(false, true, false), StillInput::Ignore);
        // No zones waiting, or a menu over them: nothing to do.
        assert_eq!(still_input(true, false, false), StillInput::Ignore);
        assert_eq!(still_input(true, true, true), StillInput::Ignore);
    }

    #[test]
    fn parses_preview_only_pause_backlog_and_toast_states() {
        let Some(ScreenIntent::Show { screen, state, .. }) =
            parse_screen_intent("?screen=pause&still=1")
        else {
            panic!("pause intent missing");
        };
        assert_eq!(screen, PreviewScreen::Pause);
        assert_eq!(screen.id(), "pause");
        assert_eq!(state, None);
        let Some(ScreenIntent::Show { screen, .. }) =
            parse_screen_intent("?screen=backlog&still=1")
        else {
            panic!("backlog intent missing");
        };
        assert_eq!(screen, PreviewScreen::Backlog);
        assert_eq!(screen.id(), "backlog");
        let Some(ScreenIntent::Show { screen, state, .. }) =
            parse_screen_intent("?screen=game&state=toast&still=1")
        else {
            panic!("toast intent missing");
        };
        assert_eq!(screen, PreviewScreen::Game);
        assert_eq!(state, Some(PreviewState::Toast));
    }

    #[test]
    fn credits_and_achievements_tabs_open_only_in_the_extras_preview() {
        assert!(credits_tab_requested(
            "?screen=extras&tab=credits&still=1&audio=0"
        ));
        assert!(!credits_tab_requested("?screen=extras&tab=achievements"));
        assert!(!credits_tab_requested("?screen=extras&still=1"));
        assert!(!credits_tab_requested("?screen=help&tab=credits"));
        assert!(!credits_tab_requested(""));
        assert!(!credits_tab());
        assert!(achievements_tab_requested(
            "?screen=extras&tab=achievements&still=1&audio=0"
        ));
        assert!(!achievements_tab_requested("?screen=extras&tab=credits"));
        assert!(!achievements_tab_requested("?screen=extras&still=1"));
        assert!(!achievements_tab_requested("?screen=help&tab=achievements"));
        assert!(!achievements_tab_requested(""));
        assert!(!achievements_tab());
    }

    #[test]
    fn help_tab_comes_from_the_help_preview_query_only() {
        assert_eq!(help_tab_requested("?screen=help&help_tab=1&still=1"), 1);
        assert_eq!(help_tab_requested("screen=help&help_tab=2"), 2);
        assert_eq!(help_tab_requested("?screen=help&help_tab=x"), 0);
        assert_eq!(help_tab_requested("?screen=help"), 0);
        assert_eq!(help_tab_requested("?screen=extras&help_tab=1"), 0);
        assert_eq!(help_tab_requested(""), 0);
        assert_eq!(help_tab(), 0);
    }

    #[test]
    fn options_tab_comes_from_the_settings_preview_query_only() {
        assert_eq!(
            options_tab_requested("?screen=settings&options_tab=1&still=1"),
            1
        );
        assert_eq!(options_tab_requested("screen=settings&options_tab=2"), 2);
        assert_eq!(options_tab_requested("?screen=settings&options_tab=x"), 0);
        assert_eq!(options_tab_requested("?screen=settings"), 0);
        assert_eq!(options_tab_requested("?screen=help&options_tab=1"), 0);
        assert_eq!(options_tab_requested(""), 0);
        assert_eq!(options_tab(), 0);
    }

    #[test]
    fn splash_and_credits_entry_queries_are_preview_only() {
        assert_eq!(splash_entry_requested("?screen=splash&splash_entry=1"), 1);
        assert_eq!(splash_entry_requested("screen=splash&splash_entry=2"), 2);
        assert_eq!(splash_entry_requested("?screen=help&splash_entry=1"), 0);
        assert_eq!(splash_entry_requested("?screen=splash&splash_entry=x"), 0);
        assert_eq!(
            credits_entry_requested("?screen=extras&tab=credits&credits_entry=1:2"),
            Some((1, 2))
        );
        assert_eq!(
            credits_entry_requested("?screen=extras&credits_entry=bad"),
            None
        );
        assert_eq!(credits_entry_requested("?screen=extras"), None);
        assert_eq!(splash_entry(), 0);
        assert_eq!(credits_entry(), None);
    }

    #[test]
    fn visual_edit_flag_is_explicit_and_inert_without_it() {
        assert!(!visual_edit_requested("?scene=a&still=1"));
        assert!(!visual_edit_requested("?visual_edit=0"));
        assert!(visual_edit_requested("?scene=a&visual_edit=1"));
        assert!(visual_edit_requested("visual_edit=true"));
        assert!(!visual_edit_enabled());
        let _ = take_visual_request();
    }

    #[test]
    fn parses_scene_and_optional_step() {
        assert_eq!(
            parse_query("?scene=hallway"),
            Some(PreviewStart {
                scene: "hallway".into(),
                step: None,
                audio: true,
                still: false,
                exit: false,
                play: false,
                all_answers: false,
                lead_in: Vec::new()
            })
        );
        assert_eq!(
            parse_query("scene=rooftop&step=step_2&x=1"),
            Some(PreviewStart {
                scene: "rooftop".into(),
                step: Some("step_2".into()),
                audio: true,
                still: false,
                exit: false,
                play: false,
                all_answers: false,
                lead_in: Vec::new()
            })
        );
        assert_eq!(
            parse_query("?scene=rooftop&step="),
            Some(PreviewStart {
                scene: "rooftop".into(),
                step: None,
                audio: true,
                still: false,
                exit: false,
                play: false,
                all_answers: false,
                lead_in: Vec::new()
            })
        );
    }

    #[test]
    fn parses_the_scenes_leading_in() {
        let start = parse_query("?scene=c&step=l1&still=1&lead_in=a,b%2Cx,").unwrap();
        assert_eq!(start.lead_in, ["a", "b,x"]);
        // Left from the middle, encoded as the editor and the page do, or not.
        for query in [
            "?scene=c&lead_in=a%3As1,b%3Ah2%3Adoor&step=l1",
            "?scene=c&lead_in=a:s1,b:h2:door&step=l1",
        ] {
            let start = parse_query(query).unwrap();
            assert_eq!(start.lead_in, ["a:s1", "b:h2:door"]);
            assert_eq!(start.step.as_deref(), Some("l1"));
        }
        assert_eq!(
            parse_query("?scene=c").unwrap().lead_in,
            Vec::<String>::new()
        );
        assert_eq!(
            parse_query("?scene=c&lead_in=").unwrap().lead_in,
            Vec::<String>::new()
        );
    }

    #[test]
    fn missing_or_empty_scene_is_none() {
        assert_eq!(parse_query(""), None);
        assert_eq!(parse_query("?step=step_1"), None);
        assert_eq!(parse_query("?scene="), None);
    }

    #[test]
    fn decodes_percent_escapes() {
        assert_eq!(
            parse_query("?scene=a%20b&step=s%2D1"),
            Some(PreviewStart {
                scene: "a b".into(),
                step: Some("s-1".into()),
                audio: true,
                still: false,
                exit: false,
                play: false,
                all_answers: false,
                lead_in: Vec::new()
            })
        );
        assert_eq!(parse_query("?scene=a+b").unwrap().scene, "a b");
        assert_eq!(parse_query("?scene=%zz").unwrap().scene, "%zz");
    }

    #[test]
    fn parses_audio_mute_flag() {
        assert!(!parse_query("?scene=a&audio=0").unwrap().audio);
        assert!(!parse_query("?scene=a&audio=false").unwrap().audio);
        assert!(parse_query("?scene=a&audio=1").unwrap().audio);
        assert!(parse_query("?scene=a").unwrap().audio);
        let still = parse_query("?scene=a&step=s2&still=1").unwrap();
        assert!(still.still);
        assert!(!still.audio);
    }

    #[test]
    fn all_answers_is_only_for_an_editing_still() {
        let on = |query: &str| parse_query(query).unwrap().all_answers;
        assert!(on("?scene=a&still=1&all_answers=1"));
        assert!(on("?scene=a&still=1&exit=1&all_answers=1"));
        assert!(!on("?scene=a&still=1"));
        assert!(!on("?scene=a&still=1&all_answers=0"));
        // Playing never shows a hidden answer.
        assert!(!on("?scene=a&all_answers=1"));
        assert!(!on("?scene=a&still=1&play=1&all_answers=1"));
    }

    #[test]
    fn parses_the_end_choice_flag() {
        assert!(parse_query("?scene=a&exit=1&still=1").unwrap().exit);
        assert!(parse_query("?scene=a&exit=true").unwrap().exit);
        assert!(!parse_query("?scene=a&exit=0").unwrap().exit);
        assert!(!parse_query("?scene=a&step=s2").unwrap().exit);
    }

    #[test]
    fn cli_start_scene_wins_over_preview() {
        let preview = parse_query("?scene=hallway&step=s1");
        assert_eq!(
            merge_start(Some("rooftop".into()), preview.clone()),
            (Some("rooftop".into()), None)
        );
        assert_eq!(
            merge_start(None, preview),
            (Some("hallway".into()), Some("s1".into()))
        );
        assert_eq!(merge_start(None, None), (None, None));
    }
    #[test]
    fn debug_state_payload_is_opt_in_and_builds_json_fields() {
        let state = DebugState {
            screen: "story".into(),
            scene: Some("rooftop".into()),
            step: Some(4),
            label: Some("Say \"hello\"".into()),
            hidden: false,
            drawer: true,
            playing: false,
            hotspots: None,
        };
        assert_eq!(debug_state_payload(false, &state), None);
        let json: serde_json::Value =
            serde_json::from_str(&debug_state_payload(true, &state).unwrap()).unwrap();
        assert_eq!(json["screen"], "story");
        assert_eq!(json["scene"], "rooftop");
        assert_eq!(json["step"], 4);
        assert_eq!(json["label"], "Say \"hello\"");
        assert_eq!(json["hidden"], false);
        assert_eq!(json["drawer"], true);
        assert_eq!(json["playing"], false);
        let menu = DebugState {
            screen: "title".into(),
            scene: None,
            step: None,
            label: Some("New Game".into()),
            hidden: false,
            drawer: false,
            playing: false,
            hotspots: None,
        };
        let json: serde_json::Value =
            serde_json::from_str(&debug_state_payload(true, &menu).unwrap()).unwrap();
        assert_eq!(json["scene"], serde_json::Value::Null);
        assert_eq!(json["step"], serde_json::Value::Null);
        assert_eq!(json["label"], "New Game");
    }

    #[test]
    fn debug_state_is_off_without_the_query_flag() {
        assert!(!debug_state_requested(""));
        assert!(!debug_state_requested("?scene=rooftop&debug_state=0"));
        assert!(!debug_state_requested("?debug_state=0&scene=s"));
        assert!(!debug_state_requested("?scene=s&debug=1"));
        assert!(!debug_state_requested("?debug_state="));
        assert!(debug_state_requested("?debug_state=1"));
        assert!(debug_state_requested("scene=s&debug_state=1&audio=0"));
        assert!(debug_state_requested("?debug_state=true"));
        assert!(!debug_enabled(), "native builds never emit debug state");
    }

    #[test]
    fn swap_request_parses_and_rejects_oversized_payloads() {
        let parsed = parse_swap_request(r#"{"project_json":"{}","theme_json":"null"}"#).unwrap();
        assert_eq!(parsed.project_json, "{}");
        assert_eq!(parsed.theme_json.as_deref(), Some("null"));
        assert!(parse_swap_request("{bad").is_err());
        let huge = format!(
            r#"{{"project_json":"{}"}}"#,
            "x".repeat(SWAP_LIMIT_BYTES + 1)
        );
        assert!(parse_swap_request(&huge).unwrap_err().contains("8 MB"));
    }
    fn tiny_bundle(line: &str) -> vn_core::bundle::Bundle {
        let mut files = std::collections::BTreeMap::new();
        files.insert(
            "project.json".into(),
            br#"{"format_version":6,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        let scene = format!(
            r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{{"type":"line","id":"l1","text":{line:?}}}],"exit":{{"type":"end"}}}}"#
        );
        files.insert("scenes/s.json".into(), scene.into_bytes());
        let bytes = vn_core::bundle::pack(&files).unwrap();
        vn_core::bundle::Bundle::open(&bytes).unwrap()
    }

    #[test]
    fn swap_validation_builds_new_story_text_and_rejects_bad_input() {
        let bundle = tiny_bundle("Old text");
        let request = parse_swap_request(&serde_json::json!({
            "project_json": serde_json::json!({
                "meta": {"format_version": 6, "title": "T", "start_scene": "s", "variables": []},
                "characters": {},
                "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0}, "steps": [{"type": "line", "id": "l1", "text": "New text"}], "exit": {"type": "end"}}}
            }).to_string(),
            "theme_json": "null"
        }).to_string()).unwrap();
        let (project, theme, screens) = validate_swap(&bundle, &request).unwrap();
        assert!(screens.is_none());
        let mut story = vn_core::Story::new(&project)
            .unwrap()
            .with_transition_defaults(&theme.transitions);
        match story.advance() {
            vn_core::story::Event::Line { text, .. } => assert_eq!(text, "New text"),
            other => panic!("unexpected event: {other:?}"),
        }
        // Bad JSON, bad theme, and missing assets are errors without producing a new project.
        let bad = SwapRequest {
            project_json: "{broken".into(),
            theme_json: None,
            screens_json: None,
            ..Default::default()
        };
        assert!(validate_swap(&bundle, &bad).is_err());
        let bad_theme = parse_swap_request(&serde_json::json!({"project_json": request.project_json, "theme_json": "{\"bogus\":1}"}).to_string()).unwrap();
        assert!(validate_swap(&bundle, &bad_theme).is_err());
        let missing = parse_swap_request(&serde_json::json!({
            "project_json": serde_json::json!({
                "meta": {"format_version": 6, "title": "T", "start_scene": "s", "variables": []},
                "characters": {},
                "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0}, "steps": [{"type": "background", "id": "b", "asset": "assets/images/missing.png"}], "exit": {"type": "end"}}}
            }).to_string(),
            "theme_json": "null"
        }).to_string()).unwrap();
        let error = validate_swap(&bundle, &missing).unwrap_err();
        assert!(
            error.contains("missing.png") || error.to_lowercase().contains("missing"),
            "{error}"
        );
    }

    #[test]
    fn swap_takes_mp3_names_for_the_packed_ogg_files() {
        let screens = |extension: &str| {
            format!(
                r#"{{"screens_version":1,"jukebox":{{"tracks":[{{"id":"t","title":"T","asset":"assets/audio/song.{extension}"}}]}}}}"#
            )
        };
        let mut files = std::collections::BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            br#"{"format_version":6,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".into(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[{"type":"line","id":"l1","text":"Line"}],"exit":{"type":"end"}}"#.to_vec(),
        );
        files.insert("screens.json".into(), screens("ogg").into_bytes());
        files.insert("assets/audio/song.ogg".into(), b"OggS".to_vec());
        let bytes = vn_core::bundle::pack(&files).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&bytes).unwrap();
        let request = |song: &str| {
            SwapRequest {
            project_json: serde_json::json!({
                "meta": {"format_version": 6, "title": "T", "start_scene": "s", "variables": []},
                "characters": {},
                "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0}, "steps": [
                    {"type": "music", "id": "m", "asset": song},
                    {"type": "sound", "id": "b", "asset": song},
                    {"type": "line", "id": "l1", "text": "Line"}
                ], "exit": {"type": "end"}}}
            })
            .to_string(),
            theme_json: None,
            screens_json: Some(screens("mp3")),
            ..Default::default()
        }
        };
        let (project, _, swapped) =
            validate_swap(&bundle, &request("assets/audio/song.mp3")).unwrap();
        assert!(!swap_changes_screens(&bundle, swapped.as_ref()));
        for step in &project.scenes["s"].steps[..2] {
            let (vn_core::Step::Music {
                asset: Some(asset), ..
            }
            | vn_core::Step::Sound { asset, .. }) = step
            else {
                panic!("expected audio steps");
            };
            assert_eq!(asset, "assets/audio/song.ogg");
        }
        // A sound that is not in the bundle still asks for a reload.
        assert!(validate_swap(&bundle, &request("assets/audio/new.mp3")).is_err());
    }

    #[test]
    fn swap_request_carries_screens_and_changed_screens_force_reload() {
        let bundle = tiny_bundle("Line");
        let project_json = serde_json::json!({
            "meta": {"format_version": 6, "title": "T", "start_scene": "s", "variables": []},
            "characters": {},
            "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0}, "steps": [{"type": "line", "id": "l1", "text": "Line"}], "exit": {"type": "end"}}}
        })
        .to_string();
        let screens = r#"{"screens_version":1,"help":[{"id":"keys","title":"Keys","rows":[{"keys":"H","action":"Hide"}]}]}"#;
        let request = parse_swap_request(
            &serde_json::json!({
                "project_json": project_json,
                "theme_json": "null",
                "screens_json": screens
            })
            .to_string(),
        )
        .unwrap();
        let (_project, _theme, swapped) = validate_swap(&bundle, &request).unwrap();
        let swapped = swapped.expect("screens snapshot parsed");
        assert_eq!(swapped.help[0].rows[0].action, "Hide");
        assert!(swap_changes_screens(&bundle, Some(&swapped)));
        assert!(!swap_changes_screens(&bundle, None));

        for none_text in [
            "null",
            "",
            r#"{"screens_version":1,"extras_order":["jukebox"]}"#,
        ] {
            let none_request = SwapRequest {
                project_json: request.project_json.clone(),
                theme_json: None,
                screens_json: Some(none_text.into()),
                ..Default::default()
            };
            let (_, _, none_screens) = validate_swap(&bundle, &none_request).unwrap();
            assert!(none_screens.is_none(), "{none_text}");
            assert!(!swap_changes_screens(&bundle, none_screens.as_ref()));
        }
        let bad_screens = SwapRequest {
            project_json: request.project_json.clone(),
            theme_json: None,
            screens_json: Some("{broken".into()),
            ..Default::default()
        };
        assert!(validate_swap(&bundle, &bad_screens).is_err());
        let missing_asset = SwapRequest {
            project_json: request.project_json.clone(),
            theme_json: None,
            screens_json: Some(r#"{"screens_version":1,"jukebox":{"tracks":[{"id":"t","title":"T","asset":"assets/audio/missing.ogg"}]}}"#.into()),
            ..Default::default()
        };
        assert!(validate_swap(&bundle, &missing_asset).is_err());

        let with_screens = tiny_bundle_with_screens("Line", screens);
        let (_, _, same) = validate_swap(&with_screens, &request).unwrap();
        assert!(!swap_changes_screens(&with_screens, same.as_ref()));
        let changed = SwapRequest {
            project_json: request.project_json.clone(),
            theme_json: None,
            screens_json: Some(r#"{"screens_version":1,"help":[{"id":"keys","title":"Keys","rows":[{"keys":"H","action":"Edited"}]}]}"#.into()),
            ..Default::default()
        };
        let (_, _, edited) = validate_swap(&with_screens, &changed).unwrap();
        assert!(swap_changes_screens(&with_screens, edited.as_ref()));
    }

    fn tiny_bundle_with_screens(line: &str, screens: &str) -> vn_core::bundle::Bundle {
        let mut files = std::collections::BTreeMap::new();
        files.insert(
            "project.json".into(),
            br#"{"format_version":6,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        let scene = format!(
            r#"{{"id":"s","title":"S","graph_pos":{{"x":0.0,"y":0.0}},"steps":[{{"type":"line","id":"l1","text":{line:?}}}],"exit":{{"type":"end"}}}}"#
        );
        files.insert("scenes/s.json".into(), scene.into_bytes());
        files.insert("screens.json".into(), screens.as_bytes().to_vec());
        let bytes = vn_core::bundle::pack(&files).unwrap();
        vn_core::bundle::Bundle::open(&bytes).unwrap()
    }

    #[test]
    fn swap_appends_the_asset_authors_page_as_the_bundle_does() {
        let screens = r#"{"screens_version":1,"credits":[{"id":"c","title":"Credits","sections":[{"heading":"Story","body":"By us"}]}]}"#;
        let bundle = tiny_bundle_with_screens("Line", screens);
        let page = r#"{"asset_credits_version":1,"groups":[{"licence":"other","entries":[{"name":"logo","author":"Kim","terms":"Ask first"}]}]}"#;
        let request = SwapRequest {
            project_json: serde_json::json!({
                "meta": {"format_version": 6, "title": "T", "start_scene": "s", "variables": []},
                "characters": {},
                "scenes": {"s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0}, "steps": [{"type": "line", "id": "l1", "text": "Line"}], "exit": {"type": "end"}}}
            })
            .to_string(),
            theme_json: Some(
                r#"{"theme_version":4,"strings":{"headings":{"other_licences":"Другие лицензии"}}}"#
                    .into(),
            ),
            screens_json: Some(screens.into()),
            asset_credits_json: Some(page.into()),
        };
        let (_, _, swapped) = validate_swap(&bundle, &request).unwrap();
        let swapped = swapped.unwrap();
        assert_eq!(swapped.credits.len(), 2);
        assert_eq!(swapped.credits[1].sections[0].heading, "Другие лицензии");
        assert_eq!(
            swapped.credits[1].sections[0].body,
            "logo — Kim — Ask first"
        );
        // A page the loaded bundle does not have asks for a reload.
        assert!(swap_changes_screens(&bundle, Some(&swapped)));

        // Without the field the swap keeps the artist's credits only.
        let plain = SwapRequest {
            asset_credits_json: Some("null".into()),
            ..request.clone()
        };
        let (_, _, same) = validate_swap(&bundle, &plain).unwrap();
        assert!(!swap_changes_screens(&bundle, same.as_ref()));

        let bad = SwapRequest {
            asset_credits_json: Some(r#"{"asset_credits_version":2,"groups":[]}"#.into()),
            ..request
        };
        assert!(validate_swap(&bundle, &bad).is_err());
    }

    #[test]
    fn screen_preview_query_maps_ids_and_states() {
        let Some(ScreenIntent::Show {
            screen,
            state,
            still,
            ..
        }) = parse_screen_intent("?screen=settings&audio=0&still=1")
        else {
            panic!("expected screen intent");
        };
        assert_eq!(screen, PreviewScreen::Settings);
        assert_eq!(state, None);
        assert!(still);
        let Some(ScreenIntent::Show {
            screen,
            state,
            warning,
            ..
        }) = parse_screen_intent("?screen=game&state=no_quicksave")
        else {
            panic!("expected game intent");
        };
        assert_eq!(screen, PreviewScreen::Game);
        assert_eq!(state, Some(PreviewState::NoQuicksave));
        assert!(warning.is_none());
        let Some(ScreenIntent::Show {
            screen,
            state,
            warning,
            ..
        }) = parse_screen_intent("?screen=extras&state=normal")
        else {
            panic!("expected extras intent");
        };
        assert_eq!(screen, PreviewScreen::Extras);
        assert_eq!(state, None);
        assert!(warning.is_some());
        assert!(parse_screen_intent("?scene=rooftop").is_none());
    }

    #[test]
    fn unknown_screen_is_a_plain_error_and_bad_state_is_a_warning() {
        let Some(ScreenIntent::Error(message)) = parse_screen_intent("?screen=jukebox") else {
            panic!("expected error");
        };
        assert!(message.contains("Unknown preview screen `jukebox`"));
        let Some(ScreenIntent::Show { state, warning, .. }) =
            parse_screen_intent("?screen=game&state=bogus")
        else {
            panic!("expected game intent");
        };
        assert_eq!(state, Some(PreviewState::Normal));
        assert!(warning.is_some());
    }

    #[test]
    fn every_game_preview_state_is_supported_and_parsed() {
        for state in [
            PreviewState::Normal,
            PreviewState::Choice,
            PreviewState::End,
            PreviewState::NoQuicksave,
            PreviewState::EmptyBacklog,
            PreviewState::NothingToSkip,
            PreviewState::Toast,
        ] {
            assert!(state_supported(state));
            let id = match state {
                PreviewState::Normal => "normal",
                PreviewState::Choice => "choice",
                PreviewState::End => "end",
                PreviewState::NoQuicksave => "no_quicksave",
                PreviewState::EmptyBacklog => "empty_backlog",
                PreviewState::NothingToSkip => "nothing_to_skip",
                PreviewState::Toast => "toast",
            };
            let Some(ScreenIntent::Show {
                state: parsed,
                warning,
                screen,
                ..
            }) = parse_screen_intent(&format!("?screen=game&state={id}"))
            else {
                panic!("expected game intent for {id}");
            };
            assert_eq!(screen, PreviewScreen::Game);
            assert_eq!(parsed, Some(state));
            assert!(warning.is_none());
            let converted: crate::preview_states::PreviewGameState = state.into();
            assert_eq!(converted.id(), id);
        }
    }

    #[test]
    fn game_preview_starts_at_first_narrative_step_of_demo() {
        let project = vn_core::files::from_files([
            (
                "project.json",
                r#"{"format_version":7,"title":"T","start_scene":"rooftop"}"#,
            ),
            (
                "scenes/rooftop.json",
                r#"{"id":"rooftop","title":"R","graph_pos":{"x":0,"y":0},"steps":[{"type":"background","id":"s1","asset":"a.png"},{"type":"music","id":"s2","asset":null},{"type":"line","id":"s4","text":"hello"}],"exit":{"type":"end"}}"#,
            ),
        ])
        .unwrap();
        assert_eq!(
            first_narrative_step_id(&project, "rooftop").as_deref(),
            Some("s4")
        );
        assert_eq!(PreviewScreen::Game.id(), "game");
    }

    #[test]
    fn game_preview_drawer_open_is_limited_to_drawer_theme_game_preview() {
        use vn_core::theme::QuickMode;
        assert!(game_preview_drawer_open(
            QuickMode::Drawer,
            Some(PreviewScreen::Game)
        ));
        assert!(!game_preview_drawer_open(
            QuickMode::Drawer,
            Some(PreviewScreen::Title)
        ));
        assert!(!game_preview_drawer_open(QuickMode::Drawer, None));
        assert!(!game_preview_drawer_open(
            QuickMode::Inline,
            Some(PreviewScreen::Game)
        ));
    }
}
