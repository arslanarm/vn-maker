/** What stays selected when a scene changes: its step, and the thing on the
 * stage. Pure: no store.
 *
 * The stage shows the scene up to the selected step, so the selected step must
 * exist: asked for no step, the player draws the scene's first one (#uigudbxq). */
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { groupMoments, momentForStep } from "../scene/moments";
import { answers, choiceOnStage, sameChoice } from "./stageChoices";
import { charactersAt, storyTarget } from "./storyElements";

/** The index to select after `before` became `after`, whatever made the change
 * (an edit, Undo, Redo). The same step stays selected. When it is gone, the last
 * step left of its moment takes its place, or the step before that moment. A
 * selection at the end of its moment, as a click on the card makes it, stays at
 * the end: what was added there is on the stage. */
export function keepSelectedStep(before: Step[], index: number, after: Step[]): number {
  if (after.length === 0) return 0;
  const last = after.length - 1;
  const moments = groupMoments(before);
  const moment = moments[momentForStep(moments, index)];
  if (!moment) return Math.min(Math.max(0, index), last);
  const selected = Math.min(index, before.length - 1);

  const places = new Map(after.map((step, at) => [step.id, at]));
  let kept = places.get(before[selected].id);
  // Replaced in place (another id, nothing added or removed): the same card.
  if (kept === undefined && before.length === after.length) kept = selected;
  for (let at = moment.end; kept === undefined && at >= moment.start; at -= 1) kept = places.get(before[at].id);
  for (let at = moment.start - 1; kept === undefined && at >= 0; at -= 1) kept = places.get(before[at].id);
  if (kept === undefined) kept = 0;

  if (selected !== moment.end) return kept;
  const now = groupMoments(after);
  return now[momentForStep(now, kept)]?.end ?? kept;
}

/** What the player is asked to show. `undefined`: nothing to ask, the selection
 * is about to move to a step that exists. A request names no step only for a
 * scene without steps, or for the choice a scene ends with (`exit`). */
export function askedStep(steps: Step[], step: Step | undefined, exit: boolean): { step?: string } | undefined {
  if (step) return { step: step.id };
  return exit || steps.length === 0 ? {} : undefined;
}

/** Where the stage is: the selected step, or the scene's end choice (`exit`). */
export interface StagePlace {
  project: Project;
  sceneId: string;
  stepIndex: number;
  exit: boolean;
}

const stepsTo = (at: StagePlace): Step[] => at.project.scenes[at.sceneId]?.steps.slice(0, at.stepIndex + 1) ?? [];

const characterShown = (at: StagePlace, character: string) =>
  charactersAt(at.project, at.sceneId, at.stepIndex).includes(character);
const insertShown = (at: StagePlace, insert: string) =>
  stepsTo(at).filter((step) => (step.type === "insert_show" || step.type === "insert_hide") && step.insert === insert).pop()?.type === "insert_show";

/** Whether the project itself puts the selected thing here. The stage's state is
 * built a moment after the project changes: one from before the thing was added
 * must not take the selection away. */
export function putHere(selectedId: string, at: StagePlace): boolean {
  const target = storyTarget({ id: selectedId, source: "scene" });
  if (target?.kind === "sprite") return characterShown(at, target.character);
  if (target?.kind === "insert") return insertShown(at, target.insert);
  if (target?.kind === "text") return !at.exit && at.project.scenes[at.sceneId]?.steps[at.stepIndex]?.type === "line";
  return false;
}

/** Whether a change took the selected thing of the story out of the project
 * (#7sqvr5up). The selection then goes with the change itself, not once the
 * player has drawn it: until then its panel would stand for nothing.
 *
 * Only what was there before the change can be taken: something just added, or
 * carried over from the scene before, is the player's to report. */
export function takenOffStage(selectedId: string | null, before: StagePlace, after: StagePlace): boolean {
  const target = selectedId ? storyTarget({ id: selectedId, source: "scene" }) : null;
  switch (target?.kind) {
    case "sprite":
      return characterShown(before, target.character) && !characterShown(after, target.character);
    case "insert":
      return insertShown(before, target.insert) && !insertShown(after, target.insert);
    case "text": {
      // The words belong to one line; another one is not what was selected.
      const line = stepsTo(before).filter((step) => step.type === "line").pop();
      return line !== undefined && !after.project.scenes[after.sceneId]?.steps.some((step) => step.type === "line" && step.id === line.id);
    }
    case "answer": {
      const choice = (at: StagePlace) => choiceOnStage(at.project, at.sceneId, at.stepIndex, null, at.exit);
      const old = choice(before);
      if (!old || answers(before.project, old).length <= target.index) return false;
      const now = choice(after);
      return !now || !sameChoice(old, now) || answers(after.project, now).length <= target.index;
    }
    default:
      return false;
  }
}
