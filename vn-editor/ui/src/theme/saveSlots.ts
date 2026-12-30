import type { Theme } from "../api/types";
import { saveSlotsForEditing } from "./designMapping";

/** The setting the note about pages belongs to. */
export const SLOT_LAYOUT_PATH = "save_slots.layout";

/** What a save list shows of the slot settings (vn-core's popover for a list). */
export const LIST_SLOT_PATHS: readonly string[] = [SLOT_LAYOUT_PATH, "save_slots.thumbnail"];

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
