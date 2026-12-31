import { describe, expect, it } from "vitest";
import { drawnLine, stackAt } from "./drawnLine";
import type { StageTextMetrics } from "./stageText";
import type { VisualElementHit } from "./types";

const frame = { width: 1000, height: 500, scale: 0.5 };
/** Two rows of 40 px: 600 and 100 px wide, in a text area of 1600 × 200. */
const metrics = (more: Partial<StageTextMetrics> = {}) => ({
  rect: { x: 0.1, y: 0.7, w: 0.8, h: 0.2 },
  name_rect: { x: 0.1, y: 0.62, w: 0.1, h: 0.06 },
  font: { line_height: 40, ascent: 26, descent: 6, baseline: 30 },
  lines: [{ start: 0, end: 20, width: 600 }, { start: 20, end: 24, width: 100 }],
  ...more,
}) as unknown as StageTextMetrics;
const hit = (id: string, x: number, y: number, w: number, h: number, more: Partial<VisualElementHit> = {}): VisualElementHit =>
  ({ id, source: "theme", rect: { x, y, w, h }, ...more });
const hits = [
  hit("game.background", 0, 0, 1, 1, { source: "scene" }),
  hit("game.sprite.anna", 0.4, 0.1, 0.2, 0.9, { source: "scene" }),
  hit("game.dialogue.box", 0.05, 0.6, 0.9, 0.35),
  hit("game.dialogue.name", 0.1, 0.62, 0.1, 0.06),
  hit("game.dialogue.text", 0.1, 0.7, 0.8, 0.2, { step_id: "s1" }),
  hit("game.quick.inline", 0.1, 0.88, 0.8, 0.05),
];
const at = (x: number, y: number, line = drawnLine("s1", metrics(), frame), items = hits) => {
  const { stack, part } = stackAt(items, line, x, y);
  return { part, ids: stack.map((item) => item.id.replace(/^game\.(dialogue\.)?/, "")) };
};

describe("where the line is in the dialogue box", () => {
  it("measures the rows of letters with half a row around them", () => {
    const line = drawnLine("s1", metrics(), frame)!;
    // 20 px of the player's are 0.01 of the width and 0.02 of the height.
    expect(line.rows[0].x).toBeCloseTo(0.09);
    expect(line.rows[0].y).toBeCloseTo(0.68);
    expect(line.rows[0].w).toBeCloseTo(0.32);
    expect(line.rows[0].h).toBeCloseTo(0.08);
    expect(line.rows[1].w).toBeCloseTo(0.07);
    expect(line.name).toEqual({ x: 0.1, y: 0.62, w: 0.1, h: 0.06 });
  });

  it("the words, the name and the empty part of the box are three things", () => {
    expect(at(0.3, 0.72)).toEqual({ part: "words", ids: ["text", "box", "background"] });
    expect(at(0.15, 0.65)).toEqual({ part: "name", ids: ["text", "name", "box", "background"] });
    // Right of a short row, under the last one: the box, then who stands behind.
    expect(at(0.7, 0.72)).toEqual({ part: null, ids: ["box", "background"] });
    expect(at(0.5, 0.86)).toEqual({ part: null, ids: ["box", "sprite.anna", "background"] });
  });

  it("the quick menu stays over all of it", () => {
    expect(at(0.5, 0.9).ids[0]).toBe("quick.inline");
    const tall = drawnLine("s1", metrics({ lines: [0, 1, 2, 3, 4].map((n) => ({ start: n, end: n + 1, width: 1600 })) }), frame);
    expect(at(0.3, 0.89, tall)).toMatchObject({ part: null, ids: ["quick.inline", "text", "box", "background"] });
  });

  it("the whole text area is the line's while nothing is written or known", () => {
    expect(drawnLine("s1", metrics({ lines: [{ start: 0, end: 0, width: 0 }] }), frame)).toBeNull();
    expect(drawnLine("s1", metrics({ lines: [] }), frame)).toBeNull();
    expect(drawnLine("s1", metrics({ align: "center" }), frame)).toBeNull();
    expect(drawnLine("s1", null, frame)).toBeNull();
    expect(at(0.7, 0.72, null)).toMatchObject({ part: "words" });
    // Measured for the line of another moment.
    expect(at(0.7, 0.72, drawnLine("s2", metrics(), frame))).toMatchObject({ part: "words" });
  });

  it("in the ADV look the name is the row above the words", () => {
    const adv = drawnLine("s1", metrics({ name_rect: null, font: { ...metrics().font, baseline: 80 } }), frame)!;
    expect(adv.name!.y).toBeCloseTo(0.7);
    expect(adv.name!.h).toBeCloseTo(0.05);
    // A narrator's line has none.
    expect(drawnLine("s1", metrics({ name_rect: null }), frame)!.name).toBeNull();
  });
});
