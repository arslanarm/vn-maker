import init, { current_theme_version, merge_style, starter_project, style_origin, style_patch } from "../wasm/vn_core_wasm.js";
import type { StylePreset, Theme } from "../api/types";
import type { Issue } from "../gen/Issue";
import { styleMissingAssets } from "../api/style";
import { DEFAULT_THEME } from "../theme/defaults";
import { hasMessageKey, t } from "../i18n";
import artistFiles from "./artist-files.json";
import { issueText } from "../problems/translate";

export const BUNDLED_STYLE_IDS = [
  "classic_night",
  "paper",
  "high_contrast",
  "warm_ink",
  "mono",
  "arcade_blue",
] as const;

export const STYLE_LICENSES = [
  "CC0-1.0",
  "CC-BY-4.0",
  "CC-BY-SA-4.0",
  "MIT",
  "Apache-2.0",
  "personal",
] as const;

export interface StyleMetadata {
  name: string;
  description: string;
  author: string;
  license: string;
}

export interface MergedStylePreview {
  theme: Theme;
  issues: Issue[];
  /** The artist's own files (theme fields) the style leaves as they are. */
  kept: string[];
  /** The artist's own files the style swaps for files it brings. */
  replaced: string[];
}

let wasmReady: Promise<unknown> | null = null;

async function ensureStyleWasm(): Promise<void> {
  if (!wasmReady) wasmReady = init();
  await wasmReady;
}

