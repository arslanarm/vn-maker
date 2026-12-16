// Pure snapping engine for drag/resize gestures (no DOM/store).
import type { Point, Rect, ResizeHandle, VisualLayout } from "./geometry";
import { clampRect, resizeRect } from "./geometry";

export interface SnapGuide {
  axis: "x" | "y";
  position: number;
  kind: "area" | "element" | "grid";
}

export interface SnapOptions {
  /** Snap distance in canvas pixels (caller converts CSS px). */
  threshold: number;
  /** Grid step in theme units (8 reference px in the spec); 0 disables grid. */
  gridStep?: number;
  /** Alt held: no snapping. */
  disabled?: boolean;
  /** Shift held: lock to the dominant axis ("x" or "y"). */
  lockAxis?: "x" | "y" | null;
  /** Other visible element rects; non-finite/zero rects are ignored. */
  others?: Rect[];
}

export interface SnapMoveResult {
  rect: Rect;
  delta: Point;
  guides: SnapGuide[];
}

export interface SnapResizeResult {
  rect: Rect;
  guides: SnapGuide[];
}

interface Candidate {
  position: number;
  kind: SnapGuide["kind"];
}

function gridCandidates(value: number, origin: number, step: number): Candidate[] {
  if (step <= 0) return [];
  const index = Math.round((value - origin) / step);
  return [{ position: origin + index * step, kind: "grid" }];
}

function xCandidates(area: Rect, others: Rect[], gridStep: number, focus: number[]): Candidate[] {
  const out: Candidate[] = [
    { position: area.x, kind: "area" },
    { position: area.x + area.w * 0.5, kind: "area" },
    { position: area.x + area.w, kind: "area" },
  ];
  for (const other of others) {
    if (other.w <= 0 || other.h <= 0) continue;
    out.push(
      { position: other.x, kind: "element" },
      { position: other.x + other.w * 0.5, kind: "element" },
      { position: other.x + other.w, kind: "element" },
    );
  }
  for (const value of focus) out.push(...gridCandidates(value, area.x, gridStep));
  return out;
}

function yCandidates(area: Rect, others: Rect[], gridStep: number, focus: number[]): Candidate[] {
  const out: Candidate[] = [
    { position: area.y, kind: "area" },
    { position: area.y + area.h * 0.5, kind: "area" },
    { position: area.y + area.h, kind: "area" },
  ];
  for (const other of others) {
    if (other.w <= 0 || other.h <= 0) continue;
    out.push(
      { position: other.y, kind: "element" },
      { position: other.y + other.h * 0.5, kind: "element" },
      { position: other.y + other.h, kind: "element" },
    );
  }
  for (const value of focus) out.push(...gridCandidates(value, area.y, gridStep));
  return out;
}

function bestSnap(moving: number[], candidates: Candidate[], threshold: number): { shift: number; candidate: Candidate } | null {
  let best: { shift: number; candidate: Candidate } | null = null;
  for (const edge of moving) {
    for (const candidate of candidates) {
      const shift = candidate.position - edge;
      if (Math.abs(shift) > threshold) continue;
      if (
        !best ||
        Math.abs(shift) < Math.abs(best.shift) ||
        (Math.abs(shift) === Math.abs(best.shift) && candidate.kind === "grid")
      ) {
        best = { shift, candidate };
      }
    }
  }
  return best;
}

/** Move a rect by a raw pixel delta with snapping to the area edges/centre,
 * other visible elements and a theme-unit grid, then clamp on screen. */
