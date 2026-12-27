/** "Show me" from the tutorial asks the stage to start typing something once
 * it shows it (QA M1): a line, with the cursor after its last letter, or an
 * answer of a choice. Pure: what the stage does with what it shows now. */
import { answerId } from "./storyElements";
import type { VisualElementHit } from "./types";

export interface TypeAsk {
  scene: string;
  /** The step whose words are typed: a line, or the choice of `answer`. */
  stepId: string;
  /** An answer of the choice step; null: the line. */
  answer: number | null;
  /** A new choice: the answer's default word is selected, so the first
   * letter typed replaces it (QA P2-8). Otherwise the cursor is after it. */
  fresh?: boolean;
}

export type AskAction = { select: string; line: string } | { select: string; answer: number; fresh: boolean };

export function askAction(
  ask: TypeAsk | null,
  now: { scene: string; stepId: string | undefined; live: boolean; hits: Pick<VisualElementHit, "id" | "step_id">[] },
): AskAction | null {
  if (!ask || !now.live || ask.scene !== now.scene || ask.stepId !== now.stepId) return null;
  if (ask.answer === null) {
    // The stage shows this line, not the one of the moment before.
    const text = now.hits.find((hit) => (hit.id === "game.dialogue.text" || hit.id === "game.dialogue.adv.text" || hit.id === "game.dialogue.caption") && (!hit.step_id || hit.step_id === ask.stepId));
    return text ? { select: text.id, line: ask.stepId } : null;
  }
  const id = answerId(ask.answer);
  return now.hits.some((hit) => hit.id === id) ? { select: id, answer: ask.answer, fresh: ask.fresh ?? false } : null;
}
