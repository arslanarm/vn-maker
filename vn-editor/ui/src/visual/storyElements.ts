/** What can be selected on the stage of a scene, and where an edit of it is
 * written. Pure: no DOM, no store. */
import type { AssetEntry } from "../api/types";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { leadInSteps } from "../scene/leadIn";
import { freshStepId, positionPoint } from "../scene/model";
import { answerIndex } from "./stageChoices";
import { mayStandBefore } from "../scene/mayStand";
import { groupMoments, isWaitStep, momentForStep } from "../scene/moments";
import { SPRITE_DEFAULT_SCALE, SPRITE_DEFAULT_Y } from "../scene/spriteLimits";
import { characterForPicture, type PictureUse } from "./pictureUse";
import type { Placement } from "./storyPlacement";
import { freeUsualX, USUAL_PLACE, USUAL_X } from "./storyPlacement";
import type { VisualElementHit, VisualRect } from "./types";

type ShowStep = Extract<Step, { type: "show" }>;
type InsertStep = Extract<Step, { type: "insert_show" }>;

/** How far a change reaches: this moment (blue) or the whole game (violet). */
export type Reach = "here" | "all";

export type StoryTarget =
  | { kind: "background" }
  | { kind: "sprite"; character: string }
  | { kind: "insert"; insert: string }
  | { kind: "text" }
  /** An answer button of a choice: its words are the story's. The index
   * counts all answers of the choice (see `answerHits`). */
  | { kind: "answer"; index: number };

const SPRITE = "game.sprite.";
const INSERT = "game.scene_insert.";
const TEXTS = new Set(["game.dialogue.text", "game.dialogue.adv.text", "game.dialogue.caption"]);

/** Keep the line selected when its presentation changes (box ↔ caption ↔ ADV):
 * the player reports the same story text under a different element id. */
export function remapLineSelection(selectedId: string | null, hits: Pick<VisualElementHit, "id" | "source">[]): string | null {
  if (!selectedId || !TEXTS.has(selectedId)) return selectedId;
  if (hits.some((hit) => hit.id === selectedId)) return selectedId;
  return hits.find((hit) => TEXTS.has(hit.id) && storyTarget(hit)?.kind === "text")?.id ?? selectedId;
}

const ANSWER = /^game\.choice\.(\d+)$/;

/** The player numbers `game.choice.N` by the buttons it draws, and skips the
 * answers that a condition hides (#pgk9hyws). The story stage works with the
 * answer's own number in the choice, which only the reported field knows:
 * here the ids are turned into it. A button that does not name its answer is
 * left out: it can't be edited, and its number is never guessed. */
export function answerHits(hits: VisualElementHit[]): VisualElementHit[] {
  return hits.flatMap((hit) => {
    const place = ANSWER.exec(hit.id);
    if (!place) return [hit];
    const index = answerIndex(hit.field);
    return index === null ? [] : [{ ...hit, id: answerId(index), answer_place: Number(place[1]) }];
  });
}

/** The stage's id for answer `index` of the choice it shows. */
export function answerId(index: number): string {
  return `game.choice.${index}`;
}

