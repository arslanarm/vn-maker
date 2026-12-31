import type { Theme } from "../api/types";
import { saveSlotsForEditing } from "./designMapping";
import type { InspectorRow } from "./inspector";
import { settingFor } from "./settingsCatalog";

/** The setting the note about pages belongs to. */
export const SLOT_LAYOUT_PATH = "save_slots.layout";

/** Where an empty slot's label stands. Only a list uses it. */
export const EMPTY_ALIGN_PATH = "save_slots.empty_align";

/** The button under the slots, of a list and of cards alike. */
export const BACK_BUTTON_PATH = "save_slots.back_button";

/** What a save list shows of the slot settings (vn-core's popover for a list). */
export const LIST_SLOT_PATHS: readonly string[] = [SLOT_LAYOUT_PATH, "save_slots.thumbnail", EMPTY_ALIGN_PATH, BACK_BUTTON_PATH];

/** `save.slots` or one of its slots. */
export function isSlotOwner(owner: string | null | undefined): boolean {
  return owner === "save.slots" || /^save\.slot\./.test(owner ?? "");
}

/** Pages always show cards, whatever `save_slots.layout` says. */
export function slotsHavePages(theme: Theme): boolean {
  return saveSlotsForEditing(theme).pages?.enabled === true;
}

/** vn-core's `SaveSlots::shows_list`: the slots are rows the game places. */
export function slotsShowList(theme: Theme): boolean {
  const slots = saveSlotsForEditing(theme) as { layout?: string };
  return !slotsHavePages(theme) && slots.layout === "list";
}

/** The panel's rows for a save list: the label of an empty slot stands under
 * the choice of list or cards. The panel of cards does not have it. */
export function withListRows(rows: InspectorRow[]): InspectorRow[] {
  const align = settingFor(EMPTY_ALIGN_PATH);
  if (!align || rows.some((row) => row.key === EMPTY_ALIGN_PATH)) return rows;
  const at = rows.findIndex((row) => row.key === SLOT_LAYOUT_PATH) + 1;
  return [...rows.slice(0, at), { key: EMPTY_ALIGN_PATH, settings: [align] }, ...rows.slice(at)];
}
