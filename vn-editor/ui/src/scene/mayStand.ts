// Who may be on the stage at a step, over every path into the scene
// (#xnci4j2b). Pure.
//
// `leadInChain` follows one path, the one the stills open after. Here all of
// them count: scene endings, jumps, answers and zones, each with the stage as
// it is at that very step. Conditions are not weighed: a path that has one may
// be taken. Loops settle, since what may stand in a scene only ever grows.

import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import { positionPoint } from "./model";
import { SPRITE_DEFAULT_SCALE } from "./spriteLimits";
import { exitTargets, stepTargets } from "./targets";

type ShowStep = Extract<Step, { type: "show" }>;

/** Everything a character may look like at a step; `ABSENT` when some path
 * arrives without them. */
export type Looks = ReadonlySet<string>;
export const ABSENT = "";
const NOWHERE: Looks = new Set([ABSENT]);

/** Expression, place and size as one value: equal looks draw the same. */
export function lookOf(step: Pick<ShowStep, "expression" | "position" | "scale">): string {
  const { x, y } = positionPoint(step.position);
  return JSON.stringify([step.expression, x, y, step.scale ?? SPRITE_DEFAULT_SCALE]);
}

/** Nobody listed is absent on every path. */
type Stage = Map<string, Looks>;

type Beat = { show: string; looks: Looks } | { hide: string } | { to: string[] };

function beatOf(step: Step): Beat | null {
  if (step.type === "show") return { show: step.character, looks: new Set([lookOf(step)]) };
  if (step.type === "hide") return { hide: step.character };
  const to = stepTargets(step);
  return to.length > 0 ? { to } : null;
}

/** An edit makes one new scene; the others keep their beats. */
const beatsOf = new WeakMap<Scene, Beat[]>();

function beats(scene: Scene): Beat[] {
  const known = beatsOf.get(scene);
  if (known) return known;
  const list: Beat[] = [];
  let ends = true;
  for (const step of scene.steps) {
    const beat = beatOf(step);
    if (beat) list.push(beat);
    // Nothing after a jump without a condition ever plays.
    if (step.type === "jump" && !step.when && step.to) {
      ends = false;
      break;
    }
  }
  const to = ends ? exitTargets(scene.exit) : [];
  if (to.length > 0) list.push({ to });
  beatsOf.set(scene, list);
  return list;
}

function apply(stage: Stage, beat: Beat) {
  if ("show" in beat) stage.set(beat.show, beat.looks);
  else if ("hide" in beat) stage.delete(beat.hide);
}

/** Adds one more way into a scene; false when it brings nothing new. */
function join(entry: Stage, came: Stage): boolean {
  let grew = false;
  for (const character of new Set([...entry.keys(), ...came.keys()])) {
    const known = entry.get(character) ?? NOWHERE;
    const more = [...(came.get(character) ?? NOWHERE)].filter((look) => !known.has(look));
    if (more.length === 0) continue;
    entry.set(character, new Set([...known, ...more]));
    grew = true;
  }
  return grew;
}

function computeEntries(project: Project): Map<string, Stage> {
  const { scenes } = project;
  const entries = new Map<string, Stage>();
  const queue = new Set<string>();
  const open = (id: string) => {
    if (!scenes[id] || entries.has(id)) return;
    entries.set(id, new Map());
    queue.add(id);
  };
  const settle = () => {
    for (const id of queue) {
      queue.delete(id);
      const stage: Stage = new Map(entries.get(id));
      for (const beat of beats(scenes[id]!)) {
        if (!("to" in beat)) {
          apply(stage, beat);
          continue;
        }
        for (const to of beat.to) {
          if (!scenes[to]) continue;
          const entry = entries.get(to);
          if (!entry) entries.set(to, new Map(stage));
          else if (!join(entry, stage)) continue;
          queue.add(to);
        }
      }
    }
  };
  // The game starts on a clean stage, and so does a scene nothing leads into yet.
  const reached = new Set(Object.values(scenes).flatMap((scene) => (scene ? beats(scene).flatMap((beat) => ("to" in beat ? beat.to : [])) : [])));
  open(project.meta.start_scene);
  for (const id of Object.keys(scenes)) if (!reached.has(id)) open(id);
  settle();
  // What is left are loops nothing leads into.
  for (const id of Object.keys(scenes)) {
    open(id);
    settle();
  }
  return entries;
}

/** Worked out once per change of the project, when first asked for. */
const entriesOf = new WeakMap<Project["scenes"], { start: string; entries: Map<string, Stage> }>();

function entriesNow(project: Project): Map<string, Stage> {
  const start = project.meta.start_scene;
  const known = entriesOf.get(project.scenes);
  if (known && known.start === start) return known.entries;
  const entries = computeEntries(project);
  entriesOf.set(project.scenes, { start, entries });
  return entries;
}

/** What `character` may look like just before step `at` of the scene. */
export function looksBefore(project: Project, sceneId: string, at: number, character: string): Looks {
  let looks = entriesNow(project).get(sceneId)?.get(character) ?? NOWHERE;
  for (const step of project.scenes[sceneId]?.steps.slice(0, Math.max(0, at)) ?? []) {
    if (step.type === "show" && step.character === character) looks = new Set([lookOf(step)]);
    else if (step.type === "hide" && step.character === character) looks = NOWHERE;
  }
  return looks;
}

/** Whether `character` may already be on the stage just before step `at`: on
 * at least one path. */
export function mayStandBefore(project: Project, sceneId: string, at: number, character: string): boolean {
  return [...looksBefore(project, sceneId, at, character)].some((look) => look !== ABSENT);
}
