//! Talking-animation state synced to the rich-text typewriter. Pure timing
//! logic (fake-clock unit tests); runtime.rs only feeds the cue and draws the
//! returned frame.

use std::collections::BTreeMap;

use crate::animation::{AnimationDef, Playback};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cue {
    /// Typewriter is revealing characters (not paused).
    Running,
    /// A `{w}` pause: hold the current talk frame.
    Paused,
    /// Line finished, clicked, instant speed/skip, or no active speaker.
    Rest,
}

struct Player {
    playback: Playback,
    resting: bool,
    last_frame: u64,
    cut_seen: u64,
}

#[derive(Default)]
pub struct Talk {
    players: BTreeMap<(String, String), Player>,
    cuts: BTreeMap<String, u64>,
    active_speaker: Option<String>,
    cue: Cue,
    frame_id: u64,
    dt_ms: f64,
    still: bool,
}

impl Default for Cue {
    fn default() -> Self {
        Cue::Rest
    }
}

impl Talk {
    pub fn new() -> Self {
        Self::default()
    }

    /// Start of a rendered frame; `speaker` is the character id of the current
    /// Line or `None` for narration/choices/end/menus.
    pub fn begin_frame(&mut self, speaker: Option<&str>, cue: Cue, dt_ms: f64, still: bool) {
        self.frame_id += 1;
        self.active_speaker = speaker.map(str::to_string);
        self.cue = if still { Cue::Rest } else { cue };
        self.dt_ms = dt_ms.max(0.0);
        self.still = still;
    }

    /// Reset on new game / load / rollback; the next draw shows stop frames.
    pub fn reset(&mut self) {
        self.players.clear();
        self.cuts.clear();
        self.active_speaker = None;
        self.cue = Cue::Rest;
    }

    /// A repeated `insert_show` with the same id is a cut. If its character is
    /// currently speaking, every talk animation of that character restarts at
    /// frame 0 (not loop_start).
    pub fn note_insert_cut(&mut self, character: Option<&str>) {
        let Some(character) = character else {
            return;
        };
        if self.active_speaker.as_deref() == Some(character)
            && matches!(self.cue, Cue::Running | Cue::Paused)
        {
            *self.cuts.entry(character.to_string()).or_insert(0) += 1;
        }
    }

