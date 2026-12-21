import { itemGroupTitle, itemIndex } from "./helpRow";

type OptionsThemeLike = {
  options?: {
    tabs?: { items?: Array<{ id?: string; label_key?: string }> };
    groups?: Array<{ tab?: string }>;
  };
} | null | undefined;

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
