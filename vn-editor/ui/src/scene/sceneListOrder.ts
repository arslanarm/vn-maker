/** The order the editor lists scenes in: as they were made, a new one last
 * (#8w93cge4). It lives in the project's open-ended hints (`meta.ui`); a
 * project without it starts from the story's order and keeps that from the
 * first edit that would change it. Pure. */
import type { Project } from "../gen/Project";
import { sceneStoryOrder } from "./storyOrder";

const KEY = "scene_order";
type Scenes = Pick<Project, "meta" | "scenes">;
/** Not `in`: "toString" is in every object, and the hint may hold anything. */
const has = (project: Scenes, id: string) => Object.prototype.hasOwnProperty.call(project.scenes, id);

function kept(project: Scenes): string[] | null {
  const order = project.meta.ui?.[KEY];
  return Array.isArray(order) ? [...new Set(order.filter((id): id is string => typeof id === "string" && has(project, id)))] : null;
}

export function sceneListOrder(project: Scenes): string[] {
  const order = kept(project);
  const story = sceneStoryOrder(project);
  if (!order) return story;
  return [...order, ...story.filter((id) => !order.includes(id))];
}

/** `after` with its scenes in the order they had in `before`, new ones last.
 * The order is written down only when it would come out different. */
export function keepSceneOrder<P extends Scenes>(before: Scenes, after: P): P {
  if (before.scenes === after.scenes && before.meta === after.meta) return after;
  const old = sceneListOrder(before);
  const order = [...old.filter((id) => has(after, id)), ...Object.keys(after.scenes).filter((id) => !old.includes(id))];
  const now = sceneListOrder(after);
  if (order.every((id, at) => now[at] === id)) return after;
  return { ...after, meta: { ...after.meta, ui: { ...after.meta.ui, [KEY]: order } } };
}
