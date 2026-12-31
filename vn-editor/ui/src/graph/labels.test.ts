import { describe, expect, it } from "vitest";
import { getBezierPath, Position } from "@xyflow/react";
import { arrowPoint, placeLabels, type Box, type LabelledArrow } from "./labels";

const size = { w: 180, h: 20 };
const card = (x: number, y: number): Box => ({ x, y, w: 220, h: 180 });
const arrow = (id: string, a: Box, b: Box): LabelledArrow => ({
  id, size, from: { x: a.x + a.w, y: a.y + a.h / 2 }, to: { x: b.x, y: b.y + b.h / 2 },
});
const box = (p: { x: number; y: number }): Box => ({ x: p.x - size.w / 2, y: p.y - size.h / 2, ...size });
const cross = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("names of the Map's arrows", () => {
  it("follow the curve that is drawn, forward and back", () => {
    for (const [from, to] of [[{ x: 0, y: 0 }, { x: 200, y: 90 }], [{ x: 500, y: 20 }, { x: 0, y: 300 }]]) {
      const [, x, y] = getBezierPath({ sourceX: from.x, sourceY: from.y, targetX: to.x, targetY: to.y, sourcePosition: Position.Right, targetPosition: Position.Left });
      expect(arrowPoint(from, to, 0.5).x).toBeCloseTo(x);
      expect(arrowPoint(from, to, 0.5).y).toBeCloseTo(y);
    }
  });

  it("two answers to two scenes: each on its own arrow, off the cards", () => {
    const [a, b, c] = [card(0, 120), card(430, 0), card(430, 240)];
    const at = placeLabels([arrow("up", a, b), arrow("down", a, c)], [a, b, c]);
    expect(at.up.y).toBeLessThan(at.down.y);
    for (const point of Object.values(at)) for (const one of [a, b, c]) expect(cross(box(point), one)).toBe(false);
    expect(cross(box(at.up), box(at.down))).toBe(false);
  });

  it("answers to one scene stand one under another", () => {
    const [a, b] = [card(0, 0), card(430, 0)];
    const at = placeLabels(["1", "2", "3"].map((id) => arrow(id, a, b)), [a, b]);
    const boxes = Object.values(at).map(box);
    expect(boxes.some((one, i) => boxes.some((other, j) => i < j && cross(one, other)))).toBe(false);
  });
});
