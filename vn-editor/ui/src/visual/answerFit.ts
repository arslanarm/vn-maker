import type { ChoiceHome } from "./stageChoices";
import type { StageTextMetrics } from "./stageText";

/** Allowed overshoot, in player pixels: rounding, not a spill. */
const SLACK = 0.5;

/** Whether an answer's words, as the player measured them on its button, stay
 * inside it. The player centres the rows top to bottom, so the first row's
 * top (`baseline - size`, from the button's top) goes above the button
 * exactly when the rows are taller than it. A row is wider than the button
 * only when `buttonWidth` (player pixels) is known and a row passes it.
 * Without a measurement there is nothing to say: it fits. */
export function answerFits(metrics: StageTextMetrics | null, buttonWidth?: number): boolean {
  if (!metrics?.font || !metrics.rect) return true;
  const { baseline, size } = metrics.font;
  if (baseline - size < -SLACK) return false;
  if (buttonWidth !== undefined && metrics.lines.some((line) => line.width > buttonWidth + SLACK)) return false;
  return true;
}

/** One key per choice, so the panel knows the stage measured the same one. */
export function choiceKey(home: ChoiceHome): string {
  return home.kind === "exit" ? `${home.sceneId}#exit` : `${home.sceneId}#${home.stepId}`;
}
