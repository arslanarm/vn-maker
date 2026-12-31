import { askConfirm } from "../confirm";
import type { Project } from "../gen/Project";
import { t } from "../i18n";
import { useEditor } from "../store";
import { sceneReferences } from "./model";

/** Why a scene can't be deleted, or null. */
export function deleteSceneRefusal(project: Project, sceneId: string): string | null {
  return sceneId === project.meta.start_scene ? t("scene.deleteStartFirst") : null;
}

/** "Delete scene", from the Scene screen and from the Map: asks first when
 * other scenes lead here. `keep` goes into the same edit. */
export async function askDeleteScene(sceneId: string, keep?: (project: Project) => Project): Promise<void> {
  const project = useEditor.getState().snapshot?.project;
  const scene = project?.scenes[sceneId];
  if (!project || !scene) return;
  const references = sceneReferences(project, sceneId);
  if (references.length > 0 && !(await askConfirm({
    title: t("scene.deleteQuestion", { scene: scene.title || scene.id }),
    message: t("scene.deleteConfirm", { references: references.join("\n") }),
    action: t("scene.delete"),
    danger: true,
  }))) return;
  useEditor.getState().deleteScene(sceneId, keep);
}
