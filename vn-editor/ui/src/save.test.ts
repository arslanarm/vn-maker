import { describe, expect, it } from "vitest";
import { isSaveShortcut, saveDisabled } from "./save";

describe("save affordances", () => {
  it("disables Save while clean or already saving", () => {
    expect(saveDisabled(false, false)).toBe(true);
    expect(saveDisabled(false, true)).toBe(false);
    expect(saveDisabled(true, true)).toBe(true);
    expect(saveDisabled(true, false)).toBe(true);
  });

  it("recognises Ctrl+S and Cmd+S but not plain S", () => {
    expect(isSaveShortcut({ key: "s", ctrlKey: true, metaKey: false })).toBe(true);
    expect(isSaveShortcut({ key: "S", ctrlKey: false, metaKey: true })).toBe(true);
    expect(isSaveShortcut({ key: "s", ctrlKey: false, metaKey: false })).toBe(false);
    expect(isSaveShortcut({ key: "ы", code: "KeyS", ctrlKey: true, metaKey: false })).toBe(true);
  });
});
