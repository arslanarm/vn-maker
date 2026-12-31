import { physicalLetter } from "./visual/formatKeys";

export type HistoryShortcutAction = "undo" | "redo";

/** Map a keyboard event to the editor's global undo/redo action. */
export function historyShortcutAction(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"> & {
    code?: string;
    isComposing?: boolean;
  },
): HistoryShortcutAction | null {
  if (event.isComposing) return null;
  if (event.altKey || !(event.ctrlKey || event.metaKey)) return null;
  const key = physicalLetter(event);
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return null;
}

/** Ctrl/Cmd+A outside a text field would select every word of the editor's own
 * windows and buttons: there is nothing there to copy. */
export function selectsWholeEditor(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target"> & { code?: string },
): boolean {
  if (event.altKey || !(event.ctrlKey || event.metaKey)) return false;
  return physicalLetter(event) === "a" && !isEditableTarget(event.target);
}

const TEXT_ENTRY_INPUT_TYPES = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
]);

function isTextEntryInput(input: HTMLInputElement): boolean {
  // Missing type defaults to text. Non-text inputs (colour, checkbox, range,
  // file, radio, ...) never own a native text undo stack, so the editor's
  // global Ctrl/Cmd+Z must still work while one of them has focus.
  return TEXT_ENTRY_INPUT_TYPES.has((input.type || "text").toLowerCase());
}

/** Focus in a native text-entry control: leave Ctrl/Cmd+Z to the field itself. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  if (target instanceof HTMLInputElement) return isTextEntryInput(target);
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLElement && target.closest("[contenteditable='true'], [contenteditable='']")) return true;
  return Boolean(target.closest("textarea, input[type='text'], input[type='search'], input[type='email'], input[type='url'], input[type='tel'], input[type='password'], input[type='number'], input:not([type])"));
}
