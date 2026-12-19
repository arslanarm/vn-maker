// Edits built from the store's value when the key or click comes (#dgpepc7a,
// #ywu3cd6a). Undo writes the store at once, but a panel draws the undone
// theme or screens only on its next render: an edit in between built on the
// drawn document would silently undo the Undo. Every theme or screens edit
// from a form (list blocks, setting fields, "Reset") goes through here.
import type { Screens } from "../gen/Screens";
import { emptyScreens } from "../project/screens";
import type { Theme } from "./defaults";
import { themeForEditing } from "./defaults";

/** The theme an edit changes. `stored` is the store's theme now (`undefined`
 * without a project); panels draw `themeForEditing` of it. */
export function themeNow(stored: Theme | null | undefined, drawn: Theme): Theme {
  return stored === undefined ? drawn : themeForEditing(stored);
}

/** The screens document an edit changes. Panels draw `stored ?? emptyScreens()`. */
export function screensNow(stored: Screens | null | undefined, drawn: Screens): Screens {
  return stored === undefined ? drawn : (stored ?? emptyScreens());
}

/** One edit helper: `change` gets the document as it is now and returns the
 * next one (or null for nothing to do), which goes to `apply`. */
export function editorNow<T>(
  now: () => T,
  apply: (next: T) => void,
): (change: (now: T) => T | null) => T | null {
  return (change) => {
    const next = change(now());
    if (next) apply(next);
    return next;
  };
}

export function themeEditor(
  stored: () => Theme | null | undefined,
  drawn: Theme,
  onTheme: (next: Theme) => void,
): (change: (now: Theme) => Theme | null) => Theme | null {
  return editorNow(() => themeNow(stored(), drawn), onTheme);
}

export function screensEditor(
  stored: () => Screens | null | undefined,
  drawn: Screens,
  onScreens: (next: Screens) => void,
): (change: (now: Screens) => Screens | null) => Screens | null {
  return editorNow(() => screensNow(stored(), drawn), onScreens);
}
