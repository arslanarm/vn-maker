//! Pure Extras → Jukebox state machine, music save/restore session and small
//! audio-duration reader. No macroquad dependency so tests run headless.

use std::collections::BTreeSet;

use vn_core::screens::JukeboxTrack;

/// Used when a track's container duration cannot be read (progress is still
/// display-only; playback itself follows the real audio track).
pub const DEFAULT_TRACK_DURATION_MS: f64 = 180_000.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JukeboxTransport {
    Prev,
    Play,
    Stop,
    Next,
    Loop,
}

impl JukeboxTransport {
    pub const ALL: [JukeboxTransport; 5] = [
        JukeboxTransport::Prev,
        JukeboxTransport::Play,
        JukeboxTransport::Stop,
        JukeboxTransport::Next,
        JukeboxTransport::Loop,
    ];

    pub fn index(self) -> usize {
        match self {
            JukeboxTransport::Prev => 0,
            JukeboxTransport::Play => 1,
            JukeboxTransport::Stop => 2,
            JukeboxTransport::Next => 3,
            JukeboxTransport::Loop => 4,
        }
    }

    pub fn from_index(index: usize) -> JukeboxTransport {
        JukeboxTransport::ALL[index.min(JukeboxTransport::ALL.len() - 1)]
    }

    pub fn step(self, forward: bool) -> JukeboxTransport {
        let count = JukeboxTransport::ALL.len();
        let index = (self.index() + if forward { 1 } else { count - 1 }) % count;
        JukeboxTransport::from_index(index)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JukeboxFocus {
    Track(usize),
    Transport(JukeboxTransport),
    Volume,
}

/// Audio side effect requested by the state machine.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JukeboxAction {
    Play { track: usize },
    Stop,
}

#[derive(Clone, Debug, PartialEq)]
pub struct JukeboxState {
    /// Cursor in the track list (focus / selection).
    pub selected: usize,
    /// Track currently loaded in the transport, if any.
    pub current: Option<usize>,
    pub playing: bool,
    pub elapsed_ms: f64,
    /// Loop toggle; starts from the selected track's `loop` field on play.
    pub loop_enabled: bool,
    pub focus: JukeboxFocus,
    /// True while the pointer drags the volume slider (input glue).
    pub volume_drag: bool,
}

impl Default for JukeboxState {
    fn default() -> Self {
        JukeboxState {
            selected: 0,
            current: None,
            playing: false,
            elapsed_ms: 0.0,
            loop_enabled: false,
            focus: JukeboxFocus::Track(0),
            volume_drag: false,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct JukeboxTrackView {
    pub title: String,
    pub locked: bool,
}

pub fn track_locked(track: &JukeboxTrack, unlocked: &BTreeSet<String>) -> bool {
    track
        .requires_achievement
        .as_ref()
        .is_some_and(|id| !unlocked.contains(id))
}

pub fn track_view(
    track: &JukeboxTrack,
    unlocked: &BTreeSet<String>,
    locked_text: &str,
) -> JukeboxTrackView {
    let locked = track_locked(track, unlocked);
    let fallback = {
        let trimmed = locked_text.trim();
        if trimmed.is_empty() {
            "???"
        } else {
            trimmed
        }
    };
    JukeboxTrackView {
        title: if locked {
            fallback.to_string()
        } else {
            track.title.clone()
        },
        locked,
    }
}

impl JukeboxState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn clamp(&mut self, tracks: &[JukeboxTrack]) {
        if tracks.is_empty() {
            self.selected = 0;
            self.current = None;
            self.playing = false;
            self.elapsed_ms = 0.0;
            self.focus = JukeboxFocus::Track(0);
            return;
        }
        self.selected = self.selected.min(tracks.len() - 1);
        if let Some(current) = self.current {
            if current >= tracks.len() {
                self.current = None;
                self.playing = false;
                self.elapsed_ms = 0.0;
            }
        }
        self.focus = match self.focus {
            JukeboxFocus::Track(_) => JukeboxFocus::Track(self.selected),
            other => other,
        };
    }

    /// Move the track-list cursor without changing playback (keyboard arrows).
    pub fn move_selection(&mut self, delta: i32, tracks: &[JukeboxTrack]) {
        if tracks.is_empty() {
            self.selected = 0;
            self.focus = JukeboxFocus::Track(0);
            return;
        }
        let count = tracks.len() as i32;
        let next = (self.selected as i32 + delta).rem_euclid(count) as usize;
        self.selected = next;
        self.focus = JukeboxFocus::Track(next);
    }

    /// Play the currently selected track. Locked tracks are refused.
    pub fn play_selected(
        &mut self,
        tracks: &[JukeboxTrack],
        unlocked: &BTreeSet<String>,
    ) -> Option<JukeboxAction> {
        if tracks.is_empty() {
            return None;
        }
        self.selected = self.selected.min(tracks.len() - 1);
        let track = &tracks[self.selected];
        if track_locked(track, unlocked) {
            return None;
        }
        self.current = Some(self.selected);
        self.playing = true;
        self.elapsed_ms = 0.0;
        self.loop_enabled = track.r#loop;
        self.focus = JukeboxFocus::Track(self.selected);
        Some(JukeboxAction::Play {
            track: self.selected,
        })
    }

    /// Clicking a track selects it and starts it when unlocked; a locked track
    /// is refused and stops any previous playback instead of playing it.
    pub fn select_track(
        &mut self,
        index: usize,
        tracks: &[JukeboxTrack],
        unlocked: &BTreeSet<String>,
    ) -> Option<JukeboxAction> {
        if tracks.is_empty() {
            return None;
        }
        let index = index.min(tracks.len() - 1);
        self.selected = index;
        self.focus = JukeboxFocus::Track(index);
        if track_locked(&tracks[index], unlocked) {
            let was_playing = self.playing || self.current.is_some();
            self.playing = false;
            self.current = None;
            self.elapsed_ms = 0.0;
            return was_playing.then_some(JukeboxAction::Stop);
        }
        self.play_selected(tracks, unlocked)
    }

    pub fn stop(&mut self) -> JukeboxAction {
        self.playing = false;
        self.current = None;
        self.elapsed_ms = 0.0;
        JukeboxAction::Stop
    }

    pub fn next(
        &mut self,
        tracks: &[JukeboxTrack],
        unlocked: &BTreeSet<String>,
    ) -> Option<JukeboxAction> {
        self.step_track(1, tracks, unlocked)
    }

    pub fn prev(
        &mut self,
        tracks: &[JukeboxTrack],
        unlocked: &BTreeSet<String>,
    ) -> Option<JukeboxAction> {
        self.step_track(-1, tracks, unlocked)
    }

    fn step_track(
        &mut self,
        delta: i32,
        tracks: &[JukeboxTrack],
        unlocked: &BTreeSet<String>,
    ) -> Option<JukeboxAction> {
        if tracks.is_empty() {
            return None;
        }
        let count = tracks.len() as i32;
        let next = (self.selected as i32 + delta).rem_euclid(count) as usize;
        self.selected = next;
        self.focus = JukeboxFocus::Track(next);
        if !self.playing {
            return None;
        }
        if track_locked(&tracks[next], unlocked) {
            return Some(self.stop());
        }
        self.play_selected(tracks, unlocked)
    }

    pub fn toggle_loop(&mut self) -> Option<JukeboxAction> {
        self.loop_enabled = !self.loop_enabled;
        if self.playing {
            if let Some(track) = self.current {
                self.elapsed_ms = 0.0;
                return Some(JukeboxAction::Play { track });
            }
        }
        None
    }

    pub fn activate_transport(
        &mut self,
        transport: JukeboxTransport,
        tracks: &[JukeboxTrack],
        unlocked: &BTreeSet<String>,
    ) -> Option<JukeboxAction> {
        self.focus = JukeboxFocus::Transport(transport);
        match transport {
            JukeboxTransport::Prev => self.prev(tracks, unlocked),
            JukeboxTransport::Play => self.play_selected(tracks, unlocked),
            JukeboxTransport::Stop => Some(self.stop()),
            JukeboxTransport::Next => self.next(tracks, unlocked),
            JukeboxTransport::Loop => self.toggle_loop(),
        }
    }

    /// Advance the progress clock. Loop wraps at the end; non-loop stops.
    pub fn tick(&mut self, dt_ms: f64, durations_ms: &[f64]) -> Option<JukeboxAction> {
        if !self.playing {
            return None;
        }
        let current = self.current?;
        let duration = durations_ms
            .get(current)
            .copied()
            .filter(|d| d.is_finite() && *d > 0.0)
            .unwrap_or(DEFAULT_TRACK_DURATION_MS);
        self.elapsed_ms += dt_ms.max(0.0);
        if self.elapsed_ms < duration {
            return None;
        }
        if self.loop_enabled {
            self.elapsed_ms %= duration;
            None
        } else {
            Some(self.stop())
        }
    }

    pub fn progress(&self, durations_ms: &[f64]) -> f32 {
        let Some(current) = self.current else {
            return 0.0;
        };
        if !self.playing && self.elapsed_ms <= 0.0 {
            return 0.0;
        }
        let duration = durations_ms
            .get(current)
            .copied()
            .filter(|d| d.is_finite() && *d > 0.0)
            .unwrap_or(DEFAULT_TRACK_DURATION_MS);
        (self.elapsed_ms / duration).clamp(0.0, 1.0) as f32
    }

    pub fn now_playing_title<'a>(&self, tracks: &'a [JukeboxTrack]) -> Option<&'a str> {
        if !self.playing {
            return None;
        }
        self.current
            .and_then(|index| tracks.get(index))
            .map(|track| track.title.as_str())
    }
}

/// Background music that was active when Extras → Jukebox opened.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MusicSnapshot {
    pub asset: String,
    pub looping: bool,
}

