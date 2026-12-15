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
