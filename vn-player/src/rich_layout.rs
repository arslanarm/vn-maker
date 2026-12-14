//! Rich-text layout/typing state for the player (pure, unit-tested).

use vn_core::rich::{parse, RichControlKind, RichRun, RichText};

pub const MAX_TEXT_SCALE: f64 = 2.4;

#[derive(Clone, Debug, PartialEq)]
pub struct StyledGlyph {
    pub ch: char,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub color: Option<String>,
    /// Relative size percent (already clamped 50..200 when laid out).
    pub size_percent: f64,
    pub font: Option<String>,
    pub shake: Option<f64>,
    pub wave: Option<f64>,
    /// Index among visible characters (for controls).
    pub char_index: usize,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct LaidLine {
    pub glyphs: Vec<StyledGlyph>,
    pub width: f32,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct LaidRich {
    pub lines: Vec<LaidLine>,
    pub controls: Vec<vn_core::rich::RichControl>,
    pub plain_text: String,
}

fn glyphs_from_runs(runs: &[RichRun], text_scale: f64) -> Vec<StyledGlyph> {
    let mut out = Vec::new();
    let mut char_index = 0usize;
    for run in runs {
        let size_percent = run.size.unwrap_or(100.0).clamp(50.0, 200.0);
        let _ = text_scale;
        for ch in run.text.chars() {
            out.push(StyledGlyph {
                ch,
                bold: run.bold,
                italic: run.italic,
                underline: run.underline,
                strike: run.strike,
                color: run.color.clone(),
                size_percent,
                font: run.font.clone(),
                shake: run.shake,
                wave: run.wave,
                char_index,
            });
            char_index += 1;
        }
    }
    out
}

/// Wrap styled glyphs. `measure(ch, glyph, size_percent)` returns advance width
/// in pixels for a single glyph at the base size multiplied by percent.
pub fn layout(
    text: &str,
    text_scale: f64,
    base_size: f32,
    max_width: f32,
    mut measure: impl FnMut(char, &StyledGlyph, f32) -> f32,
) -> LaidRich {
    let parsed: RichText = parse(text);
    let scale = text_scale.clamp(0.25, MAX_TEXT_SCALE);
    let glyphs = glyphs_from_runs(&parsed.runs, scale);
    let mut lines: Vec<LaidLine> = Vec::new();
    let mut current = LaidLine::default();
    let mut pending_space: Option<StyledGlyph> = None;

    let push_line = |lines: &mut Vec<LaidLine>, line: &mut LaidLine| {
        lines.push(std::mem::take(line));
    };

    for glyph in glyphs {
        if glyph.ch == '\n' {
            pending_space = None;
            push_line(&mut lines, &mut current);
            continue;
        }
        if glyph.ch == ' ' {
            pending_space = Some(glyph);
            continue;
        }
        let size_px = base_size * (glyph.size_percent as f32 / 100.0) * scale as f32;
        let w = measure(glyph.ch, &glyph, size_px);
        let space_w = pending_space
            .as_ref()
            .map(|space| {
                measure(
                    ' ',
                    space,
                    base_size * (space.size_percent as f32 / 100.0) * scale as f32,
                )
            })
            .unwrap_or(0.0);
        if current.width + space_w + w > max_width && !current.glyphs.is_empty() {
            push_line(&mut lines, &mut current);
        } else if let Some(space) = pending_space.take() {
            current.width += space_w;
            current.glyphs.push(space);
        }
        pending_space = None;
        current.width += w;
        current.glyphs.push(glyph);
    }
    if !current.glyphs.is_empty() || lines.is_empty() {
        lines.push(current);
    }
    LaidRich {
        lines,
        controls: parsed.controls,
        plain_text: parsed.plain_text,
    }
}

/// Page lines into chunks of `max_lines`.
pub fn paginate(lines: Vec<LaidLine>, max_lines: usize) -> Vec<Vec<LaidLine>> {
    let max_lines = max_lines.max(1);
    if lines.is_empty() {
        return vec![Vec::new()];
    }
    lines
        .chunks(max_lines)
        .map(|chunk| chunk.to_vec())
        .collect()
}

/// Typewriter state over controls: `{w}` pauses, `{speed}` changes rate.
#[derive(Clone, Debug, PartialEq)]
pub struct Typing {
    pub revealed: f32,
    pub total_chars: usize,
    /// Remaining pause seconds in the current page.
    pub wait_remaining: f64,
    pub speed_multiplier: f64,
    controls: Vec<(usize, RichControlKind, f64)>,
    next_control: usize,
}

impl Typing {
    pub fn new(total_chars: usize, controls: &[vn_core::rich::RichControl]) -> Self {
        Typing {
            revealed: 0.0,
            total_chars,
            wait_remaining: 0.0,
            speed_multiplier: 1.0,
            controls: controls
                .iter()
                .map(|c| (c.char_index, c.kind, c.value))
                .collect(),
            next_control: 0,
        }
    }

    pub fn revealed_whole(&mut self) {
        self.revealed = self.total_chars as f32;
        self.wait_remaining = 0.0;
    }

    pub fn is_done(&self) -> bool {
        self.revealed >= self.total_chars as f32
    }

    /// Advance `dt` at `base_speed` chars/second. Instant speed (>= 1000) or
    /// `skip` reveals everything and ignores pauses.
    pub fn tick(&mut self, dt: f32, base_speed: f32, skip: bool, instant: bool) {
        if skip || instant {
            self.revealed_whole();
            return;
        }
        if self.is_done() {
            return;
        }
        let mut remaining = dt as f64;
        if self.wait_remaining > 0.0 {
            if remaining <= self.wait_remaining {
                self.wait_remaining -= remaining;
                return;
            }
            remaining -= self.wait_remaining;
            self.wait_remaining = 0.0;
        }
        // Apply controls already passed by the reveal position before revealing more.
        while self.next_control < self.controls.len() {
            let (index, kind, value) = self.controls[self.next_control];
            if (self.revealed as usize) < index {
                break;
            }
            self.next_control += 1;
            match kind {
                RichControlKind::Speed => self.speed_multiplier = value.clamp(0.25, 4.0),
                RichControlKind::Wait => {
                    self.wait_remaining = value.max(0.0);
                    if self.wait_remaining > 0.0 {
                        return;
                    }
                }
            }
        }
        let chars_per_second = (base_speed as f64) * self.speed_multiplier;
        let mut add = remaining * chars_per_second;
        let stop_at = self
            .controls
            .get(self.next_control)
            .map(|(index, _, _)| *index)
            .unwrap_or(self.total_chars);
        let target = (self.revealed as usize + add.ceil() as usize).min(self.total_chars);
        if target > stop_at && (self.revealed as usize) < stop_at {
            add = (stop_at as f32 - self.revealed).max(0.0) as f64;
            self.revealed += add as f32;
            return;
        }
        self.revealed = target as f32;
    }

    /// Click during a reveal: show the whole line and cancel remaining pauses.
    pub fn click_reveal(&mut self) {
        self.revealed_whole();
    }
}

/// Deterministic per-glyph shake/wave offset (24 Hz shake, wave period 1.2s).
pub fn motion_offset(
    glyph_index: usize,
    seed: u64,
    elapsed: f64,
    shake: Option<f64>,
    wave: Option<f64>,
) -> (f32, f32) {
    let mut dx = 0.0_f64;
    let mut dy = 0.0_f64;
    if let Some(strength) = shake {
        let h = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add((glyph_index as u64).wrapping_mul(1442695040888963407));
        let angle = (h % 6283) as f64 / 1000.0;
        dx += angle.cos() * strength;
        dy += angle.sin() * strength;
    }
    if let Some(amplitude) = wave {
        dy +=
            (std::f64::consts::TAU * (elapsed / 1.2 - glyph_index as f64 * 0.12)).sin() * amplitude;
    }
    (dx as f32, dy as f32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn measure(ch: char, _g: &StyledGlyph, size_px: f32) -> f32 {
        if ch.is_ascii() {
            size_px * 0.5
        } else {
            size_px
        }
    }

    #[test]
    fn wraps_latin_and_cjk_and_keeps_styles() {
        let laid = layout("{b}Hi{/b} there 你好", 1.0, 20.0, 60.0, measure);
        assert!(laid.lines.len() >= 2);
        let first = &laid.lines[0];
        assert!(first.glyphs[0].bold, "first glyph bold");
        assert!(!first.glyphs[0].italic);
        let flat: String = laid
            .lines
            .iter()
            .flat_map(|l| l.glyphs.iter().map(|g| g.ch))
            .collect();
        assert!(flat.contains("Hi"));
        assert!(flat.contains("你好"));
    }

    #[test]
    fn size_color_font_and_motion_are_parsed() {
        let laid = layout(
            "{size=150%}{color=#ff0000}{font=ui}{shake=8}{wave=4}x{/wave}{/shake}{/font}{/color}{/size}",
            1.0,
            20.0,
            500.0,
            measure,
        );
        let g = &laid.lines[0].glyphs[0];
        assert_eq!(g.size_percent, 150.0);
        assert_eq!(g.color.as_deref(), Some("#ff0000"));
        assert_eq!(g.font.as_deref(), Some("ui"));
        assert_eq!(g.shake, Some(8.0));
        assert_eq!(g.wave, Some(4.0));
    }

    #[test]
    fn char_indices_include_newlines_for_controls() {
        let laid = layout("a\nb{w=0.5}c", 1.0, 10.0, 500.0, measure);
        let control = laid
            .controls
            .iter()
            .find(|c| matches!(c.kind, RichControlKind::Wait))
            .unwrap();
        let c = laid
            .lines
            .iter()
            .flat_map(|line| line.glyphs.iter())
            .find(|g| g.ch == 'c')
            .unwrap();
        assert_eq!(control.char_index, c.char_index);
    }

    #[test]
    fn paginates_lines() {
        let laid = layout("a\nb\nc\nd\ne", 1.0, 10.0, 500.0, measure);
        let pages = paginate(laid.lines, 2);
        assert_eq!(pages.len(), 3);
        assert_eq!(pages[0].len(), 2);
        assert_eq!(pages[2].len(), 1);
    }

    #[test]
    fn wait_pauses_until_click_or_timeout() {
        let controls = parse("Hi{w=1.0} there").controls;
        let mut t = Typing::new(8, &controls);
        t.tick(0.001, 1000.0, false, false); // reaches the wait boundary (char 2)
        t.tick(0.001, 1000.0, false, false); // enters the wait
        assert!(t.wait_remaining > 0.0);
        let mut t = Typing::new(8, &controls);
        // Reveal "Hi", hit {w=1.0}, then no progress for <1s.
        t.tick(0.02, 100.0, false, false);
        let before = t.revealed;
        t.tick(0.5, 100.0, false, false);
        assert_eq!(t.revealed, before);
        t.click_reveal();
        assert!(t.is_done());
        assert_eq!(t.wait_remaining, 0.0);
    }

    #[test]
    fn instant_and_skip_ignore_pauses() {
        let controls = parse("Hi{w=2.0} there").controls;
        let mut t = Typing::new(8, &controls);
        t.tick(0.0, 40.0, false, true);
        assert!(t.is_done());
        let mut t = Typing::new(8, &controls);
        t.tick(0.0, 40.0, true, false);
        assert!(t.is_done());
    }

    #[test]
    fn pause_timeout_resumes_after_wait() {
        let controls = parse("a{w=0.5}b").controls;
        let mut t = Typing::new(2, &controls);
        t.tick(0.01, 100.0, false, false); // reveal "a", hit pause boundary
        t.tick(0.01, 100.0, false, false); // enter pause
        assert!(t.wait_remaining > 0.0);
        t.tick(0.25, 100.0, false, false);
        assert!(!t.is_done());
        t.tick(0.3, 100.0, false, false);
        assert!(t.is_done());
    }

    #[test]
    fn save_load_mid_pause_shows_full_line() {
        let controls = parse("a{w=2.0}b").controls;
        let mut t = Typing::new(2, &controls);
        t.tick(0.01, 100.0, false, false);
        t.tick(0.01, 100.0, false, false);
        assert!(t.wait_remaining > 0.0);
        // Restoring from a save/still screen shows the full current line and
        // clears any pending pause.
        t.revealed_whole();
        assert!(t.is_done());
        assert_eq!(t.wait_remaining, 0.0);
    }

    #[test]
    fn click_during_pause_reveals_whole_line_and_skips_later_pauses() {
        let controls = parse("a{w=1.0}b{w=5.0}c").controls;
        let mut t = Typing::new(3, &controls);
        t.tick(0.01, 100.0, false, false);
        t.tick(0.01, 100.0, false, false);
        assert!(t.wait_remaining > 0.0);
        t.click_reveal();
        assert!(t.is_done());
        assert_eq!(t.wait_remaining, 0.0);
        t.tick(0.01, 100.0, false, false);
        assert_eq!(t.wait_remaining, 0.0);
    }

    #[test]
    fn speed_tag_scales_typewriter() {
        let controls = parse("{speed=2}x{/speed}").controls;
        let mut t = Typing::new(1, &controls);
        t.tick(0.2, 10.0, false, false);
        assert!(t.is_done(), "speed=2 doubles 10 chars/s for 0.2s");
    }

    #[test]
    fn motion_is_deterministic_and_zero_for_plain() {
        let a = motion_offset(3, 42, 0.5, Some(5.0), Some(4.0));
        let b = motion_offset(3, 42, 0.5, Some(5.0), Some(4.0));
        assert_eq!(a, b);
        assert_eq!(motion_offset(0, 1, 1.0, None, None), (0.0, 0.0));
    }
}

/// LRU bookkeeping for faux-italic render-target runs. Entries are keyed by the
/// run's source text, style and pixel size; the runtime owns the GPU resources.
#[derive(Clone, Debug, Default)]
pub struct ItalicCache<K: Eq + Clone> {
    keys: Vec<K>,
    capacity: usize,
}

impl<K: Eq + Clone> ItalicCache<K> {
    pub fn new(capacity: usize) -> Self {
        ItalicCache {
            keys: Vec::new(),
            capacity: capacity.max(1),
        }
    }

    pub fn len(&self) -> usize {
        self.keys.len()
    }

    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }

    /// Record a hit; returns true when the key was present. Moves it to MRU.
    pub fn touch(&mut self, key: &K) -> bool {
        if let Some(pos) = self.keys.iter().position(|k| k == key) {
            let found = self.keys.remove(pos);
            self.keys.push(found);
            true
        } else {
            false
        }
    }

    /// Insert a key as MRU and return the evicted key when over capacity.
    pub fn insert(&mut self, key: K) -> Option<K> {
        if let Some(pos) = self.keys.iter().position(|k| k == &key) {
            let found = self.keys.remove(pos);
            self.keys.push(found);
            return None;
        }
        self.keys.push(key);
        if self.keys.len() > self.capacity {
            Some(self.keys.remove(0))
        } else {
            None
        }
    }

    /// Drop every entry (used when an animated run disables the cache).
    pub fn clear(&mut self) {
        self.keys.clear();
    }
}

#[cfg(test)]
mod italic_cache_tests {
    use super::*;

    #[test]
    fn lru_touch_and_eviction() {
        let mut cache: ItalicCache<String> = ItalicCache::new(2);
        assert_eq!(cache.insert("a".into()), None);
        assert_eq!(cache.insert("b".into()), None);
        assert!(cache.touch(&"a".into()));
        assert!(!cache.touch(&"z".into()));
        // "b" is now least-recently used and must be evicted.
        assert_eq!(cache.insert("c".into()), Some("b".into()));
        assert_eq!(cache.len(), 2);
        cache.clear();
        assert!(cache.is_empty());
    }
}
