//! Shared background blur configuration + separable Gaussian weights.
//! Rendering uses an off-screen framebuffer when available; callers fall back
//! to dim/tint when render targets or shaders are unavailable.

/// Maximum blur radius in logical pixels.
pub const MAX_RADIUS: f64 = 24.0;
/// Downscale factor for the reduced-resolution blur target.
pub const DOWNSAMPLE: u32 = 2;

#[derive(Clone, Debug, PartialEq)]
pub struct BlurSettings {
    pub blur: f64,
    pub dim: f64,
    pub tint: Option<String>,
    pub tint_strength: f64,
    pub desaturate: f64,
}

impl Default for BlurSettings {
    fn default() -> Self {
        BlurSettings {
            blur: 0.0,
            dim: 0.0,
            tint: None,
            tint_strength: 0.0,
            desaturate: 0.0,
        }
    }
}

impl BlurSettings {
    pub fn sanitized(&self) -> BlurSettings {
        BlurSettings {
            blur: self.blur.clamp(0.0, MAX_RADIUS),
            dim: self.dim.clamp(0.0, 1.0),
            tint: self.tint.clone(),
            tint_strength: self.tint_strength.clamp(0.0, 1.0),
            desaturate: self.desaturate.clamp(0.0, 1.0),
        }
    }
    pub fn needs_blur(&self) -> bool {
        self.blur > 0.01
    }
}

/// Target dimensions (at least 1x1) for the reduced-resolution blur pass.
pub fn reduced_size(width: u32, height: u32) -> (u32, u32) {
    ((width / DOWNSAMPLE).max(1), (height / DOWNSAMPLE).max(1))
}

