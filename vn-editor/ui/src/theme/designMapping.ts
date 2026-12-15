import type { Theme } from "./defaults";
import { clone, defaultAt, deepMerge, getPath, setPath } from "./defaults";

export const BUILTIN_OPTION_SETTINGS = [
  "display.fullscreen",
  "skip.unread",
  "skip.after_choices",
  "accessibility.reduce_motion",
  "accessibility.text_scale",
  "text.typeface",
  "text.speed",
  "text.auto_advance",
  "text.auto_delay",
  "volume.master",
  "volume.music",
  "volume.sound",
  "volume.voice",
  "volume.mute_all",
] as const;

export const MAX_PLAYER_FONT_CHOICES = 3;
export const SAVE_PAGE_INCLUDE = ["auto", "quick", "manual"] as const;

export interface OptionTab {
  id: string;
  label_key: string;
}

export interface OptionGroup {
  id: string;
  tab: string;
  title_key: string;
  column: number;
  items: string[];
}

export interface OptionsLayout {
  tabs: {
    orientation: "horizontal" | "vertical";
    style: { variant: "box" | "text" | "image" } & Record<string, unknown>;
    gap: number;
    items: OptionTab[];
  } & Record<string, unknown>;
  groups: OptionGroup[];
}

export function defaultOptionsLayout(): OptionsLayout {
  return {
    tabs: {
      orientation: "horizontal",
      style: { variant: "text" },
      gap: 12,
      items: [
        { id: "toggle", label_key: "options.tab.toggle" },
        { id: "text", label_key: "options.tab.text" },
        { id: "volume", label_key: "options.tab.volume" },
      ],
    },
    groups: [],
  };
}

/** The options object being edited: an explicit custom layout, or the default
 * layout as a starting point when the theme still uses the default look. */
export function optionsForEditing(theme: Theme): { options: OptionsLayout; custom: boolean } {
  const raw = theme.options;
  if (!raw || typeof raw !== "object") {
    return { options: defaultOptionsLayout(), custom: false };
  }
  const fallback = defaultOptionsLayout();
  const merged = deepMerge(fallback, raw) as OptionsLayout;
  return { options: clone(merged), custom: true };
}

export function setOptions(theme: Theme, options: OptionsLayout | null): Theme {
  return setPath(theme, "options", options) as Theme;
}

export function updateOptions(
  theme: Theme,
  update: (options: OptionsLayout) => OptionsLayout,
): Theme {
  const { options } = optionsForEditing(theme);
  return setOptions(theme, update(options));
}

export function useDefaultOptions(theme: Theme): Theme {
  return setOptions(theme, null);
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return items;
  }
  const next = items.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function freshId(prefix: string, used: string[]): string {
  const set = new Set(used);
  let index = 1;
  while (set.has(`${prefix}_${index}`)) index += 1;
  return `${prefix}_${index}`;
}

export function addOptionTab(options: OptionsLayout): OptionsLayout {
  const next = clone(options);
  const id = freshId("tab", next.tabs.items.map((tab) => tab.id));
  next.tabs.items.push({ id, label_key: "" });
  return next;
}

export function updateOptionTab(
  options: OptionsLayout,
  index: number,
  patch: Partial<OptionTab>,
): OptionsLayout {
  const next = clone(options);
  next.tabs.items = next.tabs.items.map((tab, i) => (i === index ? { ...tab, ...patch } : tab));
  return next;
}

export function removeOptionTab(options: OptionsLayout, index: number): OptionsLayout {
  const next = clone(options);
  next.tabs.items = next.tabs.items.filter((_, i) => i !== index);
  return next;
}

export function moveOptionTab(options: OptionsLayout, from: number, to: number): OptionsLayout {
  const next = clone(options);
  next.tabs.items = moveItem(next.tabs.items, from, to);
  return next;
}

export function addOptionGroup(options: OptionsLayout): OptionsLayout {
  const next = clone(options);
  const id = freshId("group", next.groups.map((group) => group.id));
  next.groups.push({
    id,
    tab: next.tabs.items[0]?.id ?? "",
    title_key: "",
    column: 0,
    items: [],
  });
  return next;
}

export function updateOptionGroup(
  options: OptionsLayout,
  index: number,
  patch: Partial<OptionGroup>,
): OptionsLayout {
  const next = clone(options);
  next.groups = next.groups.map((group, i) => (i === index ? { ...group, ...patch } : group));
  return next;
}

export function removeOptionGroup(options: OptionsLayout, index: number): OptionsLayout {
  const next = clone(options);
  next.groups = next.groups.filter((_, i) => i !== index);
  return next;
}

export function moveOptionGroup(options: OptionsLayout, from: number, to: number): OptionsLayout {
  const next = clone(options);
  next.groups = moveItem(next.groups, from, to);
  return next;
}

