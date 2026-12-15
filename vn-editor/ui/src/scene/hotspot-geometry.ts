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
