import { describe, expect, it } from "vitest";
import { DEFAULT_THEME } from "./defaults";
import {
  BUILTIN_OPTION_SETTINGS,
  MAX_PLAYER_FONT_CHOICES,
  addOptionGroup,
  addOptionSetting,
  addOptionTab,
  addPlayerFontChoice,
  availableOptionSettings,
  defaultOptionsLayout,
  moveOptionGroup,
  moveOptionSetting,
  moveOptionTab,
  optionsForEditing,
  removeOptionSetting,
  resetPlayerFontChoices,
  resetSaveSlots,
  saveSlotEstimate,
  saveSlotsForEditing,
  updateOptions,
  updateOptionGroup,
  updateOptionTab,
  updateSaveSlots,
  useDefaultOptions,
} from "./designMapping";

describe("options layout mapping", () => {
  it("starts from the default layout when options is omitted and removes it with reset", () => {
    expect(DEFAULT_THEME.options == null).toBe(true);
    const initial = optionsForEditing(DEFAULT_THEME);
    expect(initial.custom).toBe(false);
    expect(initial.options.tabs.items.map((tab) => tab.id)).toEqual(["toggle", "text", "volume"]);
    const custom = updateOptions(DEFAULT_THEME, (options) =>
      updateOptionTab(options, 0, { label_key: "options.tab.display" }),
    );
    expect(optionsForEditing(custom).custom).toBe(true);
    expect(custom.options.tabs.items[0].label_key).toBe("options.tab.display");
    const reset = useDefaultOptions(custom);
    expect(reset.options).toBeNull();
    expect(reset.options).toBeNull();
    expect({ ...reset, options: undefined }).toEqual({ ...DEFAULT_THEME, options: undefined });
  });

  it("adds/removes/reorders tabs and groups, and picks only unused built-in settings", () => {
    let options = defaultOptionsLayout();
    options = addOptionTab(options);
    expect(options.tabs.items.map((tab) => tab.id)).toEqual(["toggle", "text", "volume", "tab_1"]);
    options = moveOptionTab(options, 3, 0);
    expect(options.tabs.items[0].id).toBe("tab_1");
    options = addOptionGroup(options);
    options = updateOptionGroup(options, 0, { id: "display", tab: "toggle", title_key: "options.group.display" });
    options = addOptionSetting(options, 0, "display.fullscreen");
    options = addOptionSetting(options, 0, "skip.unread");
    expect(options.groups[0].items).toEqual(["display.fullscreen", "skip.unread"]);
    expect(availableOptionSettings(options, 0)).not.toContain("display.fullscreen");
    // Duplicates/unknown ids are ignored by the picker helper and left to validation.
    expect(addOptionSetting(options, 0, "display.fullscreen")).toBe(options);
    expect(addOptionSetting(options, 0, "bogus.setting")).toBe(options);
    options = moveOptionSetting(options, 0, 1, 0);
    expect(options.groups[0].items[0]).toBe("skip.unread");
    options = removeOptionSetting(options, 0, 0);
    expect(options.groups[0].items).toEqual(["display.fullscreen"]);
    options = addOptionGroup(options);
    options = moveOptionGroup(options, 1, 0);
    expect(options.groups[0].id).toBe("group_1");
    expect(BUILTIN_OPTION_SETTINGS).toHaveLength(14);
    expect(assignedIds(options)).toEqual(["display.fullscreen"]);
  });
});

function assignedIds(options: ReturnType<typeof defaultOptionsLayout>) {
  return options.groups.flatMap((group) => group.items);
}

describe("save slots mapping and estimates", () => {
  it("mirrors the Rust default fields and 2×3×10 estimate", () => {
    const slots = saveSlotsForEditing(DEFAULT_THEME);
    expect(slots.columns).toBe(1);
    expect(slots.rows).toBe(3);
    expect(slots.pages.enabled).toBe(false);
    expect(slots.pages.manual_pages).toBe(10);
    let theme = updateSaveSlots(DEFAULT_THEME, (current) => ({
      ...current,
      columns: 2,
      rows: 3,
      thumbnail: "small",
      pages: { ...current.pages, enabled: true, manual_pages: 10 },
    }));
    const estimate = saveSlotEstimate(saveSlotsForEditing(theme));
    expect(estimate.manualSlots).toBe(60);
    expect(estimate.slotLimit).toBe(60);
    expect(estimate.estimateMB).toBeCloseTo(2.9088, 3);
    theme = updateSaveSlots(theme, (current) => ({ ...current, thumbnail: "large" }));
    expect(saveSlotEstimate(saveSlotsForEditing(theme)).slotLimit).toBe(16);
    theme = updateSaveSlots(theme, (current) => ({
      ...current,
      thumbnail: "off",
      pages: { ...current.pages, enabled: false },
    }));
    expect(saveSlotEstimate(saveSlotsForEditing(theme)).manualSlots).toBe(9);
    expect(resetSaveSlots(theme)).toEqual(DEFAULT_THEME);
  });
});

describe("player font choice mapping", () => {
  it("caps choices at 3 and resets to defaults", () => {
    let fonts: Record<string, any> = {};
    for (let i = 0; i < 5; i++) fonts = addPlayerFontChoice(fonts);
    expect(fonts.player_choices).toHaveLength(MAX_PLAYER_FONT_CHOICES);
    expect(resetPlayerFontChoices(fonts).player_choices).toEqual([]);
  });
});
