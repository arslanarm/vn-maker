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

/// Read a track's duration from its container bytes (OGG Vorbis, WAV, MP3).
/// Returns milliseconds.
pub fn audio_duration_ms(bytes: &[u8], extension: Option<&str>) -> Option<f64> {
    let ext = extension.map(|value| value.to_ascii_lowercase());
    if bytes.starts_with(b"OggS") || matches!(ext.as_deref(), Some("ogg" | "oga")) {
        if let Some(ms) = ogg_duration_ms(bytes) {
            return Some(ms);
        }
    }
    if bytes.starts_with(b"RIFF") || matches!(ext.as_deref(), Some("wav" | "wave")) {
        if let Some(ms) = wav_duration_ms(bytes) {
            return Some(ms);
        }
    }
    if bytes.starts_with(b"ID3")
        || bytes.starts_with(&[0xff, 0xfb])
        || bytes.starts_with(&[0xff, 0xf3])
        || bytes.starts_with(&[0xff, 0xf2])
        || matches!(ext.as_deref(), Some("mp3"))
    {
        if let Some(ms) = mp3_duration_ms(bytes) {
            return Some(ms);
        }
    }
    None
}

fn ogg_duration_ms(bytes: &[u8]) -> Option<f64> {
    let mut pos = 0usize;
    let mut sample_rate: Option<u32> = None;
    let mut last_granule: Option<u64> = None;
    while pos + 27 <= bytes.len() && &bytes[pos..pos + 4] == b"OggS" {
        let granule = u64::from_le_bytes(bytes.get(pos + 6..pos + 14)?.try_into().ok()?);
        let segments = bytes[pos + 26] as usize;
        let table_end = pos + 27 + segments;
        if table_end > bytes.len() {
            break;
        }
        let payload_len: usize = bytes[pos + 27..table_end]
            .iter()
            .map(|value| *value as usize)
            .sum();
        let payload = table_end;
        let page_end = payload + payload_len;
        if page_end > bytes.len() {
            break;
        }
        if sample_rate.is_none()
            && payload_len >= 16
            && &bytes[payload..payload + 7] == b"\x01vorbis"
        {
            let rate = u32::from_le_bytes(bytes.get(payload + 12..payload + 16)?.try_into().ok()?);
            if rate > 0 {
                sample_rate = Some(rate);
            }
        }
        if granule != u64::MAX {
            last_granule = Some(granule);
        }
        pos = page_end;
    }
    let rate = sample_rate? as f64;
    let granule = last_granule? as f64;
    (granule / rate * 1000.0)
        .is_finite()
        .then_some(granule / rate * 1000.0)
}

fn wav_duration_ms(bytes: &[u8]) -> Option<f64> {
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let mut pos = 12usize;
    let mut byte_rate: Option<u32> = None;
    let mut data_bytes: Option<usize> = None;
    while pos + 8 <= bytes.len() {
        let id = &bytes[pos..pos + 4];
        let size = u32::from_le_bytes(bytes[pos + 4..pos + 8].try_into().ok()?) as usize;
        let content = pos + 8;
        match id {
            b"fmt " if size >= 16 && content + 12 <= bytes.len() => {
                let rate = u32::from_le_bytes(bytes[content + 8..content + 12].try_into().ok()?);
                if rate > 0 {
                    byte_rate = Some(rate);
                }
            }
            b"data" => {
                data_bytes = Some(size.min(bytes.len().saturating_sub(content)));
            }
            _ => {}
        }
        let next = content.saturating_add(size).saturating_add(size & 1);
        if next <= pos {
            break;
        }
        pos = next;
    }
    let rate = byte_rate? as f64;
    let data = data_bytes? as f64;
    Some(data / rate * 1000.0)
}

