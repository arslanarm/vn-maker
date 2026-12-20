import { describe, expect, it } from "vitest";
import {
  creditsEntryCount,
  creditsFocusPath,
  creditsFromPath,
  creditsPartOfOwner,
  itemAtPoint,
  itemGroupTitle,
  itemIndex,
  helpPreviewSection,
  helpRowAtPoint,
  helpTabFromPath,
  helpTabGroupTitle,
  splashEntryIndex,
  splashEntryOfOwner,
  splashFocusPath,
  splashFromPath,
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

describe("credits and splash list helpers (#ibs4n4b7)", () => {
  it("clamps credits parts/entries and names their groups", () => {
    expect(itemIndex(3, 5)).toBe(0);
    expect(itemAtPoint([{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }], { x: 0.7, y: 0.2 })).toBe(1);
    const screens = { credits: [{ id: "main", sections: [{}, {}, {}] }, { id: "two", sections: [{}, {}] }] };
    expect(creditsFromPath("credits[1].sections[1].heading")).toEqual({ part: 1, entry: 1 });
    expect(creditsFromPath("credits[0].title")).toEqual({ part: 0, entry: null });
    expect(creditsEntryCount(screens, 1)).toBe(2);
    expect(creditsFocusPath(screens, { part: 1, entry: 1 })).toBe("credits[1].sections[1].heading");
    expect(creditsFocusPath(screens, { part: 1, entry: 9 })).toBe("credits[1].sections[0].heading");
    expect(creditsFocusPath({ credits: [{ id: "empty", sections: [] }] }, { part: 0, entry: 0 })).toBe("credits[0].title");
    expect(creditsPartOfOwner(screens, "extras.credits.two")).toBe(1);
    expect(itemGroupTitle("part", 1, 2, false)).toBe("Part 2 of 2");
    expect(itemGroupTitle("entry", 2, 5, false)).toBe("Entry 3 of 5");
    expect(itemGroupTitle("entry", 0, 3, true)).toBe("Запись 1 из 3");
  });

  it("clamps splash entries, reads paths and labels verified lists", () => {
    const screens = { splash: [{ id: "one" }, { id: "two" }] };
    expect(splashFromPath("splash[1].text")).toBe(1);
    expect(splashFromPath("splash[1]")).toBe(1);
    expect(splashFromPath("help[1].rows[0]")).toBeNull();
    expect(splashEntryIndex(screens, 1)).toBe(1);
    expect(splashEntryIndex(screens, 9)).toBe(0);
    expect(splashEntryIndex(screens, null)).toBe(0);
    expect(splashFocusPath(screens, 1)).toBe("splash[1].text");
    expect(splashEntryOfOwner(screens, "splash.text.two")).toBe(1);
    expect(itemGroupTitle("track", 1, 2, false)).toBe("Track 2 of 2");
    expect(itemGroupTitle("achievement", 0, 4, true)).toBe("Достижение 1 из 4");
    expect(itemGroupTitle("button", 2, 5, false)).toBe("Button 3 of 5");
    expect(itemGroupTitle("tab", 0, 3, true)).toBe("Вкладка 1 из 3");
  });
});
