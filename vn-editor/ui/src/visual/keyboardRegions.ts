/** Keyboard paths between the parts of the editor window: the stage, the strip
 * under it, the panel beside it and the top bar. Pure decisions; the shell and
 * the stage only find and focus the elements. */

export type Region = "stage" | "strip" | "panel" | "top";

/** F6 goes forward through these, Shift+F6 back. */
export const REGION_ORDER: readonly Region[] = ["stage", "strip", "panel", "top"];

/** The region F6 (or Shift+F6) moves to, skipping ones not on the screen. */
export function nextRegion(current: Region | null, present: readonly Region[], back: boolean): Region | null {
  const order = REGION_ORDER.filter((region) => present.includes(region));
  if (order.length === 0) return null;
  const at = current === null ? -1 : order.indexOf(current);
  if (at < 0) return back ? order[order.length - 1] : order[0];
  return order[(at + (back ? -1 : 1) + order.length) % order.length];
}

/** Tab on the stage walks its things; after the last one it goes to the
 * panel with that thing's settings. Shift+Tab on the first one wraps. */
export function stageTab(ids: readonly string[], current: string | null, back: boolean): { item: string } | "panel" | null {
  if (ids.length === 0) return back ? null : "panel";
  const at = current === null ? -1 : ids.indexOf(current);
  if (!back && at === ids.length - 1) return "panel";
  if (at < 0) return { item: back ? ids[ids.length - 1] : ids[0] };
  return { item: ids[(at + (back ? -1 : 1) + ids.length) % ids.length] };
}

/** What Esc does when nothing closer (a menu, a drag, typing) took it.
 * On the stage the stage itself clears the selection. In the panel the
 * selection stays: Esc goes back to the selected thing on the stage. In the
 * strip it clears the selection, as on the stage. */
export function escapeIn(region: Region | null, hasSelection: boolean): "clear" | "back-to-stage" | "none" {
  if (!hasSelection) return "none";
  if (region === "panel") return "back-to-stage";
  if (region === "strip") return "clear";
  return "none";
}

/** Shift+Tab from the panel's first control goes back to the stage. */
export function panelShiftTabBack(isFirstControl: boolean, hasSelection: boolean): boolean {
  return isFirstControl && hasSelection;
}
