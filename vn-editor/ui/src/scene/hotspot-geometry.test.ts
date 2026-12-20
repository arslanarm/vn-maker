import { describe, expect, it } from "vitest";
import { areaInFrame, clientPointToNormalized, resizeRect, visibleBox, zoneSpace, insertVertex, moveArea, moveVertex, normalizedRect, normalizedToPercent, polygonFromStroke, rectToPolygon, selfIntersects } from "./hotspot-geometry";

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

describe("editing a hotspot on the stage", () => {
  const square = [
    { x: 0.1, y: 0.1 },
    { x: 0.3, y: 0.1 },
    { x: 0.3, y: 0.3 },
    { x: 0.1, y: 0.3 },
  ];

  it("moves one point and keeps it on the picture", () => {
    expect(moveVertex(square, 2, { x: 0.5, y: 1.4 })[2]).toEqual({ x: 0.5, y: 1 });
    expect(moveVertex(square, 9, { x: 0.5, y: 0.5 })).toBe(square);
  });

  it("adds a point on the nearest edge", () => {
    const added = insertVertex(square, { x: 0.31, y: 0.2 })!;
    expect(added.index).toBe(2);
    expect(added.points[2]).toEqual({ x: 0.31, y: 0.2 });
    expect(added.points).toHaveLength(5);
    const full = Array.from({ length: 64 }, (_, i) => ({ x: 0.5 + 0.4 * Math.cos(i / 10), y: 0.5 + 0.4 * Math.sin(i / 10) }));
    expect(insertVertex(full, { x: 0.5, y: 0.5 })).toBeNull();
  });

  it("deletes a point but keeps three", () => {
    expect(deletePolygonVertex(square, 0)).toHaveLength(3);
    expect(deletePolygonVertex(square.slice(0, 3), 0)).toBeNull();
  });

  it("moves a whole area without changing its shape at the edges", () => {
    expect(moveArea({ kind: "rect", x: 0.8, y: 0.1, w: 0.15, h: 0.2 }, 0.2, -0.3)).toEqual({ kind: "rect", x: 0.85, y: 0, w: 0.15, h: 0.2 });
    const moved = moveArea({ kind: "polygon", points: square }, -0.5, 0.05);
    expect(moved).toEqual({ kind: "polygon", points: [{ x: 0, y: 0.15 }, { x: 0.2, y: 0.15 }, { x: 0.2, y: 0.35 }, { x: 0, y: 0.35 }] });
  });

  it("turns a rectangle into four points for point editing", () => {
    expect(rectToPolygon({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 })).toEqual([{ x: 0.1, y: 0.2 }, { x: 0.4, y: 0.2 }, { x: 0.4, y: 0.6 }, { x: 0.1, y: 0.6 }]);
  });

  it("knows a bow tie from a square", () => {
    expect(selfIntersects(square)).toBe(false);
    expect(selfIntersects([square[0], square[2], square[1], square[3]])).toBe(true);
  });

  it("smooths a drawn stroke into at most 64 points", () => {
    const circle = Array.from({ length: 500 }, (_, i) => ({ x: 0.5 + 0.3 * Math.cos((i / 500) * Math.PI * 2), y: 0.5 + 0.3 * Math.sin((i / 500) * Math.PI * 2) }));
    const shape = polygonFromStroke(circle)!;
    expect(shape.length).toBeGreaterThanOrEqual(3);
    expect(shape.length).toBeLessThanOrEqual(64);
    expect(selfIntersects(shape)).toBe(false);
    const box = polygonBounds(shape)!;
    expect(box.w).toBeGreaterThan(0.55);
  });

  it("ignores a stroke too small to click", () => {
    expect(polygonFromStroke([{ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.505 }, { x: 0.5, y: 0.51 }])).toBeNull();
  });
});

