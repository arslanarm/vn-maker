//! Rich-text layout/typing state for the player (pure, unit-tested).

use vn_core::rich::{parse, RichControl, RichControlKind, RichRun, RichText};

pub const MAX_TEXT_SCALE: f64 = 2.4;

#[derive(Clone, Debug, PartialEq)]
pub struct StyledGlyph {
    pub ch: char,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub color: Option<String>,
    pub size_percent: f64,
    pub font: Option<String>,
    pub shake: Option<f64>,
    pub wave: Option<f64>,
    /// Position in the plain text (newlines and spaces included).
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
    pub controls: Vec<RichControl>,
    pub plain_text: String,
}

fn glyphs_from_runs(runs: &[RichRun]) -> Vec<StyledGlyph> {
    let mut out = Vec::new();
    let mut char_index = 0usize;
    for run in runs {
        let size_percent = run.size.unwrap_or(100.0).clamp(50.0, 200.0);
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

fn line_width(
    glyphs: &[StyledGlyph],
    base_size: f32,
    scale: f64,
    measure: &mut impl FnMut(char, &StyledGlyph, f32) -> f32,
) -> f32 {
    glyphs
        .iter()
        .map(|g| {
            let size_px = base_size * (g.size_percent as f32 / 100.0) * scale as f32;
            measure(g.ch, g, size_px)
        })
        .sum()
}

fn push_line(
    lines: &mut Vec<LaidLine>,
    base_size: f32,
    scale: f64,
    measure: &mut impl FnMut(char, &StyledGlyph, f32) -> f32,
    glyphs: Vec<StyledGlyph>,
) {
    if glyphs.is_empty() {
        return;
    }
    let w = line_width(&glyphs, base_size, scale, measure);
    lines.push(LaidLine { glyphs, width: w });
}

/// Wrap styled glyphs: Latin/Cyrillic break at spaces, CJK/long words per glyph.
/// `measure(ch, glyph, final_size_px)` returns the advance width in pixels.
pub fn layout(
    text: &str,
    text_scale: f64,
    base_size: f32,
    max_width: f32,
    mut measure: impl FnMut(char, &StyledGlyph, f32) -> f32,
) -> LaidRich {
    let parsed: RichText = parse(text);
    let scale = text_scale.clamp(0.25, MAX_TEXT_SCALE);
    let glyphs = glyphs_from_runs(&parsed.runs);
    let mut lines: Vec<LaidLine> = Vec::new();
    let mut current: Vec<StyledGlyph> = Vec::new();
    let mut width = 0.0f32;

    for glyph in glyphs {
        if glyph.ch == '\n' {
            while current.last().is_some_and(|g| g.ch == ' ') {
                current.pop();
            }
            push_line(
                &mut lines,
                base_size,
                scale,
                &mut measure,
                std::mem::take(&mut current),
            );
            width = 0.0;
            continue;
        }
        if glyph.ch == ' ' && current.is_empty() {
            continue;
        }
        let size_px = base_size * (glyph.size_percent as f32 / 100.0) * scale as f32;
        let w = measure(glyph.ch, &glyph, size_px);
        if !current.is_empty() && glyph.ch != ' ' && width + w > max_width {
            if let Some(split) = current.iter().rposition(|g| g.ch == ' ') {
                let mut rest = current.split_off(split + 1);
                while current.last().is_some_and(|g| g.ch == ' ') {
                    current.pop();
                }
                push_line(
                    &mut lines,
                    base_size,
                    scale,
                    &mut measure,
                    std::mem::take(&mut current),
                );
                while rest.first().is_some_and(|g| g.ch == ' ') {
                    rest.remove(0);
                }
                current = rest;
                width = line_width(&current, base_size, scale, &mut measure);
            } else {
                push_line(
                    &mut lines,
                    base_size,
                    scale,
                    &mut measure,
                    std::mem::take(&mut current),
                );
                width = 0.0;
            }
        }
        if glyph.ch == ' ' {
            // Trailing spaces are only kept while the line continues; width included.
            width += w;
            current.push(glyph);
            continue;
        }
        width += w;
        current.push(glyph);
    }
    while current.last().is_some_and(|g| g.ch == ' ') {
        current.pop();
    }
    if !current.is_empty() || lines.is_empty() {
        push_line(&mut lines, base_size, scale, &mut measure, current);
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

/// Typewriter state over the full line's plain characters and controls.
#[derive(Clone, Debug, PartialEq)]
pub struct Typing {
    pub revealed: f32,
    pub total_chars: usize,
    pub wait_remaining: f64,
    pub speed_multiplier: f64,
    controls: Vec<(usize, RichControlKind, f64)>,
    next_control: usize,
}

impl Typing {
    pub fn new(total_chars: usize, controls: &[RichControl]) -> Self {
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

    fn sync_controls(&mut self, revealed: usize) {
        self.next_control = self
            .controls
            .partition_point(|(index, _, _)| *index < revealed);
    }

    pub fn set_revealed(&mut self, revealed: usize) {
        self.revealed = revealed.min(self.total_chars) as f32;
        self.wait_remaining = 0.0;
        self.sync_controls(revealed);
    }

    pub fn revealed_whole(&mut self) {
        let total = self.total_chars;
        self.set_revealed(total);
    }

    pub fn is_done(&self) -> bool {
        self.revealed >= self.total_chars as f32
    }

    pub fn tick(&mut self, dt: f32, base_speed: f32, skip: bool, instant: bool) {
        let total = self.total_chars;
        self.tick_limited(dt, base_speed, skip, instant, total);
    }

    /// Advance up to `limit` (the end of the current page) characters.
    pub fn tick_limited(
        &mut self,
        dt: f32,
        base_speed: f32,
        skip: bool,
        instant: bool,
        limit: usize,
    ) {
        let limit = limit.min(self.total_chars);
        if skip || instant {
            let revealed = (self.revealed as usize).max(limit);
            self.revealed = revealed as f32;
            self.wait_remaining = 0.0;
            self.sync_controls(revealed);
            return;
        }
        if self.revealed >= limit as f32 {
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
        while self.next_control < self.controls.len() {
            let (index, kind, value) = self.controls[self.next_control];
            if index > self.revealed.floor() as usize || index >= limit {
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
        let stop = self
            .controls
            .get(self.next_control)
            .map(|(index, _, _)| (*index).min(limit))
            .unwrap_or(limit);
        let current = self.revealed;
        let add = remaining * (base_speed as f64) * self.speed_multiplier;
        let target = ((current as f64) + add).min(stop as f64).min(limit as f64);
        self.revealed = if target > current as f64 {
            target as f32
        } else {
            current
        };
    }

    /// Click during reveal/pause: reveal up to `limit` and skip its pauses.
    pub fn click_to(&mut self, limit: usize) {
        let limit = limit.min(self.total_chars);
        let revealed = (self.revealed as usize).max(limit);
        self.revealed = revealed as f32;
        self.wait_remaining = 0.0;
        self.sync_controls(revealed);
    }

    /// Click during a reveal: show the whole line and cancel remaining pauses.
    pub fn click_reveal(&mut self) {
        let total = self.total_chars;
        self.click_to(total);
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

/// LRU bookkeeping for faux-italic render-target runs.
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
    pub fn touch(&mut self, key: &K) -> bool {
        if let Some(pos) = self.keys.iter().position(|k| k == key) {
            let found = self.keys.remove(pos);
            self.keys.push(found);
            true
        } else {
            false
        }
    }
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
    pub fn clear(&mut self) {
        self.keys.clear();
    }
}

/// UV range of the typewriter-revealed prefix inside an upright rendered run.
/// `advances` are per-glyph pixel advances; returns `(u0, u1)` in 0..=1 at an
/// exact glyph boundary (no fractional glyph popping).
pub fn revealed_prefix_uv(advances: &[f32], revealed_glyphs: usize) -> (f32, f32) {
    let total: f32 = advances.iter().copied().filter(|v| *v > 0.0).sum();
    if total <= 0.0 {
        return (0.0, 0.0);
    }
    let prefix: f32 = advances
        .iter()
        .take(revealed_glyphs.min(advances.len()))
        .copied()
        .filter(|v| *v > 0.0)
        .sum();
    (0.0, (prefix / total).clamp(0.0, 1.0))
}

/// Map the revealed prefix of a run into render-target UV coordinates,
/// including the horizontal padding used when rendering the upright RT.
/// Returns `(u0, u1, draw_width_px)`.
pub fn italic_prefix_uv(
    advances: &[f32],
    revealed_glyphs: usize,
    rt_width: f32,
    pad: f32,
) -> (f32, f32, f32) {
    if rt_width <= 0.0 {
        return (0.0, 0.0, 0.0);
    }
    let prefix: f32 = advances
        .iter()
        .take(revealed_glyphs.min(advances.len()))
        .copied()
        .filter(|v| *v > 0.0)
        .sum();
    let u0 = (pad / rt_width).clamp(0.0, 1.0);
    let u1 = ((pad + prefix) / rt_width).clamp(0.0, 1.0);
    (u0, u1.max(u0), prefix.max(0.0))
}

/// Horizontal shear offset for faux italic at a given y. The pivot is the
/// text baseline: `y == baseline` has zero offset, above shifts right, below
/// shifts left, so italic runs align with their layout origin.
pub fn italic_shear_offset(y: f32, baseline: f32, skew: f32) -> f32 {
    skew * (baseline - y)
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
    fn flat(laid: &LaidRich) -> Vec<String> {
        laid.lines
            .iter()
            .map(|l| l.glyphs.iter().map(|g| g.ch).collect())
            .collect()
    }
    fn layout_plain(text: &str, width: f32) -> LaidRich {
        layout(text, 1.0, 20.0, width, measure)
    }

    #[test]
    fn wraps_words_at_spaces_and_cjk_per_char() {
        let laid = layout_plain("hello world", 80.0);
        assert_eq!(flat(&laid), vec!["hello", "world"]);
        let cjk = layout_plain("你好世界", 40.0);
        assert_eq!(flat(&cjk), vec!["你好", "世界"]);
        let long = layout_plain("abcdefghij", 40.0);
        assert!(flat(&long).len() >= 2);
    }

    #[test]
    fn keeps_styles_size_color_font_and_motion() {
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
    fn pagination_and_word_wrap_keep_char_indices() {
        let laid = layout_plain("hello newline\nworld", 200.0);
        assert_eq!(flat(&laid), vec!["hello newline", "world"]);
        let control = parse("a\nb{c}").controls;
        let _ = control;
        let laid2 = layout_plain("hello world\nnext", 60.0);
        let next = laid2
            .lines
            .iter()
            .flat_map(|l| l.glyphs.iter())
            .find(|g| g.ch == 'n')
            .unwrap();
        assert_eq!(next.char_index, "hello world\n".chars().count());
    }

    #[test]
    fn wait_after_newline_and_wrap() {
        let text = "one two\nthree{w=1.0} four";
        let laid = layout_plain(text, 80.0);
        assert_eq!(flat(&laid), vec!["one two", "three", "four"]);
        let control = parse(text).controls[0].clone();
        let four = laid
            .lines
            .iter()
            .flat_map(|l| l.glyphs.iter())
            .find(|g| g.ch == 'f')
            .unwrap();
        assert_eq!(control.char_index, "one two\nthree".chars().count());
        assert!(four.char_index > control.char_index);
    }

    #[test]
    fn click_during_pause_reveals_page_and_skips_pause() {
        let laid = layout_plain("Hi{w=1.0} there", 1000.0);
        let controls = laid.controls.clone();
        let total = laid.plain_text.chars().count();
        let mut t = Typing::new(total, &controls);
        t.tick(0.05, 100.0, false, false);
        t.tick(0.01, 100.0, false, false);
        assert!(t.wait_remaining > 0.0);
        t.click_reveal();
        assert!(t.is_done());
        assert_eq!(t.wait_remaining, 0.0);
    }

    #[test]
    fn pause_timeout_resumes_after_wait() {
        let controls = parse("a{w=0.5}b").controls;
        let mut t = Typing::new(2, &controls);
        t.tick(0.01, 100.0, false, false);
        t.tick(0.01, 100.0, false, false);
        assert!(t.wait_remaining > 0.0);
        t.tick(0.25, 100.0, false, false);
        assert!(!t.is_done());
        t.tick(0.3, 100.0, false, false);
        assert!(t.is_done());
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
    fn restore_mid_pause_shows_full_page() {
        let text = "a{w=2.0}b\nc";
        let controls = parse(text).controls;
        let total = text.chars().count();
        let mut t = Typing::new(total, &controls);
        t.tick(0.01, 100.0, false, false);
        t.tick(0.01, 100.0, false, false);
        assert!(t.wait_remaining > 0.0);
        // Runtime still/rollback path: full line, no pending pause.
        t.revealed_whole();
        assert!(t.is_done());
        assert_eq!(t.wait_remaining, 0.0);
    }

    #[test]
    fn page_limit_stops_and_control_at_limit_runs_next_page() {
        let text = "ab{w=1.0}cd";
        let controls = parse(text).controls;
        let mut t = Typing::new(4, &controls);
        t.tick_limited(1.0, 100.0, false, false, 2);
        assert_eq!(t.revealed, 2.0);
        assert_eq!(t.wait_remaining, 0.0);
        t.tick_limited(0.01, 100.0, false, false, 4);
        assert!(t.wait_remaining > 0.0);
    }

    #[test]
    fn motion_is_deterministic_and_zero_for_plain() {
        let a = motion_offset(3, 42, 0.5, Some(5.0), Some(4.0));
        let b = motion_offset(3, 42, 0.5, Some(5.0), Some(4.0));
        assert_eq!(a, b);
        assert_eq!(motion_offset(0, 1, 1.0, None, None), (0.0, 0.0));
    }

    #[test]
    fn lru_touch_and_eviction() {
        let mut cache: ItalicCache<String> = ItalicCache::new(2);
        assert_eq!(cache.insert("a".into()), None);
        assert_eq!(cache.insert("b".into()), None);
        assert!(cache.touch(&"a".into()));
        assert!(!cache.touch(&"z".into()));
        assert_eq!(cache.insert("c".into()), Some("b".into()));
        cache.clear();
        assert!(cache.is_empty());
    }
    #[test]
    fn prefix_uv_range_is_exact_at_glyph_boundaries() {
        let advances = [10.0, 20.0, 30.0, 40.0];
        assert_eq!(revealed_prefix_uv(&advances, 0), (0.0, 0.0));
        assert_eq!(revealed_prefix_uv(&advances, 1), (0.0, 0.1));
        assert_eq!(revealed_prefix_uv(&advances, 2), (0.0, 0.3));
        assert_eq!(revealed_prefix_uv(&advances, 99), (0.0, 1.0));
        assert_eq!(revealed_prefix_uv(&[], 1), (0.0, 0.0));
    }
    #[test]
    fn italic_prefix_uv_maps_pad_into_rt_coordinates() {
        // RT width = PAD(4) + text(100) + PAD(4) = 108.
        let advances = [25.0, 25.0, 50.0];
        assert_eq!(
            italic_prefix_uv(&advances, 0, 108.0, 4.0),
            (4.0 / 108.0, 4.0 / 108.0, 0.0)
        );
        let (u0, u1, w) = italic_prefix_uv(&advances, 1, 108.0, 4.0);
        assert!((u0 - 4.0 / 108.0).abs() < 1e-6);
        assert!((u1 - 29.0 / 108.0).abs() < 1e-6, "u1={u1}");
        assert_eq!(w, 25.0);
        let (_, u1, w) = italic_prefix_uv(&advances, 3, 108.0, 4.0);
        assert!((u1 - 104.0 / 108.0).abs() < 1e-6);
        assert_eq!(w, 100.0);
    }
    #[test]
    fn italic_shear_has_zero_offset_at_baseline() {
        assert_eq!(italic_shear_offset(40.0, 40.0, 0.24), 0.0);
        assert!(italic_shear_offset(20.0, 40.0, 0.24) > 0.0);
        assert!(italic_shear_offset(60.0, 40.0, 0.24) < 0.0);
        assert!((italic_shear_offset(20.0, 40.0, 0.24) - 4.8).abs() < 1e-6);
        assert!((italic_shear_offset(60.0, 40.0, 0.24) + 4.8).abs() < 1e-6);
    }
}
