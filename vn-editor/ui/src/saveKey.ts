/** Ctrl+S from any field: what is typed goes into the project first, and the
 * field keeps the focus, the caret and the selection. */
import { commitTyped } from "./commitOnSave";
import { saveDisabled } from "./save";
import { useEditor } from "./store";
import { typeAhead } from "./visual/typeAhead";

const FIELDS = "input, textarea";
type Field = HTMLInputElement | HTMLTextAreaElement;

/** Renaming a thing builds its row again, with a new field in the same place:
 * the focus goes on there. */
function keepFocus(): () => void {
  const field = document.activeElement;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return () => undefined;
  const place = Array.from(document.querySelectorAll<Field>(FIELDS)).indexOf(field);
  const { selectionStart, selectionEnd } = field;
  return () => window.requestAnimationFrame(() => {
    if (field.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
    const next = document.querySelectorAll<Field>(FIELDS)[place];
    if (!next || next.type !== field.type) return;
    next.focus({ preventScroll: true });
    if (selectionStart !== null) next.setSelectionRange(selectionStart, selectionEnd);
  });
}

const nextFrame = () => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

/** Save from the keyboard. */
export async function saveFromKeyboard(): Promise<void> {
  // Letters typed while the next line opens on the stage are not in the
  // project yet: they go in as soon as its field is there.
  while (typeAhead.holding) await nextFrame();
  // Under an open question nothing is saved: nothing is written either.
  const { recoveryPrompt, editingBlocked } = useEditor.getState();
  if (recoveryPrompt !== null || editingBlocked) return;
  const restoreFocus = keepFocus();
  commitTyped();
  restoreFocus();
  const state = useEditor.getState();
  if (!saveDisabled(state.saving, state.dirty)) await state.save();
}
