/** Whose Undo Ctrl+Z is while a text field has the focus. */
import { historyShortcutAction, isEditableTarget, type HistoryShortcutAction } from "./historyShortcuts";
import { useEditor } from "./store";
import { focusStage } from "./visual/regionFocus";

/** Fields marked `data-history="project"` take the project's history themselves
 * (one history for the stage and the panel, A-37). */
const OWN_HISTORY = '[data-history="project"]';

/** Until something is typed in a field, the browser has nothing to take back
 * there, so the keys are the project's. After that they are the field's. A
 * field that sends them to the project itself is left alone, or one press
 * would undo two steps. */
export function historyTarget(field: { editable: boolean; typed: boolean; own: boolean }): "project" | "field" {
  if (!field.editable) return "project";
  return field.own || field.typed ? "field" : "project";
}

let typedIn: EventTarget | null = null;

/** Remembers whether the focused field was typed in since it took the focus. */
export function watchFieldTyping(): () => void {
  const forget = () => { typedIn = null; };
  const typed = (event: Event) => { typedIn = event.target; };
  window.addEventListener("focusin", forget, true);
  window.addEventListener("focusout", forget, true);
  window.addEventListener("input", typed, true);
  return () => {
    forget();
    window.removeEventListener("focusin", forget, true);
    window.removeEventListener("focusout", forget, true);
    window.removeEventListener("input", typed, true);
  };
}

export function historyTargetOf(target: EventTarget | null): "project" | "field" {
  return historyTarget({
    editable: isEditableTarget(target),
    typed: target !== null && target === typedIn,
    own: target instanceof Element && target.closest(OWN_HISTORY) !== null,
  });
}

/** Undo or Redo from the keyboard. When the step took away the field that had
 * the focus (a new character's name), the stage gets it, not the empty page. */
export function runHistoryKey(action: HistoryShortcutAction, from: EventTarget | null) {
  const state = useEditor.getState();
  if (action === "undo") state.undo();
  else state.redo();
  if (!(from instanceof HTMLElement) || !isEditableTarget(from)) return;
  window.requestAnimationFrame(() => {
    const active = document.activeElement;
    if (from.isConnected || (active && active !== document.body)) return;
    const { tab, visualSelectedId } = useEditor.getState();
    if (tab === "scenes") focusStage(visualSelectedId);
  });
}

/** For a field marked `data-history="project"`: its Ctrl+Z and Ctrl+Y. */
export function projectHistoryKeys(event: KeyboardEvent): boolean {
  const action = historyShortcutAction(event);
  if (!action) return false;
  event.preventDefault();
  runHistoryKey(action, event.target);
  return true;
}
