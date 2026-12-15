import { describe, expect, it } from "vitest";
import { clientPointToNormalized, normalizedRect, normalizedToPercent } from "./hotspot-geometry";

describe("hotspot preview coordinate conversion", () => {
  it.each([
    ["16:9", { left: 100, top: 50, width: 640, height: 360 }],
    ["4:3", { left: 100, top: 50, width: 480, height: 360 }],
    ["21:9", { left: 100, top: 50, width: 840, height: 360 }],
  ])("normalizes points correctly on %s preview bounds", (_aspect, bounds) => {
    expect(clientPointToNormalized(bounds, bounds.left, bounds.top)).toEqual({ x: 0, y: 0 });
    expect(clientPointToNormalized(bounds, bounds.left + bounds.width, bounds.top + bounds.height)).toEqual({ x: 1, y: 1 });
    const center = clientPointToNormalized(bounds, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    expect(center.x).toBeCloseTo(0.5, 6);
    expect(center.y).toBeCloseTo(0.5, 6);
    expect(normalizedToPercent(center)).toEqual({ left: "50%", top: "50%" });
  });

  it("round-trips a drawn rectangle regardless of aspect changes", () => {
    const draw = { left: 200, top: 100, width: 400, height: 300 };
    const start = clientPointToNormalized(draw, 260, 130);
    const end = clientPointToNormalized(draw, 460, 280);
    const rect = normalizedRect(start.x, start.y, end.x, end.y);
    expect(rect).toEqual({ x: 0.15, y: 0.1, w: 0.5, h: 0.5 });
    // Same normalized area on another aspect renders at percentages independent of pixel size.
    expect({ left: rect.x * 100, top: rect.y * 100, width: rect.w * 100, height: rect.h * 100 }).toEqual({
      left: 15, top: 10, width: 50, height: 50,
    });
  });

  it("clamps and enforces a minimum rectangle size at the edges", () => {
    expect(clientPointToNormalized({ left: 0, top: 0, width: 100, height: 100 }, -20, 150)).toEqual({ x: 0, y: 1 });
    expect(normalizedRect(0.99, 0.99, 0.995, 0.995, 0.02)).toEqual({ x: 0.98, y: 0.98, w: 0.02, h: 0.02 });
  });
});

import { deletePolygonVertex, polygonBounds, stampBounds } from "./hotspot-geometry";

describe("hotspot polygon and stamp bounds", () => {
  it("deletes vertices only while at least three remain", () => {
    const triangle = [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.1 }, { x: 0.25, y: 0.4 }];
    expect(deletePolygonVertex(triangle, 1)).toBeNull();
    const quad = [...triangle, { x: 0.6, y: 0.5 }];
    expect(deletePolygonVertex(quad, 3)).toEqual(triangle);
    expect(deletePolygonVertex(quad, 9)).toBeNull();
  });

  it("computes polygon and rect stamp bounds clamped to the stage", () => {
    const bounds = polygonBounds([{ x: 0.2, y: 0.1 }, { x: 0.6, y: 0.7 }, { x: 0.3, y: 0.4 }]);
    expect(bounds).toMatchObject({ x: 0.2, y: 0.1 });
    expect(bounds!.w).toBeCloseTo(0.4, 6); expect(bounds!.h).toBeCloseTo(0.6, 6);
    const rect = stampBounds({ kind: "rect", x: 0.9, y: 0.8, w: 0.4, h: 0.5 });
    expect(rect.x).toBeCloseTo(0.9, 6); expect(rect.y).toBeCloseTo(0.8, 6);
    expect(rect.w).toBeCloseTo(0.1, 6); expect(rect.h).toBeCloseTo(0.2, 6);
    const polygon = stampBounds({ kind: "polygon", points: [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.6 }] });
    expect(polygon).toMatchObject({ x: 0.1, y: 0.2 });
    expect(polygon.w).toBeCloseTo(0.4, 6); expect(polygon.h).toBeCloseTo(0.4, 6);
  });
});
