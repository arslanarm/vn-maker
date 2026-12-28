import type { ThemeGroupId } from "../theme/groups";

export type PreviewScreenId = "title" | "settings" | "save" | "load" | "extras" | "help" | "splash" | "game" | "pause" | "backlog";
export type PreviewGameState = "normal" | "choice" | "end" | "no_quicksave" | "empty_backlog" | "nothing_to_skip" | "toast";

export const PREVIEW_SCREENS: PreviewScreenId[] = ["title", "settings", "save", "load", "extras", "help", "splash", "game", "pause", "backlog"];
export const PREVIEW_GAME_STATES: PreviewGameState[] = ["normal", "choice", "end", "no_quicksave", "empty_backlog", "nothing_to_skip", "toast"];
// All six in-game preview states are implemented by the player runtime.
export const SUPPORTED_GAME_STATES: PreviewGameState[] = PREVIEW_GAME_STATES;

/**
 * Screen a user-opened Design section should preview, or null when the group
 * has no unambiguous screen. Never falls back to Title: only explicit user
 * section actions may change the preview screen, not remounting details.
 */
export function screenForGroup(group: ThemeGroupId): PreviewScreenId | null {
  switch (group) {
    case "title":
      return "title";
    case "menus":
    case "controls":
      return "settings";
    case "saves":
      return "save";
    case "quick_bar":
    case "dialogue":
      return "game";
    default:
      return null;
  }
}

/** The Extras preview opens its Credits tab while a part of the credits is selected. */
export function showsCreditsTab(screen: PreviewScreenId, selectedId: string | null): boolean {
  return screen === "extras" && /^extras\.credits(\.|$)/.test(selectedId ?? "");
}

/** The Extras preview opens its Achievements tab while an achievement is selected. */
export function showsAchievementsTab(screen: PreviewScreenId, selectedId: string | null): boolean {
  return screen === "extras" && /^extras\.achievement\./.test(selectedId ?? "");
}

export function previewQuery(
  screen: PreviewScreenId,
  state: PreviewGameState,
  creditsTab = false,
  helpTab = 0,
  splashEntry = 0,
  creditsEntry: { part: number; entry: number } | null = null,
  achievementsTab = false,
  optionsTab = 0,
): string {
  if (screen === "extras" && creditsTab) {
    return `screen=extras&tab=credits${creditsEntry ? `&credits_entry=${creditsEntry.part}:${creditsEntry.entry}` : ""}`;
  }
  if (screen === "extras" && achievementsTab) return "screen=extras&tab=achievements";
  if (screen === "help" && helpTab > 0) return `screen=help&help_tab=${helpTab}`;
  if (screen === "settings" && optionsTab > 0) return `screen=settings&options_tab=${Math.floor(optionsTab)}`;
  if (screen === "splash" && splashEntry > 0) return `screen=splash&splash_entry=${splashEntry}`;
  return screen === "game" ? `screen=game&state=${state}` : `screen=${screen}`;
}

export interface PreviewDebouncer<T> {
  schedule(value: T): void;
  cancel(): void;
}

export function debouncePreview<T>(delay: number, run: (value: T) => void): PreviewDebouncer<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    schedule(value) {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        run(value);
      }, delay);
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}

/** What a loaded Screens preview player was built for. An edit of any of it
 * (the project and its own theme included) loads a new player; a style tried
 * on is not part of it and is swapped in place (#5viqyvy3). */
export function screenPreviewBase(parts: {
  screen: string;
  gameState: string;
  creditsTab: boolean;
  achievementsTab?: boolean;
  helpTab?: number;
  splashEntry?: number;
  creditsEntry?: { part: number; entry: number } | null;
  optionsTab?: number;
  projectJson: string;
  /** The project's theme, not the style being tried on. */
  themeJson: string;
  screensJson: string;
  assetSignature: string;
  startScene: string;
}): string {
  return JSON.stringify([
    parts.screen,
    parts.gameState,
    parts.creditsTab,
    parts.achievementsTab ?? false,
    parts.helpTab ?? 0,
    parts.splashEntry ?? 0,
    parts.creditsEntry ? `${parts.creditsEntry.part}:${parts.creditsEntry.entry}` : "",
    parts.projectJson,
    parts.themeJson,
    parts.screensJson,
    parts.assetSignature,
    parts.startScene,
    parts.optionsTab ?? 0,
  ]);
}

/** How the Screens preview shows a new look: `swap` sends it to the player
 * already loaded for the same base; anything else loads a new player. */
export function screenPreviewPlan(options: {
  loadedBase: string | null;
  base: string;
  canSwap: boolean;
}): "swap" | "reload" {
  return options.loadedBase !== null && options.loadedBase === options.base && options.canSwap ? "swap" : "reload";
}

/** Whether a player is given a look in place, by the abilities it announced. A
 * player without `swap_keeps_stage` starts the story anew for it: the screens
 * that show the story would lose it (#k5szhpks), so for them a page built with
 * the look is loaded. */
export function takesLookInPlace(screen: PreviewScreenId, abilities: { swap_project?: boolean; swap_keeps_stage?: number }): boolean {
  if (!abilities.swap_project) return false;
  return Number(abilities.swap_keeps_stage ?? 0) >= 1 || !SHOWS_STORY.includes(screen);
}

const SHOWS_STORY: readonly PreviewScreenId[] = ["game", "pause", "backlog"];

/** What the Screens preview does with the look it should show on a ready
 * player. `built` is the look the player was loaded with, `handed` the one
 * last given to it ("" none yet), `refused` the last look a swap was refused
 * for. A player loaded with a look it cannot swap, or refused, is not given
 * it again: one reload at most, never a loop. */
export function screenSwapStep(options: {
  content: string;
  handed: string;
  built: string;
  known: boolean;
  supported: boolean;
  refused: string | null;
}): "none" | "wait" | "skip" | "swap" | "reload" {
  const { content, handed, built, known, supported, refused } = options;
  if (content === handed) return "none";
  if (!known) return "wait";
  if (content === built && (!supported || content === refused)) return "skip";
  if (!supported) return "reload";
  return "swap";
}
