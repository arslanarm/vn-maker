/** Which step stays selected when a scene's steps change. Pure: no store.
 *
 * The stage shows the scene up to the selected step, so the selected step must
 * exist: asked for no step, the player draws the scene's first one (#uigudbxq). */
import type { Step } from "../gen/Step";
import { groupMoments, momentForStep } from "../scene/moments";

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
