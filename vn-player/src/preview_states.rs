//! Pure setup for the editor's in-game preview states. No macroquad, I/O or
//! storage: a preview state is simulated in memory from the project's start
//! scene so the runtime can show the real screen without touching saves.

use vn_core::story::{BacklogLine, ChoiceView, Event, Story, StoryState};
use vn_core::Project;

/// The six in-game preview states offered by the editor.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PreviewGameState {
    Normal,
    Choice,
    End,
    NoQuicksave,
    EmptyBacklog,
    NothingToSkip,
    Toast,
}

impl From<crate::preview::PreviewState> for PreviewGameState {
    fn from(state: crate::preview::PreviewState) -> Self {
        use crate::preview::PreviewState as S;
        match state {
            S::Normal => Self::Normal,
            S::Choice => Self::Choice,
            S::End => Self::End,
            S::NoQuicksave => Self::NoQuicksave,
            S::EmptyBacklog => Self::EmptyBacklog,
            S::NothingToSkip => Self::NothingToSkip,
            S::Toast => Self::Toast,
        }
    }
}

impl PreviewGameState {
    pub const ALL: [PreviewGameState; 7] = [
        PreviewGameState::Normal,
        PreviewGameState::Choice,
        PreviewGameState::End,
        PreviewGameState::NoQuicksave,
        PreviewGameState::EmptyBacklog,
        PreviewGameState::NothingToSkip,
        PreviewGameState::Toast,
    ];

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "normal" => Some(Self::Normal),
            "choice" => Some(Self::Choice),
            "end" => Some(Self::End),
            "no_quicksave" => Some(Self::NoQuicksave),
            "empty_backlog" => Some(Self::EmptyBacklog),
            "nothing_to_skip" => Some(Self::NothingToSkip),
            "toast" => Some(Self::Toast),
            _ => None,
        }
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::Normal => "normal",
            Self::Choice => "choice",
            Self::End => "end",
            Self::NoQuicksave => "no_quicksave",
            Self::EmptyBacklog => "empty_backlog",
            Self::NothingToSkip => "nothing_to_skip",
            Self::Toast => "toast",
        }
    }
}

/// The screen frame the runtime should build for a preview setup.
#[derive(Clone, Debug, PartialEq)]
pub enum PreviewFrame {
    Line(Box<BacklogLine>),
    Choice(Vec<ChoiceView>),
    End { stuck: Option<String> },
}

/// Everything the runtime needs to show an in-game preview state.
#[derive(Clone, Debug, PartialEq)]
pub struct PreviewStorySetup {
    /// Ready for `Story::from_state`; no persistent data is involved.
    pub state: StoryState,
    pub frame: PreviewFrame,
    pub quick_save_exists: bool,
    /// Whether the preview line is treated as already read for Skip rules.
    pub line_seen: bool,
    /// Skip-unread setting used for the real `quick_action_available` check.
    pub skip_unread: bool,
    /// Preview-only: show a normal toast (used by the `game/toast` state).
    pub toast: bool,
}

const MAX_PREVIEW_STEPS: usize = 10_000;

#[derive(Clone, Copy)]
enum Goal {
    Line,
    Choice,
    End,
}

impl Goal {
    fn unreachable(self) -> &'static str {
        match self {
            Goal::Line => "This project has no line to preview",
            Goal::Choice => "This project has no choice to preview",
            Goal::End => "This project has no end to preview",
        }
    }
}

enum Position {
    Line(Box<(StoryState, BacklogLine)>),
    Choice(Box<(StoryState, Vec<ChoiceView>)>),
    End(Box<(StoryState, Option<String>)>),
}