fn mp3_duration_ms(bytes: &[u8]) -> Option<f64> {
    let mut start = 0usize;
    if bytes.len() >= 10 && &bytes[0..3] == b"ID3" {
        let size = ((bytes[6] as usize & 0x7f) << 21)
            | ((bytes[7] as usize & 0x7f) << 14)
            | ((bytes[8] as usize & 0x7f) << 7)
            | (bytes[9] as usize & 0x7f);
        start = (10 + size).min(bytes.len());
    }
    let mut pos = start;
    while pos + 4 <= bytes.len() {
        if bytes[pos] == 0xff && (bytes[pos + 1] & 0xe0) == 0xe0 {
            let version = (bytes[pos + 1] >> 3) & 0x03;
            let layer = (bytes[pos + 1] >> 1) & 0x03;
            let bitrate_index = (bytes[pos + 2] >> 4) & 0x0f;
            let sample_index = (bytes[pos + 2] >> 2) & 0x03;
            // Layer III bitrates (kbps): MPEG1 table, MPEG2/2.5 table.
            const MPEG1_L3: [u32; 16] = [
                0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
            ];
            const MPEG2_L3: [u32; 16] = [
                0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
            ];
            if layer == 1 && sample_index != 3 {
                let bitrate = if version == 3 {
                    MPEG1_L3[bitrate_index as usize]
                } else {
                    MPEG2_L3[bitrate_index as usize]
                };
                if bitrate > 0 {
                    let bytes_left = bytes.len().saturating_sub(start) as f64;
                    return Some(bytes_left * 8.0 / bitrate as f64);
                }
            }
        }
        pos += 1;
    }
    None
}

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

    fn tiny_wav(byte_rate: u32, data_bytes: u32) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + data_bytes).to_le_bytes());
        out.extend_from_slice(b"WAVE");
        out.extend_from_slice(b"fmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&44100u32.to_le_bytes());
        out.extend_from_slice(&byte_rate.to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&data_bytes.to_le_bytes());
        out.resize(out.len() + data_bytes as usize, 0);
        out
    }

    #[test]
    fn reads_wav_ogg_and_mp3_durations() {
        // 176400 bytes/s = 2 s of PCM16 mono 44.1k.
        let wav = tiny_wav(176_400, 352_800);
        let ms = audio_duration_ms(&wav, Some("wav")).unwrap();
        assert!((ms - 2000.0).abs() < 0.01);

        // Minimal two-page OGG: identification page (rate 48000) and an EOS
        // page with granule 96000 => 2 s.
        let mut ogg = Vec::new();
        let mut ident = vec![0u8; 30];
        ident[..7].copy_from_slice(b"\x01vorbis");
        ident[12..16].copy_from_slice(&48_000u32.to_le_bytes());
        let make_page = |header_type: u8, granule: u64, payload: &[u8]| {
            let mut page = Vec::new();
            page.extend_from_slice(b"OggS");
            page.push(0); // version
            page.push(header_type);
            page.extend_from_slice(&granule.to_le_bytes());
            page.extend_from_slice(&[0; 4]); // serial
            page.extend_from_slice(&[0; 4]); // sequence
            page.extend_from_slice(&[0; 4]); // crc
            page.push(1); // one segment
            page.push(payload.len() as u8);
            page.extend_from_slice(payload);
            page
        };
        ogg.extend_from_slice(&make_page(0, 0, &ident));
        ogg.extend_from_slice(&make_page(4, 96_000, &[]));
        let ms = audio_duration_ms(&ogg, Some("ogg")).unwrap();
        assert!((ms - 2000.0).abs() < 0.01);

        // MPEG1 Layer III, 192 kbps, no ID3: 24000 bytes => 1 s.
        let mut mp3 = vec![0xff, 0xfb, 0xb0, 0x00];
        mp3.resize(24_000, 0);
        let ms = audio_duration_ms(&mp3, Some("mp3")).unwrap();
        assert!((ms - 1000.0).abs() < 0.01);

        assert_eq!(audio_duration_ms(b"not audio", Some("txt")), None);
    }
}
