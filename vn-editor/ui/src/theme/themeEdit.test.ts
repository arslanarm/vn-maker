import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, themeForEditing } from "./defaults";
import {
  defaultThemeValue,
  deleteValueAtPath,
  editScreensPath,
  editThemePath,
  getValueAtPath,
  parsePath,
  removeThemePaths,
  resetThemePath,
  setValueAtPath,
} from "./themeEdit";
import { emptyScreens } from "../project/screens";

describe("shared path editor", () => {
  it("parses dot and bracket paths and reads defaults", () => {
    expect(parsePath("title.buttons[0].label")).toEqual(["title", "buttons", 0, "label"]);
    expect(parsePath("options.groups[2].tab")).toEqual(["options", "groups", 2, "tab"]);
    const theme = themeForEditing(null);
    expect(getValueAtPath(theme, "dialogue.box.color")).toBe(DEFAULT_THEME.dialogue.box.color);
    expect(getValueAtPath(theme, "title.buttons[0].label")).toBeNull();
    expect(getValueAtPath(theme, "missing.path")).toBeUndefined();
  });

  it("sets nested and array paths without mutating the input", () => {
    const before = themeForEditing(null);
    const snapshot = JSON.stringify(before);
    const next = editThemePath(before, "dialogue.box.color", "#ff00aa");
    expect(next.dialogue.box.color).toBe("#ff00aa");
    expect(before.dialogue.box.color).toBe(DEFAULT_THEME.dialogue.box.color);
    expect(JSON.stringify(before)).toBe(snapshot);

    const label = setValueAtPath(next, "title.buttons[1].label", "Play");
    expect(label.title.buttons[1].label).toBe("Play");
    expect(label.title.buttons[0].action).toBe(before.title.buttons[0].action);

    const created = setValueAtPath({ screens_version: 1 }, "toasts.color", "#123456") as Record<string, any>;
    expect(created.toasts.color).toBe("#123456");
  });

  it("deletes leaf fields, optional sections and handles missing paths", () => {
    const theme = themeForEditing(null);
    const withoutColor = deleteValueAtPath(theme, "dialogue.box.color");
    expect(getValueAtPath(withoutColor, "dialogue.box.color")).toBeUndefined();
    expect(getValueAtPath(withoutColor, "dialogue.box.opacity")).toBeDefined();
    expect(getValueAtPath(theme, "dialogue.box.color")).toBeDefined();

    const withoutSection = removeThemePaths(theme, ["menus.chrome.watermark", "title.version_label.show"]);
    expect((withoutSection as any).menus?.chrome?.watermark).toBeUndefined();
    expect((withoutSection as any).title?.version_label?.show).toBeUndefined();
    expect(deleteValueAtPath(theme, "missing.path")).toEqual(theme);
  });

  it("resets a theme path to its default and edits screens paths", () => {
    const edited = themeForEditing({ dialogue: { box: { color: "#010203" } } });
    const reset = resetThemePath(edited, "dialogue.box.color");
    expect(reset.dialogue.box.color).toBe(defaultThemeValue("dialogue.box.color"));

    const screens = editScreensPath(
      { ...emptyScreens(), splash: [{ id: "s1", text: "Intro", click_to_continue: true, duration_ms: 1200 }] },
      "splash[0].text",
      "Hello",
    );
    expect(screens.splash?.[0]?.text).toBe("Hello");
    expect(screens.splash?.[0]?.duration_ms).toBe(1200);
  });
});
