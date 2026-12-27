import { describe, expect, it } from "vitest";
import { letterOrigin, measureFirstBaseline, stageSpanStyle, stageTextStyle, stageTextZoom, type StageTextMetrics, type StageTextSpan } from "./stageText";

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
  it("puts the first baseline on the player's, wherever the browser has it in the block", () => {
    for (const measured of [undefined, 22, 24.5]) {
      const style = stageTextStyle(metrics, { width: 960, height: 540 }, measured);
      const inBlock = measured ?? (30 - 20 - 5) / 2 + 20;
      expect(letterOrigin(style).top + inBlock).toBeCloseTo(0.7 * 540 + 22, 6);
      expect(letterOrigin(style).left).toBeCloseTo(48, 6);
    }
  });

  it("puts the block on whole pixels and the letters on the exact place", () => {
    const odd = { ...metrics, rect: { ...metrics.rect, x: 0.05031, y: 0.70047 } };
    for (const zoom of [1, 32]) {
      const style = stageTextStyle(odd, { width: 956, height: 537.75 }, 22, zoom);
      expect(Number.isInteger(style.left) && Number.isInteger(style.top)).toBe(true);
      expect(style.paddingLeft).toBeGreaterThanOrEqual(0);
      expect(style.paddingLeft / zoom).toBeLessThan(1);
      expect(letterOrigin(style, zoom).left).toBeCloseTo(0.05031 * 956, 6);
      expect(letterOrigin(style, zoom).top + 22).toBeCloseTo(0.70047 * 537.75 + odd.font.baseline, 6);
    }
  });

  it("measures the baseline relative to the block and leaves no probe behind", () => {
    const children: object[] = [];
    const probe = {
      style: { cssText: "" },
      getBoundingClientRect: () => ({ bottom: 423 }),
      remove: () => children.splice(0, 1),
    };
    const block = {
      ownerDocument: { createElement: () => probe },
      prepend: (child: object) => children.unshift(child),
      getBoundingClientRect: () => ({ top: 400.5 }),
    } as unknown as HTMLElement;
    expect(measureFirstBaseline(block)).toBe(22.5);
    expect(measureFirstBaseline(block, 0.25)).toBe(22.25);
    expect(children).toEqual([]);
  });

  it("enlarges the layout only where the browser rounds letter advances", () => {
    const browser = (rounds: boolean) => {
      const probe = {
        style: { cssText: "", fontFamily: "", fontSize: "" },
        textContent: "",
        getBoundingClientRect() {
          const advance = parseFloat(this.style.fontSize) * 0.443;
          return { width: this.textContent.length * (rounds ? Math.round(advance) : advance) };
        },
        remove: () => {},
      };
      return { ownerDocument: { createElement: () => probe }, append: () => {} } as unknown as HTMLElement;
    };
    expect(stageTextZoom(browser(false), "f", 23)).toBe(1);
    expect(stageTextZoom(browser(true), "f", 23)).toBe(32);

    const style = stageTextStyle(metrics, { width: 960, height: 540 }, 22, 8);
    expect(style).toMatchObject({ fontSize: 176, lineHeight: "240px", width: 6912, transform: "scale(0.125)" });
    expect(letterOrigin(style, 8).top).toBeCloseTo(0.7 * 540, 6);
    expect(stageSpanStyle({ ...span, size: 150, faux_bold: true, bold: true }, 20, 8)).toMatchObject({
      fontSize: 240,
      textShadow: "9.6px 0 0 currentColor",
    });
  });

  it("shows the player's letters at the stage's size, with the player's row breaks", () => {
    for (const [scale, zoom] of [[0.75, 1], [0.75, 32], [1.25, 1]]) {
      const frame = { width: 1280 * scale, height: 720 * scale, scale };
      const style = stageTextStyle({ ...metrics, font: { ...metrics.font, letter_spacing: 3 } }, frame, 22, zoom);
      // Laid out exactly as the player does, then scaled as one block.
      expect(style.width / zoom).toBe(metrics.wrap_width);
      expect(style.fontSize / zoom).toBe(metrics.font.size);
      expect(style.lineHeight).toBe(`${30 * zoom}px`);
      expect(style.letterSpacing).toBe(`${3 * zoom}px`);
      expect(style.transform).toBe(`scale(${1 / (zoom / scale)})`);
      const origin = letterOrigin(style, zoom, scale);
      expect(origin.left).toBeCloseTo(0.05 * 1280 * scale, 6);
      expect(origin.top + 22 * scale).toBeCloseTo((0.7 * 720 + 22) * scale, 6);
      // An answer stays centred on its button.
      const answer = { ...metrics, align: "center" as const, wrap_width: 440, rect: { x: 0.3, y: 0.4, w: 0.4, h: 0.1 } };
      const centred = stageTextStyle(answer, frame, 22, zoom);
      expect(letterOrigin(centred, zoom, scale).left + 220 * scale).toBeCloseTo(0.5 * 1280 * scale, 6);
    }
  });

  it("places a caption block by its alignment and keeps its letter spacing", () => {
    const caption: StageTextMetrics = {
      ...metrics,
      rect: { x: 0.2, y: 0.1, w: 0.6, h: 0.12 },
      wrap_width: 576,
      align: "left",
      font: { ...metrics.font, family: "name", size: 40, line_height: 50, letter_spacing: 3, baseline: 40 },
      lines: [{ start: 0, end: 5, width: 120 }, { start: 6, end: 10, width: 80 }],
    };
    const frame = { width: 1280, height: 720 };
    const left = stageTextStyle(caption, frame, 40);
    expect(left.textAlign).toBe("left");
    expect(left.letterSpacing).toBe("3px");
    expect(letterOrigin(left).left).toBeCloseTo(0.2 * 1280, 6);
    expect(letterOrigin(left).top + 40).toBeCloseTo(0.1 * 720 + 40, 6);
    const right = stageTextStyle({ ...caption, align: "right" }, frame, 40);
    expect(right.textAlign).toBe("right");
    expect(letterOrigin(right).left).toBeCloseTo(0.2 * 1280, 6);
    // The block is centred vertically on the player's two rows: one row while
    // typing moves it down by half a line.
    const centred = stageTextStyle(caption, frame, 40, 1, 1);
    expect(letterOrigin(centred).top - letterOrigin(left).top).toBeCloseTo(caption.font.line_height / 2, 6);
  });

  it("uses the player's pixel metrics as they are (no second scaling)", () => {
    const style = stageTextStyle(metrics, { width: 480, height: 270 });
    expect(style).toMatchObject({ fontSize: 22, lineHeight: "30px", width: 864, fontKerning: "none" });
  });

  it("fakes bold and italic only when the font has no such face", () => {
    const faux = stageSpanStyle({ ...span, bold: true, italic: true, faux_bold: true, faux_italic: true }, 50);
    expect(faux).toMatchObject({ fontWeight: 400, fontStyle: "italic", textShadow: "2px 0 0 currentColor" });
    const real = stageSpanStyle({ ...span, bold: true, italic: true }, 50);
    expect(real).toMatchObject({ fontWeight: 700, fontStyle: "italic" });
    expect(real).not.toHaveProperty("textShadow");
  });

  it("scales a run without moving its line", () => {
    const style = stageSpanStyle({ ...span, size: 150, color: "#ff0000", underline: true, strike: true }, 21);
    expect(style).toMatchObject({ fontSize: 32, lineHeight: 0, color: "#ff0000", textDecoration: "underline line-through" });
  });

  it("centres an answer on its button and keeps its rows centred as they grow", () => {
    const answer: StageTextMetrics = {
      ...metrics,
      rect: { x: 0.25, y: 0.4, w: 0.5, h: 0.1 },
      wrap_width: 440,
      align: "center",
      choice: 1,
      lines: [{ start: 0, end: 5, width: 60 }],
    };
    const frame = { width: 960, height: 540 };
    const style = stageTextStyle(answer, frame, 22);
    // The wrap box sits in the middle of the button, its rows centred in it.
    expect(letterOrigin(style).left).toBeCloseTo(480 - 220, 6);
    expect(style).toMatchObject({ textAlign: "center", whiteSpace: "pre-wrap", width: 440 });
    expect(letterOrigin(style).top + 22).toBeCloseTo(0.4 * 540 + 22, 6);
    // Typed onto a second row: the player centres both rows on the button, so
    // the block goes up half a row; back to one row, it comes down again.
    const two = stageTextStyle(answer, frame, 22, 1, 2);
    expect(letterOrigin(two).top).toBeCloseTo(letterOrigin(style).top - 15, 6);
    expect(letterOrigin(stageTextStyle(answer, frame, 22, 1, 1)).top).toBeCloseTo(letterOrigin(style).top, 6);
    // A dialogue line never moves with its rows.
    expect(letterOrigin(stageTextStyle(metrics, frame, 22, 1, 3)).top)
      .toBeCloseTo(letterOrigin(stageTextStyle(metrics, frame, 22)).top, 6);
  });
});