export function assignedOptionSettings(options: OptionsLayout): string[] {
  return options.groups.flatMap((group) => group.items);
}

export function availableOptionSettings(options: OptionsLayout, groupIndex: number): string[] {
  const inGroup = new Set(options.groups[groupIndex]?.items ?? []);
  return BUILTIN_OPTION_SETTINGS.filter(
    (id) => !inGroup.has(id) && !assignedOptionSettings(options).includes(id),
  );
}

export function addOptionSetting(
  options: OptionsLayout,
  groupIndex: number,
  settingId: string,
): OptionsLayout {
  if (
    !(BUILTIN_OPTION_SETTINGS as readonly string[]).includes(settingId) ||
    assignedOptionSettings(options).includes(settingId)
  ) {
    return options;
  }
  const next = clone(options);
  const group = next.groups[groupIndex];
  if (!group) return options;
  group.items.push(settingId);
  return next;
}

export function removeOptionSetting(
  options: OptionsLayout,
  groupIndex: number,
  itemIndex: number,
): OptionsLayout {
  const next = clone(options);
  const group = next.groups[groupIndex];
  if (!group) return options;
  group.items = group.items.filter((_, i) => i !== itemIndex);
  return next;
}

export function moveOptionSetting(
  options: OptionsLayout,
  groupIndex: number,
  from: number,
  to: number,
): OptionsLayout {
  const next = clone(options);
  const group = next.groups[groupIndex];
  if (!group) return options;
  group.items = moveItem(group.items, from, to);
  return next;
}

export interface SaveSlotsLike {
  thumbnail: "off" | "small" | "large";
  layout: "list" | "grid";
  columns: number;
  rows: number;
  grid: { columns: number; rows: number; gap_x: number; gap_y: number; align: "left" | "center" | "right" } & Record<string, unknown>;
  pages: {
    enabled: boolean;
    manual_pages: number;
    include: string[];
    page_arrows: { variant: "box" | "text" | "image" } & Record<string, unknown>;
    show_page_labels: boolean;
  } & Record<string, unknown>;
  card: Record<string, any>;
}

export function saveSlotsForEditing(theme: Theme): SaveSlotsLike {
  return deepMerge(defaultAt("save_slots"), getPath(theme, "save_slots") ?? {}) as SaveSlotsLike;
}

export function updateSaveSlots(
  theme: Theme,
  update: (saveSlots: SaveSlotsLike) => SaveSlotsLike,
): Theme {
  const next = update(saveSlotsForEditing(theme));
  return setPath(theme, "save_slots", next) as Theme;
}

export function resetSaveSlots(theme: Theme): Theme {
  return setPath(theme, "save_slots", defaultAt("save_slots")) as Theme;
}

export interface SaveSlotEstimate {
  manualSlots: number;
  slotLimit: number;
  perThumbBytes: number;
  estimateBytes: number;
  estimateMB: number;
}

/** Mirrors the validator's slot count and web storage estimate for the form. */
export function saveSlotEstimate(saveSlots: SaveSlotsLike): SaveSlotEstimate {
  const columns = Math.max(1, Number(saveSlots.columns) || 1);
  const rows = Math.max(1, Number(saveSlots.rows) || 1);
  const pages = saveSlots.pages ?? ({} as SaveSlotsLike["pages"]);
  const manual = pages.enabled
    ? Math.max(1, Number(pages.manual_pages) || 1) * columns * rows
    : 9;
  const perThumbBytes =
    saveSlots.thumbnail === "small"
      ? 32 * 1024
      : saveSlots.thumbnail === "large"
        ? 120 * 1024
        : 0;
  const estimateBytes = 200_000 + (manual + 2) * perThumbBytes * 4 / 3;
  return {
    manualSlots: manual,
    slotLimit: saveSlots.thumbnail === "large" ? 16 : 60,
    perThumbBytes,
    estimateBytes,
    estimateMB: estimateBytes / 1_000_000,
  };
}

export function addPlayerFontChoice(fonts: Record<string, any>): Record<string, any> {
  const choices: any[] = Array.isArray(fonts.player_choices) ? fonts.player_choices : [];
  if (choices.length >= MAX_PLAYER_FONT_CHOICES) return fonts;
  let n = 1;
  while (choices.some((choice) => choice.id === `choice_${n}`)) n += 1;
  return {
    ...fonts,
    player_choices: [
      ...choices,
      { id: `choice_${n}`, label: `Choice ${n}`, roles: ["dialogue", "name"] },
    ],
  };
}

export function resetPlayerFontChoices(fonts: Record<string, any>): Record<string, any> {
  return { ...fonts, player_choices: [] };
}