describe("zones on the picture, edited through a camera (#4nnjevcw)", () => {
  const frame = { width: 1280, height: 720 };
  const wide = { width: 1920, height: 1080 };
  const zoomed = zoneSpace({ zoom: 2, x: 0.5, y: 0.5 }, wide, frame);

  it("a rectangle is shown through the camera, and parts outside the frame are kept", () => {
    const shown = areaInFrame({ kind: "rect", x: 0.1, y: 0.3, w: 0.3, h: 0.2 }, zoomed);
    expect(shown.kind).toBe("rect");
    if (shown.kind !== "rect") return;
    // Window 0.25..0.75: x 0.1 -> -0.3, x 0.4 -> 0.3 of the frame.
    expect(shown.x).toBeCloseTo(-0.3, 9);
    expect(shown.w).toBeCloseTo(0.6, 9);
    expect(shown.y).toBeCloseTo(0.1, 9);
    expect(shown.h).toBeCloseTo(0.4, 9);
  });

  it("a polygon is shown point by point, and back again", () => {
    const points = [{ x: 0.3, y: 0.3 }, { x: 0.6, y: 0.35 }, { x: 0.45, y: 0.7 }];
    const shown = areaInFrame({ kind: "polygon", points }, zoomed);
    if (shown.kind !== "polygon") throw new Error("polygon expected");
    expect(shown.points[0].x).toBeCloseTo(0.1, 9);
    shown.points.forEach((point, i) => {
      const back = zoomed.toPicture(point);
      expect(back.x).toBeCloseTo(points[i].x, 9);
      expect(back.y).toBeCloseTo(points[i].y, 9);
    });
  });

  it("dragging one corner keeps the opposite corner, even outside the frame", () => {
    // Its left edge (x 0.1) is outside the zoomed window (0.25..0.75).
    const stored = { x: 0.1, y: 0.3, w: 0.3, h: 0.2 };
    const resized = resizeRect(stored, 2, zoomed.toPicture({ x: 0.9, y: 0.9 }));
    expect(resized.x).toBe(0.1);
    expect(resized.y).toBe(0.3);
    expect(resized.x + resized.w).toBeCloseTo(0.25 + 0.9 * 0.5, 3);
  });

  it("without a camera nothing moves", () => {
    const same = zoneSpace(null, wide, frame);
    const shown = areaInFrame({ kind: "rect", x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, same);
    if (shown.kind !== "rect") throw new Error("rect expected");
    expect(shown.x).toBeCloseTo(0.1, 12);
    expect(shown.y).toBeCloseTo(0.2, 12);
    expect(shown.w).toBeCloseTo(0.3, 12);
    expect(shown.h).toBeCloseTo(0.4, 12);
  });
});

describe("visibleBox: the on-stage part of a zone", () => {
  it("cuts a zone reaching past the frame where the frame ends, without moving it", () => {
    expect(visibleBox({ kind: "rect", x: -0.3, y: 0.1, w: 0.6, h: 0.4 })).toEqual({ x: 0, y: 0.1, w: 0.3, h: 0.4 });
    const corner = visibleBox({ kind: "rect", x: 0.8, y: 0.9, w: 0.4, h: 0.4 });
    expect(corner?.w).toBeCloseTo(0.2, 9);
    expect(corner?.h).toBeCloseTo(0.1, 9);
  });
  it("is null for a zone wholly outside the frame", () => {
    expect(visibleBox({ kind: "rect", x: -0.5, y: 0.1, w: 0.3, h: 0.4 })).toBeNull();
  });
  it("uses a polygon's bounds", () => {
    const box = visibleBox({ kind: "polygon", points: [{ x: -0.1, y: 0.2 }, { x: 0.3, y: 0.2 }, { x: 0.1, y: 0.6 }] });
    expect(box?.x).toBe(0);
    expect(box?.y).toBeCloseTo(0.2, 9);
    expect(box?.w).toBeCloseTo(0.3, 9);
    expect(box?.h).toBeCloseTo(0.4, 9);
  });
});
