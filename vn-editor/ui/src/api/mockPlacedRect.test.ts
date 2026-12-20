// #ct5qqije: the mock player's `vnMockPlacedRect` (public/mock-player/placed-rect.js)
// gives the same rectangles as vn-player's `layout::placed_rect`. The numbers
// are those of `placed_rect_handles_each_anchor_offset_clamp_and_scaling` in
// vn-player/src/layout.rs.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Rect = { x: number; y: number; w: number; h: number };
type Place = (area: Rect, scale: { x: number; y: number }, positioning: unknown, w: number, h: number) => Rect;

function load(): Place {
  const source = readFileSync(fileURLToPath(new URL("../../public/mock-player/placed-rect.js", import.meta.url)), "utf8");
  const root: { vnMockPlacedRect?: Place } = {};
  new Function("self", source)(root);
  return root.vnMockPlacedRect!;
}

const place = load();
const p = (anchor: string, x: number, y: number) => ({ anchor, offset: { x, y } });

describe("vnMockPlacedRect mirrors vn-player placed_rect", () => {
  // Native 1000×800 window: the area is the window, one theme unit = 1 px.
  const native = { x: 0, y: 0, w: 1000, h: 800 };
  const one = { x: 1, y: 1 };

  it("puts each of the 9 anchors where the player does", () => {
    const cases: Array<[string, number, number]> = [
      ["top_left", 0, 0],
      ["top_center", 450, 0],
      ["top_right", 900, 0],
      ["center_left", 0, 375],
      ["center", 450, 375],
      ["center_right", 900, 375],
      ["bottom_left", 0, 750],
      ["bottom_center", 450, 750],
      ["bottom_right", 900, 750],
    ];
    for (const [anchor, x, y] of cases) {
      expect(place(native, one, p(anchor, 0, 0), 100, 50), anchor).toEqual({ x, y, w: 100, h: 50 });
    }
  });

  it("moves by the offset and clamps on screen", () => {
    expect(place(native, one, p("bottom_center", 30, -40), 100, 50)).toMatchObject({ x: 480, y: 710 });
    expect(place(native, one, p("bottom_right", 5000, 5000), 100, 50)).toMatchObject({ x: 900, y: 750 });
    expect(place(native, one, p("top_left", -5000, -5000), 100, 50)).toMatchObject({ x: 0, y: 0 });
  });

  it("scales the offset (stretch) and anchors inside a letterboxed area (fit)", () => {
    // Stretch: 2000×1000 window for a 1000×500 theme, scale 2.
    expect(place({ x: 0, y: 0, w: 2000, h: 1000 }, { x: 2, y: 2 }, p("bottom_center", 10, -20), 200, 100)).toEqual({ x: 920, y: 860, w: 200, h: 100 });
    // Fit: 2000×2000 window, content area starts at y = 500.
    expect(place({ x: 0, y: 500, w: 2000, h: 1000 }, { x: 2, y: 2 }, p("bottom_center", 10, -20), 200, 100)).toEqual({ x: 920, y: 1360, w: 200, h: 100 });
  });

  it("treats a missing anchor as the centre, like the theme's default", () => {
    expect(place(native, one, { offset: { x: 0, y: 0 } }, 100, 50)).toMatchObject({ x: 450, y: 375 });
  });
});
