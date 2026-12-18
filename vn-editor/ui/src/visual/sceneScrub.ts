// Which scene change the "Scene starts" / "Scene ends" chips scrub on the
// stage (`scene_transition_scrub_version`). Pure: the player builds both
// moments settled and resolves the transition as in play.
//
// - "Scene ends" on S: S's last moment → the first scene S's exit leads to,
//   at its first moment (through the first answer that leads there).
// - "Scene starts" on S: the first scene in story order whose exit leads to
//   S, at its last moment → S's first moment. Nothing leads to S (the start
//   scene): from the theme's transition colour.

import type { Exit } from "../gen/Exit";
import type { Step } from "../gen/Step";
import { firstMomentStep, groupSceneMoments, stepForMoment } from "../scene/moments";
import { sceneStoryOrder } from "../scene/storyOrder";
import { exitTargets } from "../scene/targets";

export interface SceneSide {
  scene: string;
  /** The step of the moment shown ("" when the scene has no steps). */
  step: string;
}

export interface SceneChangeScrub {
  /** null: from the theme's transition colour. */
  from: SceneSide | null;
  to: SceneSide;
  /** The answer of `from`'s choice exit that leads to `to`. */
  option?: number;
}

type SceneLike = { id: string; steps: Step[]; exit: Exit };
type ProjectLike = { meta: { start_scene: string }; scenes: Record<string, SceneLike> };

/** The step whose still is the scene's first or last moment, as its card shows it. */
function momentStep(scene: SceneLike, last: boolean): string {
  if (scene.steps.length === 0) return "";
  if (!last) return scene.steps[firstMomentStep(scene)]?.id ?? "";
  const moments = groupSceneMoments(scene.steps, scene.exit);
  return scene.steps[stepForMoment(moments, moments.length - 1)]?.id ?? "";
}

function optionTo(exit: Exit, target: string): number | undefined {
  if (exit.type !== "choice") return undefined;
  const index = exit.options.findIndex((option) => option.target === target);
  return index >= 0 ? index : undefined;
}

export function sceneChangeScrub(project: ProjectLike, sceneId: string, kind: "sceneIn" | "sceneOut"): SceneChangeScrub | null {
  const scene = project.scenes[sceneId];
  if (!scene) return null;
  if (kind === "sceneOut") {
    const target = exitTargets(scene.exit).find((id) => project.scenes[id]);
    if (!target) return null;
    return {
      from: { scene: sceneId, step: momentStep(scene, true) },
      to: { scene: target, step: momentStep(project.scenes[target], false) },
      option: optionTo(scene.exit, target),
    };
  }
  const to = { scene: sceneId, step: momentStep(scene, false) };
  const source = sceneStoryOrder(project as never).find((id) => id !== sceneId && project.scenes[id] && exitTargets(project.scenes[id].exit).includes(sceneId));
  if (!source) return { from: null, to };
  const before = project.scenes[source];
  return { from: { scene: source, step: momentStep(before, true) }, to, option: optionTo(before.exit, sceneId) };
}