/// Separable 1D Gaussian kernel for a logical radius; weights sum to 1.
pub fn gaussian_kernel(radius: f64) -> Vec<f32> {
    let radius = radius.clamp(0.0, MAX_RADIUS);
    let sigma = (radius * 0.5).max(0.5);
    let half = radius.ceil() as i32;
    let mut weights = Vec::with_capacity((half * 2 + 1) as usize);
    let mut sum = 0.0_f64;
    for i in -half..=half {
        let x = i as f64;
        let w = (-(x * x) / (2.0 * sigma * sigma)).exp();
        weights.push(w as f32);
        sum += w;
    }
    for w in &mut weights {
        *w = (*w as f64 / sum) as f32;
    }
    weights
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_radius_and_reduces_resolution() {
        let s = BlurSettings {
            blur: 99.0,
            dim: 2.0,
            ..Default::default()
        }
        .sanitized();
        assert_eq!(s.blur, MAX_RADIUS);
        assert_eq!(s.dim, 1.0);
        assert!(s.needs_blur());
        assert_eq!(reduced_size(1280, 720), (640, 360));
        assert_eq!(reduced_size(1, 1), (1, 1));
    }

    #[test]
    fn backdrop_decision_blur_dim_none() {
        assert_eq!(backdrop_mode(12.0, 0.0), BackdropMode::Blur);
        assert_eq!(backdrop_mode(0.0, 0.4), BackdropMode::DimOnly);
        assert_eq!(backdrop_mode(0.0, 0.0), BackdropMode::None);
        assert_eq!(backdrop_mode(12.0, 0.4), BackdropMode::Blur);
        // Tiny values are below the visible threshold.
        assert_eq!(backdrop_mode(0.001, 0.001), BackdropMode::None);
        assert_eq!(backdrop_mode(f64::NAN, f64::NAN), BackdropMode::None);
    }

    #[test]
    fn backdrop_fallback_reuses_a_rendered_source_once() {
        assert_eq!(
            backdrop_fallback(false),
            BackdropFallback::DrawLiveWorld,
            "failure before the world was rendered draws the live world"
        );
        assert_eq!(
            backdrop_fallback(true),
            BackdropFallback::ReuseRenderedSource,
            "failure after rendering reuses the source instead of drawing twice"
        );
    }

    #[test]
    fn backdrop_radius_is_capped_at_max_radius() {
        assert_eq!(clamp_backdrop_radius(0.0), 0.0);
        assert_eq!(clamp_backdrop_radius(12.0), 12.0);
        assert_eq!(clamp_backdrop_radius(999.0), MAX_RADIUS);
        assert_eq!(clamp_backdrop_radius(-5.0), 0.0);
        assert_eq!(clamp_backdrop_radius(f64::INFINITY), 0.0);
        let settings = BlurSettings {
            blur: 500.0,
            ..Default::default()
        }
        .sanitized();
        assert_eq!(settings.blur, MAX_RADIUS);
        assert!(backdrop_mode(500.0, 0.0) == BackdropMode::Blur);
    }

    #[test]
    fn backdrop_captures_once_per_menu_open_and_releases_on_close() {
        let mut state = BackdropState::default();
        assert_eq!(
            state.update(false, BackdropMode::Blur),
            BackdropAction::None
        );
        // Opening a menu over the game captures once.
        assert_eq!(
            state.update(true, BackdropMode::Blur),
            BackdropAction::Capture
        );
        assert_eq!(state.captures(), 1);
        assert!(state.blur_active());
        // Staying open (including switching pause -> settings -> backlog) reuses it.
        for _ in 0..20 {
            assert_eq!(state.update(true, BackdropMode::Blur), BackdropAction::None);
        }
        assert_eq!(state.captures(), 1);
        // Closing releases; the next open captures again.
        assert_eq!(
            state.update(false, BackdropMode::Blur),
            BackdropAction::Release
        );
        assert!(!state.blur_active());
        assert_eq!(
            state.update(true, BackdropMode::Blur),
            BackdropAction::Capture
        );
        assert_eq!(state.captures(), 2);
        // Dim-only and none never capture.
        assert_eq!(
            state.update(true, BackdropMode::DimOnly),
            BackdropAction::Release
        );
        assert_eq!(
            state.update(false, BackdropMode::DimOnly),
            BackdropAction::None
        );
        let mut dim = BackdropState::default();
        assert_eq!(
            dim.update(true, BackdropMode::DimOnly),
            BackdropAction::None
        );
        assert_eq!(dim.update(true, BackdropMode::None), BackdropAction::None);
        assert_eq!(dim.captures(), 0);
    }

    #[test]
    fn backdrop_failure_falls_back_until_menu_closes() {
        let mut state = BackdropState::default();
        assert_eq!(
            state.update(true, BackdropMode::Blur),
            BackdropAction::Capture
        );
        state.capture_failed();
        assert!(state.failed());
        assert!(!state.blur_active());
        // No retry / second warning while the same menu stays open.
        for _ in 0..5 {
            assert_eq!(state.update(true, BackdropMode::Blur), BackdropAction::None);
        }
        assert_eq!(state.captures(), 1);
        // Closing resets the failure for a later menu.
        assert_eq!(
            state.update(false, BackdropMode::Blur),
            BackdropAction::None
        );
        assert_eq!(
            state.update(true, BackdropMode::Blur),
            BackdropAction::Capture
        );
        assert_eq!(state.captures(), 2);
    }

    #[test]
    fn backdrop_pool_target_is_released_on_close_and_trimmed_later() {
        let mut pool: RtPoolCore<u32> = RtPoolCore::new(2);
        let mut state = BackdropState::default();
        // Open: acquire one pooled target and hold it.
        assert_eq!(
            state.update(true, BackdropMode::Blur),
            BackdropAction::Capture
        );
        let rt = pool.acquire(640, 360).unwrap_or(1);
        assert!(state.blur_active());
        // Close: return it to the free list; it survives this frame's trim.
        assert_eq!(
            state.update(false, BackdropMode::Blur),
            BackdropAction::Release
        );
        pool.release(640, 360, rt);
        assert_eq!(pool.free_count(640, 360), 1);
        // The next frame start keeps recently released targets until unused.
        let _ = pool.trim_at_frame_start();
        let dropped_after_next = pool.trim_at_frame_start();
        assert_eq!(dropped_after_next, vec![1]);
        assert_eq!(pool.free_count(640, 360), 0);
        // A new menu open can reuse a still-free target.
        let mut pool2: RtPoolCore<u32> = RtPoolCore::new(2);
        pool2.release(640, 360, 42);
        let mut state2 = BackdropState::default();
        assert_eq!(
            state2.update(true, BackdropMode::Blur),
            BackdropAction::Capture
        );
        assert_eq!(pool2.acquire(640, 360), Some(42));
        assert_eq!(
            state2.update(false, BackdropMode::Blur),
            BackdropAction::Release
        );
        pool2.release(640, 360, 42);
        assert_eq!(pool2.free_count(640, 360), 1);
    }

    #[test]
    fn gaussian_weights_normalize_and_symmetric() {
        let k = gaussian_kernel(8.0);
        assert_eq!(k.len(), 17);
        let sum: f32 = k.iter().sum();
        assert!((sum - 1.0).abs() < 1e-4);
        for i in 0..k.len() {
            assert!((k[i] - k[k.len() - 1 - i]).abs() < 1e-6);
        }
    }
}

/// How the game frame behind an open menu is treated.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackdropMode {
    /// No blur and no extra dim (unchanged look).
    None,
    /// `game_frame_dim` only, no capture or render target needed.
    DimOnly,
    /// Capture the game frame once and blur it behind the menu.
    Blur,
}

