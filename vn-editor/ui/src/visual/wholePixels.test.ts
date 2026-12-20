import { describe, expect, it } from "vitest";
import { dragRectToPlacement, type VisualLayout } from "./geometry";
import { applyThemePatches } from "./gesture";
import { nudgePositioning } from "./nudge";
import { editShift, isShiftPath, shownShift, wholePixels } from "./wholePixels";

// 1280×720 base shown at 955 px wide: one screen pixel is ≈1.34 theme pixels,
// which is how a drag used to save values such as 105.642.
function fit(): VisualLayout {
  const s = 955 / 1280;
  return {
    viewport: { w: 955, h: 537.1875 },
    area: { x: 0, y: 0, w: 955, h: 537.1875 },
    scaling: "fit",
    scale_x: s,
    scale_y: s,
    font_scale: s,
    base_width: 1280,
    base_height: 720,
  };
}

describe("«Сдвиг» is whole pixels (#43fneev6)", () => {
  it("shows a fractional shift rounded, never as -0", () => {
    expect(wholePixels(105.642)).toBe(106);
    expect(wholePixels(-26.998)).toBe(-27);
    expect(Object.is(wholePixels(-0.3), 0)).toBe(true);
    expect(wholePixels(Number.NaN)).toBe(0);
    expect(shownShift({ x: 105.642, y: 119.432 })).toEqual({ x: 106, y: 119 });
    expect(shownShift({})).toEqual({ x: 0, y: 0 });
  });

  it("a drag on the stage writes integers", () => {
    const placed = dragRectToPlacement({ x: 431.3, y: 97.7, w: 160.2, h: 47.9 }, fit());
    expect(Number.isInteger(placed.offset.x)).toBe(true);
    expect(Number.isInteger(placed.offset.y)).toBe(true);
  });

  it("arrow keys write integers and step from the number the field shows", () => {
    const moved = nudgePositioning({ anchor: "top_center", offset: { x: 105.642, y: 119.632 } }, { w: 100, h: 40 }, "ArrowRight", false, fit());
    // Shown 106 → 107; the other axis is rounded too, it is one write.
    expect(moved.offset).toEqual({ x: 107, y: 120 });
    const big = nudgePositioning({ anchor: "top_center", offset: { x: 0, y: 40 } }, { w: 100, h: 40 }, "ArrowUp", true, fit());
    expect(big.offset).toEqual({ x: 0, y: 30 });
  });

  it("typing one axis writes it whole and keeps the other exactly as saved", () => {
    const edited = editShift({ x: 105.642, y: 119.632 }, "x", 40.4);
    expect(edited).toEqual({ x: 40, y: 119.632 });
  });

  it("an untouched fractional shift stays byte-identical in the saved JSON", () => {
    const theme = { title: { title_positioning: { anchor: "top_center", offset: { x: 105.642, y: -26.998 } } } } as any;
    const before = JSON.stringify(theme.title.title_positioning);
    // Showing it changes nothing…
    shownShift(theme.title.title_positioning.offset);
    // …and editing another setting keeps it as it was.
    const after = applyThemePatches(theme, [{ path: "title.title_text.size", value: 80 }]) as any;
    expect(JSON.stringify(after.title.title_positioning)).toBe(before);
    expect(JSON.stringify(after)).toContain("105.642");
  });

  it("applies only to the shift of a placement, not to shadows", () => {
    expect(isShiftPath("title.title_positioning.offset")).toBe(true);
    expect(isShiftPath("dialogue.box.positioning.offset.x")).toBe(true);
    expect(isShiftPath("save_slots.grid_positioning.offset.y")).toBe(true);
    expect(isShiftPath("positioning.offset")).toBe(true);
    expect(isShiftPath("dialogue.text_shadow.offset")).toBe(false);
    expect(isShiftPath("title.title_positioning.anchor")).toBe(false);
  });
});
