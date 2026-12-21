import { describe, expect, it } from "vitest";
import {
  isBuiltinOptionsTabKey,
  optionsTabCount,
  optionsTabDefaultKey,
  optionsTabFocusPath,
  optionsTabFromPath,
  optionsTabGroupTitle,
  optionsTabIndex,
  optionsTabKeyWord,
  optionsTabWordPath,
} from "./optionsTabs";

const custom = {
  options: {
    tabs: {
      items: [
        { id: "display", label_key: "options.tab.display" },
        { id: "text", label_key: "options.tab.text" },
        { id: "sound", label_key: "options.tab.sound" },
      ],
    },
    groups: [{ tab: "display" }, { tab: "text" }, { tab: "sound" }],
  },
};

describe("Settings tabs view helpers", () => {
  it("counts the theme's own tabs, or the three built-in tabs", () => {
    expect(optionsTabCount(custom)).toBe(3);
    expect(optionsTabCount(null)).toBe(3);
    expect(optionsTabCount({ options: { tabs: { items: [{ id: "a" }, { id: "b" }] } } })).toBe(2);
  });

  it("clamps a requested tab to the first tab when out of range", () => {
    expect(optionsTabIndex(3, 1)).toBe(1);
    expect(optionsTabIndex(3, 9)).toBe(0);
    expect(optionsTabIndex(3, -1)).toBe(0);
    expect(optionsTabIndex(0, 1)).toBe(0);
  });

  it("edits the selected custom tab, or the word of a built-in tab", () => {
    expect(optionsTabFocusPath(custom, 1)).toBe("options.tabs.items[1].label_key");
    expect(optionsTabFocusPath(null, 1)).toBe("strings.settings.options_text");
  });

  it("finds the tab named by a tab item, a group on a tab, or a built-in word", () => {
    expect(optionsTabFromPath("options.tabs.items[2].label_key", custom)).toBe(2);
    expect(optionsTabFromPath("options.groups[1].title_key", custom)).toBe(1);
    expect(optionsTabFromPath("strings.settings.options_text", custom)).toBe(1);
    expect(optionsTabFromPath("strings.settings.options_text", null)).toBe(1);
    expect(optionsTabFromPath("strings.settings.group_volume", null)).toBe(2);
    expect(optionsTabFromPath("options.tabs.orientation", custom)).toBeNull();
  });

  it("names the selected tab in both languages", () => {
    expect(optionsTabGroupTitle(1, 3, false)).toBe("Tab 2 of 3");
    expect(optionsTabGroupTitle(1, 3, true)).toBe("Вкладка 2 из 3");
  });

  it("shows the player word for a built-in tab key and the tab id's key on reset", () => {
    const theme = { ...custom, strings: { settings: { options_text: "Текст", group_display: "Отображение" } } };
    expect(isBuiltinOptionsTabKey("options.tab.text")).toBe(true);
    expect(isBuiltinOptionsTabKey("My tab")).toBe(false);
    expect(optionsTabKeyWord(theme, "options.tab.text")).toBe("Текст");
    expect(optionsTabKeyWord(theme, "options.tab.display")).toBe("Отображение");
    expect(optionsTabKeyWord(theme, "My tab")).toBeNull();
    expect(optionsTabDefaultKey(custom, 1)).toBe("options.tab.text");
    expect(optionsTabWordPath("options.tabs.items[2].label_key")).toEqual({ tab: 2, path: "options.tabs.items[2].label_key" });
    expect(optionsTabWordPath("options.tabs.items[].label_key")).toBeNull();
  });
});
