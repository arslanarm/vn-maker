import { optionsTabKeyWord } from "../scene/optionsTabs";
import { defaultAt } from "./defaults";

type ThemeLike = Record<string, any> | null | undefined;

const word = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** The theme's word, else the built-in default theme's word. */
function themeWord(theme: ThemeLike, path: string[]): string | null {
  let value: any = theme;
  for (const key of path) value = value?.[key];
  return word(value) ?? word(defaultAt(path.join(".")));
}

/**
 * The word the player draws for a word field left empty, as a grey
 * placeholder (#fqrtuzj5). From where the player takes it: a title button
 * without a label shows `strings.menu.<action>`, a quick-menu button
 * `strings.quick.<action>`, a settings tab with a built-in key the word of
 * that key (#6usxsx45's `optionsTabKeyWord`), the Help «Назад» button the
 * built-in `strings.menu.back`. Null for any other field.
 */
export function defaultWordFor(theme: ThemeLike, path: string | null | undefined): string | null {
  if (!path) return null;
  const button = /^(title|quick_bar)\.buttons\[(\d+)\]\.label$/.exec(path);
  if (button) {
    // A theme without its own list draws the default buttons.
    const buttons = theme?.[button[1]]?.buttons ?? defaultAt(`${button[1]}.buttons`);
    const action = word(buttons?.[Number(button[2])]?.action);
    if (!action) return null;
    return themeWord(theme, ["strings", button[1] === "title" ? "menu" : "quick", action]);
  }
  const tab = /^options\.tabs\.items\[(\d+)\]\.label_key$/.exec(path);
  if (tab) return optionsTabKeyWord(theme, theme?.options?.tabs?.items?.[Number(tab[1])]?.label_key);
  if (path === "strings.menu.back") return word(defaultAt(path));
  return null;
}