export function snapMove(
  start: Rect,
  rawDelta: Point,
  layout: VisualLayout,
  options: SnapOptions,
): SnapMoveResult {
  let delta = { x: rawDelta.x, y: rawDelta.y };
  if (options.lockAxis === "x") delta.y = 0;
  if (options.lockAxis === "y") delta.x = 0;
  const area = layout.area;
  if (options.disabled) {
    const rect = clampRect({ ...start, x: start.x + delta.x, y: start.y + delta.y }, area);
    return { rect, delta: { x: rect.x - start.x, y: rect.y - start.y }, guides: [] };
  }
  const threshold = Math.max(0, options.threshold);
  const stepX = (options.gridStep ?? 8) * layout.scale_x;
  const stepY = (options.gridStep ?? 8) * layout.scale_y;
  const movedX = start.x + delta.x;
  const movedY = start.y + delta.y;
  const xEdges = [movedX, movedX + start.w * 0.5, movedX + start.w];
  const yEdges = [movedY, movedY + start.h * 0.5, movedY + start.h];
  const guides: SnapGuide[] = [];
  const snapX = options.lockAxis === "y" ? null : bestSnap(xEdges, xCandidates(area, options.others ?? [], stepX, xEdges), threshold);
  const snapY = options.lockAxis === "x" ? null : bestSnap(yEdges, yCandidates(area, options.others ?? [], stepY, yEdges), threshold);
  if (snapX) {
    delta = { ...delta, x: delta.x + snapX.shift };
    guides.push({ axis: "x", position: snapX.candidate.position, kind: snapX.candidate.kind });
  }
  if (snapY) {
    delta = { ...delta, y: delta.y + snapY.shift };
    guides.push({ axis: "y", position: snapY.candidate.position, kind: snapY.candidate.kind });
  }
  const rect = clampRect({ ...start, x: start.x + delta.x, y: start.y + delta.y }, area);
  return { rect, delta: { x: rect.x - start.x, y: rect.y - start.y }, guides };
}

/** Resize from a handle with the same snap candidates; the dragged edge(s)
 * snap, min sizes and the screen bounds are respected. */
export function snapResize(
  start: Rect,
  handle: ResizeHandle,
  rawDelta: Point,
  layout: VisualLayout,
  options: SnapOptions & { minWidth?: number; minHeight?: number } = { threshold: 0 },
): SnapResizeResult {
  const area = layout.area;
  const minW = options.minWidth ?? 1;
  const minH = options.minHeight ?? 1;
  if (options.disabled) {
    return { rect: resizeRect(start, handle, rawDelta, area, minW, minH), guides: [] };
  }
  const threshold = Math.max(0, options.threshold);
  const stepX = (options.gridStep ?? 8) * layout.scale_x;
  const stepY = (options.gridStep ?? 8) * layout.scale_y;
  let delta = { ...rawDelta };
  const guides: SnapGuide[] = [];
  const horizontal = handle.includes("e") || handle.includes("w");
  const vertical = handle.includes("n") || handle.includes("s");
  if (horizontal) {
    const edge = handle.includes("e") ? start.x + start.w + delta.x : start.x + delta.x;
    const snap = bestSnap([edge], xCandidates(area, options.others ?? [], stepX, [edge]), threshold);
    if (snap) {
      delta = { ...delta, x: delta.x + snap.shift };
      guides.push({ axis: "x", position: snap.candidate.position, kind: snap.candidate.kind });
    }
  }
  if (vertical) {
    const edge = handle.includes("s") ? start.y + start.h + delta.y : start.y + delta.y;
    const snap = bestSnap([edge], yCandidates(area, options.others ?? [], stepY, [edge]), threshold);
    if (snap) {
      delta = { ...delta, y: delta.y + snap.shift };
      guides.push({ axis: "y", position: snap.candidate.position, kind: snap.candidate.kind });
    }
  }
  return { rect: resizeRect(start, handle, delta, area, minW, minH), guides };
}

/** Convert a CSS-pixel drag threshold to canvas pixels for `snapMove`/`snapResize`. */
export function thresholdInCanvas(cssPx: number, layout: VisualLayout, iframeCss: { w: number; h: number }): number {
  const perX = iframeCss.w > 0 ? layout.viewport.w / iframeCss.w : 1;
  const perY = iframeCss.h > 0 ? layout.viewport.h / iframeCss.h : 1;
  return cssPx * Math.max(perX, perY);
}
