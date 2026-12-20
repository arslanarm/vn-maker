import { backgroundToFrame, frameToBackground, USUAL_CAMERA, type CameraValues, type Size } from "../visual/cameraFrame";

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Convert a client point to normalized 0..1 preview coordinates, accounting
 * for the current aspect-ratio letterboxed stage bounds. */
export function clientPointToNormalized(bounds: RectLike, clientX: number, clientY: number): NormalizedPoint {
  const width = Math.max(1, bounds.width);
  const height = Math.max(1, bounds.height);
  return {
    x: clamp01((clientX - bounds.left) / width),
    y: clamp01((clientY - bounds.top) / height),
  };
}

export function normalizedRect(x1: number, y1: number, x2: number, y2: number, minSize = 0.02): { x: number; y: number; w: number; h: number } {
  const ax = clamp01(x1);
  const ay = clamp01(y1);
  const bx = clamp01(x2);
  const by = clamp01(y2);
  let x = Math.min(ax, bx);
  let y = Math.min(ay, by);
  let w = Math.max(minSize, Math.abs(bx - ax));
  let h = Math.max(minSize, Math.abs(by - ay));
  if (x + w > 1) x = Math.max(0, 1 - w);
  if (y + h > 1) y = Math.max(0, 1 - h);
  return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, w: Math.round(w * 1000) / 1000, h: Math.round(h * 1000) / 1000 };
}

/** Percentage position of a normalized point inside any aspect-ratio preview. */
export function normalizedToPercent(point: NormalizedPoint): { left: string; top: string } {
  return { left: `${clamp01(point.x) * 100}%`, top: `${clamp01(point.y) * 100}%` };
}

export function polygonBounds(points: NormalizedPoint[]): { x: number; y: number; w: number; h: number } | null {
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Remove a polygon vertex; keeps at least `minPoints` (default 3). */
export function deletePolygonVertex(points: NormalizedPoint[], index: number, minPoints = 3): NormalizedPoint[] | null {
  if (index < 0 || index >= points.length || points.length <= minPoints) return null;
  return points.filter((_, i) => i !== index);
}

/** Bounding box used for editor move/stamp handles (clamped to 0..1). */
export function stampBounds(area: { kind: "rect"; x: number; y: number; w: number; h: number } | { kind: "polygon"; points: NormalizedPoint[] }): { x: number; y: number; w: number; h: number } {
  if (area.kind === "rect") {
    const x = clamp01(area.x), y = clamp01(area.y);
    const w = Math.min(Math.max(0, area.w), 1 - x), h = Math.min(Math.max(0, area.h), 1 - y);
    return { x, y, w, h };
  }
  return polygonBounds(area.points) ?? { x: 0, y: 0, w: 0, h: 0 };
}

// ---- Editing a hotspot on the big stage (design frame 10). Pure. ----

/** vn-core: a polygon has 3..=64 points. */
export const POLYGON_MIN_POINTS = 3;
export const POLYGON_MAX_POINTS = 64;

export type HotspotAreaValue = { kind: "rect"; x: number; y: number; w: number; h: number } | { kind: "polygon"; points: NormalizedPoint[] };

const tidy = (value: number) => Math.round(clamp01(value) * 1000) / 1000;
const tidyPoint = (point: NormalizedPoint): NormalizedPoint => ({ x: tidy(point.x), y: tidy(point.y) });

/** Drag one point; it stays on the picture. */
export function moveVertex(points: NormalizedPoint[], index: number, to: NormalizedPoint): NormalizedPoint[] {
  if (index < 0 || index >= points.length) return points;
  return points.map((point, i) => (i === index ? tidyPoint(to) : point));
}

function distanceToSegment(p: NormalizedPoint, a: NormalizedPoint, b: NormalizedPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Add a point on the edge nearest to `at` (a click on the outline). Returns
 * the new points and the new point's index, or null at the 64-point limit. */
export function insertVertex(points: NormalizedPoint[], at: NormalizedPoint): { points: NormalizedPoint[]; index: number } | null {
  if (points.length < 2 || points.length >= POLYGON_MAX_POINTS) return null;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length; i += 1) {
    const distance = distanceToSegment(at, points[i], points[(i + 1) % points.length]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  const index = best + 1;
  return { points: [...points.slice(0, index), tidyPoint(at), ...points.slice(index)], index };
}

/** Move a whole area; it stops at the picture's edges without changing shape. */
export function moveArea(area: HotspotAreaValue, dx: number, dy: number): HotspotAreaValue {
  const box = stampBounds(area);
  const clampedDx = Math.min(1 - (box.x + box.w), Math.max(-box.x, dx));
  const clampedDy = Math.min(1 - (box.y + box.h), Math.max(-box.y, dy));
  if (area.kind === "rect") return { ...area, x: tidy(area.x + clampedDx), y: tidy(area.y + clampedDy) };
  return { kind: "polygon", points: area.points.map((p) => tidyPoint({ x: p.x + clampedDx, y: p.y + clampedDy })) };
}

/** A rectangle as four points, clockwise from the top left, for point editing. */
export function rectToPolygon(rect: { x: number; y: number; w: number; h: number }): NormalizedPoint[] {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.w, y: rect.y },
    { x: rect.x + rect.w, y: rect.y + rect.h },
    { x: rect.x, y: rect.y + rect.h },
  ].map(tidyPoint);
}

function orientation(a: NormalizedPoint, b: NormalizedPoint, c: NormalizedPoint): number {
  const value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
  return Math.abs(value) < 1e-12 ? 0 : value > 0 ? 1 : 2;
}

function segmentsCross(p1: NormalizedPoint, q1: NormalizedPoint, p2: NormalizedPoint, q2: NormalizedPoint): boolean {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

/** True if two edges that don't share a point cross (vn-core
 * `polygon_self_intersection`). */
export function selfIntersects(points: NormalizedPoint[]): boolean {
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return true;
    }
  }
  return false;
}