/// Simulate the story in memory from the project's start scene until `goal`.
/// Choices and hotspots on the way are passed with their first visible option
/// (the same assumption `visual_state_at` uses) so earlier steps leave their
/// visual state without touching any save/settings storage.
fn find_position(project: &Project, goal: Goal) -> Result<Position, String> {
    let mut story = Story::new(project).map_err(|error| error.to_string())?;
    for _ in 0..MAX_PREVIEW_STEPS {
        let event = story.advance();
        match event {
            Event::Line { .. } => {
                if matches!(goal, Goal::Line) {
                    let state = story.state().clone();
                    let line = state
                        .visual
                        .current_line
                        .clone()
                        .ok_or_else(|| Goal::Line.unreachable().to_string())?;
                    return Ok(Position::Line(Box::new((state, line))));
                }
            }
            Event::Choice { options } => {
                if matches!(goal, Goal::Choice) {
                    return Ok(Position::Choice(Box::new((story.state().clone(), options))));
                }
                story.choose(0).map_err(|error| error.to_string())?;
            }
            Event::Hotspots { .. } => {
                if story.choose_hotspot(0).is_err() {
                    return Err(goal.unreachable().to_string());
                }
            }
            Event::End => {
                if matches!(goal, Goal::End) {
                    let state = story.state().clone();
                    let stuck = state.stuck.clone();
                    return Ok(Position::End(Box::new((state, stuck))));
                }
                return Err(goal.unreachable().to_string());
            }
            _ => {}
        }
    }
    Err(goal.unreachable().to_string())
}

