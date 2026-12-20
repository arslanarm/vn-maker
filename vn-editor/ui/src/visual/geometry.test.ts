import { describe, expect, it } from "vitest";
import {
  dragRectToFraction,
  effectiveAnchor,
  usualAnchor,
  usualAnchorFor,
  dragRectToPlacement,
  nearestAnchor,
  placeByPositioning,
  resizeFieldValue,
  resizeRect,
  type VisualLayout,
} from "./geometry";

function layout(scaling: VisualLayout["scaling"], w: number, h: number, baseW = 1000, baseH = 500): VisualLayout {
  let scale_x = 1;
  let scale_y = 1;
  let area = { x: 0, y: 0, w, h };
  if (scaling === "stretch") {
    scale_x = w / baseW;
    scale_y = h / baseH;
  } else if (scaling === "fit") {
    const s = Math.min(w / baseW, h / baseH);
    scale_x = s;
    scale_y = s;
    const aw = baseW * s;
    const ah = baseH * s;
    area = { x: (w - aw) / 2, y: (h - ah) / 2, w: aw, h: ah };
  }
  return { viewport: { w, h }, area, scaling, scale_x, scale_y, font_scale: Math.min(scale_x, scale_y), base_width: baseW, base_height: baseH };
}

describe("drag rect → placement", () => {
  it("picks the nearest 9-point anchor and offset in theme units", () => {
    const native = layout("native", 1000, 800);
    const bottomRight = dragRectToPlacement({ x: 850, y: 700, w: 100, h: 50 }, native);
    expect(bottomRight).toEqual({ anchor: "bottom_right", offset: { x: -50, y: -50 } });
    const topLeft = dragRectToPlacement({ x: 20, y: 30, w: 100, h: 50 }, native);
    expect(topLeft.anchor).toBe("top_left");
    expect(topLeft.offset).toEqual({ x: 20, y: 30 });
    const center = dragRectToPlacement({ x: 450, y: 375, w: 100, h: 50 }, native);
    expect(center).toEqual({ anchor: "center", offset: { x: 0, y: 0 } });
    expect(nearestAnchor({ x: 300, y: 100, w: 100, h: 50 }, native.area)).toBe("top_center");
  });

  it("round-trips placement through the player formula", () => {
    const native = layout("native", 1000, 800);
    const rect = { x: 120, y: 240, w: 200, h: 80 };
    const placement = dragRectToPlacement(rect, native);
    expect(placeByPositioning(native, placement, 200, 80)).toEqual(rect);
  });

  it("handles fit letterboxing and stretch scaling", () => {
    // Fit: 2000×2000 with base 1000×500 → content 2000×1000 at y=500, scale 2.
    const fit = layout("fit", 2000, 2000);
    expect(fit.area).toEqual({ x: 0, y: 500, w: 2000, h: 1000 });
    const fitPlacement = dragRectToPlacement({ x: 920, y: 1360, w: 200, h: 100 }, fit);
    expect(fitPlacement).toEqual({ anchor: "bottom_center", offset: { x: 10, y: -20 } });
    expect(placeByPositioning(fit, fitPlacement, 200, 100)).toEqual({ x: 920, y: 1360, w: 200, h: 100 });
    // Stretch: 2000×1000 with base 1000×500 → scale 2 on both axes.
    const stretch = layout("stretch", 2000, 1000);
    const stretchPlacement = dragRectToPlacement({ x: 920, y: 860, w: 200, h: 100 }, stretch);
    expect(stretchPlacement).toEqual({ anchor: "bottom_center", offset: { x: 10, y: -20 } });
  });

  it("clamps a dragged rect on screen before converting", () => {
    const native = layout("native", 1000, 800);
    const placement = dragRectToPlacement({ x: 5000, y: -5000, w: 100, h: 50 }, native);
    expect(placement.offset.x).toBeLessThanOrEqual(0);
    expect(placement.offset.y).toBeGreaterThanOrEqual(0);
    expect(placeByPositioning(native, placement, 100, 50)).toEqual({ x: 900, y: 0, w: 100, h: 50 });
  });

  it("converts fraction positions for choices/title buttons", () => {
    const native = layout("native", 1000, 800);
    expect(dragRectToFraction({ x: 250, y: 150, w: 100, h: 50 }, native)).toEqual({ x: 0.3, y: 0.219 });
  });
});

