/** The help row the inspector edits: a view-state selection, never project
 * data (#vjzk27xc). Row and section indices are clamped/fallback-safe so a
 * deleted row, a deleted section or an old selection never points past the
 * list. Pure. */

export interface HelpRowSelection {
  section: number;
  row: number;
}

type ScreensLike = { help?: Array<{ rows?: unknown[] }> } | null | undefined;

/** Preview help section: the requested one when it exists, otherwise 0. */
export function helpSectionIndex(sectionCount: number, requested: number | null | undefined): number {
  if (!Number.isFinite(sectionCount) || sectionCount <= 0) return 0;
  const value = requested != null && Number.isFinite(requested) ? Math.floor(requested) : 0;
  return value >= 0 && value < sectionCount ? value : 0;
}

/** Row index in a section: a missing or out-of-range index (a deleted row)
 * falls back to the first row; no rows means no row to edit. */
export function helpRowIndex(rowCount: number, requested: number | null | undefined): number | null {
  if (!Number.isFinite(rowCount) || rowCount <= 0) return null;
  const value = requested != null && Number.isFinite(requested) ? Math.floor(requested) : 0;
  return value >= 0 && value < rowCount ? value : 0;
}

/** `help[1].rows[3]...` → section 1, row 3; null when the path names no row. */
export function helpRowFromPath(path: string | null | undefined): HelpRowSelection | null {
  const match = /^help\[(\d+)\]\.rows\[(\d+)\](?:\.|$)/.exec(path ?? "");
  return match ? { section: Number(match[1]), row: Number(match[2]) } : null;
}

/** The help section named by a `help[1]...` path, when there is one. */
export function helpTabFromPath(path: string | null | undefined): number | null {
  const match = /^help\[(\d+)\](?:\.|$)/.exec(path ?? "");
  return match ? Number(match[1]) : null;
}

/** The row under a normalized point, from the player's row rectangles. */
export function helpRowAtPoint(
  rects: ReadonlyArray<{ x: number; y: number; w: number; h: number }>,
  point: { x: number; y: number },
): number | null {
  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index];
    if (point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h) {
      return index;
    }
  }
  return null;
}

/** Section the preview should show for a selected help row. */
export function helpPreviewSection(screens: ScreensLike, selection: HelpRowSelection | null): number {
  return helpSectionIndex(screens?.help?.length ?? 0, selection?.section ?? 0);
}

/** The concrete focus path the inspector uses for the selected help row;
 * null when that section has no rows (its group is then hidden). */
export function helpRowFocusPath(screens: ScreensLike, selection: HelpRowSelection | null): string | null {
  const sections = screens?.help ?? [];
  if (sections.length === 0) return null;
  const section = helpSectionIndex(sections.length, selection?.section ?? 0);
  const row = helpRowIndex(sections[section]?.rows?.length ?? 0, selection?.row ?? 0);
  return row == null ? null : `help[${section}].rows[${row}].keys`;
}

/** Group heading for the row being edited. */
export function helpRowGroupTitle(row: number, total: number, ru: boolean): string {
  const n = Number.isFinite(row) ? Math.floor(row) + 1 : 1;
  const m = Number.isFinite(total) ? Math.floor(total) : 0;
  return ru ? `Строка ${n} из ${m}` : `Row ${n} of ${m}`;
}

/** Group heading for the help tab being edited. */
export function helpTabGroupTitle(tab: number, total: number, ru: boolean): string {
  const n = Number.isFinite(tab) ? Math.floor(tab) + 1 : 1;
  const m = Number.isFinite(total) ? Math.floor(total) : 0;
  return ru ? `Страница ${n} из ${m}` : `Page ${n} of ${m}`;
}

/** Generic list-item helpers shared by the credits and splash entries. */
export const itemIndex = helpRowIndex;
export const itemAtPoint = helpRowAtPoint;

export interface CreditsSelection {
  part: number;
  entry: number;
}

