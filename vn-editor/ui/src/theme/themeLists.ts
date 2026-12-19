// Pure edits behind the v2 list blocks (All settings and the Design
// inspector): settings-screen group items, player font choices, caption
// styles and frames, insert styles, and the save storage estimate line.
import type { Theme } from "./defaults";
import { clone, getPath, setPath, themeForEditing } from "./defaults";
import {
  BUILTIN_OPTION_SETTINGS,
  MAX_PLAYER_FONT_CHOICES,
  addOptionSetting,
  addPlayerFontChoice,
  availableOptionSettings,
  moveItem,
  moveOptionSetting,
  optionsForEditing,
  removeOptionSetting,
  resetPlayerFontChoices,
  saveSlotEstimate,
  saveSlotsForEditing,
  setOptions,
} from "./designMapping";

export { MAX_PLAYER_FONT_CHOICES, moveItem };

/** What a key press on a list row asks for. Delete only counts on the row
 * itself, never inside a field in the row. */
export type ListKeyIntent = "up" | "down" | "remove" | null;

export function listKeyIntent(
  event: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  onRow: boolean,
  canMove: boolean,
): ListKeyIntent {
  if (canMove && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    if (event.key === "ArrowUp") return "up";
    if (event.key === "ArrowDown") return "down";
  }
  if (onRow && !event.altKey && !event.ctrlKey && !event.metaKey && event.key === "Delete") return "remove";
  return null;
}

// ---------------------------------------------------------------------------
// Settings screen: the items of one group
// ---------------------------------------------------------------------------

/** The group a settings-screen owner edits: an `options.group.<id>` group,
 * or the group that shows an `options.widget.<setting>` (the default layout
 * when the theme has none yet). Null for other owners. */
export function optionGroupIndex(theme: Theme, owner: string): number | null {
  const group = owner.match(/^options\.group\.(.+)$/);
  if (group) {
    const groups = getPath(theme, "options.groups");
    if (!Array.isArray(groups)) return null;
    const index = groups.findIndex((item) => item && item.id === group[1]);
    return index >= 0 ? index : null;
  }
  const widget = owner.match(/^options\.widget\.(.+)$/);
  if (widget) {
    const index = optionsForEditing(theme).options.groups.findIndex((item) => item.items.includes(widget[1]));
    return index >= 0 ? index : null;
  }
  return null;
}

export function optionGroupItems(theme: Theme, groupIndex: number): string[] {
  return [...(optionsForEditing(theme).options.groups[groupIndex]?.items ?? [])];
}

/** Built-in settings no group shows yet, in the catalog order. */
export function optionGroupAddable(theme: Theme, groupIndex: number): string[] {
  return availableOptionSettings(optionsForEditing(theme).options, groupIndex);
}

export function addOptionGroupItem(theme: Theme, groupIndex: number, setting: string): Theme {
  return setOptions(theme, addOptionSetting(optionsForEditing(theme).options, groupIndex, setting));
}

export function removeOptionGroupItem(theme: Theme, groupIndex: number, itemIndex: number): Theme {
  return setOptions(theme, removeOptionSetting(optionsForEditing(theme).options, groupIndex, itemIndex));
}

export function moveOptionGroupItem(theme: Theme, groupIndex: number, from: number, to: number): Theme {
  return setOptions(theme, moveOptionSetting(optionsForEditing(theme).options, groupIndex, from, to));
}

export const OPTION_SETTING_IDS: readonly string[] = BUILTIN_OPTION_SETTINGS;

// ---------------------------------------------------------------------------
// Fonts the player can choose
// ---------------------------------------------------------------------------

export interface FontChoiceItem {
  id: string;
  label: string;
}

export function playerFontChoices(theme: Theme): FontChoiceItem[] {
  const list = getPath(theme, "fonts.player_choices");
  if (!Array.isArray(list)) return [];
  return list.map((choice, index) => ({
    id: typeof choice?.id === "string" ? choice.id : `choice_${index + 1}`,
    label: typeof choice?.label === "string" ? choice.label : "",
  }));
}

function fontsOf(theme: Theme): Record<string, any> {
  const fonts = getPath(theme, "fonts");
  return fonts && typeof fonts === "object" ? fonts : {};
}

