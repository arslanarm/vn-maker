/** What the preview leaves out when the player templates are older than the
 * editor. The project and its theme never change: only what the player gets. */

import initWasm, { theme_for_player } from "../wasm/vn_core_wasm.js";
import type { PreviewInfo } from "../api/types";
import { useStage } from "./stageSession";

/** Gates of `template.json` the player is behind on, with the version it has. */
export type GatesBehind = Record<string, number>;

export interface PlayerTheme {
  /** What is sent to the player. */
  theme: string;
  /** Gates of the settings the preview doesn't show, in the order to name them. */
  left_out: string[];
}

const NOTHING: string[] = [];
let last: { from: string; behind: GatesBehind; result: PlayerTheme } | null = null;

/** The theme without the fields the player can't read (vn-core `theme_gates`).
 * With current templates it is the same text, and nothing is looked at. */
export function themeForPlayer(themeJson: string, behind: GatesBehind): PlayerTheme {
  if (Object.keys(behind).length === 0) return { theme: themeJson, left_out: NOTHING };
  if (last?.from === themeJson && last.behind === behind) return last.result;
  const result = JSON.parse(theme_for_player(themeJson, JSON.stringify(behind))) as PlayerTheme;
  last = { from: themeJson, behind, result };
  return result;
}

/** `themeForPlayer` for the player of the previews. */
export const sentTheme = (themeJson: string): string => themeForPlayer(themeJson, useStage.getState().themeGatesBehind).theme;

/** A message that may carry a theme of its own (a card's still). */
export function withSentTheme<T extends object>(message: T): T {
  if (Object.keys(useStage.getState().themeGatesBehind).length === 0) return message;
  const { theme } = message as { theme?: unknown };
  if (theme === undefined || theme === null) return message;
  return { ...message, theme: JSON.parse(sentTheme(JSON.stringify(theme))) };
}

/** Before a page of a preview is opened: which player it has. */
export async function learnPlayer({ theme_gates_behind: behind = {} }: PreviewInfo): Promise<void> {
  if (JSON.stringify(behind) === JSON.stringify(useStage.getState().themeGatesBehind)) return;
  if (Object.keys(behind).length > 0) await initWasm();
  useStage.setState({ themeGatesBehind: behind });
}
