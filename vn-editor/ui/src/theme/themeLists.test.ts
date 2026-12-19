import { describe, expect, it } from "vitest";
import { themeForEditing } from "./defaults";
import {
  addDefaultCaptionStyle,
  addFontChoice,
  addInsertStyle,
  addOptionGroupItem,
  captionHasFrame,
  hasDefaultCaptionStyle,
  insertStyleIds,
  insertStyleLabel,
  listKeyIntent,
  moveOptionGroupItem,
  optionGroupAddable,
  optionGroupIndex,
  optionGroupItems,
  playerFontChoices,
  removeFontChoice,
  removeInsertStyle,
  removeOptionGroupItem,
  resetFontChoices,
  saveStorageEstimate,
  setCaptionFrame,
} from "./themeLists";

const key = (key: string, more: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...more,
});

function withGroups() {
  return {
    ...themeForEditing(null),
    options: {
      groups: [
        { id: "display", tab: "", title_key: "", column: 0, items: ["display.fullscreen", "skip.unread", "skip.after_choices"] },
        { id: "sound", tab: "", title_key: "", column: 1, items: ["volume.master"] },
      ],
    },
  };
}

describe("listKeyIntent", () => {
  it("moves with Alt+arrows only where order matters", () => {
    expect(listKeyIntent(key("ArrowUp", { altKey: true }), true, true)).toBe("up");
    expect(listKeyIntent(key("ArrowDown", { altKey: true }), false, true)).toBe("down");
    expect(listKeyIntent(key("ArrowUp", { altKey: true }), true, false)).toBeNull();
    expect(listKeyIntent(key("ArrowUp"), true, true)).toBeNull();
    expect(listKeyIntent(key("ArrowUp", { altKey: true, shiftKey: true }), true, true)).toBeNull();
  });

  it("removes with Delete only on the row itself, not in a field inside it", () => {
    expect(listKeyIntent(key("Delete"), true, false)).toBe("remove");
    expect(listKeyIntent(key("Delete"), false, false)).toBeNull();
    expect(listKeyIntent(key("Backspace"), true, false)).toBeNull();
    expect(listKeyIntent(key("Delete", { ctrlKey: true }), true, false)).toBeNull();
  });
});

describe("settings screen group items", () => {
  it("finds the group of an options.group owner", () => {
    const theme = withGroups();
    expect(optionGroupIndex(theme, "options.group.sound")).toBe(1);
    expect(optionGroupIndex(theme, "options.group.nope")).toBeNull();
    expect(optionGroupIndex(theme, "menus.buttons")).toBeNull();
    // A setting picked on the preview edits the group that shows it.
    expect(optionGroupIndex(theme, "options.widget.volume.master")).toBe(1);
    expect(optionGroupIndex(theme, "options.widget.skip.unread")).toBe(0);
    // The built-in layout has no groups to edit.
    expect(optionGroupIndex(themeForEditing(null), "options.widget.skip.unread")).toBeNull();
  });

  it("removes, moves and adds built-in settings; a setting lives in one group only", () => {
    let theme: any = withGroups();
    theme = removeOptionGroupItem(theme, 0, 1);
    expect(optionGroupItems(theme, 0)).toEqual(["display.fullscreen", "skip.after_choices"]);
    theme = moveOptionGroupItem(theme, 0, 1, 0);
    expect(optionGroupItems(theme, 0)).toEqual(["skip.after_choices", "display.fullscreen"]);
    const addable = optionGroupAddable(theme, 0);
    expect(addable).toContain("skip.unread");
    expect(addable).not.toContain("volume.master");
    theme = addOptionGroupItem(theme, 0, "skip.unread");
    expect(optionGroupItems(theme, 0)).toEqual(["skip.after_choices", "display.fullscreen", "skip.unread"]);
    // Already in the sound group: refused.
    expect(addOptionGroupItem(theme, 0, "volume.master")).toEqual(theme);
    // The other group is untouched.
    expect(optionGroupItems(theme, 1)).toEqual(["volume.master"]);
  });
});

