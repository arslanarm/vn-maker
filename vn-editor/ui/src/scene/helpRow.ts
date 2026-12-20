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