type CreditsScreens = { credits?: Array<{ id?: string; title?: string; sections?: unknown[] }> } | null | undefined;
type SplashScreens = { splash?: Array<{ id?: string; title?: string; text?: string }> } | null | undefined;

/** `credits[1].sections[2]...` or `credits[1]...` → part/entry (entry null when absent). */
export function creditsFromPath(path: string | null | undefined): { part: number; entry: number | null } | null {
  const match = /^credits\[(\d+)\](?:\.sections\[(\d+)\])?(?:\.|$)/.exec(path ?? "");
  if (!match) return null;
  return { part: Number(match[1]), entry: match[2] === undefined ? null : Number(match[2]) };
}

export function creditsEntryCount(screens: CreditsScreens, part: number): number {
  const list = screens?.credits ?? [];
  const index = helpSectionIndex(list.length, part);
  return list[index]?.sections?.length ?? 0;
}

/** The concrete path the credits inspector edits: a block if it has one, otherwise the part title. */
export function creditsFocusPath(screens: CreditsScreens, selection: CreditsSelection | null): string | null {
  const list = screens?.credits ?? [];
  if (list.length === 0) return null;
  const part = helpSectionIndex(list.length, selection?.part ?? 0);
  const count = list[part]?.sections?.length ?? 0;
  const entry = helpRowIndex(count, selection?.entry ?? 0);
  return entry == null ? `credits[${part}].title` : `credits[${part}].sections[${entry}].heading`;
}

/** Which part a credits owner (`extras.credits.<id>`) points at. */
export function creditsPartOfOwner(screens: CreditsScreens, owner: string | null | undefined): number | null {
  const match = /^extras\.credits\.(.+)$/.exec(owner ?? "");
  if (!match) return null;
  const list = screens?.credits ?? [];
  const index = list.findIndex((item) => item.id === match[1]);
  return index >= 0 ? index : null;
}

export function splashFromPath(path: string | null | undefined): number | null {
  const match = /^splash\[(\d+)\](?:\.|$)/.exec(path ?? "");
  return match ? Number(match[1]) : null;
}

/** Splash entry index (clamped/fallback 0) and the concrete path its inspector edits. */
export function splashEntryIndex(screens: SplashScreens, requested: number | null | undefined): number {
  return helpRowIndex(screens?.splash?.length ?? 0, requested ?? 0) ?? 0;
}

export function splashFocusPath(screens: SplashScreens, entry: number): string | null {
  const list = screens?.splash ?? [];
  if (list.length === 0) return null;
  return `splash[${splashEntryIndex(screens, entry)}].text`;
}

/** Which splash entry a `splash.text.<id>` owner points at. */
export function splashEntryOfOwner(screens: SplashScreens, owner: string | null | undefined): number | null {
  const match = /^splash\.text\.(.+)$/.exec(owner ?? "");
  if (!match) return null;
  const index = (screens?.splash ?? []).findIndex((item) => item.id === match[1]);
  return index >= 0 ? index : null;
}

export type ItemKind = "part" | "entry" | "track" | "achievement" | "button" | "tab";

const ITEM_WORDS: Record<ItemKind, { en: string; ru: string }> = {
  part: { en: "Part", ru: "Часть" },
  entry: { en: "Entry", ru: "Запись" },
  track: { en: "Track", ru: "Трек" },
  achievement: { en: "Achievement", ru: "Достижение" },
  button: { en: "Button", ru: "Кнопка" },
  tab: { en: "Tab", ru: "Вкладка" },
};

export function itemGroupTitle(kind: ItemKind, item: number, total: number, ru: boolean): string {
  const n = Number.isFinite(item) ? Math.floor(item) + 1 : 1;
  const m = Number.isFinite(total) ? Math.floor(total) : 0;
  return `${ru ? ITEM_WORDS[kind].ru : ITEM_WORDS[kind].en} ${n} ${ru ? "из" : "of"} ${m}`;
}