describe("player font choices", () => {
  it("adds up to 3, removes one, and resets", () => {
    let theme: any = themeForEditing(null);
    expect(playerFontChoices(theme)).toEqual([]);
    for (const expected of [0, 1, 2]) {
      const added = addFontChoice(theme);
      expect(added.index).toBe(expected);
      theme = added.theme;
    }
    expect(playerFontChoices(theme).map((choice) => choice.id)).toEqual(["choice_1", "choice_2", "choice_3"]);
    const full = addFontChoice(theme);
    expect(full.index).toBeNull();
    expect(full.theme).toBe(theme);
    theme = removeFontChoice(theme, 1);
    expect(playerFontChoices(theme).map((choice) => choice.id)).toEqual(["choice_1", "choice_3"]);
    // The freed id is reused.
    expect(playerFontChoices(addFontChoice(theme).theme).map((choice) => choice.id)).toEqual(["choice_1", "choice_3", "choice_2"]);
    expect(playerFontChoices(resetFontChoices(theme))).toEqual([]);
  });
});

describe("captions", () => {
  it("adds the default style without a frame, then adds and removes a frame", () => {
    let theme: any = themeForEditing(null);
    expect(hasDefaultCaptionStyle(theme)).toBe(false);
    theme = addDefaultCaptionStyle(theme);
    expect(hasDefaultCaptionStyle(theme)).toBe(true);
    expect(theme.captions.styles.default.frame).toBeUndefined();
    expect(addDefaultCaptionStyle(theme)).toBe(theme);
    theme = setCaptionFrame(theme, "default", true);
    expect(captionHasFrame(theme, "default")).toBe(true);
    expect(theme.captions.styles.default.frame.mode).toBe("nine_slice");
    theme = setCaptionFrame(theme, "default", false);
    expect(captionHasFrame(theme, "default")).toBe(false);
    expect("frame" in theme.captions.styles.default).toBe(false);
    expect(setCaptionFrame(theme, "missing", true)).toBe(theme);
  });
});

describe("insert styles", () => {
  it("lists default first and names styles in words, never by id", () => {
    const theme = themeForEditing(null);
    const ids = insertStyleIds(theme);
    expect(ids[0]).toBe("default");
    expect(insertStyleLabel("default", ids, true)).toBe("Обычный");
    expect(insertStyleLabel("default", ids, false)).toBe("Default");
    expect(insertStyleLabel("plain", ["default", "plain"], true)).toBe("Стиль 1");
    // Named by place, so a new style_1 after "plain" is Style 2, not a second "Style 1".
    expect(insertStyleLabel("style_1", ["default", "plain", "style_1"], false)).toBe("Style 2");
  });

  it("adds style_N and removes it, but never removes default", () => {
    let theme: any = themeForEditing(null);
    const added = addInsertStyle(theme);
    expect(added.id).toBe("style_1");
    theme = added.theme;
    expect(insertStyleIds(theme)).toContain("style_1");
    expect(addInsertStyle(theme).id).toBe("style_2");
    theme = removeInsertStyle(theme, "style_1");
    expect(insertStyleIds(theme)).not.toContain("style_1");
    expect(removeInsertStyle(theme, "default")).toBe(theme);
  });
});

describe("save storage estimate", () => {
  it("counts manual slots and warns above 4 MB like vn-core", () => {
    const base: any = themeForEditing(null);
    const plain = saveStorageEstimate(base);
    expect(plain.manualSlots).toBe(9);
    expect(plain.overStorage).toBe(false);
    const big = {
      ...base,
      save_slots: { ...base.save_slots, thumbnail: "small", columns: 2, rows: 3, pages: { ...base.save_slots.pages, enabled: true, manual_pages: 10 } },
    };
    const estimate = saveStorageEstimate(big);
    expect(estimate.manualSlots).toBe(60);
    expect(estimate.slotLimit).toBe(60);
    expect(estimate.overLimit).toBe(false);
    // 200 000 + 62 × 32 KiB × 4/3 ≈ 2.9 MB
    expect(Math.round(estimate.bytes / 100_000)).toBe(29);
    const large = { ...big, save_slots: { ...big.save_slots, thumbnail: "large" } };
    const heavy = saveStorageEstimate(large);
    expect(heavy.overLimit).toBe(true);
    expect(heavy.overStorage).toBe(true);
  });
});
