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
  | "menus"
  | "all";

/** `root` followed by the end, a `.` or a `[` (list paths such as `help[].title`). */
const under = (roots: string) => new RegExp(`^(${roots})([.[]|$)`);

// First match wins, so the Credits page comes before the rest of Extras.
// Theme paths, inspector owners and `screens.json` paths (`credits[]…`,
// `jukebox.tracks[]…`, `achievements[]…`, `extras_order`) share the table.
const RULES: readonly [RegExp, SettingScope][] = [
  [under("game|dialogue|quick_bar|choices|captions|inserts|hotspots|toasts|transitions|strings\\.quick"), "game"],
  [under("title"), "title"],
  [under("extras\\.credits|credits|strings\\.headings\\.asset_credits|strings\\.headings\\.other_licences"), "credits"],
  [under("extras|jukebox|achievements|extras_order"), "extras"],
  [under("help"), "help"],
  [under("save|save_slots"), "save_load"],
  [under("options"), "settings"],
  [under("splash"), "splash"],
  [under("menus"), "menus"],
  [under("fonts|screen|strings"), "all"],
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

const LABELS: Record<SettingScope, [string, string]> = {
  game: ["Changes every scene", "Каждая сцена игры"],
  title: ["Title screen", "Титульный экран"],
  credits: ["Credits screen", "Экран «Титры»"],
  extras: ["Extras screen", "Экран «Дополнительно»"],
  help: ["Help screen", "Экран «Помощь»"],
  save_load: ["Save and Load screens", "Экраны «Сохранение» и «Загрузка»"],
  settings: ["Settings screen", "Экран «Настройки»"],
  splash: ["Splash screen", "Заставка"],
  menus: ["All menu screens", "Все экраны меню"],
  all: ["All screens", "Все экраны"],
};

/** The words of the scope band above an inspector. */
export function settingScopeLabel(id: string, ru: boolean): string {
  const [en, russian] = LABELS[settingScope(id) ?? "all"];
  return ru ? russian : en;
}
