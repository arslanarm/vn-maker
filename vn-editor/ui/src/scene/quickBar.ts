import { itemGroupTitle } from "./helpRow";

export interface QuickButtonLike {
  action?: string;
  label?: string | null;
  show?: boolean;
}

type QuickTheme = {
  quick_bar?: {
    enabled?: boolean;
    mode?: string;
    buttons?: QuickButtonLike[];
  };
} | null | undefined;

/** The buttons the core player draws in the quick bar, in draw order. */
const DEFAULT_ACTIONS = [
  "backlog",
  "skip",
  "auto",
  "save",
  "load",
  "quicksave",
  "quickload",
  "settings",
] as const;

const DRAWN_ELSEWHERE = new Set(["show_hotspots", "hint"]);

/** All configured buttons (defaults when the theme has no explicit list). */
export function quickBarButtons(theme: QuickTheme): QuickButtonLike[] {
  const quick = theme?.quick_bar;
  if (!quick || !Array.isArray(quick.buttons)) {
    return DEFAULT_ACTIONS.map((action) => ({ action, label: null, show: true }));
  }
  return quick.buttons;
}

/** Buttons drawn in the preview: enabled, visible mode, show: true, and not
 * Show hotspots / Hint (those are drawn by the player elsewhere). */
export function drawnQuickButtons(theme: QuickTheme): QuickButtonLike[] {
  const quick = theme?.quick_bar;
  if (quick?.enabled === false) return [];
  if ((quick?.mode ?? "inline") === "hidden") return [];
  return quickBarButtons(theme).filter(
    (button) => button.show !== false && !DRAWN_ELSEWHERE.has(button.action ?? ""),
  );
}

/** Action of a `game.quick.button.<action>` owner. */
export function quickButtonAction(owner: string | null | undefined): string | null {
  return /^game\.quick\.button\.(.+)$/.exec(owner ?? "")?.[1] ?? null;
}

/** Concrete path of the selected button's field (raw array index for editing). */
export function quickButtonFocusPath(theme: QuickTheme, owner: string | null | undefined): string | null {
  const action = quickButtonAction(owner);
  if (!action) return null;
  const index = quickBarButtons(theme).findIndex((button) => button.action === action);
  return index >= 0 ? `quick_bar.buttons[${index}].label` : null;
}

/** "Button N of M" among the drawn buttons; a hidden/not-drawn button reads
 * "Hidden button" instead of a number. */
export function quickButtonGroupTitle(
  theme: QuickTheme,
  owner: string | null | undefined,
  ru: boolean,
): string | null {
  const action = quickButtonAction(owner);
  if (!action) return null;
  const drawn = drawnQuickButtons(theme);
  const index = drawn.findIndex((button) => button.action === action);
  if (index < 0) return ru ? "Скрытая кнопка" : "Hidden button";
  return itemGroupTitle("button", index, drawn.length, ru);
}

/** Whether the button is drawn in the preview (so it can have a frame/click). */
export function quickButtonDrawn(theme: QuickTheme, owner: string | null | undefined): boolean {
  const action = quickButtonAction(owner);
  return action != null && drawnQuickButtons(theme).some((button) => button.action === action);
}