function parseWasmObject(raw: string, action: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error(`${action} returned invalid JSON`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${action} returned an unexpected result`);
  }
  const record = value as Record<string, unknown>;
  if (typeof record.error === "string") throw new Error(record.error);
  return record;
}

/// Merge a style preset over the current editing theme with the core rules
/// (leaf-wise objects, arrays replaced, look keys only) and validate against
/// the project's asset paths. Nothing is committed.
export async function mergeStylePreset(
  preset: StylePreset,
  baseTheme: Theme,
  assets: string[],
  previous: StylePreset | null = null,
): Promise<MergedStylePreview> {
  await ensureStyleWasm();
  const raw = merge_style(JSON.stringify(preset), JSON.stringify(baseTheme ?? null), assets, previous ? JSON.stringify(previous) : null);
  const result = parseWasmObject(raw, "style merge");
  if (typeof result.theme !== "object" || result.theme === null) {
    throw new Error("style merge did not return a theme");
  }
  return {
    theme: result.theme as Theme,
    issues: Array.isArray(result.issues) ? (result.issues as Issue[]) : [],
    kept: Array.isArray(result.kept) ? (result.kept as string[]) : [],
    replaced: Array.isArray(result.replaced) ? (result.replaced as string[]) : [],
  };
}

/** Elements of the look an artist changed, as `vn-core::style_versions` names them. */
export const STYLE_ELEMENTS = [
  "title_buttons",
  "version_label",
  "menu_buttons",
  "hints",
  "setting_values",
  "menu_background",
  "quick_bar",
  "answers",
  "page_arrows",
  "save_cards",
  "extras_tabs",
  "music_player",
  "credits_heading",
  "help_tabs",
  "help_keys",
  "settings_tabs",
  "speaker_name",
  "dialogue_box",
] as const;
export type StyleElement = (typeof STYLE_ELEMENTS)[number];

/** The built-in style a look comes from when it isn't that style as it is now. */
export interface StyleOrigin {
  id: string;
  /** The artist changed something the style sets. */
  edited: boolean;
  /** The look with the style's new version, when there is something to take. */
  update?: { theme: Theme; kept: StyleElement[] };
}

/** Null: a built-in style as it is now, or a look of no known style (#82baaisc). */
export async function styleOrigin(theme: Theme): Promise<StyleOrigin | null> {
  await ensureStyleWasm();
  const parsed = parseWasmObject(style_origin(JSON.stringify(theme)), "style origin");
  const origin = (parsed.origin as StyleOrigin | null | undefined) ?? null;
  // The game's words stay as they are stored, without the core's defaults.
  if (origin?.update) {
    if (theme.strings !== undefined) origin.update.theme.strings = theme.strings;
    else delete (origin.update.theme as Partial<Theme>).strings;
  }
  return origin;
}

/** Whether nothing of the look was changed: the one a new project starts with,
 * or the one a reset gives. The game's words and its size are not its look
 * (`style_patch` leaves them out). */
export async function wearsDefaultLook(theme: Theme | null): Promise<boolean> {
  if (!theme) return true;
  await ensureStyleWasm();
  const starter = (JSON.parse(starter_project("en", 1280, 720)) as { theme: Theme }).theme;
  const look = JSON.stringify(parseWasmObject(style_patch(JSON.stringify(theme)), "style patch"));
  return [DEFAULT_THEME, starter].some((plain) => look === JSON.stringify(parseWasmObject(style_patch(JSON.stringify(plain)), "style patch")));
}

/// Build a canonical-style preset from the current theme's non-default look
/// delta. `style_patch` omits content words, structural lists and version.
export async function buildStylePresetFromTheme(
  theme: Theme,
  meta: StyleMetadata,
  id?: string,
): Promise<StylePreset> {
  await ensureStyleWasm();
  const patch = parseWasmObject(style_patch(JSON.stringify(theme)), "style patch");
  const name = meta.name.trim();
  const description = meta.description.trim();
  const author = meta.author.trim();
  return {
    style_version: 1,
    theme_version: current_theme_version(),
    id: id ?? styleIdFromName(name),
    name,
    ...(description ? { description } : {}),
    ...(author ? { author } : {}),
    license: meta.license,
    theme: patch,
  };
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh",
  щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  і: "i", ї: "yi", є: "ye", ґ: "g",
};

function transliterate(text: string): string {
  return [...text.toLowerCase()]
    .map((char) => CYRILLIC_TO_LATIN[char] ?? char)
    .join("");
}

export function styleIdFromName(name: string): string {
  const slug = transliterate(name)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48)
    .replace(/_+$/g, "");
  return slug || "my_style";
}

/// Pick an id that does not collide with a bundled preset or an existing
/// "My styles" entry: appends `_2`, `_3`, ... to the base id when needed.
export function uniqueStyleId(baseId: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = baseId || "my_style";
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}

export function uniqueStylePresetId(preset: StylePreset, taken: Iterable<string>): StylePreset {
  const id = uniqueStyleId(preset.id, taken);
  return id === preset.id ? preset : { ...preset, id };
}

/// True when the style patch carries any optional placement field (the narrow
/// `placement_version: 1` export gate).
export function styleHasPlacement(preset: StylePreset): boolean {
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(visit);
    if (typeof value !== "object" || value === null) return false;
    return Object.entries(value as Record<string, unknown>).some(([key, child]) => {
      if ((key === "positioning" || key.endsWith("_positioning")) && child !== null && child !== undefined) {
        return true;
      }
      return visit(child);
    });
  };
  return visit(preset.theme);
}

export function styleMissingAssetsFromIssues(issues: Issue[]): string[] {
  return styleMissingAssets({ issues });
}

export function styleIssueMessages(issues: Issue[]): string[] {
  return issues.map((issue) => issueText(issue));
}

export function styleHasBlockingIssues(issues: Issue[]): boolean {
  return (
    styleMissingAssetsFromIssues(issues).length > 0 ||
    issues.some((issue) => issue.severity === "error")
  );
}

/// Bundled presets use the translated catalogue; user styles always show
/// their own file name/description, even if the name matches a preset.
export function presetDisplayName(preset: StylePreset, builtIn: boolean): string {
  const key = `visual.preset.${preset.id}`;
  return builtIn && hasMessageKey(key) ? t(key as Parameters<typeof t>[0]) : preset.name;
}

export function presetDisplayDescription(preset: StylePreset, builtIn: boolean): string {
  const key = `visual.preset.${preset.id}.desc`;
  if (builtIn && hasMessageKey(key)) return t(key as Parameters<typeof t>[0]);
  return preset.description ?? "";
}


/** The artist's own files: a style's `null` there leaves them (#cy9e4fyb),
 * so a theme with them still counts as wearing that style. Same list as
 * `vn-core::style::artist_file_fields` (checked by a core test). */
const ARTIST_FILES = new Set<string>(artistFiles);

function styleValueMatches(patch: unknown, value: unknown, path = ""): boolean {
  if (patch === null) return value === null || value === undefined || ARTIST_FILES.has(path);
  if (Array.isArray(patch)) {
    if (!Array.isArray(value) || value.length !== patch.length) return false;
    return patch.every((item, index) => styleValueMatches(item, value[index], `${path}[${index}]`));
  }
  if (typeof patch === "object") {
    // A block with nothing set is not written to the theme.
    const block = value ?? {};
    if (typeof block !== "object" || Array.isArray(block)) return false;
    return Object.entries(patch as Record<string, unknown>).every(([key, child]) =>
      styleValueMatches(child, (block as Record<string, unknown>)[key], path ? `${path}.${key}` : key),
    );
  }
  return Object.is(patch, value);
}

/** A preset is the active style when every leaf of its look patch matches the theme. */
export function presetMatchesTheme(preset: StylePreset, theme: Theme | null): boolean {
  if (!theme) return false;
  return styleValueMatches(withoutKeptWords(preset.theme, theme), theme);
}

/** Over the artist's own title picture the title and the line under it keep
 * their colours (vn-core `merge_style`), so they don't tell one style from another. */
function withoutKeptWords(look: StylePreset["theme"], theme: Theme): StylePreset["theme"] {
  const picture = (theme as { title?: { background?: string | null } }).title?.background;
  const { title } = look as { title?: Record<string, unknown> };
  if (!picture || !title) return look;
  const words = Object.fromEntries(
    ["title_text", "subtitle_text"]
      .filter((key) => title[key] && typeof title[key] === "object")
      .map((key) => {
        const { color: _, ...rest } = title[key] as Record<string, unknown>;
        return [key, rest];
      }),
  );
  return { ...look, title: { ...title, ...words } } as StylePreset["theme"];
}

export function activeStylePreset(theme: Theme | null, presets: StylePreset[]): StylePreset | null {
  return presets.find((preset) => presetMatchesTheme(preset, theme)) ?? null;
}

/** "Apply" is ready only for the selected style's merge, without a preview
 * error or blocking issues, and built on the theme the store holds now: after
 * an Undo the merge of the theme before it would undo the Undo (#n4dmst45). */
export function styleApplyReady(state: {
  selectedId: string | null;
  merged: { id: string; base: Theme | null } | null;
  previewError: boolean;
  blocked: boolean;
  storedTheme: Theme | null;
}): boolean {
  const { selectedId, merged, previewError, blocked, storedTheme } = state;
  return Boolean(selectedId && merged && merged.id === selectedId && !previewError && !blocked && merged.base === storedTheme);
}