    /// Frame index for a character's talk animation. Non-speaking characters
    /// and finished/paused/resting states hold the appropriate stop frame;
    /// only the active speaker advances, at most once per rendered frame.
    pub fn frame_for(&mut self, character: &str, asset: &str, def: &AnimationDef) -> usize {
        if def.frames.is_empty() {
            return 0;
        }
        let active = self.active_speaker.as_deref() == Some(character);
        let cue = if active { self.cue } else { Cue::Rest };
        let cut_gen = self.cuts.get(character).copied().unwrap_or(0);
        let frame_id = self.frame_id;
        let dt_ms = self.dt_ms;
        let still = self.still;
        let player = self
            .players
            .entry((character.to_string(), asset.to_string()))
            .or_insert_with(|| {
                let playback = if cue == Cue::Running {
                    Playback::start(def)
                } else {
                    Playback::settled(def)
                };
                Player {
                    playback,
                    resting: cue == Cue::Rest,
                    last_frame: 0,
                    cut_seen: cut_gen,
                }
            });
        if player.cut_seen != cut_gen {
            player.cut_seen = cut_gen;
            player.playback = Playback {
                frame: 0,
                elapsed_ms: 0.0,
                direction: 1,
                done: false,
            };
            player.resting = false;
        }
        if cue == Cue::Rest {
            if !player.resting {
                player.playback = Playback::settled(def);
                player.resting = true;
            }
        } else {
            if player.resting {
                player.playback = if player.cut_seen != cut_gen {
                    Playback {
                        frame: 0,
                        elapsed_ms: 0.0,
                        direction: 1,
                        done: false,
                    }
                } else {
                    Playback::start(def)
                };
                player.resting = false;
            }
            if cue == Cue::Running && !still && player.last_frame != frame_id {
                player.last_frame = frame_id;
                player.playback.advance(def, dt_ms);
            }
        }
        player.playback.frame.min(def.frames.len() - 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::animation::{AnimationExt, AnimationFrame};
    use vn_core::animation::AnimationMode;

    fn make_def(mode: AnimationMode, rest: Option<u32>) -> AnimationDef {
        AnimationDef {
            atlas: "atlas.png".into(),
            frames: (0..4)
                .map(|i| AnimationFrame {
                    x: i * 10,
                    y: 0,
                    w: 10,
                    h: 10,
                    delay_ms: 100,
                })
                .collect(),
            logical_size: [10, 10],
            mode,
            loop_start: 1,
            rest_frame: rest,
        }
    }

    fn frame(t: &mut Talk, def: &AnimationDef, cue: Cue, dt_ms: f64) -> usize {
        t.begin_frame(Some("anna"), cue, dt_ms, false);
        t.frame_for("anna", "talk.json", def)
    }

    #[test]
    fn once_plays_once_and_holds_rest_or_last() {
        let def = make_def(AnimationMode::Once, Some(2));
        let mut t = Talk::new();
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 1);
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 2);
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 3);
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 2, "holds rest");
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 2);
        assert_eq!(def.stop_frame(), 2);

        let last = make_def(AnimationMode::Once, None);
        let mut t = Talk::new();
        for _ in 0..10 {
            frame(&mut t, &last, Cue::Running, 100.0);
        }
        assert_eq!(
            t.frame_for("anna", "talk.json", &last),
            3,
            "no rest frame holds last"
        );
    }

    #[test]
    fn loop_and_ping_pong_cycle_while_running_then_rest() {
        let loop_def = make_def(AnimationMode::Loop, None);
        let mut t = Talk::new();
        // start at loop_start = 1, then cycles 2,3,1,...
        let seq: Vec<usize> = (0..5)
            .map(|_| frame(&mut t, &loop_def, Cue::Running, 100.0))
            .collect();
        assert_eq!(seq, vec![2, 3, 1, 2, 3]);
        assert_eq!(frame(&mut t, &loop_def, Cue::Rest, 100.0), 1);

        let pp = make_def(AnimationMode::PingPong, None);
        let mut t = Talk::new();
        let seq: Vec<usize> = (0..6)
            .map(|_| frame(&mut t, &pp, Cue::Running, 100.0))
            .collect();
        assert_eq!(seq, vec![2, 3, 2, 1, 2, 3]);
        assert_eq!(frame(&mut t, &pp, Cue::Rest, 100.0), 1);
    }

    #[test]
    fn wait_pause_freezes_and_click_instant_skip_go_to_rest() {
        let loop_def = make_def(AnimationMode::Loop, None);
        let mut t = Talk::new();
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 2);
        // {w}: paused holds frame even after a long frame time.
        assert_eq!(frame(&mut t, &loop_def, Cue::Paused, 1000.0), 2);
        assert_eq!(frame(&mut t, &loop_def, Cue::Paused, 1000.0), 2);
        // Resume continues from the held frame.
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 3);
        // Click/instant/skip -> rest stop frame (loop_start = 1).
        assert_eq!(frame(&mut t, &loop_def, Cue::Rest, 100.0), 1);
        // Next talk starts again from the natural start.
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 2);
    }

    #[test]
    fn after_line_holds_rest_until_next_talk_or_hidden_speaker() {
        let def = make_def(AnimationMode::Once, Some(2));
        let mut t = Talk::new();
        frame(&mut t, &def, Cue::Running, 100.0);
        // Line ends/narration: nobody active -> rest frame.
        t.begin_frame(None, Cue::Rest, 100.0, false);
        assert_eq!(t.frame_for("anna", "talk.json", &def), 2);
        // Still rest while narration continues.
        t.begin_frame(None, Cue::Rest, 100.0, false);
        assert_eq!(t.frame_for("anna", "talk.json", &def), 2);
        // Next talk starts from 0 again.
        assert_eq!(frame(&mut t, &def, Cue::Running, 100.0), 1);
    }

    #[test]
    fn repeated_insert_show_cut_restarts_from_frame_zero() {
        let loop_def = make_def(AnimationMode::Loop, None);
        let mut t = Talk::new();
        frame(&mut t, &loop_def, Cue::Running, 100.0); // 2
        frame(&mut t, &loop_def, Cue::Running, 100.0); // 3
        t.note_insert_cut(Some("anna"));
        // Cut forces frame 0 (not loop_start 1), then continues cycling from 0.
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 0.0), 0);
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 100.0), 1);
        // Cut while another character speaks or nobody speaks does nothing.
        t.begin_frame(None, Cue::Rest, 100.0, false);
        t.note_insert_cut(Some("anna"));
        frame(&mut t, &loop_def, Cue::Rest, 100.0);
        assert_eq!(frame(&mut t, &loop_def, Cue::Running, 0.0), 1);
    }

    #[test]
    fn only_speaker_animates_and_still_shows_stop_frame() {
        let loop_def = make_def(AnimationMode::Loop, None);
        let once = make_def(AnimationMode::Once, Some(2));
        let mut t = Talk::new();
        t.begin_frame(Some("anna"), Cue::Running, 100.0, false);
        let bob = t.frame_for("bob", "talk.json", &loop_def);
        let anna = t.frame_for("anna", "talk.json", &loop_def);
        assert_eq!(anna, 2, "speaker starts/advances");
        assert_eq!(bob, 1, "non-speaker holds loop_start stop frame");
        // Still/save/load: stop frame even for the speaker.
        t.begin_frame(Some("anna"), Cue::Running, 100.0, true);
        assert_eq!(t.frame_for("anna", "talk.json", &once), 2);
        t.begin_frame(Some("anna"), Cue::Running, 100.0, false);
        assert_eq!(
            t.frame_for("anna", "talk.json", &once),
            1,
            "starts at 0 then advances one frame"
        );
        t.reset();
        t.begin_frame(Some("anna"), Cue::Rest, 100.0, false);
        assert_eq!(
            t.frame_for("anna", "talk.json", &once),
            2,
            "reset+rest = stop"
        );
    }
}
