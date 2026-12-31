//! Pure visual-query geometry shared by native tests and the preview-only wasm
//! bridge. Every rectangle here comes from the same geometry helpers used by
//! drawing and hit-testing; the editor never re-implements layout.

use std::sync::atomic::{AtomicU64, Ordering};

use crate::layout::{
    dialogue_name_geometry, dialogue_name_max_text_w, fit_dialogue_name, placed_rect, Area,
    NameMetrics, UiLayout,
};
use crate::preview_states::{PreviewFrame, PreviewGameState};
use crate::stage::{choice_field, origin_step, ShownChoice, StageFrame, StagePart, StageView};
use vn_core::screens::Screens;
use vn_core::theme::Theme;
use vn_core::Project;

static TEXT_HIDDEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Whether the editor asked the preview player to hide its own dialogue text
/// (the editor draws its own text field there; preview-only).
pub fn text_hidden() -> bool {
    TEXT_HIDDEN.load(std::sync::atomic::Ordering::Relaxed)
}

/// Reset the preview-only text-hide flag (tests / preview reload).
pub fn set_text_hidden(hidden: bool) {
    TEXT_HIDDEN.store(hidden, std::sync::atomic::Ordering::Relaxed);
}

/// Reset the hide-text flags (the line and any answer) for a fresh preview
/// load.
pub fn reset_text_hidden() {
    set_text_hidden(false);
    set_hidden_choice(None);
}

static HIDDEN_CHOICE: std::sync::atomic::AtomicUsize =
    std::sync::atomic::AtomicUsize::new(usize::MAX);

/// The answer whose words the editor types over its button (preview-only):
/// the player draws that button without its label.
pub fn hidden_choice() -> Option<usize> {
    match HIDDEN_CHOICE.load(std::sync::atomic::Ordering::Relaxed) {
        usize::MAX => None,
        index => Some(index),
    }
}

pub fn set_hidden_choice(index: Option<usize>) {
    HIDDEN_CHOICE.store(
        index.unwrap_or(usize::MAX),
        std::sync::atomic::Ordering::Relaxed,
    );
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
    /// Click/hover target when it is larger than `rect` (a thin line); `rect`
    /// stays the drawn shape the selection frame outlines.
    pub hit_rect: Option<Area>,
    /// The box the element's placement (anchor + offset) positions, when the
    /// frame differs from it: a text's frame is its glyphs, while its place is
    /// the layout box above the baseline. Editor drags convert through it.
    pub place_rect: Option<Area>,
    /// The part of the screen the theme's `position` is counted in, when that
    /// is not all of it (answers beside the line they answer).
    pub room_rect: Option<Area>,
    /// Per-item row rectangles for list elements whose content is edited by
    /// item (`help.rows`), in order; the element frame stays the union.
    pub item_rects: Option<Vec<Area>>,
    /// The list section the item rectangles belong to (the help tab).
    pub item_section: Option<usize>,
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
    /// Step of `scene_id` that set this element; `None` when no step of the
    /// scene did (then `scene_id` is still the scene on screen).
    pub step_id: Option<String>,
    /// Field of that step (or of the scene, e.g. `exit.options[0].text`).
    pub field: Option<String>,
    /// An answer that its condition hides from the player at this moment; only
    /// the editing frame draws it (dimmed).
    pub condition_hides: bool,
    /// Current values of the fields an editor drag changes.
    pub values: Option<serde_json::Value>,
}

/// The texts whose real size the geometry needs, each in its own font and size:
/// those `draw_title` writes, and a menu's heading and hint.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TitleText {
    Title,
    Subtitle,
    Version,
    MenuHeading,
    MenuHint,
}

/// What the running player adds to the pure geometry. Everything is optional so
/// native tests can leave out what they do not need.
// The callbacks are spelled out where they are used; aliases would only rename them.
#[allow(clippy::type_complexity)]
#[derive(Clone, Copy, Default)]
pub struct QueryEnv<'a> {
    /// The story on screen. Without it the preview state is simulated from the
    /// start of the project.
    pub view: Option<&'a StageView>,
    pub measure_name: Option<&'a dyn Fn(&str) -> NameMetrics>,
    /// Width, ascent and descent of a title-screen text in the font and size
    /// `draw_title` uses, so its frame encloses the drawn glyphs.
    pub measure_title_text: Option<&'a dyn Fn(TitleText, &str) -> NameMetrics>,
    /// How wide a quick-menu word is at a letter size (`layout::quick_row`).
    pub measure_quick: Option<&'a dyn Fn(&str, u16) -> f32>,
    /// Logical size of an image or animation asset.
    pub asset_dims: Option<&'a dyn Fn(&str) -> Option<(f32, f32)>>,
    pub sprite_bounds: Option<&'a dyn Fn(&str) -> Option<crate::layout::OpaqueBounds>>,
    /// Size of the picture last drawn for an insert id.
    pub insert_dims: Option<&'a dyn Fn(&str) -> Option<(f32, f32)>>,
    /// Credits entry rectangles per part, from the running preview's layout.
    pub credit_blocks: Option<&'a [Vec<Area>]>,
    /// Tab label widths measured with the running player's fonts, as
    /// `screens_ui::draw_extras` measures them. Without it the query falls
    /// back to a deterministic estimate (unit tests without a player).
    pub extras_tab_widths: Option<&'a [f32]>,
    /// The answer buttons on show, grown to their words. Without them, or for
    /// another choice, every answer counts as one row.
    pub choice_areas: Option<&'a [Area]>,
    /// The line the choice on show answers, when it stands beside the answers
    /// (`choices.keep_last_line`).
    pub question: Option<&'a QuestionBox>,
}

