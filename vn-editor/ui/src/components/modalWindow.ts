import { useEffect, useRef, type RefObject } from "react";

/** What the editor's windows share: while one is open, no key reaches the
 * editor under it, Tab stays inside, Esc cancels, and the button that opened it
 * gets the focus back. Call it from a component that is mounted before the
 * shell, so that its listener is first in line. */
export function useModalWindow({
  open,
  panel,
  first,
  cancel,
}: {
  /** The window's identity while it is open; another value is another window. */
  open: unknown;
  panel: RefObject<HTMLElement | null>;
  /** Focused when the window opens. */
  first: RefObject<HTMLElement | null>;
  cancel: () => void;
}): void {
  const now = useRef({ open, cancel });
  now.current = { open, cancel };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!now.current.open) return;
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        now.current.cancel();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        event.preventDefault();
        return;
      }
      if (event.key !== "Tab") return;
      event.preventDefault();
      // The usual listener for this (inputModality) does not get the key.
      document.documentElement.classList.remove("pointer-input");
      const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = at < 0 ? 0 : (at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [panel]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    // What is inert already belongs to a window under this one ("Save?" can come
    // over "Add your own font"), which gives it back itself.
    const background = Array.from(document.querySelectorAll<HTMLElement>(".shell, .welcome, .add-font-modal"))
      .filter((element) => !element.contains(panel.current) && !element.hasAttribute("inert"));
    background.forEach((element) => element.setAttribute("inert", ""));
    first.current?.focus();
    return () => {
      background.forEach((element) => element.removeAttribute("inert"));
      if (previous?.isConnected) previous.focus();
    };
  }, [open, first, panel]);
}
