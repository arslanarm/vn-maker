// Which effect a moment chip stands for (design frame 08) and how the stage
// shows it: scrubbed, ▶ only, or a greyed bar on an old player. Pure.

import type { Step } from "../gen/Step";
import type { ScrubMode } from "./ScrubBar";
import type { EffectChip } from "./effectChoice";

/** A chip's effect. `sceneIn` / `sceneOut` are the scene's own enter / exit. */
export type EffectKind = EffectChip | "camera" | "shake" | "sceneEffect";

export interface EffectTarget {
  /** The step that plays it; the scene's id for `sceneIn` / `sceneOut`. */
  stepId: string;
  kind: EffectKind;
}

/** The step field the panel edits; null when it is the step itself. */
export function effectField(kind: EffectKind): "transition" | "move_transition" | "expression_transition" | "enter_transition" | "exit_transition" | null {
  switch (kind) {
    case "move":
      return "move_transition";
    case "expression":
      return "expression_transition";
    case "sceneIn":
      return "enter_transition";
    case "sceneOut":
      return "exit_transition";
    case "camera":
    case "shake":
    case "sceneEffect":
      return null;
    default:
      return "transition";
  }
}

/** The effect a step plays, given whether its character was on the stage and
 * how they looked (see `momentChips`). */
export function stepEffect(step: Step, before: { shown: boolean; expression?: string }): EffectKind | null {
  switch (step.type) {
    case "background":
      return "background";
    case "show":
      if (!before.shown) return "entrance";
      return before.expression !== step.expression ? "expression" : "move";
    case "hide":
      return "exit";
    case "insert_show":
      return "insertIn";
    case "insert_hide":
      return "insertOut";
    case "camera":
      return "camera";
    case "camera_shake":
      return "shake";
    case "scene_effect":
      return "sceneEffect";
    default:
      return null;
  }
}

/** spec/transitions §6: shake and blur/dim/tint have no start and end to
 * scrub, and an old player can't scrub at all. Scene changes scrub on a player
 * with `scene_transition_scrub_version`; before it they are watched with ▶. */
export function scrubModeFor(kind: EffectKind, playerScrubs: boolean, playerScrubsScenes = false): ScrubMode {
  if (kind === "sceneIn" || kind === "sceneOut") return playerScrubs && playerScrubsScenes ? "scrub" : "scene";
  if (kind === "shake" || kind === "sceneEffect") return "noRange";
  return playerScrubs ? "scrub" : "old";
}

/** Autoplay once a chip is opened, unless the computer asks for less motion.
 * Dragging the bar always works. */
export function autoplayFor(mode: ScrubMode, reduceMotion: boolean): boolean {
  return mode === "scrub" && !reduceMotion;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
