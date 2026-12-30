import { describe, expect, it } from "vitest";
import { answerFits, choiceKey, inParts } from "./answerFit";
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
    // 22 px letters and one 27.5 px step on 43.
    expect(answerFits(answer(2), 480)).toBe(false);
  });

  it("spills when a row is wider than the button", () => {
    expect(answerFits(answer(1, [470]), 480)).toBe(true);
    expect(answerFits(answer(1, [492]), 480)).toBe(false);
    // Without the button's width only the height is checked.
    expect(answerFits(answer(1, [492]))).toBe(true);
  });

  /** Two rows of 26 px letters on a button `height` tall. */
  function twoRows(height: number): StageTextMetrics {
    const metrics = answer(2);
    return { ...metrics, font: { ...metrics.font, size: 26, line_height: 32.5, baseline: (height - 65) / 2 + 26 } };
  }

  it("counts the letters, not the room between rows, and allows a pixel", () => {
    // 26 + 32.5 = 58.5: the default letters on the default button.
    expect(answerFits(twoRows(58))).toBe(true);
    expect(answerFits(twoRows(57.5))).toBe(true);
    expect(answerFits(twoRows(57))).toBe(false);
    // The button of a new project.
    expect(answerFits(twoRows(66))).toBe(true);
  });

  it("leaves the height to a player whose buttons grow", () => {
    expect(answerFits({ ...answer(3), crowded: false }, 480)).toBe(true);
    expect(answerFits({ ...answer(3), crowded: true }, 480)).toBe(true);
    expect(answerFits({ ...answer(1, [492]), crowded: false }, 480)).toBe(false);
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

describe("inParts", () => {
  it("never asks more than a part at once and keeps the order", async () => {
    let waiting = 0;
    let most = 0;
    const results = await inParts([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4, async (item) => {
      waiting += 1;
      most = Math.max(most, waiting);
      await new Promise((resolve) => setTimeout(resolve, 11 - item));
      waiting -= 1;
      return item * 2;
    });
    expect(most).toBe(4);
    expect(results).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
  });

  it("stops between parts", async () => {
    const asked: number[] = [];
    await inParts([1, 2, 3, 4], 2, async (item) => void asked.push(item), () => asked.length > 0);
    expect(asked).toEqual([1, 2]);
  });
});
