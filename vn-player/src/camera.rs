//! Pure camera easing/shake maths (no macroquad), unit-tested.

use vn_core::model::Easing;
use vn_core::story::CameraState;

pub fn ease(easing: Easing, t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    match easing {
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

pub fn interpolate(from: CameraState, to: CameraState, t: f64) -> CameraState {
    let u = t.clamp(0.0, 1.0);
    CameraState {
        zoom: from.zoom + (to.zoom - from.zoom) * u,
        x: from.x + (to.x - from.x) * u,
        y: from.y + (to.y - from.y) * u,
    }
}

/// Shake offset in normalised screen units (fraction of width/height).
/// Deterministic damped sine, so it is testable and identical on all platforms.
pub fn shake_offset(strength: f64, elapsed: f64, duration: f64) -> (f64, f64) {
    if strength <= 0.0 || duration <= 0.0 || elapsed < 0.0 || elapsed >= duration {
        return (0.0, 0.0);
    }
    let decay = 1.0 - elapsed / duration;
    let phase = elapsed * std::f64::consts::TAU * 14.0;
    let amplitude = strength.clamp(0.0, 1.0) * 0.035 * decay;
    (
        phase.sin() * amplitude,
        (phase * 1.3 + 0.7).sin() * amplitude,
    )
}

/// Screen position of a world point for a zoom/focus camera (`sw`/`sh` sized).
pub fn world_to_screen(
    world_x: f64,
    world_y: f64,
    camera: CameraState,
    sw: f64,
    sh: f64,
) -> (f64, f64) {
    let fx = camera.x * sw;
    let fy = camera.y * sh;
    (
        sw * 0.5 + (world_x - fx) * camera.zoom,
        sh * 0.5 + (world_y - fy) * camera.zoom,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn easing_endpoints_and_midpoint() {
        for easing in [
            Easing::Linear,
            Easing::EaseIn,
            Easing::EaseOut,
            Easing::EaseInOut,
        ] {
            assert!((ease(easing, 0.0) - 0.0).abs() < 1e-9);
            assert!((ease(easing, 1.0) - 1.0).abs() < 1e-9);
            assert!((0.0..=1.0).contains(&ease(easing, 0.5)));
        }
        assert!((ease(Easing::EaseInOut, 0.5) - 0.5).abs() < 1e-9);
        assert!((ease(Easing::EaseIn, 0.5) - 0.25).abs() < 1e-9);
    }

    #[test]
    fn interpolation_and_view_mapping() {
        let from = CameraState::default();
        let to = CameraState {
            zoom: 2.0,
            x: 0.25,
            y: 0.75,
        };
        let mid = interpolate(from, to, 0.5);
        assert!((mid.zoom - 1.5).abs() < 1e-9);
        assert!((mid.x - 0.375).abs() < 1e-9);
        // Default camera maps world top-left to screen top-left.
        let (x, y) = world_to_screen(0.0, 0.0, from, 1000.0, 500.0);
        assert!((x - 0.0).abs() < 1e-9);
        assert!((y - 0.0).abs() < 1e-9);
        // Zoom 2 around the centre doubles the offset of the world origin.
        let zoomed = CameraState { zoom: 2.0, ..from };
        let (x, y) = world_to_screen(0.0, 0.0, zoomed, 1000.0, 500.0);
        assert!((x + 500.0).abs() < 1e-9);
        assert!((y + 250.0).abs() < 1e-9);
    }

    #[test]
    fn shake_decays_and_ends() {
        assert_eq!(shake_offset(1.0, 0.0, 0.5).0, 0.0);
        let start = shake_offset(1.0, 0.05, 0.5);
        let late = shake_offset(1.0, 0.45, 0.5);
        assert!(
            (start.0 * start.0 + start.1 * start.1).sqrt()
                > (late.0 * late.0 + late.1 * late.1).sqrt()
        );
        assert_eq!(shake_offset(1.0, 0.5, 0.5), (0.0, 0.0));
    }
}