/// Decision for `menus.chrome.backdrop`: blur wins when a usable radius is set,
/// otherwise a positive dim still dims the frame, otherwise nothing is added.
pub fn backdrop_mode(blur: f64, dim: f64) -> BackdropMode {
    let radius = clamp_backdrop_radius(blur);
    let dim = if dim.is_finite() {
        dim.clamp(0.0, 1.0)
    } else {
        0.0
    };
    if radius > 0.01 {
        BackdropMode::Blur
    } else if dim > 0.01 {
        BackdropMode::DimOnly
    } else {
        BackdropMode::None
    }
}

/// Cap the backdrop blur radius at [`MAX_RADIUS`] logical pixels (24 px; the
/// shader has a 49-tap kernel, so larger values are clamped rather than
/// producing an unbounded sample loop).
pub fn clamp_backdrop_radius(radius: f64) -> f64 {
    if radius.is_finite() {
        radius.clamp(0.0, MAX_RADIUS)
    } else {
        0.0
    }
}

/// What to draw when the blur backdrop pass cannot be used for the menu.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackdropFallback {
    /// Nothing was rendered yet: draw the ordinary live game world once.
    DrawLiveWorld,
    /// The source frame was already rendered before the blur pass failed:
    /// reuse it instead of rendering/advancing the world a second time.
    ReuseRenderedSource,
}

