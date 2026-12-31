// Which scene leads into a scene: the pairing the "Scene starts" scrub uses,
// and the scenes whose stage a scene's stills open on (#9xu2ziyg). Pure.
//
// - The way into S is the first one in story order: the first scene
//   (`sceneStoryOrder`) with a way to S, and in it the scene's end when that
//   leads to S, else the first jump, answer or zone the story meets
//   (`waysOut`, #wwv3udgy).
// - S's stills open on the stage that way leaves: of the step it leaves from,
//   or of the scene's end. That scene in turn opened on the stage of the way
//   leading into it, and so on back to the start scene, a scene nothing leads
//   into, or a scene already in the chain.
// - The start scene opens on a clean stage, as in play.

import type { Exit } from "../gen/Exit";
import type { Step } from "../gen/Step";
import { sceneStoryOrder } from "./storyOrder";
import { waysOut, type WayOut } from "./targets";

type ProjectLike = { meta: { start_scene: string }; scenes: Record<string, { steps: Step[]; exit: Exit }> };

/** A way into a scene, with the scene it comes from. */
export interface WayIn extends WayOut {
  from: string;
}

/** Player versions of `still_lead_in`: 1 carries whole scenes only, 2 also
 * takes an entry that leaves from the middle (`scene:step:view`). */
export const LEAD_IN_ENDS = 1;
export const LEAD_IN_MIDDLES = 2;

/** The ways into every scene from other scenes, the one shown first. A version
 * 1 player only knows the ends of scenes. */
function waysInto(project: ProjectLike, version: number): Map<string, WayIn[]> {
  const into = new Map<string, WayIn[]>();
  for (const from of sceneStoryOrder(project as never)) {
    const scene = project.scenes[from];
    if (!scene) continue;
    const ways = waysOut(scene);
    const ends = ways.filter((way) => way.kind === "exit");
    const middles = version >= LEAD_IN_MIDDLES ? ways.filter((way) => way.kind !== "exit") : [];
    for (const way of [...ends, ...middles]) {
      if (way.to === from) continue;
      into.set(way.to, [...(into.get(way.to) ?? []), { ...way, from }]);
    }
  }
  return into;
}

/** Every way into `sceneId` from other scenes: in story order, and out of one
 * scene its end first. */
export function inboundWays(project: ProjectLike, sceneId: string, version = LEAD_IN_MIDDLES): WayIn[] {
  return waysInto(project, version).get(sceneId) ?? [];
}

/** Scenes that lead to `sceneId`, in story order; never `sceneId` itself. */
export function inboundScenes(project: ProjectLike, sceneId: string, version = LEAD_IN_MIDDLES): string[] {
  return [...new Set(inboundWays(project, sceneId, version).map((way) => way.from))];
}

/** The way into `sceneId` its stills open after, or null. */
export function leadInWay(project: ProjectLike, sceneId: string, version = LEAD_IN_MIDDLES): WayIn | null {
  return inboundWays(project, sceneId, version)[0] ?? null;
}

/** The scene that leads into `sceneId` (the first in story order), or null. */
export function leadInScene(project: ProjectLike, sceneId: string): string | null {
  return leadInWay(project, sceneId)?.from ?? null;
}

/** `last`, a way into `sceneId`, after the ways that lead to it, oldest first.
 * A loop (A→B→A) stops where it would come back to a scene already there. */
function chainThrough(project: ProjectLike, into: Map<string, WayIn[]>, sceneId: string, last: WayIn): WayIn[] {
  const chain = [last];
  const seen = new Set([sceneId, last.from]);
  let current = last.from;
  while (current !== project.meta.start_scene) {
    const way = into.get(current)?.[0];
    if (!way || seen.has(way.from)) break;
    seen.add(way.from);
    chain.unshift(way);
    current = way.from;
  }
  return chain;
}

/** The ways `sceneId`'s stills open after, oldest first: empty for the start
 * scene and for a scene nothing leads into. */
export function leadInWays(project: ProjectLike, sceneId: string, version = LEAD_IN_MIDDLES): WayIn[] {
  if (sceneId === project.meta.start_scene) return [];
  const into = waysInto(project, version);
  const way = into.get(sceneId)?.[0];
  return way ? chainThrough(project, into, sceneId, way) : [];
}

/** A way as the player reads it (`LeadIn` in vn-core): `scene`, `scene:step`
 * or `scene:step:view`. Ids never hold a `:`. */
export function leadInEntry(way: WayIn): string {
  return [way.from, ...(way.step ? [way.step.id, ...(way.view ? [way.view] : [])] : [])].join(":");
}

/** The steps an entry of a chain plays: up to the one it leaves from, else the
 * whole scene. */
export function leadInSteps(project: Pick<ProjectLike, "scenes">, entry: string): Step[] {
  const [scene, step] = entry.split(":");
  const steps = project.scenes[scene]?.steps ?? [];
  const last = step ? steps.findIndex((item) => item.id === step) : -1;
  return last < 0 ? steps : steps.slice(0, last + 1);
}

/** The chain of every way into `sceneId`, the one its stills show first; ways
 * that leave from the same moment are one chain. */
export function leadInChains(project: ProjectLike, sceneId: string, version = LEAD_IN_MIDDLES): string[][] {
  const into = waysInto(project, version);
  const chains = new Map<string, string[]>();
  for (const way of into.get(sceneId) ?? []) {
    const entry = leadInEntry(way);
    if (!chains.has(entry)) chains.set(entry, chainThrough(project, into, sceneId, way).map(leadInEntry));
  }
  return [...chains.values()];
}

/** The chain of a scene change into `sceneId` by its first way in, the start
 * scene included (something may lead back to it). */
export function sceneInChain(project: ProjectLike, sceneId: string, version = LEAD_IN_MIDDLES): string[] {
  return leadInChains(project, sceneId, version)[0] ?? [];
}

/** `leadInWays` as the player and the core take it. */
export function leadInChain(project: ProjectLike, sceneId: string, version = LEAD_IN_MIDDLES): string[] {
  return leadInWays(project, sceneId, version).map(leadInEntry);
}

/** The lead-in the player gets for `sceneId`: the still, the effect scrub and
 * "Play from here" all send this one chain, so the stage they start on is the
 * same (#f7na4bzp). `version`: the player's `still_lead_in_version`; without
 * one (0) it takes no lead-in. */
export function playerLeadIn(project: ProjectLike, sceneId: string, version: number): string[] {
  return version >= LEAD_IN_ENDS ? leadInChain(project, sceneId, version) : [];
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
