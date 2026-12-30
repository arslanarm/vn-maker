import type { ChoiceHome } from "./stageChoices";
import type { StageTextMetrics } from "./stageText";

/** Allowed overshoot, in player pixels: rounding, not a spill. */
const SLACK = 0.5;

/** As `SLACK` in the player's `choice_stack.rs`: words this much taller than
 * their button still count as inside it. */
const HEIGHT_SLACK = 1;

/** Whether an answer's words, as the player measured them on its button, stay
 * inside it. A player that says whether the choice is `crowded` grows its
 * buttons, so only the width counts there. In an older one the button keeps
 * its height: the words are as tall as their letters, from the top of the
 * first row to the last baseline (`rows_height` in `choice_stack.rs`), and the
 * button's height follows from the rows being centred on it. A row is wider
 * than the button only when `buttonWidth` (player pixels) is known and a row
 * passes it. Without a measurement there is nothing to say: it fits. */
export function answerFits(metrics: StageTextMetrics | null, buttonWidth?: number): boolean {
  if (!metrics?.font || !metrics.rect) return true;
  if (metrics.crowded === undefined) {
    const { baseline, size, line_height } = metrics.font;
    const rows = Math.max(1, metrics.lines.length);
    const button = 2 * (baseline - size) + rows * line_height;
    if (size + (rows - 1) * line_height > button + HEIGHT_SLACK) return false;
  }
  if (buttonWidth !== undefined && metrics.lines.some((line) => line.width > buttonWidth + SLACK)) return false;
  return true;
}

/** One key per choice, so the panel knows the stage measured the same one. */
export function choiceKey(home: ChoiceHome): string {
  return home.kind === "exit" ? `${home.sceneId}#exit` : `${home.sceneId}#${home.stepId}`;
}

/** `run` for every item, at most `size` at a time, results in order. The
 * player's page holds eight waiting questions and drops the oldest, so a long
 * choice is measured in parts. `stopped` ends it between two parts. */
export async function inParts<T, R>(items: T[], size: number, run: (item: T) => Promise<R>, stopped: () => boolean = () => false): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length && !stopped(); start += size) {
    results.push(...(await Promise.all(items.slice(start, start + size).map(run))));
  }
  return results;
}