/** Adds `choice_N` (up to 3). Returns the theme unchanged at the limit. */
export function addFontChoice(theme: Theme): { theme: Theme; index: number | null } {
  const before = playerFontChoices(theme).length;
  if (before >= MAX_PLAYER_FONT_CHOICES) return { theme, index: null };
  return { theme: setPath(theme, "fonts", addPlayerFontChoice(fontsOf(theme))), index: before };
}

export function removeFontChoice(theme: Theme, index: number): Theme {
  const fonts = fontsOf(theme);
  const list: any[] = Array.isArray(fonts.player_choices) ? fonts.player_choices : [];
  if (index < 0 || index >= list.length) return theme;
  return setPath(theme, "fonts", { ...fonts, player_choices: list.filter((_, i) => i !== index) });
}

export function resetFontChoices(theme: Theme): Theme {
  return setPath(theme, "fonts", resetPlayerFontChoices(fontsOf(theme)));
}

// ---------------------------------------------------------------------------
// Captions (active zones): the default style and its frame
// ---------------------------------------------------------------------------

/** Mirrors core `CaptionStyle::default()`: no frame until one is added. */
export function defaultCaptionStyle(): Record<string, unknown> {
  return {
    font: "dialogue",
    size: 32,
    color: "#ffffff",
    letter_spacing: 0,
    line_spacing: 0,
    position: { x: 0.5, y: 0.5 },
    max_width: 0.8,
    max_height: 0.4,
    align: "center",
  };
}

export function defaultCaptionFrame(): Record<string, unknown> {
  return {
    image: null,
    mode: "nine_slice",
    slice: { left: 24, right: 24, top: 24, bottom: 24, scale: 1 },
    padding: { left: 48, top: 28, right: 48, bottom: 28 },
    opacity: 0,
    color: null,
  };
}

function captionStyles(theme: Theme): Record<string, any> {
  const styles = getPath(theme, "captions.styles");
  return styles && typeof styles === "object" && !Array.isArray(styles) ? styles : {};
}

export function hasDefaultCaptionStyle(theme: Theme): boolean {
  return Boolean(captionStyles(theme).default);
}

export function addDefaultCaptionStyle(theme: Theme): Theme {
  if (hasDefaultCaptionStyle(theme)) return theme;
  return setPath(theme, "captions.styles", { ...captionStyles(theme), default: defaultCaptionStyle() });
}

export function captionHasFrame(theme: Theme, id: string): boolean {
  const frame = captionStyles(theme)[id]?.frame;
  return Boolean(frame && typeof frame === "object");
}

export function setCaptionFrame(theme: Theme, id: string, on: boolean): Theme {
  const styles = captionStyles(theme);
  const style = styles[id];
  if (!style || typeof style !== "object") return theme;
  const next = clone(style);
  if (on) {
    if (next.frame && typeof next.frame === "object") return theme;
    next.frame = defaultCaptionFrame();
  } else {
    if (!("frame" in next)) return theme;
    delete next.frame;
  }
  return setPath(theme, "captions.styles", { ...styles, [id]: next });
}

// ---------------------------------------------------------------------------
// Insert styles
// ---------------------------------------------------------------------------

export function emptyInsertStyle(): Record<string, unknown> {
  return {
    slice: { left: 0, right: 0, top: 0, bottom: 0, scale: 1 },
    border: { color: null, width: 0 },
    padding: { left: 0, top: 0, right: 0, bottom: 0 },
    opacity: 1,
  };
}

function insertStyles(theme: Theme): Record<string, any> {
  const styles = getPath(theme, "inserts.styles");
  return styles && typeof styles === "object" && !Array.isArray(styles) ? styles : {};
}

/** Style ids with `default` first, then the rest as the file keeps them. */
export function insertStyleIds(theme: Theme): string[] {
  const ids = Object.keys(insertStyles(theme));
  return [...ids.filter((id) => id === "default"), ...ids.filter((id) => id !== "default")];
}

/** The name an artist sees, never the id: `default` is "Default", the others
 * are "Style N" by their place after it (ids can't collide with names). */
export function insertStyleLabel(id: string, ids: string[], ru: boolean): string {
  if (id === "default") return ru ? "Обычный" : "Default";
  const n = ids.filter((other) => other !== "default").indexOf(id) + 1;
  return ru ? `Стиль ${n}` : `Style ${n}`;
}

