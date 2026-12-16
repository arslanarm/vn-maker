// Pure coordinate/placement geometry for Wave 8 C-editor (no DOM, no store).
// Canvas coordinates are the player's canvas pixels; theme units are converted
// through the layout reported by the player (`vn-visual-layout`).

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisualLayout {
  viewport: { w: number; h: number };
  area: Rect;
  scaling: "native" | "stretch" | "fit";
  scale_x: number;
  scale_y: number;
  font_scale: number;
  base_width: number;
  base_height: number;
}

export type Anchor9 =
  | "top_left"
  | "top_center"
  | "top_right"
  | "center_left"
  | "center"
  | "center_right"
  | "bottom_left"
  | "bottom_center"
  | "bottom_right";

export interface Positioning {
  anchor: Anchor9;
  offset: Point;
}

export const ANCHORS: Anchor9[] = [
  "top_left",
  "top_center",
  "top_right",
  "center_left",
  "center",
  "center_right",
  "bottom_left",
  "bottom_center",
  "bottom_right",
];

export function anchorFractions(anchor: Anchor9): Point {
  const [row, col] = anchor.split("_");
  return {
    x: col === "left" ? 0 : col === "right" ? 1 : 0.5,
    y: row === "top" ? 0 : row === "bottom" ? 1 : 0.5,
  };
}

/** The matching anchor point on an element rectangle. */
export function rectAnchorPoint(rect: Rect, anchor: Anchor9): Point {
  const f = anchorFractions(anchor);
  return { x: rect.x + rect.w * f.x, y: rect.y + rect.h * f.y };
}

/** The anchor point on the reference area. */
export function areaAnchorPoint(area: Rect, anchor: Anchor9): Point {
  const f = anchorFractions(anchor);
  return { x: area.x + area.w * f.x, y: area.y + area.h * f.y };
}

export function clampRect(rect: Rect, area: Rect): Rect {
  const w = Math.min(rect.w, area.w);
  const h = Math.min(rect.h, area.h);
  const x = w >= area.w ? area.x : Math.min(Math.max(rect.x, area.x), area.x + area.w - w);
  const y = h >= area.h ? area.y : Math.min(Math.max(rect.y, area.y), area.y + area.h - h);
  return { x, y, w, h };
}

/** Nearest of the nine area anchors to the dragged rect's centre. */
export function nearestAnchor(rect: Rect, area: Rect): Anchor9 {
  const cx = rect.x + rect.w * 0.5;
  const cy = rect.y + rect.h * 0.5;
  let best: Anchor9 = "center";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const anchor of ANCHORS) {
    const point = areaAnchorPoint(area, anchor);
    const d = (point.x - cx) ** 2 + (point.y - cy) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = anchor;
    }
  }
  return best;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Convert a dragged canvas-pixel rect into the nearest 9-point anchor and an
 * offset in theme units. Fit letterboxing is represented by `layout.area`;
 * stretch uses separate `scale_x/scale_y`; the rect is clamped on screen first. */
export function dragRectToPlacement(draftRect: Rect, layout: VisualLayout): Positioning {
  const rect = clampRect(draftRect, layout.area);
  const anchor = nearestAnchor(rect, layout.area);
  const elementPoint = rectAnchorPoint(rect, anchor);
  const areaPoint = areaAnchorPoint(layout.area, anchor);
  return {
    anchor,
    offset: {
      x: round3((elementPoint.x - areaPoint.x) / layout.scale_x),
      y: round3((elementPoint.y - areaPoint.y) / layout.scale_y),
    },
  };
}

/** Canvas-pixel rect that `placeByPositioning` would produce; mirrors the
 * player's `layout::placed_rect` (anchor + theme-unit offset, clamped). */
export function placeByPositioning(layout: VisualLayout, positioning: Positioning, w: number, h: number): Rect {
  const f = anchorFractions(positioning.anchor);
  const px = layout.area.x + layout.area.w * f.x + layout.scale_x * positioning.offset.x;
  const py = layout.area.y + layout.area.h * f.y + layout.scale_y * positioning.offset.y;
  return clampRect({ x: px - w * f.x, y: py - h * f.y, w, h }, layout.area);
}

/** Fraction-of-area centre used by choices/title buttons/decorations. */
export function dragRectToFraction(draftRect: Rect, layout: VisualLayout): Point {
  const rect = clampRect(draftRect, layout.area);
  const cx = rect.x + rect.w * 0.5;
  const cy = rect.y + rect.h * 0.5;
  return {
    x: round3((cx - layout.area.x) / layout.area.w),
    y: round3((cy - layout.area.y) / layout.area.h),
  };
}

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const RESIZE_HANDLES: ResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** Apply a pixel delta to the dragged handle, respecting min size and area. */
export function resizeRect(
  start: Rect,
  handle: ResizeHandle,
  delta: Point,
  area: Rect,
  minWidth = 1,
  minHeight = 1,
): Rect {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;
  if (handle.includes("w")) left = Math.min(Math.max(left + delta.x, area.x), right - minWidth);
  if (handle.includes("e")) right = Math.max(Math.min(right + delta.x, area.x + area.w), left + minWidth);
  if (handle.includes("n")) top = Math.min(Math.max(top + delta.y, area.y), bottom - minHeight);
  if (handle.includes("s")) bottom = Math.max(Math.min(bottom + delta.y, area.y + area.h), top + minHeight);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Theme value for a registry resize field after a resize gesture. */
export function resizeFieldValue(
  fieldPath: string,
  current: number,
  start: Rect,
  draft: Rect,
  layout: VisualLayout,
): number {
  const key = fieldPath.split(".").pop() ?? "";
  const ratioW = draft.w / Math.max(1e-6, start.w);
  const ratioH = draft.h / Math.max(1e-6, start.h);
  if (key === "columns" || key === "rows") {
    return Math.max(1, Math.round(current * (key === "columns" ? ratioW : ratioH)));
  }
  if (key === "gap_x" || key === "gap_y") {
    return Math.max(0, current * (key === "gap_x" ? ratioW : ratioH));
  }
  if (key === "text_width") {
    return clampNumber(current * ratioW, 0.1, 1);
  }
  if (fieldPath.endsWith(".max_height") || fieldPath.startsWith("captions.") && key === "max_height") {
    return clampNumber((draft.h - layout.area.y) / layout.area.h, 0, 1);
  }
  if (key === "width" || key === "max_width") {
    return Math.max(1, draft.w / layout.scale_x);
  }
  if (key === "height" || key === "max_height") {
    return Math.max(1, draft.h / layout.scale_y);
  }
  if (key === "size" || key === "icon_size") {
    return Math.max(0, Math.min(draft.w / layout.scale_x, draft.h / layout.scale_y));
  }
  if (key === "padding") {
    return Math.max(0, current * Math.min(ratioW, ratioH));
  }
  return Math.max(0, current * Math.min(ratioW, ratioH));
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
