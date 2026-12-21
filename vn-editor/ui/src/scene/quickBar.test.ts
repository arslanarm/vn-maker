import { describe, expect, it } from "vitest";
import {
  drawnQuickButtons,
  quickBarButtons,
  quickButtonFocusPath,
  quickButtonGroupTitle,
  quickButtonDrawn,
} from "./quickBar";

const theme = {
  quick_bar: {
    enabled: true,
    mode: "inline",
    buttons: [
      { action: "backlog", show: true },
      { action: "skip", show: false },
      { action: "auto", show: true },
      { action: "save", show: true },
      { action: "show_hotspots", show: true },
      { action: "hint", show: true },
    ],
  },
};

describe("quick bar preview buttons", () => {
  it("uses the core default buttons when the theme lists none", () => {
    expect(quickBarButtons({ quick_bar: {} }).map((button) => button.action)).toEqual([
      "backlog", "skip", "auto", "save", "load", "quicksave", "quickload", "settings",
    ]);
    expect(drawnQuickButtons({ quick_bar: {} })).toHaveLength(8);
  });

  it("draws only visible actions and skips hidden/show-hotspots/hint buttons", () => {
    expect(drawnQuickButtons(theme).map((button) => button.action)).toEqual(["backlog", "auto", "save"]);
    expect(drawnQuickButtons({ quick_bar: { ...theme.quick_bar, enabled: false } })).toEqual([]);
    expect(drawnQuickButtons({ quick_bar: { ...theme.quick_bar, mode: "hidden" } })).toEqual([]);
    expect(drawnQuickButtons({ quick_bar: { ...theme.quick_bar, mode: "drawer" } })).toHaveLength(3);
  });

  it("numbers drawn buttons left to right and labels hidden ones", () => {
    expect(quickButtonGroupTitle(theme, "game.quick.button.backlog", false)).toBe("Button 1 of 3");
    expect(quickButtonGroupTitle(theme, "game.quick.button.save", false)).toBe("Button 3 of 3");
    expect(quickButtonGroupTitle(theme, "game.quick.button.save", true)).toBe("Кнопка 3 из 3");
    expect(quickButtonGroupTitle(theme, "game.quick.button.skip", false)).toBe("Hidden button");
    expect(quickButtonGroupTitle(theme, "game.quick.button.skip", true)).toBe("Скрытая кнопка");
    expect(quickButtonGroupTitle(theme, "game.quick.button.hint", false)).toBe("Hidden button");
    expect(quickButtonGroupTitle(theme, "game.quick.inline", false)).toBeNull();
    expect(quickButtonDrawn(theme, "game.quick.button.skip")).toBe(false);
    expect(quickButtonDrawn(theme, "game.quick.button.save")).toBe(true);
    expect(quickButtonFocusPath(theme, "game.quick.button.save")).toBe("quick_bar.buttons[3].label");
    expect(quickButtonFocusPath(theme, "game.quick.button.hint")).toBe("quick_bar.buttons[5].label");
    expect(quickButtonFocusPath(theme, "game.quick.inline")).toBeNull();
  });
});