/// Pure fallback decision for a failed backdrop capture/blur pass.
pub fn backdrop_fallback(source_rendered: bool) -> BackdropFallback {
    if source_rendered {
        BackdropFallback::ReuseRenderedSource
    } else {
        BackdropFallback::DrawLiveWorld
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackdropAction {
    None,
    Capture,
    Release,
}

/// Pure lifecycle of the menu-backdrop blur: capture the game frame once when a
/// menu over the game opens (blur mode), reuse it while the menu stays open
/// (even across sub-menus), and release the render target when the menu closes.
/// A failed capture falls back to dim for the rest of that menu session.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct BackdropState {
    menu_open: bool,
    blur_active: bool,
    blur_failed: bool,
    captures: u32,
}

impl BackdropState {
    pub fn update(&mut self, menu_open: bool, mode: BackdropMode) -> BackdropAction {
        let was_open = self.menu_open;
        let was_active = self.blur_active;
        self.menu_open = menu_open;
        let want_blur = menu_open && mode == BackdropMode::Blur;
        if !want_blur {
            if was_active {
                self.blur_active = false;
                self.blur_failed = false;
                return BackdropAction::Release;
            }
            if !menu_open {
                self.blur_failed = false;
            }
            return BackdropAction::None;
        }
        if !was_open {
            self.blur_failed = false;
        }
        if self.blur_active || self.blur_failed {
            return BackdropAction::None;
        }
        self.blur_active = true;
        self.captures += 1;
        BackdropAction::Capture
    }

    /// The GPU capture could not create/use its render targets: dim this menu
    /// session instead of retrying (and warning) every frame.
    pub fn capture_failed(&mut self) {
        self.blur_active = false;
        self.blur_failed = true;
    }

    pub fn captures(&self) -> u32 {
        self.captures
    }

    pub fn blur_active(&self) -> bool {
        self.blur_active
    }

    pub fn failed(&self) -> bool {
        self.blur_failed
    }
}

/// Pure bounded pool keyed by `(width, height)`. `trim_at_frame_start` returns
/// entries over the per-size cap so the caller can drop them at a safe point.
pub struct RtPoolCore<T> {
    free: Vec<(u32, u32, T, u64)>,
    max_per_size: usize,
    max_total: usize,
    frame: u64,
    used: std::collections::HashMap<(u32, u32), u64>,
}

impl<T> Default for RtPoolCore<T> {
    fn default() -> Self {
        RtPoolCore::new(2)
    }
}

impl<T> RtPoolCore<T> {
    pub fn new(max_per_size: usize) -> Self {
        RtPoolCore {
            free: Vec::new(),
            max_per_size: max_per_size.max(1),
            max_total: 4,
            frame: 0,
            used: std::collections::HashMap::new(),
        }
    }
    pub fn acquire(&mut self, w: u32, h: u32) -> Option<T> {
        self.used.insert((w, h), self.frame);
        let pos = self
            .free
            .iter()
            .position(|(pw, ph, _, _)| *pw == w && *ph == h)?;
        Some(self.free.remove(pos).2)
    }
    pub fn release(&mut self, w: u32, h: u32, item: T) {
        self.used.insert((w, h), self.frame);
        self.free.push((w, h, item, self.frame));
    }
    /// Drop targets whose size was not requested in the previous frame, plus
    /// per-size/total excess, keeping the most recently used entries.
    pub fn trim_at_frame_start(&mut self) -> Vec<T> {
        let prev = self.frame;
        self.frame += 1;
        let mut keep: Vec<(u32, u32, T, u64)> = Vec::new();
        let mut dropped = Vec::new();
        let mut counts: std::collections::HashMap<(u32, u32), usize> =
            std::collections::HashMap::new();
        for (w, h, item, used_frame) in self.free.drain(..).rev() {
            let size = (w, h);
            let used_prev = self.used.get(&size).copied() == Some(prev) || used_frame == self.frame;
            if !used_prev {
                dropped.push(item);
                continue;
            }
            let c = counts.entry(size).or_insert(0);
            if *c < self.max_per_size {
                *c += 1;
                keep.push((w, h, item, used_frame));
            } else {
                dropped.push(item);
            }
        }
        keep.reverse();
        while keep.len() > self.max_total {
            dropped.push(keep.remove(0).2);
        }
        self.free = keep;
        dropped
    }
    pub fn free_count(&self, w: u32, h: u32) -> usize {
        self.free
            .iter()
            .filter(|(pw, ph, _, _)| *pw == w && *ph == h)
            .count()
    }
}

#[cfg(feature = "runtime")]
mod gpu {
    use super::{reduced_size, BlurSettings, MAX_RADIUS};
    use macroquad::material::{
        gl_use_default_material, gl_use_material, load_material, Material, MaterialParams,
    };
    use macroquad::miniquad::ShaderSource;
    use macroquad::miniquad::UniformType;
    use macroquad::prelude::*;
    use std::cell::RefCell;

    const VERTEX: &str = "#version 100
attribute vec3 position;
attribute vec2 texcoord;
attribute vec4 color0;
uniform mat4 Model;
uniform mat4 Projection;
varying lowp vec4 v_color;
varying highp vec2 v_texcoord;
void main() {
    gl_Position = Projection * Model * vec4(position, 1.0);
    v_color = color0 / 255.0;
    v_texcoord = texcoord;
}";

    const FRAGMENT: &str = "#version 100
precision highp float;
varying lowp vec4 v_color;
varying highp vec2 v_texcoord;
uniform sampler2D Texture;
uniform vec2 texel_size;
uniform vec2 direction;
uniform float radius;
uniform float desaturate;
uniform vec3 tint;
uniform float tint_strength;
uniform float dim;
uniform float copy_flip;
void main() {
    vec2 base_uv = v_texcoord;
    if (copy_flip > 0.5) { base_uv.y = 1.0 - base_uv.y; }
    vec3 acc = vec3(0.0);
    float total = 0.0;
    float sigma = max(radius * 0.5, 0.5);
    for (int i = -24; i <= 24; i++) {
        float fi = float(i);
        if (abs(fi) > radius + 0.5) { continue; }
        float w = exp(-(fi * fi) / (2.0 * sigma * sigma));
        vec2 uv = clamp(base_uv + direction * texel_size * fi, vec2(0.0), vec2(1.0));
        acc += texture2D(Texture, uv).rgb * w;
        total += w;
    }
    vec3 c = acc / max(total, 0.0001);
    float g = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(c, vec3(g), desaturate);
    c = mix(c, tint, tint_strength);
    c *= (1.0 - dim);
    gl_FragColor = vec4(c, v_color.a);
}";

    struct Gpu {
        material: Material,
        width: u32,
        height: u32,
    }

    thread_local! {
        static GPU: RefCell<Option<Gpu>> = const { RefCell::new(None) };
        static BLUR_RTS: RefCell<Option<(u32, u32, RenderTarget, RenderTarget)>> =
            const { RefCell::new(None) };
    }

    fn new_gpu(width: u32, height: u32) -> Option<Gpu> {
        let (w, h) = reduced_size(width, height);
        let material = load_material(
            ShaderSource::Glsl {
                vertex: VERTEX,
                fragment: FRAGMENT,
            },
            MaterialParams {
                uniforms: vec![
                    UniformDesc::new("texel_size", UniformType::Float2),
                    UniformDesc::new("direction", UniformType::Float2),
                    UniformDesc::new("radius", UniformType::Float1),
                    UniformDesc::new("desaturate", UniformType::Float1),
                    UniformDesc::new("tint", UniformType::Float3),
                    UniformDesc::new("tint_strength", UniformType::Float1),
                    UniformDesc::new("dim", UniformType::Float1),
                    UniformDesc::new("copy_flip", UniformType::Float1),
                ],
                ..Default::default()
            },
        );
        let material = match material {
            Ok(m) => m,
            Err(error) => {
                eprintln!("blur shader unavailable ({error:?}); falling back to dim/tint");
                return None;
            }
        };
        let _ = (w, h);
        Some(Gpu {
            material,
            width,
            height,
        })
    }

    fn ensure(width: u32, height: u32) -> bool {
        GPU.with(|cell| {
            let mut borrow = cell.borrow_mut();
            let stale = borrow
                .as_ref()
                .is_none_or(|g| g.width != width || g.height != height);
            if stale {
                *borrow = new_gpu(width, height);
            }
            borrow.is_some()
        })
    }

    fn set_camera_for(target: RenderTarget, lw: f32, lh: f32) {
        let mut cam = Camera2D::from_display_rect(Rect::new(0.0, 0.0, lw, lh));
        cam.render_target = Some(target);
        set_camera(&cam);
    }

    /// Start rendering the background layer into the reduced-resolution target.
    pub fn begin(sw: u32, sh: u32) -> bool {
        if !ensure(sw, sh) {
            return false;
        }
        let (w, h) = reduced_size(sw, sh);
        let Some(rt_a) = acquire_rt(w, h) else {
            return false;
        };
        let Some(rt_b) = acquire_rt(w, h) else {
            release_rt_keep(w, h, rt_a);
            return false;
        };
        rt_a.texture.set_filter(FilterMode::Linear);
        rt_b.texture.set_filter(FilterMode::Linear);
        set_camera_for(rt_a.clone(), sw as f32, sh as f32);
        clear_background(Color::new(0.0, 0.0, 0.0, 0.0));
        BLUR_RTS.with(|cell| *cell.borrow_mut() = Some((w, h, rt_a, rt_b)));
        true
    }

    /// Blur the rendered background (horizontal + vertical pass) and composite
    /// it full-screen with desaturate/tint/dim applied. When `target` is set,
    /// the vertical pass renders into that render target instead of the screen.
    pub fn finish(
        sw: u32,
        sh: u32,
        effects: &BlurSettings,
        tint: [f32; 3],
        target: Option<&RenderTarget>,
    ) {
        let Some((w, h, rt_a, rt_b)) = BLUR_RTS.with(|c| c.borrow_mut().take()) else {
            return;
        };
        GPU.with(|cell| {
            let borrow = cell.borrow();
            let Some(g) = borrow.as_ref() else {
                return;
            };
            set_camera_for(rt_b.clone(), w as f32, h as f32);
            clear_background(Color::new(0.0, 0.0, 0.0, 0.0));
            gl_use_material(&g.material);
            g.material
                .set_uniform("texel_size", vec2(1.0 / w as f32, 1.0 / h as f32));
            g.material.set_uniform("direction", vec2(1.0, 0.0));
            g.material
                .set_uniform("radius", (effects.blur * 0.5).clamp(0.0, MAX_RADIUS) as f32);
            g.material.set_uniform("desaturate", 0.0_f32);
            g.material
                .set_uniform("tint", vec3(tint[0], tint[1], tint[2]));
            g.material.set_uniform("tint_strength", 0.0_f32);
            g.material.set_uniform("dim", 0.0_f32);
            g.material.set_uniform("copy_flip", 0.0_f32);
            draw_texture_ex(
                &rt_a.texture,
                0.0,
                0.0,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(w as f32, h as f32)),
                    ..Default::default()
                },
            );
            if let Some(rt) = target {
                set_camera_for(rt.clone(), sw as f32, sh as f32);
            } else {
                set_default_camera();
            }
            clear_background(Color::from_rgba(8, 10, 16, 255));
            g.material
                .set_uniform("texel_size", vec2(1.0 / w as f32, 1.0 / h as f32));
            g.material.set_uniform("direction", vec2(0.0, 1.0));
            g.material
                .set_uniform("radius", (effects.blur * 0.5).clamp(0.0, MAX_RADIUS) as f32);
            g.material
                .set_uniform("desaturate", effects.desaturate as f32);
            g.material
                .set_uniform("tint", vec3(tint[0], tint[1], tint[2]));
            g.material
                .set_uniform("tint_strength", effects.tint_strength as f32);
            g.material.set_uniform("dim", effects.dim as f32);
            g.material.set_uniform("copy_flip", 0.0_f32);
            draw_texture_ex(
                &rt_b.texture,
                0.0,
                0.0,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(sw as f32, sh as f32)),
                    ..Default::default()
                },
            );
            gl_use_default_material();
        });
        release_rt_keep(w, h, rt_a);
        release_rt_keep(w, h, rt_b);
    }

    thread_local! {
        static RT_POOL: RefCell<super::RtPoolCore<RenderTarget>> =
            RefCell::new(super::RtPoolCore::default());
    }

    /// Acquire a render target of `(w, h)` from the shared pool (or allocate one).
    pub fn acquire_rt(w: u32, h: u32) -> Option<RenderTarget> {
        if w < 2 || h < 2 {
            return None;
        }
        RT_POOL.with(|cell| {
            cell.borrow_mut()
                .acquire(w, h)
                .or_else(|| Some(render_target(w, h)))
        })
    }

    /// Return an RT to the shared pool (bounded by size on the next frame start).
    pub fn release_rt(w: u32, h: u32, rt: RenderTarget) {
        if w < 2 || h < 2 {
            return;
        }
        RT_POOL.with(|cell| cell.borrow_mut().release(w, h, rt));
    }

    pub fn release_rt_keep(w: u32, h: u32, rt: RenderTarget) {
        release_rt(w, h, rt);
    }

    /// Drop excess free RTs above 2 per size at a safe point (frame start).
    pub fn trim_rt_pool() {
        RT_POOL.with(|cell| {
            let dropped = cell.borrow_mut().trim_at_frame_start();
            // `dropped` are destroyed here, before any draw calls of the frame.
            drop(dropped);
        });
    }

    thread_local! {
        /// The held, already-blurred game frame texture from the shared pool
        /// while a menu with a blur backdrop is open.
        static HELD_BACKDROP: RefCell<Option<(u32, u32, RenderTarget)>> =
            const { RefCell::new(None) };
    }

    /// Prepared render targets for one backdrop capture. All three targets and
    /// the blur shader are acquired up front, so a missing RT/shader fails
    /// before the game frame is rendered (the caller can fall back to a normal
    /// live frame without drawing/advancing the world twice in one frame).
    pub struct BackdropCapture {
        w: u32,
        h: u32,
        source: RenderTarget,
        temp: RenderTarget,
        dest: RenderTarget,
    }

    /// A rendered capture whose blur pass failed: the caller can draw this
    /// source frame directly instead of rendering the world a second time.
    pub struct BackdropFallbackFrame {
        w: u32,
        h: u32,
        source: RenderTarget,
    }

    impl BackdropFallbackFrame {
        /// Draw the already-rendered source frame full-screen (flipped like
        /// the held blur target) and return the RT to the pool.
        pub fn draw_unblurred(self, sw: u32, sh: u32) {
            set_default_camera();
            draw_texture_ex(
                &self.source.texture,
                0.0,
                0.0,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(sw.max(2) as f32, sh.max(2) as f32)),
                    flip_y: true,
                    ..Default::default()
                },
            );
            self.release();
        }

        pub fn release(self) {
            release_rt(self.w, self.h, self.source);
        }
    }

    pub enum BackdropOutcome {
        Blurred,
        Unblurred(BackdropFallbackFrame),
    }

    impl BackdropCapture {
        pub fn source(&self) -> &RenderTarget {
            &self.source
        }

        /// Blur the rendered source (horizontal + vertical pass) into a pooled
        /// render target held for the rest of the menu session. The intermediate
        /// targets are returned to the pool (deleted, if unused, at the next
        /// frame start) and the previous held target, if any, is released to
        /// the pool. If the blur pass itself fails after the source was
        /// rendered, the source is returned unblurred for one reuse frame.
        pub fn finish(self, radius: f64) -> BackdropOutcome {
            match self.blur(radius) {
                Ok(blurred) => {
                    HELD_BACKDROP.with(|cell| {
                        if let Some((pw, ph, previous)) = cell.borrow_mut().replace(blurred) {
                            release_rt(pw, ph, previous);
                        }
                    });
                    BackdropOutcome::Blurred
                }
                Err(frame) => BackdropOutcome::Unblurred(frame),
            }
        }

        /// Draw the blurred (or, when the blur pass fails, the plain) source
        /// full-size on the current camera without holding it: for an off-screen
        /// still that must not replace the open menu's backdrop.
        pub fn finish_onto(self, radius: f64, camera: impl Fn(), sw: f32, sh: f32) {
            let (w, h, frame) = match self.blur(radius) {
                Ok(blurred) => blurred,
                Err(BackdropFallbackFrame { w, h, source }) => (w, h, source),
            };
            camera();
            draw_texture_ex(
                &frame.texture,
                0.0,
                0.0,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(sw, sh)),
                    flip_y: true,
                    ..Default::default()
                },
            );
            release_rt(w, h, frame);
        }

        fn blur(self, radius: f64) -> Result<(u32, u32, RenderTarget), BackdropFallbackFrame> {
            let BackdropCapture {
                w,
                h,
                source,
                temp,
                dest,
            } = self;
            let ok = GPU.with(|cell| {
                let borrow = cell.borrow();
                let Some(g) = borrow.as_ref() else {
                    return false;
                };
                let steps = (super::clamp_backdrop_radius(radius) * 0.5) as f32;
                gl_use_material(&g.material);
                g.material
                    .set_uniform("texel_size", vec2(1.0 / w as f32, 1.0 / h as f32));
                g.material.set_uniform("radius", steps);
                g.material.set_uniform("desaturate", 0.0_f32);
                g.material.set_uniform("tint", vec3(0.0, 0.0, 0.0));
                g.material.set_uniform("tint_strength", 0.0_f32);
                g.material.set_uniform("dim", 0.0_f32);
                g.material.set_uniform("copy_flip", 0.0_f32);
                // Horizontal pass: source -> temp.
                set_camera_for(temp.clone(), w as f32, h as f32);
                clear_background(Color::new(0.0, 0.0, 0.0, 0.0));
                g.material.set_uniform("direction", vec2(1.0, 0.0));
                draw_texture_ex(
                    &source.texture,
                    0.0,
                    0.0,
                    WHITE,
                    DrawTextureParams {
                        dest_size: Some(vec2(w as f32, h as f32)),
                        ..Default::default()
                    },
                );
                // Vertical pass: temp -> dest.
                set_camera_for(dest.clone(), w as f32, h as f32);
                clear_background(Color::new(0.0, 0.0, 0.0, 0.0));
                g.material.set_uniform("direction", vec2(0.0, 1.0));
                draw_texture_ex(
                    &temp.texture,
                    0.0,
                    0.0,
                    WHITE,
                    DrawTextureParams {
                        dest_size: Some(vec2(w as f32, h as f32)),
                        ..Default::default()
                    },
                );
                gl_use_default_material();
                set_default_camera();
                true
            });
            release_rt(w, h, temp);
            if !ok {
                release_rt(w, h, dest);
                return Err(BackdropFallbackFrame { w, h, source });
            }
            release_rt(w, h, source);
            Ok((w, h, dest))
        }
    }

    /// Acquire the reduced-resolution source/temp/dest render targets and
    /// prepare the blur shader for one backdrop capture.
    pub fn backdrop_begin(sw: u32, sh: u32) -> Option<BackdropCapture> {
        if sw < 2 || sh < 2 {
            return None;
        }
        if !ensure(sw, sh) {
            return None;
        }
        let (w, h) = reduced_size(sw, sh);
        let Some(source) = acquire_rt(w, h) else {
            return None;
        };
        let Some(temp) = acquire_rt(w, h) else {
            release_rt(w, h, source);
            return None;
        };
        let Some(dest) = acquire_rt(w, h) else {
            release_rt(w, h, temp);
            release_rt(w, h, source);
            return None;
        };
        source.texture.set_filter(FilterMode::Linear);
        temp.texture.set_filter(FilterMode::Linear);
        dest.texture.set_filter(FilterMode::Linear);
        Some(BackdropCapture {
            w,
            h,
            source,
            temp,
            dest,
        })
    }

    /// Draw the held blurred backdrop full-screen (rescaled, so a window
    /// resize while the menu is open needs no new capture or RT drop).
    pub fn backdrop_draw(sw: u32, sh: u32) -> bool {
        HELD_BACKDROP.with(|cell| {
            let borrow = cell.borrow();
            let Some((_w, _h, rt)) = borrow.as_ref() else {
                return false;
            };
            set_default_camera();
            draw_texture_ex(
                &rt.texture,
                0.0,
                0.0,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(sw.max(2) as f32, sh.max(2) as f32)),
                    flip_y: true,
                    ..Default::default()
                },
            );
            true
        })
    }

    /// Release the held backdrop render target back to the pool. It is only
    /// destroyed at a later frame start if unused, never while queued.
    pub fn backdrop_release() {
        HELD_BACKDROP.with(|cell| {
            if let Some((w, h, rt)) = cell.borrow_mut().take() {
                release_rt(w, h, rt);
            }
        });
    }

    /// Draw a texture full-screen with alpha forced to 1.0 (ignores RT alpha),
    /// optionally flipping Y (render targets are bottom-up in macroquad).
    pub fn copy_opaque(texture: &Texture2D, sw: u32, sh: u32, flip_y: bool) {
        if !ensure(sw, sh) {
            // ensure only fails if the copy shader/RT could not be created
            // (unsupported GL/Metal backend); supported targets always take
            // the opaque shader path above.
            draw_texture_ex(
                texture,
                0.0,
                0.0,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(sw as f32, sh as f32)),
                    flip_y,
                    ..Default::default()
                },
            );
            return;
        }
        GPU.with(|cell| {
            let borrow = cell.borrow();
            let Some(g) = borrow.as_ref() else { return };
            set_default_camera();
            gl_use_material(&g.material);
            g.material
                .set_uniform("texel_size", vec2(1.0 / sw as f32, 1.0 / sh as f32));
            g.material.set_uniform("direction", vec2(0.0, 0.0));
            g.material.set_uniform("radius", 0.0_f32);
            g.material.set_uniform("desaturate", 0.0_f32);
            g.material.set_uniform("tint", vec3(0.0, 0.0, 0.0));
            g.material.set_uniform("tint_strength", 0.0_f32);
            g.material.set_uniform("dim", 0.0_f32);
            g.material
                .set_uniform("copy_flip", if flip_y { 1.0_f32 } else { 0.0_f32 });
            draw_texture_ex(
                texture,
                0.0,
                0.0,
                WHITE,
                DrawTextureParams {
                    dest_size: Some(vec2(sw as f32, sh as f32)),
                    ..Default::default()
                },
            );
            gl_use_default_material();
        });
    }
}

