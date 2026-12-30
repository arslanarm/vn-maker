/** «Поверх остальных»: whether a character comes to the front at a moment
 * (#xnci4j2b). Pure. */
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { freshStepId } from "../scene/model";
import { ABSENT, lookOf, looksBefore, mayStandBefore } from "../scene/mayStand";
import { groupMoments, momentForStep } from "../scene/moments";
import { SPRITE_DEFAULT_SCALE } from "../scene/spriteLimits";
import { positionFor, setupEnd, type SceneEdit } from "./storyElements";
import type { Placement } from "./storyPlacement";

type ShowStep = Extract<Step, { type: "show" }>;

/** The step of this moment that shows the character, or where a new one goes. */
function ownShow(steps: Step[], stepIndex: number, character: string) {
  const moments = groupMoments(steps);
  const moment = moments[momentForStep(moments, stepIndex)];
  for (let index = Math.min(stepIndex, steps.length - 1); index >= (moment?.start ?? 0); index -= 1) {
    const step = steps[index];
    if (step.type === "show" && step.character === character) return { moment, at: index, step };
  }
  return { moment, at: setupEnd(steps, moment), step: null };
}

/** Null: the character comes in at this moment on every path, and a newcomer
 * is always in front. */
export function inFrontAt(project: Project, sceneId: string, stepIndex: number, character: string): boolean | null {
  const steps = project.scenes[sceneId]?.steps;
  if (!steps) return null;
  const { at, step } = ownShow(steps, stepIndex, character);
  if (!mayStandBefore(project, sceneId, at, character)) return null;
  return step !== null && !step.keep_layer;
}

/** The step does nothing but bring the character to the front: every path
 * arrives with the very same look, and it has no animation of its own. */
function onlyLifts(project: Project, sceneId: string, at: number, step: ShowStep): boolean {
  if (step.transition || step.move_transition || step.expression_transition) return false;
  const looks = looksBefore(project, sceneId, at, step.character);
  return looks.size === 1 && !looks.has(ABSENT) && looks.has(lookOf(step));
}

export function setInFront(
  project: Project,
  sceneId: string,
  stepIndex: number,
  character: string,
  inFront: boolean,
  /** The look for a step that has to be added. */
  now: { expression: string; place: Placement },
): SceneEdit | null {
  const scene = project.scenes[sceneId];
  if (!scene || inFrontAt(project, sceneId, stepIndex, character) === inFront) return null;
  const { moment, at, step } = ownShow(scene.steps, stepIndex, character);
  const written = (steps: Step[], index: number): SceneEdit => ({
    project: { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } },
    stepIndex: index,
  });
  if (!step) {
    const added: ShowStep = { type: "show", id: freshStepId(scene), character, expression: now.expression, position: positionFor(now.place) };
    if (now.place.scale !== SPRITE_DEFAULT_SCALE) added.scale = now.place.scale;
    const index = at <= stepIndex && stepIndex < scene.steps.length ? stepIndex + 1 : at;
    return written([...scene.steps.slice(0, at), added, ...scene.steps.slice(at)], index);
  }
  if (inFront) {
    const { keep_layer: _mark, ...rest } = step;
    return written(scene.steps.map((item, index) => (index === at ? rest : item)), stepIndex);
  }
  // The only step of its moment stays: without it the moment would be gone.
  const alone = moment !== undefined && moment.start === moment.end;
  if (!alone && onlyLifts(project, sceneId, at, step)) {
    const index = at < stepIndex || at === moment?.end ? stepIndex - 1 : stepIndex;
    return written(scene.steps.filter((_, index) => index !== at), index);
  }
  return written(scene.steps.map((item, index) => (index === at ? { ...step, keep_layer: true } : item)), stepIndex);
}
