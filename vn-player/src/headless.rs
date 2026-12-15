//! Headless story runner: drives [`vn_core::Story`] without a window.
//!
//! Used by the `--headless` command-line mode and by the integration test that
//! walks every branch of `examples/demo`. It performs the same asset checks the
//! real player does (a missing image or audio file is a hard error, never an
//! empty screen), and it never panics on bad data.

use vn_core::bundle::Bundle;
use vn_core::story::{Event, Story, StoryState};

/// How the story ended.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The story reached `end`.
    End,
    /// The story stopped because it hit a transition cycle; the scene id.
    Stuck(String),
}

/// Result of one headless play-through.
#[derive(Clone, Debug)]
pub struct Report {
    /// Human-readable event trace, one line per presented event.
    pub trace: Vec<String>,
    pub outcome: Outcome,
}

impl Report {
    /// The trace as newline-separated text.
    pub fn text(&self) -> String {
        self.trace.join("\n")
    }
}

/// Result of exploring every branch from the start scene.
#[derive(Clone, Debug, Default)]
pub struct WalkReport {
    /// Number of distinct complete play-throughs that reached an ending.
    pub paths: usize,
    /// Story states that got stuck (scene ids); should be empty for a good story.
    pub stuck: Vec<String>,
}

/// Play the story once, picking `choices` in order (the first option is used
/// when the list runs out). Every referenced asset must be present in `bundle`.
pub fn run(
    bundle: &Bundle,
    start_scene: Option<&str>,
    choices: &[usize],
) -> Result<Report, String> {
    let project = bundle.project();
    let mut story = start_story(project, start_scene)?;
    let mut trace = Vec::new();
    let mut next_choice = 0usize;
    let fade_ms = bundle
        .theme()
        .map(|theme| {
            if theme.transitions.scene.kind == vn_core::theme::TransitionKind::Fade {
                theme.transitions.scene.duration_ms as u64
            } else if theme.transitions.background.kind == vn_core::theme::TransitionKind::Fade {
                theme.transitions.background.duration_ms as u64
            } else {
                0
            }
        })
        .unwrap_or(0);
    let fade_color = bundle
        .theme()
        .map(|theme| theme.transitions.color.clone())
        .unwrap_or_default();
    let mut last_scene = String::new();
    let mut last_bg: Option<String> = None;

    loop {
        let event = story.advance();
        if fade_ms > 0 {
            let scene = story.current_scene().to_string();
            let background = story.visual().background.clone();
            if scene != last_scene || background != last_bg {
                trace.push(format!("fade {fade_ms}ms {fade_color}"));
            }
            last_scene = scene;
            last_bg = background;
        }
        if let Some(line) = check_event(bundle, &event)? {
            trace.push(line);
            continue;
        }
        match event {
            Event::Choice { options } => {
                let labels: Vec<String> = options
                    .iter()
                    .map(|option| crate::display_text(&option.text))
                    .collect();
                trace.push(format!("choice: {}", labels.join(" | ")));
                let index = choices.get(next_choice).copied().unwrap_or(0);
                next_choice += 1;
                trace.push(format!("choose {index}"));
                story
                    .choose(index)
                    .map_err(|error| format!("cannot choose option {index}: {error}"))?;
            }
            Event::SceneChange { .. } => {}
            Event::End => {
                if let Some(scene) = story.stuck_at() {
                    trace.push(format!("stuck {scene}"));
                    return Ok(Report {
                        trace,
                        outcome: Outcome::Stuck(scene.to_string()),
                    });
                }
                trace.push("end".to_string());
                return Ok(Report {
                    trace,
                    outcome: Outcome::End,
                });
            }
            other => {
                return Err(format!(
                    "internal error: event not handled by check_event: {other:?}"
                ))
            }
        }
    }
}

/// Explore every reachable branch from the start scene (depth-first), checking
/// assets along the way. A branch that never ends (a choice loop) is reported as
/// stuck rather than hanging forever.
pub fn walk_all(bundle: &Bundle) -> Result<WalkReport, String> {
    let project = bundle.project();
    let story = Story::new(project).map_err(|error| error.to_string())?;
    let mut report = WalkReport::default();
    explore(bundle, story.state().clone(), 0, &mut report)?;
    Ok(report)
}

/// Bound for [`walk_all`] so a story whose choices loop back forever fails with
/// a clear error instead of recursing until the stack overflows.
const MAX_WALK_DEPTH: usize = 500;

