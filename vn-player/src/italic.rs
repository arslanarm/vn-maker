//! Faux italic runs rendered upright into a render target and drawn as one
//! sheared textured quad via `draw_mesh`, cached in `ItalicCache` LRU.
//!
//! Shake/wave are handled by the caller with the upright per-glyph fallback
//! path (`motion_allows_italic_rt`), so moving glyphs never use cached RTs.
//! If the render target cannot be used, callers keep the upright fallback and
//! `warn_faux_italic` reports it once.

use std::cell::RefCell;
use std::collections::HashMap;

use macroquad::prelude::*;

use crate::rich_layout::{italic_prefix_uv, italic_shear_offset, ItalicCache};

pub const ITALIC_CACHE_CAPACITY: usize = 32;
pub const ITALIC_SKEW: f32 = 0.24;
pub const MAX_ITALIC_RT_DIM: u32 = 4096;
const PAD: f32 = 4.0;

/// Pure RT-size gate: runs that would exceed texture limits use upright fallback.
pub fn rt_size_allowed(width: f32, height: f32) -> bool {
    width > 0.0
        && height > 0.0
        && width.ceil() <= MAX_ITALIC_RT_DIM as f32
        && height.ceil() <= MAX_ITALIC_RT_DIM as f32
}

struct Entry {
    target: RenderTarget,
    advances: Vec<f32>,
}

struct Cache {
    lru: ItalicCache<String>,
    entries: HashMap<String, Entry>,
}

thread_local! {
    static CACHE: RefCell<Cache> = RefCell::new(Cache {
        lru: ItalicCache::new(ITALIC_CACHE_CAPACITY),
        entries: HashMap::new(),
    });
}

/// Clear all cached faux-italic render targets (text_scale, theme font,
/// resize, or font change).
pub fn clear_italic_cache() {
    CACHE.with(|cell| {
        let mut cache = cell.borrow_mut();
        cache.lru.clear();
        cache.entries.clear();
    });
}

/// Shake/wave runs use the upright per-glyph fallback path; static runs use RT.
pub fn motion_allows_italic_rt(shake: Option<f64>, wave: Option<f64>) -> bool {
    shake.is_none() && wave.is_none()
}

pub fn cache_len() -> usize {
    CACHE.with(|cell| cell.borrow().lru.len())
}

fn entry_key(text: &str, size: f32, faux_bold: bool, font_key: &str) -> String {
    format!(
        "{font_key}|{}|{}|{faux_bold}|{text}",
        size.round() as u16,
        size.to_bits()
    )
}

/// Build or reuse the upright render target for a run. Returns `None` when a
/// render target could not be produced (caller falls back to upright text).
fn ensure_entry(
    key: &str,
    text: &str,
    font: &Font,
    font_key: &str,
    size: f32,
    faux_bold: bool,
) -> bool {
    CACHE.with(|cell| {
        let mut cache = cell.borrow_mut();
        if cache.lru.touch(&key.to_string()) || cache.entries.contains_key(key) {
            return true;
        }
        let advances: Vec<f32> = text
            .chars()
            .map(|ch| {
                let mut buf = [0u8; 4];
                measure_text(
                    ch.encode_utf8(&mut buf),
                    Some(font),
                    size.round().max(1.0) as u16,
                    1.0,
                )
                .width
            })
            .collect();
        let total: f32 = advances.iter().sum();
        let width = (total + PAD * 2.0).ceil().max(1.0);
        let height = (size * 1.6 + PAD * 2.0).ceil().max(1.0);
        if !rt_size_allowed(width, height) {
            return false;
        }
        let target = render_target(width as u32, height as u32);
        target.texture.set_filter(FilterMode::Linear);
        let mut cam = Camera2D::from_display_rect(Rect::new(0.0, 0.0, width, height));
        cam.render_target = Some(target.clone());
        set_camera(&cam);
        clear_background(Color::new(0.0, 0.0, 0.0, 0.0));
        let baseline = PAD + size;
        let font_size = size.round().max(1.0) as u16;
        draw_text_ex(
            text,
            PAD,
            baseline,
            TextParams {
                font: Some(font),
                font_size,
                color: WHITE,
                ..Default::default()
            },
        );
        if faux_bold {
            draw_text_ex(
                text,
                PAD + (size * 0.04).max(0.5),
                baseline,
                TextParams {
                    font: Some(font),
                    font_size,
                    color: WHITE,
                    ..Default::default()
                },
            );
        }
        set_default_camera();
        if let Some(evicted) = cache.lru.insert(key.to_string()) {
            cache.entries.remove(&evicted);
        }
        cache
            .entries
            .insert(key.to_string(), Entry { target, advances });
        let _ = font_key;
        true
    })
}

