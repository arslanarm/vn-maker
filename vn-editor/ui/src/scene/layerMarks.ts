import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";

const marked = (step: Step) => step.type === "show" && step.keep_layer === true;

export function hasLayerMarks(project: Project): boolean {
  return Object.values(project.scenes).some((scene) => scene?.steps.some(marked));
}

/** The project as a player from before `sprite_layer_version` can read it:
 * for the preview's copy only. The same object when there is nothing to drop. */
export function withoutLayerMarks(project: Project): Project {
  if (!hasLayerMarks(project)) return project;
  const scenes: Project["scenes"] = {};
  for (const [id, scene] of Object.entries(project.scenes)) {
    scenes[id] = scene && {
      ...scene,
      steps: scene.steps.map((step) => {
        if (step.type !== "show" || step.keep_layer === undefined) return step;
        const { keep_layer: _mark, ...rest } = step;
        return rest;
      }),
    };
  }
  return { ...project, scenes };
}
