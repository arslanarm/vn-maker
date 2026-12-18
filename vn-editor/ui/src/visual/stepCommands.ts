import { t } from "../i18n";
import { selectionAfterDelete, selectionAfterMove } from "../scene/stepActions";
import { useEditor } from "../store";
import { getSceneStepIndex, setScenePanel, setSceneStepIndex } from "../v2/stage";
import { undoNote } from "./stageSession";

/** Step order, duplicate and delete: the same from the strip, its menu and the
 * panel. Each is one change, so one Undo. */

function focusStepCard(index: number) {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="strip-step-${index}"]`)?.focus());
}

export function moveStepCard(sceneId: string, from: number, to: number) {
  useEditor.getState().reorderStep(sceneId, from, to);
  setSceneStepIndex(selectionAfterMove(getSceneStepIndex(), from, to));
}

export function duplicateStepCard(sceneId: string, index: number, focusCard = false) {
  useEditor.getState().duplicateAt(sceneId, index);
  setSceneStepIndex(index + 1);
  setScenePanel("step");
  if (focusCard) focusStepCard(index + 1);
}

export function deleteStepCard(sceneId: string, index: number, focusCard = false) {
  useEditor.getState().removeStep(sceneId, index);
  const next = selectionAfterDelete(index);
  setSceneStepIndex(next);
  undoNote(t("stage.stepDeleted"));
  if (focusCard) focusStepCard(next);
}