/// Draw a static faux-italic run as one sheared quad. `revealed_glyphs` clips
/// the quad's UV range to an exact glyph boundary for typewriter reveal.
/// Returns `false` if the caller should draw upright fallback.
#[allow(clippy::too_many_arguments)]
pub fn draw_italic_run(
    text: &str,
    font: &Font,
    font_key: &str,
    size: f32,
    color: Color,
    x: f32,
    baseline_y: f32,
    revealed_glyphs: usize,
    faux_bold: bool,
) -> bool {
    if text.is_empty() {
        return true;
    }
    let key = entry_key(text, size, faux_bold, font_key);
    if !ensure_entry(&key, text, font, font_key, size, faux_bold) {
        return false;
    }
    CACHE.with(|cell| {
        let cache = cell.borrow();
        let Some(entry) = cache.entries.get(&key) else {
            return false;
        };
        let rt_w = entry.target.texture.width();
        let rt_h = entry.target.texture.height();
        let (u0, u1, draw_w) = italic_prefix_uv(&entry.advances, revealed_glyphs, rt_w, PAD);
        if draw_w <= 0.0 || u1 <= u0 {
            return true;
        }
        let text_h = size * 1.6;
        let top = baseline_y - size;
        let bottom = top + text_h;
        // RenderTarget from Camera2D is vertically flipped: sample v inverted.
        let v_top = 1.0 - PAD / rt_h;
        let v_bottom = 1.0 - (PAD + text_h) / rt_h;
        // Shear around the text baseline, not the quad bottom.
        let top_left = x + italic_shear_offset(top, baseline_y, ITALIC_SKEW);
        let bottom_left = x + italic_shear_offset(bottom, baseline_y, ITALIC_SKEW);
        let vertices = vec![
            Vertex::new(top_left, top, 0.0, u0, v_top, color),
            Vertex::new(top_left + draw_w, top, 0.0, u1, v_top, color),
            Vertex::new(bottom_left + draw_w, bottom, 0.0, u1, v_bottom, color),
            Vertex::new(bottom_left, bottom, 0.0, u0, v_bottom, color),
        ];
        let mesh = Mesh {
            vertices,
            indices: vec![0, 1, 2, 0, 2, 3],
            texture: Some(entry.target.texture.clone()),
        };
        draw_mesh(&mesh);
        true
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rt_size_gate_rejects_oversized_or_empty_targets() {
        assert!(rt_size_allowed(100.0, 40.0));
        assert!(rt_size_allowed(4096.0, 4096.0));
        assert!(!rt_size_allowed(4097.0, 40.0));
        assert!(!rt_size_allowed(100.0, 4097.0));
        assert!(!rt_size_allowed(0.0, 10.0));
    }

    #[test]
    fn motion_runs_use_upright_fallback() {
        assert!(motion_allows_italic_rt(None, None));
        assert!(!motion_allows_italic_rt(Some(4.0), None));
        assert!(!motion_allows_italic_rt(None, Some(6.0)));
    }

    #[test]
    fn cache_key_separates_style_size_and_color() {
        let a = entry_key("hi", 24.0, false, "font");
        let b = entry_key("hi", 24.0, true, "font");
        let c = entry_key("ho", 24.0, false, "font");
        assert_ne!(a, b);
        assert_ne!(a, c);
        assert_eq!(a, entry_key("hi", 24.0, false, "font"));
    }
}
