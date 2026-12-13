import { describe, expect, it } from "vitest";
import fixture from "./default-theme.json";
import {
  DEFAULT_THEME,
  clone,
  deepMerge,
  defaultAt,
  getPath,
  setPath,
  themeForEditing,
} from "./defaults";

describe("theme defaults/form helpers", () => {
  it("matches the vn-core Theme::default() fixture exactly", () => {
    expect(DEFAULT_THEME).toEqual(fixture);
  });

  it("merges defaults with a partial theme without mutating defaults", () => {
    const pristine = clone(DEFAULT_THEME);
    const theme = themeForEditing({
      dialogue: { box: { color: "#112233" } },
      strings: { menu: { new_game: "Start" } },
    });
    expect(theme.dialogue.box.color).toBe("#112233");
    expect(theme.dialogue.box.opacity).toBe(0.88);
    expect(theme.strings.menu.new_game).toBe("Start");
    expect(theme.strings.menu.load).toBe("Load");
    expect(DEFAULT_THEME).toEqual(pristine);
  });

  it("an empty override is the defaults (canonical no-diff round trip)", () => {
    expect(deepMerge(DEFAULT_THEME, {})).toEqual(DEFAULT_THEME);
    expect(themeForEditing(null)).toEqual(DEFAULT_THEME);
  });

  it("reads, writes and resets nested paths", () => {
    expect(getPath(DEFAULT_THEME, "dialogue.text.size")).toBe(30);
    expect(defaultAt("quick_bar.margin")).toBe(8);
    const changed = setPath(DEFAULT_THEME, "quick_bar.margin", 12);
    expect(getPath(changed, "quick_bar.margin")).toBe(12);
    expect(getPath(DEFAULT_THEME, "quick_bar.margin")).toBe(8);
    const reset = setPath(changed, "quick_bar.margin", defaultAt("quick_bar.margin"));
    expect(getPath(reset, "quick_bar.margin")).toBe(8);
  });
});