/** Null for elements of the theme: those belong to every scene. */
export function storyTarget(hit: Pick<VisualElementHit, "id" | "source">): StoryTarget | null {
  if (TEXTS.has(hit.id)) return { kind: "text" };
  const answer = ANSWER.exec(hit.id);
  if (answer) return { kind: "answer", index: Number(answer[1]) };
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

/** The character's place in the story at this step; null when no step of this
 * scene up to here shows it. */
export function placementAt(
  project: Project,
  sceneId: string,
  stepIndex: number,
  character: string,
): Placement | null {
  const steps = project.scenes[sceneId]?.steps ?? [];
  for (let index = Math.min(stepIndex, steps.length - 1); index >= 0; index -= 1) {
    const step = steps[index];
    if (step.type === "show" && step.character === character) {
      return { ...positionPoint(step.position), scale: step.scale ?? SPRITE_DEFAULT_SCALE };
    }
  }
  return null;
}

/** Characters on the stage at this step, in the order they came. */
export function charactersAt(project: Project, sceneId: string, stepIndex: number): string[] {
  const shown = new Set<string>();
  for (const step of (project.scenes[sceneId]?.steps ?? []).slice(0, stepIndex + 1)) {
    if (step.type === "show") shown.add(step.character);
    else if (step.type === "hide") shown.delete(step.character);
  }
  return [...shown];
}

/** Everyone on the stage at this step and where they stand, with those who came
 * over from the scenes leading in (`leadIn`, oldest first). */
function standingAt(project: Project, sceneId: string, stepIndex: number, leadIn: readonly string[]): Map<string, Placement> {
  const played = [
    ...leadIn.flatMap((entry) => leadInSteps(project, entry)),
    ...(project.scenes[sceneId]?.steps ?? []).slice(0, stepIndex + 1),
  ];
  const standing = new Map<string, Placement>();
  for (const step of played) {
    if (step.type === "show") {
      standing.set(step.character, { ...positionPoint(step.position), scale: step.scale ?? SPRITE_DEFAULT_SCALE });
    } else if (step.type === "hide") standing.delete(step.character);
  }
  return standing;
}

/** Those who stayed from the scenes leading in: on the stage at this step, and
 * this scene has not shown them itself. */
export function carriedCharacters(project: Project, sceneId: string, stepIndex: number, leadIn: readonly string[]): string[] {
  const own = new Set(charactersAt(project, sceneId, stepIndex));
  return [...standingAt(project, sceneId, stepIndex, leadIn).keys()].filter((character) => !own.has(character));
}

/** A character who stayed from the scene before leaves as this one starts: an
 * ordinary "Character leaves" step, first in the scene. */
export function removeCarried(project: Project, sceneId: string, stepIndex: number, character: string): SceneEdit | null {
  const scene = project.scenes[sceneId];
  if (!scene) return null;
  const step: Step = { type: "hide", id: freshStepId(scene), character };
  const steps = [step, ...scene.steps];
  return { project: { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } }, stepIndex: Math.min(stepIndex + 1, steps.length - 1) };
}

/** Where a character goes when nobody pointed at a place (a click on the
 * shelf). One who is on the stage stays put, only the picture changes; a new
 * one takes a free usual place. */
export function placeWithoutPointing(
  project: Project,
  sceneId: string,
  stepIndex: number,
  character: string,
  leadIn: readonly string[] = [],
): Placement {
  const steps = project.scenes[sceneId]?.steps ?? [];
  const moments = groupMoments(steps);
  // The new step goes after all that the moment sets up, so those who come in
  // later in the same moment are on the stage with it.
  const seen = Math.max(stepIndex, setupEnd(steps, moments[momentForStep(moments, stepIndex)]) - 1);
  const standing = standingAt(project, sceneId, seen, leadIn);
  const own = standingAt(project, sceneId, stepIndex, leadIn).get(character) ?? standing.get(character);
  if (own) return own;
  return { ...USUAL_PLACE, x: freeUsualX([...standing.values()].map((place) => place.x)) };
}

export interface SceneEdit {
  project: Project;
  /** The selected step after the edit: a new step before it moves it along, a
   * new step after it is selected, so the stage shows it. */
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
  added: (id: string, earlier: T | undefined, at: number) => T | null,
): SceneEdit | null {
  const scene = project.scenes[sceneId];
  if (!scene) return null;
  const moments = groupMoments(scene.steps);
  const moment = moments[momentForStep(moments, stepIndex)];
  const start = moment?.start ?? 0;
  const last = Math.min(stepIndex, scene.steps.length - 1);
  let from = last;
  while (from >= 0 && !matches(scene.steps[from])) from -= 1;
  const origin = from >= 0 ? (scene.steps[from] as T) : undefined;
  let steps: Step[];
  let nextIndex = stepIndex;
  if (origin && from >= start) {
    steps = scene.steps.map((step, index) => (index === from ? patch(origin) : step));
  } else {
    const at = setupEnd(scene.steps, moment);
    const step = added(freshStepId(scene), origin, at);
    if (!step) return null;
    steps = [...scene.steps.slice(0, at), step, ...scene.steps.slice(at)];
    nextIndex = at <= stepIndex && stepIndex < scene.steps.length ? stepIndex + 1 : at;
  }
  return {
    project: { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } },
    stepIndex: nextIndex,
  };
}

/** Where a new step of a moment goes: after what the moment already sets up,
 * just before the line, choice or jump it ends on, so steps keep the order
 * the artist made them in. */