/// State id -> the preview story setup it needs. Returns a plain message when
/// the requested state is not reachable in this project.
pub fn setup_for_state(
    project: &Project,
    state: PreviewGameState,
) -> Result<PreviewStorySetup, String> {
    match state {
        PreviewGameState::Normal
        | PreviewGameState::NoQuicksave
        | PreviewGameState::EmptyBacklog
        | PreviewGameState::NothingToSkip
        | PreviewGameState::Toast => {
            let Position::Line(boxed) = find_position(project, Goal::Line)? else {
                unreachable!("line goal returned another position");
            };
            let (mut story_state, line) = *boxed;
            let empty_backlog = state == PreviewGameState::EmptyBacklog;
            let nothing_to_skip = state == PreviewGameState::NothingToSkip;
            if empty_backlog {
                story_state.backlog.clear();
            }
            Ok(PreviewStorySetup {
                state: story_state,
                frame: PreviewFrame::Line(Box::new(line)),
                quick_save_exists: state != PreviewGameState::NoQuicksave,
                line_seen: !nothing_to_skip,
                skip_unread: false,
                toast: state == PreviewGameState::Toast,
            })
        }
        PreviewGameState::Choice => {
            let Position::Choice(boxed) = find_position(project, Goal::Choice)? else {
                unreachable!("choice goal returned another position");
            };
            let (state, options) = *boxed;
            Ok(PreviewStorySetup {
                state,
                frame: PreviewFrame::Choice(options),
                quick_save_exists: true,
                line_seen: false,
                skip_unread: false,
                toast: false,
            })
        }
        PreviewGameState::End => {
            let Position::End(boxed) = find_position(project, Goal::End)? else {
                unreachable!("end goal returned another position");
            };
            let (state, stuck) = *boxed;
            Ok(PreviewStorySetup {
                state,
                frame: PreviewFrame::End { stuck },
                quick_save_exists: true,
                line_seen: false,
                skip_unread: false,
                toast: false,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingame::{quick_action_available, QuickContext, StoryMode};
    use vn_core::theme::QuickAction;

    fn project(json: &str) -> Project {
        serde_json::from_str(json).unwrap()
    }

    fn base(steps: &str, exit: &str) -> String {
        format!(
            r#"{{
              "meta": {{"format_version": 7, "title": "P", "start_scene": "s", "variables": [
                {{"id": "seen", "kind": "bool", "default": false}}
              ]}},
              "characters": {{}},
              "scenes": {{
                "s": {{
                  "id": "s", "title": "S", "graph_pos": {{"x": 0.0, "y": 0.0}},
                  "steps": {steps},
                  "exit": {exit}
                }}
              }}
            }}"#
        )
    }

    fn line_project() -> Project {
        project(&base(
            r#"[
              {"type":"background","id":"bg","asset":"assets/bg.png"},
              {"type":"line","id":"l1","text":"First line"}
            ]"#,
            r#"{"type":"end"}"#,
        ))
    }

    fn choice_project() -> Project {
        project(
            r#"{
              "meta": {"format_version": 7, "title": "P", "start_scene": "s", "variables": [
                {"id": "seen", "kind": "bool", "default": false}
              ]},
              "characters": {},
              "scenes": {
                "s": {
                  "id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0},
                  "steps": [
                    {"type":"background","id":"bg","asset":"assets/bg.png"},
                    {"type":"line","id":"l1","text":"Before choice"},
                    {"type":"choice","id":"c1","options":[
                      {"label":"Talk","effects":[{"type":"set","variable":"seen","value":true}],"then":{"goto":"other"}},
                      {"label":"Leave","then":{"goto":"other"}}
                    ]},
                    {"type":"choice","id":"c2","options":[{"label":"Second","then":"continue"}]}
                  ],
                  "exit": {"type":"end"}
                },
                "other": {
                  "id": "other", "title": "Other", "graph_pos": {"x": 1.0, "y": 0.0},
                  "steps": [
                    {"type":"background","id":"bg2","asset":"assets/bg2.png"},
                    {"type":"line","id":"l2","text":"After choice"}
                  ],
                  "exit": {"type":"end"}
                }
              }
            }"#,
        )
    }

    #[test]
    fn state_ids_round_trip_and_reject_unknown() {
        for state in PreviewGameState::ALL {
            assert_eq!(PreviewGameState::from_id(state.id()), Some(state));
        }
        assert_eq!(PreviewGameState::from_id("bogus"), None);
        assert_eq!(
            PreviewGameState::ALL.map(PreviewGameState::id),
            [
                "normal",
                "choice",
                "end",
                "no_quicksave",
                "empty_backlog",
                "nothing_to_skip",
                "toast"
            ]
        );
    }

    #[test]
    fn toast_state_keeps_the_line_and_flags_a_toast() {
        let setup = setup_for_state(&line_project(), PreviewGameState::Toast).unwrap();
        assert!(setup.toast);
        assert!(matches!(&setup.frame, PreviewFrame::Line(line) if line.text == "First line"));
        let normal = setup_for_state(&line_project(), PreviewGameState::Normal).unwrap();
        assert!(!normal.toast);
    }

    #[test]
    fn normal_is_the_first_line_with_skip_available_and_quicksave() {
        let setup = setup_for_state(&line_project(), PreviewGameState::Normal).unwrap();
        let PreviewFrame::Line(line) = &setup.frame else {
            panic!("expected a line frame");
        };
        assert_eq!(line.text, "First line");
        assert_eq!(
            setup.state.visual.background.as_deref(),
            Some("assets/bg.png")
        );
        assert_eq!(setup.state.backlog.len(), 1);
        assert!(setup.quick_save_exists);
        assert!(setup.line_seen);
        assert!(!setup.skip_unread);
        let ctx = QuickContext {
            mode: StoryMode::Line,
            quick_save_exists: setup.quick_save_exists,
            any_save_exists: false,
            backlog_len: setup.state.backlog.len(),
            line_skippable: setup.line_seen || setup.skip_unread,
        };
        assert!(quick_action_available(QuickAction::Quicksave, ctx));
        assert!(quick_action_available(QuickAction::Backlog, ctx));
        assert!(quick_action_available(QuickAction::Skip, ctx));
    }

    #[test]
    fn no_quicksave_keeps_the_first_line_but_disables_quickload() {
        let setup = setup_for_state(&line_project(), PreviewGameState::NoQuicksave).unwrap();
        assert!(matches!(&setup.frame, PreviewFrame::Line(line) if line.text == "First line"));
        assert!(!setup.quick_save_exists);
        let ctx = QuickContext {
            mode: StoryMode::Line,
            quick_save_exists: setup.quick_save_exists,
            any_save_exists: false,
            backlog_len: setup.state.backlog.len(),
            line_skippable: setup.line_seen || setup.skip_unread,
        };
        assert!(!quick_action_available(QuickAction::Quickload, ctx));
        assert!(quick_action_available(QuickAction::Skip, ctx));
    }

    #[test]
    fn choice_stops_at_the_first_choice_with_earlier_visual_state() {
        let setup = setup_for_state(&choice_project(), PreviewGameState::Choice).unwrap();
        let PreviewFrame::Choice(options) = &setup.frame else {
            panic!("expected a choice frame");
        };
        assert_eq!(options.len(), 2);
        assert_eq!(options[0].text, "Talk");
        assert_eq!(options[1].text, "Leave");
        assert!(setup.state.pending.is_some());
        assert_eq!(setup.state.backlog.len(), 1);
        assert_eq!(setup.state.backlog[0].text, "Before choice");
        assert_eq!(
            setup.state.visual.background.as_deref(),
            Some("assets/bg.png")
        );
        // The first choice's set effect has not run yet.
        assert_eq!(
            setup.state.variables.get("seen"),
            Some(&vn_core::model::Value::Bool(false))
        );
    }

    #[test]
    fn end_reaches_the_end_after_following_the_first_choice() {
        let setup = setup_for_state(&choice_project(), PreviewGameState::End).unwrap();
        assert_eq!(setup.frame, PreviewFrame::End { stuck: None });
        assert!(setup.state.finished);
        assert!(setup.state.pending.is_none());
        assert_eq!(setup.state.scene, "other");
        assert_eq!(
            setup.state.visual.background.as_deref(),
            Some("assets/bg2.png")
        );
        let texts: Vec<&str> = setup
            .state
            .backlog
            .iter()
            .map(|l| l.text.as_str())
            .collect();
        assert_eq!(texts, ["Before choice", "After choice"]);
        assert_eq!(
            setup.state.variables.get("seen"),
            Some(&vn_core::model::Value::Bool(true)),
            "first choice effects are applied on the path to the end"
        );
    }

    #[test]
    fn empty_backlog_shows_the_first_line_with_backlog_disabled_by_the_real_rule() {
        let setup = setup_for_state(&line_project(), PreviewGameState::EmptyBacklog).unwrap();
        assert!(matches!(&setup.frame, PreviewFrame::Line(line) if line.text == "First line"));
        assert!(setup.state.backlog.is_empty());
        let ctx = QuickContext {
            mode: StoryMode::Line,
            quick_save_exists: setup.quick_save_exists,
            any_save_exists: false,
            backlog_len: setup.state.backlog.len(),
            line_skippable: setup.line_seen || setup.skip_unread,
        };
        assert!(!quick_action_available(QuickAction::Backlog, ctx));
        assert!(quick_action_available(QuickAction::Skip, ctx));
    }

    #[test]
    fn nothing_to_skip_disables_skip_by_the_real_rule() {
        let setup = setup_for_state(&line_project(), PreviewGameState::NothingToSkip).unwrap();
        assert!(matches!(&setup.frame, PreviewFrame::Line(line) if line.text == "First line"));
        assert!(!setup.line_seen);
        assert!(!setup.skip_unread);
        assert_eq!(setup.state.backlog.len(), 1);
        let ctx = QuickContext {
            mode: StoryMode::Line,
            quick_save_exists: setup.quick_save_exists,
            any_save_exists: false,
            backlog_len: setup.state.backlog.len(),
            line_skippable: setup.line_seen || setup.skip_unread,
        };
        assert!(!quick_action_available(QuickAction::Skip, ctx));
        assert!(quick_action_available(QuickAction::Backlog, ctx));
    }

    #[test]
    fn unreachable_states_return_plain_messages() {
        let no_choice = line_project();
        assert_eq!(
            setup_for_state(&no_choice, PreviewGameState::Choice).unwrap_err(),
            "This project has no choice to preview"
        );
        let no_line = project(&base(
            r#"[{"type":"background","id":"bg","asset":"assets/bg.png"}]"#,
            r#"{"type":"end"}"#,
        ));
        for state in [
            PreviewGameState::Normal,
            PreviewGameState::NoQuicksave,
            PreviewGameState::EmptyBacklog,
            PreviewGameState::NothingToSkip,
        ] {
            assert_eq!(
                setup_for_state(&no_line, state).unwrap_err(),
                "This project has no line to preview"
            );
        }
        let loop_forever = project(&base(
            r#"[{"type":"choice","id":"c","options":[{"label":"Again","then":{"goto":"s"}}]}]"#,
            r#"{"type":"end"}"#,
        ));
        assert_eq!(
            setup_for_state(&loop_forever, PreviewGameState::End).unwrap_err(),
            "This project has no end to preview"
        );
    }
}
