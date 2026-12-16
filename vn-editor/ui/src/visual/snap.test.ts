import { describe, expect, it } from "vitest";
import { snapMove, snapResize, thresholdInCanvas } from "./snap";
import type { VisualLayout } from "./geometry";

const layout: VisualLayout = {
  viewport: { w: 1280, h: 720 },
  area: { x: 0, y: 0, w: 1280, h: 720 },
  scaling: "native",
  scale_x: 1,
  scale_y: 1,
  font_scale: 1,
  base_width: 1280,
  base_height: 720,
};

describe("snap engine", () => {
  it("snaps a move to area edges/centre, other elements and grid within threshold", () => {
    const start = { x: 100, y: 100, w: 100, h: 50 };
    // Left edge to x=5? area left is 0, threshold 6 → snap left to 0.
    const left = snapMove(start, { x: -95, y: 0 }, layout, { threshold: 6, gridStep: 0 });
    expect(left.rect.x).toBe(0);
    expect(left.guides).toEqual([{ axis: "x", position: 0, kind: "area" }]);
    // Centre x to area centre (640): start centre 150 + delta 488 = 638 → snap +2.
    const center = snapMove(start, { x: 488, y: 0 }, layout, { threshold: 6, gridStep: 0 });
    expect(center.rect.x).toBe(590);
    expect(center.guides[0]).toEqual({ axis: "x", position: 640, kind: "area" });
    // Other element edge (400) snaps.
    const other = snapMove(start, { x: 297, y: 0 }, layout, { threshold: 6, gridStep: 0, others: [{ x: 400, y: 300, w: 100, h: 50 }] });
    expect(other.rect.x).toBe(400);
    expect(other.guides[0]).toEqual({ axis: "x", position: 400, kind: "element" });
    // Grid of 8 theme px: the centre (150+3=153) snaps to 152 (−1).
    const grid = snapMove(start, { x: 3, y: 0 }, layout, { threshold: 6, gridStep: 8 });
    expect(grid.rect.x).toBe(102);
    expect(grid.guides[0]).toMatchObject({ axis: "x", position: 152, kind: "grid" });
  });

  it("honours Alt (disabled), Shift lock and off-threshold moves", () => {
    const start = { x: 100, y: 100, w: 100, h: 50 };
    const free = snapMove(start, { x: -95, y: 20 }, layout, { threshold: 6, disabled: true });
    expect(free.rect).toEqual({ x: 5, y: 120, w: 100, h: 50 });
    expect(free.guides).toEqual([]);
    const locked = snapMove(start, { x: 30, y: 90 }, layout, { threshold: 6, gridStep: 0, lockAxis: "x" });
    expect(locked.rect).toEqual({ x: 130, y: 100, w: 100, h: 50 });
    const far = snapMove(start, { x: -80, y: 0 }, layout, { threshold: 6, gridStep: 0 });
    expect(far.guides).toEqual([]);
    expect(far.rect.x).toBe(20);
  });

  it("clamps moves inside the area", () => {
    const snapped = snapMove({ x: 100, y: 100, w: 100, h: 50 }, { x: 5000, y: -5000 }, layout, { threshold: 6, disabled: true });
    expect(snapped.rect).toEqual({ x: 1180, y: 0, w: 100, h: 50 });
  });

  it("snaps the dragged resize edge and respects min size + bounds", () => {
    const start = { x: 100, y: 100, w: 100, h: 50 };
    const resized = snapResize(start, "se", { x: 194, y: 0 }, layout, { threshold: 6, gridStep: 0, others: [{ x: 400, y: 100, w: 80, h: 50 }] });
    expect(resized.rect.w).toBe(300);
    expect(resized.guides[0]).toEqual({ axis: "x", position: 400, kind: "element" });
    const min = snapResize(start, "w", { x: 500, y: 0 }, layout, { threshold: 6, minWidth: 20 });
    expect(min.rect).toEqual({ x: 180, y: 100, w: 20, h: 50 });
    const bounded = snapResize({ x: 1100, y: 100, w: 100, h: 50 }, "e", { x: 500, y: 0 }, layout, { threshold: 6 });
    expect(bounded.rect.x + bounded.rect.w).toBe(1280);
  });

  it("converts a CSS threshold to canvas pixels", () => {
    expect(thresholdInCanvas(6, layout, { w: 640, h: 360 })).toBe(12);
    expect(thresholdInCanvas(6, layout, { w: 1280, h: 720 })).toBe(6);
  });
});
