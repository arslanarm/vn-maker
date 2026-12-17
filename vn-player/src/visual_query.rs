//! Pure visual-query geometry shared by native tests and the preview-only wasm
//! bridge. Every rectangle here comes from the same geometry helpers used by
//! drawing and hit-testing; the editor never re-implements layout.

use std::sync::atomic::{AtomicU64, Ordering};

use crate::layout::{
    dialogue_name_geometry, dialogue_name_max_text_w, fit_dialogue_name, placed_rect, Area,
    NameMetrics, UiLayout,
};
use crate::preview_states::{PreviewFrame, PreviewGameState};
use vn_core::screens::Screens;
use vn_core::theme::Theme;
use vn_core::Project;

static TEXT_HIDDEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Whether the editor asked the preview player to hide its own dialogue text
/// (spike for text editing over the stage; preview-only).
pub fn text_hidden() -> bool {
    TEXT_HIDDEN.load(std::sync::atomic::Ordering::Relaxed)
}

/// Reset the preview-only text-hide flag (tests / preview reload).
pub fn set_text_hidden(hidden: bool) {
    TEXT_HIDDEN.store(hidden, std::sync::atomic::Ordering::Relaxed);
}

/// Reset the hide-text flag for a fresh preview load.
pub fn reset_text_hidden() {
    set_text_hidden(false);
}

/// Validate that a live theme patch only touches allow-listed stage fields.
/// R2 typed patch scope: dialogue box, quick-bar/overlay positioning and the
/// other positioning elements; unknown paths are rejected before any mutation.
pub fn validate_live_theme_patch(patch: &serde_json::Value) -> Result<(), String> {
    fn paths(value: &serde_json::Value, prefix: &str, out: &mut Vec<String>) -> Result<(), String> {
        let Some(object) = value.as_object() else {
            return Err(format!("live patch `{prefix}` must be an object"));
        };
        for (key, child) in object {
            let next = if prefix.is_empty() {
                key.clone()
            } else {
                format!("{prefix}.{key}")
            };
            if child.is_object() {
                paths(child, &next, out)?;
            } else if child.is_array() {
                return Err(format!("live patch `{next}` must not be an array"));
            } else {
                out.push(next);
            }
        }
        Ok(())
    }
    let mut leaves = Vec::new();
    paths(patch, "", &mut leaves)?;
    if leaves.is_empty() {
        return Err("live patch is empty".into());
    }
    for leaf in &leaves {
        let positioning = |path: &str| leaf == path || leaf.starts_with(&format!("{path}."));
        let allowed = leaf.starts_with("dialogue.box.")
            || positioning("quick_bar.positioning")
            || leaf == "quick_bar.mode"
            || positioning("toasts.positioning")
            || positioning("title.logo_positioning")
            || positioning("title.title_positioning")
            || positioning("title.subtitle_positioning")
            || positioning("save_slots.grid_positioning")
            || leaf == "menus.chrome.side_tab.side";
        if !allowed {
            return Err(format!("live patch field `{leaf}` is not supported"));
        }
    }
    Ok(())
}

/// Validate + merge a preview-only JSON theme patch into `theme` and parse the
/// result. On any error the caller's theme stays untouched.
pub fn merge_theme_patch(theme: &Theme, patch: &serde_json::Value) -> Result<Theme, String> {
    let mut value = serde_json::to_value(theme).map_err(|error| error.to_string())?;
    fn merge(target: &mut serde_json::Value, patch: &serde_json::Value) {
        match (target, patch) {
            (serde_json::Value::Object(target), serde_json::Value::Object(patch)) => {
                for (key, value) in patch {
                    if value.is_null() {
                        target.remove(key);
                    } else {
                        merge(
                            target.entry(key.clone()).or_insert(serde_json::Value::Null),
                            value,
                        );
                    }
                }
            }
            (target, patch) => *target = patch.clone(),
        }
    }
    merge(&mut value, patch);
    Theme::from_json(&value.to_string()).map_err(|error| error.to_string())
}

/// One validated preview-only scene sprite patch (v8 x/y/scale).
#[derive(Clone, Debug, PartialEq)]
pub struct SceneSpritePatch {
    pub character: String,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub scale: Option<f64>,
}

/// Validate a typed scene patch `{sprites: {<id>: {x?, y?, scale?}}}` against
/// the currently shown sprites. Invalid fields/characters reject the whole
/// patch without touching state.
pub fn validate_live_scene_patch(
    visual: &vn_core::story::VisualState,
    patch: &serde_json::Value,
) -> Result<Vec<SceneSpritePatch>, String> {
    let root = patch.as_object().ok_or("scene patch must be an object")?;
    if root.keys().any(|key| key != "sprites") {
        return Err("scene patch only supports `sprites`".into());
    }
    let Some(sprites) = root.get("sprites") else {
        return Err("scene patch is empty".into());
    };
    let sprites = sprites
        .as_object()
        .ok_or("scene patch `sprites` must be an object")?;
    if sprites.is_empty() {
        return Err("scene patch is empty".into());
    }
    let mut out = Vec::new();
    for (character, raw) in sprites {
        let entry = raw
            .as_object()
            .ok_or_else(|| format!("sprite `{character}` patch must be an object"))?;
        if entry
            .keys()
            .any(|key| !matches!(key.as_str(), "x" | "y" | "scale"))
        {
            return Err(format!("sprite `{character}` patch has an unknown field"));
        }
        if visual.sprite(character).is_none() {
            return Err(format!("sprite `{character}` is not shown"));
        }
        let number = |key: &str, min: f64, max: f64| -> Result<Option<f64>, String> {
            match entry.get(key) {
                None => Ok(None),
                Some(value) => {
                    let n = value
                        .as_f64()
                        .ok_or_else(|| format!("sprite `{character}` `{key}` must be a number"))?;
                    if !n.is_finite() || !(min..=max).contains(&n) {
                        return Err(format!("sprite `{character}` `{key}` is out of range"));
                    }
                    Ok(Some(n))
                }
            }
        };
        let parsed = SceneSpritePatch {
            character: character.clone(),
            x: number("x", 0.0, 1.0)?,
            y: number("y", 0.0, 1.0)?,
            scale: number("scale", 0.1, 4.0)?,
        };
        if parsed.x.is_none() && parsed.y.is_none() && parsed.scale.is_none() {
            return Err(format!("sprite `{character}` patch is empty"));
        }
        out.push(parsed);
    }
    Ok(out)
}

