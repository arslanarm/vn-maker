import { describe, expect, it } from "vitest";
import { stageTextStyle, textOverlayDrift } from "./stageText";

const metrics = {
  rect: { x: 0.05, y: 0.7, w: 0.9, h: 0.18 },
  wrap_width: 1120,
  font: { family: "body", size: 30, line_height: 40, name_size: 28, name_line_height: 36 },
};

describe("stage text overlay prototype", () => {
  it("scales player metrics to the preview CSS box at 0.5x, 0.75x and 1x", () => {
    for (const scale of [0.5, 0.75, 1]) {
      const style = stageTextStyle(metrics, { width: 1280 * scale, height: 720 * scale });
      expect(style.left).toBeCloseTo(64 * scale, 4);
      expect(style.top).toBeCloseTo(504 * scale, 4);
      expect(style.width).toBeCloseTo(1152 * scale, 4);
      expect(style.fontSize).toBeCloseTo(30 * scale, 4);
      expect(style.lineHeight).toBeCloseTo(40 * scale, 4);
      expect(style.wrapWidth).toBeCloseTo(1120 * scale, 4);
    }
  });

  it("reports zero drift when the rendered text box matches the player rect", () => {
    const expected = { x: 64, y: 504, w: 1152, h: 129.6 };
    expect(textOverlayDrift(expected, expected)).toEqual({ dx: 0, dy: 0, dw: 0, dh: 0 });
    const drift = textOverlayDrift(expected, { x: 65, y: 506, w: 1152, h: 130 });
    expect(drift).toMatchObject({ dx: 1, dy: 2, dw: 0 });
    expect(drift.dh).toBeCloseTo(0.4, 5);
  });
});
