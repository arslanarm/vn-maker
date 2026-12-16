import { describe, expect, it } from "vitest";
import { nudgeFraction, nudgePixelDelta, nudgePositioning, nudgeRect, nudgeSteps } from "./nudge";
import type { Positioning, VisualLayout } from "./geometry";

function layout(): VisualLayout {
  return {
    viewport: { w: 1280, h: 720 },
    area: { x: 0, y: 0, w: 1280, h: 720 },
    scaling: "native",
    scale_x: 1,
    scale_y: 1,
    font_scale: 1,
    base_width: 1280,
    base_height: 720,
  };
}
function fitLayout(): VisualLayout {
  // 2560×1440 window, base 1280×720, fit → scale 2, area full.
  return { ...layout(), viewport: { w: 2560, h: 1440 }, area: { x: 0, y: 0, w: 2560, h: 1440 }, scaling: "fit", scale_x: 2, scale_y: 2, font_scale: 2 };
}

describe("keyboard nudge", () => {
  it("uses 1 theme unit, Shift 10, arrows only", () => {
    expect(nudgeSteps("ArrowLeft", false)).toEqual({ x: -1, y: 0 });
    expect(nudgeSteps("ArrowDown", true)).toEqual({ x: 0, y: 10 });
    expect(nudgeSteps("Enter", false)).toBeNull();
    expect(nudgePixelDelta("ArrowRight", true, fitLayout())).toEqual({ x: 20, y: 0 });
  });

  it("moves and clamps a rect on screen", () => {
    const moved = nudgeRect({ x: 100, y: 100, w: 100, h: 50 }, "ArrowLeft", true, layout());
    expect(moved.x).toBe(90);
    const clamped = nudgeRect({ x: 0, y: 0, w: 100, h: 50 }, "ArrowUp", true, layout());
    expect(clamped.y).toBe(0);
    const untouched = nudgeRect({ x: 10, y: 10, w: 100, h: 50 }, "KeyA", false, layout());
    expect(untouched.x).toBe(10);
  });

  it("nudges positioning offsets by 1/10 theme units and clamps to area", () => {
    const start: Positioning = { anchor: "bottom_center", offset: { x: 0, y: 0 } };
    const moved = nudgePositioning(start, { w: 100, h: 50 }, "ArrowRight", false, layout());
    expect(moved.offset).toEqual({ x: 1, y: 0 });
    const large = nudgePositioning(start, { w: 100, h: 50 }, "ArrowUp", true, layout());
    expect(large.offset).toEqual({ x: 0, y: -10 });
    const bottom = nudgePositioning({ anchor: "bottom_center", offset: { x: 0, y: 0 } }, { w: 100, h: 50 }, "ArrowDown", true, layout());
    expect(bottom.offset.y).toBe(0);
  });

  it("nudges fraction positions in theme units under fit scaling", () => {
    const start = { x: 0.5, y: 0.5 };
    const moved = nudgeFraction(start, "ArrowRight", false, fitLayout());
    // 1 theme unit = 2 px = 2/2560 of the area width.
    expect(moved.x).toBeCloseTo(0.5 + 2 / 2560, 5);
    const clamped = nudgeFraction({ x: 0, y: 0 }, "ArrowLeft", true, layout());
    expect(clamped.x).toBe(0);
  });
});
