import { t } from "../i18n";
import { selectionAfterDelete, selectionAfterMove } from "../scene/stepActions";
import { useEditor } from "../store";
import { focusLater } from "../scene/focusLater";
import { getSceneStepIndex, setScenePanel, setSceneStepIndex } from "../v2/stage";
import { undoNote } from "./stageSession";

/** Step order, duplicate and delete: the same from the strip, its menu and the
 * panel. Each is one change, so one Undo. */

/** Focus the card of the step now at `index`, found by its id so it is the
 * right card whether the strip has redrawn yet or not. */
function focusStepCard(sceneId: string, index: number, from: Element | null) {
  const id = useEditor.getState().snapshot?.project.scenes[sceneId]?.steps[index]?.id;
  focusLater(id ? `[data-step-id="${CSS.escape(id)}"]` : `[data-testid="strip-step-${index}"]`, from);
}

export function moveStepCard(sceneId: string, from: number, to: number) {
  const selected = getSceneStepIndex();
  useEditor.getState().reorderStep(sceneId, from, to);
  setSceneStepIndex(selectionAfterMove(selected, from, to));
}

export function duplicateStepCard(sceneId: string, index: number, focusCard = false) {
  const from = document.activeElement;
  useEditor.getState().duplicateAt(sceneId, index);
  setSceneStepIndex(index + 1);
  setScenePanel("step");
  if (focusCard) focusStepCard(sceneId, index + 1, from);
}

export function deleteStepCard(sceneId: string, index: number, focusCard = false) {
  const from = document.activeElement;
  useEditor.getState().removeStep(sceneId, index);
  const next = selectionAfterDelete(index);
  setSceneStepIndex(next);
  undoNote(t("stage.stepDeleted"));
  if (focusCard) focusStepCard(sceneId, next, from);
}
