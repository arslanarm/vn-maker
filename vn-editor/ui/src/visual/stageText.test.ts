import { describe, expect, it } from "vitest";
import { stageSpanStyle, stageTextStyle, type StageTextMetrics, type StageTextSpan } from "./stageText";

const faces = { regular: "assets/f.ttf", bold: null, italic: null, bold_italic: null };
const metrics: StageTextMetrics = {
  rect: { x: 0.05, y: 0.7, w: 0.9, h: 0.18 },
  name_rect: null,
  wrap_width: 864,
  hidden: false,
  source: "Hello",
  font: {
    family: null, color: "#ffffff", size: 22, line_height: 30, ascent: 20, descent: 5, baseline: 22,
    name_size: 20, name_line_height: 26,
  },
  font_file: "assets/f.ttf",
  font_faces: { dialogue: faces, name: faces, ui: faces },
  lines: [{ start: 0, end: 5, width: 60 }],
  spans: [],
};
const span: StageTextSpan = {
  start: 0, end: 5, bold: false, italic: false, faux_bold: false, faux_italic: false,
  underline: false, strike: false, color: null, size: 100, font: null,
};

describe("stage text field", () => {
  it("puts the first baseline on the player's, whatever font box the browser measured", () => {
    for (const box of [undefined, { ascent: 24, descent: 9 }]) {
      const style = stageTextStyle(metrics, { width: 960, height: 540 }, box);
      const { ascent, descent } = box ?? metrics.font;
      const baseline = style.top + (30 - ascent - descent) / 2 + ascent;
      expect(baseline).toBeCloseTo(0.7 * 540 + 22, 6);
      expect(style.left).toBeCloseTo(48, 6);
    }
  });

  it("uses the player's pixel metrics as they are (no second scaling)", () => {
    const style = stageTextStyle(metrics, { width: 480, height: 270 });
    expect(style).toMatchObject({ fontSize: 22, lineHeight: "30px", width: 864, fontKerning: "none" });
  });

  it("fakes bold and italic only when the font has no such face", () => {
    const faux = stageSpanStyle({ ...span, bold: true, italic: true, faux_bold: true, faux_italic: true }, 50);
    expect(faux).toMatchObject({ fontWeight: 400, fontStyle: "oblique 13.5deg", textShadow: "2px 0 0 currentColor" });
    const real = stageSpanStyle({ ...span, bold: true, italic: true }, 50);
    expect(real).toMatchObject({ fontWeight: 700, fontStyle: "italic" });
    expect(real).not.toHaveProperty("textShadow");
  });

  it("scales a run without moving its line", () => {
    const style = stageSpanStyle({ ...span, size: 150, color: "#ff0000", underline: true, strike: true }, 21);
    expect(style).toMatchObject({ fontSize: 32, lineHeight: 0, color: "#ff0000", textDecoration: "underline line-through" });
  });
});
