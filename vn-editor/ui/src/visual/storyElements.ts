/** What can be selected on the stage of a scene, and where an edit of it is
 * written. Pure: no DOM, no store. */
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { freshStepId } from "../scene/model";
import { groupMoments, momentForStep } from "../scene/moments";
import { SPRITE_DEFAULT_SCALE, SPRITE_DEFAULT_Y } from "../scene/spriteLimits";
import type { Placement } from "./storyPlacement";
import { USUAL_X } from "./storyPlacement";
import type { VisualElementHit, VisualRect } from "./types";

type ShowStep = Extract<Step, { type: "show" }>;
type InsertStep = Extract<Step, { type: "insert_show" }>;

/** How far a change reaches: this moment (blue) or the whole game (violet). */
export type Reach = "here" | "all";

export type StoryTarget =
  | { kind: "background" }
  | { kind: "sprite"; character: string }
  | { kind: "insert"; insert: string }
  | { kind: "text" };

const SPRITE = "game.sprite.";
const INSERT = "game.scene_insert.";
const TEXTS = new Set(["game.dialogue.text", "game.dialogue.adv.text"]);

/** Null for elements of the theme: those belong to every scene. */
export function storyTarget(hit: Pick<VisualElementHit, "id" | "source">): StoryTarget | null {
  if (TEXTS.has(hit.id)) return { kind: "text" };
  if (hit.source !== "scene") return null;
  if (hit.id === "game.background") return { kind: "background" };
  if (hit.id.startsWith(SPRITE)) return { kind: "sprite", character: hit.id.slice(SPRITE.length) };
  if (hit.id.startsWith(INSERT)) return { kind: "insert", insert: hit.id.slice(INSERT.length) };
  return null;
}

export function reachOf(hit: Pick<VisualElementHit, "id" | "source">): Reach {
  return storyTarget(hit) ? "here" : "all";
}

/** Characters are outlined by what is drawn, not by the picture's empty border. */
export function outlineRect(hit: VisualElementHit): VisualRect {
  const visible = hit.visible_rect;
  return visible && visible.w > 0 && visible.h > 0 ? visible : hit.rect;
}

/** Everything under a point, the topmost first. */
export function hitsAt(hits: VisualElementHit[], x: number, y: number): VisualElementHit[] {
  return hits
    .filter((hit) => {
      const rect = outlineRect(hit);
      return (
        hit.interactive !== false &&
        x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
      );
    })
    .reverse();
}

/** A click on the same place takes the next thing underneath, then starts over.
 * A click elsewhere takes the topmost one. */
export function cycleHit(
  stack: VisualElementHit[],
  selectedId: string | null,
  samePlace: boolean,
): VisualElementHit | null {
  if (stack.length === 0) return null;
  const current = samePlace ? stack.findIndex((hit) => hit.id === selectedId) : -1;
  return stack[(current + 1) % stack.length];
}

export function positionFor(place: Placement): ShowStep["position"] {
  if (place.y !== SPRITE_DEFAULT_Y) return { x: place.x, y: place.y };
  const preset = USUAL_X.indexOf(place.x as (typeof USUAL_X)[number]);
  return preset >= 0 ? (["left", "center", "right"] as const)[preset] : { x: place.x };
}

export interface SceneEdit {
  project: Project;
  /** The selected step after the edit: a new step before it moves it along. */
  stepIndex: number;
}

/** Edit the step of this moment that set the thing, or add one at the start of
 * the moment: earlier moments must keep their look. */
function editInMoment<T extends Step>(
  project: Project,
  sceneId: string,
  stepIndex: number,
  matches: (step: Step) => step is T,
  patch: (step: T) => T,
  added: (id: string, earlier: T | undefined) => T | null,
): SceneEdit | null {
  const scene = project.scenes[sceneId];
  if (!scene) return null;
  const moments = groupMoments(scene.steps);
  const start = moments[momentForStep(moments, stepIndex)]?.start ?? 0;
  const last = Math.min(stepIndex, scene.steps.length - 1);
  let from = last;
  while (from >= 0 && !matches(scene.steps[from])) from -= 1;
  const origin = from >= 0 ? (scene.steps[from] as T) : undefined;
  let steps: Step[];
  let nextIndex = stepIndex;
  if (origin && from >= start) {
    steps = scene.steps.map((step, index) => (index === from ? patch(origin) : step));
  } else {
    const step = added(freshStepId(scene), origin);
    if (!step) return null;
    steps = [...scene.steps.slice(0, start), step, ...scene.steps.slice(start)];
    nextIndex += 1;
  }
  return {
    project: { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } },
    stepIndex: nextIndex,
  };
}

export function placeCharacter(
  project: Project,
  sceneId: string,
  stepIndex: number,
  character: string,
  expression: string,
  place: Placement,
): SceneEdit | null {
  const withPlace = (step: ShowStep): ShowStep => {
    const { scale: _old, ...rest } = step;
    const next: ShowStep = { ...rest, position: positionFor(place) };
    if (place.scale !== SPRITE_DEFAULT_SCALE) next.scale = place.scale;
    return next;
  };
  return editInMoment<ShowStep>(
    project,
    sceneId,
    stepIndex,
    (step): step is ShowStep => step.type === "show" && step.character === character,
    withPlace,
    (id) => withPlace({ type: "show", id, character, expression, position: "center" }),
  );
}

export function placeInsert(
  project: Project,
  sceneId: string,
  stepIndex: number,
  insert: string,
  position: { x: number; y: number },
): SceneEdit | null {
  return editInMoment<InsertStep>(
    project,
    sceneId,
    stepIndex,
    (step): step is InsertStep => step.type === "insert_show" && step.insert === insert,
    (step) => ({ ...step, position }),
    (id, earlier) => earlier ? { ...earlier, id, position } : null,
  );
}