function simplify(points: NormalizedPoint[], tolerance: number): NormalizedPoint[] {
  if (points.length <= 2) return points;
  let index = 0;
  let farthest = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = distanceToSegment(points[i], first, last);
    if (distance > farthest) {
      farthest = distance;
      index = i;
    }
  }
  if (farthest <= tolerance) return [first, last];
  const left = simplify(points.slice(0, index + 1), tolerance);
  const right = simplify(points.slice(index), tolerance);
  return [...left.slice(0, -1), ...right];
}

/** A free shape drawn with the pointer becomes a polygon of 3..64 points:
 * the stroke is smoothed until it fits. Null if it is too small to click. */
export function polygonFromStroke(stroke: NormalizedPoint[], minSize = 0.02): NormalizedPoint[] | null {
  const points = stroke.map(tidyPoint).filter((p, i, all) => i === 0 || p.x !== all[i - 1].x || p.y !== all[i - 1].y);
  const box = polygonBounds(points);
  if (!box || (box.w < minSize && box.h < minSize)) return null;
  let tolerance = 0.002;
  let result = simplify(points, tolerance);
  while (result.length > POLYGON_MAX_POINTS) {
    tolerance *= 1.5;
    result = simplify(points, tolerance);
  }
  // The stroke closes itself: drop a last point that lands on the first.
  if (result.length > 3 && Math.hypot(result[0].x - result[result.length - 1].x, result[0].y - result[result.length - 1].y) < minSize) {
    result = result.slice(0, -1);
  }
  return result.length >= POLYGON_MIN_POINTS ? result : null;
}

// ---- Zones live on the picture, the pointer on the game frame (#4nnjevcw). ----

/** How the stage maps picture points (what a zone stores, `spec/hotspots`)
 * to 0..1 of the game frame the artist draws on, and back. */
export interface ZoneSpace {
  toFrame: (point: NormalizedPoint) => NormalizedPoint;
  toPicture: (point: NormalizedPoint) => NormalizedPoint;
}

/** No camera, or a picture of the frame's shape at zoom 1. */
export const SAME_SPACE: ZoneSpace = { toFrame: (point) => point, toPicture: (point) => point };

/** The mapping for one camera, picture and frame. */
export function zoneSpace(camera: CameraValues | null | undefined, background: Size | null, frame: Size | null): ZoneSpace {
  if (!frame || frame.width <= 0 || frame.height <= 0) return SAME_SPACE;
  const view = camera ?? USUAL_CAMERA;
  return {
    toFrame: (point) => backgroundToFrame(point, view, background, frame),
    toPicture: (point) => frameToBackground(point, view, background, frame),
  };
}

/** A stored zone as the game frame shows it. A rectangle stays a rectangle:
 * the camera only scales and shifts. */
export function areaInFrame(area: HotspotAreaValue, space: ZoneSpace): HotspotAreaValue {
  if (area.kind === "polygon") return { kind: "polygon", points: area.points.map(space.toFrame) };
  const a = space.toFrame({ x: area.x, y: area.y });
  const b = space.toFrame({ x: area.x + area.w, y: area.y + area.h });
  return { kind: "rect", x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** Dragging corner `handle` (0 top-left, clockwise) of a stored rectangle to
 * `pointer` (picture coordinates). The opposite corner stays exactly where it
 * was, even when it is outside the camera's frame; only the picture's edges
 * limit the dragged corner. */
export function resizeRect(area: { x: number; y: number; w: number; h: number }, handle: number, pointer: NormalizedPoint): { kind: "rect"; x: number; y: number; w: number; h: number } {
  const corners: [number, number][] = [
    [area.x, area.y], [area.x + area.w, area.y], [area.x + area.w, area.y + area.h], [area.x, area.y + area.h],
  ];
  const [ax, ay] = corners[(handle + 2) % 4];
  return { kind: "rect", ...normalizedRect(ax, ay, pointer.x, pointer.y, 0.02) };
}

/** The part of a zone (game-frame coordinates) that is on the stage, as a
 * box; null when none of it is. Nothing moves: a zone reaching past the
 * frame is cut where the frame ends. */
export function visibleBox(area: HotspotAreaValue): { x: number; y: number; w: number; h: number } | null {
  const box = area.kind === "rect" ? { x: area.x, y: area.y, w: area.w, h: area.h } : polygonBounds(area.points);
  if (!box) return null;
  const x0 = Math.max(0, box.x);
  const y0 = Math.max(0, box.y);
  const x1 = Math.min(1, box.x + box.w);
  const y1 = Math.min(1, box.y + box.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
