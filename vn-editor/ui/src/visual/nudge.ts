// Pure keyboard nudge helpers for Wave 8 C-editor.
import type { Point, Rect, VisualLayout } from "./geometry";
import { clampRect, placeByPositioning, type Positioning } from "./geometry";
import { wholePixels } from "./wholePixels";

export const NUDGE_STEP_THEME_UNITS = 1;
export const NUDGE_LARGE_STEP_THEME_UNITS = 10;

/** Theme-unit delta for an arrow key; Shift uses 10 units. */
export function nudgeSteps(key: string, shiftKey: boolean): Point | null {
  const step = shiftKey ? NUDGE_LARGE_STEP_THEME_UNITS : NUDGE_STEP_THEME_UNITS;
  switch (key) {
    case "ArrowLeft":
      return { x: -step, y: 0 };
    case "ArrowRight":
      return { x: step, y: 0 };
    case "ArrowUp":
      return { x: 0, y: -step };
    case "ArrowDown":
      return { x: 0, y: step };
    default:
      return null;
  }
}

/** Canvas-pixel nudge delta for a rect (layout.w/h of the theme-unit steps). */
export function nudgePixelDelta(key: string, shiftKey: boolean, layout: VisualLayout): Point | null {
  const steps = nudgeSteps(key, shiftKey);
  if (!steps) return null;
  return { x: layout.scale_x * steps.x, y: layout.scale_y * steps.y };
}

/** Move a rect by an arrow key and clamp it to the visible area. */
export function nudgeRect(rect: Rect, key: string, shiftKey: boolean, layout: VisualLayout): Rect {
  const delta = nudgePixelDelta(key, shiftKey, layout);
  if (!delta) return rect;
  return clampRect({ ...rect, x: rect.x + delta.x, y: rect.y + delta.y }, layout.area);
}

/** Nudge a `positioning` offset by 1/10 theme units, keeping the element on screen. */
export function nudgePositioning(
  positioning: Positioning,
  size: { w: number; h: number },
  key: string,
  shiftKey: boolean,
  layout: VisualLayout,
): Positioning {
  const steps = nudgeSteps(key, shiftKey);
  if (!steps) return positioning;
  const wanted: Positioning = {
    anchor: positioning.anchor,
    offset: { x: positioning.offset.x + steps.x, y: positioning.offset.y + steps.y },
  };
  // Clamp by converting the desired pixel rect back to an offset.
  const desired = { x: layout.scale_x * steps.x, y: layout.scale_y * steps.y };
  const current = placeByPositioning(layout, positioning, size.w, size.h);
  const moved = clampRect({ ...current, x: current.x + desired.x, y: current.y + desired.y }, layout.area);
  return {
    anchor: wanted.anchor,
    offset: {
      // Whole pixels: from a stored 105.642 (shown 106) → 107 (#43fneev6).
      x: wholePixels(positioning.offset.x + (moved.x - current.x) / layout.scale_x),
      y: wholePixels(positioning.offset.y + (moved.y - current.y) / layout.scale_y),
    },
  };
}

/** Nudge a fraction-of-area position by 1/10 theme units. */
export function nudgeFraction(
  position: Point,
  key: string,
  shiftKey: boolean,
  layout: VisualLayout,
): Point {
  const steps = nudgeSteps(key, shiftKey);
  if (!steps) return position;
  const dx = (steps.x * layout.scale_x) / layout.area.w;
  const dy = (steps.y * layout.scale_y) / layout.area.h;
  return {
    x: Math.min(1, Math.max(0, round6(position.x + dx))),
    y: Math.min(1, Math.max(0, round6(position.y + dy))),
  };
}


function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}
