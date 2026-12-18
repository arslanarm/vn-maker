//! Scene-effect interpolation (pure, unit-tested).

use vn_core::model::{Easing, SceneEffects};

fn ease(kind: Easing, t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    match kind {
        Easing::Linear => t,
        Easing::EaseIn => t * t,
        Easing::EaseOut => 1.0 - (1.0 - t) * (1.0 - t),
        Easing::EaseInOut => {
            if t < 0.5 {
                2.0 * t * t
            } else {
                1.0 - (-2.0 * t + 2.0).powi(2) / 2.0
            }
        }
    }
}

fn hex_rgb(value: &str) -> Option<[f64; 3]> {
    let hex = value.strip_prefix('#')?;
    if hex.len() != 6 {
        return None;
    }
    Some([
        f64::from(u8::from_str_radix(&hex[0..2], 16).ok()?),
        f64::from(u8::from_str_radix(&hex[2..4], 16).ok()?),
        f64::from(u8::from_str_radix(&hex[4..6], 16).ok()?),
    ])
}

fn mix_tint(from: Option<&str>, to: Option<&str>, t: f64) -> Option<String> {
    let (a, b) = (from.and_then(hex_rgb), to.and_then(hex_rgb));
    match (a, b) {
        (Some(a), Some(b)) => Some(format!(
            "#{:02x}{:02x}{:02x}",
            (a[0] + (b[0] - a[0]) * t).round().clamp(0.0, 255.0) as u8,
            (a[1] + (b[1] - a[1]) * t).round().clamp(0.0, 255.0) as u8,
            (a[2] + (b[2] - a[2]) * t).round().clamp(0.0, 255.0) as u8,
        )),
        _ => to.map(str::to_string).or_else(|| from.map(str::to_string)),
    }
}

fn lerp(from: f64, to: f64, t: f64) -> f64 {
    from + (to - from) * t
}

#[derive(Clone, Debug)]
pub struct EffectsAnim {
    from: SceneEffects,
    current: SceneEffects,
    target: SceneEffects,
    elapsed_ms: f64,
    duration_ms: f64,
    easing: Easing,
}

impl Default for EffectsAnim {
    fn default() -> Self {
        EffectsAnim {
            from: SceneEffects::default(),
            current: SceneEffects::default(),
            target: SceneEffects::default(),
            elapsed_ms: 0.0,
            duration_ms: 0.0,
            easing: Easing::Linear,
        }
    }
}

/// Whether scene-effect transitions should be applied instantly.
pub fn instant_for(still: bool, reduce_motion: bool, ctrl: bool, skip: bool) -> bool {
    still || reduce_motion || ctrl || skip
}

impl EffectsAnim {
    pub fn current(&self) -> &SceneEffects {
        &self.current
    }

    pub fn snap(&mut self, settled: &SceneEffects) {
        self.from = settled.clone();
        self.current = settled.clone();
        self.target = settled.clone();
        self.elapsed_ms = 0.0;
        self.duration_ms = 0.0;
    }

    /// Start easing from the *current* values to `target`.
    pub fn start(&mut self, target: SceneEffects, duration_ms: u32, easing: Easing, instant: bool) {
        if instant || duration_ms == 0 {
            self.snap(&target);
            return;
        }
        self.from = self.current.clone();
        self.target = target;
        self.elapsed_ms = 0.0;
        self.duration_ms = duration_ms as f64;
        self.easing = easing;
    }

    pub fn tick(&mut self, dt_ms: f64) {
        if self.duration_ms <= 0.0 || self.elapsed_ms >= self.duration_ms {
            return;
        }
        self.elapsed_ms = (self.elapsed_ms + dt_ms.max(0.0)).min(self.duration_ms);
        let t = ease(self.easing, self.elapsed_ms / self.duration_ms);
        self.current = SceneEffects {
            blur: lerp(self.from.blur, self.target.blur, t).clamp(0.0, 24.0),
            dim: lerp(self.from.dim, self.target.dim, t).clamp(0.0, 1.0),
            tint: mix_tint(self.from.tint.as_deref(), self.target.tint.as_deref(), t),
            tint_strength: lerp(self.from.tint_strength, self.target.tint_strength, t)
                .clamp(0.0, 1.0),
            desaturate: lerp(self.from.desaturate, self.target.desaturate, t).clamp(0.0, 1.0),
        };
    }

    /// Snap an active animation to its target (used when instant mode turns on).
    pub fn finish(&mut self) {
        if self.duration_ms > 0.0 && self.elapsed_ms < self.duration_ms {
            self.current = self.target.clone();
            self.elapsed_ms = self.duration_ms;
        }
    }

    /// Length of the running animation in ms, 0 when there is none.
    pub fn running_ms(&self) -> f64 {
        if self.is_done() {
            0.0
        } else {
            self.duration_ms
        }
    }

    pub fn is_done(&self) -> bool {
        self.duration_ms <= 0.0 || self.elapsed_ms >= self.duration_ms
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eases_from_current_value() {
        let mut anim = EffectsAnim::default();
        anim.start(
            SceneEffects {
                blur: 12.0,
                dim: 0.5,
                ..Default::default()
            },
            1000,
            Easing::Linear,
            false,
        );
        anim.tick(500.0);
        assert!((anim.current().blur - 6.0).abs() < 1e-6);
        assert!((anim.current().dim - 0.25).abs() < 1e-6);
        anim.tick(500.0);
        assert!((anim.current().blur - 12.0).abs() < 1e-6);
        assert!(anim.is_done());
    }

    #[test]
    fn instant_skips_animation() {
        let mut anim = EffectsAnim::default();
        anim.start(
            SceneEffects {
                blur: 8.0,
                ..Default::default()
            },
            1000,
            Easing::EaseInOut,
            true,
        );
        assert_eq!(anim.current().blur, 8.0);
        assert!(anim.is_done());
    }

    #[test]
    fn instant_decision_covers_all_sources() {
        assert!(!instant_for(false, false, false, false));
        assert!(instant_for(true, false, false, false));
        assert!(instant_for(false, true, false, false));
        assert!(instant_for(false, false, true, false));
        assert!(instant_for(false, false, false, true));
    }

    #[test]
    fn jump_scene_effect_midpoint_is_intermediate() {
        let mut anim = EffectsAnim::default();
        // SceneChange resets to default before the new scene's events run.
        anim.snap(&SceneEffects::default());
        anim.start(
            SceneEffects {
                blur: 12.0,
                dim: 0.5,
                ..Default::default()
            },
            2000,
            Easing::Linear,
            false,
        );
        anim.tick(1000.0);
        assert!((anim.current().blur - 6.0).abs() < 1e-6);
        assert!((anim.current().dim - 0.25).abs() < 1e-6);
    }

    #[test]
    fn tint_and_reduced_motion() {
        let mut anim = EffectsAnim::default();
        anim.start(
            SceneEffects {
                tint: Some("#ff0000".into()),
                tint_strength: 1.0,
                desaturate: 1.0,
                ..Default::default()
            },
            500,
            Easing::Linear,
            false,
        );
        anim.tick(250.0);
        assert_eq!(anim.current().tint.as_deref(), Some("#ff0000"));
        assert!((anim.current().desaturate - 0.5).abs() < 1e-6);
    }
}
