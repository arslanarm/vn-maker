import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";

export function sceneTargets(scene: Scene): string[] {
  const out: string[] = [];
  const add = (id: string | null | undefined) => { if (id) out.push(id); };
  for (const step of scene.steps as Step[]) {
    if (step.type === "jump") add(step.to);
    else if (step.type === "choice") {
      for (const option of step.options) { if (typeof option.then === "object" && option.then !== null && "goto" in option.then) add(option.then.goto); }
    }
  }
  const exit = scene.exit;
  if (exit.type === "goto") add(exit.scene);
  else if (exit.type === "choice") for (const option of exit.options) add(option.target);
  else if (exit.type === "branch") {
    for (const c of exit.cases) add(c.target);
    add(exit.default);
  }
  return out;
}

export function sceneStoryOrder(project: Pick<Project, "meta" | "scenes">): string[] {
  const scenes = project.scenes as Record<string, Scene>;
  const ids = Object.keys(scenes);
  const order: string[] = [];
  const seen = new Set<string>();
  const start = project.meta.start_scene;
  if (start && scenes[start]) { seen.add(start); order.push(start); }
  for (let i = 0; i < order.length; i += 1) {
    for (const target of sceneTargets(scenes[order[i]])) {
      if (scenes[target] && !seen.has(target)) { seen.add(target); order.push(target); }
    }
  }
  for (const id of ids.sort((a, b) => a.localeCompare(b))) {
    if (!seen.has(id)) order.push(id);
  }
  return order;
}
