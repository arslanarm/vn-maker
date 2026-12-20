import { en, ru as ruMessages } from "../i18n";

/** Where a setting acts in the game: the place the inspector's scope band names. */
export type SettingScope =
  | "game"
  | "title"
  | "credits"
  | "extras"
  | "help"
  | "save_load"
  | "settings"
  | "splash"
  | "all";

/** `root` followed by the end, a `.` or a `[` (list paths such as `help[].title`). */
const under = (roots: string) => new RegExp(`^(${roots})([.[]|$)`);

// First match wins, so the Credits page comes before the rest of Extras.
// Theme paths, inspector owners and `screens.json` paths (`credits[]…`,
// `jukebox.tracks[]…`, `achievements[]…`, `extras_order`) share the table.
const RULES: readonly [RegExp, SettingScope][] = [
  // Toasts also show on the menu screens (saved, loaded…).
  [under("game\\.toast|toasts"), "all"],
  [under("game|dialogue|quick_bar|choices|captions|inserts|hotspots|transitions|strings\\.quick"), "game"],
  [under("title"), "title"],
  [under("extras\\.credits|credits|strings\\.headings\\.asset_credits|strings\\.headings\\.other_licences"), "credits"],
  [under("extras|jukebox|achievements|extras_order"), "extras"],
  [under("help"), "help"],
  [under("save|save_slots"), "save_load"],
  [under("options"), "settings"],
  [under("splash"), "splash"],
  // The shared menu look is used by every menu screen.
  [under("menus|fonts|screen|strings"), "all"],
];

/**
 * The scope of an inspector owner (a visual element id such as
 * `extras.credits` or `game.dialogue.box`) or of a theme/screens path. Null
 * when no rule knows it; callers show "all screens" then, and the catalog
 * test keeps every known owner and path covered by a rule.
 */
export function settingScope(id: string): SettingScope | null {
  for (const [pattern, scope] of RULES) {
    if (pattern.test(id)) return scope;
  }
  return null;
}

type Messages = Record<keyof typeof en, string>;
type Screen = "title" | "settings" | "save" | "load" | "extras" | "help" | "splash" | "game";

/** The name the screen strip under the preview gives a screen (`preview.screen.*`). */
const screen = (messages: Messages, id: Screen) => messages[`preview.screen.${id}`];

/**
 * The words of the scope band above an inspector, built from the screen strip's
 * own names so the band and the strip cannot drift apart. Unknown owners read
 * "On all screens".
 */
export function settingScopeLabel(id: string, ru: boolean): string {
  const m: Messages = ru ? ruMessages : en;
  const one = (name: Screen) => (ru ? `На экране «${screen(m, name)}»` : `On the ${screen(m, name)} screen`);
  switch (settingScope(id) ?? "all") {
    case "game":
      return ru ? `${screen(m, "game")}, в каждой сцене` : `${screen(m, "game")}, every scene`;
    case "title":
      return one("title");
    case "credits":
      return ru
        ? `На экране «${screen(m, "extras")}» › «${m["screens.extra.credits"]}»`
        : `On ${screen(m, "extras")} › ${m["screens.extra.credits"]}`;
    case "extras":
      return one("extras");
    case "help":
      return one("help");
    case "save_load":
      return ru
        ? `На экранах «${screen(m, "save")}» и «${screen(m, "load")}»`
        : `On the ${screen(m, "save")} and ${screen(m, "load")} screens`;
    case "settings":
      return one("settings");
    case "splash":
      return one("splash");
    case "all":
      return ru ? "На всех экранах" : "On all screens";
  }
}
