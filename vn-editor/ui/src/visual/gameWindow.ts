import { create } from "zustand";
import type { Theme } from "../api/types";
import { GAME_WINDOW, type FrameSize } from "./gameFrame";

/** The windows Screens can show the game in: the one it opens with, and full
 * screen on the most common monitor. */
export const GAME_WINDOWS = {
  "1280": GAME_WINDOW,
  "1920": { width: 1920, height: 1080 },
} as const satisfies Record<string, FrameSize>;
export type GameWindowId = keyof typeof GAME_WINDOWS;

/** Only how the editor shows Screens: never in the project or in Undo, and kept
 * until the editor closes. */
export const useGameWindow = create<{ size: GameWindowId }>(() => ({ size: "1280" }));

/** With `stretch` and `fit` both windows show the same picture: no choice. */
export function gameWindowMatters(theme: Theme | null | undefined): boolean {
  return ((theme?.screen as { scaling?: string } | null | undefined)?.scaling ?? "native") === "native";
}