#[cfg(feature = "runtime")]
pub use gpu::{
    acquire_rt, backdrop_begin, backdrop_draw, backdrop_release, begin as gpu_begin,
    copy_opaque as gpu_copy_opaque, finish as gpu_finish, release_rt, release_rt_keep,
    trim_rt_pool, BackdropCapture, BackdropFallbackFrame, BackdropOutcome,
};

/// Pure model of macroquad's GL alpha blend (`SrcAlpha`, `OneMinusSrcAlpha`):
/// the source alpha is applied to the alpha channel too, so compositing a
/// half-transparent layer over an opaque render target drops its alpha.
pub fn macroquad_src_over_alpha(dst_alpha: f32, src_alpha: f32) -> f32 {
    src_alpha * src_alpha + dst_alpha * (1.0 - src_alpha)
}

/// The final RT-to-screen copy ignores texture alpha and writes alpha 1.0.
pub fn opaque_copy_alpha(_texture_alpha: f32) -> f32 {
    1.0
}

#[cfg(test)]
mod alpha_regression_tests {
    use super::*;

    #[test]
    fn rt_pool_reuses_and_trims_per_size() {
        let mut pool: RtPoolCore<u32> = RtPoolCore::new(2);
        // acquire/release/reacquire same size returns the same RT
        pool.release(100, 50, 7);
        assert_eq!(pool.acquire(100, 50), Some(7));
        pool.release(100, 50, 7);
        assert_eq!(pool.acquire(100, 50), Some(7));
        // per-size cap at frame start (keep at most 2, most recent)
        for id in 1..=3 {
            pool.release(10, 10, id);
        }
        let dropped = pool.trim_at_frame_start();
        assert_eq!(dropped, vec![1]);
        assert_eq!(pool.free_count(10, 10), 2);
        assert_eq!(pool.acquire(10, 10), Some(2));
        assert_eq!(pool.acquire(10, 10), Some(3));
        assert_eq!(pool.acquire(10, 10), None);
        // total bound across sizes
        for size in 0..5u32 {
            for id in 0..2u32 {
                pool.release(100 + size, 100, size * 10 + id);
            }
        }
        let dropped = pool.trim_at_frame_start();
        assert_eq!(pool.free_count(100, 100), 0);
        assert_eq!(pool.free_count(104, 100), 2);
        assert_eq!(dropped.len(), 6);
        // A size not requested in the previous frame is dropped even within cap.
        let mut gen: RtPoolCore<u32> = RtPoolCore::new(2);
        gen.acquire(100, 50);
        gen.release(100, 50, 9);
        // Next frame: size was used in the previous frame, so it survives.
        assert!(gen.trim_at_frame_start().is_empty());
        // Following frame had no acquire(100,50): trim drops it.
        let dropped = gen.trim_at_frame_start();
        assert_eq!(dropped, vec![9]);
        assert_eq!(gen.free_count(100, 50), 0);
    }

    #[test]
    fn dissolve_rt_alpha_drop_is_neutralized_by_opaque_copy() {
        // Opaque old frame + 50% new frame in a macroquad RT leaves alpha 0.75.
        let rt_alpha = macroquad_src_over_alpha(1.0, 0.5);
        assert!((rt_alpha - 0.75).abs() < 1e-6);
        // Drawing that RT normally would darken RGB by 0.75; copy_opaque forces 1.
        assert_eq!(opaque_copy_alpha(rt_alpha), 1.0);
        assert_eq!(opaque_copy_alpha(0.0), 1.0);
    }
}
