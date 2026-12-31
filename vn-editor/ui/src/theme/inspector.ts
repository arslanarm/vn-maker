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
import { settings_field_schema } from "../wasm/vn_core_wasm.js";
import { visualElementLabel } from "../visual/elementLabel";
import type { VisualElementInfo } from "../visual/types";

export interface InspectorRow {
  key: string;
  settings: Setting[];
}

/** Main settings for an owner, with joined controls kept in one row, no inactive rows, max 12. */
export function ownerPatternMatches(pattern: string | null, owner: string): boolean {
  if (!pattern) return false;
  if (pattern === owner) return true;
  const star = pattern.indexOf("*");
  if (star < 0) return false;
  const prefix = pattern.slice(0, star);
  const suffix = pattern.slice(star + 1);
  return owner.startsWith(prefix) && owner.endsWith(suffix) && owner.length >= prefix.length + suffix.length + 1;
}

function normalizeOwner(owner: string): string {
  if (/^save\.slot\./.test(owner)) return "save.slots";
  if (/^title\.button\./.test(owner)) return "title.buttons";
  if (/^menus\.button\./.test(owner)) return "menus.buttons";
  if (/^game\.quick\.button\./.test(owner)) return "game.quick.inline";
  if (/^game\.choice\./.test(owner)) return "game.choices";
  if (/^splash\.text\./.test(owner)) return "splash.text";
  if (/^help\.section\./.test(owner)) return "help.rows";
  if (/^extras\.jukebox\.track\./.test(owner)) return "extras.jukebox";
  if (/^extras\.achievement\./.test(owner)) return "extras.achievements";
  if (/^extras\.credits\./.test(owner)) return "extras.credits";
  if (/^menus\.chrome\.decoration\./.test(owner)) return "menus.chrome.decoration.*";
  if (/^title\.decoration\./.test(owner)) return "title.decoration.*";
  return owner;
}

/** Frame 25: the dialogue box inspector combines its own 8 main rows with text/name letters (12 rows). */
const DIALOGUE_BOX_KEYS = [
  "dialogue.box.color",
  "dialogue.box.opacity",
  "dialogue.box.border",
  "dialogue.box.image",
  "dialogue.text.font",
  "dialogue.text.size",
  "dialogue.text.color",
  "dialogue.name.text.color",
  "dialogue.box.layout.anchor",
  "dialogue.box.layout.width",
  "dialogue.box.layout.height",
  "dialogue.box.padding",
];

/** The heading word of each menu screen (`strings.headings.*`). */
const HEADING_WORD: Record<string, string> = {
  pause: "pause",
  save: "save_game",
  load: "load_game",
  settings: "settings",
  backlog: "backlog",
};

/** The menus share one heading element; on each menu screen that screen's own
 * word comes first among the heading words (#fqrtuzj5). */
export function headingWordsFirst(rows: InspectorRow[], screen: string | null | undefined): InspectorRow[] {
  const word = screen ? HEADING_WORD[screen] : undefined;
  if (!word) return rows;
  const own = rows.findIndex((row) => row.key === `strings.headings.${word}`);
  const first = rows.findIndex((row) => row.key.startsWith("strings.headings."));
  if (own < 0 || first < 0 || own === first) return rows;
  const next = rows.filter((_, index) => index !== own);
  next.splice(first, 0, rows[own]);
  return next;
}

