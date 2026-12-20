import { describe, expect, it } from "vitest";
import {
  helpPreviewSection,
  helpRowAtPoint,
  helpTabFromPath,
  helpTabGroupTitle,
  helpRowFocusPath,
  helpRowFromPath,
  helpRowGroupTitle,
  helpRowIndex,
  helpSectionIndex,
} from "./helpRow";

const screens = {
  help: [
    { rows: [{ keys: "A" }, { keys: "B" }, { keys: "C" }, { keys: "D" }, { keys: "E" }] },
    { rows: [{ keys: "X" }, { keys: "Y" }] },
  ],
};

describe("help row selection (#vjzk27xc)", () => {
  it("clamps a row index, falls back to row 1 and has no row when the section is empty", () => {
    expect(helpRowIndex(5, 2)).toBe(2);
    expect(helpRowIndex(5, 9)).toBe(0);
    expect(helpRowIndex(5, -3)).toBe(0);
    expect(helpRowIndex(5, null)).toBe(0);
    expect(helpRowIndex(0, 2)).toBeNull();
    expect(helpSectionIndex(2, 1)).toBe(1);
    expect(helpSectionIndex(2, 9)).toBe(0);
    expect(helpSectionIndex(0, 1)).toBe(0);
  });

  it("reads the row from a concrete field path and names its section for the preview", () => {
    expect(helpRowFromPath("help[1].rows[3].action")).toEqual({ section: 1, row: 3 });
    expect(helpRowFromPath("help[0]")).toBeNull();
    expect(helpTabFromPath("help[1].title")).toBe(1);
    expect(helpTabFromPath("credits[0]")).toBeNull();
    expect(helpRowFromPath("credits[0].sections[1]")).toBeNull();
    expect(helpPreviewSection(screens, { section: 1, row: 0 })).toBe(1);
    expect(helpPreviewSection(screens, { section: 9, row: 0 })).toBe(0);
    expect(helpPreviewSection(null, { section: 1, row: 0 })).toBe(0);
  });

  it("turns the selection into the inspector focus path and hides it with no rows", () => {
    expect(helpRowFocusPath(screens, { section: 0, row: 2 })).toBe("help[0].rows[2].keys");
    // A deleted row or section falls back to the first one.
    expect(helpRowFocusPath(screens, { section: 1, row: 8 })).toBe("help[1].rows[0].keys");
    expect(helpRowFocusPath(screens, { section: 7, row: 1 })).toBe("help[0].rows[1].keys");
    expect(helpRowFocusPath(screens, null)).toBe("help[0].rows[0].keys");
    expect(helpRowFocusPath({ help: [{ rows: [] }] }, { section: 0, row: 2 })).toBeNull();
    expect(helpRowFocusPath(null, { section: 0, row: 0 })).toBeNull();
  });

  it("finds the row under a point and labels it with the total of that section", () => {
    const rects = [
      { x: 0.1, y: 0.2, w: 0.8, h: 0.1 },
      { x: 0.1, y: 0.3, w: 0.8, h: 0.1 },
      { x: 0.1, y: 0.4, w: 0.8, h: 0.1 },
    ];
    expect(helpRowAtPoint(rects, { x: 0.5, y: 0.45 })).toBe(2);
    expect(helpRowAtPoint(rects, { x: 0.5, y: 0.35 })).toBe(1);
    expect(helpRowAtPoint(rects, { x: 0.05, y: 0.45 })).toBeNull();
    expect(helpRowAtPoint([], { x: 0.5, y: 0.5 })).toBeNull();
    expect(helpRowGroupTitle(2, 5, false)).toBe("Row 3 of 5");
    expect(helpRowGroupTitle(2, 5, true)).toBe("Строка 3 из 5");
    expect(helpTabGroupTitle(1, 2, false)).toBe("Page 2 of 2");
    expect(helpTabGroupTitle(1, 2, true)).toBe("Страница 2 из 2");
  });
});
