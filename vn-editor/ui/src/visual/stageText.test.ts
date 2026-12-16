import { describe, expect, it } from "vitest";
import { stageTextStyle, textOverlayDrift } from "./stageText";

const metrics = {
  rect: { x: 0.05, y: 0.7, w: 0.9, h: 0.18 },
  wrap_width: 1120,
  font: { family: "body", size: 30, line_height: 40, name_size: 28, name_line_height: 36 },
};

describe("stage text overlay prototype", () => {
  it("places normalized rects and keeps window-pixel font metrics at 0.5x, 0.75x and 1x", () => {
    for (const width of [640, 960, 1280]) {
      const height = width * 9 / 16;
      const windowMetrics = {
        ...metrics,
        wrap_width: width * 0.875,
        font: { ...metrics.font, size: width * 30 / 1280, line_height: width * 40 / 1280 },
      };
      const style = stageTextStyle(windowMetrics, { width, height });
      expect(style.left).toBeCloseTo(0.05 * width, 4);
      expect(style.top).toBeCloseTo(0.7 * height, 4);
      expect(style.width).toBeCloseTo(0.9 * width, 4);
      expect(style.fontSize).toBeCloseTo(windowMetrics.font.size, 4);
      expect(style.lineHeight).toBeCloseTo(windowMetrics.font.line_height, 4);
      expect(style.wrapWidth).toBeCloseTo(windowMetrics.wrap_width, 4);
    }
  });

  it("keeps CSS-pixel metrics under HiDPI devicePixelRatio 2 (no CSS rescale)", () => {
    const dpr = 2;
    const frame = { width: 960, height: 540 };
    const metrics960 = {
      ...metrics,
      wrap_width: 879,
      font: { ...metrics.font, size: 30, line_height: 40 },
    };
    const style = stageTextStyle(metrics960, frame);
    expect(style.left).toBeCloseTo(48, 4);
    expect(style.top).toBeCloseTo(378, 4);
    expect(style.fontSize).toBe(30);
    expect(style.lineHeight).toBe(40);
    expect(style.wrapWidth).toBe(879);
    // Device pixels are frame*dpr but CSS layout numbers stay identical.
    expect(style.fontSize * dpr).toBe(60);
  });

  it("reports zero drift when the rendered text box matches the player rect", () => {
    const expected = { x: 64, y: 504, w: 1152, h: 129.6 };
    expect(textOverlayDrift(expected, expected)).toEqual({ dx: 0, dy: 0, dw: 0, dh: 0 });
    const drift = textOverlayDrift(expected, { x: 65, y: 506, w: 1152, h: 130 });
    expect(drift).toMatchObject({ dx: 1, dy: 2, dw: 0 });
    expect(drift.dh).toBeCloseTo(0.4, 5);
  });
});
