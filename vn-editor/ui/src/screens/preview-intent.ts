import type { ThemeGroupId } from "../theme/groups";

export type PreviewScreenId = "title" | "settings" | "save" | "load" | "extras" | "help" | "splash" | "game";
export type PreviewGameState = "normal" | "choice" | "end" | "no_quicksave" | "empty_backlog" | "nothing_to_skip";

export const PREVIEW_SCREENS: PreviewScreenId[] = ["title", "settings", "save", "load", "extras", "help", "splash", "game"];
export const PREVIEW_GAME_STATES: PreviewGameState[] = ["normal", "choice", "end", "no_quicksave", "empty_backlog", "nothing_to_skip"];
// Runtime preview currently reaches normal and no_quicksave; the other states
// are still accepted by the player query parser but fall back to normal.
export const SUPPORTED_GAME_STATES: PreviewGameState[] = ["normal", "no_quicksave"];

export function screenForGroup(group: ThemeGroupId): PreviewScreenId {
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
      return "title";
  }
}

export function previewQuery(screen: PreviewScreenId, state: PreviewGameState): string {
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