/// Where the line a choice answers is on show, and the step it comes from.
#[derive(Clone, Debug, PartialEq)]
pub struct QuestionBox {
    pub area: Area,
    /// The free part of the screen the answers are placed in.
    pub room: Area,
    pub scene: String,
    pub step: String,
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

/// Where the logo ends for the subtitle under it: with its reflection, if any.
pub fn title_logo_bottom(theme: &Theme, layout: &UiLayout, logo: Area) -> f32 {
    let reflection = &theme.title.logo_reflection;
    if reflection.enabled {
        let mirrored = crate::ui_blocks::reflection_rect(logo, reflection, layout);
        mirrored.y + mirrored.h
    } else {
        logo.y + logo.h
    }
}

/// What the title buttons must not cover (`title_stack`): the logo with its
/// reflection or the title, the subtitle and the divider, as `draw_title`
/// draws them. Empty texts and parts that are off don't count.
#[allow(clippy::type_complexity)]
pub fn title_heading(
    theme: &Theme,
    project_title: &str,
    layout: &UiLayout,
    logo_dims: Option<(f32, f32)>,
    measure: Option<&dyn Fn(TitleText, &str) -> NameMetrics>,
) -> crate::title_stack::TitleHeading {
    let mut blocks = Vec::new();
    let mut add_text = |kind: TitleText, text: &str, size: f32, place: &dyn Fn(f32) -> Area| {
        if text.trim().is_empty() {
            return;
        }
        let (width, metrics) = title_text_metrics(measure, kind, text, label_width(text, size));
        let layout_box = place(width);
        blocks.push(metrics.map_or(layout_box, |m| text_ink_area(layout_box, size, m)));
    };
    let logo = logo_dims.and_then(|dims| title_logo_area(theme, layout, dims));
    let logo_bottom = logo.map(|area| title_logo_bottom(theme, layout, area));
    if logo.is_none() {
        let size = layout.font_size(theme.title.title_text.size) as f32;
        add_text(TitleText::Title, project_title, size, &|width| {
            title_text_area(theme, project_title, layout, width, size)
        });
    }
    let size = layout.font_size(theme.title.subtitle_text.size) as f32;
    add_text(
        TitleText::Subtitle,
        &theme.strings.title.subtitle,
        size,
        &|width| title_subtitle_area(theme, layout, logo_bottom, width, size),
    );
    if let (Some(area), Some(bottom)) = (logo, logo_bottom) {
        blocks.push(Area {
            h: bottom - area.y,
            ..area
        });
    }
    crate::title_stack::TitleHeading {
        blocks,
        divider: title_divider_area(theme, layout),
    }
}

/// The line under a menu's heading, as wide as the screen.
pub fn menu_line_area(layout: &UiLayout) -> Area {
    let area = layout.area;
    Area {
        x: area.x,
        y: area.y + area.h * 0.12,
        w: area.w,
        h: 1.0,
    }
}

/// The room of the save and load screens' slot list: under the heading and its
/// line, and above the hint (`slot_list`). `load` picks the screen's texts.
#[allow(clippy::type_complexity)]
pub fn slots_room(
    theme: &Theme,
    layout: &UiLayout,
    load: bool,
    measure: Option<&dyn Fn(TitleText, &str) -> NameMetrics>,
) -> crate::slot_list::MenuRoom {
    let strings = &theme.strings;
    let (heading, hint) = if load {
        (&strings.headings.load_game, &strings.hints.load)
    } else {
        (&strings.headings.save_game, &strings.hints.save)
    };
    let area = layout.area;
    // The letters from their top to their bottom, for a text on `baseline`.
    let ink = |kind: TitleText, text: &str, size: f64, baseline: f32| {
        let size = layout.font_size(size) as f32;
        let metrics = measure.map_or(
            NameMetrics {
                width: label_width(text, size),
                ascent: size,
                descent: size * 0.25,
            },
            |measure| measure(kind, text),
        );
        Area {
            x: area.x + (area.w - metrics.width) * 0.5,
            y: baseline - metrics.ascent,
            w: metrics.width.max(1.0),
            h: (metrics.ascent + metrics.descent).max(1.0),
        }
    };
    let mut blocks = vec![menu_line_area(layout)];
    if !heading.trim().is_empty() {
        let size = theme.menus.heading.size;
        let baseline = area.y + area.h * 0.1;
        blocks.push(ink(TitleText::MenuHeading, heading, size, baseline));
    }
    let end = area.y + area.h;
    let back = slots_back_area(theme, layout);
    let bottom = if let Some(back) = back {
        back.y - layout.h(SLOTS_BACK_GAP)
    } else if hint.trim().is_empty() {
        end - layout.h(crate::runtime::MENU_SCREEN_MARGIN)
    } else {
        let size = theme.menus.hint.size;
        let baseline = end - layout.h(24.0);
        ink(TitleText::MenuHint, hint, size, baseline).y
            - layout.h(crate::runtime::MENU_TEXT_MARGIN)
    };
    crate::slot_list::MenuRoom {
        heading: crate::title_stack::TitleHeading {
            blocks,
            divider: None,
        },
        bottom,
        closed: back.is_some(),
    }
}

/// Space between the slots and the Back button: one and a half of the usual one
/// between two slots, so that it doesn't look like one more slot. All nine slots
/// of a new project still fit above it.
pub(crate) const SLOTS_BACK_GAP: f64 = 18.0;

/// The Back button of the save and load screens (`save_slots.back_button`):
/// above the hint and as wide as the list.
/// Drawing, hit-test, focus and the editor's frames use it.
pub fn slots_back_area(theme: &Theme, layout: &UiLayout) -> Option<Area> {
    if !theme.save_slots.back_button {
        return None;
    }
    let area = layout.area;
    let h = layout.h(40.0);
    let w = (area.w * 0.7).min(layout.w(820.0));
    let hint = layout.font_size(theme.menus.hint.size) as f32;
    let hint_top = area.y + area.h - layout.h(24.0) - hint;
    Some(Area {
        x: area.x + (area.w - w) * 0.5,
        y: hint_top - layout.h(crate::runtime::MENU_TEXT_MARGIN) - h,
        w,
        h,
    })
}

/// The save and load screens with pages: cards, arrows and page numbers, above
/// the Back button when there is one.
pub fn slot_pages(
    theme: &Theme,
    layout: &UiLayout,
    pages: usize,
    slots_on_page: usize,
) -> crate::ui_blocks::SavePagesGeometry {
    let slots = &theme.save_slots;
    let above = slots_back_area(theme, layout).map(|back| back.y - layout.h(SLOTS_BACK_GAP));
    crate::ui_blocks::save_pages_geometry_with_positioning(
        layout.area,
        layout,
        slots.columns,
        slots.rows,
        &slots.grid,
        pages,
        slots_on_page,
        slots.grid_positioning.as_ref(),
        above,
    )
}

/// The title divider line: full stage width, `y_pct` down the stage,
/// `thickness_px` reference pixels thick. `None` when it is not drawn (see
/// `TitleDivider::visible`). Shared by `draw_title` and the query.
pub fn title_divider_area(theme: &Theme, layout: &UiLayout) -> Option<Area> {
    let divider = &theme.title.divider;
    if !divider.visible(theme.title.logo_reflection.enabled) {
        return None;
    }
    let area = layout.area;
    Some(Area {
        x: area.x,
        y: area.y + area.h * (divider.y_pct / 100.0) as f32,
        w: area.w,
        h: layout.h(divider.thickness_px),
    })
}

/// Smallest click target for a thin element, in reference pixels.
pub const MIN_HIT_HEIGHT_PX: f64 = 12.0;

/// The click/hover target of a thin drawn rectangle: grown vertically to at
/// least `min_h`, centred on the drawn shape. Taller shapes are unchanged.
pub fn hit_area(drawn: Area, min_h: f32) -> Area {
    if drawn.h >= min_h {
        return drawn;
    }
    Area {
        x: drawn.x,
        y: drawn.y + (drawn.h - min_h) * 0.5,
        w: drawn.w,
        h: min_h,
    }
}

/// The drawn glyphs of a one-line text whose layout box puts the baseline at
/// `layout_box.y + font_size` (`draw_title`): from the tallest capital to the
/// lowest descender of the font, as wide as the measured text.
pub fn text_ink_area(layout_box: Area, font_size: f32, metrics: NameMetrics) -> Area {
    let baseline = layout_box.y + font_size;
    Area {
        x: layout_box.x,
        y: baseline - metrics.ascent,
        w: metrics.width.max(1.0),
        h: (metrics.ascent + metrics.descent).max(1.0),
    }
}

/// The text of the title screen's version label.
pub fn version_text() -> String {
    format!("v{}", env!("CARGO_PKG_VERSION"))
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

#[allow(clippy::too_many_arguments)]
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
    let source = if id.starts_with("game.hotspots.shape.") {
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
        hit_rect: None,
        place_rect: None,
        room_rect: None,
        item_rects: None,
        item_section: None,
        shape: None,
        points: None,
        z,
        interactive: true,
        disabled: false,
        source,
        move_kind,
        resize_kind,
        child_of: child_of.map(str::to_string),
        condition_hides: false,
        scene_id: None,
        step_id: None,
        field: None,
        values: None,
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
    point_in_rect(element.hit_rect.unwrap_or(element.rect), x, y)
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

/// Push a title-screen text: its frame is the drawn glyphs, its place the
/// layout box (`place_rect`) the theme's positioning moves.
#[allow(clippy::too_many_arguments)]
fn push_title_text(
    out: &mut Vec<VisualElementRect>,
    id: &str,
    layout_box: Area,
    font_size: f32,
    metrics: Option<NameMetrics>,
    theme: &Theme,
    screens: Option<&Screens>,
    screen: &str,
    state: &str,
) {
    let frame = metrics.map_or(layout_box, |m| text_ink_area(layout_box, font_size, m));
    push(out, id, frame, theme, screens, screen, state, None);
    if frame != layout_box {
        if let Some(last) = out.last_mut() {
            last.place_rect = Some(layout_box);
        }
    }
}

/// The text's metrics from the running player. Without them (native tests)
/// the width is estimated and the frame stays the layout box.
#[allow(clippy::type_complexity)]
fn title_text_metrics(
    measure: Option<&dyn Fn(TitleText, &str) -> NameMetrics>,
    kind: TitleText,
    text: &str,
    estimated_width: f32,
) -> (f32, Option<NameMetrics>) {
    match measure.map(|m| m(kind, text)) {
        Some(metrics) => (metrics.width, Some(metrics)),
        None => (estimated_width, None),
    }
}

#[allow(clippy::type_complexity)]
#[allow(clippy::too_many_arguments)]
fn title_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    project: &Project,
    screens: Option<&Screens>,
    layout: &UiLayout,
    logo_dims: Option<(f32, f32)>,
    measure: Option<&dyn Fn(TitleText, &str) -> NameMetrics>,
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
    // The divider goes under the logo, the title and the subtitle: its click
    // target is wider than the line (`hit_area`), and that band must not take
    // a click on their text (`ElementAt` picks the topmost).
    if let Some(area) = title_divider_area(theme, layout) {
        push(
            out,
            "title.divider",
            area,
            theme,
            screens,
            screen,
            state,
            None,
        );
        if let Some(last) = out.last_mut() {
            last.hit_rect = Some(hit_area(area, layout.h(MIN_HIT_HEIGHT_PX)));
        }
    }
    let logo_bottom =
        if let Some(area) = logo_dims.and_then(|dims| title_logo_area(theme, layout, dims)) {
            push(out, "title.logo", area, theme, screens, screen, state, None);
            Some(title_logo_bottom(theme, layout, area))
        } else {
            let size = layout.font_size(theme.title.title_text.size) as f32;
            let text = &project.meta.title;
            let (width, metrics) =
                title_text_metrics(measure, TitleText::Title, text, label_width(text, size));
            let area = title_text_area(theme, text, layout, width, size);
            push_title_text(
                out,
                "title.title",
                area,
                size,
                metrics,
                theme,
                screens,
                screen,
                state,
            );
            None
        };
    let sub_size = layout.font_size(theme.title.subtitle_text.size) as f32;
    let subtitle = &theme.strings.title.subtitle;
    let (sub_width, sub_metrics) = title_text_metrics(
        measure,
        TitleText::Subtitle,
        subtitle,
        label_width(subtitle, sub_size),
    );
    push_title_text(
        out,
        "title.subtitle",
        title_subtitle_area(theme, layout, logo_bottom, sub_width, sub_size),
        sub_size,
        sub_metrics,
        theme,
        screens,
        screen,
        state,
    );
    let actions = crate::runtime::title_actions(theme, true, true, screens);
    let heading = title_heading(theme, &project.meta.title, layout, logo_dims, measure);
    let rects = crate::runtime::title_rects(theme, layout, actions.len(), &heading);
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
    let version_size = layout.font_size(theme.title.version_label.style.size) as f32;
    let (version_width, version_metrics) =
        title_text_metrics(measure, TitleText::Version, &version_text(), 42.0);
    if let Some(area) = title_version_area(theme, layout, version_width, version_size) {
        push_title_text(
            out,
            "title.version_label",
            area,
            version_size,
            version_metrics,
            theme,
            screens,
            screen,
            state,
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
    visual_state: &str,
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
    let entry_index = visual_state
        .strip_prefix("entry.")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    let chosen = screens.and_then(|s| {
        let index = crate::runtime::screens_ui::splash_preview_entry(s.splash.len(), entry_index);
        s.splash.get(index)
    });
    if let Some(entry) = chosen {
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

/// Background, characters, inserts and the camera frame, back to front with the
/// same geometry the world is drawn with. The camera comes first and is not
/// clickable: its frame always fills the stage.
fn story_elements(
    out: &mut Vec<VisualElementRect>,
    project: &Project,
    layout: &UiLayout,
    state: &str,
    view: &StageView,
    env: QueryEnv,
) {
    let visual = &view.visual;
    let sw = layout.window_w.max(1.0);
    let sh = layout.window_h.max(1.0);
    let dims = |path: &str| env.asset_dims.and_then(|dims| dims(path));
    let (bg_w, bg_h) = visual
        .background
        .as_deref()
        .and_then(dims)
        .unwrap_or((sw, sh));
    let (world_w, world_h) =
        crate::hotspots::cover_world(bg_w as f64, bg_h as f64, sw as f64, sh as f64);
    let (world_w, world_h) = (world_w as f32, world_h as f32);
    let camera = crate::camera::clamp_to_view(
        visual.camera,
        bg_w as f64,
        bg_h as f64,
        sw as f64,
        sh as f64,
    );
    let mut add = |id: String,
                   kind: &str,
                   part: StagePart,
                   rect: Area,
                   visible_rect: Option<Area>,
                   (move_kind, resize_kind): (&'static str, &'static str),
                   field: Option<&str>,
                   values: serde_json::Value| {
        let z = out.len();
        out.push(VisualElementRect {
            id,
            kind: kind.to_string(),
            screen: "game".to_string(),
            state: state.to_string(),
            rect,
            visible_rect,
            hit_rect: None,
            place_rect: None,
            room_rect: None,
            item_rects: None,
            item_section: None,
            shape: None,
            points: None,
            z,
            interactive: part != StagePart::Camera,
            disabled: false,
            source: "scene",
            move_kind,
            resize_kind,
            child_of: None,
            condition_hides: false,
            scene_id: Some(view.scene.clone()),
            step_id: origin_step(project, view, part),
            field: field.map(str::to_string),
            values: Some(values),
        });
    };
    let frame = crate::layout::camera_frame(sw, sh, world_w, world_h, camera);
    add(
        "game.camera".into(),
        "camera",
        StagePart::Camera,
        Area {
            x: 0.0,
            y: 0.0,
            w: sw,
            h: sh,
        },
        None,
        ("scene", "scene"),
        None,
        serde_json::json!({
            "zoom": visual.camera.zoom,
            "x": visual.camera.x,
            "y": visual.camera.y,
            "frame": {"x": frame.x, "y": frame.y, "w": frame.w, "h": frame.h},
        }),
    );
    if let Some(asset) = &visual.background {
        add(
            "game.background".into(),
            "background",
            StagePart::Background,
            crate::layout::background_rect(sw, sh, world_w, world_h, camera),
            None,
            ("none", "none"),
            Some("asset"),
            serde_json::json!({ "asset": asset }),
        );
    }
    for (character, sprite) in visual.sprites_in_draw_order() {
        let Some(asset) = sprite.asset.as_deref() else {
            continue;
        };
        let aspect = dims(asset)
            .filter(|(_, h)| *h > 0.0)
            .map_or(0.5, |(w, h)| w / h);
        let base = crate::layout::sprite_stage_rect(sw, sh, aspect, &sprite.position, sprite.scale);
        let rect = crate::layout::sprite_camera_rect(base, sw, sh, world_w, world_h, camera);
        let visible = env
            .sprite_bounds
            .and_then(|bounds| bounds(asset))
            .map(|bounds| crate::layout::sprite_visible_rect(rect, bounds));
        let (x, y) = sprite.position.point();
        add(
            format!("game.sprite.{character}"),
            "sprite",
            StagePart::Sprite(character),
            rect,
            visible,
            ("scene", "scene"),
            Some("position"),
            serde_json::json!({ "x": x, "y": y, "scale": sprite.scale }),
        );
    }
    for id in crate::inserts::insert_draw_order(visual) {
        let insert = &visual.inserts[id];
        let image = env
            .insert_dims
            .and_then(|dims| dims(id))
            .or_else(|| insert.asset.as_deref().and_then(dims));
        // A picture that could not be loaded is not drawn either.
        let Some(image) = image else {
            continue;
        };
        add(
            // `game.insert.<id>` is the theme's insert *style* with that id.
            format!("game.scene_insert.{id}"),
            "scene_insert",
            StagePart::Insert(id),
            crate::inserts::insert_rect(insert, image, (0.0, 0.0, 1.0), sw, sh),
            None,
            ("scene", "none"),
            Some("position"),
            serde_json::json!({ "x": insert.position.x, "y": insert.position.y }),
        );
    }
}

fn mark_story_field(
    out: &mut [VisualElementRect],
    view: &StageView,
    step_id: Option<String>,
    field: String,
) {
    if let Some(element) = out.last_mut() {
        element.scene_id = Some(view.scene.clone());
        element.step_id = step_id;
        element.field = Some(field);
    }
}

/// The simulated preview state as a stage view (no running story).
fn simulated_view(project: &Project, state: PreviewGameState) -> Option<StageView> {
    let setup = crate::preview_states::setup_for_state(project, state).ok()?;
    let frame = match &setup.frame {
        PreviewFrame::Line(line) => StageFrame::Line {
            speaker_name: line.speaker_name.clone(),
            caption: line.presentation == vn_core::model::LinePresentation::Caption,
            caption_style: line.caption_style.clone(),
            lines: 1,
        },
        PreviewFrame::Choice(options) => StageFrame::Choice(
            setup
                .state
                .pending
                .as_ref()
                .map(ShownChoice::from_pending)
                .unwrap_or_else(|| ShownChoice {
                    options: (0..options.len()).collect(),
                    ..Default::default()
                }),
        ),
        PreviewFrame::End { .. } => StageFrame::End,
    };
    Some(StageView::from_state(&setup.state, frame))
}

#[allow(clippy::too_many_arguments)]
fn game_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    project: &Project,
    screens: Option<&Screens>,
    layout: &UiLayout,
    state: &str,
    env: QueryEnv,
) {
    let screen = "game";
    let measure_name = env.measure_name;
    let game_state = PreviewGameState::from_id(state).unwrap_or(PreviewGameState::Normal);
    let state_name = game_state.id();
    let simulated = match env.view {
        Some(_) => None,
        None => simulated_view(project, game_state),
    };
    let view = env.view.or(simulated.as_ref());
    let mut speaker_name: Option<String> = None;
    let mut line_len = 0usize;
    let mut caption_line: Option<(usize, Option<String>)> = None;
    let mut choice: Option<&ShownChoice> = None;
    let mut is_line = false;
    if let Some(view) = view {
        story_elements(out, project, layout, state_name, view, env);
        match &view.frame {
            StageFrame::Line {
                speaker_name: name,
                caption: false,
                lines,
                ..
            } => {
                is_line = true;
                speaker_name = name.clone();
                line_len = *lines;
            }
            StageFrame::Line {
                caption: true,
                caption_style,
                lines,
                ..
            } => {
                caption_line = Some((*lines, caption_style.clone()));
            }
            StageFrame::Choice(shown) => choice = Some(shown),
            _ => {}
        }
    }
    let speaker = speaker_name.is_some();
    let choice_count = choice.map_or(0, |choice| choice.options.len());
    let line_step = view.and_then(|view| origin_step(project, view, StagePart::Line));
    if choice_count > 0 {
        let shown = env.choice_areas.filter(|areas| areas.len() == choice_count);
        let areas: Vec<Area> = shown.map_or_else(
            || {
                let rects = crate::runtime::choice_rects(theme, layout, choice_count);
                rects.iter().map(|r| rect_from_mq(*r)).collect()
            },
            <[Area]>::to_vec,
        );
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
            if let Some(element) = out.last_mut() {
                element.room_rect = env.question.map(|question| question.room);
            }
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
                if let (Some(view), Some(choice)) = (view, choice) {
                    let option = choice.options[i];
                    let (step, field) = choice_field(project, view, option);
                    mark_story_field(out, view, step, field);
                    if let Some(element) = out.last_mut() {
                        element.condition_hides = choice.hidden.contains(&option);
                    }
                }
            }
        }
    }
    if let Some(question) = env.question.filter(|_| choice_count > 0) {
        // Its words belong to the line's own moment: nothing is moved or typed
        // here, the editor only leads there.
        push(
            out,
            "game.question",
            question.area,
            theme,
            screens,
            screen,
            state_name,
            None,
        );
        if let Some(element) = out.last_mut() {
            element.source = "scene";
            element.scene_id = Some(question.scene.clone());
            element.step_id = Some(question.step.clone());
            element.field = Some("text".into());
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
            if let Some(view) = view {
                mark_story_field(out, view, line_step.clone(), "text".into());
            }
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
                if let Some(view) = view {
                    mark_story_field(out, view, line_step.clone(), "speaker".into());
                }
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
            if let Some(view) = view {
                mark_story_field(out, view, line_step.clone(), "text".into());
            }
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
    } else if let Some((lines, caption_style)) = caption_line {
        let geometry = crate::runtime::caption_text_geometry(
            theme,
            layout,
            caption_style.as_deref(),
            lines,
            layout.window_w.max(1.0),
            layout.window_h.max(1.0),
            1,
        );
        push(
            out,
            "game.dialogue.caption",
            geometry.rect,
            theme,
            screens,
            screen,
            state_name,
            None,
        );
        if let Some(view) = view {
            mark_story_field(out, view, line_step.clone(), "text".into());
        }
    }
    // Quick bar: only the buttons the player draws (enabled, not hidden mode,
    // show: true, and not the actions drawn elsewhere).
    let buttons = crate::runtime::quick_buttons(theme);
    if theme.quick_bar.mode == vn_core::theme::QuickMode::Inline && !buttons.is_empty() {
        let areas = match env.measure_quick {
            Some(measure) => {
                let words = crate::runtime::quick_words(theme);
                crate::layout::quick_row(theme, layout, &words, measure).rects
            }
            None => crate::layout::quick_menu_rects(theme, layout, buttons.len()),
        };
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
            if let Some(last) = out.last_mut() {
                last.item_rects = Some(areas.clone());
            }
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
    } else if theme.quick_bar.mode == vn_core::theme::QuickMode::Drawer && !buttons.is_empty() {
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
        if let Some(last) = out.last_mut() {
            last.item_rects = Some(geometry.items.clone());
        }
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

fn menu_text_areas(theme: &Theme, layout: &UiLayout) -> (Area, Area) {
    (
        crate::runtime::menu_heading_area(theme, layout),
        crate::runtime::menu_hint_area(theme, layout),
    )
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
    let (heading, hint) = menu_text_areas(theme, layout);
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
    // Pause draws no hint line; Backlog draws `strings.hints.backlog` at the
    // bottom. Only report the hint when it is on screen (#7x5f9aki).
    if screen == "backlog" {
        push(out, "menus.hint", hint, theme, screens, screen, state, None);
    }
    if button_count > 0 {
        let rects = if screen == "pause" {
            crate::runtime::pause_menu_rects(theme, layout, button_count)
        } else {
            crate::runtime::menu_rects(layout, button_count)
        };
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
    let tab_count = crate::options::resolve_layout(theme).0.len();
    let active_tab = crate::runtime::settings_tab_index(tab_count);
    let geom = crate::options::options_geometry(theme, layout, active_tab);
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
        if let Some(last) = out.last_mut() {
            last.item_rects = Some(tab_areas);
        }
    }
    // Group ids match vn-core's `option_group_elements` (`options.group.<group.id>`).
    // The built-in layout has no theme groups, so its rows have no group area.
    let (_, _, custom) = crate::options::resolve_layout(theme);
    for group in &geom.groups {
        let rows: Vec<Area> = group.rows.iter().map(|r| r.rect).collect();
        if rows.is_empty() {
            continue;
        }
        let group_id = custom.then(|| options_group_id(&group.id));
        if let Some(id) = &group_id {
            // The title and the rows: a click on the title picks the group.
            let mut area = rows.clone();
            area.push(group.title);
            push(out, id, union(&area), theme, screens, screen, state, None);
        }
        for row in &group.rows {
            push(
                out,
                &format!("options.widget.{}", row.setting.id),
                row.rect,
                theme,
                screens,
                screen,
                state,
                group_id.as_deref(),
            );
        }
    }
}

/// The visual element id of a settings-screen group, as vn-core names it.
fn options_group_id(group_id: &str) -> String {
    format!("options.group.{group_id}")
}

#[allow(clippy::type_complexity)]
fn save_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
    screen: &str,
    measure: Option<&dyn Fn(TitleText, &str) -> NameMetrics>,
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
    let (heading, hint) = menu_text_areas(theme, layout);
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
    if let Some(back) = slots_back_area(theme, layout) {
        let id = "menus.buttons";
        push(out, id, back, theme, screens, screen, state, None);
    }
    if !theme.save_slots.pages.enabled {
        slots_without_pages(out, theme, screens, layout, screen, measure);
        return;
    }
    let pages = crate::runtime::save_pages(theme);
    let page = crate::runtime::default_save_page(theme);
    let page_kind = pages.get(page.min(pages.len().saturating_sub(1))).copied();
    let slot_count = page_kind
        .map(|kind| crate::runtime::page_slot_count(theme, kind))
        .unwrap_or(0);
    if pages.is_empty() || slot_count == 0 {
        return;
    }
    let geom = slot_pages(theme, layout, pages.len(), slot_count);
    push_slots(out, &geom.cards, true, theme, screens, layout, screen);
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

/// The slots of a screen without pages, on the places they are drawn on: the
/// cards of the grid, or the rows of the list the screen has room for. Scrolling
/// changes what a place shows, not where it is.
#[allow(clippy::type_complexity)]
fn slots_without_pages(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
    screen: &str,
    measure: Option<&dyn Fn(TitleText, &str) -> NameMetrics>,
) {
    let room = slots_room(theme, layout, screen == "load", measure);
    let count = crate::runtime::manual_slot_count(theme);
    let slots: Vec<Area> = crate::runtime::slot_rects(theme, layout, count, &room)
        .into_iter()
        .map(rect_from_mq)
        .collect();
    if theme.save_slots.shows_list() {
        push_slots(out, &slots, false, theme, screens, layout, screen);
        return;
    }
    let first = out.len();
    push_slots(out, &slots, true, theme, screens, layout, screen);
    // Rows left empty still belong to the grid the artist places.
    let grid = crate::runtime::slot_grid_area(theme, layout, slots.len());
    if let Some(frame) = out.get_mut(first).filter(|frame| frame.rect != grid) {
        frame.place_rect = Some(grid);
    }
}

/// The frames of the slots: all together, then each one, with its picture when
/// it is a card.
fn push_slots(
    out: &mut Vec<VisualElementRect>,
    slots: &[Area],
    cards: bool,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
    screen: &str,
) {
    if slots.is_empty() {
        return;
    }
    let mut frame = |id: &str, area: Area, parent: Option<&str>| {
        push(out, id, area, theme, screens, screen, screen, parent);
    };
    frame("save.slots", union(slots), None);
    for (i, slot) in slots.iter().enumerate() {
        let id = format!("save.slot.{i}");
        frame(&id, *slot, Some("save.slots"));
        if cards {
            let inner = crate::ui_blocks::card_layout(*slot, &theme.save_slots.card, layout);
            frame("save.thumbnail", inner.thumb, Some(&id));
        }
    }
}

fn help_tab_from_state(state: &str) -> usize {
    state
        .strip_prefix("tab.")
        .and_then(|value| value.parse().ok())
        .unwrap_or(0)
}

fn help_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
    requested_tab: usize,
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
    let section = crate::runtime::screens_ui::help_preview_tab(sections.len(), requested_tab);
    let rows = sections.get(section).map(|s| s.rows.len()).unwrap_or(0);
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
        if let Some(last) = out.last_mut() {
            last.item_rects = Some(geom.tabs.clone());
        }
    }
    // One element for every row, like the tabs: its settings style all rows,
    // so its frame and hit area cover them all (#tnbu9tpg).
    if !geom.rows.is_empty() {
        let rows: Vec<Area> = geom.rows.iter().map(|row| row.row).collect();
        push(
            out,
            "help.rows",
            union(&rows),
            theme,
            screens,
            screen,
            state,
            None,
        );
        if let Some(last) = out.last_mut() {
            last.item_rects = Some(rows);
            last.item_section = Some(section);
        }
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
    // Help draws no hint line; the old full-width rect covered the lower part
    // of Back (#7x5f9aki).
}

#[allow(clippy::too_many_arguments)]
fn extras_screen(
    out: &mut Vec<VisualElementRect>,
    theme: &Theme,
    screens: Option<&Screens>,
    layout: &UiLayout,
    credits_tab: bool,
    achievements_tab: bool,
    credit_blocks: Option<&[Vec<Area>]>,
    extras_tab_widths: Option<&[f32]>,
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
    let shown = collections
        .get(crate::runtime::screens_ui::preview_extras_tab(
            &collections,
            credits_tab,
            achievements_tab,
        ))
        .copied();
    let labels: Vec<String> = collections
        .iter()
        .map(|kind| crate::runtime::screens_ui::extra_label(*kind, theme))
        .collect();
    let size = layout.font_size(theme.extras.tabs.style.text.size) as f32;
    let widths: Vec<f32> = match extras_tab_widths {
        Some(widths) if widths.len() == labels.len() => widths.to_vec(),
        _ => labels.iter().map(|l| label_width(l, size)).collect(),
    };
    let columns = theme.extras.achievements.grid.columns.clamp(1, 8) as usize;
    let rows = theme.extras.achievements.grid.rows.clamp(1, 8) as usize;
    let page_count = crate::runtime::screens_ui::achievements_page_count(
        sections.achievements.len(),
        columns,
        rows,
    );
    let (card_count, start) = if matches!(
        shown,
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
    if matches!(
        shown,
        Some(crate::runtime::screens_ui::ExtraCollection::Achievements)
    ) {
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
    }
    if matches!(
        shown,
        Some(crate::runtime::screens_ui::ExtraCollection::Credits)
    ) {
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
        for (credit_index, credit) in sections.credits.iter().enumerate() {
            let blocks = credit_blocks.and_then(|all| all.get(credit_index));
            let rect = blocks.map_or(geom.content, |blocks| {
                let visible: Vec<Area> = blocks.iter().copied().filter(|a| a.h > 0.0).collect();
                if visible.is_empty() {
                    Area {
                        x: geom.content.x,
                        y: blocks.first().map_or(geom.content.y, |a| a.y),
                        w: geom.content.w,
                        h: 0.0,
                    }
                } else {
                    union(&visible)
                }
            });
            push(
                out,
                &format!("extras.credits.{}", credit.id),
                rect,
                theme,
                screens,
                screen,
                state,
                Some("extras.credits"),
            );
            if let Some(last) = out.last_mut() {
                if let Some(blocks) = blocks {
                    last.item_rects = Some(blocks.clone());
                    last.item_section = Some(credit_index);
                }
            }
        }
    }
    if matches!(
        shown,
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
    visual_query_with_env(
        theme,
        project,
        screens,
        screen,
        state,
        viewport,
        op,
        x,
        y,
        logo_dims,
        QueryEnv::default(),
    )
}

/// Visual query with the running player's story, text metrics and image sizes.
/// `visual_query` uses deterministic estimates when there is no player (native
/// unit tests).
#[allow(clippy::too_many_arguments)]
pub fn visual_query_with_env(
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
    env: QueryEnv,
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
        "title" => title_screen(
            &mut elements,
            theme,
            project,
            screens,
            &layout,
            logo_dims,
            env.measure_title_text,
        ),
        "splash" => splash_screen(&mut elements, theme, screens, &layout, state),
        "game" => game_screen(&mut elements, theme, project, screens, &layout, state, env),
        "pause" => {
            game_screen(
                &mut elements,
                theme,
                project,
                screens,
                &layout,
                "normal",
                env,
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
                env,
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
        "save" | "load" => save_screen(
            &mut elements,
            theme,
            screens,
            &layout,
            normalized_screen,
            env.measure_title_text,
        ),
        "help" => help_screen(
            &mut elements,
            theme,
            screens,
            &layout,
            help_tab_from_state(state),
        ),
        "extras" => extras_screen(
            &mut elements,
            theme,
            screens,
            &layout,
            state == "credits",
            state == "achievements",
            env.credit_blocks,
            env.extras_tab_widths,
        ),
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
    if let Some(hit_rect) = element.hit_rect {
        value["hit_rect"] = norm_area(hit_rect, layout);
    }
    if let Some(place_rect) = element.place_rect {
        value["place_rect"] = norm_area(place_rect, layout);
    }
    if let Some(room_rect) = element.room_rect {
        value["room_rect"] = norm_area(room_rect, layout);
    }
    if let Some(item_rects) = &element.item_rects {
        value["item_rects"] = serde_json::json!(item_rects
            .iter()
            .map(|rect| norm_area(*rect, layout))
            .collect::<Vec<_>>());
    }
    if let Some(item_section) = element.item_section {
        value["item_section"] = serde_json::json!(item_section);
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
    if element.condition_hides {
        value["condition_hides"] = serde_json::json!(true);
    }
    if let Some(scene_id) = &element.scene_id {
        value["scene_id"] = serde_json::json!(scene_id);
    }
    if let Some(step_id) = &element.step_id {
        value["step_id"] = serde_json::json!(step_id);
    }
    if let Some(field) = &element.field {
        value["field"] = serde_json::json!(field);
    }
    if let Some(values) = &element.values {
        value["values"] = values.clone();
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
pub fn visual_response(
    theme: &Theme,
    snapshot: &VisualSnapshot,
    seq: u64,
    op: &str,
    revision: u64,
) -> serde_json::Value {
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
    value
}

/// The text block of the line on screen, measured by the player.
#[derive(Clone, Debug, PartialEq)]
pub struct TextOverlay {
    /// Source text with its rich tags, as written in the line: without the
    /// ADV quotes the player adds around it.
    pub text: String,
    /// ADV quotes drawn before and after `text` (empty when there are none).
    /// The editor draws them around its field, outside the typed letters.
    pub quote_open: String,
    pub quote_close: String,
    /// A caption line drawn on the scene, not in the dialogue box.
    pub caption: bool,
    /// An answer of a choice too long for the screen: its letters are smaller
    /// than the theme's.
    pub crowded: bool,
    /// Font role the line is drawn in (`FontRole` as JSON).
    pub font_role: vn_core::theme::FontRole,
    /// Colour of the line's own letters.
    pub color: String,
    /// Caption alignment (`left`/`center`/`right`), if it is a caption.
    pub align: Option<&'static str>,
    /// Extra space between caption letters, in window pixels.
    pub letter_spacing: f32,
    /// First baseline in window pixels.
    pub first_baseline: f32,
    pub size: u16,
    pub line_height: f32,
    pub ascent: f32,
    pub descent: f32,
    /// Plain-text character range and width of every line on the page,
    /// counted in the text as drawn (with the quotes).
    pub lines: Vec<(usize, usize, f32)>,
    /// Regular/bold/italic/bold-italic font files of the dialogue, name and ui
    /// roles (a run can switch role with `{font=…}`).
    pub faces: [[Option<String>; 4]; 3],
    /// Font files asked, in order, for a letter a face lacks.
    pub fallbacks: Vec<String>,
    pub spans: Vec<serde_json::Value>,
}

/// `text` part of the `op: "text"` answer. `overlay` is `None` when no text box
/// line is on screen (choice, caption, full-screen mode): the rectangles are
/// then null too and the editor keeps its own field under the box.
pub fn text_response(
    theme: &Theme,
    snapshot: &VisualSnapshot,
    overlay: Option<&TextOverlay>,
) -> serde_json::Value {
    let find = |id: &str| snapshot.elements.iter().find(|element| element.id == id);
    let adv = theme.dialogue.mode == vn_core::theme::DialogueMode::Adv;
    let caption = overlay.is_some_and(|overlay| overlay.caption);
    let text = find(if caption {
        "game.dialogue.caption"
    } else if adv {
        "game.dialogue.adv.text"
    } else {
        "game.dialogue.text"
    })
    .filter(|_| overlay.is_some());
    // ADV writes the name inside the text block: there is no plate to click.
    let name = find("game.dialogue.name").filter(|_| overlay.is_some() && !adv && !caption);
    let layout = &snapshot.layout;
    let name_style = if adv {
        &theme.dialogue.adv.name_style
    } else {
        &theme.dialogue.name.text
    };
    let text_style = if adv {
        &theme.dialogue.adv.text_style
    } else {
        &theme.dialogue.text
    };
    let mut value = serde_json::json!({
        "rect": text.map(|element| norm_area(element.rect, layout)),
        "name_rect": name.map(|element| norm_area(element.rect, layout)),
        "wrap_width": text.map(|element| element.rect.w),
        "hidden": text_hidden(),
    });
    let (Some(overlay), Some(text)) = (overlay, text) else {
        return value;
    };
    let faces = |role: usize| faces_json(overlay, role);
    let role_index = match overlay.font_role {
        vn_core::theme::FontRole::Dialogue => 0,
        vn_core::theme::FontRole::Name => 1,
        vn_core::theme::FontRole::Ui => 2,
    };
    let role_name = |role: vn_core::theme::FontRole| match role {
        vn_core::theme::FontRole::Dialogue => "dialogue",
        vn_core::theme::FontRole::Name => "name",
        vn_core::theme::FontRole::Ui => "ui",
    };
    let family = if overlay.caption {
        Some(role_name(overlay.font_role))
    } else {
        text_style.font.map(role_name)
    };
    let color = if overlay.caption {
        overlay.color.as_str()
    } else {
        text_style.color.as_str()
    };
    value["source"] = serde_json::json!(overlay.text);
    value["quote_open"] = serde_json::json!(overlay.quote_open);
    value["quote_close"] = serde_json::json!(overlay.quote_close);
    value["font"] = serde_json::json!({
        "family": family,
        "color": color,
        "size": overlay.size,
        "line_height": overlay.line_height,
        "ascent": overlay.ascent,
        "descent": overlay.descent,
        "baseline": overlay.first_baseline - text.rect.y,
        "letter_spacing": overlay.letter_spacing,
        "name_size": layout.font_size(name_style.size),
        "name_line_height": layout.line_height(name_style.size, name_style.line_spacing),
    });
    if let Some(align) = overlay.align {
        value["align"] = serde_json::json!(align);
    }
    value["font_file"] = serde_json::json!(overlay.faces[role_index][0]);
    value["font_faces"] = serde_json::json!({
        "dialogue": faces(0),
        "name": faces(1),
        "ui": faces(2),
    });
    // Lines count letters of the source: the opening quote is not one of them.
    let quote = overlay.quote_open.chars().count();
    value["lines"] = overlay
        .lines
        .iter()
        .map(|(start, end, width)| {
            serde_json::json!({"start": start.saturating_sub(quote), "end": end.saturating_sub(quote), "width": width})
        })
        .collect();
    value["spans"] = serde_json::json!(overlay.spans);
    value
}

/// The font files of one role for the editor's text field.
fn faces_json(overlay: &TextOverlay, role: usize) -> serde_json::Value {
    let [regular, bold, italic, bold_italic] = &overlay.faces[role];
    let fallbacks: Vec<&String> = overlay
        .fallbacks
        .iter()
        .filter(|file| Some(*file) != regular.as_ref())
        .collect();
    serde_json::json!({
        "regular": regular,
        "bold": bold,
        "italic": italic,
        "bold_italic": bold_italic,
        "fallbacks": fallbacks,
    })
}

/// `text` part of the `op: "choice_text"` answer: the words of answer `index`
/// as its button draws them, in the same shape as `text_response` so the
/// editor's field types them in place. The words are centred on each line
/// (`align`) and wrap at `wrap_width`, inside the button's `rect`.
pub fn choice_text_response(
    theme: &Theme,
    snapshot: &VisualSnapshot,
    index: usize,
    overlay: Option<&TextOverlay>,
) -> serde_json::Value {
    let layout = &snapshot.layout;
    let id = format!("game.choice.{index}");
    let button = snapshot
        .elements
        .iter()
        .find(|element| element.id == id)
        .filter(|_| overlay.is_some());
    let mut value = serde_json::json!({
        "rect": button.map(|element| norm_area(element.rect, layout)),
        "name_rect": null,
        "wrap_width": button.map(|element| crate::runtime::choice_wrap_width(element.rect.w, layout)),
        "align": "center",
        "choice": index,
        "hidden": hidden_choice() == Some(index),
    });
    let (Some(overlay), Some(button)) = (overlay, button) else {
        return value;
    };
    let style = &theme.choices.button.text;
    let faces = |role: usize| faces_json(overlay, role);
    value["source"] = serde_json::json!(overlay.text);
    value["crowded"] = serde_json::json!(overlay.crowded);
    value["quote_open"] = serde_json::json!("");
    value["quote_close"] = serde_json::json!("");
    value["font"] = serde_json::json!({
        "family": style.font,
        "color": style.color,
        "size": overlay.size,
        "line_height": overlay.line_height,
        "ascent": overlay.ascent,
        "descent": overlay.descent,
        "baseline": overlay.first_baseline - button.rect.y,
        "name_size": overlay.size,
        "name_line_height": overlay.line_height,
    });
    value["font_file"] = serde_json::json!(overlay.faces[0][0]);
    value["font_faces"] = serde_json::json!({
        "dialogue": faces(0),
        "name": faces(1),
        "ui": faces(2),
    });
    value["lines"] = overlay
        .lines
        .iter()
        .map(|(start, end, width)| serde_json::json!({"start": start, "end": end, "width": width}))
        .collect();
    value["spans"] = serde_json::json!(overlay.spans);
    value
}

#[cfg(target_arch = "wasm32")]
#[allow(clippy::too_many_arguments)]
pub fn service_bridge(
    theme: &Theme,
    project: &Project,
    bundle: &vn_core::bundle::Bundle,
    screen: &str,
    state: &str,
    viewport: (f32, f32),
    logo_cache: &mut Option<(String, Option<(f32, f32)>)>,
    env: QueryEnv,
    text_overlay: &dyn Fn() -> Option<TextOverlay>,
    choice_overlay: &dyn Fn(usize) -> Option<TextOverlay>,
) {
    if !crate::preview::visual_edit_enabled() {
        reset_text_hidden();
        return;
    }
    let screens = bundle.screens();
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
            "text" | "choice_text" | "elements" => VisualOp::Rects,
            "element_at" => VisualOp::ElementAt,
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
        let choice = request
            .get("choice")
            .and_then(serde_json::Value::as_u64)
            .map(|index| index as usize);
        if op_text == "choice_text" {
            let Some(index) = choice else { continue };
            if let Some(hide) = request.get("hide").and_then(serde_json::Value::as_bool) {
                set_hidden_choice(hide.then_some(index));
            }
        }
        // A missing or out-of-range point hits nothing.
        let coordinate = |key: &str| {
            request
                .get(key)
                .and_then(serde_json::Value::as_f64)
                .filter(|value| (0.0..=1.0).contains(value))
        };
        let point = match (op, coordinate("x"), coordinate("y")) {
            (VisualOp::ElementAt, Some(x), Some(y)) => {
                Some((x as f32 * viewport.0, y as f32 * viewport.1))
            }
            (VisualOp::ElementAt, _, _) => Some((-1.0e6, -1.0e6)),
            _ => None,
        };
        let snap = visual_query_with_env(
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
            env,
        );
        let mut value = visual_response(theme, &snap, seq, op_text, revision());
        if let Some(view) = env.view {
            value["scene"] = serde_json::json!(view.scene);
            value["step_id"] = serde_json::json!(view.step_id(project));
        }
        if op_text == "text" {
            value["text"] = text_response(theme, &snap, text_overlay().as_ref());
        }
        if let (Some(index), "choice_text") = (choice, op_text) {
            value["text"] =
                choice_text_response(theme, &snap, index, choice_overlay(index).as_ref());
        }
        crate::preview::emit_visual_result(&value.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `TEXT_HIDDEN` is one process-wide flag; tests that set, reset or assert
    /// it take this lock so parallel test threads cannot clear each other.
    static TEXT_HIDDEN_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    struct TextHiddenReset;
    impl Drop for TextHiddenReset {
        fn drop(&mut self) {
            reset_text_hidden();
        }
    }

    fn lock_text_hidden() -> (std::sync::MutexGuard<'static, ()>, TextHiddenReset) {
        let guard = TEXT_HIDDEN_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        reset_text_hidden();
        (guard, TextHiddenReset)
    }

    fn demo_project() -> Project {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/demo");
        let mut files: Vec<(String, String)> = Vec::new();
        {
            let name = "project.json";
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
    fn splash_entry_and_credit_blocks_come_from_state_and_env() {
        let theme = Theme::default();
        let project = demo_project();
        let mut screens = demo_screens();
        let mut extra = screens.splash[0].clone();
        extra.id = "second".into();
        screens.splash.push(extra);
        let mut second_credit = screens.credits[0].clone();
        second_credit.id = "second".into();
        screens.credits.push(second_credit);
        let second = screens.splash[1].id.clone();
        let snap = visual_query(
            &theme,
            &project,
            Some(&screens),
            "splash",
            "entry.1",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        assert_eq!(snap.state, "splash");
        assert!(snap
            .elements
            .iter()
            .any(|e| e.id == format!("splash.text.{second}")));
        let first = screens.splash[0].id.clone();
        assert!(!snap
            .elements
            .iter()
            .any(|e| e.id == format!("splash.text.{first}")));

        let blocks: Vec<Vec<Area>> = vec![
            vec![
                Area {
                    x: 10.0,
                    y: 20.0,
                    w: 100.0,
                    h: 30.0,
                },
                Area {
                    x: 10.0,
                    y: 60.0,
                    w: 100.0,
                    h: 40.0,
                },
            ],
            vec![],
        ];
        let credits = visual_query_with_env(
            &theme,
            &project,
            Some(&screens),
            "extras",
            "credits",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
            QueryEnv {
                credit_blocks: Some(&blocks),
                ..Default::default()
            },
        );
        let part_id = &screens.credits[0].id;
        let element = credits
            .elements
            .iter()
            .find(|e| e.id == format!("extras.credits.{part_id}"))
            .unwrap();
        assert_eq!(element.rect, union(&blocks[0]));
        assert_eq!(element.item_rects.as_deref(), Some(blocks[0].as_slice()));
        assert_eq!(element.item_section, Some(0));
        let json = response_element(element, &credits.layout);
        assert_eq!(json["item_section"], 0);
        assert_eq!(json["item_rects"].as_array().map(Vec::len), Some(2));

        let scrolled_blocks: Vec<Vec<Area>> = vec![
            vec![
                Area {
                    x: 10.0,
                    y: 20.0,
                    w: 100.0,
                    h: 0.0,
                },
                Area {
                    x: 10.0,
                    y: 60.0,
                    w: 100.0,
                    h: 40.0,
                },
            ],
            vec![Area {
                x: 10.0,
                y: 20.0,
                w: 100.0,
                h: 0.0,
            }],
        ];
        let scrolled = visual_query_with_env(
            &theme,
            &project,
            Some(&screens),
            "extras",
            "credits",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
            QueryEnv {
                credit_blocks: Some(&scrolled_blocks),
                ..Default::default()
            },
        );
        let first_part = scrolled
            .elements
            .iter()
            .find(|e| e.id == format!("extras.credits.{part_id}"))
            .unwrap();
        assert_eq!(first_part.rect, scrolled_blocks[0][1]);
        assert_eq!(
            first_part.item_rects.as_deref(),
            Some(scrolled_blocks[0].as_slice())
        );
        let base = scrolled
            .elements
            .iter()
            .find(|e| e.id == "extras.credits")
            .unwrap();
        let second_id = &screens.credits[1].id;
        let hidden_part = scrolled
            .elements
            .iter()
            .find(|e| e.id == format!("extras.credits.{second_id}"))
            .unwrap();
        assert_eq!(
            hidden_part.rect,
            Area {
                x: base.rect.x,
                y: 20.0,
                w: base.rect.w,
                h: 0.0,
            }
        );
    }

    #[test]
    fn help_rows_frame_and_hit_area_cover_every_row() {
        let theme = Theme::default();
        let project = demo_project();
        let screens = demo_screens();
        let snap = visual_query(
            &theme,
            &project,
            Some(&screens),
            "help",
            "help",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        let sections = &screens.help;
        let rows = sections[0].rows.len();
        assert!(
            rows >= 2,
            "the demo's first help section needs several rows"
        );
        let size = snap.layout.font_size(theme.help.tabs.style.text.size) as f32;
        let widths: Vec<f32> = sections
            .iter()
            .map(|s| label_width(&s.title, size))
            .collect();
        let geom = crate::runtime::screens_ui::help_geometry(&snap.layout, &theme, &widths, rows);
        assert_eq!(geom.rows.len(), rows);
        let element = snap.elements.iter().find(|e| e.id == "help.rows").unwrap();
        let all: Vec<Area> = geom.rows.iter().map(|row| row.row).collect();
        assert_eq!(element.rect, union(&all));
        assert_eq!(element.item_rects.as_deref(), Some(all.as_slice()));
        assert_eq!(element.item_section, Some(0));
        let json = response_element(element, &snap.layout);
        assert_eq!(json["item_section"], 0);
        assert_eq!(json["item_rects"].as_array().map(Vec::len), Some(rows));
        let tabs = snap.elements.iter().find(|e| e.id == "help.tabs").unwrap();
        assert_eq!(tabs.item_rects.as_ref().map(Vec::len), Some(sections.len()));
        for row in &geom.rows {
            let r = row.row;
            assert!(r.x >= element.rect.x && r.y >= element.rect.y);
            assert!(r.x + r.w <= element.rect.x + element.rect.w + 1e-3);
            assert!(r.y + r.h <= element.rect.y + element.rect.h + 1e-3);
            // A click in the middle of any row picks the rows element.
            let hit = visual_query(
                &theme,
                &project,
                Some(&screens),
                "help",
                "help",
                (1280.0, 720.0),
                VisualOp::ElementAt,
                Some(r.x + r.w * 0.5),
                Some(r.y + r.h * 0.5),
                None,
            );
            assert_eq!(hit.at.unwrap().id, "help.rows");
        }
    }

    #[test]
    fn help_tab_state_picks_the_section_and_clamps_out_of_range_to_first() {
        let theme = Theme::default();
        let project = demo_project();
        let screens = demo_screens();
        assert!(screens.help.len() >= 2);
        let tabs: Vec<usize> = (0..screens.help.len())
            .map(|index| screens.help[index].rows.len())
            .collect();
        let second = visual_query(
            &theme,
            &project,
            Some(&screens),
            "help",
            "tab.1",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        assert_eq!(second.state, "help", "the protocol state stays the screen");
        let element = second
            .elements
            .iter()
            .find(|e| e.id == "help.rows")
            .unwrap();
        assert_eq!(element.item_section, Some(1));
        assert_eq!(
            element.item_rects.as_ref().map(Vec::len),
            Some(tabs[1]),
            "the row rectangles are the second section's rows"
        );
        let first = visual_query(
            &theme,
            &project,
            Some(&screens),
            "help",
            "help",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        let first_rows = first.elements.iter().find(|e| e.id == "help.rows").unwrap();
        assert_eq!(first_rows.item_section, Some(0));
        let clamped = visual_query(
            &theme,
            &project,
            Some(&screens),
            "help",
            "tab.99",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        let clamped_rows = clamped
            .elements
            .iter()
            .find(|e| e.id == "help.rows")
            .unwrap();
        assert_eq!(clamped_rows.item_section, Some(0));
        assert_eq!(
            clamped_rows.item_rects.as_ref().map(Vec::len),
            Some(tabs[0])
        );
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
    fn title_divider_geometry_matches_the_old_line_and_the_query() {
        let theme = Theme::default();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let area = layout.area;
        // Default: the line older players always drew with the reflection off.
        let line = title_divider_area(&theme, &layout).unwrap();
        assert_eq!(line.x, area.x);
        assert_eq!(line.w, area.w);
        assert_eq!(line.y, area.y + area.h * 0.28);
        assert_eq!(line.h, layout.h(2.0));

        // No choice + reflection on: no line, and no element to click.
        let mut mirrored = Theme::default();
        mirrored.title.logo_reflection.enabled = true;
        assert!(title_divider_area(&mirrored, &layout).is_none());
        // Shown on purpose wins over the reflection.
        mirrored.title.divider.enabled = Some(true);
        assert!(title_divider_area(&mirrored, &layout).is_some());
        // Hidden on purpose.
        let mut hidden = Theme::default();
        hidden.title.divider.enabled = Some(false);
        assert!(title_divider_area(&hidden, &layout).is_none());

        // Moved and thickened: the query rect is the drawn rect, and a click
        // on it picks the line.
        let mut moved = Theme::default();
        moved.title.divider.y_pct = 60.0;
        moved.title.divider.thickness_px = 10.0;
        let line = title_divider_area(&moved, &layout).unwrap();
        assert_eq!(line.y, area.y + area.h * 0.6);
        assert_eq!(line.h, layout.h(10.0));
        let project = demo_project();
        let screens = demo_screens();
        let query = |theme: &Theme, op, x, y| {
            visual_query(
                theme,
                &project,
                Some(&screens),
                "title",
                "title",
                (1280.0, 720.0),
                op,
                x,
                y,
                None,
            )
        };
        let snap = query(&moved, VisualOp::Rects, None, None);
        let element = snap
            .elements
            .iter()
            .find(|e| e.id == "title.divider")
            .unwrap();
        assert_eq!(element.rect, line);
        let hit = query(
            &moved,
            VisualOp::ElementAt,
            Some(20.0),
            Some(line.y + line.h * 0.5),
        );
        assert_eq!(hit.at.unwrap().id, "title.divider");
        let none = query(&hidden, VisualOp::Rects, None, None);
        assert!(!none.elements.iter().any(|e| e.id == "title.divider"));
    }

    #[test]
    fn title_divider_band_never_takes_a_click_on_the_title_text() {
        let project = demo_project();
        let screens = demo_screens();
        let query = |theme: &Theme, op, x, y| {
            visual_query(
                theme,
                &project,
                Some(&screens),
                "title",
                "title",
                (1280.0, 720.0),
                op,
                x,
                y,
                None,
            )
        };
        // Put the line through the middle of the title's words.
        let mut theme = Theme::default();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let base = query(&theme, VisualOp::Rects, None, None);
        let title = base
            .elements
            .iter()
            .find(|e| e.id == "title.title")
            .unwrap()
            .rect;
        let middle = title.y + title.h * 0.5;
        theme.title.divider.y_pct = ((middle - layout.area.y) / layout.area.h * 100.0) as f64;
        let line = title_divider_area(&theme, &layout).unwrap();
        let snap = query(&theme, VisualOp::Rects, None, None);
        let z = |id: &str| snap.elements.iter().find(|e| e.id == id).unwrap().z;
        assert!(z("title.divider") < z("title.title"));
        assert!(z("title.divider") < z("title.subtitle"));
        let at = |x: f32, y: f32| {
            query(&theme, VisualOp::ElementAt, Some(x), Some(y))
                .at
                .map(|e| e.id)
        };
        let centre_x = title.x + title.w * 0.5;
        // On the words: the title, on the line and in the band beside it.
        assert_eq!(
            at(centre_x, line.y + line.h * 0.5).as_deref(),
            Some("title.title")
        );
        assert_eq!(
            at(centre_x, line.y - layout.h(4.0)).as_deref(),
            Some("title.title")
        );
        // Beside the words: the line, also 4 px off it.
        assert_eq!(
            at(20.0, line.y + line.h * 0.5).as_deref(),
            Some("title.divider")
        );
        assert_eq!(
            at(20.0, line.y - layout.h(4.0)).as_deref(),
            Some("title.divider")
        );
    }

    #[test]
    fn text_ink_area_runs_from_the_tallest_capital_to_the_lowest_descender() {
        // Layout box of a 72 px title: baseline at y + 72.
        let layout_box = Area {
            x: 100.0,
            y: 50.0,
            w: 200.0,
            h: 72.0,
        };
        let metrics = NameMetrics {
            width: 210.0,
            ascent: 60.0,
            descent: 18.0,
        };
        let ink = text_ink_area(layout_box, 72.0, metrics);
        assert_eq!(
            ink,
            Area {
                x: 100.0,
                y: 62.0,
                w: 210.0,
                h: 78.0,
            }
        );
        // The descenders below the baseline are inside; the box alone missed them.
        let baseline = layout_box.y + 72.0;
        assert!(ink.y + ink.h >= baseline + 18.0);
        assert!(layout_box.y + layout_box.h < baseline + 18.0);
    }

    #[test]
    fn title_texts_are_framed_by_their_glyphs_and_placed_by_their_layout_box() {
        let project = demo_project();
        let screens = demo_screens();
        let mut theme = Theme::default();
        theme.title.version_label.show = true;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        // A font whose glyphs reach 0.8 of the size above the baseline and
        // 0.25 below it (Cyrillic «р», «у»), measured 0.5 of the size per letter.
        let measure = |kind: TitleText, text: &str| {
            let style = match kind {
                TitleText::Title => &theme.title.title_text,
                TitleText::Subtitle => &theme.title.subtitle_text,
                TitleText::Version => &theme.title.version_label.style,
                TitleText::MenuHeading => &theme.menus.heading,
                TitleText::MenuHint => &theme.menus.hint,
            };
            let size = layout.font_size(style.size) as f32;
            NameMetrics {
                width: text.chars().count() as f32 * size * 0.5,
                ascent: size * 0.8,
                descent: size * 0.25,
            }
        };
        let query = |op, x, y| {
            visual_query_with_env(
                &theme,
                &project,
                Some(&screens),
                "title",
                "title",
                (1280.0, 720.0),
                op,
                x,
                y,
                None,
                QueryEnv {
                    measure_title_text: Some(&measure),
                    ..Default::default()
                },
            )
        };
        let snap = query(VisualOp::Rects, None, None);
        let find = |id: &str| snap.elements.iter().find(|e| e.id == id).unwrap().clone();
        let size = |style: &vn_core::theme::TextStyle| layout.font_size(style.size) as f32;
        let title_size = size(&theme.title.title_text);
        let title_metrics = measure(TitleText::Title, &project.meta.title);
        // The same box `draw_title` draws in (measured width, baseline at y + size).
        let title_box = title_text_area(
            &theme,
            &project.meta.title,
            &layout,
            title_metrics.width,
            title_size,
        );
        let title = find("title.title");
        assert_eq!(title.place_rect, Some(title_box));
        assert_eq!(
            title.rect,
            text_ink_area(title_box, title_size, title_metrics)
        );
        let baseline = title_box.y + title_size;
        assert!(title.rect.y + title.rect.h >= baseline + title_metrics.descent - 0.01);
        assert!(title.rect.y <= baseline - title_metrics.ascent + 0.01);
        // A click on a descender, below the old box, picks the title.
        let below_box = title_box.y + title_box.h + title_metrics.descent * 0.5;
        let at = query(
            VisualOp::ElementAt,
            Some(title.rect.x + title.rect.w * 0.5),
            Some(below_box),
        );
        assert_eq!(at.at.map(|e| e.id).as_deref(), Some("title.title"));
        // The subtitle and the version label share the rule.
        for (id, style) in [
            ("title.subtitle", &theme.title.subtitle_text),
            ("title.version_label", &theme.title.version_label.style),
        ] {
            let element = find(id);
            let placed = element.place_rect.expect("layout box");
            let font_size = size(style);
            assert!(
                (element.rect.y + element.rect.h - (placed.y + font_size + font_size * 0.25)).abs()
                    < 0.01,
                "{id} frame ends at the descenders"
            );
            assert_eq!(element.rect.x, placed.x);
        }
        // The editor gets both rectangles.
        let json = response_element(&title, &layout);
        assert!(json["place_rect"].is_object());
        assert!(json["rect"]["h"].as_f64().unwrap() > json["place_rect"]["h"].as_f64().unwrap());
        // Without the running player's fonts (native tests) nothing changes.
        let plain = visual_query(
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
        let plain_title = plain
            .elements
            .iter()
            .find(|e| e.id == "title.title")
            .unwrap();
        assert_eq!(plain_title.place_rect, None);
    }

    #[test]
    fn hit_area_grows_a_thin_line_to_the_minimum_around_its_centre() {
        let thin = Area {
            x: 10.0,
            y: 100.0,
            w: 500.0,
            h: 2.0,
        };
        let target = hit_area(thin, 12.0);
        assert_eq!(
            target,
            Area {
                x: 10.0,
                y: 95.0,
                w: 500.0,
                h: 12.0
            }
        );
        assert_eq!(target.y + target.h * 0.5, thin.y + thin.h * 0.5);
        let thick = Area {
            x: 10.0,
            y: 100.0,
            w: 500.0,
            h: 20.0,
        };
        assert_eq!(hit_area(thick, 12.0), thick);
    }

    #[test]
    fn title_divider_click_target_is_12px_but_the_frame_is_the_line() {
        let theme = Theme::default();
        let project = demo_project();
        let screens = demo_screens();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let line = title_divider_area(&theme, &layout).unwrap();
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
        let element = snap
            .elements
            .iter()
            .find(|e| e.id == "title.divider")
            .unwrap();
        // The selection frame outlines the drawn 2 px line...
        assert_eq!(element.rect, line);
        // ...the click target is 12 reference px centred on it.
        let target = element.hit_rect.unwrap();
        assert_eq!(target, hit_area(line, layout.h(MIN_HIT_HEIGHT_PX)));
        assert!((target.h - layout.h(12.0)).abs() < 1e-4);
        let json = response_element(element, &layout);
        assert!(json["hit_rect"]["h"].as_f64().unwrap() > json["rect"]["h"].as_f64().unwrap());
        // A click 5 px above the line still picks it; 8 px above does not.
        let centre = line.y + line.h * 0.5;
        for (dy, picks) in [(-layout.h(5.0), true), (-layout.h(8.0), false)] {
            let at = visual_query(
                &theme,
                &project,
                Some(&screens),
                "title",
                "title",
                (1280.0, 720.0),
                VisualOp::ElementAt,
                Some(640.0),
                Some(centre + dy),
                None,
            )
            .at
            .map(|e| e.id);
            assert_eq!(at.as_deref() == Some("title.divider"), picks, "dy {dy}");
        }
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
        let load = |path: &str| {
            calls.set(calls.get() + 1);
            assert_eq!(path, "a.png");
            Some((10.0, 20.0))
        };
        let hash = |_path: &str| Some("hash-a".to_string());
        assert_eq!(
            cached_logo_dims(Some("a.png"), hash, &mut cache, load),
            Some((10.0, 20.0))
        );
        assert_eq!(calls.get(), 1);
        assert_eq!(
            cached_logo_dims(Some("a.png"), hash, &mut cache, load),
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
                    None,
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
                None,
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
            let snap = visual_query_with_env(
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
                QueryEnv {
                    measure_name: Some(&measure),
                    ..Default::default()
                },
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
            let wide = visual_query_with_env(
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
                QueryEnv {
                    measure_name: Some(&huge),
                    ..Default::default()
                },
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
            let snap = visual_query_with_env(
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
                QueryEnv {
                    asset_dims: Some(&dims),
                    sprite_bounds: Some(&bounds),
                    ..Default::default()
                },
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
                let json: serde_json::Value = visual_response(&theme, &snap, 1, "elements", 1);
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

    fn stage_project() -> Project {
        serde_json::from_value(serde_json::json!({
            "meta": {"format_version": 8, "title": "P", "start_scene": "first"},
            "characters": {
                "anna": {"id": "anna", "display_name": "Anna", "name_color": "#ffffff",
                    "expressions": {"neutral": "assets/a.png"}},
                "boris": {"id": "boris", "display_name": "Boris", "name_color": "#ffffff",
                    "expressions": {"neutral": "assets/b.png"}}
            },
            "scenes": {
                "first": {"id": "first", "title": "F", "graph_pos": {"x": 0.0, "y": 0.0},
                    "steps": [{"type": "line", "id": "hello", "text": "Hello"}],
                    "exit": {"type": "goto", "scene": "s"}},
                "s": {"id": "s", "title": "S", "graph_pos": {"x": 0.0, "y": 0.0},
                    "steps": [
                        {"type": "background", "id": "bg", "asset": "assets/bg.png"},
                        {"type": "camera", "id": "cam", "zoom": 2.0, "x": 0.3, "y": 0.6},
                        {"type": "show", "id": "sa", "character": "anna", "expression": "neutral",
                            "position": {"x": -0.2, "y": 1.4}, "scale": 1.5},
                        {"type": "show", "id": "sb", "character": "boris", "expression": "neutral",
                            "position": "center"},
                        {"type": "insert_show", "id": "top", "insert": "photo", "asset": "assets/i.png",
                            "position": {"x": 0.5, "y": 0.4}, "width": 0.25, "z": 5},
                        {"type": "insert_show", "id": "low", "insert": "default", "asset": "assets/i.png",
                            "position": {"x": 0.5, "y": 0.4}, "width": 0.5, "height": 0.2},
                        {"type": "line", "id": "talk", "speaker": "anna", "text": "Hi"},
                        {"type": "line", "id": "cap", "text": "Later", "presentation": "caption"},
                        {"type": "choice", "id": "pick", "options": [
                            {"label": "A", "then": "continue"}, {"label": "B", "then": "continue"}]}
                    ],
                    "exit": {"type": "end"}}
            }
        }))
        .unwrap()
    }

    fn stage_view_at(project: &Project, step: usize) -> StageView {
        let at = vn_core::story::visual_state_at(project, "s", step).unwrap();
        let frame = match (&at.line, &at.choice) {
            (_, Some(_)) => StageFrame::Choice(ShownChoice {
                options: at.choice_options.clone(),
                hidden: at.hidden_options.clone(),
                exit: false,
            }),
            (Some(line), _) => StageFrame::Line {
                speaker_name: line.speaker_name.clone(),
                caption: line.presentation == vn_core::model::LinePresentation::Caption,
                caption_style: line.caption_style.clone(),
                lines: 1,
            },
            _ => StageFrame::Blank,
        };
        StageView {
            scene: "s".into(),
            step: Some(step),
            visual: at.visual,
            frame,
        }
    }

    fn stage_dims(path: &str) -> Option<(f32, f32)> {
        match path {
            "assets/bg.png" => Some((2000.0, 1000.0)),
            "assets/i.png" => Some((400.0, 300.0)),
            _ => Some((300.0, 600.0)),
        }
    }

    fn stage_snapshot(step: usize, at: Option<(f32, f32)>) -> VisualSnapshot {
        stage_snapshot_with(&Theme::default(), step, at)
    }

    fn stage_snapshot_with(theme: &Theme, step: usize, at: Option<(f32, f32)>) -> VisualSnapshot {
        let project = stage_project();
        let view = stage_view_at(&project, step);
        visual_query_with_env(
            theme,
            &project,
            None,
            "game",
            "normal",
            (1280.0, 720.0),
            if at.is_some() {
                VisualOp::ElementAt
            } else {
                VisualOp::Rects
            },
            at.map(|point| point.0),
            at.map(|point| point.1),
            None,
            QueryEnv {
                view: Some(&view),
                asset_dims: Some(&stage_dims),
                sprite_bounds: Some(&|_| {
                    Some(crate::layout::OpaqueBounds {
                        x: 0.25,
                        y: 0.1,
                        w: 0.5,
                        h: 0.8,
                    })
                }),
                ..Default::default()
            },
        )
    }

    #[test]
    fn stage_elements_follow_the_story_on_screen_with_drawing_geometry() {
        let snap = stage_snapshot(6, None);
        let element = |id: &str| {
            snap.elements
                .iter()
                .find(|e| e.id == id)
                .unwrap_or_else(|| panic!("missing {id}"))
        };
        let (sw, sh) = (1280.0f32, 720.0f32);
        let project = stage_project();
        let view = stage_view_at(&project, 6);
        let (ww, wh) = crate::hotspots::cover_world(2000.0, 1000.0, 1280.0, 720.0);
        let (ww, wh) = (ww as f32, wh as f32);
        let camera =
            crate::camera::clamp_to_view(view.visual.camera, 2000.0, 1000.0, 1280.0, 720.0);
        assert_eq!(
            element("game.background").rect,
            crate::layout::background_rect(sw, sh, ww, wh, camera)
        );
        // Off-stage, scaled character: same rectangle as the drawing code.
        let sprite = view.visual.sprite("anna").unwrap();
        let base = crate::layout::sprite_stage_rect(sw, sh, 0.5, &sprite.position, sprite.scale);
        let rect = crate::layout::sprite_camera_rect(base, sw, sh, ww, wh, camera);
        let anna = element("game.sprite.anna");
        assert_eq!(anna.rect, rect);
        let visible = anna.visible_rect.unwrap();
        assert!((visible.x - (rect.x + rect.w * 0.25)).abs() < 0.01);
        assert!((visible.h - rect.h * 0.8).abs() < 0.01);
        // Inserts ignore the camera; a missing height follows the picture.
        assert_eq!(
            element("game.scene_insert.photo").rect,
            Area {
                x: 480.0,
                y: 168.0,
                w: 320.0,
                h: 240.0
            }
        );
        assert_eq!(
            element("game.scene_insert.default").rect,
            Area {
                x: 320.0,
                y: 216.0,
                w: 640.0,
                h: 144.0
            }
        );
        // Back to front as drawn: camera frame, background, characters in show
        // order, inserts by z, then the text box.
        let order: Vec<&str> = snap
            .elements
            .iter()
            .map(|e| e.id.as_str())
            .take(7)
            .collect();
        assert_eq!(
            order,
            [
                "game.camera",
                "game.background",
                "game.sprite.anna",
                "game.sprite.boris",
                "game.scene_insert.default",
                "game.scene_insert.photo",
                "game.dialogue.box"
            ]
        );
    }

    #[test]
    fn stage_elements_name_the_step_and_field_to_write_back() {
        let snap = stage_snapshot(6, None);
        let mapping = |id: &str| {
            let e = snap.elements.iter().find(|e| e.id == id).unwrap();
            assert_eq!(e.scene_id.as_deref(), Some("s"), "{id}");
            (
                e.source,
                e.step_id.clone().unwrap_or_default(),
                e.field.clone().unwrap_or_default(),
            )
        };
        let want = |source, step: &str, field: &str| (source, step.to_string(), field.to_string());
        assert_eq!(mapping("game.camera"), want("scene", "cam", ""));
        assert_eq!(mapping("game.background"), want("scene", "bg", "asset"));
        assert_eq!(mapping("game.sprite.anna"), want("scene", "sa", "position"));
        assert_eq!(
            mapping("game.scene_insert.photo"),
            want("scene", "top", "position")
        );
        // The box belongs to the theme, its words to the line.
        assert_eq!(mapping("game.dialogue.text"), want("theme", "talk", "text"));
        assert_eq!(
            mapping("game.dialogue.name"),
            want("theme", "talk", "speaker")
        );
        let json = visual_response(&Theme::default(), &snap, 1, "elements", 1);
        let anna = json["elements"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == "game.sprite.anna")
            .unwrap();
        assert_eq!(
            anna["values"],
            serde_json::json!({"x": -0.2, "y": 1.4, "scale": 1.5})
        );
        assert_eq!(
            (&anna["step_id"], &anna["move"]),
            (&"sa".into(), &"scene".into())
        );

        let choice = stage_snapshot(8, None);
        let second = choice
            .elements
            .iter()
            .find(|e| e.id == "game.choice.1")
            .unwrap();
        assert_eq!(second.step_id.as_deref(), Some("pick"));
        assert_eq!(second.field.as_deref(), Some("options[1].label"));
        assert!(!choice
            .elements
            .iter()
            .any(|e| e.id.starts_with("game.dialogue.")));
        // A caption has no dialogue box to select: its own text rect instead.
        let caption = stage_snapshot(7, None);
        assert!(caption
            .elements
            .iter()
            .any(|e| e.id == "game.dialogue.caption"));
        assert!(!caption
            .elements
            .iter()
            .any(|e| e.id.starts_with("game.dialogue.") && e.id != "game.dialogue.caption"));
    }

    #[test]
    fn stage_hits_agree_with_the_rectangles_and_skip_the_camera() {
        let hit = |x, y| stage_snapshot(6, Some((x, y))).at.map(|e| e.id);
        assert_eq!(
            hit(640.0, 290.0).as_deref(),
            Some("game.scene_insert.photo")
        );
        assert_eq!(
            hit(330.0, 220.0).as_deref(),
            Some("game.scene_insert.default")
        );
        assert_eq!(hit(800.0, 5.0).as_deref(), Some("game.background"));
        // No background: the camera frame must not swallow the click.
        let mut project = stage_project();
        project.scenes.get_mut("s").unwrap().steps.remove(0);
        let view = stage_view_at(&project, 0);
        let snap = visual_query_with_env(
            &Theme::default(),
            &project,
            None,
            "game",
            "normal",
            (1280.0, 720.0),
            VisualOp::ElementAt,
            Some(1270.0),
            Some(5.0),
            None,
            QueryEnv {
                view: Some(&view),
                ..Default::default()
            },
        );
        assert_eq!(snap.at, None);
    }

    #[test]
    fn camera_frame_is_the_part_of_the_background_on_screen() {
        let snap = stage_snapshot(6, None);
        let camera = snap
            .elements
            .iter()
            .find(|e| e.id == "game.camera")
            .unwrap();
        let frame = &camera.values.as_ref().unwrap()["frame"];
        let get = |key: &str| frame[key].as_f64().unwrap();
        let background = snap
            .elements
            .iter()
            .find(|e| e.id == "game.background")
            .unwrap();
        // Mapping the frame back through the background gives the stage.
        let x = background.rect.x as f64 + get("x") * background.rect.w as f64;
        let y = background.rect.y as f64 + get("y") * background.rect.h as f64;
        assert!(x.abs() < 0.01 && y.abs() < 0.01, "{x} {y}");
        assert!((get("w") * background.rect.w as f64 - 1280.0).abs() < 0.01);
        assert!((get("h") * background.rect.h as f64 - 720.0).abs() < 0.01);
    }

    #[test]
    fn caption_line_uses_the_caption_rect_from_the_player() {
        use vn_core::theme::{Align, CaptionStyle, Point};
        let (_hidden_lock, _hidden_reset) = lock_text_hidden();
        let mut theme = Theme::default();
        theme.captions.styles.insert(
            "default".into(),
            CaptionStyle {
                position: Point { x: 0.25, y: 0.2 },
                max_width: 0.5,
                size: 40.0,
                line_spacing: 8.0,
                align: Align::Left,
                ..CaptionStyle::default()
            },
        );
        let snap = stage_snapshot_with(&theme, 7, None);
        let caption = snap
            .elements
            .iter()
            .find(|element| element.id == "game.dialogue.caption")
            .expect("the caption text on the stage");
        let expected =
            crate::runtime::caption_text_geometry(&theme, &snap.layout, None, 1, 1280.0, 720.0, 1);
        assert_eq!(caption.rect, expected.rect);
        assert_eq!(caption.step_id.as_deref(), Some("cap"));
        assert_eq!(caption.field.as_deref(), Some("text"));
        // Every style position keeps the block centred on the style's anchor.
        for (x, y, align) in [
            (0.1, 0.1, Align::Left),
            (0.5, 0.5, Align::Center),
            (0.9, 0.9, Align::Right),
        ] {
            theme.captions.styles.insert(
                "default".into(),
                CaptionStyle {
                    position: Point { x, y },
                    max_width: 0.5,
                    size: 40.0,
                    line_spacing: 8.0,
                    align,
                    ..CaptionStyle::default()
                },
            );
            let geometry = crate::runtime::caption_text_geometry(
                &theme,
                &snap.layout,
                None,
                2,
                1280.0,
                720.0,
                1,
            );
            assert!((geometry.rect.x + geometry.rect.w / 2.0 - 1280.0 * x as f32).abs() < 0.01);
            assert!((geometry.rect.y + geometry.rect.h / 2.0 - 720.0 * y as f32).abs() < 0.01);
            assert!((geometry.rect.w - snap.layout.area.w * 0.5).abs() < 0.01);
            assert_eq!(geometry.align, align);
        }
        theme.captions.styles.insert(
            "default".into(),
            CaptionStyle {
                position: Point { x: 0.25, y: 0.2 },
                max_width: 0.5,
                size: 40.0,
                line_spacing: 8.0,
                align: Align::Left,
                ..CaptionStyle::default()
            },
        );
        assert!(!snap
            .elements
            .iter()
            .any(|element| element.id == "game.dialogue.box"
                || element.id == "game.dialogue.text"
                || element.id == "game.dialogue.name"));
        // A dialogue line in the same project still uses the dialogue box.
        let dialogue = stage_snapshot_with(&theme, 6, None);
        assert!(dialogue
            .elements
            .iter()
            .any(|element| element.id == "game.dialogue.box"));
        assert!(!dialogue
            .elements
            .iter()
            .any(|element| element.id == "game.dialogue.caption"));
        let overlay = TextOverlay {
            text: "Ten".into(),
            quote_open: String::new(),
            quote_close: String::new(),
            caption: true,
            crowded: false,
            font_role: vn_core::theme::FontRole::Name,
            color: "#abcdef".into(),
            align: Some("left"),
            letter_spacing: 3.0,
            first_baseline: caption.rect.y + 40.0,
            size: 40,
            line_height: expected.line_height,
            ascent: 32.0,
            descent: 8.0,
            lines: vec![(0, 3, 60.0)],
            fallbacks: vec![
                "assets/d.ttf".into(),
                "assets/fonts/game-letters.ttf".into(),
            ],
            faces: [
                [Some("assets/f.ttf".into()), None, None, None],
                [Some("assets/n.ttf".into()), None, None, None],
                [None, None, None, None],
            ],
            spans: vec![],
        };
        let text = text_response(&theme, &snap, Some(&overlay));
        assert_eq!(text["source"], "Ten");
        assert_eq!(text["font"]["color"], "#abcdef");
        assert_eq!(text["font"]["family"], "name");
        assert_eq!(text["font"]["letter_spacing"], 3.0);
        assert_eq!(text["align"], "left");
        assert!(text["name_rect"].is_null());
        assert_eq!(text["font_file"], "assets/n.ttf");
        assert!((text["wrap_width"].as_f64().unwrap() - caption.rect.w as f64).abs() < 0.01);
        assert!((text["font"]["baseline"].as_f64().unwrap() - 40.0).abs() < 0.01);
        // While the editor hides the player's letters, the caption's rect and
        // text response stay the full geometry of the real text.
        set_text_hidden(true);
        let hidden_snap = stage_snapshot_with(&theme, 7, None);
        let hidden_caption = hidden_snap
            .elements
            .iter()
            .find(|element| element.id == "game.dialogue.caption")
            .expect("caption while typing");
        assert_eq!(hidden_caption.rect, caption.rect);
        let hidden_text = text_response(&theme, &hidden_snap, Some(&overlay));
        assert_eq!(hidden_text["hidden"], true);
        assert_eq!(hidden_text["rect"], text["rect"]);
        assert_eq!(hidden_text["wrap_width"], text["wrap_width"]);
        assert_eq!(hidden_text["lines"], text["lines"]);
    }

    #[test]
    fn empty_caption_keeps_the_old_game_rect_and_gives_the_editor_one_line() {
        use vn_core::theme::{CaptionFrame, CaptionStyle, Point};
        let mut theme = Theme::default();
        let frame = CaptionFrame::default();
        theme.captions.styles.insert(
            "default".into(),
            CaptionStyle {
                position: Point { x: 0.25, y: 0.2 },
                max_width: 0.5,
                size: 40.0,
                line_spacing: 8.0,
                frame: Some(frame.clone()),
                ..CaptionStyle::default()
            },
        );
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        // Exported game (not typing): an empty caption with a frame is the old
        // thin padding strip, height 0.
        let game =
            crate::runtime::caption_text_geometry(&theme, &layout, None, 0, 1280.0, 720.0, 0);
        assert_eq!(game.rect.h, 0.0);
        assert_eq!(game.rect.y, 720.0 * 0.2);
        let pad_y = layout.h(frame.padding.top + frame.padding.bottom);
        assert_eq!(game.rect.h + pad_y, pad_y);
        // The editor's query and the hidden-text drawing while typing get one
        // line, so the frame and field are never a 0 px strip.
        let editor =
            crate::runtime::caption_text_geometry(&theme, &layout, None, 0, 1280.0, 720.0, 1);
        assert!((editor.rect.h - 50.0).abs() < 0.01);
        assert!((editor.rect.y - (720.0 * 0.2 - 25.0)).abs() < 0.01);
        assert!((editor.first_baseline - (editor.rect.y + 40.0)).abs() < 0.01);
        // A query for an empty caption reports that one-line rect.
        let mut project = stage_project();
        let mut value = serde_json::to_value(&project).unwrap();
        for step in value["scenes"]["s"]["steps"].as_array_mut().unwrap() {
            if step["id"] == "cap" {
                step["text"] = serde_json::json!("");
            }
        }
        project = serde_json::from_value(value).unwrap();
        let view = stage_view_at(&project, 7);
        let snap = visual_query_with_env(
            &theme,
            &project,
            None,
            "game",
            "normal",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
            QueryEnv {
                view: Some(&view),
                asset_dims: Some(&stage_dims),
                ..Default::default()
            },
        );
        let caption = snap
            .elements
            .iter()
            .find(|element| element.id == "game.dialogue.caption")
            .expect("empty caption in the query");
        assert_eq!(caption.rect, editor.rect);
    }

    #[test]
    fn text_response_measures_the_drawn_line_or_stays_empty() {
        let snap = stage_snapshot(6, None);
        let theme = Theme::default();
        let empty = text_response(&theme, &snap, None);
        assert!(empty["rect"].is_null() && empty["font"].is_null());
        let geometry = crate::layout::DialogueGeometry::new(&theme, &snap.layout, true);
        let overlay = TextOverlay {
            text: "Hi".into(),
            quote_open: String::new(),
            quote_close: String::new(),
            caption: false,
            crowded: false,
            font_role: vn_core::theme::FontRole::Dialogue,
            color: "#ffffff".into(),
            align: None,
            letter_spacing: 0.0,
            first_baseline: geometry.first_text_baseline(true, 28.0, 30.0),
            size: 30,
            line_height: geometry.line_height,
            ascent: 26.0,
            descent: 7.0,
            lines: vec![(0, 2, 31.5)],
            fallbacks: vec![
                "assets/d.ttf".into(),
                "assets/fonts/game-letters.ttf".into(),
            ],
            faces: [
                [Some("assets/f.ttf".into()), None, None, None],
                [Some("assets/n.ttf".into()), None, None, None],
                [Some("assets/u.ttf".into()), None, None, None],
            ],
            spans: vec![],
        };
        let text = text_response(&theme, &snap, Some(&overlay));
        assert_eq!(text["font_file"], "assets/f.ttf");
        assert_eq!(text["font_faces"]["name"]["regular"], "assets/n.ttf");
        assert_eq!(text["lines"][0]["end"], 2);
        let top = text["rect"]["y"].as_f64().unwrap() * 720.0;
        let baseline = top + text["font"]["baseline"].as_f64().unwrap();
        assert!((baseline - overlay.first_baseline as f64).abs() < 0.01);
    }

    #[test]
    fn text_response_measures_an_adv_line_from_its_block() {
        let mut theme = Theme::default();
        theme.dialogue.mode = vn_core::theme::DialogueMode::Adv;
        theme.dialogue.adv.text_style.color = "#abcdef".into();
        let snap = stage_snapshot_with(&theme, 6, None);
        let block = snap
            .elements
            .iter()
            .find(|element| element.id == "game.dialogue.adv.text")
            .expect("an ADV line on the stage")
            .rect;
        let overlay = TextOverlay {
            text: "Hi".into(),
            quote_open: "«".into(),
            quote_close: "»".into(),
            caption: false,
            crowded: false,
            font_role: vn_core::theme::FontRole::Dialogue,
            color: "#abcdef".into(),
            align: None,
            letter_spacing: 0.0,
            first_baseline: block.y + 40.0,
            size: 30,
            line_height: 36.0,
            ascent: 26.0,
            descent: 7.0,
            lines: vec![(0, 4, 50.0)],
            fallbacks: vec![
                "assets/d.ttf".into(),
                "assets/fonts/game-letters.ttf".into(),
            ],
            faces: [
                [Some("assets/f.ttf".into()), None, None, None],
                [None, None, None, None],
                [None, None, None, None],
            ],
            spans: vec![],
        };
        let text = text_response(&theme, &snap, Some(&overlay));
        assert_eq!(text["font"]["color"], "#abcdef");
        assert!(text["name_rect"].is_null(), "the ADV name is in the block");
        assert!((text["font"]["baseline"].as_f64().unwrap() - 40.0).abs() < 0.01);
        assert!((text["wrap_width"].as_f64().unwrap() - block.w as f64).abs() < 0.01);
        // The line as written, with the player's quotes beside it; lines count
        // the line's own letters.
        assert_eq!(text["source"], "Hi");
        assert_eq!(text["quote_open"], "«");
        assert_eq!(text["quote_close"], "»");
        assert_eq!(text["lines"][0]["start"], 0);
        assert_eq!(text["lines"][0]["end"], 3);
    }

    /// #chg7frkn: an answer its condition hides is reported in its own place
    /// on the editing frame, and the answer after it does not move.
    #[test]
    fn the_editing_frame_reports_hidden_answers_in_their_places() {
        let mut project = stage_project();
        let options = |hidden: bool| {
            let mut first = serde_json::json!({"label": "A", "then": "continue"});
            if hidden {
                first["condition"] = serde_json::json!(
                    {"all": [{"variable": "no", "op": "eq", "value": true}]});
            }
            serde_json::from_value(serde_json::json!({"type": "choice", "id": "pick",
                "options": [first, {"label": "B", "then": "continue"}]}))
            .unwrap()
        };
        let answers = |project: &Project, all: bool| -> Vec<serde_json::Value> {
            let at = if all {
                vn_core::story::editing_state_from(project, "s", 8, None).unwrap()
            } else {
                vn_core::story::visual_state_at(project, "s", 8).unwrap()
            };
            let view = StageView {
                scene: "s".into(),
                step: Some(8),
                visual: at.visual,
                frame: StageFrame::Choice(ShownChoice {
                    options: at.choice_options,
                    hidden: at.hidden_options,
                    exit: false,
                }),
            };
            let env = QueryEnv {
                view: Some(&view),
                ..Default::default()
            };
            let snap = visual_query_with_env(
                &Theme::default(),
                project,
                None,
                "game",
                "normal",
                (1280.0, 720.0),
                VisualOp::Rects,
                None,
                None,
                None,
                env,
            );
            snap.elements
                .iter()
                .filter(|element| element.id.starts_with("game.choice."))
                .map(|element| response_element(element, &snap.layout))
                .collect()
        };
        let plain = answers(&project, false);
        assert_eq!(plain.len(), 2);
        assert_eq!(answers(&project, true), plain, "no condition, no change");

        project.scenes.get_mut("s").unwrap().steps[8] = options(true);
        let game = answers(&project, false);
        assert_eq!(game.len(), 1);
        assert_eq!(game[0]["field"], "options[1].label");
        assert!(game[0].get("condition_hides").is_none());

        let editing = answers(&project, true);
        assert_eq!(editing[0]["field"], "options[0].label");
        assert_eq!(editing[0]["condition_hides"], true);
        assert_eq!(editing[0]["rect"], plain[0]["rect"]);
        assert_eq!(editing[1], plain[1], "the answer below stays as it was");
    }

    #[test]
    fn answers_are_framed_and_found_on_the_buttons_the_player_draws() {
        let theme = Theme::default();
        let project = stage_project();
        let view = stage_view_at(&project, 8);
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let drawn = crate::choice_stack::fit(&theme.choices, &layout, 1.5, 2, |_, _| vec![3, 1]);
        let query = |op, point: Option<(f32, f32)>| {
            visual_query_with_env(
                &theme,
                &project,
                None,
                "game",
                "normal",
                (1280.0, 720.0),
                op,
                point.map(|point| point.0),
                point.map(|point| point.1),
                None,
                QueryEnv {
                    view: Some(&view),
                    asset_dims: Some(&stage_dims),
                    choice_areas: Some(&drawn.rects),
                    ..Default::default()
                },
            )
        };
        let rects = query(VisualOp::Rects, None);
        for (index, area) in drawn.rects.iter().enumerate() {
            let id = format!("game.choice.{index}");
            let frame = rects.elements.iter().find(|element| element.id == id);
            assert_eq!(frame.expect("an answer").rect, *area);
            // Just inside the bottom edge, below where the usual button ends.
            let found = query(
                VisualOp::ElementAt,
                Some((area.x + area.w / 2.0, area.y + area.h - 1.0)),
            );
            assert_eq!(found.at.map(|element| element.id), Some(id));
        }
        assert!(drawn.rects[0].h > layout.h(theme.choices.height));
    }

    #[test]
    fn the_question_beside_the_answers_names_its_line_and_is_not_moved() {
        let project = stage_project();
        let question = QuestionBox {
            area: Area {
                x: 128.0,
                y: 500.0,
                w: 1024.0,
                h: 180.0,
            },
            room: Area {
                x: 0.0,
                y: 24.0,
                w: 1280.0,
                h: 460.0,
            },
            scene: "s".into(),
            step: "talk".into(),
        };
        let query = |step: usize, question: Option<&QuestionBox>| {
            let view = stage_view_at(&project, step);
            let snap = visual_query_with_env(
                &Theme::default(),
                &project,
                None,
                "game",
                "normal",
                (1280.0, 720.0),
                VisualOp::Rects,
                None,
                None,
                None,
                QueryEnv {
                    view: Some(&view),
                    question,
                    ..Default::default()
                },
            );
            snap.elements
                .iter()
                .find(|element| element.id == "game.question")
                .map(|element| response_element(element, &snap.layout))
        };
        let room = |question: Option<&QuestionBox>| {
            let view = stage_view_at(&project, 8);
            let env = QueryEnv {
                view: Some(&view),
                question,
                ..Default::default()
            };
            let mut out = Vec::new();
            let theme = Theme::default();
            let layout = UiLayout::new(&theme, 1280.0, 720.0);
            game_screen(&mut out, &theme, &project, None, &layout, "normal", env);
            let answers = out.iter().find(|element| element.id == "game.choices");
            answers.expect("answers").room_rect
        };
        // A drag of the answers counts their place in the room they have.
        assert_eq!(room(Some(&question)), Some(question.room));
        assert_eq!(room(None), None);
        let told = query(8, Some(&question)).expect("a question at the choice");
        assert_eq!(told["source"], "scene");
        assert_eq!(told["step_id"], "talk");
        assert_eq!(told["scene_id"], "s");
        assert_eq!(told["field"], "text");
        assert_eq!(
            (&told["move"], &told["resize"]),
            (&"none".into(), &"none".into())
        );
        assert!(query(8, None).is_none(), "the answers took the screen");
        assert!(query(6, Some(&question)).is_none(), "a line is its own box");
    }

    #[test]
    fn choice_text_response_measures_an_answer_on_its_button() {
        let mut theme = Theme::default();
        theme.choices.button.text.color = "#ffe3b0".into();
        let snap = stage_snapshot_with(&theme, 8, None);
        let button = snap
            .elements
            .iter()
            .find(|element| element.id == "game.choice.1")
            .expect("a second answer on the stage")
            .rect;
        let overlay = TextOverlay {
            text: "Run {b}away{/b}".into(),
            quote_open: String::new(),
            quote_close: String::new(),
            caption: false,
            crowded: false,
            font_role: vn_core::theme::FontRole::Dialogue,
            color: "#ffe3b0".into(),
            align: None,
            letter_spacing: 0.0,
            first_baseline: button.y + 30.0,
            size: 24,
            line_height: 30.0,
            ascent: 20.0,
            descent: 6.0,
            lines: vec![(0, 8, 90.0)],
            fallbacks: vec![
                "assets/d.ttf".into(),
                "assets/fonts/game-letters.ttf".into(),
            ],
            faces: [
                [Some("assets/b.ttf".into()), None, None, None],
                [Some("assets/b.ttf".into()), None, None, None],
                [Some("assets/b.ttf".into()), None, None, None],
            ],
            spans: vec![],
        };
        let text = choice_text_response(&theme, &snap, 1, Some(&overlay));
        assert_eq!(text["align"], "center");
        assert_eq!(text["choice"], 1);
        assert_eq!(text["crowded"], false);
        let crowded = TextOverlay {
            crowded: true,
            ..overlay.clone()
        };
        assert_eq!(
            choice_text_response(&theme, &snap, 1, Some(&crowded))["crowded"],
            true
        );
        assert_eq!(text["source"], "Run {b}away{/b}");
        assert_eq!(text["font"]["color"], "#ffe3b0");
        assert_eq!(text["font_file"], "assets/b.ttf");
        assert!((text["font"]["baseline"].as_f64().unwrap() - 30.0).abs() < 0.01);
        // The words wrap 20 theme pixels in from each side of the button.
        let wrap = text["wrap_width"].as_f64().unwrap();
        assert!(
            (wrap - crate::runtime::choice_wrap_width(button.w, &snap.layout) as f64).abs() < 0.01
        );
        assert!(wrap < button.w as f64);
        let rect = &text["rect"];
        assert!(rect["w"].as_f64().unwrap() > 0.0 && rect["x"].as_f64().unwrap() >= 0.0);
        // No such answer, or nothing measured: no rectangle.
        assert!(choice_text_response(&theme, &snap, 5, Some(&overlay))["rect"].is_null());
        assert!(choice_text_response(&theme, &snap, 1, None)["font"].is_null());
    }

    #[test]
    fn a_hidden_answer_is_shown_again_on_a_fresh_preview_load() {
        let (_hidden_lock, _hidden_reset) = lock_text_hidden();
        assert_eq!(hidden_choice(), None);
        set_hidden_choice(Some(2));
        assert_eq!(hidden_choice(), Some(2));
        reset_text_hidden();
        assert_eq!(hidden_choice(), None);
    }

    #[test]
    fn hide_text_resets_for_a_fresh_preview_load() {
        let (_hidden_lock, _hidden_reset) = lock_text_hidden();
        assert!(!text_hidden());
        set_text_hidden(true);
        assert!(text_hidden());
        // A preview reload re-instantiates wasm (the atomic starts false);
        // bundle swap / still-swap call this reset without a reload.
        reset_text_hidden();
        assert!(!text_hidden());
    }

    #[test]
    fn the_asked_extras_tab_puts_its_own_items_on_top() {
        let project = demo_project();
        let screens = demo_screens();
        let theme = Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap();
        let top = |state: &str| {
            let snap = visual_query(
                &theme,
                &project,
                Some(&screens),
                "extras",
                state,
                (1280.0, 720.0),
                VisualOp::ElementAt,
                Some(800.0),
                Some(400.0),
                None,
            );
            assert_eq!(snap.state, "extras");
            snap.at.expect("an element in the middle").id
        };
        assert!(top("extras").starts_with("extras.jukebox"));
        assert!(top("credits").starts_with("extras.credits."));
        let achievements = visual_query(
            &theme,
            &project,
            Some(&screens),
            "extras",
            "achievements",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        let card = achievements
            .elements
            .iter()
            .find(|e| e.id.starts_with("extras.achievement."))
            .expect("an achievement card");
        let hit = visual_query(
            &theme,
            &project,
            Some(&screens),
            "extras",
            "achievements",
            (1280.0, 720.0),
            VisualOp::ElementAt,
            Some(card.rect.x + card.rect.w / 2.0),
            Some(card.rect.y + card.rect.h / 2.0),
            None,
        );
        assert_eq!(
            hit.at.expect("the card in its middle").id,
            card.id,
            "the achievement tab shows its cards"
        );
        let ids = |state: &str| -> Vec<String> {
            visual_query(
                &theme,
                &project,
                Some(&screens),
                "extras",
                state,
                (1280.0, 720.0),
                VisualOp::Rects,
                None,
                None,
                None,
            )
            .elements
            .into_iter()
            .map(|element| element.id)
            .collect()
        };
        let jukebox = ids("extras");
        assert!(jukebox.iter().any(|id| id == "extras.jukebox"));
        assert!(!jukebox
            .iter()
            .any(|id| id.starts_with("extras.credits") || id.starts_with("extras.achievement")));
        let credits = ids("credits");
        assert!(credits.iter().any(|id| id.starts_with("extras.credits")));
        assert!(!credits
            .iter()
            .any(|id| id.starts_with("extras.jukebox") || id.starts_with("extras.achievement")));
        let achievements = ids("achievements");
        assert!(achievements
            .iter()
            .any(|id| id.starts_with("extras.achievement.")));
        assert!(!achievements
            .iter()
            .any(|id| id.starts_with("extras.jukebox") || id.starts_with("extras.credits")));
    }

    /// The editor frames the wider button of a long word where it is drawn.
    #[test]
    fn the_quick_menu_frames_follow_the_words() {
        let project = demo_project();
        let mut theme = vn_core::starter::starter_theme("ru", 1280, 720);
        theme.quick_bar.button.text.size = 24.0;
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let width = |word: &str, size: u16| word.chars().count() as f32 * size as f32 * 0.5;
        let env = QueryEnv {
            measure_quick: Some(&width),
            ..Default::default()
        };
        let op = VisualOp::Rects;
        let window = (1280.0, 720.0);
        let snap = visual_query_with_env(
            &theme, &project, None, "game", "normal", window, op, None, None, None, env,
        );
        let words = crate::runtime::quick_words(&theme);
        let row = crate::layout::quick_row(&theme, &layout, &words, &width);
        let frames = |id: &str| snap.elements.iter().find(|e| e.id == id).unwrap().clone();
        let inline = frames("game.quick.inline");
        assert_eq!(inline.item_rects.as_deref(), Some(row.rects.as_slice()));
        let (auto, quick) = (
            frames("game.quick.button.auto"),
            frames("game.quick.button.quicksave"),
        );
        assert!(quick.rect.w > auto.rect.w * 1.5);
        assert_eq!(row.words, words);
    }

    #[test]
    fn quick_bar_elements_cover_only_the_drawn_buttons_inline_and_drawer() {
        let project = demo_project();
        let screens = demo_screens();
        let queries = |theme: &Theme| -> Vec<VisualElementRect> {
            visual_query(
                theme,
                &project,
                Some(&screens),
                "game",
                "normal",
                (1280.0, 720.0),
                VisualOp::Rects,
                None,
                None,
                None,
            )
            .elements
        };
        let key = |action: vn_core::theme::QuickAction| {
            serde_json::to_value(action)
                .ok()
                .and_then(|v| v.as_str().map(str::to_string))
                .unwrap()
        };
        let mut theme = Theme::default();
        let layout = UiLayout::new(&theme, 1280.0, 720.0);
        let elements = queries(&theme);
        let quick: Vec<&VisualElementRect> = elements
            .iter()
            .filter(|e| e.id.starts_with("game.quick."))
            .collect();
        let parent = quick
            .iter()
            .find(|e| e.id == "game.quick.inline")
            .expect("inline quick bar");
        let inline_rects = crate::layout::quick_menu_rects(&theme, &layout, 8);
        assert_eq!(parent.item_rects.as_deref(), Some(inline_rects.as_slice()));
        let buttons: Vec<&&VisualElementRect> = quick
            .iter()
            .filter(|e| e.id.starts_with("game.quick.button."))
            .collect();
        assert_eq!(buttons.len(), 8);
        for (i, action) in theme.quick_bar.buttons.iter().map(|b| b.action).enumerate() {
            let id = format!("game.quick.button.{}", key(action));
            let button = quick.iter().find(|e| e.id == id).expect(&id);
            assert_eq!(button.rect, inline_rects[i], "{id}");
            assert_eq!(button.child_of.as_deref(), Some("game.quick.inline"));
        }

        // Hidden buttons and actions drawn elsewhere are not reported; the
        // remaining buttons keep their drawn order and geometry.
        theme.quick_bar.buttons[1].show = false;
        theme.quick_bar.buttons.push(vn_core::theme::QuickButton {
            action: vn_core::theme::QuickAction::ShowHotspots,
            label: None,
            show: true,
        });
        theme.quick_bar.buttons.push(vn_core::theme::QuickButton {
            action: vn_core::theme::QuickAction::Hint,
            label: None,
            show: true,
        });
        let elements = queries(&theme);
        let quick: Vec<&VisualElementRect> = elements
            .iter()
            .filter(|e| e.id.starts_with("game.quick."))
            .collect();
        assert!(!quick.iter().any(|e| e.id == "game.quick.button.skip"));
        assert!(!quick
            .iter()
            .any(|e| e.id == "game.quick.button.show_hotspots"));
        assert!(!quick.iter().any(|e| e.id == "game.quick.button.hint"));
        assert_eq!(
            quick
                .iter()
                .filter(|e| e.id.starts_with("game.quick.button."))
                .count(),
            7
        );
        let parent = quick.iter().find(|e| e.id == "game.quick.inline").unwrap();
        let inline_rects = crate::layout::quick_menu_rects(&theme, &layout, 7);
        assert_eq!(parent.item_rects.as_deref(), Some(inline_rects.as_slice()));

        // Disabled or hidden quick bar draws nothing.
        theme.quick_bar.enabled = false;
        assert!(!queries(&theme)
            .iter()
            .any(|e| e.id.starts_with("game.quick.")));
        theme.quick_bar.enabled = true;
        theme.quick_bar.mode = vn_core::theme::QuickMode::Hidden;
        assert!(!queries(&theme)
            .iter()
            .any(|e| e.id.starts_with("game.quick.")));

        // Drawer: items follow quick_drawer_geometry, top to bottom.
        theme.quick_bar.mode = vn_core::theme::QuickMode::Drawer;
        let elements = queries(&theme);
        let drawer = elements
            .iter()
            .find(|e| e.id == "game.quick.drawer")
            .expect("drawer frame");
        let geometry = crate::layout::quick_drawer_geometry(&theme, &layout, 7, 1.0);
        assert_eq!(
            drawer.item_rects.as_deref(),
            Some(geometry.items.as_slice())
        );
        assert!(elements.iter().any(|e| e.id == "game.quick.drawer.handle"));
        let buttons: Vec<&VisualElementRect> = elements
            .iter()
            .filter(|e| e.id.starts_with("game.quick.button."))
            .collect();
        assert_eq!(buttons.len(), 7);
        assert!(!buttons.iter().any(|e| e.id == "game.quick.button.skip"));
        for (i, item) in geometry.items.iter().enumerate() {
            assert_eq!(buttons[i].rect, *item, "drawer item {i}");
            assert_eq!(buttons[i].child_of.as_deref(), Some("game.quick.drawer"));
        }
        let _ = key(vn_core::theme::QuickAction::Backlog);
    }

    #[test]
    fn extras_cards_tracks_and_credits_use_the_measured_tab_geometry_at_two_sizes() {
        let project = demo_project();
        let screens = demo_screens();
        let theme = Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap();
        for (w, h) in [(1280.0, 720.0), (1024.0, 768.0)] {
            let layout = UiLayout::new(&theme, w, h);
            let collections = crate::runtime::screens_ui::extras_collections(&screens);
            let labels: Vec<String> = collections
                .iter()
                .map(|kind| crate::runtime::screens_ui::extra_label(*kind, &theme))
                .collect();
            let size = layout.font_size(theme.extras.tabs.style.text.size) as f32;
            // Font-measured widths differ from the no-player estimate; the
            // query must follow the measured ones draw/hit-test use.
            let widths: Vec<f32> = labels
                .iter()
                .enumerate()
                .map(|(i, label)| label_width(label, size) + 17.0 + i as f32 * 6.0)
                .collect();
            assert_ne!(widths[0], label_width(&labels[0], size));
            let columns = theme.extras.achievements.grid.columns.clamp(1, 8) as usize;
            let rows = theme.extras.achievements.grid.rows.clamp(1, 8) as usize;
            let page_count = crate::runtime::screens_ui::achievements_page_count(
                screens.achievements.len(),
                columns,
                rows,
            );
            let (start, end) = crate::runtime::screens_ui::achievements_page_bounds(
                screens.achievements.len(),
                0,
                columns,
                rows,
            );
            let geom = crate::runtime::screens_ui::extras_geometry(
                &layout,
                &theme,
                &widths,
                page_count,
                end - start,
                &theme.extras.achievements.grid,
            );
            let query = |state: &str,
                         op: VisualOp,
                         x: Option<f32>,
                         y: Option<f32>,
                         blocks: Option<&[Vec<Area>]>| {
                visual_query_with_env(
                    &theme,
                    &project,
                    Some(&screens),
                    "extras",
                    state,
                    (w, h),
                    op,
                    x,
                    y,
                    None,
                    QueryEnv {
                        extras_tab_widths: Some(&widths),
                        credit_blocks: blocks,
                        ..Default::default()
                    },
                )
            };
            // Achievements: every drawn card == query rect == hit rect.
            let achievements = query("achievements", VisualOp::Rects, None, None, None);
            assert_eq!(
                achievements
                    .elements
                    .iter()
                    .find(|e| e.id == "extras.achievements")
                    .unwrap()
                    .rect,
                geom.content
            );
            for (i, card) in geom.cards.iter().enumerate() {
                let id = format!("extras.achievement.{}", screens.achievements[start + i].id);
                let element = achievements
                    .elements
                    .iter()
                    .find(|e| e.id == id)
                    .unwrap_or_else(|| panic!("{id} at {w}x{h}"));
                assert_eq!(element.rect, *card, "{id} at {w}x{h}");
                let cx = card.x + card.w * 0.5;
                let cy = card.y + card.h * 0.5;
                assert_eq!(
                    crate::runtime::screens_ui::extras_hit(&geom, cx, cy),
                    Some(crate::runtime::screens_ui::ScreenHit::Card(i))
                );
                let hit = query(
                    "achievements",
                    VisualOp::ElementAt,
                    Some(cx),
                    Some(cy),
                    None,
                );
                assert_eq!(hit.at.expect("card hit").id, id);
            }
            // Jukebox: every drawn track row == query rect == hit rect.
            let jukebox = query("extras", VisualOp::Rects, None, None, None);
            assert_eq!(
                jukebox
                    .elements
                    .iter()
                    .find(|e| e.id == "extras.jukebox")
                    .unwrap()
                    .rect,
                geom.content
            );
            let jgeom = crate::runtime::screens_ui::jukebox_geometry(
                &layout,
                &geom,
                screens.jukebox.tracks.len(),
                0,
            );
            for (i, track) in jgeom.tracks.iter().enumerate() {
                let id = format!("extras.jukebox.track.{}", screens.jukebox.tracks[i].id);
                let element = jukebox
                    .elements
                    .iter()
                    .find(|e| e.id == id)
                    .unwrap_or_else(|| panic!("{id} at {w}x{h}"));
                assert_eq!(element.rect, *track, "{id} at {w}x{h}");
                let hit = query(
                    "extras",
                    VisualOp::ElementAt,
                    Some(track.x + track.w * 0.5),
                    Some(track.y + track.h * 0.5),
                    None,
                );
                assert_eq!(hit.at.expect("track hit").id, id);
            }
            // Credits: a block drawn inside the content area == query rect == hit.
            let blocks = vec![vec![Area {
                x: geom.content.x + 10.0,
                y: geom.content.y + 12.0,
                w: geom.content.w - 20.0,
                h: 36.0,
            }]];
            let credits = query("credits", VisualOp::Rects, None, None, Some(&blocks));
            assert_eq!(
                credits
                    .elements
                    .iter()
                    .find(|e| e.id == "extras.credits")
                    .unwrap()
                    .rect,
                geom.content
            );
            let part_id = format!("extras.credits.{}", screens.credits[0].id);
            let part = credits
                .elements
                .iter()
                .find(|e| e.id == part_id)
                .unwrap_or_else(|| panic!("{part_id} at {w}x{h}"));
            assert_eq!(part.rect, blocks[0][0]);
            assert_eq!(part.item_rects.as_deref(), Some(blocks[0].as_slice()));
            let hit = query(
                "credits",
                VisualOp::ElementAt,
                Some(blocks[0][0].x + blocks[0][0].w * 0.5),
                Some(blocks[0][0].y + blocks[0][0].h * 0.5),
                Some(&blocks),
            );
            assert_eq!(hit.at.expect("credits hit").id, part_id);
        }
    }

    #[test]
    fn menu_buttons_stay_below_the_heading_on_pause_and_other_menu_screens() {
        let project = demo_project();
        let screens = demo_screens();
        let demo = Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap();
        let control_like = |screen: &str, id: &str| match screen {
            "pause" => id == "menus.buttons" || id.starts_with("menus.button."),
            "help" => id == "help.back" || id == "help.tabs" || id == "help.rows",
            "save" | "load" => id == "save.pages",
            "settings" => {
                id == "options.tabs"
                    || id.starts_with("options.group.")
                    || id.starts_with("options.widget.")
            }
            _ => false,
        };
        let overlaps = |a: Area, b: Area| {
            a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
        };
        for theme in [Theme::default(), demo] {
            for (w, h) in [(1280.0, 720.0), (1024.0, 768.0)] {
                for screen in ["pause", "help", "save", "settings"] {
                    let snap = visual_query(
                        &theme,
                        &project,
                        Some(&screens),
                        screen,
                        screen,
                        (w, h),
                        VisualOp::Rects,
                        None,
                        None,
                        None,
                    );
                    let heading = snap
                        .elements
                        .iter()
                        .find(|e| e.id == "menus.heading")
                        .unwrap_or_else(|| panic!("{screen} at {w}x{h} has a heading"));
                    for element in &snap.elements {
                        if !control_like(screen, &element.id) {
                            continue;
                        }
                        let rect = element.hit_rect.unwrap_or(element.rect);
                        assert!(
                            !overlaps(heading.rect, rect),
                            "{screen} at {w}x{h}: {} {:?} overlaps menus.heading {:?}",
                            element.id,
                            rect,
                            heading.rect
                        );
                    }
                    if screen == "pause" {
                        let buttons: Vec<&VisualElementRect> = snap
                            .elements
                            .iter()
                            .filter(|e| e.id.starts_with("menus.button."))
                            .collect();
                        assert!(!buttons.is_empty(), "pause buttons at {w}x{h}");
                        for button in &buttons {
                            assert!(
                                button.rect.y >= heading.rect.y + heading.rect.h,
                                "{} starts above the heading bottom at {w}x{h}",
                                button.id
                            );
                        }
                        let layout = crate::layout::UiLayout::new(&theme, w, h);
                        let menu_bottom = layout.area.y + layout.area.h;
                        for button in &buttons {
                            assert!(
                                button.rect.y + button.rect.h <= menu_bottom,
                                "{} leaves the menu area at {w}x{h}",
                                button.id
                            );
                        }
                    }
                }
            }
        }
    }

    const SAVE_SIZES: [(f32, f32); 5] = [
        (1280.0, 720.0),
        (1920.0, 1080.0),
        (1280.0, 676.0),
        (1280.0, 600.0),
        (1024.0, 768.0),
    ];

    fn save_query(
        theme: &Theme,
        screen: &str,
        size: (f32, f32),
        at: Option<(f32, f32)>,
        measure: &dyn Fn(TitleText, &str) -> NameMetrics,
    ) -> VisualSnapshot {
        visual_query_with_env(
            theme,
            &demo_project(),
            None,
            screen,
            screen,
            size,
            at.map_or(VisualOp::Rects, |_| VisualOp::ElementAt),
            at.map(|at| at.0),
            at.map(|at| at.1),
            None,
            QueryEnv {
                measure_title_text: Some(measure),
                ..Default::default()
            },
        )
    }

    /// Without pages every frame stands where its slot is drawn, also when the
    /// heading pushed the list down, squeezed its gaps or left fewer rows, and a
    /// click there picks that very row (#d3eya88g). The places do not depend on
    /// how far the list is scrolled.
    #[test]
    fn without_pages_the_slot_frames_are_the_drawn_slots() {
        use crate::runtime::{manual_slot_count, slot_rects};
        for list in [true, false] {
            for size in [26.0, 120.0, 400.0] {
                let mut theme = Theme::default();
                theme.menus.heading.size = size;
                if !list {
                    theme.save_slots.layout = vn_core::theme::SaveLayout::Grid;
                }
                // Letters unlike the estimate: the frames must follow the player's.
                let measure = |kind: TitleText, text: &str| NameMetrics {
                    width: text.chars().count() as f32 * 9.0,
                    ascent: 20.0,
                    descent: match kind {
                        TitleText::MenuHeading => size as f32 * 0.4,
                        _ => 6.0,
                    },
                };
                for (w, h) in SAVE_SIZES {
                    for screen in ["save", "load"] {
                        let case = format!("list {list}, heading {size}, {screen} at {w}x{h}");
                        let layout = UiLayout::new(&theme, w, h);
                        let room = slots_room(&theme, &layout, screen == "load", Some(&measure));
                        let count = manual_slot_count(&theme);
                        let drawn: Vec<Area> = slot_rects(&theme, &layout, count, &room)
                            .into_iter()
                            .map(rect_from_mq)
                            .collect();
                        assert!(!drawn.is_empty(), "{case}");
                        assert!(drawn.len() <= vn_core::visual_elements::MAX_LIST_SLOTS);

                        let snap = save_query(&theme, screen, (w, h), None, &measure);
                        let rects = |test: &dyn Fn(&str) -> bool| -> Vec<Area> {
                            let found = snap.elements.iter().filter(|e| test(&e.id));
                            found.map(|e| e.rect).collect()
                        };
                        assert_eq!(rects(&|id| id.starts_with("save.slot.")), drawn, "{case}");
                        assert_eq!(rects(&|id| id == "save.slots"), [union(&drawn)], "{case}");
                        assert_eq!(rects(&|id| id == "save.pages").len(), 0, "{case}");
                        let pictures = rects(&|id| id == "save.thumbnail").len();
                        assert_eq!(pictures, if list { 0 } else { drawn.len() }, "{case}");
                        let kind = if list { "none" } else { "theme" };
                        let slots = snap.elements.iter().find(|e| e.id == "save.slots");
                        let slots = slots.expect("the slots have a frame");
                        assert_eq!((slots.move_kind, slots.resize_kind), (kind, kind));

                        for (index, slot) in drawn.iter().enumerate() {
                            // Right of a card's picture, where only the slot is.
                            let at = (slot.x + slot.w - 3.0, slot.y + slot.h * 0.5);
                            let hit = save_query(&theme, screen, (w, h), Some(at), &measure);
                            let hit = hit.at.expect("a slot under the click");
                            assert_eq!(hit.id, format!("save.slot.{index}"), "{case}");
                            assert_eq!(hit.rect, *slot, "{case}");
                        }
                    }
                }
            }
        }
    }

    /// A scrolled list shows other slots on the same places: the frame a click
    /// picks is the one around the very slot the game would open there.
    #[test]
    fn a_click_on_a_scrolled_list_picks_the_row_the_game_would_open() {
        use crate::slot_list::{step, Position, SlotInput};
        let theme = Theme::default();
        for (size, descent) in [((1280.0, 720.0), 300.0), ((1920.0, 1080.0), 600.0)] {
            let measure = |kind: TitleText, _: &str| NameMetrics {
                width: 300.0,
                ascent: 20.0,
                // Letters far below the line leave the list less room than it needs.
                descent: match kind {
                    TitleText::MenuHeading => descent,
                    _ => 6.0,
                },
            };
            for screen in ["save", "load"] {
                let layout = UiLayout::new(&theme, size.0, size.1);
                let room = slots_room(&theme, &layout, screen == "load", Some(&measure));
                let count = crate::runtime::manual_slot_count(&theme);
                let drawn = crate::runtime::slot_rects(&theme, &layout, count, &room);
                assert!((2..count).contains(&drawn.len()), "{screen} at {size:?}");
                for scroll in 1..=count - drawn.len() {
                    for (place, row) in drawn.iter().enumerate() {
                        let at = (row.x + row.w * 0.5, row.y + row.h * 0.5);
                        let input = SlotInput {
                            hovered: drawn.iter().position(|r| r.contains(at.into())),
                            ..Default::default()
                        };
                        let start = Position {
                            selected: 0,
                            scroll,
                        };
                        let game = step(start, input, drawn.len(), &vec![true; count]);
                        assert_eq!((game.selected, game.scroll), (scroll + place, scroll));
                        let hit = save_query(&theme, screen, size, Some(at), &measure);
                        let hit = hit.at.expect("a row under the click");
                        assert_eq!(hit.id, format!("save.slot.{}", game.selected - scroll));
                        assert_eq!(hit.rect, rect_from_mq(*row));
                    }
                }
            }
        }
    }

    /// Nine slots leave rows of a tall grid empty: the place written by a drag is
    /// that of the whole grid, not of the cards on it.
    #[test]
    fn a_slot_grid_with_empty_rows_is_placed_by_its_whole_box() {
        let measure = |_: TitleText, _: &str| NameMetrics {
            width: 100.0,
            ascent: 20.0,
            descent: 6.0,
        };
        let mut theme = Theme::default();
        theme.save_slots.layout = vn_core::theme::SaveLayout::Grid;
        for (columns, rows, whole) in [(2, 3, true), (3, 3, true), (3, 5, false)] {
            theme.save_slots.grid.columns = columns;
            theme.save_slots.grid.rows = rows;
            let layout = UiLayout::new(&theme, 1280.0, 720.0);
            let snap = save_query(&theme, "save", (1280.0, 720.0), None, &measure);
            let slots = snap.elements.iter().find(|e| e.id == "save.slots").unwrap();
            assert_eq!(slots.place_rect.is_none(), whole, "{columns}x{rows}");
            if let Some(place) = slots.place_rect {
                let grid = crate::runtime::slot_grid_area(&theme, &layout, 9);
                assert_eq!(place, grid);
                assert!(place.h > slots.rect.h);
            }
        }
    }

    #[test]
    fn menu_hint_is_reported_only_when_drawn_and_never_covers_a_control() {
        let project = demo_project();
        let screens = demo_screens();
        let demo = Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap();
        let button_like = |id: &str| {
            id == "menus.buttons"
                || id.starts_with("menus.button.")
                || id == "help.back"
                || id == "help.tabs"
                || id == "help.rows"
                || id == "save.pages"
                || id.starts_with("save.slot.")
                || id == "options.tabs"
                || id.starts_with("options.group.")
                || id.starts_with("options.widget.")
        };
        let overlaps = |a: Area, b: Area| {
            a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
        };
        for theme in [Theme::default(), demo] {
            for (w, h) in [(1280.0, 720.0), (1024.0, 768.0)] {
                for screen in ["help", "pause", "backlog", "settings", "save", "load"] {
                    let snap = visual_query(
                        &theme,
                        &project,
                        Some(&screens),
                        screen,
                        screen,
                        (w, h),
                        VisualOp::Rects,
                        None,
                        None,
                        None,
                    );
                    let hints: Vec<&VisualElementRect> = snap
                        .elements
                        .iter()
                        .filter(|e| e.id == "menus.hint")
                        .collect();
                    if screen == "help" || screen == "pause" {
                        assert!(hints.is_empty(), "{screen} at {w}x{h} has no drawn hint");
                    } else {
                        assert_eq!(hints.len(), 1, "{screen} at {w}x{h} reports its drawn hint");
                    }
                    let Some(hint) = hints.first() else {
                        continue;
                    };
                    for element in &snap.elements {
                        if !button_like(&element.id) {
                            continue;
                        }
                        let hit = element.hit_rect.unwrap_or(element.rect);
                        assert!(
                            !overlaps(hint.rect, hit),
                            "{screen} at {w}x{h}: menus.hint {:?} covers {} {:?}",
                            hint.rect,
                            element.id,
                            hit
                        );
                    }
                    if screen == "help" {
                        let back = snap
                            .elements
                            .iter()
                            .find(|e| e.id == "help.back")
                            .expect("help Back");
                        let at = visual_query(
                            &theme,
                            &project,
                            Some(&screens),
                            screen,
                            screen,
                            (w, h),
                            VisualOp::ElementAt,
                            Some(back.rect.x + back.rect.w * 0.5),
                            Some(back.rect.y + back.rect.h * 0.5),
                            None,
                        );
                        assert_eq!(
                            at.at.map(|e| e.id).as_deref(),
                            Some("help.back"),
                            "centre of Back at {w}x{h}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn settings_tabs_report_the_drawn_and_clicked_rect_for_every_tab() {
        let project = demo_project();
        let screens = demo_screens();
        let custom = Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap();
        for theme in [Theme::default(), custom] {
            let layout = crate::layout::UiLayout::new(&theme, 1280.0, 720.0);
            let geometry = crate::options::options_geometry(&theme, &layout, 0);
            let snap = visual_query(
                &theme,
                &project,
                Some(&screens),
                "settings",
                "settings",
                (1280.0, 720.0),
                VisualOp::Rects,
                None,
                None,
                None,
            );
            let tabs = snap
                .elements
                .iter()
                .find(|element| element.id == "options.tabs")
                .expect("the tabs element is reported");
            let item_rects = tabs.item_rects.as_ref().expect("per-tab rectangles");
            assert_eq!(item_rects.len(), geometry.tabs.len());
            for (index, tab) in geometry.tabs.iter().enumerate() {
                assert_eq!(item_rects[index], tab.rect, "tab {index} draw rect");
                let centre = (tab.rect.x + tab.rect.w * 0.5, tab.rect.y + tab.rect.h * 0.5);
                let hit = visual_query(
                    &theme,
                    &project,
                    Some(&screens),
                    "settings",
                    "settings",
                    (1280.0, 720.0),
                    VisualOp::ElementAt,
                    Some(centre.0),
                    Some(centre.1),
                    None,
                );
                assert_eq!(
                    hit.at.map(|element| element.id).as_deref(),
                    Some("options.tabs"),
                    "tab {index} hit rect"
                );
            }
        }
    }

    #[test]
    fn settings_screen_ids_match_vn_core_for_every_group_and_widget() {
        let project = demo_project();
        let screens = demo_screens();
        let demo = Theme::from_json(include_str!("../../examples/demo/theme.json")).unwrap();
        let options = demo
            .options
            .clone()
            .expect("the demo has its own settings layout");
        // The preview shows the first tab; show each tab first in turn so every group is drawn.
        for tab in &options.tabs.items {
            let mut theme = demo.clone();
            let layout = theme.options.as_mut().unwrap();
            layout.tabs.items.sort_by_key(|item| item.id != tab.id);
            let snap = visual_query(
                &theme,
                &project,
                Some(&screens),
                "settings",
                "settings",
                (1280.0, 720.0),
                VisualOp::Rects,
                None,
                None,
                None,
            );
            let core: Vec<String> = vn_core::visual_elements::option_group_elements(&theme)
                .into_iter()
                .map(|element| element.id)
                .collect();
            let expected: Vec<String> = options
                .groups
                .iter()
                .filter(|group| group.tab == tab.id && !group.items.is_empty())
                .map(|group| format!("options.group.{}", group.id))
                .collect();
            let groups: Vec<&VisualElementRect> = snap
                .elements
                .iter()
                .filter(|e| e.id.starts_with("options.group."))
                .collect();
            assert_eq!(
                groups.iter().map(|e| e.id.clone()).collect::<Vec<_>>(),
                expected,
                "tab {}",
                tab.id
            );
            for group in &groups {
                assert!(
                    core.contains(&group.id),
                    "{} is not a vn-core element",
                    group.id
                );
                assert_eq!(group.kind, "group");
                // A click on the group's title picks the group; on a row, the widget.
                let at = |x: f32, y: f32| {
                    visual_query(
                        &theme,
                        &project,
                        Some(&screens),
                        "settings",
                        "settings",
                        (1280.0, 720.0),
                        VisualOp::ElementAt,
                        Some(x),
                        Some(y),
                        None,
                    )
                    .at
                    .map(|e| e.id)
                };
                let rect = group.rect;
                assert_eq!(
                    at(rect.x + rect.w * 0.5, rect.y + 2.0).as_deref(),
                    Some(group.id.as_str())
                );
                let first_row = snap
                    .elements
                    .iter()
                    .find(|e| e.child_of.as_deref() == Some(group.id.as_str()))
                    .unwrap();
                let centre = (
                    first_row.rect.x + first_row.rect.w * 0.5,
                    first_row.rect.y + first_row.rect.h * 0.5,
                );
                assert_eq!(at(centre.0, centre.1), Some(first_row.id.clone()));
            }
            let widgets: Vec<&VisualElementRect> = snap
                .elements
                .iter()
                .filter(|e| e.id.starts_with("options.widget."))
                .collect();
            assert!(!widgets.is_empty(), "tab {}", tab.id);
            for widget in widgets {
                let parent = widget
                    .child_of
                    .as_deref()
                    .expect("a widget belongs to its group");
                assert!(
                    expected.iter().any(|id| id == parent),
                    "{} -> {parent}",
                    widget.id
                );
                let group = options
                    .groups
                    .iter()
                    .find(|g| format!("options.group.{}", g.id) == parent)
                    .unwrap();
                assert!(group
                    .items
                    .iter()
                    .any(|item| widget.id == format!("options.widget.{item}")));
            }
            // Every settings-screen id the player names is one vn-core knows.
            for element in snap
                .elements
                .iter()
                .filter(|e| e.id.starts_with("options."))
            {
                assert!(
                    vn_core::visual_elements::visual_element(&element.id, &theme, Some(&screens))
                        .is_some(),
                    "{} is unknown to vn-core",
                    element.id
                );
            }
        }
        // The built-in layout has no theme groups: no group area, widgets stand alone.
        let theme = Theme::default();
        let snap = visual_query(
            &theme,
            &project,
            Some(&screens),
            "settings",
            "settings",
            (1280.0, 720.0),
            VisualOp::Rects,
            None,
            None,
            None,
        );
        assert!(snap
            .elements
            .iter()
            .all(|e| !e.id.starts_with("options.group.")));
        assert!(snap
            .elements
            .iter()
            .filter(|e| e.id.starts_with("options.widget."))
            .all(|e| e.child_of.is_none()));
    }
}