export function setupEnd(steps: Step[], moment: { start: number; end: number } | undefined): number {
  if (!moment) return 0;
  const ending = steps[moment.end];
  const endsOnStep = ending !== undefined && (isWaitStep(ending) || ending.type === "jump");
  return endsOnStep ? moment.end : Math.min(moment.end + 1, steps.length);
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
    (id, earlier, at) => {
      const step: ShowStep = { type: "show", id, character, expression, position: "center" };
      // The character moves the way it always moves: a custom move animation
      // carries over. Its entrance and expression change don't (the
      // character is already there, the expression is the same).
      if (earlier?.move_transition) step.move_transition = earlier.move_transition;
      // Someone who may already be here changes where they stand among the
      // others only when the author says so («Поверх остальных», #xnci4j2b).
      if (mayStandBefore(project, sceneId, at, character)) step.keep_layer = true;
      return withPlace(step);
    },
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

/** A step that plays in this moment, just before the player has to click. */
function addToMoment(
  project: Project,
  sceneId: string,
  stepIndex: number,
  make: (id: string) => Step,
): SceneEdit | null {
  const scene = project.scenes[sceneId];
  if (!scene) return null;
  const current = scene.steps[stepIndex];
  const beforeCurrent = current !== undefined && (isWaitStep(current) || current.type === "jump");
  const at = beforeCurrent ? stepIndex : Math.min(stepIndex + 1, scene.steps.length);
  const steps = [...scene.steps.slice(0, at), make(freshStepId(scene)), ...scene.steps.slice(at)];
  return {
    project: { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } },
    stepIndex: beforeCurrent ? stepIndex + 1 : at,
  };
}

/** Something from the shelf. */
export type ShelfItem =
  | { kind: "background"; asset: string }
  /** A picture from the shelf: a background or a character, decided on the drop. */
  | { kind: "picture"; asset: string; use?: PictureUse }
  | { kind: "character"; character: string; expression: string; asset: string }
  | { kind: "music"; asset: string }
  | { kind: "sound"; asset: string };

export function dropOnMoment(
  project: Project,
  sceneId: string,
  stepIndex: number,
  item: ShelfItem,
  place: Placement,
  /** The Library: a new character's name depends on the other pictures. */
  library: AssetEntry[] = [],
): SceneEdit | null {
  switch (item.kind) {
    case "picture": {
      if (item.use !== "character") {
        return dropOnMoment(project, sceneId, stepIndex, { kind: "background", asset: item.asset }, place);
      }
      const wearer = characterForPicture(project, item.asset, library);
      const withCharacter = wearer.created
        ? { ...project, characters: { ...project.characters, [wearer.character]: wearer.created } }
        : project;
      const character = { kind: "character", character: wearer.character, expression: wearer.expression, asset: item.asset } as const;
      return dropOnMoment(withCharacter, sceneId, stepIndex, character, place);
    }
    case "background":
      return editInMoment<Extract<Step, { type: "background" }>>(
        project,
        sceneId,
        stepIndex,
        (step): step is Extract<Step, { type: "background" }> => step.type === "background",
        (step) => ({ ...step, asset: item.asset }),
        (id) => ({ type: "background", id, asset: item.asset }),
      );
    case "character": {
      const edit = placeCharacter(project, sceneId, stepIndex, item.character, item.expression, place);
      if (!edit) return null;
      // The step may have shown the character with another expression.
      const scene = edit.project.scenes[sceneId]!;
      let at = Math.min(edit.stepIndex, scene.steps.length - 1);
      const shows = (step: Step) => step.type === "show" && step.character === item.character;
      while (at >= 0 && !shows(scene.steps[at])) at -= 1;
      const steps = scene.steps.map((step, index) =>
        index === at && step.type === "show" ? { ...step, expression: item.expression } : step,
      );
      return {
        ...edit,
        project: { ...edit.project, scenes: { ...edit.project.scenes, [sceneId]: { ...scene, steps } } },
      };
    }
    case "music":
      return editInMoment<Extract<Step, { type: "music" }>>(
        project,
        sceneId,
        stepIndex,
        (step): step is Extract<Step, { type: "music" }> => step.type === "music",
        (step) => ({ ...step, asset: item.asset }),
        (id) => ({ type: "music", id, asset: item.asset, loop: true }),
      );
    case "sound":
      return addToMoment(project, sceneId, stepIndex, (id) => ({ type: "sound", id, asset: item.asset }));
  }
}
