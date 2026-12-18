import { describe, expect, it } from "vitest";
import { answerFits, choiceKey } from "./answerFit";
import type { StageTextMetrics } from "./stageText";

const faces = { regular: "assets/f.ttf", bold: null, italic: null, bold_italic: null };
/** An answer on a 43 px button, 22 px letters in 27.5 px rows, `rows` rows
 * centred top to bottom as the player places them. */
function answer(rows: number, widths: number[] = Array.from({ length: rows }, () => 300)): StageTextMetrics {
  const height = 43;
  const baseline = (height - rows * 27.5) / 2 + 22;
  return {
    rect: { x: 0.2, y: 0.4, w: 0.5, h: 0.08 },
    name_rect: null,
    wrap_width: 440,
    hidden: false,
    source: "x",
    align: "center",
    choice: 0,
    font: { family: null, color: "#fff", size: 22, line_height: 27.5, ascent: 20, descent: 5, baseline, name_size: 22, name_line_height: 27.5 },
    font_file: "assets/f.ttf",
    font_faces: { dialogue: faces, name: faces, ui: faces },
    lines: widths.map((width) => ({ start: 0, end: 1, width })),
    spans: [],
  };
}

describe("answer fit", () => {
  it("fits while its rows are no taller than the button", () => {
    expect(answerFits(answer(1), 480)).toBe(true);
    // An empty answer is one row where its first letter will go.
    expect(answerFits({ ...answer(1), lines: [] }, 480)).toBe(true);
  });

  it("spills when the rows are taller than the button", () => {
    // Two rows of 27.5 in 43: the first row's top is 6 px above the button.
    expect(answerFits(answer(2), 480)).toBe(false);
  });

  it("spills when a row is wider than the button", () => {
    expect(answerFits(answer(1, [470]), 480)).toBe(true);
    expect(answerFits(answer(1, [492]), 480)).toBe(false);
    // Without the button's width only the height is checked.
    expect(answerFits(answer(1, [492]))).toBe(true);
  });

  it("allows rounding, not a spill", () => {
    const tight = answer(1);
    expect(answerFits({ ...tight, font: { ...tight.font, baseline: 21.7 } })).toBe(true);
    expect(answerFits({ ...tight, font: { ...tight.font, baseline: 21.2 } })).toBe(false);
  });

  it("says nothing without a measurement (an old template)", () => {
    expect(answerFits(null, 480)).toBe(true);
    expect(answerFits({ ...answer(3), rect: null } as unknown as StageTextMetrics, 480)).toBe(true);
  });

  it("keys a step's choice apart from the scene's closing one", () => {
    expect(choiceKey({ kind: "step", sceneId: "a", stepId: "ask" })).toBe("a#ask");
    expect(choiceKey({ kind: "exit", sceneId: "a" })).toBe("a#exit");
  });
});