describe("resize → theme values", () => {
  it("maps theme-unit sizes, fractions, grid counts and gaps", () => {
    const native = layout("native", 1000, 800);
    const start = { x: 100, y: 100, w: 200, h: 100 };
    expect(resizeFieldValue("dialogue.box.layout.width", 400, start, { ...start, w: 250 }, native)).toBe(250);
    expect(resizeFieldValue("dialogue.box.layout.height", 250, start, { ...start, h: 120 }, native)).toBe(120);
    expect(resizeFieldValue("choices.height", 58, start, { ...start, h: 75 }, native)).toBe(75);
    expect(resizeFieldValue("toasts.padding", 18, start, { ...start, w: 300, h: 200 }, native)).toBe(27);
    expect(resizeFieldValue("save_slots.grid.columns", 3, start, { ...start, w: 400 }, native)).toBe(6);
    expect(resizeFieldValue("save_slots.grid.rows", 4, start, { ...start, h: 50 }, native)).toBe(2);
    expect(resizeFieldValue("save_slots.grid.gap_x", 10, start, { ...start, w: 300 }, native)).toBe(15);
    expect(resizeFieldValue("dialogue.adv.text_width", 0.5, start, { ...start, w: 300 }, native)).toBe(0.75);
    const stretch = layout("stretch", 2000, 1000);
    expect(resizeFieldValue("dialogue.box.layout.width", 400, { ...start, w: 400 }, { ...start, w: 500 }, stretch)).toBe(250);
  });

  it("clamps resize handles to area bounds and minimum size", () => {
    const native = layout("native", 1000, 800);
    const start = { x: 900, y: 750, w: 100, h: 50 };
    expect(resizeRect(start, "se", { x: 300, y: 200 }, native.area, 20, 20)).toEqual({ x: 900, y: 750, w: 100, h: 50 });
    expect(resizeRect(start, "nw", { x: 950, y: 800 }, native.area, 20, 20)).toEqual({ x: 980, y: 780, w: 20, h: 20 });
  });
});

describe("«Sticks to» shows where the element sits when no anchor is saved (#6ht9abd8)", () => {
  const preview = {
    viewport: { w: 1280, h: 720 },
    area: { x: 0, y: 0, w: 1, h: 1 },
    scaling: "native",
    scale_x: 1,
    scale_y: 1,
    font_scale: 1,
    base_width: 1280,
    base_height: 720,
  } as VisualLayout;
  const px = (x: number, y: number, w: number, h: number) => ({ x: x / 1280, y: y / 720, w: w / 1280, h: h / 720 });

  it("a centred title sits at the top centre", () => {
    expect(usualAnchor(px(456, 66, 160, 72), preview)).toBe("top_center");
  });

  it("the default dialogue box sits at the bottom centre", () => {
    expect(usualAnchor(px(0, 470, 1280, 250), preview)).toBe("bottom_center");
  });

  it("a saved anchor wins, even when the frame is nearer another cell", () => {
    const usual = usualAnchor(px(456, 66, 160, 72), preview);
    expect(effectiveAnchor("bottom_left", usual, "top_left")).toBe("bottom_left");
    expect(effectiveAnchor(undefined, usual, "top_left")).toBe("top_center");
    expect(effectiveAnchor(undefined, null, "top_left")).toBe("top_left");
  });

  it("is the cell a drag would write, so it does not jump when the drag starts", () => {
    const frame = px(456, 66, 160, 72);
    const layoutPx = { ...preview, area: { x: 0, y: 0, w: 1280, h: 720 } } as VisualLayout;
    const written = dragRectToPlacement({ x: 456, y: 66, w: 160, h: 72 }, layoutPx).anchor;
    expect(usualAnchor(frame, preview)).toBe(written);
  });

  it("only the selected element's own anchor setting gets the computed cell", () => {
    const place = { fields: ["title.title_positioning"], anchor: "top_center" };
    expect(usualAnchorFor("title.title_positioning.anchor", place)).toBe("top_center");
    expect(usualAnchorFor("title.subtitle_positioning.anchor", place)).toBeNull();
    expect(usualAnchorFor("title.title_positioning.anchor", null)).toBeNull();
  });
});