/// Saves the previous (title/in-game) music when the jukebox becomes active and
/// returns it when leaving Extras/Jukebox, without overwriting it on track
/// changes. `Some(None)` means "no background music was playing".
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct JukeboxMusicSession {
    saved: Option<Option<MusicSnapshot>>,
    active: bool,
}

impl JukeboxMusicSession {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_active(&self) -> bool {
        self.active
    }

    pub fn saved(&self) -> Option<&Option<MusicSnapshot>> {
        self.saved.as_ref()
    }

    /// Remember `current` once; repeated calls while active (track switches,
    /// play/stop) never overwrite the original background music.
    pub fn enter(&mut self, current: Option<MusicSnapshot>) {
        if !self.active {
            self.saved = Some(current);
            self.active = true;
        }
    }

    /// Returns the saved background music once when leaving; `None` when the
    /// session was not active.
    pub fn leave(&mut self) -> Option<Option<MusicSnapshot>> {
        if !self.active {
            return None;
        }
        self.active = false;
        self.saved.take()
    }
}

pub use vn_core::audio_length::audio_duration_ms;

#[cfg(test)]
mod tests {
    use super::*;
    use vn_core::screens::Screens;

    fn tracks() -> (Vec<JukeboxTrack>, BTreeSet<String>) {
        let screens = Screens::from_json(
            r#"{"screens_version":1,"jukebox":{"tracks":[
              {"id":"a","title":"Alpha","asset":"assets/audio/a.ogg","loop":true},
              {"id":"b","title":"Beta","asset":"assets/audio/b.ogg","loop":false},
              {"id":"secret","title":"Secret","asset":"assets/audio/s.ogg","loop":true,"requires_achievement":"done"}
            ]}}"#,
        )
        .unwrap();
        let mut unlocked = BTreeSet::new();
        unlocked.insert("done".to_string());
        (screens.jukebox.tracks, unlocked)
    }

    #[test]
    fn play_stop_prev_next_wrap_and_loop() {
        let (tracks, unlocked) = tracks();
        let mut state = JukeboxState::new();
        assert_eq!(
            state.play_selected(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 0 })
        );
        assert!(state.playing);
        assert_eq!(state.current, Some(0));
        assert!(state.loop_enabled, "track.loop initialises the loop toggle");

        // Next wraps 0 → 1 → 2 → 0; each switch starts the new track.
        assert_eq!(
            state.next(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 1 })
        );
        assert!(!state.loop_enabled);
        assert_eq!(
            state.next(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 2 })
        );
        assert_eq!(
            state.next(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 0 })
        );
        // Prev wraps 0 → 2 → 1 → 0.
        assert_eq!(
            state.prev(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 2 })
        );
        assert_eq!(
            state.prev(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 1 })
        );
        assert_eq!(
            state.prev(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 0 })
        );

        // Stop clears the transport; next while stopped only moves the cursor.
        assert_eq!(state.stop(), JukeboxAction::Stop);
        assert!(!state.playing);
        assert_eq!(state.current, None);
        assert_eq!(state.progress(&[1000.0, 1000.0, 1000.0]), 0.0);
        assert_eq!(state.next(&tracks, &unlocked), None);
        assert_eq!(state.selected, 1);

        // Play again starts the selected track (Beta, loop=false).
        assert_eq!(
            state.play_selected(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 1 })
        );
        assert!(!state.loop_enabled);
        assert_eq!(state.tick(500.0, &[1000.0, 1000.0, 1000.0]), None);
        assert!((state.progress(&[1000.0, 1000.0, 1000.0]) - 0.5).abs() < 1e-6);
        // Non-loop track ends and stops.
        assert_eq!(
            state.tick(500.0, &[1000.0, 1000.0, 1000.0]),
            Some(JukeboxAction::Stop)
        );
        assert!(!state.playing);

        // Loop wraps the progress clock instead of stopping.
        state.selected = 0;
        assert_eq!(
            state.play_selected(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 0 })
        );
        assert!(state.loop_enabled);
        assert_eq!(state.tick(600.0, &[1000.0, 1000.0, 1000.0]), None);
        assert_eq!(state.tick(600.0, &[1000.0, 1000.0, 1000.0]), None);
        assert!(state.playing);
        assert!((state.progress(&[1000.0, 1000.0, 1000.0]) - 0.2).abs() < 1e-6);

        // Toggling loop while playing restarts the current track.
        assert_eq!(state.toggle_loop(), Some(JukeboxAction::Play { track: 0 }));
        assert!(!state.loop_enabled);
        assert_eq!(state.elapsed_ms, 0.0);
    }

    #[test]
    fn locked_track_shows_locked_text_and_cannot_play() {
        let (tracks, mut unlocked) = tracks();
        unlocked.remove("done");
        let mut state = JukeboxState::new();
        let view = track_view(&tracks[2], &unlocked, "???");
        assert!(view.locked);
        assert_eq!(view.title, "???");

        // Select the locked track: refused, nothing starts.
        assert_eq!(state.select_track(2, &tracks, &unlocked), None);
        assert!(!state.playing);
        assert_eq!(state.current, None);
        assert_eq!(state.selected, 2);
        assert_eq!(state.play_selected(&tracks, &unlocked), None);
        assert!(!state.playing);

        // Next/prev crossing a locked track stops playback rather than playing it.
        state.selected = 0;
        assert_eq!(
            state.play_selected(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 0 })
        );
        assert_eq!(state.prev(&tracks, &unlocked), Some(JukeboxAction::Stop));
        assert!(!state.playing);
        assert_eq!(state.selected, 2);

        // Unlocking immediately makes the same track playable.
        unlocked.insert("done".to_string());
        assert_eq!(
            state.play_selected(&tracks, &unlocked),
            Some(JukeboxAction::Play { track: 2 })
        );
        assert_eq!(track_view(&tracks[2], &unlocked, "???").title, "Secret");
        // Empty locked_text falls back to "???".
        unlocked.remove("done");
        assert_eq!(track_view(&tracks[2], &unlocked, "  ").title, "???");
    }

    #[test]
    fn music_session_saves_and_restores_background_music() {
        let title = MusicSnapshot {
            asset: "assets/audio/theme.ogg".into(),
            looping: true,
        };
        let mut session = JukeboxMusicSession::new();
        session.enter(Some(title.clone()));
        assert!(session.is_active());
        // Switching tracks / playing does not overwrite the saved background.
        session.enter(None);
        assert_eq!(session.saved(), Some(&Some(title.clone())));
        assert_eq!(session.leave(), Some(Some(title.clone())));
        assert!(!session.is_active());
        assert_eq!(session.leave(), None);

        // Leaving with no background music restores silence.
        let mut quiet = JukeboxMusicSession::new();
        quiet.enter(None);
        assert_eq!(quiet.saved(), Some(&None));
        assert_eq!(quiet.leave(), Some(None));
    }

    #[test]
    fn transport_focus_cycles() {
        let mut transport = JukeboxTransport::Prev;
        for _ in 0..5 {
            transport = transport.step(true);
        }
        assert_eq!(transport, JukeboxTransport::Prev);
        assert_eq!(JukeboxTransport::Prev.step(false), JukeboxTransport::Loop);
        assert_eq!(JukeboxTransport::from_index(3), JukeboxTransport::Next);
    }
}
