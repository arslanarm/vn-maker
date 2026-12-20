// Which scene leads into a scene: the pairing the "Scene starts" scrub uses,
// and the scenes whose stage a scene's stills open on (#9xu2ziyg). Pure.
//
// - The scene that leads into S is the first scene in story order (the Scenes
//   list's order, `sceneStoryOrder`) whose ending leads to S.
// - S's stills open on the stage that scene leaves, which in turn opened on
//   the stage of the scene leading into it, and so on back to the start
//   scene, a scene nothing leads into, or a scene already in the chain.
// - The start scene opens on a clean stage, as in play.

import type { Exit } from "../gen/Exit";
import type { Step } from "../gen/Step";
import { sceneStoryOrder } from "./storyOrder";
import { exitTargets } from "./targets";

type ProjectLike = { meta: { start_scene: string }; scenes: Record<string, { exit: Exit }> };

/** Scenes whose ending leads to `sceneId`, in story order; never `sceneId` itself. */
export function inboundScenes(project: ProjectLike, sceneId: string): string[] {
  return sceneStoryOrder(project as never).filter(
    (id) => id !== sceneId && project.scenes[id] && exitTargets(project.scenes[id].exit).includes(sceneId),
  );
}

/** The scene that leads into `sceneId` (the first in story order), or null. */
export function leadInScene(project: ProjectLike, sceneId: string): string | null {
  return inboundScenes(project, sceneId)[0] ?? null;
}

/** The scenes `sceneId`'s stills open after, oldest first: empty for the start
 * scene and for a scene nothing leads into. A loop (A→B→A) stops where it
 * would come back to a scene already in the chain. */
export function leadInChain(project: ProjectLike, sceneId: string): string[] {
  const chain: string[] = [];
  const seen = new Set([sceneId]);
  let current = sceneId;
  while (current !== project.meta.start_scene) {
    const before = leadInScene(project, current);
    if (before === null || seen.has(before)) break;
    seen.add(before);
    chain.unshift(before);
    current = before;
  }
  return chain;
}

/** The lead-in the player gets for `sceneId`: the still, the effect scrub and
 * "Play from here" all send this one chain, so the stage they start on is the
 * same (#f7na4bzp). Empty when the player does not take a lead-in
 * (`still_lead_in_version`). */
export function playerLeadIn(project: ProjectLike, sceneId: string, playerTakesLeadIn: boolean): string[] {
  return playerTakesLeadIn ? leadInChain(project, sceneId) : [];
}

/** What the stage at step `shownIndex` still shows that the scene did not
 * put there itself: the background before its first background step, and
 * characters it has not shown. Null once it has replaced both. */
export function carriedOver(
  steps: Step[],
  shownIndex: number,
  visual: { background?: string | null; sprites?: Record<string, unknown> },
): "background" | "characters" | "both" | null {
  const own = steps.slice(0, shownIndex + 1);
  const background = !own.some((step) => step.type === "background") && Boolean(visual.background);
  const shown = new Set(own.flatMap((step) => (step.type === "show" ? [step.character] : [])));
  const characters = Object.keys(visual.sprites ?? {}).some((id) => !shown.has(id));
  return background && characters ? "both" : background ? "background" : characters ? "characters" : null;
}
