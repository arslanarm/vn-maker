import { itemGroupTitle, itemIndex } from "./helpRow";

type OptionsThemeLike = {
  options?: {
    tabs?: { items?: Array<{ id?: string; label_key?: string }> };
    groups?: Array<{ tab?: string }>;
  };
} | null | undefined;

const TAB_KEY_WORDS: Record<string, string> = {
  "options.tab.toggle": "options_toggle",
  "options.tab.text": "options_text",
  "options.tab.volume": "options_volume",
  "options.tab.display": "group_display",
  "options.tab.sound": "group_volume",
  "options.group.display": "group_display",
  "options.group.text": "group_text",
  "options.group.accessibility": "group_accessibility",
  "options.group.volume": "group_volume",
  "options.group.effects_voice": "group_effects_voice",
  "options.tab.effects_voice": "group_effects_voice",
};

const BUILTIN_TAB_PATHS = [
  "strings.settings.group_display",
  "strings.settings.options_text",
  "strings.settings.group_volume",
];

const STRING_TAB_PATHS: Record<string, number> = {
  "strings.settings.options_toggle": 0,
  "strings.settings.options_text": 1,
  "strings.settings.options_volume": 2,
  "strings.settings.group_display": 0,
  "strings.settings.group_volume": 2,
};

/** How many tabs the Settings screen shows: the theme's own list, or the three built-in tabs. */
export function optionsTabCount(theme: OptionsThemeLike): number {
  const items = theme?.options?.tabs?.items;
  return Array.isArray(items) && items.length > 0 ? items.length : 3;
}

/** The shown settings tab: an out-of-range index falls back to the first tab. */
export function optionsTabIndex(count: number, requested: number | null | undefined): number {
  return itemIndex(count, requested ?? 0) ?? 0;
}

/** `options.tabs.items[1]...` → tab 1; null when the path names no tab. */
export function optionsTabFromItemsPath(path: string | null | undefined): number | null {
  const match = /^options\.tabs\.items\[(\d+)\](?:\.|$)/.exec(path ?? "");
  return match ? Number(match[1]) : null;
}

/** The settings tab a theme field belongs to: a tab item, a group on a tab,
 * or a built-in tab word. Unknown or built-in-free paths return null. */
export function optionsTabFromPath(path: string | null | undefined, theme: OptionsThemeLike): number | null {
  if (!path) return null;
  const direct = optionsTabFromItemsPath(path);
  if (direct != null) return direct;
  const items = theme?.options?.tabs?.items;
  if (Array.isArray(items) && items.length > 0) {
    const group = /^options\.groups\[(\d+)\](?:\.|$)/.exec(path);
    if (group) {
      const tabId = theme?.options?.groups?.[Number(group[1])]?.tab;
      const index = items.findIndex((item) => item?.id === tabId);
      if (index >= 0) return index;
    }
  }
  const stringIndex = STRING_TAB_PATHS[path];
  return stringIndex != null && stringIndex < 3 ? stringIndex : null;
}

/** Concrete field path that edits the shown tab's name/word. */
export function optionsTabFocusPath(theme: OptionsThemeLike, tab: number | null | undefined): string | null {
  const items = theme?.options?.tabs?.items;
  const index = optionsTabIndex(optionsTabCount(theme), tab);
  if (Array.isArray(items) && items.length > 0) {
    return index < items.length ? `options.tabs.items[${index}].label_key` : null;
  }
  return BUILTIN_TAB_PATHS[index] ?? null;
}

/** Group heading for the tab being edited. */
export function optionsTabGroupTitle(tab: number, total: number, ru: boolean): string {
  return itemGroupTitle("tab", tab, total, ru);
}

/** Whether a tab label value is one of the player's built-in word keys. */
export function isBuiltinOptionsTabKey(value: unknown): value is string {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(TAB_KEY_WORDS, value);
}

/** The word the player draws for a built-in tab key, in the theme's language. */
export function optionsTabKeyWord(theme: unknown, key: unknown): string | null {
  if (!isBuiltinOptionsTabKey(key)) return null;
  const field = TAB_KEY_WORDS[key];
  const settings = (theme as { strings?: { settings?: Record<string, unknown> } } | null | undefined)?.strings?.settings;
  const word = settings?.[field];
  return typeof word === "string" && word ? word : null;
}

/** The built-in key a tab falls back to on reset: `options.tab.<id>`. */
export function optionsTabDefaultKey(theme: OptionsThemeLike, tab: number): string | null {
  const items = theme?.options?.tabs?.items;
  if (Array.isArray(items) && items.length > 0) {
    const item = items[optionsTabIndex(items.length, tab)];
    return item && typeof item.id === "string" && item.id ? `options.tab.${item.id}` : null;
  }
  return ["options.tab.display", "options.tab.text", "options.tab.sound"][optionsTabIndex(3, tab)] ?? null;
}

/** The tab index and concrete path when a field edits an options tab's label_key. */
export function optionsTabWordPath(path: string | null | undefined): { tab: number; path: string } | null {
  const match = /^options\.tabs\.items\[(\d+)\]\.label_key$/.exec(path ?? "");
  return match ? { tab: Number(match[1]), path: match[0] } : null;
}
