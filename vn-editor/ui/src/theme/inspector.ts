import type { Theme } from "../api/types";
import type { Screens } from "../gen/Screens";
import { defaultAt } from "./defaults";
import {
  SETTINGS,
  mainSettings,
  settingFor,
  shownValue,
  storedValue,
  type Setting,
  type SettingShow,
} from "./settingsCatalog";
import { editScreensPath, editThemePath, getValueAtPath } from "./themeEdit";
import type { PreviewScreenId } from "../screens/preview-intent";

export interface InspectorRow {
  key: string;
  settings: Setting[];
}

/** Main settings for an owner, with joined controls kept in one row, no inactive rows, max 12. */
export function inspectorRows(owner: string): InspectorRow[] {
  const rows: InspectorRow[] = [];
  const byKey = new Map<string, InspectorRow>();
  for (const setting of mainSettings(owner)) {
    if (setting.inactive) continue;
    const key = setting.join ?? setting.path;
    let row = byKey.get(key);
    if (!row) {
      if (rows.length >= 12) continue;
      row = { key, settings: [] };
      byKey.set(key, row);
      rows.push(row);
    }
    row.settings.push(setting);
  }
  return rows;
}

export function inspectorSettings(owner: string): Setting[] {
  return inspectorRows(owner).flatMap((row) => row.settings);
}

export function allSettingsForOwner(owner: string): Setting[] {
  return SETTINGS.filter((setting) => setting.owner === owner);
}

export function defaultOwnerForScreen(screen: PreviewScreenId): string {
  switch (screen) {
    case "title":
      return "title.background";
    case "settings":
    case "help":
    case "extras":
    case "save":
    case "load":
    case "pause":
    case "backlog":
      return "menus.buttons";
    case "splash":
      return "splash.background";
    case "game":
    default:
      return "game.dialogue.box";
  }
}

/** Replace catalog wildcards (`[]`, `*`) with a concrete path from the document. */
export function materializePath(pattern: string, document: unknown): string {
  let path = pattern.replace(/\[\]/g, "[0]");
  while (path.includes("*")) {
    const before = path.slice(0, path.indexOf("*")).replace(/\.$/, "");
    const collection = getValueAtPath(document, before);
    const key =
      collection && typeof collection === "object" && !Array.isArray(collection)
        ? Object.keys(collection)[0] ?? "default"
        : "default";
    path = path.replace("*", key);
  }
  return path;
}

export function storedSettingValue(document: unknown, setting: Setting): unknown {
  const path = materializePath(setting.path, document);
  const value = getValueAtPath(document, path);
  return value === undefined || value === null ? defaultAt(path) : value;
}

export function shownSettingValue(document: unknown, setting: Setting): unknown {
  const value = storedSettingValue(document, setting);
  if (typeof value === "number") return shownValue(setting.show, value);
  if (setting.control === "place" && value && typeof value === "object" && setting.show === "percent") {
    const point = value as { x?: number; y?: number };
    return {
      x: shownValue("percent", point.x ?? 0),
      y: shownValue("percent", point.y ?? 0),
    };
  }
  return value;
}

/** Write a control value back in stored units (inverts see_through/percent/seconds). */
export function updateSettingDocument<T extends Theme | Screens>(
  document: T,
  setting: Setting,
  shown: unknown,
  isScreens: boolean,
): T {
  const path = materializePath(setting.path, document);
  let stored = shown;
  if (typeof shown === "number") {
    stored = storedValue(setting.show, shown);
  } else if (setting.control === "place" && shown && typeof shown === "object" && setting.show === "percent") {
    const point = shown as { x?: number; y?: number };
    stored = {
      x: storedValue("percent", point.x ?? 0),
      y: storedValue("percent", point.y ?? 0),
    };
  }
  const next = isScreens
    ? editScreensPath(document as unknown as Screens, path, stored)
    : editThemePath(document as unknown as Theme, path, stored);
  return next as T;
}

export function settingChanged(document: unknown, setting: Setting): boolean {
  const path = materializePath(setting.path, document);
  const value = storedSettingValue(document, setting);
  return JSON.stringify(value) !== JSON.stringify(defaultAt(path));
}

export function inspectorOwnerLabel(owner: string, ru: boolean): string {
  const base = owner.replace(/^game\./, "").split(".")[0];
  const labels: Record<string, [string, string]> = {
    title: ["Title screen", "Титульный экран"],
    dialogue: ["Dialogue window", "Окно диалога"],
    menus: ["Menus", "Меню"],
    quick_bar: ["Quick bar", "Быстрая панель"],
    choices: ["Choices", "Выборы"],
    splash: ["Splash", "Заставка"],
    help: ["Help", "Справка"],
    extras: ["Extras", "Дополнительно"],
    save_slots: ["Save slots", "Слоты сохранения"],
    hotspots: ["Hotspots", "Зоны"],
    captions: ["Captions", "Подписи"],
    toasts: ["Toasts", "Уведомления"],
    fonts: ["Fonts", "Шрифты"],
    transitions: ["Transitions", "Переходы"],
  };
  if (labels[base]) return ru ? labels[base][1] : labels[base][0];
  const setting = SETTINGS.find((entry) => entry.owner === owner);
  if (setting?.part) return ru ? setting.part.ru : setting.part.en;
  const words = owner.replace(/^game\./, "").replace(/[._]/g, " ").trim();
  return words || (ru ? "Экран" : "Screen");
}

export function searchSettings(query: string, ru: boolean): Setting[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const haystack = (setting: Setting) =>
    [
      setting.path,
      setting.owner ?? "",
      setting.show ?? "",
      setting.label.en,
      setting.label.ru,
      setting.hint.en,
      setting.hint.ru,
      ...setting.search.en,
      ...setting.search.ru,
    ]
      .join(" ")
      .toLowerCase();
  const scored = SETTINGS.map((setting) => {
    const text = haystack(setting);
    if (!tokens.every((token) => text.includes(token))) return null;
    const label = (ru ? setting.label.ru : setting.label.en).toLowerCase();
    const score = label === normalized ? 0 : label.startsWith(normalized) ? 1 : label.includes(normalized) ? 2 : 3;
    return { setting, score };
  }).filter((entry): entry is { setting: Setting; score: number } => entry !== null);
  scored.sort((a, b) => a.score - b.score || (a.setting.top ?? 999) - (b.setting.top ?? 999) || a.setting.path.localeCompare(b.setting.path));
  return scored.slice(0, 60).map((entry) => entry.setting);
}

export function settingHintRange(setting: Setting, ru: boolean): string | undefined {
  if (setting.min === undefined || setting.max === undefined) return undefined;
  const show: SettingShow | undefined = setting.show;
  const lo = shownValue(show, setting.min);
  const hi = shownValue(show, setting.max);
  const min = Math.min(lo, hi);
  const max = Math.max(lo, hi);
  const unit = setting.unit ? (ru ? setting.unit.ru : setting.unit.en) : show === "percent" || show === "see_through" ? "%" : "";
  return `${min}–${max}${unit ? ` ${unit}` : ""}`;
}

export function settingLabel(setting: Setting, ru: boolean): string {
  return ru ? setting.label.ru : setting.label.en;
}

export function settingHint(setting: Setting, ru: boolean): string {
  return ru ? setting.hint.ru : setting.hint.en;
}

export function settingForPath(path: string, file?: Setting["file"]): Setting | undefined {
  return settingFor(path, file);
}
