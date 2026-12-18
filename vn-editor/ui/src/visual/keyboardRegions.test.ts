import { describe, expect, it } from "vitest";
import { escapeIn, nextRegion, panelShiftTabBack, stageTab } from "./keyboardRegions";

describe("F6 between the parts of the window", () => {
  const all = ["stage", "strip", "panel", "top"] as const;

  it("goes stage → strip → panel → top bar and round", () => {
    expect(nextRegion("stage", all, false)).toBe("strip");
    expect(nextRegion("strip", all, false)).toBe("panel");
    expect(nextRegion("panel", all, false)).toBe("top");
    expect(nextRegion("top", all, false)).toBe("stage");
  });

  it("goes back with Shift", () => {
    expect(nextRegion("stage", all, true)).toBe("top");
    expect(nextRegion("panel", all, true)).toBe("strip");
  });

  it("skips parts not on the screen and starts somewhere from outside", () => {
    expect(nextRegion("top", ["top", "panel"], false)).toBe("panel");
    expect(nextRegion(null, all, false)).toBe("stage");
    expect(nextRegion(null, all, true)).toBe("top");
    expect(nextRegion("stage", [], false)).toBeNull();
  });
});

describe("Tab on the stage", () => {
  const ids = ["bg", "anna", "line"];

  it("walks the things and then goes to the panel", () => {
    expect(stageTab(ids, "bg", false)).toEqual({ item: "anna" });
    expect(stageTab(ids, "line", false)).toBe("panel");
    expect(stageTab([], null, false)).toBe("panel");
  });

  it("wraps backwards and starts at an end when nothing is selected", () => {
    expect(stageTab(ids, "bg", true)).toEqual({ item: "line" });
    expect(stageTab(ids, null, false)).toEqual({ item: "bg" });
    expect(stageTab(ids, null, true)).toEqual({ item: "line" });
    expect(stageTab([], null, true)).toBeNull();
  });
});

describe("Esc outside the stage", () => {
  it("keeps the selection in the panel and goes back to it", () => {
    expect(escapeIn("panel", true)).toBe("back-to-stage");
  });

  it("clears the selection in the strip, as on the stage", () => {
    expect(escapeIn("strip", true)).toBe("clear");
  });

  it("does nothing without a selection or elsewhere", () => {
    expect(escapeIn("strip", false)).toBe("none");
    expect(escapeIn("top", true)).toBe("none");
    expect(escapeIn(null, true)).toBe("none");
  });

  it("Shift+Tab from the panel's first control goes back only to a selected thing", () => {
    expect(panelShiftTabBack(true, true)).toBe(true);
    expect(panelShiftTabBack(false, true)).toBe(false);
    expect(panelShiftTabBack(true, false)).toBe(false);
  });
});
