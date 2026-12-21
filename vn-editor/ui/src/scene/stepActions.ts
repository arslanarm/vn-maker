import type { Step } from "../gen/Step";
import type { ScenePanel } from "../v2/stage";

/** What a key on a step card in the strip asks for. Alt+↑/↓ moves the step
 * (Alt+←/→ would be the browser's Back/Forward); Delete removes it. */
export type StepKeyIntent = "earlier" | "later" | "delete" | null;

export function stepKeyIntent(event: { key: string; altKey: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }): StepKeyIntent {
  if (event.ctrlKey || event.metaKey) return null;
  if (event.altKey && !event.shiftKey && event.key === "ArrowUp") return "earlier";
  if (event.altKey && !event.shiftKey && event.key === "ArrowDown") return "later";
  if (!event.altKey && !event.shiftKey && event.key === "Delete") return "delete";
  return null;
}

/** Where a move lands, or null when it would leave the list or not move. */
export function moveTarget(index: number, intent: "earlier" | "later", length: number): number | null {
  const to = index + (intent === "earlier" ? -1 : 1);
  return to < 0 || to >= length || to === index ? null : to;
}

/** The selected step follows its own step through a move. */
export function selectionAfterMove(selected: number, from: number, to: number): number {
  if (selected === from) return to;
  if (from < selected && to >= selected) return selected - 1;
  if (from > selected && to <= selected) return selected + 1;
  return selected;
}

/** After a delete the step before it is selected, as the old Steps list did. */
export function selectionAfterDelete(index: number): number {
  return Math.max(0, index - 1);
}

export type PanelKind = "shelf" | "exit" | "line" | "choice" | "form";

/** The panel when nothing on the stage is selected: the selected step's own
 * settings, the scene's ending, or the shelf. */
export function panelKind(scenePanel: ScenePanel, step: Pick<Step, "type"> | undefined): PanelKind {
  if (scenePanel === "exit") return "exit";
  if (scenePanel !== "step" || !step) return "shelf";
  if (step.type === "line") return "line";
  if (step.type === "choice") return "choice";
  return "form";
}

/** What opens after a new step is added from the strip: a line is typed on
 * the stage; a choice types its first answer there (QA P2-8); every other
 * step opens its own settings in the panel (QA M5). */
export function afterInsert(step: Pick<Step, "type"> | undefined): "type" | "answer" | "panel" | null {
  if (!step) return null;
  if (step.type === "line") return "type";
  return step.type === "choice" ? "answer" : "panel";
}
