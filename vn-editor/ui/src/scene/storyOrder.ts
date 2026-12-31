import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import { sceneTargets } from "./targets";
export { sceneTargets } from "./targets";

export function sceneStoryOrder(project: Pick<Project, "meta" | "scenes">): string[] {
  const scenes = project.scenes as Record<string, Scene>;
  const ids = Object.keys(scenes);
  const has = (id: string) => Object.prototype.hasOwnProperty.call(scenes, id);
  const order: string[] = [];
  const seen = new Set<string>();
  const start = project.meta.start_scene;
  if (start && has(start)) { seen.add(start); order.push(start); }
  for (let i = 0; i < order.length; i += 1) {
    for (const target of sceneTargets(scenes[order[i]])) {
      if (has(target) && !seen.has(target)) { seen.add(target); order.push(target); }
    }
  }
  for (const id of ids.sort((a, b) => a.localeCompare(b))) {
    if (!seen.has(id)) order.push(id);
  }
  return order;
}
