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