export function addInsertStyle(theme: Theme): { theme: Theme; id: string } {
  const styles = insertStyles(theme);
  let n = 1;
  while (styles[`style_${n}`]) n += 1;
  const id = `style_${n}`;
  return { theme: setPath(theme, "inserts.styles", { ...styles, [id]: emptyInsertStyle() }), id };
}

export function removeInsertStyle(theme: Theme, id: string): Theme {
  if (id === "default") return theme;
  const styles = insertStyles(theme);
  if (!(id in styles)) return theme;
  const next = { ...styles };
  delete next[id];
  return setPath(theme, "inserts.styles", next);
}

// ---------------------------------------------------------------------------
// Save storage estimate
// ---------------------------------------------------------------------------

/** Web storage above this gets a warning (as vn-core's `save_slots.storage`). */
export const SAVE_STORAGE_WARN_BYTES = 4_000_000;

export function saveStorageEstimate(theme: Theme): {
  manualSlots: number;
  slotLimit: number;
  bytes: number;
  overLimit: boolean;
  overStorage: boolean;
} {
  const estimate = saveSlotEstimate(saveSlotsForEditing(theme));
  return {
    manualSlots: estimate.manualSlots,
    slotLimit: estimate.slotLimit,
    bytes: estimate.estimateBytes,
    overLimit: estimate.manualSlots > estimate.slotLimit,
    overStorage: estimate.estimateBytes > SAVE_STORAGE_WARN_BYTES,
  };
}

// ---------------------------------------------------------------------------
// Edits built from the theme as it is when the key or click comes (#dgpepc7a)
// ---------------------------------------------------------------------------

/** The theme a list key or click changes. Undo writes the store at once, but
 * the panel draws the undone theme only on its next render: a key in between
 * built on the drawn theme would undo the Undo. `stored` is the store's theme
 * now (`undefined` without a project); panels draw `themeForEditing` of it. */
export function themeNow(stored: Theme | null | undefined, drawn: Theme): Theme {
  return stored === undefined ? drawn : themeForEditing(stored);
}

/** One edit helper for every list handler: `change` gets the theme as it is
 * now and returns the next one (or null for nothing to do). */
export function themeEditor(
  stored: () => Theme | null | undefined,
  drawn: Theme,
  onTheme: (next: Theme) => void,
): (change: (now: Theme) => Theme | null) => Theme | null {
  return (change) => {
    const next = change(themeNow(stored(), drawn));
    if (next) onTheme(next);
    return next;
  };
}

/** Where the row drawn at `index` is now (by its key); null once it is gone. */
export function rowNow(drawnKeys: readonly string[], nowKeys: readonly string[], index: number): number | null {
  const key = drawnKeys[index];
  if (key === undefined) return null;
  const at = nowKeys.indexOf(key);
  return at >= 0 ? at : null;
}

/** The settings-group item list edits, from the drawn rows to the theme now. */
export const optionItemsNow = {
  move(now: Theme, drawn: Theme, owner: string, from: number, to: number): Theme | null {
    const drawnGroup = optionGroupIndex(drawn, owner);
    const group = optionGroupIndex(now, owner);
    if (drawnGroup === null || group === null) return null;
    const items = optionGroupItems(now, group);
    const at = rowNow(optionGroupItems(drawn, drawnGroup), items, from);
    if (at === null) return null;
    const target = Math.max(0, Math.min(items.length - 1, at + (to - from)));
    return target === at ? null : moveOptionGroupItem(now, group, at, target);
  },
  remove(now: Theme, drawn: Theme, owner: string, index: number): Theme | null {
    const drawnGroup = optionGroupIndex(drawn, owner);
    const group = optionGroupIndex(now, owner);
    if (drawnGroup === null || group === null) return null;
    const at = rowNow(optionGroupItems(drawn, drawnGroup), optionGroupItems(now, group), index);
    return at === null ? null : removeOptionGroupItem(now, group, at);
  },
  add(now: Theme, owner: string, setting: string): Theme | null {
    const group = optionGroupIndex(now, owner);
    if (group === null || !optionGroupAddable(now, group).includes(setting)) return null;
    return addOptionGroupItem(now, group, setting);
  },
};
