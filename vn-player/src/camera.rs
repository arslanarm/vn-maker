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
#[allow(dead_code)]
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

/// Exact aspect-dependent clamp: keep the visible window inside the
/// cover-scaled background image. `focus` is in image coordinates 0..1.
/// Without a background pass `tex_w = sw`, `tex_h = sh` (world = frame).
pub fn clamp_to_view(camera: CameraState, tex_w: f64, tex_h: f64, sw: f64, sh: f64) -> CameraState {
    if tex_w <= 0.0 || tex_h <= 0.0 || sw <= 0.0 || sh <= 0.0 {
        return camera;
    }
    let zoom = camera.zoom.max(1.0);
    let world_w = tex_w * (sw / tex_w).max(sh / tex_h);
    let world_h = tex_h * (sw / tex_w).max(sh / tex_h);
    let half_x = (0.5 * sw / (world_w * zoom)).clamp(0.0, 0.5);
    let half_y = (0.5 * sh / (world_h * zoom)).clamp(0.0, 0.5);
    CameraState {
        zoom,
        x: camera.x.clamp(half_x, 1.0 - half_x),
        y: camera.y.clamp(half_y, 1.0 - half_y),
    }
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
    fn clamp_to_view_depends_on_aspect() {
        let cam = CameraState {
            zoom: 2.0,
            x: 0.0,
            y: 0.0,
        };
        // Background same aspect as the screen: half = 0.5/zoom.
        let same = clamp_to_view(cam, 1000.0, 500.0, 1000.0, 500.0);
        assert!((same.x - 0.25).abs() < 1e-9);
        assert!((same.y - 0.25).abs() < 1e-9);
        // Wider background (2000x500 in 1000x500 screen): world 2000x500,
        // half_x = 0.5*1000/(2000*2)=0.125, half_y=0.25.
        let wide = clamp_to_view(cam, 2000.0, 500.0, 1000.0, 500.0);
        assert!((wide.x - 0.125).abs() < 1e-9);
        assert!((wide.y - 0.25).abs() < 1e-9);
        // Taller background (500x1000): cover scale 2 -> world 1000x2000,
        // half_x = 0.25, half_y = 0.5*500/(2000*2) = 0.0625.
        let tall = clamp_to_view(cam, 500.0, 1000.0, 1000.0, 500.0);
        assert!((tall.x - 0.25).abs() < 1e-9);
        assert!((tall.y - 0.0625).abs() < 1e-9);
        // No background on a different window aspect: world == frame
        // (1280x720, tex_w/h passed as the frame size).
        let bare = clamp_to_view(cam, 1280.0, 720.0, 1280.0, 720.0);
        assert!((bare.x - 0.25).abs() < 1e-9);
        assert!((bare.y - 0.25).abs() < 1e-9);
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