/** Main settings for an owner, with joined controls kept in one row, no inactive rows, max 12. */
export function inspectorRows(owner: string, screen?: string | null): InspectorRow[] {
  const rows: InspectorRow[] = [];
  if (owner === "game.dialogue.box") {
    const byKey = new Map(SETTINGS.map((setting) => [setting.join ?? setting.path, setting]));
    for (const key of DIALOGUE_BOX_KEYS) {
      const candidates = SETTINGS.filter((setting) => (setting.join ?? setting.path) === key);
      const active = candidates.filter((setting) => !setting.inactive);
      if (active.length === 0) continue;
      const first = byKey.get(key) ?? active[0];
      rows.push({ key, settings: active.length ? active : [first] });
    }
    return rows.slice(0, 12);
  }
  const byKey = new Map<string, InspectorRow>();
  const matchOwner = normalizeOwner(owner);
  const titleButton = /^title\.button\./.test(owner);
  const quickButton = /^game\.quick\.button\./.test(owner);
  const indexedButton = titleButton || quickButton;
  const indexedPrefix = titleButton ? "title.buttons[]" : "quick_bar.buttons[]";
  let matched = SETTINGS.filter(
    (setting) =>
      ownerPatternMatches(setting.owner, matchOwner) &&
      (setting.top !== undefined || (indexedButton && setting.path.startsWith(indexedPrefix))),
  ).sort((a, b) => (a.top ?? 999) - (b.top ?? 999));
  if (indexedButton) {
    // The clicked button's own fields (its word, action, visibility) come
    // before the shared button group, inside the inspector's row limit.
    matched = [
      ...matched.filter((setting) => setting.path.startsWith(indexedPrefix)),
      ...matched.filter((setting) => !setting.path.startsWith(indexedPrefix)),
    ];
  } else if (owner === "title.buttons" || owner === "game.quick.inline") {
    matched = matched.filter((setting) => !setting.path.startsWith(indexedPrefix));
  }
  for (const setting of matched) {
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
  return owner === "menus.heading" ? headingWordsFirst(rows, screen) : rows;
}

/** False for a setting whose switch (`onlyWhen`) is off in its document. */
export function settingShown(setting: Setting, document: unknown): boolean {
  return !setting.onlyWhen || getValueAtPath(document, setting.onlyWhen) === true;
}

/** A field the editor was asked to open (a problem's "where to fix") shows even
 * when its switch is off; otherwise the usual `settingShown` rule. */
export function settingShownOrFocused(setting: Setting, document: unknown, focusPath: string | null | undefined): boolean {
  return (Boolean(focusPath) && setting.path === focusPath) || settingShown(setting, document);
}

export function inspectorSettings(owner: string): Setting[] {
  return inspectorRows(owner).flatMap((row) => row.settings);
}

/** Split All settings rows into visible rows and rows the game does not use
 * yet. During search every row stays visible so matches show their reason. */
export function foldInactiveSettingRows<T extends { settings: Setting[] }>(
  rows: T[],
  searching: boolean,
): { active: T[]; inactive: T[] } {
  if (searching) return { active: rows, inactive: [] };
  const active: T[] = [];
  const inactive: T[] = [];
  for (const row of rows) {
    if (row.settings.length > 0 && row.settings.every((setting) => setting.inactive)) {
      inactive.push(row);
    } else {
      active.push(row);
    }
  }
  return { active, inactive };
}

export function allSettingsForOwner(owner: string): Setting[] {
  if (owner === "game.dialogue.box") {
    return SETTINGS.filter((setting) => {
      if (!["game.dialogue.box", "game.dialogue.text", "game.dialogue.name"].some((pattern) => ownerPatternMatches(pattern, setting.owner ?? ""))) return false;
      return ["dialogue.box", "dialogue.mode", "dialogue.text", "dialogue.name"].some((root) => setting.path.startsWith(root));
    });
  }
  const matchOwner = normalizeOwner(owner);
  return SETTINGS.filter((setting) => ownerPatternMatches(setting.owner, matchOwner));
}

function normalizeArrayPath(path: string): string {
  return path.replace(/\[\d*\]/g, "[]");
}

/** Row key in the element inspector that matches a requested concrete field, or null when the inspector has no row for it. */
export function inspectorFocusKey(
  owner: string,
  focusPath: string | null,
  document: unknown,
  file: "theme" | "screens" = "theme",
): string | null {
  if (!focusPath) return null;
  const target = settingFor(focusPath, file);
  const focusNorm = normalizeArrayPath(focusPath);
  for (const row of inspectorRows(owner)) {
    if (
      target &&
      (row.key === target.path ||
        row.key === target.join ||
        row.settings.some((setting) => setting.path === target.path || (target.join && setting.join === target.join)))
    ) {
      return row.key;
    }
    if (
      !target &&
      row.settings.some((setting) => {
        if (setting.file !== file) return false;
        const actual = materializePath(setting.path, document, owner);
        const actualNorm = normalizeArrayPath(actual);
        return (
          actual === focusPath ||
          actual.startsWith(`${focusPath}.`) ||
          focusPath.startsWith(`${actual}.`) ||
          focusPath.startsWith(`${actual}[`) ||
          actualNorm === focusNorm ||
          actualNorm.startsWith(`${focusNorm}.`) ||
          actualNorm.startsWith(`${focusNorm}[`) ||
          focusNorm.startsWith(`${actualNorm}.`) ||
          focusNorm.startsWith(`${actualNorm}[`)
        );
      })
    ) {
      return row.key;
    }
  }
  return null;
}

/** All settings list when no search is typed; includes the focused field's group even outside the selected owner. */
export function allSettingsForFocus(owner: string, focusPath: string | null): Setting[] {
  const base = allSettingsForOwner(owner);
  if (!focusPath) return base;
  const target = settingFor(focusPath);
  if (!target || base.some((setting) => setting.path === target.path)) return base;
  if (target.owner) return allSettingsForOwner(target.owner);
  return SETTINGS.filter((setting) => setting.owner === null && setting.area === target.area);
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

/** Replace catalog wildcards (`[]`, `*`) with the concrete path for the selected owner/document. */
function pathSegments(path: string): { name: string; indices: number[] }[] {
  return path.split(".").map((segment) => {
    const match = segment.match(/^([^\[]*)((?:\[\d+\])*)$/);
    const name = match?.[1] ?? segment;
    const indices = Array.from((match?.[2] ?? "").matchAll(/\[(\d+)\]/g)).map((item) => Number(item[1]));
    return { name, indices };
  });
}

function ownerCollection(owner?: string | null): { segment: string; root: string; id: string } | null {
  if (!owner) return null;
  const keyed = owner.match(
    /^(splash\.text|help\.section|extras\.credits|extras\.achievement|extras\.jukebox\.track|options\.group)\.(.+)$/,
  );
  if (!keyed) return null;
  switch (keyed[1]) {
    case "options.group":
      return { segment: "groups", root: "options.groups", id: keyed[2] };
    case "splash.text":
      return { segment: "splash", root: "splash", id: keyed[2] };
    case "help.section":
      return { segment: "help", root: "help", id: keyed[2] };
    case "extras.credits":
      return { segment: "credits", root: "credits", id: keyed[2] };
    case "extras.achievement":
      return { segment: "achievements", root: "achievements", id: keyed[2] };
    default:
      return { segment: "tracks", root: "jukebox.tracks", id: keyed[2] };
  }
}

function ownerIndex(document: unknown, owner?: string | null, segment?: string): number | null {
  const collection = ownerCollection(owner);
  if (!collection || (segment && collection.segment !== segment)) return null;
  const list = getValueAtPath(document, collection.root);
  if (!Array.isArray(list)) return null;
  const index = list.findIndex(
    (item) => item && typeof item === "object" && (item as { id?: unknown }).id === collection.id,
  );
  return index >= 0 ? index : null;
}

/** Turn a catalog pattern into a concrete document path. `focusPath` supplies
 * the selected record indices (e.g. `help[2].rows[1]`), falling back to the
 * selected element id; remaining empty indices become 0. */
export function materializePath(
  pattern: string,
  document: unknown,
  owner?: string | null,
  focusPath?: string | null,
): string {
  let path = pattern;
  if (owner) {
    const caption = owner.match(/^game\.(?:caption|insert)\.(.+)$/);
    if (caption) path = path.replace(/\*/g, caption[1]);
    const decoration = owner.match(/^title\.decoration\.(\d+)$/);
    if (decoration) path = path.replace(/\[\]/g, `[${decoration[1]}]`);
  }
  if (path.includes("[]")) {
    const focusSegments = focusPath ? pathSegments(focusPath) : [];
    path = path
      .split(".")
      .map((part) => {
        if (!part.includes("[]")) return part;
        const name = part.match(/^([^\[]*)/)?.[1] ?? part;
        const focus = focusSegments.find((segment) => segment.name === name);
        let focusIndex = 0;
        let usedOwner = false;
        return part.replace(/\[\]/g, () => {
          if (focus && focus.indices[focusIndex] !== undefined) {
            return `[${focus.indices[focusIndex++]}]`;
          }
          if (!usedOwner) {
            const index = ownerIndex(document, owner, name);
            if (index !== null) {
              usedOwner = true;
              return `[${index}]`;
            }
          }
          return "[0]";
        });
      })
      .join(".");
  }
  path = path.replace(/\[\]/g, "[0]");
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

/** True while every array index in a concrete field path still exists. */
export function focusPathIsCurrent(document: unknown, path: string | null): boolean {
  if (!path) return false;
  let current: unknown = document;
  for (const segment of pathSegments(path)) {
    if (current == null || typeof current !== "object") return false;
    if (segment.name) current = (current as Record<string, unknown>)[segment.name];
    for (const index of segment.indices) {
      if (!Array.isArray(current) || index < 0 || index >= current.length) return false;
      current = current[index];
    }
  }
  return true;
}

export function storedSettingValue(
  document: unknown,
  setting: Setting,
  owner?: string | null,
  focusPath?: string | null,
): unknown {
  const path = materializePath(setting.path, document, owner, focusPath);
  const value = getValueAtPath(document, path);
  if (value === undefined || value === null) return absentSettingValue(document, setting, path);
  return value;
}

/** What a setting shows while the document has no value for it: the default,
 * or for a `whenAbsent` switch the opposite of the switch it follows. Pure. */
export function absentSettingValue(document: unknown, setting: Pick<Setting, "whenAbsent">, path: string): unknown {
  if (setting.whenAbsent) {
    const other = getValueAtPath(document, setting.whenAbsent.notOf);
    return !(other === undefined || other === null ? defaultAt(setting.whenAbsent.notOf) : other);
  }
  return defaultAt(path);
}

export function shownSettingValue(
  document: unknown,
  setting: Setting,
  owner?: string | null,
  focusPath?: string | null,
): unknown {
  const value = storedSettingValue(document, setting, owner, focusPath);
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
  owner?: string | null,
  focusPath?: string | null,
): T {
  const path = materializePath(setting.path, document, owner, focusPath);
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

export function settingChanged(
  document: unknown,
  setting: Setting,
  owner?: string | null,
  focusPath?: string | null,
): boolean {
  const path = materializePath(setting.path, document, owner, focusPath);
  // A `whenAbsent` switch is changed once the artist chose: any stored value.
  if (setting.whenAbsent) return getValueAtPath(document, path) !== undefined && getValueAtPath(document, path) !== null;
  const value = storedSettingValue(document, setting, owner, focusPath);
  return JSON.stringify(value) !== JSON.stringify(defaultAt(path));
}

export function areaLabel(area: string | undefined, ru: boolean): string {
  const labels: Record<string, [string, string]> = {
    window: ["Window", "Окно"],
    fonts: ["Fonts", "Шрифты"],
    transitions: ["Transitions", "Переходы"],
    words: ["Words", "Слова"],
    content: ["Content", "Содержимое"],
  };
  if (area && labels[area]) return ru ? labels[area][1] : labels[area][0];
  return area ?? "";
}

export function inspectorOwnerLabel(owner: string, ru: boolean): string {
  if (!owner) return ru ? "Экран" : "Screen";
  if (owner === "game.dialogue.box") return ru ? "Окно диалога" : "Dialogue box";
  if (owner === "game.dialogue.text") return ru ? "Текст диалога" : "Dialogue text";
  if (owner === "game.dialogue.name") return ru ? "Плашка имени" : "Name plate";
  if (owner.startsWith("game.caption.")) return ru ? "Субтитр" : "Caption";
  if (owner.startsWith("game.insert.")) return ru ? "Вставка" : "Insert";
  if (owner.startsWith("title.decoration.")) return ru ? "Декорация" : "Decoration";
  try {
    const label = visualElementLabel({ id: owner.replace(/\*$/, "") } as VisualElementInfo);
    if (label && label !== "Element" && label !== "Элемент") return label;
  } catch {
    // fall through
  }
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
    hotspots: ["Hotspots", "Активные зоны"],
    captions: ["Captions", "Субтитры"],
    toasts: ["Toasts", "Уведомления"],
    fonts: ["Fonts", "Шрифты"],
    transitions: ["Transitions", "Переходы"],
  };
  if (labels[base]) return ru ? labels[base][1] : labels[base][0];
  const words = owner.replace(/^game\./, "").replace(/[._]/g, " ").trim();
  return words || (ru ? "Экран" : "Screen");
}

/** Owner and section for a search result, e.g. "Dialogue box › Place". */
export function settingOwnerText(setting: Setting, ru: boolean): string {
  const owner = setting.owner ? inspectorOwnerLabel(setting.owner, ru) : areaLabel(setting.area, ru);
  // A numbered part ("Row {n}") names no item in a search result: just "Row".
  const part = (setting.part ? (ru ? setting.part.ru : setting.part.en) : "").replace(/\s*\{n\}/, "");
  if (part && part.toLowerCase() !== owner.toLowerCase()) return `${owner} › ${part}`;
  return owner;
}

/**
 * Words that find every setting of an owner, including the names it had before
 * («Точки», «Горячие зоны», «Надпись»), so old habits still reach it.
 */
const OWNER_SEARCH_WORDS: { matches: (setting: Setting) => boolean; words: string }[] = [
  {
    matches: (setting) => setting.path.startsWith("hotspots.") || (setting.owner ?? "").startsWith("game.hotspots"),
    words: "hotspots hotspot активные зоны зона точки точка горячие горячая хотспоты хотспот",
  },
  {
    matches: (setting) => setting.path.startsWith("captions.") || (setting.owner ?? "").startsWith("game.caption"),
    words: "captions caption субтитры субтитр надпись надписи подпись подписи кадр врезка",
  },
];

export function ownerSearchWords(setting: Setting): string {
  return OWNER_SEARCH_WORDS.filter((entry) => entry.matches(setting))
    .map((entry) => entry.words)
    .join(" ");
}

export function searchSettings(query: string, ru: boolean, currentOwner?: string | null): Setting[] {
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
      ownerSearchWords(setting),
    ]
      .join(" ")
      .toLowerCase();
  const scored = SETTINGS.map((setting) => {
    const text = haystack(setting);
    if (!tokens.every((token) => text.includes(token))) return null;
    const label = (ru ? setting.label.ru : setting.label.en).toLowerCase();
    let score = label === normalized ? 0 : label.startsWith(normalized) ? 1 : label.includes(normalized) ? 2 : 3;
    if (currentOwner && ownerPatternMatches(setting.owner, normalizeOwner(currentOwner))) score -= 100;
    // A setting called just what was typed comes before all that is only near.
    // The sides of one row ("Space inside, left") are called what the row is.
    if (label === normalized || label.startsWith(`${normalized},`)) score -= 200;
    return { setting, score };
  }).filter((entry): entry is { setting: Setting; score: number } => entry !== null);
  scored.sort((a, b) => a.score - b.score || (a.setting.top ?? 999) - (b.setting.top ?? 999) || a.setting.path.localeCompare(b.setting.path));
  return scored.slice(0, 80).map((entry) => entry.setting);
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

/** Pad position -> vertical/horizontal names; the stored enum value comes from the core schema. */
const PAD_PARTS: Record<string, [string, string]> = {
  "top-left": ["top", "left"],
  "top": ["top", "center"],
  "top-right": ["top", "right"],
  "left": ["center", "left"],
  "center": ["center", "center"],
  "right": ["center", "right"],
  "bottom-left": ["bottom", "left"],
  "bottom": ["bottom", "center"],
  "bottom-right": ["bottom", "right"],
};

function variantParts(variant: string): [string, string] {
  const parts = variant.split("_");
  const vertical = parts.includes("top") ? "top" : parts.includes("bottom") ? "bottom" : "center";
  const horizontal = parts.includes("left") ? "left" : parts.includes("right") ? "right" : "center";
  return [vertical, horizontal];
}

let anchorSchemaCache: { path: string; variants: string[] }[] | null = null;

function anchorSchemaFields(): { path: string; variants: string[] }[] {
  if (anchorSchemaCache) return anchorSchemaCache;
  try {
    const parsed = JSON.parse(settings_field_schema()) as {
      theme?: { path: string; variants?: string[] }[];
      screens?: { path: string; variants?: string[] }[];
    };
    anchorSchemaCache = [...(parsed.theme ?? []), ...(parsed.screens ?? [])]
      .filter((field) => Array.isArray(field.variants) && field.variants.length > 0 && field.path.endsWith(".anchor"))
      .map((field) => ({ path: field.path, variants: field.variants ?? [] }));
    return anchorSchemaCache;
  } catch {
    return [];
  }
}

/** Schema enum variants for an anchor setting path (exact pattern or one wildcard `*`). */
export function schemaAnchorVariantsForPath(pattern: string): string[] {
  const fields = anchorSchemaFields();
  const exact = fields.find((field) => field.path === pattern);
  if (exact) return exact.variants;
  if (!pattern.includes("*")) return [];
  const parts = pattern.replace(/\[\]/g, "[]").split("*");
  const matched = fields.find((field) => {
    let index = 0;
    for (let partIndex = 0; partIndex < parts.length; partIndex += 1) {
      const part = parts[partIndex];
      if (partIndex === 0) {
        if (!field.path.startsWith(part)) return false;
        index = part.length;
      } else if (partIndex === parts.length - 1) {
        return field.path.endsWith(part) && field.path.length >= index + part.length;
      } else {
        const at = field.path.indexOf(part, index);
        if (at < 0) return false;
        index = at + part.length;
      }
    }
    return true;
  });
  return matched?.variants ?? [];
}

/** Allowed stored anchor values for a setting, read from the exported core schema (catalog options as fallback). */
export function anchorVariantsForSetting(setting: Setting): string[] {
  const fromSchema = schemaAnchorVariantsForPath(setting.path);
  if (fromSchema.length > 0) return fromSchema;
  return setting.options ? Object.keys(setting.options) : [];
}

export function storedAnchorFromPad(pad: string, variants: string[]): string {
  const wanted = PAD_PARTS[pad] ?? ["center", "center"];
  const found = variants.find((variant) => {
    const parts = variantParts(variant);
    return parts[0] === wanted[0] && parts[1] === wanted[1];
  });
  return found ?? wanted.join("_");
}

export function padAnchorFromStored(stored: string, _variants?: string[]): string {
  const parts = variantParts(stored);
  for (const [pad, wanted] of Object.entries(PAD_PARTS)) {
    if (wanted[0] === parts[0] && wanted[1] === parts[1]) return pad;
  }
  return stored.replace(/_/g, "-");
}

export function settingForPath(path: string, file?: Setting["file"]): Setting | undefined {
  return settingFor(path, file);
}

/** A group title that names the item it edits: "{n}" becomes the 1-based
 * number of the last list item in the setting's path, resolved like the
 * fields below it ("Row {n}" for `help[0].rows[3].keys` is "Row 4", #tnbu9tpg). */
export function numberedPart(
  part: string,
  pattern: string,
  document: unknown,
  owner?: string | null,
  focusPath?: string | null,
): string {
  if (!part.includes("{n}")) return part;
  const lists = pattern.split("[]").length - 1;
  const indices = [...materializePath(pattern, document, owner, focusPath).matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  const index = lists > 0 && indices.length >= lists ? indices[lists - 1] : 0;
  return part.replace("{n}", String(index + 1));
}
