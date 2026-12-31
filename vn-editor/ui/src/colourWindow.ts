/** The system's colour window: every swatch clicked in it is an edit of the
 * project at once, and Cancel (or Esc) is one more, back to the first colour.
 * Here all of it is one Undo step, and none when the first colour is back. */
import { useEditor } from "./store";

const isColour = (target: EventTarget | null): target is HTMLInputElement =>
  target instanceof HTMLInputElement && target.type === "color";

/** One for the whole editor: colour inputs need nothing of their own. */
export function watchColourWindows(): () => void {
  let open: { input: HTMLInputElement; first: string } | null = null;
  const close = () => {
    if (!open) return;
    open = null;
    useEditor.getState().endTrial();
  };
  const onClick = (event: Event) => {
    if (!isColour(event.target) || event.target.disabled) return;
    close();
    open = { input: event.target, first: event.target.value };
    useEditor.getState().beginTrial();
  };
  // After React has written the colour to the project.
  const onInput = (event: Event) => {
    if (open && event.target === open.input && open.input.value === open.first) useEditor.getState().cancelTrial();
  };
  // The window keeps the page from getting any input: a press or a key means
  // it is gone. A window of its own (Linux) also gives the focus back.
  window.addEventListener("click", onClick, true);
  window.addEventListener("input", onInput);
  window.addEventListener("change", onInput);
  window.addEventListener("pointerdown", close, true);
  window.addEventListener("keydown", close, true);
  window.addEventListener("focus", close);
  return () => {
    close();
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("input", onInput);
    window.removeEventListener("change", onInput);
    window.removeEventListener("pointerdown", close, true);
    window.removeEventListener("keydown", close, true);
    window.removeEventListener("focus", close);
  };
}
