//! Pure hotspots/investigation helpers: screen geometry through the shared
//! camera mapping, hit testing, keyboard focus, hint timers and progress text.
//! The runtime feeds inputs and draws the returned rects; timing is fake-clock
//! testable.

use vn_core::model::HotspotArea;
use vn_core::story::{CameraState, HotspotKey};

use crate::camera::clamp_to_view;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && x <= self.x + self.w && y >= self.y && y <= self.y + self.h
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum ScreenShape {
    Rect(Rect),
    Polygon(Vec<(f64, f64)>),
}

impl ScreenShape {
    pub fn contains(&self, x: f64, y: f64) -> bool {
        match self {
            ScreenShape::Rect(r) => r.contains(x, y),
            ScreenShape::Polygon(points) => point_in_polygon(points, x, y),
        }
    }
}

pub fn point_in_polygon(points: &[(f64, f64)], x: f64, y: f64) -> bool {
    if points.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = points.len() - 1;
    for i in 0..points.len() {
        let (xi, yi) = points[i];
        let (xj, yj) = points[j];
        let crosses =
            (yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi + f64::EPSILON) + xi;
        if crosses {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Cover-scaled world size of a background image inside the screen.
pub fn cover_world(tex_w: f64, tex_h: f64, sw: f64, sh: f64) -> (f64, f64) {
    if tex_w <= 0.0 || tex_h <= 0.0 || sw <= 0.0 || sh <= 0.0 {
        return (sw.max(0.0), sh.max(0.0));
    }
    let scale = (sw / tex_w).max(sh / tex_h);
    (tex_w * scale, tex_h * scale)
}

/// Normalized image point (0..1 of the cover-scaled world) -> screen pixels,
/// using the same clamped camera mapping as the background renderer.
pub fn world_to_screen(
    nx: f64,
    ny: f64,
    camera: CameraState,
    tex_w: f64,
    tex_h: f64,
    sw: f64,
    sh: f64,
) -> (f64, f64) {
    let cam = clamp_to_view(camera, tex_w, tex_h, sw, sh);
    let (world_w, world_h) = cover_world(tex_w, tex_h, sw, sh);
    let focus_x = cam.x * world_w;
    let focus_y = cam.y * world_h;
    (
        sw * 0.5 + (nx * world_w - focus_x) * cam.zoom,
        sh * 0.5 + (ny * world_h - focus_y) * cam.zoom,
    )
}

pub fn area_to_screen(
    area: &HotspotArea,
    camera: CameraState,
    tex_w: f64,
    tex_h: f64,
    sw: f64,
    sh: f64,
) -> ScreenShape {
    match area {
        HotspotArea::Rect { x, y, w, h } => {
            let (x0, y0) = world_to_screen(*x, *y, camera, tex_w, tex_h, sw, sh);
            let (x1, y1) = world_to_screen(x + w, y + h, camera, tex_w, tex_h, sw, sh);
            ScreenShape::Rect(Rect {
                x: x0.min(x1),
                y: y0.min(y1),
                w: (x1 - x0).abs(),
                h: (y1 - y0).abs(),
            })
        }
        HotspotArea::Polygon { points } => ScreenShape::Polygon(
            points
                .iter()
                .map(|p| world_to_screen(p.x, p.y, camera, tex_w, tex_h, sw, sh))
                .collect(),
        ),
    }
}

/// Screen rect of a moving sprite/insert target (the rect already drawn this
/// frame); hotspot hit testing follows it.
pub fn target_rect_to_screen(target: Rect) -> Rect {
    target
}

/// Topmost hotspot under a point (last in display order wins).
pub fn pick<'a>(
    shapes: &'a [(String, ScreenShape)],
    targets: &'a [(String, Rect)],
    x: f64,
    y: f64,
) -> Option<&'a str> {
    for (id, rect) in targets.iter().rev() {
        if rect.contains(x, y) {
            return Some(id.as_str());
        }
    }
    for (id, shape) in shapes.iter().rev() {
        if shape.contains(x, y) {
            return Some(id.as_str());
        }
    }
    None
}

/// Cycle keyboard focus through visible hotspots (Tab / Shift+Tab, arrows).
pub fn cycle_focus(current: Option<usize>, len: usize, delta: i32) -> Option<usize> {
    if len == 0 {
        return None;
    }
    let len_i = len as i32;
    Some(match current {
        None if delta >= 0 => 0,
        None => (len_i - 1) as usize,
        Some(i) => (i as i32 + delta).rem_euclid(len_i) as usize,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ViewDirection {
    Prev,
    Next,
}

/// Which view to switch to for Left/Right (cycled among the step's views).
pub fn cycle_view(current: usize, view_count: usize, dir: ViewDirection) -> Option<usize> {
    if view_count <= 1 {
        return None;
    }
    let n = view_count as i32;
    let next = match dir {
        ViewDirection::Prev => current as i32 - 1,
        ViewDirection::Next => current as i32 + 1,
    };
    Some(next.rem_euclid(n) as usize)
}

/// Hint button state: active highlight for `hint_seconds`, then cooldown;
/// timers advance in game time only (menus simply don't call `tick`).
#[derive(Clone, Debug, Default)]
pub struct HintTimer {
    target: Option<HotspotKey>,
    remaining: f64,
    cooldown: f64,
}

impl HintTimer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn target(&self) -> Option<&HotspotKey> {
        self.target.as_ref()
    }

    pub fn active(&self) -> bool {
        self.target.is_some() && self.remaining > 0.0
    }

    pub fn cooling_down(&self) -> bool {
        self.cooldown > 0.0
    }

    pub fn can_trigger(&self) -> bool {
        !self.active() && !self.cooling_down()
    }

    /// Start a hint for `target`; returns false during active/cooldown.
    pub fn trigger(&mut self, target: HotspotKey, seconds: f64, cooldown: f64) -> bool {
        if !self.can_trigger() {
            return false;
        }
        self.target = Some(target);
        self.remaining = seconds.max(0.0);
        self.cooldown = cooldown.max(0.0);
        true
    }

    pub fn tick(&mut self, dt: f64) {
        let dt = dt.max(0.0);
        if self.remaining > 0.0 {
            self.remaining = (self.remaining - dt).max(0.0);
            if self.remaining <= 0.0 {
                self.target = None;
            }
        } else if self.cooldown > 0.0 {
            self.cooldown = (self.cooldown - dt).max(0.0);
        }
    }

    pub fn reset(&mut self) {
        self.target = None;
        self.remaining = 0.0;
        self.cooldown = 0.0;
    }
}

/// True when the hotspots screen owns input/drawing: a pending hotspots step
/// without an active inline examine (examine lines are normal dialogue).
pub fn hotspots_active(story: &vn_core::Story<'_>) -> bool {
    story.current_hotspots().is_some() && story.state().examine.is_none()
}

/// Touch tap state machine: spec §4.2/§9.8 — a tap directly activates the
/// topmost hotspot (no hover/tooltip stage); an empty tap changes nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TapOutcome {
    Activate(usize),
    None,
}

#[derive(Clone, Debug, Default)]
pub struct TapMachine;

impl TapMachine {
    pub fn new() -> Self {
        Self
    }

    pub fn reset(&mut self) {}

    pub fn tap(&mut self, hit: Option<usize>) -> TapOutcome {
        match hit {
            Some(i) => TapOutcome::Activate(i),
            None => TapOutcome::None,
        }
    }
}

/// Camera action after an inline examine ends (pure decision for tests).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExamineCameraAction {
    Snap,
    Slide,
}

pub fn examine_camera_action(ret: vn_core::theme::ExamineCameraReturn) -> ExamineCameraAction {
    match ret {
        vn_core::theme::ExamineCameraReturn::None => ExamineCameraAction::Snap,
        vn_core::theme::ExamineCameraReturn::Slide => ExamineCameraAction::Slide,
    }
}

/// All-required progress label (`{done}`/`{total}`), shown only by callers for
/// `all_required` steps.
pub fn progress_text(format: &str, done: usize, total: usize) -> String {
    format
        .replace("{done}", &done.to_string())
        .replace("{total}", &total.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// #4nnjevcw: the editor stores a zone drawn under a camera on the
    /// picture (`cameraFrame.frameToBackground`); the same vectors, read by
    /// the editor's vitest too, must come back to the drawn frame here.
    #[test]
    fn shared_zone_camera_vectors_land_where_the_editor_drew_them() {
        let doc: serde_json::Value = serde_json::from_str(include_str!(
            "../../vn-editor/ui/src/visual/zone-camera-vectors.json"
        ))
        .unwrap();
        let cases = doc["cases"].as_array().unwrap();
        assert!(cases.len() >= 2);
        let num = |v: &serde_json::Value, key: &str| v[key].as_f64().unwrap();
        for case in cases {
            let (sw, sh) = (num(&case["frame"], "width"), num(&case["frame"], "height"));
            let (tw, th) = (
                num(&case["background"], "width"),
                num(&case["background"], "height"),
            );
            let camera = CameraState {
                zoom: num(&case["camera"], "zoom"),
                x: num(&case["camera"], "x"),
                y: num(&case["camera"], "y"),
            };
            let stored = &case["picture_rect"];
            let area = HotspotArea::Rect {
                x: num(stored, "x"),
                y: num(stored, "y"),
                w: num(stored, "w"),
                h: num(stored, "h"),
            };
            let drawn = &case["frame_rect"];
            match area_to_screen(&area, camera, tw, th, sw, sh) {
                ScreenShape::Rect(r) => {
                    let name = case["name"].as_str().unwrap();
                    assert!((r.x / sw - num(drawn, "x")).abs() < 1e-5, "{name} x");
                    assert!((r.y / sh - num(drawn, "y")).abs() < 1e-5, "{name} y");
                    assert!((r.w / sw - num(drawn, "w")).abs() < 1e-5, "{name} w");
                    assert!((r.h / sh - num(drawn, "h")).abs() < 1e-5, "{name} h");
                }
                other => panic!("rect expected, got {other:?}"),
            }
            let points = case["picture_points"].as_array().unwrap();
            let polygon = HotspotArea::Polygon {
                points: points
                    .iter()
                    .map(|p| vn_core::model::FractionPoint {
                        x: num(p, "x"),
                        y: num(p, "y"),
                    })
                    .collect(),
            };
            let ScreenShape::Polygon(shown) = area_to_screen(&polygon, camera, tw, th, sw, sh)
            else {
                panic!("polygon expected");
            };
            for (point, drawn) in shown.iter().zip(case["frame_points"].as_array().unwrap()) {
                assert!((point.0 / sw - num(drawn, "x")).abs() < 1e-5);
                assert!((point.1 / sh - num(drawn, "y")).abs() < 1e-5);
            }
        }
    }

    fn area_rect() -> HotspotArea {
        HotspotArea::Rect {
            x: 0.25,
            y: 0.25,
            w: 0.5,
            h: 0.5,
        }
    }

    #[test]
    fn geometry_matches_camera_zoom_pan_and_aspects() {
        let cam = CameraState::default();
        // 16:9 background in 16:9 screen: identity mapping.
        assert_eq!(
            world_to_screen(0.0, 0.0, cam, 1600.0, 900.0, 1600.0, 900.0),
            (0.0, 0.0)
        );
        assert_eq!(
            world_to_screen(1.0, 1.0, cam, 1600.0, 900.0, 1600.0, 900.0),
            (1600.0, 900.0)
        );

        // Cover/aspect: 4:3 background in 16:9 screen is cropped horizontally.
        let (wx, wy) = cover_world(1200.0, 900.0, 1600.0, 900.0);
        assert!((wx - 1600.0).abs() < 1e-9 && (wy - 1200.0).abs() < 1e-9);
        // 21:9 background in 16:9 screen is cropped vertically.
        let (wx, wy) = cover_world(2520.0, 1080.0, 1600.0, 900.0);
        assert!((wx - 2100.0).abs() < 1e-9 && (wy - 900.0).abs() < 1e-9);

        // Zoom 2 around default centre maps the centre to centre and halves rect.
        let zoom = CameraState {
            zoom: 2.0,
            x: 0.5,
            y: 0.5,
        };
        let shape = area_to_screen(&area_rect(), zoom, 1600.0, 900.0, 1600.0, 900.0);
        let ScreenShape::Rect(r) = shape else {
            panic!()
        };
        assert!((r.x - 0.0).abs() < 1e-6);
        assert!((r.w - 1600.0).abs() < 1e-6);
        assert!((r.y - 0.0).abs() < 1e-6);
        assert!((r.h - 900.0).abs() < 1e-6);
        assert!(r.contains(800.0, 450.0));
        assert!(!r.contains(-1.0, -1.0));

        // Pan clamps to view: wide background at zoom 2 shifts the rect.
        let panned = CameraState {
            zoom: 2.0,
            x: 0.9,
            y: 0.5,
        };
        let shape = area_to_screen(&area_rect(), panned, 2520.0, 1080.0, 1600.0, 900.0);
        let ScreenShape::Rect(a) = shape else {
            panic!()
        };
        let shape = area_to_screen(
            &area_rect(),
            CameraState {
                zoom: 2.0,
                x: 0.5,
                y: 0.5,
            },
            2520.0,
            1080.0,
            1600.0,
            900.0,
        );
        let ScreenShape::Rect(b) = shape else {
            panic!()
        };
        assert!(a.x < b.x, "pan right moves the world left on screen");
    }

    #[test]
    fn polygon_hit_testing_and_moving_targets() {
        let poly = HotspotArea::Polygon {
            points: vec![
                vn_core::model::FractionPoint { x: 0.0, y: 0.0 },
                vn_core::model::FractionPoint { x: 1.0, y: 0.0 },
                vn_core::model::FractionPoint { x: 0.0, y: 1.0 },
            ],
        };
        let shape = area_to_screen(&poly, CameraState::default(), 100.0, 100.0, 100.0, 100.0);
        assert!(shape.contains(10.0, 10.0));
        assert!(!shape.contains(90.0, 90.0));

        let shapes = vec![("area".to_string(), shape)];
        let targets = vec![(
            "sprite".to_string(),
            target_rect_to_screen(Rect {
                x: 50.0,
                y: 50.0,
                w: 40.0,
                h: 40.0,
            }),
        )];
        // The moving target wins where it overlaps; moving it changes the hit.
        assert_eq!(pick(&shapes, &targets, 60.0, 60.0), Some("sprite"));
        assert_eq!(pick(&shapes, &targets, 10.0, 10.0), Some("area"));
        assert_eq!(pick(&shapes, &targets, 95.0, 95.0), None);
        let moved = vec![(
            "sprite".to_string(),
            target_rect_to_screen(Rect {
                x: 0.0,
                y: 0.0,
                w: 20.0,
                h: 20.0,
            }),
        )];
        assert_eq!(pick(&shapes, &moved, 60.0, 60.0), None);
    }

    #[test]
    fn keyboard_focus_and_views_cycle() {
        assert_eq!(cycle_focus(None, 0, 1), None);
        assert_eq!(cycle_focus(None, 3, 1), Some(0));
        assert_eq!(cycle_focus(None, 3, -1), Some(2));
        assert_eq!(cycle_focus(Some(2), 3, 1), Some(0));
        assert_eq!(cycle_focus(Some(0), 3, -1), Some(2));
        assert_eq!(cycle_view(0, 1, ViewDirection::Next), None);
        assert_eq!(cycle_view(0, 3, ViewDirection::Next), Some(1));
        assert_eq!(cycle_view(0, 3, ViewDirection::Prev), Some(2));
        assert_eq!(cycle_view(2, 3, ViewDirection::Next), Some(0));
    }

    #[test]
    fn hint_timer_lasts_seconds_then_cooldown_and_pauses_without_ticks() {
        let key = HotspotKey {
            scene: "s".into(),
            step_id: "h".into(),
            view_id: None,
            hotspot_id: "a".into(),
        };
        let mut timer = HintTimer::new();
        assert!(timer.can_trigger());
        assert!(timer.trigger(key.clone(), 3.0, 2.0));
        assert!(timer.active());
        assert!(!timer.can_trigger());
        // Menu open: no tick -> active highlight stays.
        assert!(timer.active());
        timer.tick(1.0);
        assert!(timer.active(), "2s left");
        timer.tick(2.0);
        assert!(!timer.active());
        assert!(timer.cooling_down());
        assert!(
            !timer.trigger(key.clone(), 3.0, 2.0),
            "cooldown blocks hint"
        );
        timer.tick(1.5);
        assert!(timer.cooling_down());
        timer.tick(0.5);
        assert!(timer.can_trigger());
        assert!(timer.trigger(key, 3.0, 0.0));
    }

    #[test]
    fn progress_label_formats_counts() {
        assert_eq!(progress_text("{done}/{total}", 2, 5), "2/5");
        assert_eq!(
            progress_text("Found {done} of {total}", 0, 3),
            "Found 0 of 3"
        );
    }

    #[test]
    fn examine_camera_return_maps_theme_to_snap_or_slide() {
        use vn_core::theme::ExamineCameraReturn;
        assert_eq!(
            examine_camera_action(ExamineCameraReturn::None),
            ExamineCameraAction::Snap
        );
        assert_eq!(
            examine_camera_action(ExamineCameraReturn::Slide),
            ExamineCameraAction::Slide
        );
    }

    #[test]
    fn touch_tap_activates_topmost_hotspot_directly() {
        let mut t = TapMachine::new();
        assert_eq!(t.tap(None), TapOutcome::None, "empty tap changes nothing");
        assert_eq!(t.tap(Some(1)), TapOutcome::Activate(1));
        assert_eq!(t.tap(Some(2)), TapOutcome::Activate(2));
        t.reset();
        assert_eq!(t.tap(Some(0)), TapOutcome::Activate(0));
    }
}
