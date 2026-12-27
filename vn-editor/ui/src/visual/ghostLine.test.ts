import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, clone } from "../theme/defaults";
import { ghostLineRect } from "./ghostLine";
import type { VisualLayout } from "./geometry";

const layout = (w: number, h: number, scale = 1): VisualLayout => ({
  viewport: { w, h }, area: { x: 0, y: 0, w, h }, scaling: "stretch", scale_x: scale, scale_y: scale, font_scale: scale, base_width: 1280, base_height: 720,
});
const near = (rect: { x: number; y: number; w: number; h: number } | null, x: number, y: number, w: number, h: number) => {
  expect(rect).not.toBeNull();
  expect(rect!.x).toBeCloseTo(x, 4);
  expect(rect!.y).toBeCloseTo(y, 4);
  expect(rect!.w).toBeCloseTo(w, 4);
  expect(rect!.h).toBeCloseTo(h, 4);
};

describe("the ghost dialogue box sits where the player puts the box (QA P2-9)", () => {
  it("uses the default box: margins, bottom gap and height", () => {
    // 24 px margins, 24 px from the bottom, 250 px high on 1280×720.
    near(ghostLineRect(DEFAULT_THEME, layout(1280, 720)), 24 / 1280, (720 - 24 - 250) / 720, 1232 / 1280, 250 / 720);
  });
  it("scales with the frame and falls back to the base size without a layout", () => {
    near(ghostLineRect(DEFAULT_THEME, layout(640, 360, 0.5)), 24 / 1280, (720 - 24 - 250) / 720, 1232 / 1280, 250 / 720);
    near(ghostLineRect(DEFAULT_THEME, null), 24 / 1280, (720 - 24 - 250) / 720, 1232 / 1280, 250 / 720);
  });
  it("follows a placed box and the ADV band", () => {
    const placed = clone(DEFAULT_THEME);
    placed.dialogue.box.positioning = { anchor: "top_center", offset: { x: 0, y: 10 } };
    placed.dialogue.box.layout.width = 640;
    near(ghostLineRect(placed, layout(1280, 720)), 320 / 1280, 10 / 720, 640 / 1280, 250 / 720);
    const adv = clone(DEFAULT_THEME);
    adv.dialogue.mode = "adv";
    near(ghostLineRect(adv, layout(1280, 720)), 0, (720 - 260) / 720, 1, 260 / 720);
  });
});