fn explore(
    bundle: &Bundle,
    state: StoryState,
    depth: usize,
    report: &mut WalkReport,
) -> Result<(), String> {
    if depth > MAX_WALK_DEPTH {
        return Err(format!(
            "branch exploration exceeded {MAX_WALK_DEPTH} choices; the story probably loops"
        ));
    }

    let project = bundle.project();
    let mut story = Story::from_state(project, state).map_err(|error| error.to_string())?;

    loop {
        let event = story.advance();
        check_event(bundle, &event)?;
        match event {
            Event::Choice { options } => {
                let base = story.state().clone();
                for index in 0..options.len() {
                    let mut branch = Story::from_state(project, base.clone())
                        .map_err(|error| error.to_string())?;
                    branch
                        .choose(index)
                        .map_err(|error| format!("cannot choose option {index}: {error}"))?;
                    explore(bundle, branch.state().clone(), depth + 1, report)?;
                }
                return Ok(());
            }
            Event::End => {
                if let Some(scene) = story.stuck_at() {
                    report.stuck.push(scene.to_string());
                } else {
                    report.paths += 1;
                }
                return Ok(());
            }
            _ => {}
        }
    }
}

/// Verify the asset an event points at exists and build its trace line.
///
/// Returns `Some(trace line)` for a presentable event (`Line`) and `None` for
/// side events that have been checked (background/sprite/music/sound). `End` and
/// `Choice` also return `None`; the caller handles them.
fn check_event(bundle: &Bundle, event: &Event) -> Result<Option<String>, String> {
    match event {
        Event::Background { asset, .. } => {
            require_asset(bundle, asset)?;
            Ok(Some(format!("background {asset}")))
        }
        Event::Show {
            character,
            expression,
            position,
            asset,
            ..
        } => {
            let asset = asset.as_deref().ok_or_else(|| {
                format!(
                    "character `{character}` has no image for expression `{expression}` \
                     (add it to the character library)"
                )
            })?;
            require_asset(bundle, asset)?;
            Ok(Some(format!(
                "show {character} {expression} {position:?} {asset}"
            )))
        }
        Event::Hide { character, .. } => Ok(Some(format!("hide {character}"))),
        Event::Line {
            speaker_name,
            text,
            key,
            ..
        } => {
            let name = speaker_name.as_deref().unwrap_or("narration");
            let text = crate::display_text(text);
            Ok(Some(format!("line {name}: {text}  [{key}]")))
        }
        Event::Music { asset, looping } => {
            if let Some(asset) = asset {
                require_asset(bundle, asset)?;
            }
            Ok(Some(match (asset, looping) {
                (Some(asset), true) => format!("music {asset} loop"),
                (Some(asset), false) => format!("music {asset}"),
                (None, _) => "music stop".to_string(),
            }))
        }
        Event::Sound { asset } => {
            require_asset(bundle, asset)?;
            Ok(Some(format!("sound {asset}")))
        }
        Event::Camera {
            zoom,
            x,
            y,
            duration_ms,
            easing,
            wait,
        } => Ok(Some(format!(
            "camera zoom {zoom:.3} focus ({x:.3}, {y:.3}) {duration_ms}ms {easing:?} wait={wait}"
        ))),
        Event::CameraShake {
            strength,
            duration_ms,
        } => Ok(Some(format!(
            "camera_shake strength {strength:.2} {duration_ms}ms"
        ))),
        Event::SceneEffect {
            effects,
            duration_ms,
            ..
        } => Ok(Some(format!(
            "scene_effect blur {:.2} dim {:.2} desat {:.2} {duration_ms}ms",
            effects.blur, effects.dim, effects.desaturate
        ))),
        Event::InsertShow { insert, asset, .. } => {
            if let Some(asset) = asset {
                require_asset(bundle, asset)?;
            }
            Ok(Some(format!("insert_show {insert}")))
        }
        Event::InsertHide { insert, .. } => Ok(Some(format!("insert_hide {insert}"))),
        Event::SceneChange { .. } | Event::Hotspots { .. } | Event::Choice { .. } | Event::End => {
            Ok(None)
        }
    }
}

#[cfg_attr(target_arch = "wasm32", allow(unused_variables))]
fn require_asset(bundle: &Bundle, path: &str) -> Result<(), String> {
    let bytes = match bundle.asset(path) {
        Ok(Some(bytes)) => bytes,
        Ok(None) => return Err(format!("missing asset `{path}` in the game bundle")),
        Err(error) => return Err(format!("could not read asset `{path}`: {error}")),
    };
    if crate::audio::extension(path).is_some() {
        #[cfg(not(target_arch = "wasm32"))]
        crate::audio_probe::probe(path, &bytes)
            .map_err(|error| format!("audio `{path}` cannot be played: {error}"))?;
    }
    Ok(())
}

fn start_story<'a>(
    project: &'a vn_core::Project,
    start_scene: Option<&str>,
) -> Result<Story<'a>, String> {
    match start_scene {
        Some(scene) => Story::start_at(project, scene)
            .map_err(|error| format!("cannot start at scene `{scene}`: {error}")),
        None => Story::new(project).map_err(|error| error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn v6_rich_text_is_plain_for_display() {
        assert_eq!(crate::display_text("Hmm {{sigh}"), "Hmm {sigh}");
        assert_eq!(crate::display_text("{b}x{/b}"), "x");
    }
}
