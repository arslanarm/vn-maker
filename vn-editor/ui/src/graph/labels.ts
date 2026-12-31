/** Where the names of the Map's arrows stand: each on its own arrow, nearer to
 * the scene it leads to, clear of the other names and, if it can be, of the
 * scene cards. Pure: no DOM. */

export interface Point {
  x: number;
  y: number;
}
/** `x`, `y`: the left top corner. */
export interface Box extends Point {
  w: number;
  h: number;
}
export interface LabelledArrow {
  id: string;
  /** Out of the right side of a card, into the left side of another. */
  from: Point;
  to: Point;
  size: { w: number; h: number };
}

/** How far along the arrow a name stands when nothing is in the way. */
const USUAL = 0.6;
const PLACES = [0.6, 0.55, 0.65, 0.5, 0.7, 0.45, 0.75, 0.4, 0.8, 0.35, 0.85, 0.3, 0.25, 0.2];
const GAP = 4;

/** React Flow's own curve (`getBezierPath`, right side to left side). */
export function arrowPoint(from: Point, to: Point, t: number): Point {
  const distance = to.x - from.x;
  const reach = distance >= 0 ? distance / 2 : 6.25 * Math.sqrt(-distance);
  const s = 1 - t;
  const at = (a: number, b: number, c: number, d: number) => s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
  return { x: at(from.x, from.x + reach, to.x - reach, to.x), y: at(from.y, from.y, to.y, to.y) };
}

function overlap(a: Box, b: Box, gap = 0): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + gap;
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + gap;
  return w > 0 && h > 0 ? w * h : 0;
}

/** The middle of each name. */
export function placeLabels(arrows: LabelledArrow[], cards: Box[]): Record<string, Point> {
  const placed: Box[] = [];
  const result: Record<string, Point> = {};
  for (const { id, from, to, size } of arrows) {
    let best: { box: Box; middle: Point; cost: number } | null = null;
    // Beside the arrow only when there is no room on it: two answers that
    // lead to the same scene share one curve.
    for (const row of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
      for (const t of PLACES) {
        const on = arrowPoint(from, to, t);
        const middle = { x: on.x, y: on.y + row * (size.h + GAP) };
        const box = { x: middle.x - size.w / 2, y: middle.y - size.h / 2, w: size.w, h: size.h };
        const names = placed.reduce((sum, other) => sum + overlap(box, other, GAP), 0);
        const covered = cards.reduce((sum, card) => sum + overlap(box, card), 0) / Math.max(1, size.w * size.h);
        const cost = (names > 0 ? 1000 + names : 0) + covered * 100 + Math.abs(row) * 10 + Math.abs(t - USUAL) * 8;
        if (!best || cost < best.cost) best = { box, middle, cost };
      }
    }
    placed.push(best!.box);
    result[id] = best!.middle;
  }
  return result;
}
