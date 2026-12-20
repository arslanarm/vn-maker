// Pure coordinate/placement geometry for Wave 8 C-editor (no DOM, no store).
// Canvas coordinates are the player's canvas pixels; theme units are converted
// through the layout reported by the player (`vn-visual-layout`).

import { wholePixels } from "./wholePixels";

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
/** The «Sticks to» cell of an element with no saved anchor: the one a drag
 * would write (`dragRectToPlacement`), from the box its placement positions.
 * `place` and `layout.area` are 0..1 of the preview (#6ht9abd8). */
export function usualAnchor(place: Rect, layout: VisualLayout): Anchor9 {
  const { w, h } = layout.viewport;
  const area = { x: layout.area.x * w, y: layout.area.y * h, w: layout.area.w * w, h: layout.area.h * h };
  const rect = { x: place.x * w, y: place.y * h, w: place.w * w, h: place.h * h };
  return nearestAnchor(clampRect(rect, area), area);
}

/** The computed cell for an anchor setting, when it belongs to the selected
 * element (`<move field>.anchor`); null for any other setting. */
export function usualAnchorFor(settingPath: string, place: { fields: string[]; anchor: string } | null): string | null {
  if (!place) return null;
  return place.fields.some((field) => settingPath === `${field}.anchor`) ? place.anchor : null;
}

/** The cell «Sticks to» shows: the saved anchor, else where the element sits. */
export function effectiveAnchor(stored: unknown, usual: string | null | undefined, fallback: string): string {
  if (typeof stored === "string" && stored) return stored;
  return usual ?? fallback;
}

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
      // Whole pixels, as the «Сдвиг» field shows them (#43fneev6).
      x: wholePixels((elementPoint.x - areaPoint.x) / layout.scale_x),
      y: wholePixels((elementPoint.y - areaPoint.y) / layout.scale_y),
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

/** Small-element rule: handles are hidden only when the element genuinely
 * starts below the CSS size threshold, and stay mounted during an active
 * resize gesture (never during a move gesture). */
export function shouldShowResizeHandles(
  canResize: boolean,
  resizing: boolean,
  cssWidth: number,
  cssHeight: number,
): boolean {
  if (!canResize) return false;
  if (resizing) return true;
  return !(cssWidth < 96 && cssHeight < 40);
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
  const minRatio = Math.min(ratioW, ratioH);
  const num = (value: number, min: number, max: number) => round3(clampNumber(value, min, max));
  if (key === "columns" || key === "rows") {
    return Math.max(1, Math.min(8, Math.round(current * (key === "columns" ? ratioW : ratioH))));
  }
  if (key === "gap_x" || key === "gap_y") {
    return num(current * (key === "gap_x" ? ratioW : ratioH), 0, 200);
  }
  if (fieldPath === "dialogue.adv.text_width") {
    return num(current * ratioW, 0.1, 1);
  }
  if (fieldPath === "choices.width") {
    return num(draft.w / layout.area.w, 0.1, 1);
  }
  if (fieldPath === "choices.height") {
    return num(draft.h / layout.scale_y, 24, 200);
  }
  if (fieldPath.endsWith(".max_height")) {
    if (fieldPath === "quick_bar.drawer.max_height") return num(draft.h / layout.area.h, 0.1, 1);
    return num(draft.h / layout.area.h, 0.05, 1);
  }
  if (fieldPath === "dialogue.box.layout.width") return num(draft.w / layout.scale_x, 64, 3840);
  if (fieldPath === "dialogue.box.layout.height") return num(draft.h / layout.scale_y, 60, 2160);
  if (fieldPath === "title.button_width") return num(draft.w / layout.scale_x, 80, 2000);
  if (fieldPath === "quick_bar.drawer.width") return num(draft.w / layout.scale_x, 80, 1200);
  if (fieldPath === "quick_bar.drawer.handle.width") return num(draft.w / layout.scale_x, 8, 200);
  if (fieldPath === "quick_bar.drawer.handle.height") return num(draft.h / layout.scale_y, 8, 200);
  if (fieldPath === "toasts.padding") return num(current * minRatio, 0, 200);
  if (fieldPath === "toasts.size") return num(Math.min(draft.w / layout.scale_x, draft.h / layout.scale_y), 8, 200);
  if (fieldPath === "toasts.icon_size") return num(Math.min(draft.w / layout.scale_x, draft.h / layout.scale_y), 0, 200);
  if (fieldPath.endsWith(".size")) {
    const value = Math.min(draft.w / layout.scale_x, draft.h / layout.scale_y);
    if (fieldPath === "hotspots.hint_button.size" || fieldPath.startsWith("hotspots.nav_arrows.")) return num(value, 16, 400);
    return num(value, 6, 64);
  }
  if (fieldPath === "dialogue.adv.gradient.height") return num(draft.h / layout.scale_y, 0, 2160);
  if (key === "width" || key === "max_width") {
    return num(draft.w / layout.scale_x, 1, 100000);
  }
  if (key === "height") {
    return num(draft.h / layout.scale_y, 1, 100000);
  }
  if (key === "padding") return num(current * minRatio, 0, 100000);
  return num(current * minRatio, 0, 100000);
}

/** Nearest quick-drawer side and theme-unit margin for a dragged rect. */
export function dragRectToDrawer(
  draftRect: Rect,
  layout: VisualLayout,
): { side: "left" | "right"; margin: number } {
  const rect = clampRect(draftRect, layout.area);
  const centerX = rect.x + rect.w * 0.5;
  const side = centerX < layout.area.x + layout.area.w * 0.5 ? "left" : "right";
  const raw =
    side === "left"
      ? rect.x - layout.area.x
      : layout.area.x + layout.area.w - (rect.x + rect.w);
  return { side, margin: round3(clampNumber(raw / layout.scale_x, 0, 200)) };
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
