import { t } from "../i18n";
import { groupSceneMoments, momentForStep } from "../scene/moments";
import { useEditor } from "../store";
import type { VisualElementHit } from "./types";

/** The line a choice answers, which the game keeps beside the answers. Its
 * words are typed on the line's own moment: a click goes there. */
export function StageQuestion({ sceneId, hit }: { sceneId: string; hit: VisualElementHit | undefined }) {
  const scene = useEditor((state) => state.snapshot?.project.scenes[sceneId]);
  if (!hit || !scene || (hit.scene_id ?? sceneId) !== sceneId) return null;
  const step = scene.steps.findIndex((item) => item.id === hit.step_id);
  if (step < 0) return null;
  const tip = t("stage.question", { n: momentForStep(groupSceneMoments(scene.steps, scene.exit), step) + 1 });
  const { x, y, w, h } = hit.rect;
  return (
    <button
      type="button"
      className="stage-question"
      data-testid="stage-question"
      title={tip}
      aria-label={tip}
      style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
      // Enter and Space press the button; the stage's own keys stay out of it.
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); }}
      onClick={(event) => {
        event.stopPropagation();
        useEditor.getState().setVisualSelectedId(null);
        useEditor.setState({ requestedStep: { sceneId, step }, requestedField: null });
      }}
    />
  );
}