/// Apply already-validated scene sprite patches to the live visual state.
pub fn apply_live_scene_patch(
    visual: &mut vn_core::story::VisualState,
    patches: &[SceneSpritePatch],
) {
    for patch in patches {
        if patch.x.is_some() || patch.y.is_some() {
            let (current_x, current_y) = visual
                .sprite(&patch.character)
                .map(|sprite| sprite.position.point())
                .unwrap_or((0.5, 0.5));
            let position = vn_core::model::Position::Point {
                x: patch.x.unwrap_or(current_x),
                y: patch.y.unwrap_or(current_y),
            };
            visual.set_sprite_position(&patch.character, position);
        }
        if let Some(scale) = patch.scale {
            visual.set_sprite_scale(&patch.character, scale);
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VisualOp {
    Layout,
    Rects,
    ElementAt,
}

#[derive(Clone, Debug, PartialEq)]
pub struct VisualElementRect {
    pub id: String,
    pub kind: String,
    pub screen: String,
    pub state: String,
    pub rect: Area,
    /// Opaque-pixel bounding box of a sprite in screen coordinates (only for
    /// `game.sprite.<character>` elements).
    pub visible_rect: Option<Area>,
    pub shape: Option<&'static str>,
    pub points: Option<Vec<(f32, f32)>>,
    pub z: usize,
    pub interactive: bool,
    pub disabled: bool,
    pub source: &'static str,
    pub move_kind: &'static str,
    pub resize_kind: &'static str,
    pub child_of: Option<String>,
    pub scene_id: Option<String>,
    pub step_id: Option<String>,
    pub field: Option<&'static str>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct VisualSnapshot {
    pub screen: String,
    pub state: String,
    pub layout: UiLayout,
    pub elements: Vec<VisualElementRect>,
    pub at: Option<VisualElementRect>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ToastGeometry {
    pub rect: Area,
    pub icon: Option<Area>,
    pub text: Area,
}

/// Dialogue text block rectangle (below the optional name line).
pub fn dialogue_text_area(
    theme: &Theme,
    layout: &UiLayout,
    inner_x: f32,
    inner_y: f32,
    inner_w: f32,
    inner_h: f32,
    speaker: bool,
) -> Area {
    let geometry = crate::layout::DialogueGeometry::new(theme, layout, speaker);
    let top = inner_y
        + if speaker {
            geometry.name_line_height
        } else {
            0.0
        };
    Area {
        x: inner_x,
        y: top,
        w: inner_w,
        h: (inner_y + inner_h - top).max(1.0),
    }
}

/// Box-mode continue indicator rectangle.
pub fn dialogue_continue_area(theme: &Theme, layout: &UiLayout, box_rect: Area) -> Area {
    let size = layout.w(theme.dialogue.continue_indicator.size);
    let x = box_rect.x + box_rect.w - size - layout.w(14.0);
    let y = box_rect.y + box_rect.h
        - layout.h(crate::layout::QUICK_MENU_HEIGHT as f64)
        - layout.h(12.0);
    Area {
        x,
        y,
        w: size,
        h: size,
    }
}

/// Title logo rectangle (same proportions as `draw_title`).
pub fn title_logo_area(theme: &Theme, layout: &UiLayout, dims: (f32, f32)) -> Option<Area> {
    theme.title.logo.as_ref()?;
    let (tw, th) = dims;
    if tw <= 0.0 || th <= 0.0 {
        return None;
    }
    let area = layout.area;
    let max_h = area.h * 0.28;
    let scale = (max_h / th).min((area.w * 0.7) / tw);
    let w = tw * scale;
    let h = th * scale;
    if let Some(positioning) = &theme.title.logo_positioning {
        return Some(placed_rect(layout, positioning, w, h));
    }
    Some(Area {
        x: area.x + (area.w - w) * 0.5,
        y: area.y + area.h * 0.06,
        w,
        h,
    })
}

/// Title text rectangle used when no logo is drawn.
pub fn title_text_area(
    theme: &Theme,
    project_title: &str,
    layout: &UiLayout,
    text_w: f32,
    font_size: f32,
) -> Area {
    let w = text_w.max(1.0);
    let h = font_size.max(1.0);
    if let Some(positioning) = &theme.title.title_positioning {
        return placed_rect(layout, positioning, w, h);
    }
    let area = layout.area;
    let _ = project_title;
    Area {
        x: area.x + (area.w - w) * 0.5,
        y: area.y + area.h * 0.2 - font_size,
        w,
        h,
    }
}

/// Subtitle rectangle below the logo (or title when no logo is configured).
pub fn title_subtitle_area(
    theme: &Theme,
    layout: &UiLayout,
    logo_bottom: Option<f32>,
    text_w: f32,
    font_size: f32,
) -> Area {
    let w = text_w.max(1.0);
    let h = font_size.max(1.0);
    if let Some(positioning) = &theme.title.subtitle_positioning {
        return placed_rect(layout, positioning, w, h);
    }
    let area = layout.area;
    let baseline = if let Some(bottom) = logo_bottom {
        bottom
            + area.h
                * (if theme.title.logo_reflection.enabled {
                    0.055
                } else {
                    0.06
                })
    } else {
        area.y + area.h * 0.25
    };
    Area {
        x: area.x + (area.w - w) * 0.5,
        y: baseline - font_size,
        w,
        h,
    }
}

/// Version label rectangle (only when `title.version_label.show`).
pub fn title_version_area(
    theme: &Theme,
    layout: &UiLayout,
    text_w: f32,
    font_size: f32,
) -> Option<Area> {
    if !theme.title.version_label.show {
        return None;
    }
    let label = &theme.title.version_label;
    let area = layout.area;
    let anchor_x = area.x + area.w * label.position.x as f32;
    let x = match label.align {
        vn_core::theme::Align::Left => anchor_x,
        vn_core::theme::Align::Center => anchor_x - text_w * 0.5,
        vn_core::theme::Align::Right => anchor_x - text_w,
    };
    let baseline = area.y + area.h * label.position.y as f32 + font_size;
    Some(Area {
        x,
        y: baseline - font_size,
        w: text_w.max(1.0),
        h: font_size.max(1.0),
    })
}

/// Toast box/icon/text geometry shared by `draw_toast` and the query; delegates
/// to the single layout/theme-unit formula in `layout::toast_layout`.
#[allow(clippy::too_many_arguments)]
pub fn toast_geometry(
    theme: &Theme,
    layout: &UiLayout,
    text_w: f32,
    has_icon: bool,
    reduce_motion: bool,
    remaining: f64,
) -> ToastGeometry {
    let geo =
        crate::layout::toast_layout(theme, layout, text_w, has_icon, reduce_motion, remaining);
    let font_size = geo.font_size as f32;
    ToastGeometry {
        rect: geo.rect,
        icon: geo.icon,
        text: Area {
            x: geo.text_x,
            y: geo.text_baseline - font_size,
            w: text_w.max(1.0),
            h: font_size.max(1.0),
        },
    }
}

fn rect_from_mq(r: macroquad::prelude::Rect) -> Area {
    Area {
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
    }
}

fn union(areas: &[Area]) -> Area {
    if areas.is_empty() {
        return Area {
            x: 0.0,
            y: 0.0,
            w: 0.0,
            h: 0.0,
        };
    }
    let mut x0 = f32::INFINITY;
    let mut y0 = f32::INFINITY;
    let mut x1 = f32::NEG_INFINITY;
    let mut y1 = f32::NEG_INFINITY;
    for a in areas {
        x0 = x0.min(a.x);
        y0 = y0.min(a.y);
        x1 = x1.max(a.x + a.w);
        y1 = y1.max(a.y + a.h);
    }
    Area {
        x: x0,
        y: y0,
        w: (x1 - x0).max(0.0),
        h: (y1 - y0).max(0.0),
    }
}

/// Cache key for the logo dimensions: the bundle entry's content hash when
/// the path exists in the manifest, otherwise `missing:<path>` so a missing
/// entry is still negatively cached without confusing two absent paths.
fn logo_cache_key(path: &str, entry_hash: Option<&str>) -> String {
    match entry_hash {
        Some(hash) => hash.to_string(),
        None => format!("missing:{path}"),
    }
}

#[allow(dead_code)]
/// Resolve and cache the logo's image dimensions by the bundle entry's content
/// hash (not just its path): replacing the image bytes at the same path must
/// refresh the geometry. The loader is called only when the content key changes
/// (or was never resolved), never for a missing logo, and the bridge only
/// reaches this after a request arrives.
fn cached_logo_dims<F, H>(
    logo: Option<&str>,
    entry_hash: H,
    cache: &mut Option<(String, Option<(f32, f32)>)>,
    load: F,
) -> Option<(f32, f32)>
where
    F: FnOnce(&str) -> Option<(f32, f32)>,
    H: FnOnce(&str) -> Option<String>,
{
    let Some(path) = logo else {
        *cache = None;
        return None;
    };
    let key = logo_cache_key(path, entry_hash(path).as_deref());
    if let Some((cached_key, dims)) = cache {
        if cached_key == &key {
            return *dims;
        }
    }
    let dims = load(path);
    *cache = Some((key, dims));
    dims
}

/// Read only an image's header to get its pixel dimensions (PNG/JPEG/WebP/
/// GIF through the player's image dependency; no full decode).
pub fn image_dimensions(bytes: &[u8]) -> Option<(f32, f32)> {
    let reader = image::io::Reader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let (w, h) = reader.into_dimensions().ok()?;
    (w > 0 && h > 0).then_some((w as f32, h as f32))
}

fn label_width(text: &str, size: f32) -> f32 {
    text.chars().count() as f32 * size * 0.58
}

fn push(
    out: &mut Vec<VisualElementRect>,
    id: &str,
    rect: Area,
    theme: &Theme,
    screens: Option<&Screens>,
    screen: &str,
    state: &str,
    child_of: Option<&str>,
) {
    let element = vn_core::visual_elements::visual_element(id, theme, screens);
    let kind = element
        .as_ref()
        .map(|e| e.kind.clone())
        .unwrap_or_else(|| id.split('.').skip(1).collect::<Vec<_>>().join("."));
    let source = if id.starts_with("game.hotspots.shape.")
        || id.starts_with("game.sprite.")
        || id == "game.background"
        || id.starts_with("game.insert.")
        || id == "game.camera"
    {
        "scene"
    } else if element
        .as_ref()
        .is_some_and(|e| !e.screens_paths.is_empty())
    {
        "screens"
    } else {
        "theme"
    };
    let move_kind =
        if source == "theme" && element.as_ref().is_some_and(|e| !e.move_fields.is_empty()) {
            "theme"
        } else {
            "none"
        };
    let resize_kind = if source == "theme"
        && element
            .as_ref()
            .is_some_and(|e| !e.resize_fields.is_empty())
    {
        "theme"
    } else {
        "none"
    };
    let z = out.len();
    out.push(VisualElementRect {
        id: id.to_string(),
        kind,
        screen: screen.to_string(),
        state: state.to_string(),
        rect,
        visible_rect: None,
        shape: None,
        points: None,
        z,
        interactive: true,
        disabled: false,
        source,
        move_kind,
        resize_kind,
        child_of: child_of.map(str::to_string),
        scene_id: None,
        step_id: None,
        field: None,
    });
}

#[allow(dead_code)]
fn push_shape(
    out: &mut Vec<VisualElementRect>,
    id: &str,
    shape: &crate::hotspots::ScreenShape,
    theme: &Theme,
    screens: Option<&Screens>,
    screen: &str,
    state: &str,
) {
    let (rect, shape_name, points) = match shape {
        crate::hotspots::ScreenShape::Rect(r) => (
            Area {
                x: r.x as f32,
                y: r.y as f32,
                w: r.w as f32,
                h: r.h as f32,
            },
            "rect",
            None,
        ),
        crate::hotspots::ScreenShape::Polygon(pts) => {
            let areas: Vec<Area> = pts
                .iter()
                .map(|(x, y)| Area {
                    x: *x as f32,
                    y: *y as f32,
                    w: 0.0,
                    h: 0.0,
                })
                .collect();
            (
                union(&areas),
                "polygon",
                Some(pts.iter().map(|(x, y)| (*x as f32, *y as f32)).collect()),
            )
        }
    };
    push(out, id, rect, theme, screens, screen, state, None);
    if let Some(last) = out.last_mut() {
        last.shape = Some(shape_name);
        last.points = points;
    }
}

fn point_in_rect(area: Area, x: f32, y: f32) -> bool {
    x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h
}

fn contains(element: &VisualElementRect, x: f32, y: f32) -> bool {
    if let Some(points) = &element.points {
        return crate::hotspots::point_in_polygon(
            &points
                .iter()
                .map(|(px, py)| (*px as f64, *py as f64))
                .collect::<Vec<_>>(),
            x as f64,
            y as f64,
        );
    }
    point_in_rect(element.rect, x, y)
}

fn menu_chrome(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    layout: &UiLayout,
    screens: Option<&Screens>,
    screen: &str,
    state: &str,
) {
    let chrome = &theme.menus.chrome;
    for (i, decoration) in chrome.decorations.iter().enumerate() {
        push(
            out,
            &format!("menus.chrome.decoration.{i}"),
            crate::ui_blocks::decoration_rect(layout, decoration),
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
    if let Some(watermark) = chrome.watermark.as_ref() {
        push(
            out,
            "menus.chrome.watermark",
            crate::ui_blocks::watermark_rect(layout, watermark, 1.0),
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
    if let Some(tab) = chrome.side_tab.as_ref() {
        push(
            out,
            "menus.chrome.side_tab",
            crate::ui_blocks::side_tab_rect(layout, tab, layout.h(120.0)),
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
    if let Some(close) = chrome.close_button.as_ref() {
        let width = if close.icon.is_some() {
            layout.w(36.0)
        } else {
            layout.w(80.0)
        };
        push(
            out,
            "menus.chrome.close_button",
            crate::ui_blocks::close_button_rect(layout, close, width),
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
    push(
        out,
        "menus.chrome.backdrop",
        Area {
            x: 0.0,
            y: 0.0,
            w: layout.window_w,
            h: layout.window_h,
        },
        theme,
        screens,
        screen,
        state,
        None,
    );
}

fn title_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    project: &Project,
    screens: Option<&Screens>,
    layout: &UiLayout,
    logo_dims: Option<(f32, f32)>,
) {
    let screen = "title";
    let state = "title";
    push(
        out,
        "title.background",
        Area {
            x: 0.0,
            y: 0.0,
            w: layout.window_w,
            h: layout.window_h,
        },
        theme,
        screens,
        screen,
        state,
        None,
    );
    for (i, deco) in theme.title.decorations.iter().enumerate() {
        if deco.layer == vn_core::theme::DecorationLayer::Back {
            push(
                out,
                &format!("title.decoration.{i}"),
                crate::ui_blocks::decoration_rect(layout, deco),
                theme,
                screens,
                screen,
                state,
                None,
            );
        }
    }
    let logo_bottom =
        if let Some(area) = logo_dims.and_then(|dims| title_logo_area(theme, layout, dims)) {
            push(out, "title.logo", area, theme, screens, screen, state, None);
            Some(area.y + area.h)
        } else {
            let size = layout.font_size(theme.title.title_text.size) as f32;
            let area = title_text_area(
                theme,
                &project.meta.title,
                layout,
                label_width(&project.meta.title, size),
                size,
            );
            push(
                out,
                "title.title",
                area,
                theme,
                screens,
                screen,
                state,
                None,
            );
            None
        };
    let sub_size = layout.font_size(theme.title.subtitle_text.size) as f32;
    let subtitle = &theme.strings.title.subtitle;
    push(
        out,
        "title.subtitle",
        title_subtitle_area(
            theme,
            layout,
            logo_bottom,
            label_width(subtitle, sub_size),
            sub_size,
        ),
        theme,
        screens,
        screen,
        state,
        None,
    );
    let actions = crate::runtime::title_actions(theme, true, true, screens);
    let rects = crate::runtime::title_rects(theme, layout, actions.len());
    let areas: Vec<Area> = rects.iter().map(|r| rect_from_mq(*r)).collect();
    if !areas.is_empty() {
        push(
            out,
            "title.buttons",
            union(&areas),
            theme,
            screens,
            screen,
            state,
            None,
        );
        for (i, (action, _)) in actions.iter().enumerate() {
            if let Some(area) = areas.get(i) {
                let key = serde_json::to_value(action)
                    .ok()
                    .and_then(|v| v.as_str().map(str::to_string))
                    .unwrap_or_default();
                push(
                    out,
                    &format!("title.button.{key}"),
                    *area,
                    theme,
                    screens,
                    screen,
                    state,
                    Some("title.buttons"),
                );
            }
        }
    }
    if let Some(area) = title_version_area(
        theme,
        layout,
        42.0,
        layout.font_size(theme.title.version_label.style.size) as f32,
    ) {
        push(
            out,
            "title.version_label",
            area,
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
    for (i, deco) in theme.title.decorations.iter().enumerate() {
        if deco.layer == vn_core::theme::DecorationLayer::Front {
            push(
                out,
                &format!("title.decoration.{i}"),
                crate::ui_blocks::decoration_rect(layout, deco),
                theme,
                screens,
                screen,
                state,
                None,
            );
        }
    }
}

fn splash_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
) {
    let screen = "splash";
    let state = "splash";
    push(
        out,
        "splash.background",
        Area {
            x: 0.0,
            y: 0.0,
            w: layout.window_w,
            h: layout.window_h,
        },
        theme,
        screens,
        screen,
        state,
        None,
    );
    if let Some(entry) = screens.and_then(|s| s.splash.first()) {
        let area = crate::runtime::screens_ui::splash_text_area(layout, theme, 1);
        push(
            out,
            "splash.text",
            area,
            theme,
            screens,
            screen,
            state,
            None,
        );
        push(
            out,
            &format!("splash.text.{}", entry.id),
            area,
            theme,
            screens,
            screen,
            state,
            Some("splash.text"),
        );
    }
}

fn game_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    project: &Project,
    screens: Option<&Screens>,
    layout: &UiLayout,
    state: &str,
    measure_name: Option<&dyn Fn(&str) -> NameMetrics>,
    asset_dims: Option<&dyn Fn(&str) -> Option<(f32, f32)>>,
    sprite_bounds: Option<&dyn Fn(&str) -> Option<crate::layout::OpaqueBounds>>,
) {
    let screen = "game";
    let game_state = match state {
        "choice" => PreviewGameState::Choice,
        "end" => PreviewGameState::End,
        "no_quicksave" => PreviewGameState::NoQuicksave,
        "empty_backlog" => PreviewGameState::EmptyBacklog,
        "nothing_to_skip" => PreviewGameState::NothingToSkip,
        "toast" => PreviewGameState::Toast,
        _ => PreviewGameState::Normal,
    };
    let setup = crate::preview_states::setup_for_state(project, game_state).ok();
    let state_name = game_state.id();
    if let Some(setup) = setup.as_ref() {
        let visual = &setup.state.visual;
        let sw = layout.window_w.max(1.0);
        let sh = layout.window_h.max(1.0);
        let (bg_w, bg_h) = visual
            .background
            .as_deref()
            .and_then(|path| asset_dims.and_then(|dims| dims(path)))
            .unwrap_or((sw, sh));
        let (world_w, world_h) =
            crate::hotspots::cover_world(bg_w as f64, bg_h as f64, sw as f64, sh as f64);
        let camera = crate::camera::clamp_to_view(
            visual.camera,
            bg_w as f64,
            bg_h as f64,
            sw as f64,
            sh as f64,
        );
        let scene_id = Some(setup.state.scene.clone());
        let step_id = setup.state.step_id.clone();
        if visual.background.is_some() {
            push(
                out,
                "game.background",
                Area {
                    x: 0.0,
                    y: 0.0,
                    w: sw,
                    h: sh,
                },
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            if let Some(element) = out.last_mut() {
                element.scene_id = scene_id.clone();
                element.step_id = step_id.clone();
                element.field = Some("background");
            }
        }
        for insert_id in &visual.insert_order {
            let Some(insert) = visual.inserts.get(insert_id) else {
                continue;
            };
            let w = insert.width * sw as f64;
            let h = insert
                .height
                .map(|height| height * sh as f64)
                .unwrap_or(w * 0.5);
            let rect = Area {
                x: (insert.position.x * sw as f64 - w * 0.5) as f32,
                y: (insert.position.y * sh as f64 - h * 0.5) as f32,
                w: w as f32,
                h: h as f32,
            };
            push(
                out,
                &format!("game.insert.{insert_id}"),
                rect,
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            if let Some(element) = out.last_mut() {
                element.scene_id = scene_id.clone();
                element.step_id = step_id.clone();
                element.field = Some("position");
            }
        }
        push(
            out,
            "game.camera",
            Area {
                x: 0.0,
                y: 0.0,
                w: sw,
                h: sh,
            },
            theme,
            screens,
            screen,
            state_name,
            None,
        );
        if let Some(element) = out.last_mut() {
            element.scene_id = scene_id.clone();
            element.step_id = step_id.clone();
            element.field = Some("camera");
        }
        for (character, sprite) in visual.sprites_in_draw_order() {
            let aspect = sprite
                .asset
                .as_deref()
                .and_then(|path| asset_dims.and_then(|dims| dims(path)))
                .map(|(w, h)| if h > 0.0 { w / h } else { 0.5 })
                .unwrap_or(0.5);
            let base =
                crate::layout::sprite_stage_rect(sw, sh, aspect, &sprite.position, sprite.scale);
            let rect = crate::layout::sprite_camera_rect(
                base,
                sw,
                sh,
                world_w as f32,
                world_h as f32,
                camera,
            );
            let visible = sprite
                .asset
                .as_deref()
                .and_then(|path| sprite_bounds.and_then(|bounds| bounds(path)))
                .map(|bounds| crate::layout::sprite_visible_rect(rect, bounds));
            push(
                out,
                &format!("game.sprite.{character}"),
                rect,
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            if let Some(element) = out.last_mut() {
                element.visible_rect = visible;
                element.scene_id = scene_id.clone();
                element.step_id = step_id.clone();
                element.field = Some("position");
            }
        }
    }
    let mut speaker = false;
    let mut speaker_name: Option<String> = None;
    let mut line_len = 0usize;
    let mut choice_count = 0usize;
    let mut is_line = false;
    if let Some(setup) = setup.as_ref() {
        match &setup.frame {
            PreviewFrame::Line(line) => {
                is_line = true;
                speaker = line.speaker_name.is_some();
                speaker_name = line.speaker_name.clone();
                line_len = 1;
            }
            PreviewFrame::Choice(options) => {
                choice_count = options.len();
            }
            PreviewFrame::End { .. } => {}
        }
    }
    if choice_count > 0 {
        let rects = crate::runtime::choice_rects(theme, layout, choice_count);
        let areas: Vec<Area> = rects.iter().map(|r| rect_from_mq(*r)).collect();
        if !areas.is_empty() {
            push(
                out,
                "game.choices",
                union(&areas),
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            for (i, area) in areas.iter().enumerate() {
                push(
                    out,
                    &format!("game.choice.{i}"),
                    *area,
                    theme,
                    screens,
                    screen,
                    state_name,
                    Some("game.choices"),
                );
            }
        }
    }
    if is_line {
        if theme.dialogue.mode == vn_core::theme::DialogueMode::Adv {
            let geometry = crate::layout::AdvGeometry::new(theme, layout, speaker, 1.0);
            let block = geometry.block_for_lines(line_len);
            push(
                out,
                "game.dialogue.adv.gradient",
                geometry.gradient_rect,
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            push(
                out,
                "game.dialogue.adv.text",
                block,
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            push(
                out,
                "game.dialogue.adv.continue",
                geometry.indicator_rect,
                theme,
                screens,
                screen,
                state_name,
                None,
            );
        } else {
            let geometry = crate::layout::DialogueGeometry::new(theme, layout, speaker);
            push(
                out,
                "game.dialogue.box",
                geometry.box_rect,
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            if speaker {
                let name_size = layout.font_size(theme.dialogue.name.text.size) as f32;
                let raw = speaker_name.as_deref().unwrap_or("");
                let fallback = |text: &str| NameMetrics {
                    width: label_width(text, name_size),
                    ascent: name_size * 0.75,
                    descent: name_size * 0.25,
                };
                let measure = |text: &str| {
                    measure_name
                        .map(|measure| measure(text))
                        .unwrap_or_else(|| fallback(text))
                };
                let max_text_w = dialogue_name_max_text_w(theme, layout, geometry.box_rect);
                let mut metrics = measure(raw);
                let shown = if metrics.width > max_text_w {
                    fit_dialogue_name(raw, max_text_w, |text| measure(text).width)
                } else {
                    raw.to_string()
                };
                if shown != raw {
                    metrics = measure(&shown);
                }
                let name_geometry =
                    dialogue_name_geometry(theme, layout, geometry.box_rect, metrics);
                push(
                    out,
                    "game.dialogue.name",
                    name_geometry.plate,
                    theme,
                    screens,
                    screen,
                    state_name,
                    None,
                );
            }
            push(
                out,
                "game.dialogue.text",
                dialogue_text_area(
                    theme,
                    layout,
                    geometry.inner_x,
                    geometry.inner_y,
                    geometry.inner_w,
                    geometry.inner_h,
                    speaker,
                ),
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            push(
                out,
                "game.dialogue.continue",
                dialogue_continue_area(theme, layout, geometry.box_rect),
                theme,
                screens,
                screen,
                state_name,
                None,
            );
        }
    }
    // Quick bar: inline or the preview-opened drawer.
    let buttons = &theme.quick_bar.buttons;
    if theme.quick_bar.enabled && theme.quick_bar.mode == vn_core::theme::QuickMode::Inline {
        let rects = crate::layout::quick_menu_rects(theme, layout, buttons.len());
        let areas: Vec<Area> = rects.clone();
        if !areas.is_empty() {
            push(
                out,
                "game.quick.inline",
                union(&areas),
                theme,
                screens,
                screen,
                state_name,
                None,
            );
            for (i, button) in buttons.iter().enumerate() {
                if let Some(area) = areas.get(i) {
                    let key = serde_json::to_value(button.action)
                        .ok()
                        .and_then(|v| v.as_str().map(str::to_string))
                        .unwrap_or_default();
                    push(
                        out,
                        &format!("game.quick.button.{key}"),
                        *area,
                        theme,
                        screens,
                        screen,
                        state_name,
                        Some("game.quick.inline"),
                    );
                }
            }
        }
    } else if theme.quick_bar.enabled && theme.quick_bar.mode == vn_core::theme::QuickMode::Drawer {
        let geometry = crate::layout::quick_drawer_geometry(theme, layout, buttons.len(), 1.0);
        push(
            out,
            "game.quick.drawer",
            geometry.frame,
            theme,
            screens,
            screen,
            state_name,
            None,
        );
        push(
            out,
            "game.quick.drawer.handle",
            geometry.handle,
            theme,
            screens,
            screen,
            state_name,
            None,
        );
        for (i, button) in buttons.iter().enumerate() {
            if let Some(area) = geometry.items.get(i) {
                let key = serde_json::to_value(button.action)
                    .ok()
                    .and_then(|v| v.as_str().map(str::to_string))
                    .unwrap_or_default();
                push(
                    out,
                    &format!("game.quick.button.{key}"),
                    *area,
                    theme,
                    screens,
                    screen,
                    state_name,
                    Some("game.quick.drawer"),
                );
            }
        }
    }
    if state_name == "toast" {
        let message = clip_text(&theme.strings.toasts.quick_saved, 80);
        let size = layout.font_size(theme.toasts.size.max(1.0)) as f32;
        let geo = toast_geometry(theme, layout, label_width(&message, size), false, true, 3.0);
        push(
            out,
            "game.toast",
            geo.rect,
            theme,
            screens,
            screen,
            state_name,
            None,
        );
    }
}

fn clip_text(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}

fn menu_text_areas(layout: &UiLayout, heading_size: f64, hint_size: f64) -> (Area, Area) {
    let area = layout.area;
    let heading = Area {
        x: area.x,
        y: area.y + area.h * 0.1,
        w: area.w,
        h: layout.font_size(heading_size) as f32 * 1.35,
    };
    let hint_h = layout.font_size(hint_size) as f32 * 1.35;
    let hint = Area {
        x: area.x,
        y: area.y + area.h - layout.h(24.0) - hint_h,
        w: area.w,
        h: hint_h,
    };
    (heading, hint)
}

fn menus_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
    screen: &str,
    state: &str,
    button_count: usize,
) {
    push(
        out,
        "menus.background",
        Area {
            x: 0.0,
            y: 0.0,
            w: layout.window_w,
            h: layout.window_h,
        },
        theme,
        screens,
        screen,
        state,
        None,
    );
    menu_chrome(out, theme, layout, screens, screen, state);
    let (heading, hint) = menu_text_areas(layout, theme.menus.heading.size, theme.menus.hint.size);
    push(
        out,
        "menus.heading",
        heading,
        theme,
        screens,
        screen,
        state,
        None,
    );
    push(out, "menus.hint", hint, theme, screens, screen, state, None);
    if button_count > 0 {
        let rects = crate::runtime::menu_rects(layout, button_count);
        let areas: Vec<Area> = rects.iter().map(|r| rect_from_mq(*r)).collect();
        push(
            out,
            "menus.buttons",
            union(&areas),
            theme,
            screens,
            screen,
            state,
            None,
        );
        for (i, area) in areas.iter().enumerate() {
            push(
                out,
                &format!("menus.button.{i}"),
                *area,
                theme,
                screens,
                screen,
                state,
                Some("menus.buttons"),
            );
        }
    }
}

fn settings_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
) {
    let screen = "settings";
    let state = "settings";
    push(
        out,
        "menus.background",
        Area {
            x: 0.0,
            y: 0.0,
            w: layout.window_w,
            h: layout.window_h,
        },
        theme,
        screens,
        screen,
        state,
        None,
    );
    menu_chrome(out, theme, layout, screens, screen, state);
    let geom = crate::options::options_geometry(theme, layout, 0);
    push(
        out,
        "menus.heading",
        geom.heading,
        theme,
        screens,
        screen,
        state,
        None,
    );
    push(
        out,
        "menus.hint",
        geom.hint,
        theme,
        screens,
        screen,
        state,
        None,
    );
    if !geom.tabs.is_empty() {
        let tab_areas: Vec<Area> = geom.tabs.iter().map(|t| t.rect).collect();
        push(
            out,
            "options.tabs",
            union(&tab_areas),
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
    for group in &geom.groups {
        let rows: Vec<Area> = group.rows.iter().map(|r| r.rect).collect();
        if rows.is_empty() {
            continue;
        }
        let group_area = union(&rows);
        push(
            out,
            &format!("options.group.{}", group.title_key),
            group_area,
            theme,
            screens,
            screen,
            state,
            None,
        );
        for row in &group.rows {
            push(
                out,
                &format!("options.widget.{}", row.setting.id),
                row.rect,
                theme,
                screens,
                screen,
                state,
                Some(&format!("options.group.{}", group.title_key)),
            );
        }
    }
}

fn save_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
    screen: &str,
) {
    let state = screen;
    push(
        out,
        "menus.background",
        Area {
            x: 0.0,
            y: 0.0,
            w: layout.window_w,
            h: layout.window_h,
        },
        theme,
        screens,
        screen,
        state,
        None,
    );
    menu_chrome(out, theme, layout, screens, screen, state);
    let (heading, hint) = menu_text_areas(layout, theme.menus.heading.size, theme.menus.hint.size);
    push(
        out,
        "menus.heading",
        heading,
        theme,
        screens,
        screen,
        state,
        None,
    );
    push(out, "menus.hint", hint, theme, screens, screen, state, None);
    let pages = crate::runtime::save_pages(theme);
    let page = crate::runtime::default_save_page(theme);
    let page_kind = pages.get(page.min(pages.len().saturating_sub(1))).copied();
    let slot_count = page_kind
        .map(|kind| crate::runtime::page_slot_count(theme, kind))
        .unwrap_or(0);
    if pages.is_empty() || slot_count == 0 {
        return;
    }
    let geom = crate::ui_blocks::save_pages_geometry_with_positioning(
        layout.area,
        layout,
        theme.save_slots.columns,
        theme.save_slots.rows,
        &theme.save_slots.grid,
        pages.len(),
        slot_count,
        theme.save_slots.grid_positioning.as_ref(),
    );
    if !geom.cards.is_empty() {
        push(
            out,
            "save.slots",
            union(&geom.cards),
            theme,
            screens,
            screen,
            state,
            None,
        );
        for (i, card) in geom.cards.iter().enumerate() {
            push(
                out,
                &format!("save.slot.{i}"),
                *card,
                theme,
                screens,
                screen,
                state,
                Some("save.slots"),
            );
            let inner = crate::ui_blocks::card_layout(*card, &theme.save_slots.card, layout);
            push(
                out,
                "save.thumbnail",
                inner.thumb,
                theme,
                screens,
                screen,
                state,
                Some(&format!("save.slot.{i}")),
            );
        }
    }
    let mut page_areas = geom.tabs.clone();
    page_areas.push(geom.prev_arrow);
    page_areas.push(geom.next_arrow);
    if !page_areas.is_empty() {
        push(
            out,
            "save.pages",
            union(&page_areas),
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
}

fn help_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
) {
    let screen = "help";
    let state = "help";
    push(
        out,
        "menus.background",
        Area {
            x: 0.0,
            y: 0.0,
            w: layout.window_w,
            h: layout.window_h,
        },
        theme,
        screens,
        screen,
        state,
        None,
    );
    menu_chrome(out, theme, layout, screens, screen, state);
    let sections = screens.map(|s| s.help.as_slice()).unwrap_or(&[]);
    let labels: Vec<String> = sections.iter().map(|s| s.title.clone()).collect();
    let size = layout.font_size(theme.help.tabs.style.text.size) as f32;
    let widths: Vec<f32> = labels.iter().map(|l| label_width(l, size)).collect();
    let rows = sections.first().map(|s| s.rows.len()).unwrap_or(0);
    let geom = crate::runtime::screens_ui::help_geometry(layout, theme, &widths, rows);
    push(
        out,
        "menus.heading",
        geom.heading,
        theme,
        screens,
        screen,
        state,
        None,
    );
    if !geom.tabs.is_empty() {
        push(
            out,
            "help.tabs",
            union(&geom.tabs),
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
    for row in &geom.rows {
        push(
            out,
            "help.rows",
            row.row,
            theme,
            screens,
            screen,
            state,
            None,
        );
        break;
    }
    push(
        out,
        "help.back",
        geom.back,
        theme,
        screens,
        screen,
        state,
        None,
    );
    let hint = Area {
        x: layout.area.x,
        y: layout.area.y + layout.area.h - layout.h(24.0) - layout.h(30.0),
        w: layout.area.w,
        h: layout.h(30.0),
    };
    push(out, "menus.hint", hint, theme, screens, screen, state, None);
}

fn extras_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
) {
    let screen = "extras";
    let state = "extras";
    push(
        out,
        "menus.background",
        Area {
            x: 0.0,
            y: 0.0,
            w: layout.window_w,
            h: layout.window_h,
        },
        theme,
        screens,
        screen,
        state,
        None,
    );
    menu_chrome(out, theme, layout, screens, screen, state);
    let sections = screens.cloned().unwrap_or_default();
    let collections = crate::runtime::screens_ui::extras_collections(&sections);
    let labels: Vec<String> = collections
        .iter()
        .map(|kind| crate::runtime::screens_ui::extra_label(*kind, theme))
        .collect();
    let size = layout.font_size(theme.extras.tabs.style.text.size) as f32;
    let widths: Vec<f32> = labels.iter().map(|l| label_width(l, size)).collect();
    let columns = theme.extras.achievements.grid.columns.clamp(1, 8) as usize;
    let rows = theme.extras.achievements.grid.rows.clamp(1, 8) as usize;
    let page_count = crate::runtime::screens_ui::achievements_page_count(
        sections.achievements.len(),
        columns,
        rows,
    );
    let (card_count, start) = if matches!(
        collections.first(),
        Some(crate::runtime::screens_ui::ExtraCollection::Achievements)
    ) {
        let (start, end) = crate::runtime::screens_ui::achievements_page_bounds(
            sections.achievements.len(),
            0,
            columns,
            rows,
        );
        (end - start, start)
    } else {
        (0, 0)
    };
    let geom = crate::runtime::screens_ui::extras_geometry(
        layout,
        theme,
        &widths,
        page_count,
        card_count,
        &theme.extras.achievements.grid,
    );
    push(
        out,
        "menus.heading",
        geom.heading,
        theme,
        screens,
        screen,
        state,
        None,
    );
    if !geom.tabs.is_empty() {
        push(
            out,
            "extras.tabs",
            union(&geom.tabs),
            theme,
            screens,
            screen,
            state,
            None,
        );
    }
    push(
        out,
        "extras.divider",
        geom.divider,
        theme,
        screens,
        screen,
        state,
        None,
    );
    push(
        out,
        "extras.achievements",
        geom.content,
        theme,
        screens,
        screen,
        state,
        None,
    );
    for (i, card) in geom.cards.iter().enumerate() {
        if let Some(a) = sections.achievements.get(start + i) {
            push(
                out,
                &format!("extras.achievement.{}", a.id),
                *card,
                theme,
                screens,
                screen,
                state,
                Some("extras.achievements"),
            );
        }
    }
    push(
        out,
        "extras.credits",
        geom.content,
        theme,
        screens,
        screen,
        state,
        None,
    );
    for credit in &sections.credits {
        push(
            out,
            &format!("extras.credits.{}", credit.id),
            geom.content,
            theme,
            screens,
            screen,
            state,
            Some("extras.credits"),
        );
    }
    if matches!(
        collections.first(),
        Some(crate::runtime::screens_ui::ExtraCollection::Jukebox)
    ) {
        let jgeom = crate::runtime::screens_ui::jukebox_geometry(
            layout,
            &geom,
            sections.jukebox.tracks.len(),
            0,
        );
        push(
            out,
            "extras.jukebox",
            geom.content,
            theme,
            screens,
            screen,
            state,
            None,
        );
        for (i, track) in sections.jukebox.tracks.iter().enumerate() {
            if let Some(area) = jgeom.tracks.get(i) {
                push(
                    out,
                    &format!("extras.jukebox.track.{}", track.id),
                    *area,
                    theme,
                    screens,
                    screen,
                    state,
                    Some("extras.jukebox"),
                );
            }
        }
    }
    push(
        out,
        "extras.back",
        geom.back,
        theme,
        screens,
        screen,
        state,
        None,
    );
}

/// Pure visual query for the given screen/state and viewport. Returns layout,
/// visible element rectangles in paint order and the topmost element at a point.
#[allow(clippy::too_many_arguments)]
pub fn visual_query(
    theme: &Theme,
    project: &Project,
    screens: Option<&Screens>,
    screen: &str,
    state: &str,
    viewport: (f32, f32),
    op: VisualOp,
    x: Option<f32>,
    y: Option<f32>,
    logo_dims: Option<(f32, f32)>,
) -> VisualSnapshot {
    visual_query_with_name_measure(
        theme, project, screens, screen, state, viewport, op, x, y, logo_dims, None, None, None,
    )
}

/// Visual query with the runtime's real name-text metrics (advance width plus
/// font ascent/descent). `visual_query` uses the deterministic label estimate
/// when no font context is available (native unit tests).
#[allow(clippy::too_many_arguments)]
pub fn visual_query_with_name_measure(
    theme: &Theme,
    project: &Project,
    screens: Option<&Screens>,
    screen: &str,
    state: &str,
    viewport: (f32, f32),
    op: VisualOp,
    x: Option<f32>,
    y: Option<f32>,
    logo_dims: Option<(f32, f32)>,
    measure_name: Option<&dyn Fn(&str) -> NameMetrics>,
    asset_dims: Option<&dyn Fn(&str) -> Option<(f32, f32)>>,
    sprite_bounds: Option<&dyn Fn(&str) -> Option<crate::layout::OpaqueBounds>>,
) -> VisualSnapshot {
    let layout = UiLayout::new(theme, viewport.0.max(1.0), viewport.1.max(1.0));
    let normalized_screen = match screen {
        "title" | "splash" | "settings" | "save" | "load" | "extras" | "help" | "game"
        | "pause" | "backlog" => screen,
        _ => "title",
    };
    let state_out = if normalized_screen == "game" {
        let id = PreviewGameState::from_id(state)
            .unwrap_or(PreviewGameState::Normal)
            .id();
        id.to_string()
    } else {
        normalized_screen.to_string()
    };
    let mut elements = Vec::new();
    match normalized_screen {
        "title" => title_screen(&mut elements, theme, project, screens, &layout, logo_dims),
        "splash" => splash_screen(&mut elements, theme, screens, &layout),
        "game" => game_screen(
            &mut elements,
            theme,
            project,
            screens,
            &layout,
            state,
            measure_name,
            asset_dims,
            sprite_bounds,
        ),
        "pause" => {
            game_screen(
                &mut elements,
                theme,
                project,
                screens,
                &layout,
                "normal",
                measure_name,
                asset_dims,
                sprite_bounds,
            );
            let count = if crate::runtime::screens_ui::extras_available(screens) {
                7 + usize::from(crate::runtime::screens_ui::help_available(screens))
            } else {
                6 + usize::from(crate::runtime::screens_ui::help_available(screens))
            };
            menus_screen(
                &mut elements,
                theme,
                screens,
                &layout,
                "pause",
                "pause",
                count,
            );
        }
        "backlog" => {
            game_screen(
                &mut elements,
                theme,
                project,
                screens,
                &layout,
                "normal",
                measure_name,
                asset_dims,
                sprite_bounds,
            );
            menus_screen(
                &mut elements,
                theme,
                screens,
                &layout,
                "backlog",
                "backlog",
                0,
            );
        }
        "settings" => settings_screen(&mut elements, theme, screens, &layout),
        "save" | "load" => save_screen(&mut elements, theme, screens, &layout, normalized_screen),
        "help" => help_screen(&mut elements, theme, screens, &layout),
        "extras" => extras_screen(&mut elements, theme, screens, &layout),
        _ => {}
    }
    let at = match op {
        VisualOp::ElementAt => {
            let (px, py) = (x.unwrap_or(-1.0), y.unwrap_or(-1.0));
            elements
                .iter()
                .rev()
                .find(|e| e.interactive && contains(e, px, py))
                .cloned()
        }
        _ => None,
    };
    VisualSnapshot {
        screen: normalized_screen.to_string(),
        state: state_out,
        layout,
        elements,
        at,
    }
}

static VISUAL_REVISION: AtomicU64 = AtomicU64::new(1);

/// Preview-state revision; incremented when `show_state`/`swap_project` changes it.
pub fn revision() -> u64 {
    VISUAL_REVISION.load(Ordering::Relaxed)
}

pub fn bump_revision() {
    VISUAL_REVISION.fetch_add(1, Ordering::Relaxed);
}

fn norm_area(area: Area, layout: &UiLayout) -> serde_json::Value {
    let sw = layout.window_w.max(1.0);
    let sh = layout.window_h.max(1.0);
    serde_json::json!({
        "x": area.x / sw,
        "y": area.y / sh,
        "w": area.w / sw,
        "h": area.h / sh,
    })
}

fn response_element(element: &VisualElementRect, layout: &UiLayout) -> serde_json::Value {
    let mut value = serde_json::json!({
        "id": element.id,
        "kind": element.kind,
        "screen": element.screen,
        "state": element.state,
        "rect": norm_area(element.rect, layout),
        "z": element.z,
        "interactive": element.interactive,
        "disabled": element.disabled,
        "source": element.source,
        "move": element.move_kind,
        "resize": element.resize_kind,
    });
    if let Some(visible_rect) = element.visible_rect {
        value["visible_rect"] = norm_area(visible_rect, layout);
    }
    if let Some(shape) = element.shape {
        value["shape"] = serde_json::json!(shape);
    }
    if let Some(points) = &element.points {
        let sw = layout.window_w.max(1.0);
        let sh = layout.window_h.max(1.0);
        value["points"] = serde_json::json!(points
            .iter()
            .map(|(x, y)| vec![*x / sw, *y / sh])
            .collect::<Vec<_>>());
    }
    if let Some(child_of) = &element.child_of {
        value["child_of"] = serde_json::json!(child_of);
    }
    if let Some(scene_id) = &element.scene_id {
        value["scene_id"] = serde_json::json!(scene_id);
    }
    if let Some(step_id) = &element.step_id {
        value["step_id"] = serde_json::json!(step_id);
    }
    if let Some(field) = element.field {
        value["field"] = serde_json::json!(field);
    }
    value
}

fn response_layout(snapshot: &VisualSnapshot, theme: &Theme) -> serde_json::Value {
    let layout = &snapshot.layout;
    let scaling = match theme.screen.scaling {
        vn_core::theme::Scaling::Native => "native",
        vn_core::theme::Scaling::Stretch => "stretch",
        vn_core::theme::Scaling::Fit => "fit",
    };
    serde_json::json!({
        "viewport": { "w": layout.window_w, "h": layout.window_h },
        "area": norm_area(layout.area, layout),
        "scaling": scaling,
        "scale_x": layout.scale_x,
        "scale_y": layout.scale_y,
        "font_scale": layout.font_scale,
        "base_width": theme.screen.base_width,
        "base_height": theme.screen.base_height,
    })
}

/// Serialize a visual snapshot as the `vn-preview-visual-result` payload.
#[allow(clippy::too_many_arguments)]
pub fn visual_response_json(
    theme: &Theme,
    snapshot: &VisualSnapshot,
    seq: u64,
    op: &str,
    revision: u64,
) -> String {
    let mut value = serde_json::json!({
        "type": "vn-preview-visual-result",
        "protocol": 1,
        "seq": seq,
        "op": op,
        "screen": snapshot.screen,
        "state": snapshot.state,
        "revision": revision,
        "layout": response_layout(snapshot, theme),
    });
    if op == "element_at" {
        value["element"] = snapshot
            .at
            .as_ref()
            .map(|e| response_element(e, &snapshot.layout))
            .unwrap_or(serde_json::Value::Null);
    } else {
        value["elements"] = serde_json::Value::Array(
            snapshot
                .elements
                .iter()
                .map(|e| response_element(e, &snapshot.layout))
                .collect(),
        );
    }
    value.to_string()
}

/// Rich spans for the text overlay (char-index ranges, run styling).
pub fn text_overlay_spans(text: &str) -> Vec<serde_json::Value> {
    let rich = vn_core::rich::parse(text);
    rich.runs
        .iter()
        .filter(|run| !run.text.is_empty())
        .map(|run| {
            serde_json::json!({
                "start": run.span.start_char,
                "end": run.span.end_char,
                "text": run.text,
                "bold": run.bold,
                "italic": run.italic,
                "color": run.color,
                "size": run.size,
                "font": run.font,
            })
        })
        .collect()
}

/// Font file + baseline metrics for the dialogue text overlay (R2).
pub fn text_overlay_font(theme: &Theme, viewport: (f32, f32)) -> serde_json::Value {
    let layout = UiLayout::new(theme, viewport.0.max(1.0), viewport.1.max(1.0));
    let size = layout.font_size(theme.dialogue.text.size) as f32;
    let line_height =
        layout.line_height(theme.dialogue.text.size, theme.dialogue.text.line_spacing);
    let spec = theme
        .fonts
        .dialogue
        .as_ref()
        .or(theme.fonts.name.as_ref())
        .or(theme.fonts.ui.as_ref());
    serde_json::json!({
        "file": spec.map(|font| format!("/vnasset/{}", font.path.trim_start_matches('/'))),
        "bold_file": spec.and_then(|f| f.bold.as_ref()).map(|face| format!("/vnasset/{}", face.path.trim_start_matches('/'))),
        "italic_file": spec.and_then(|f| f.italic.as_ref()).map(|face| format!("/vnasset/{}", face.path.trim_start_matches('/'))),
        "ascent": size * 0.75,
        "descent": size * 0.25,
        "baseline": line_height * 0.8,
    })
}

#[cfg(target_arch = "wasm32")]
pub fn service_bridge(
    theme: &Theme,
    project: &Project,
    bundle: &vn_core::bundle::Bundle,
    screen: &str,
    state: &str,
    viewport: (f32, f32),
    logo_cache: &mut Option<(String, Option<(f32, f32)>)>,
    measure_name: &dyn Fn(&str) -> NameMetrics,
    asset_dims_cache: &std::cell::RefCell<std::collections::HashMap<String, Option<(f32, f32)>>>,
    textures: &crate::runtime::Textures,
) {
    if !crate::preview::visual_edit_enabled() {
        reset_text_hidden();
        return;
    }
    let screens = bundle.screens();
    let asset_dims = |path: &str| -> Option<(f32, f32)> {
        if let Some(cached) = asset_dims_cache.borrow().get(path) {
            return *cached;
        }
        let dims = bundle
            .asset(path)
            .ok()
            .flatten()
            .and_then(|bytes| image_dimensions(&bytes));
        asset_dims_cache.borrow_mut().insert(path.to_string(), dims);
        dims
    };
    let sprite_bounds = |path: &str| textures.opaque_bounds(bundle, path);
    while let Some(payload) = crate::preview::take_visual_request() {
        // Lazy + cached: the bundle asset is read only when a visual query is
        // queued in a visual_edit preview, and only when the bundle entry's
        // content hash changes (same path with a replaced image reloads).
        let logo_dims = cached_logo_dims(
            theme.title.logo.as_deref(),
            |path| bundle.entry_hash(path).map(str::to_string),
            logo_cache,
            |path| {
                bundle
                    .asset(path)
                    .ok()
                    .flatten()
                    .and_then(|bytes| image_dimensions(&bytes))
            },
        );
        let request: serde_json::Value = match serde_json::from_str(&payload) {
            Ok(value) => value,
            Err(_) => continue,
        };
        let Some(seq) = request.get("seq").and_then(serde_json::Value::as_u64) else {
            continue;
        };
        let Some(op_text) = request.get("op").and_then(serde_json::Value::as_str) else {
            continue;
        };
        let op = match op_text {
            "text" => VisualOp::Rects,
            "element_at" => VisualOp::ElementAt,
            "elements" => VisualOp::Rects,
            "layout" => VisualOp::Layout,
            _ => continue,
        };
        if op_text == "text" {
            if let Some(hide) = request
                .get("hide_text")
                .and_then(serde_json::Value::as_bool)
            {
                set_text_hidden(hide);
            }
        }
        let point = if op == VisualOp::ElementAt {
            let x = request.get("x").and_then(serde_json::Value::as_f64);
            let y = request.get("y").and_then(serde_json::Value::as_f64);
            match (x, y) {
                (Some(x), Some(y))
                    if x.is_finite()
                        && y.is_finite()
                        && (0.0..=1.0).contains(&x)
                        && (0.0..=1.0).contains(&y) =>
                {
                    Some((x as f32 * viewport.0, y as f32 * viewport.1))
                }
                _ => None,
            }
        } else {
            None
        };
        if op == VisualOp::ElementAt && point.is_none() {
            let snap = visual_query_with_name_measure(
                theme,
                project,
                screens,
                screen,
                state,
                viewport,
                VisualOp::ElementAt,
                Some(-1.0),
                Some(-1.0),
                logo_dims,
                Some(measure_name),
                Some(&asset_dims),
                Some(&sprite_bounds),
            );
            let json = visual_response_json(theme, &snap, seq, op_text, revision());
            crate::preview::emit_visual_result(&json);
            continue;
        }
        let snap = visual_query_with_name_measure(
            theme,
            project,
            screens,
            screen,
            state,
            viewport,
            op,
            point.map(|(x, _)| x),
            point.map(|(_, y)| y),
            logo_dims,
            Some(measure_name),
            Some(&asset_dims),
            Some(&sprite_bounds),
        );
        let mut json = visual_response_json(theme, &snap, seq, op_text, revision());
        if op_text == "text" {
            if let Ok(mut value) = serde_json::from_str::<serde_json::Value>(&json) {
                let text_rect = snap
                    .elements
                    .iter()
                    .find(|element| element.id == "game.dialogue.text")
                    .map(|element| norm_area(element.rect, &snap.layout));
                let name_rect = snap
                    .elements
                    .iter()
                    .find(|element| element.id == "game.dialogue.name")
                    .map(|element| norm_area(element.rect, &snap.layout));
                let wrap_width = snap
                    .elements
                    .iter()
                    .find(|element| element.id == "game.dialogue.text")
                    .map(|element| element.rect.w);
                let font_size = snap.layout.font_size(theme.dialogue.text.size);
                let line_height = snap
                    .layout
                    .line_height(theme.dialogue.text.size, theme.dialogue.text.line_spacing);
                let name_size = snap.layout.font_size(theme.dialogue.name.text.size);
                let name_line_height = snap.layout.line_height(
                    theme.dialogue.name.text.size,
                    theme.dialogue.name.text.line_spacing,
                );
                value["text"] = serde_json::json!({
                    "rect": text_rect,
                    "name_rect": name_rect,
                    "wrap_width": wrap_width,
                    "font": {
                        "family": theme.dialogue.text.font,
                        "size": font_size,
                        "line_height": line_height,
                        "name_size": name_size,
                        "name_line_height": name_line_height,
                    },
                    "hidden": text_hidden(),
                    "font_file": text_overlay_font(theme, viewport)["file"],
                    "font_faces": text_overlay_font(theme, viewport),
                    "spans": crate::preview_states::setup_for_state(project, PreviewGameState::from_id(state).unwrap_or(PreviewGameState::Normal))
                        .ok()
                        .and_then(|setup| match setup.frame {
                            PreviewFrame::Line(line) => Some(line.text.to_string()),
                            _ => None,
                        })
                        .map(|line| text_overlay_spans(line.as_str()))
                        .unwrap_or_default(),
                });
                json = value.to_string();
            }
        }
        crate::preview::emit_visual_result(&json);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn demo_project() -> Project {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
        let mut files: Vec<(String, String)> = Vec::new();
        for name in ["project.json"] {
            files.push((
                name.into(),
                std::fs::read_to_string(root.join(name)).unwrap(),
            ));
        }
        for dir in ["scenes", "characters"] {
            let mut paths: Vec<_> = std::fs::read_dir(root.join(dir))
                .unwrap()
                .map(|e| e.unwrap().path())
                .filter(|p| p.extension().is_some_and(|e| e == "json"))
                .collect();
            paths.sort();
            for path in paths {
                let rel = path
                    .strip_prefix(&root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                files.push((rel, std::fs::read_to_string(&path).unwrap()));
            }
        }
        vn_core::files::from_files(files).unwrap()
    }

    fn demo_screens() -> Screens {
        Screens::from_json(include_str!("../../examples/demo/screens.json")).unwrap()
    }

    fn assert_query_matches_geometry(theme: &Theme, screen: &str, state: &str, w: f32, h: f32) {
        let project = demo_project();
        let screens = demo_screens();
        let snap = visual_query(
            theme,
            &project,
            Some(&screens),
            screen,
            state,
            (w, h),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        assert_eq!(snap.screen, screen, "screen mismatch");
        assert_eq!(snap.layout.window_w, w);
        assert_eq!(snap.layout.window_h, h);
        for e in &snap.elements {
            assert!(
                e.rect.w >= 0.0 && e.rect.h >= 0.0,
                "{} has negative size",
                e.id
            );
            assert!(
                e.rect.x.is_finite() && e.rect.y.is_finite(),
                "{} non-finite",
                e.id
            );
        }
        if screen == "title" {
            let bg = snap
                .elements
                .iter()
                .find(|e| e.id == "title.background")
                .unwrap();
            assert_eq!(bg.rect.w, w);
            assert_eq!(bg.rect.h, h);
            let buttons = snap.elements.iter().find(|e| e.id == "title.buttons");
            assert!(buttons.is_some(), "title buttons missing");
        }
        if screen == "game" && state == "normal" {
            let box_geom = DialogueGeometry::new(theme, &snap.layout, false);
            let box_el = snap
                .elements
                .iter()
                .find(|e| e.id == "game.dialogue.box")
                .unwrap();
            assert_eq!(box_el.rect, box_geom.box_rect);
            let quick =
                crate::layout::quick_menu_rects(theme, &snap.layout, theme.quick_bar.buttons.len());
            if !quick.is_empty() {
                let inline = snap
                    .elements
                    .iter()
                    .find(|e| e.id == "game.quick.inline")
                    .unwrap();
                assert_eq!(
                    inline.rect,
                    quick.iter().fold(inline.rect, |acc, a| {
                        Area {
                            x: acc.x.min(a.x),
                            y: acc.y.min(a.y),
                            w: (acc.x + acc.w).max(a.x + a.w) - acc.x.min(a.x),
                            h: (acc.y + acc.h).max(a.y + a.h) - acc.y.min(a.y),
                        }
                    })
                );
            }
        }
        if screen == "game" && state == "choice" {
            let rects = crate::runtime::choice_rects(theme, &snap.layout, 2);
            let first = snap.elements.iter().find(|e| e.id == "game.choice.0");
            if let Some(first) = first {
                assert_eq!(first.rect, rect_to_area(rects[0]));
            }
        }
    }

    fn rect_to_area(r: macroquad::prelude::Rect) -> Area {
        Area {
            x: r.x,
            y: r.y,
            w: r.w,
            h: r.h,
        }
    }

    use crate::layout::DialogueGeometry;

    #[test]
    fn helpers_extract_title_logo_text_and_toast_geometry() {
        let mut theme = Theme::default();
        theme.title.logo = Some("assets/logo.png".into());
        for (w, h) in [(1280.0, 720.0), (1920.0, 1080.0), (1024.0, 768.0)] {
            let layout = UiLayout::new(&theme, w, h);
            let logo = title_logo_area(&theme, &layout, (400.0, 200.0)).unwrap();
            assert!(
                logo.x >= layout.area.x && logo.x + logo.w <= layout.area.x + layout.area.w + 0.01
            );
            assert!(logo.h <= layout.area.h * 0.28 + 0.01);
            let text = title_text_area(&theme, "Title", &layout, 120.0, 40.0);
            assert!((text.x + text.w * 0.5 - (layout.area.x + layout.area.w * 0.5)).abs() < 0.01);
            let sub = title_subtitle_area(&theme, &layout, Some(logo.y + logo.h), 90.0, 24.0);
            assert!(sub.y > logo.y + logo.h - 1.0);
            let no_logo_sub = title_subtitle_area(&theme, &layout, None, 90.0, 24.0);
            assert!((no_logo_sub.y + 24.0 - (layout.area.y + layout.area.h * 0.25)).abs() < 0.01);
            let toast = toast_geometry(&theme, &layout, 120.0, true, true, 0.0);
            assert!(toast.rect.w > 120.0);
            assert!(toast.icon.is_some());
            assert!(toast.rect.y >= layout.area.y);
        }
    }

    #[test]
    fn query_returns_same_rects_in_native_stretch_and_fit() {
        let mut theme = Theme::default();
        theme.title.decorations.push(vn_core::theme::Decoration {
            color: Some("#ffffff".into()),
            width: 100.0,
            height: 50.0,
            ..Default::default()
        });
        for scaling in [
            vn_core::theme::Scaling::Native,
            vn_core::theme::Scaling::Stretch,
            vn_core::theme::Scaling::Fit,
        ] {
            theme.screen.scaling = scaling;
            let screens = demo_screens();
            for (screen, state) in [
                ("title", "title"),
                ("splash", "splash"),
                ("settings", "settings"),
                ("save", "save"),
                ("load", "load"),
                ("help", "help"),
                ("extras", "extras"),
                ("game", "normal"),
                ("game", "choice"),
                ("game", "end"),
                ("game", "toast"),
                ("pause", "pause"),
                ("backlog", "backlog"),
            ] {
                assert_query_matches_geometry(&theme, screen, state, 1280.0, 720.0);
                assert_query_matches_geometry(&theme, screen, state, 1024.0, 768.0);
            }
            assert!(!screens.help.is_empty());
        }
    }

    #[test]
    fn element_at_picks_topmost_and_ignores_outside_points() {
        let theme = Theme::default();
        let project = demo_project();
        let screens = demo_screens();
        let snap = visual_query(
            &theme,
            &project,
            Some(&screens),
            "title",
            "title",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        let button = snap
            .elements
            .iter()
            .find(|e| e.id.starts_with("title.button."))
            .unwrap();
        let hit = visual_query(
            &theme,
            &project,
            Some(&screens),
            "title",
            "title",
            (1280.0, 720.0),
            VisualOp::ElementAt,
            Some(button.rect.x + button.rect.w * 0.5),
            Some(button.rect.y + button.rect.h * 0.5),
            None,
        );
        assert_eq!(hit.at.unwrap().id, button.id);
        let miss = visual_query(
            &theme,
            &project,
            Some(&screens),
            "title",
            "title",
            (1280.0, 720.0),
            VisualOp::ElementAt,
            Some(-10.0),
            Some(-10.0),
            None,
        );
        assert!(miss.at.is_none());
    }

    #[test]
    fn none_logo_area_still_gives_title_subtitle_and_version_rects() {
        let mut theme = Theme::default();
        theme.title.logo = Some("assets/logo.png".into());
        theme.title.version_label.show = true;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        assert!(title_logo_area(&theme, &layout, (0.0, 0.0)).is_none());
        let title = title_text_area(&theme, "Title", &layout, 120.0, 40.0);
        assert!(title.w > 0.0 && title.h > 0.0);
        let sub = title_subtitle_area(&theme, &layout, None, 90.0, 24.0);
        assert!((sub.y + 24.0 - (layout.area.y + layout.area.h * 0.25)).abs() < 0.01);
        let version = title_version_area(&theme, &layout, 42.0, 14.0).unwrap();
        assert!(version.w > 0.0 && version.h > 0.0);
    }

    #[test]
    fn title_positioning_uses_placed_rect_for_all_anchors_and_scaling_and_query_matches() {
        let project = demo_project();
        let screens = demo_screens();
        let anchors = [
            vn_core::theme::DecorationAnchor::TopLeft,
            vn_core::theme::DecorationAnchor::TopCenter,
            vn_core::theme::DecorationAnchor::TopRight,
            vn_core::theme::DecorationAnchor::CenterLeft,
            vn_core::theme::DecorationAnchor::Center,
            vn_core::theme::DecorationAnchor::CenterRight,
            vn_core::theme::DecorationAnchor::BottomLeft,
            vn_core::theme::DecorationAnchor::BottomCenter,
            vn_core::theme::DecorationAnchor::BottomRight,
        ];
        for scaling in [
            vn_core::theme::Scaling::Native,
            vn_core::theme::Scaling::Stretch,
            vn_core::theme::Scaling::Fit,
        ] {
            for viewport in [(1280.0, 720.0), (1024.0, 768.0), (1000.0, 1000.0)] {
                let mut base = Theme::default();
                base.screen.scaling = scaling;
                base.title.logo = Some("assets/logo.png".into());
                let base_layout = UiLayout::new(&base, viewport.0, viewport.1);
                let base_logo = title_logo_area(&base, &base_layout, (4.0, 3.0)).unwrap();
                let title_size = base_layout.font_size(base.title.title_text.size) as f32;
                let sub_size = base_layout.font_size(base.title.subtitle_text.size) as f32;
                let title_w = label_width(&project.meta.title, title_size);
                let sub_w = label_width(&base.strings.title.subtitle, sub_size);
                let base_title = title_text_area(
                    &base,
                    &project.meta.title,
                    &base_layout,
                    title_w,
                    title_size,
                );
                let base_sub = title_subtitle_area(
                    &base,
                    &base_layout,
                    Some(base_logo.y + base_logo.h),
                    sub_w,
                    sub_size,
                );
                for anchor in anchors {
                    let positioning = vn_core::theme::Positioning {
                        anchor,
                        offset: vn_core::theme::Point { x: 12.0, y: -8.0 },
                    };
                    let mut theme = base.clone();
                    theme.title.logo_positioning = Some(positioning.clone());
                    theme.title.title_positioning = Some(positioning.clone());
                    theme.title.subtitle_positioning = Some(positioning.clone());
                    let layout = UiLayout::new(&theme, viewport.0, viewport.1);
                    let logo = title_logo_area(&theme, &layout, (4.0, 3.0)).unwrap();
                    let title =
                        title_text_area(&theme, &project.meta.title, &layout, title_w, title_size);
                    let sub = title_subtitle_area(
                        &theme,
                        &layout,
                        Some(base_logo.y + base_logo.h),
                        sub_w,
                        sub_size,
                    );
                    assert_eq!(
                        logo,
                        placed_rect(&layout, &positioning, base_logo.w, base_logo.h)
                    );
                    assert_eq!(
                        title,
                        placed_rect(&layout, &positioning, base_title.w, base_title.h)
                    );
                    assert_eq!(
                        sub,
                        placed_rect(&layout, &positioning, base_sub.w, base_sub.h)
                    );
                    let snap = visual_query(
                        &theme,
                        &project,
                        Some(&screens),
                        "title",
                        "title",
                        viewport,
                        VisualOp::Rects,
                        None,
                        None,
                        Some((4.0, 3.0)),
                    );
                    let by_id = |id: &str| snap.elements.iter().find(|e| e.id == id).unwrap().rect;
                    assert_eq!(by_id("title.logo"), logo);
                    assert_eq!(by_id("title.subtitle"), sub);
                    // With a logo the title text is not drawn; without one it is.
                    let mut no_logo = theme.clone();
                    no_logo.title.logo = None;
                    let no_logo_snap = visual_query(
                        &no_logo,
                        &project,
                        Some(&screens),
                        "title",
                        "title",
                        viewport,
                        VisualOp::Rects,
                        None,
                        None,
                        None,
                    );
                    let no_logo_title = no_logo_snap
                        .elements
                        .iter()
                        .find(|e| e.id == "title.title")
                        .unwrap()
                        .rect;
                    assert_eq!(no_logo_title, title);
                    for rect in [logo, title, sub] {
                        assert!(rect.x >= layout.area.x - 0.01 && rect.y >= layout.area.y - 0.01);
                        assert!(rect.x + rect.w <= layout.area.x + layout.area.w + 0.01);
                        assert!(rect.y + rect.h <= layout.area.y + layout.area.h + 0.01);
                    }
                }
                // Offsets outside the area clamp inside the content area.
                let mut clamped = base.clone();
                clamped.title.title_positioning = Some(vn_core::theme::Positioning {
                    anchor: vn_core::theme::DecorationAnchor::BottomRight,
                    offset: vn_core::theme::Point {
                        x: 10_000.0,
                        y: 10_000.0,
                    },
                });
                let layout = UiLayout::new(&clamped, viewport.0, viewport.1);
                let rect =
                    title_text_area(&clamped, &project.meta.title, &layout, title_w, title_size);
                assert!((rect.x + rect.w - (layout.area.x + layout.area.w)).abs() < 0.01);
                assert!((rect.y + rect.h - (layout.area.y + layout.area.h)).abs() < 0.01);
            }
        }
    }

    #[test]
    fn title_decoration_query_and_hit_test_use_shared_anchor_fraction_geometry() {
        let project = demo_project();
        let screens = demo_screens();
        let anchors = [
            vn_core::theme::DecorationAnchor::TopLeft,
            vn_core::theme::DecorationAnchor::TopCenter,
            vn_core::theme::DecorationAnchor::TopRight,
            vn_core::theme::DecorationAnchor::CenterLeft,
            vn_core::theme::DecorationAnchor::Center,
            vn_core::theme::DecorationAnchor::CenterRight,
            vn_core::theme::DecorationAnchor::BottomLeft,
            vn_core::theme::DecorationAnchor::BottomCenter,
            vn_core::theme::DecorationAnchor::BottomRight,
        ];
        for scaling in [
            vn_core::theme::Scaling::Native,
            vn_core::theme::Scaling::Stretch,
            vn_core::theme::Scaling::Fit,
        ] {
            for viewport in [(1280.0, 720.0), (1024.0, 768.0)] {
                for anchor in anchors {
                    for (px, py) in [(0.25, 0.25), (0.5, 0.5), (0.75, 0.75)] {
                        let mut theme = Theme::default();
                        theme.screen.scaling = scaling;
                        theme.title.decorations.push(vn_core::theme::Decoration {
                            color: Some("#ffffff".into()),
                            anchor,
                            position: vn_core::theme::Point { x: px, y: py },
                            width: 100.0,
                            height: 60.0,
                            layer: vn_core::theme::DecorationLayer::Front,
                            ..Default::default()
                        });
                        let layout = UiLayout::new(&theme, viewport.0, viewport.1);
                        let expected =
                            crate::ui_blocks::decoration_rect(&layout, &theme.title.decorations[0]);
                        let snap = visual_query(
                            &theme,
                            &project,
                            Some(&screens),
                            "title",
                            "title",
                            viewport,
                            VisualOp::Rects,
                            None,
                            None,
                            None,
                        );
                        let rect = snap
                            .elements
                            .iter()
                            .find(|e| e.id == "title.decoration.0")
                            .expect("decoration query element")
                            .rect;
                        assert_eq!(rect, expected, "anchor {anchor:?} at {px},{py}");
                        assert!(rect.x >= layout.area.x - 0.01 && rect.y >= layout.area.y - 0.01);
                        assert!(rect.x + rect.w <= layout.area.x + layout.area.w + 0.01);
                        assert!(rect.y + rect.h <= layout.area.y + layout.area.h + 0.01);
                        let hit = visual_query(
                            &theme,
                            &project,
                            Some(&screens),
                            "title",
                            "title",
                            viewport,
                            VisualOp::ElementAt,
                            Some(rect.x + rect.w * 0.5),
                            Some(rect.y + rect.h * 0.5),
                            None,
                        );
                        assert_eq!(
                            hit.at.expect("decoration hit").id,
                            "title.decoration.0",
                            "anchor {anchor:?} at {px},{py}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn menu_chrome_decoration_query_uses_the_same_geometry_for_all_anchors() {
        let project = demo_project();
        let screens = demo_screens();
        for anchor in [
            vn_core::theme::DecorationAnchor::TopLeft,
            vn_core::theme::DecorationAnchor::TopCenter,
            vn_core::theme::DecorationAnchor::TopRight,
            vn_core::theme::DecorationAnchor::CenterLeft,
            vn_core::theme::DecorationAnchor::Center,
            vn_core::theme::DecorationAnchor::CenterRight,
            vn_core::theme::DecorationAnchor::BottomLeft,
            vn_core::theme::DecorationAnchor::BottomCenter,
            vn_core::theme::DecorationAnchor::BottomRight,
        ] {
            let mut theme = Theme::default();
            theme
                .menus
                .chrome
                .decorations
                .push(vn_core::theme::Decoration {
                    color: Some("#ffffff".into()),
                    anchor,
                    position: vn_core::theme::Point { x: 0.75, y: 0.25 },
                    width: 120.0,
                    height: 80.0,
                    ..Default::default()
                });
            let layout = UiLayout::new(&theme, 1024.0, 768.0);
            let expected =
                crate::ui_blocks::decoration_rect(&layout, &theme.menus.chrome.decorations[0]);
            let snap = visual_query(
                &theme,
                &project,
                Some(&screens),
                "settings",
                "settings",
                (1024.0, 768.0),
                VisualOp::Rects,
                None,
                None,
                None,
            );
            let rect = snap
                .elements
                .iter()
                .find(|e| e.id == "menus.chrome.decoration.0")
                .expect("chrome decoration query element")
                .rect;
            assert_eq!(rect, expected, "menu anchor {anchor:?}");
        }
    }

    #[test]
    fn positioned_logo_without_subtitle_positioning_keeps_subtitle_attached_and_query_matches_draw()
    {
        let project = demo_project();
        let screens = demo_screens();
        for scaling in [
            vn_core::theme::Scaling::Native,
            vn_core::theme::Scaling::Stretch,
            vn_core::theme::Scaling::Fit,
        ] {
            let mut theme = Theme::default();
            theme.screen.scaling = scaling;
            theme.title.logo = Some("assets/logo.png".into());
            theme.title.logo_positioning = Some(vn_core::theme::Positioning {
                anchor: vn_core::theme::DecorationAnchor::BottomRight,
                offset: vn_core::theme::Point { x: -40.0, y: -50.0 },
            });
            assert!(theme.title.subtitle_positioning.is_none());
            let layout = UiLayout::new(&theme, 1024.0, 768.0);
            let logo = title_logo_area(&theme, &layout, (4.0, 3.0)).unwrap();
            let sub_size = layout.font_size(theme.title.subtitle_text.size) as f32;
            let sub_w = label_width(&theme.strings.title.subtitle, sub_size);
            let logo_bottom = logo.y + logo.h;
            let expected = title_subtitle_area(&theme, &layout, Some(logo_bottom), sub_w, sub_size);
            let legacy_sub = title_subtitle_area(
                &theme,
                &layout,
                Some(layout.area.y + layout.area.h * 0.06 + logo.h),
                sub_w,
                sub_size,
            );
            assert_ne!(expected, legacy_sub);
            assert!(expected.y > logo.y + logo.h);
            let snap = visual_query(
                &theme,
                &project,
                Some(&screens),
                "title",
                "title",
                (1024.0, 768.0),
                VisualOp::Rects,
                None,
                None,
                Some((4.0, 3.0)),
            );
            let query_sub = snap
                .elements
                .iter()
                .find(|e| e.id == "title.subtitle")
                .unwrap()
                .rect;
            assert_eq!(query_sub, expected);
        }
    }

    #[test]
    fn cached_logo_dims_loads_once_per_content_hash_and_never_without_logo() {
        let mut cache = None;
        let calls = std::cell::Cell::new(0);
        let mut load = |path: &str| {
            calls.set(calls.get() + 1);
            assert_eq!(path, "a.png");
            Some((10.0, 20.0))
        };
        let hash = |_path: &str| Some("hash-a".to_string());
        assert_eq!(
            cached_logo_dims(Some("a.png"), hash, &mut cache, &mut load),
            Some((10.0, 20.0))
        );
        assert_eq!(calls.get(), 1);
        assert_eq!(
            cached_logo_dims(Some("a.png"), hash, &mut cache, &mut load),
            Some((10.0, 20.0))
        );
        assert_eq!(calls.get(), 1);
        // The same content hash under another path reuses the cached dims.
        assert_eq!(
            cached_logo_dims(
                Some("copy.png"),
                |_path| Some("hash-a".to_string()),
                &mut cache,
                |_path| {
                    calls.set(calls.get() + 1);
                    Some((99.0, 99.0))
                }
            ),
            Some((10.0, 20.0))
        );
        assert_eq!(calls.get(), 1);
        // A different content hash reloads even at the same path.
        assert_eq!(
            cached_logo_dims(
                Some("a.png"),
                |_path| Some("hash-b".to_string()),
                &mut cache,
                |path| {
                    calls.set(calls.get() + 1);
                    assert_eq!(path, "a.png");
                    Some((30.0, 40.0))
                }
            ),
            Some((30.0, 40.0))
        );
        assert_eq!(calls.get(), 2);
        // A missing entry uses a path-scoped negative key; repeated misses don't reload.
        assert_eq!(
            cached_logo_dims(
                Some("absent.png"),
                |_path| None,
                &mut cache,
                |_path| {
                    calls.set(calls.get() + 1);
                    None
                }
            ),
            None
        );
        assert_eq!(calls.get(), 3);
        assert_eq!(
            cached_logo_dims(
                Some("absent.png"),
                |_path| None,
                &mut cache,
                |_path| {
                    calls.set(calls.get() + 1);
                    None
                }
            ),
            None
        );
        assert_eq!(calls.get(), 3);
        // No logo: no load, cache cleared.
        assert_eq!(
            cached_logo_dims(
                None,
                |_path| {
                    calls.set(calls.get() + 100);
                    Some("unused".to_string())
                },
                &mut cache,
                |_path| {
                    calls.set(calls.get() + 1);
                    None
                }
            ),
            None
        );
        assert_eq!(calls.get(), 3);
        assert!(cache.is_none());
    }

    #[test]
    fn cached_logo_dims_loads_from_an_unsorted_bundle_manifest() {
        use std::collections::BTreeMap;
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            br#"{"format_version":1,"title":"T","start_scene":"s"}"#.to_vec(),
        );
        files.insert(
            "scenes/s.json".to_string(),
            br#"{"id":"s","title":"S","graph_pos":{"x":0.0,"y":0.0},"steps":[],"exit":{"type":"end"}}"#.to_vec(),
        );
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
        let logo = std::fs::read(root.join("assets/images/theme_panel.png")).unwrap();
        let path = "assets/images/logo.png";
        files.insert(path.to_string(), logo.clone());
        let packed = vn_core::bundle::pack(&files).unwrap();
        let mut manifest = vn_core::bundle::read_manifest(&packed).unwrap();
        manifest.entries.reverse();
        assert!(manifest
            .entries
            .windows(2)
            .any(|pair| pair[0].path > pair[1].path));
        let unsorted = vn_core::bundle::write_archive(&manifest, &files).unwrap();
        let bundle = vn_core::bundle::Bundle::open(&unsorted).unwrap();
        let mut cache = None;
        let dims = cached_logo_dims(
            Some(path),
            |lookup| bundle.entry_hash(lookup).map(str::to_string),
            &mut cache,
            |lookup| {
                bundle
                    .asset(lookup)
                    .ok()
                    .flatten()
                    .and_then(|bytes| image_dimensions(&bytes))
            },
        );
        assert_eq!(dims, Some((384.0, 384.0)));
        assert_eq!(
            bundle.entry_hash(path),
            Some(vn_core::bundle::content_hash(&logo).as_str())
        );
        // The loader is not called again for the same content hash.
        let repeated = cached_logo_dims(
            Some(path),
            |lookup| bundle.entry_hash(lookup).map(str::to_string),
            &mut cache,
            |_| panic!("cached logo dims should not reload"),
        );
        assert_eq!(repeated, Some((384.0, 384.0)));
    }

    #[test]
    fn cached_logo_dims_reloads_when_the_same_path_image_is_replaced() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
        let square = std::fs::read(root.join("assets/images/theme_panel.png")).unwrap();
        let wide = std::fs::read(root.join("assets/images/theme_button.png")).unwrap();
        assert_eq!(image_dimensions(&square), Some((384.0, 384.0)));
        assert_eq!(image_dimensions(&wide), Some((384.0, 224.0)));
        let path = "assets/images/logo.png";
        let mut cache = None;
        let before = cached_logo_dims(
            Some(path),
            |_| Some("hash-square".to_string()),
            &mut cache,
            |_| image_dimensions(&square),
        );
        assert_eq!(before, Some((384.0, 384.0)));
        // Same cache and same path, different image bytes/manifest hash.
        let after = cached_logo_dims(
            Some(path),
            |_| Some("hash-wide".to_string()),
            &mut cache,
            |_| image_dimensions(&wide),
        );
        assert_eq!(after, Some((384.0, 224.0)));
        assert_ne!(before, after);
        // The new content is now cached, so the loader is not called again.
        let repeated = cached_logo_dims(
            Some(path),
            |_| Some("hash-wide".to_string()),
            &mut cache,
            |_| panic!("cached logo dims should not reload"),
        );
        assert_eq!(repeated, Some((384.0, 224.0)));
    }

    #[test]
    fn query_logo_uses_real_image_dimensions_not_a_placeholder() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
        let logo_path = root.join("assets/images/theme_panel.png");
        let bytes = std::fs::read(logo_path).unwrap();
        let dims = image_dimensions(&bytes).unwrap();
        assert_eq!(dims, (384.0, 384.0));
        assert_ne!(dims.0 / dims.1, 4.0 / 3.0);
        let project = demo_project();
        let screens = demo_screens();
        let mut theme = Theme::default();
        theme.title.logo = Some("assets/images/theme_panel.png".into());
        theme.title.logo_positioning = Some(vn_core::theme::Positioning {
            anchor: vn_core::theme::DecorationAnchor::TopLeft,
            offset: vn_core::theme::Point { x: 20.0, y: 30.0 },
        });
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let real = visual_query(
            &theme,
            &project,
            Some(&screens),
            "title",
            "title",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            Some(dims),
        );
        let logo = real
            .elements
            .iter()
            .find(|e| e.id == "title.logo")
            .expect("real logo rect");
        assert_eq!(logo.rect, title_logo_area(&theme, &layout, dims).unwrap());
        let placeholder = visual_query(
            &theme,
            &project,
            Some(&screens),
            "title",
            "title",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            Some((4.0, 3.0)),
        );
        let fake = placeholder
            .elements
            .iter()
            .find(|e| e.id == "title.logo")
            .unwrap();
        assert_ne!(logo.rect, fake.rect);
        // No known dimensions -> no logo drawn, title text drawn instead (never a 4:3 guess).
        let unknown = visual_query(
            &theme,
            &project,
            Some(&screens),
            "title",
            "title",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        assert!(!unknown.elements.iter().any(|e| e.id == "title.logo"));
        assert!(unknown.elements.iter().any(|e| e.id == "title.title"));
    }

    #[test]
    fn save_grid_positioning_moves_cards_and_query_uses_the_same_geometry() {
        let project = demo_project();
        let screens = demo_screens();
        for scaling in [
            vn_core::theme::Scaling::Native,
            vn_core::theme::Scaling::Stretch,
            vn_core::theme::Scaling::Fit,
        ] {
            let mut base = Theme::default();
            base.screen.scaling = scaling;
            base.save_slots.pages.enabled = true;
            let viewport = (1280.0, 720.0);
            let layout = UiLayout::new(&base, viewport.0, viewport.1);
            let pages = crate::runtime::save_pages(&base);
            let page = crate::runtime::default_save_page(&base);
            let page_kind = pages[page.min(pages.len() - 1)];
            let slot_count = crate::runtime::page_slot_count(&base, page_kind);
            let default_geom = crate::ui_blocks::save_pages_geometry(
                layout.area,
                &layout,
                base.save_slots.columns,
                base.save_slots.rows,
                &base.save_slots.grid,
                pages.len(),
                slot_count,
            );
            let base_snap = visual_query(
                &base,
                &project,
                Some(&screens),
                "save",
                "save",
                viewport,
                VisualOp::Rects,
                None,
                None,
                None,
            );
            let base_slots = base_snap
                .elements
                .iter()
                .find(|e| e.id == "save.slots")
                .unwrap()
                .rect;
            assert_eq!(base_slots, union(&default_geom.cards));

            for (anchor, offset) in [
                (vn_core::theme::DecorationAnchor::TopLeft, (10.0, 20.0)),
                (vn_core::theme::DecorationAnchor::TopCenter, (0.0, 30.0)),
                (vn_core::theme::DecorationAnchor::TopRight, (-15.0, 25.0)),
                (vn_core::theme::DecorationAnchor::CenterLeft, (20.0, 0.0)),
                (vn_core::theme::DecorationAnchor::Center, (0.0, 0.0)),
                (vn_core::theme::DecorationAnchor::CenterRight, (-20.0, 10.0)),
                (vn_core::theme::DecorationAnchor::BottomLeft, (5.0, -25.0)),
                (vn_core::theme::DecorationAnchor::BottomCenter, (0.0, -15.0)),
                (
                    vn_core::theme::DecorationAnchor::BottomRight,
                    (-10.0, -20.0),
                ),
            ] {
                let positioning = vn_core::theme::Positioning {
                    anchor,
                    offset: vn_core::theme::Point {
                        x: offset.0,
                        y: offset.1,
                    },
                };
                let mut theme = base.clone();
                theme.save_slots.grid_positioning = Some(positioning.clone());
                let layout = UiLayout::new(&theme, viewport.0, viewport.1);
                let geom = crate::ui_blocks::save_pages_geometry_with_positioning(
                    layout.area,
                    &layout,
                    theme.save_slots.columns,
                    theme.save_slots.rows,
                    &theme.save_slots.grid,
                    pages.len(),
                    slot_count,
                    theme.save_slots.grid_positioning.as_ref(),
                );
                assert_eq!(
                    geom.grid_area,
                    placed_rect(
                        &layout,
                        &positioning,
                        default_geom.grid_area.w,
                        default_geom.grid_area.h
                    ),
                    "anchor {anchor:?}"
                );
                let snap = visual_query(
                    &theme,
                    &project,
                    Some(&screens),
                    "save",
                    "save",
                    viewport,
                    VisualOp::Rects,
                    None,
                    None,
                    None,
                );
                let slots = snap
                    .elements
                    .iter()
                    .find(|e| e.id == "save.slots")
                    .unwrap()
                    .rect;
                assert_eq!(slots, union(&geom.cards));
                assert!(slots.x >= layout.area.x - 0.01 && slots.y >= layout.area.y - 0.01);
                assert!(slots.x + slots.w <= layout.area.x + layout.area.w + 0.01);
                assert!(slots.y + slots.h <= layout.area.y + layout.area.h + 0.01);
            }
            // Clamp outside offset.
            let mut clamped = base.clone();
            clamped.save_slots.grid_positioning = Some(vn_core::theme::Positioning {
                anchor: vn_core::theme::DecorationAnchor::BottomRight,
                offset: vn_core::theme::Point {
                    x: 10_000.0,
                    y: 10_000.0,
                },
            });
            let layout = UiLayout::new(&clamped, viewport.0, viewport.1);
            let geom = crate::ui_blocks::save_pages_geometry_with_positioning(
                layout.area,
                &layout,
                clamped.save_slots.columns,
                clamped.save_slots.rows,
                &clamped.save_slots.grid,
                pages.len(),
                slot_count,
                clamped.save_slots.grid_positioning.as_ref(),
            );
            assert!(
                (geom.grid_area.x + geom.grid_area.w - (layout.area.x + layout.area.w)).abs()
                    < 0.01
            );
            assert!(
                (geom.grid_area.y + geom.grid_area.h - (layout.area.y + layout.area.h)).abs()
                    < 0.01
            );
        }
    }

    #[test]
    fn hotspot_rect_helpers_are_pure_and_scale_with_layout() {
        let mut theme = Theme::default();
        theme.screen.scaling = vn_core::theme::Scaling::Fit;
        let layout = UiLayout::new(&theme, 1000.0, 1000.0);
        let hint = crate::runtime::hotspots_ui::hint_button_rect(&theme, &layout);
        assert!(hint.x > 0.0 && hint.x < 1000.0);
        assert!(hint.w > 0.0 && hint.h > 0.0);
        let left = crate::runtime::hotspots_ui::arrow_rect(
            &theme,
            &layout,
            crate::runtime::hotspots_ui::ArrowDir::Left,
            (0.04, 0.5),
        );
        assert!(left.w > 0.0);
        assert!(left.x >= layout.area.x as f64 - 0.01);
    }

    #[test]
    fn layout_query_returns_letterbox_for_fit() {
        let mut theme = Theme::default();
        theme.screen.scaling = vn_core::theme::Scaling::Fit;
        let snap = visual_query(
            &theme,
            &demo_project(),
            None,
            "title",
            "title",
            (1000.0, 1000.0),
            VisualOp::Layout,
            None,
            None,
            None,
        );
        assert!(snap.layout.area.y > 0.0);
        assert!((snap.layout.area.w / snap.layout.area.h - 16.0 / 9.0).abs() < 0.01);
    }
    #[test]
    fn dialogue_name_query_uses_same_plate_geometry_and_fits_long_names() {
        let project = demo_project();
        let screens = demo_screens();
        let theme = Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap();
        let setup =
            crate::preview_states::setup_for_state(&project, PreviewGameState::Normal).unwrap();
        let speaker = match &setup.frame {
            PreviewFrame::Line(line) => line.speaker_name.clone().unwrap_or_default(),
            _ => panic!("demo preview normal should be a line"),
        };
        assert_eq!(speaker, "Анна");
        for viewport in [(1280.0, 720.0), (1024.0, 768.0), (1920.0, 1080.0)] {
            let layout = UiLayout::new(&theme, viewport.0, viewport.1);
            let box_rect = DialogueGeometry::new(&theme, &layout, true).box_rect;
            // Deterministic stand-in for font metrics: Cyrillic glyph advances.
            let measure = |text: &str| NameMetrics {
                width: text.chars().count() as f32 * 28.0,
                ascent: 20.0,
                descent: 7.0,
            };
            let snap = visual_query_with_name_measure(
                &theme,
                &project,
                Some(&screens),
                "game",
                "normal",
                viewport,
                VisualOp::Rects,
                None,
                None,
                None,
                Some(&measure),
                None,
                None,
            );
            let queried = snap
                .elements
                .iter()
                .find(|e| e.id == "game.dialogue.name")
                .expect("name plate rect")
                .rect;
            let max_text_w = dialogue_name_max_text_w(&theme, &layout, box_rect);
            let shown = fit_dialogue_name(&speaker, max_text_w, |text| measure(text).width);
            let expected = dialogue_name_geometry(&theme, &layout, box_rect, measure(&shown));
            assert_eq!(queried, expected.plate);
            assert!(queried.x >= box_rect.x);
            assert!(queried.x + queried.w <= box_rect.x + box_rect.w + 0.001);
            assert!(expected.text_x >= queried.x);
            assert!(expected.text_x + expected.text_w <= queried.x + queried.w + 0.001);
            assert!(expected.text_baseline_y - 20.0 >= queried.y);
            assert!(expected.text_baseline_y + 7.0 <= queried.y + queried.h + 0.001);

            // An absurdly wide name is clamped to the box/visible area; query
            // and draw geometry agree on the fitted (ellipsized) text metrics.
            let huge = |_text: &str| NameMetrics {
                width: 5000.0,
                ascent: 20.0,
                descent: 7.0,
            };
            let wide = visual_query_with_name_measure(
                &theme,
                &project,
                Some(&screens),
                "game",
                "normal",
                viewport,
                VisualOp::Rects,
                None,
                None,
                None,
                Some(&huge),
                None,
                None,
            );
            let wide_rect = wide
                .elements
                .iter()
                .find(|e| e.id == "game.dialogue.name")
                .unwrap()
                .rect;
            let shown_huge = fit_dialogue_name(&speaker, max_text_w, |text| huge(text).width);
            let wide_expected =
                dialogue_name_geometry(&theme, &layout, box_rect, huge(&shown_huge));
            assert_eq!(wide_rect, wide_expected.plate);
            assert!(wide_rect.x + wide_rect.w <= box_rect.x + box_rect.w + 0.001);
            assert!(
                wide_rect.w
                    <= dialogue_name_max_text_w(&theme, &layout, box_rect)
                        + ((10.0 + 2.0) * 2.0)
                        + 12.0
            );
        }
    }
    #[test]
    fn text_overlay_metrics_include_font_and_rich_spans() {
        let theme = Theme::default();
        let font = text_overlay_font(&theme, (960.0, 540.0));
        assert!(font.get("file").is_some());
        assert!(font["ascent"].as_f64().unwrap() > 0.0);
        assert!(font["baseline"].as_f64().unwrap() >= font["ascent"].as_f64().unwrap());
        let spans = text_overlay_spans("{b}Hi{/b} plain {color=#ff0000}red{/color}");
        assert!(spans.iter().any(|span| span["bold"] == true));
        assert!(spans.iter().any(|span| span["color"] == "#ff0000"));
        assert_eq!(
            spans
                .iter()
                .map(|s| s["text"].as_str().unwrap())
                .collect::<String>(),
            "Hi plain red"
        );
    }

    #[test]
    fn live_scene_sprite_patch_validates_and_applies_atomically() {
        use vn_core::story::{SpriteState, VisualState};
        let mut visual = VisualState::default();
        visual.show_sprite(
            "anna",
            SpriteState {
                expression: "neutral".into(),
                position: vn_core::model::Position::Preset(vn_core::model::PositionPreset::Center),
                scale: 1.0,
                asset: None,
            },
        );
        let patch = serde_json::json!({"sprites": {"anna": {"x": 0.25, "y": 0.4, "scale": 2.0}}});
        let parsed = validate_live_scene_patch(&visual, &patch).unwrap();
        apply_live_scene_patch(&mut visual, &parsed);
        let sprite = visual.sprite("anna").unwrap();
        assert_eq!(sprite.position.point(), (0.25, 0.4));
        assert_eq!(sprite.scale, 2.0);
        assert!(validate_live_scene_patch(
            &visual,
            &serde_json::json!({"sprites": {"anna": {"scale": 9.0}}})
        )
        .is_err());
        assert!(validate_live_scene_patch(
            &visual,
            &serde_json::json!({"sprites": {"bob": {"x": 0.5}}})
        )
        .is_err());
        assert!(validate_live_scene_patch(
            &visual,
            &serde_json::json!({"sprites": {"anna": {"bogus": 1}}})
        )
        .is_err());
        assert!(
            validate_live_scene_patch(&visual, &serde_json::json!({"camera": {"zoom": 2}}))
                .is_err()
        );
    }

    #[test]
    fn live_theme_patch_scope_rejects_unknown_paths() {
        assert!(validate_live_theme_patch(&serde_json::json!({"dialogue":{"box":{"positioning":{"anchor":"center","offset":{"x":2,"y":0}}}}})) .is_ok());
        assert!(validate_live_theme_patch(&serde_json::json!({"quick_bar":{"positioning":{"anchor":"bottom_center","offset":{"x":0,"y":0}}}})).is_ok());
        assert!(validate_live_theme_patch(
            &serde_json::json!({"dialogue":{"box":{"color":"#fff"}}})
        )
        .is_ok());
        assert!(
            validate_live_theme_patch(&serde_json::json!({"dialogue":{"text":{"size":99}}}))
                .is_err()
        );
        assert!(
            validate_live_theme_patch(&serde_json::json!({"strings":{"title":"hack"}})).is_err()
        );
        assert!(validate_live_theme_patch(&serde_json::json!({})).is_err());
        assert!(validate_live_theme_patch(&serde_json::json!({"dialogue":{"box":[1,2]}})).is_err());
    }

    fn game_sprite_query_rect_uses_shared_placement_and_camera_geometry() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
        let project = demo_project();
        let screens = demo_screens();
        let theme = Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap();
        let setup =
            crate::preview_states::setup_for_state(&project, PreviewGameState::Normal).unwrap();
        let sprites = setup.state.visual.sprites_in_draw_order();
        assert!(
            !sprites.is_empty(),
            "demo normal preview has a visible sprite"
        );
        let dims = |path: &str| -> Option<(f32, f32)> {
            let bytes = std::fs::read(root.join(path)).ok()?;
            image_dimensions(&bytes)
        };
        let bounds = |path: &str| -> Option<crate::layout::OpaqueBounds> {
            let bytes = std::fs::read(root.join(path)).ok()?;
            let image = macroquad::texture::Image::from_file_with_format(&bytes, None).ok()?;
            crate::sprite_bounds::image_opaque_bounds(
                &image.bytes,
                image.width as u32,
                image.height as u32,
            )
        };
        for viewport in [(1280.0, 720.0), (1024.0, 768.0), (1920.0, 1080.0)] {
            let snap = visual_query_with_name_measure(
                &theme,
                &project,
                Some(&screens),
                "game",
                "normal",
                viewport,
                VisualOp::Rects,
                None,
                None,
                None,
                None,
                Some(&dims),
                Some(&bounds),
            );
            let (bg_w, bg_h) = setup
                .state
                .visual
                .background
                .as_deref()
                .and_then(dims)
                .unwrap_or((viewport.0, viewport.1));
            let (world_w, world_h) = crate::hotspots::cover_world(
                bg_w as f64,
                bg_h as f64,
                viewport.0 as f64,
                viewport.1 as f64,
            );
            let camera = crate::camera::clamp_to_view(
                setup.state.visual.camera,
                bg_w as f64,
                bg_h as f64,
                viewport.0 as f64,
                viewport.1 as f64,
            );
            for (id, sprite) in &sprites {
                let asset = sprite.asset.as_deref().unwrap();
                let (iw, ih) = dims(asset).unwrap();
                let base = crate::layout::sprite_stage_rect(
                    viewport.0,
                    viewport.1,
                    iw / ih,
                    &sprite.position,
                    sprite.scale,
                );
                let expected = crate::layout::sprite_camera_rect(
                    base,
                    viewport.0,
                    viewport.1,
                    world_w as f32,
                    world_h as f32,
                    camera,
                );
                let element = snap
                    .elements
                    .iter()
                    .find(|e| e.id == format!("game.sprite.{id}"))
                    .unwrap_or_else(|| panic!("missing game.sprite.{id}"));
                assert_eq!(element.rect, expected, "sprite {id} viewport {viewport:?}");
                let bounds = bounds(asset).expect("opaque bounds for demo sprite");
                assert_eq!(
                    element.visible_rect,
                    Some(crate::layout::sprite_visible_rect(expected, bounds)),
                    "visible_rect {id} viewport {viewport:?}"
                );
                assert!(element.visible_rect.unwrap().w <= expected.w + 0.001);
                assert!(element.visible_rect.unwrap().h <= expected.h + 0.001);
                let json: serde_json::Value =
                    serde_json::from_str(&visual_response_json(&theme, &snap, 1, "elements", 1))
                        .unwrap();
                let json_element = json["elements"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|value| value["id"] == format!("game.sprite.{id}"))
                    .unwrap();
                let visible = &json_element["visible_rect"];
                let full = &json_element["rect"];
                assert!(visible["x"].as_f64().unwrap() >= full["x"].as_f64().unwrap() - 1e-4);
                assert!(visible["y"].as_f64().unwrap() >= full["y"].as_f64().unwrap() - 1e-4);
                assert!(
                    visible["x"].as_f64().unwrap() + visible["w"].as_f64().unwrap()
                        <= full["x"].as_f64().unwrap() + full["w"].as_f64().unwrap() + 1e-4
                );
            }
        }
    }

    #[test]
    fn live_theme_patch_applies_and_rejects_bad_patches_without_mutating() {
        let theme = Theme::default();
        let base_color = theme.dialogue.r#box.color.clone();
        let next = merge_theme_patch(
            &theme,
            &serde_json::json!({"dialogue": {"box": {"color": "#112233"}}}),
        )
        .unwrap();
        assert_eq!(next.dialogue.r#box.color, "#112233");
        assert_eq!(theme.dialogue.r#box.color, base_color);
        assert!(merge_theme_patch(
            &theme,
            &serde_json::json!({"dialogue": {"box": {"color": 42}}})
        )
        .is_err());
        assert!(
            merge_theme_patch(&theme, &serde_json::json!({"unknown_section": {"x": 1}})).is_err()
        );
        assert!(merge_theme_patch(&theme, &serde_json::json!("not-an-object")).is_err());
        assert_eq!(theme.dialogue.r#box.color, base_color);
    }

    #[test]
    fn hide_text_resets_for_a_fresh_preview_load() {
        reset_text_hidden();
        assert!(!text_hidden());
        set_text_hidden(true);
        assert!(text_hidden());
        // A preview reload re-instantiates wasm (the atomic starts false);
        // bundle swap / still-swap call this reset without a reload.
        reset_text_hidden();
        assert!(!text_hidden());
    }
}
