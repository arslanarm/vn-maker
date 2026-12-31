import type { Project } from "../gen/Project";
import { updateScene } from "../scene/model";
import { isUnplaced, SCENE_NODE_SIZE, type GraphPosition } from "./layout";

export interface Box { x: number; y: number; w: number; h: number }

const touch = (a: Box, b: Box, gap = 0) =>
  a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

/** Writes down where the Map shows the cards nobody has placed. They are laid
 * out by the arrows, so any new arrow or scene would move them from under the
 * hand (#ir83228z). Goes into the same edit, so Undo takes it back too. */
export function pinPlaces(project: Project, shown: Record<string, GraphPosition>): Project {
  return Object.keys(project.scenes).reduce((next, id) => {
    const at = shown[id];
    if (!at || !isUnplaced(project.scenes[id].graph_pos)) return next;
    // (0, 0) means "not placed": the corner itself is a hair beside it.
    const graph_pos = isUnplaced(at) ? { x: 0.5, y: 0 } : { x: at.x, y: at.y };
    return updateScene(next, id, (scene) => ({ ...scene, graph_pos }));
  }, project);
}

/** Room for a new card: the free place nearest to the middle of `area`, or
 * under all the cards when there is none in it. */
export function freePlace(area: Box, taken: readonly Box[], gap = 24): GraphPosition {
  const { width: w, height: h } = SCENE_NODE_SIZE;
  const middle = { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2 };
  let best: GraphPosition | null = null;
  let nearest = Infinity;
  const step = Math.max(20, area.w / 60, area.h / 60);
  const reach = (side: number, size: number) => Math.floor(Math.max(0, side - size) / 2 / step);
  for (let i = -reach(area.w, w); i <= reach(area.w, w); i += 1) {
    for (let j = -reach(area.h, h); j <= reach(area.h, h); j += 1) {
      const at = { x: middle.x + i * step, y: middle.y + j * step };
      const far = Math.hypot(i, j);
      if (far >= nearest || at.x < area.x || at.y < area.y || at.x + w > area.x + area.w || at.y + h > area.y + area.h) continue;
      if (taken.some((box) => touch({ ...at, w, h }, box, gap))) continue;
      best = at;
      nearest = far;
    }
  }
  best ??= taken.length
    ? { x: Math.min(...taken.map((box) => box.x)), y: Math.max(...taken.map((box) => box.y + box.h)) + gap }
    : middle;
  const at = { x: Math.round(best.x), y: Math.round(best.y) };
  return isUnplaced(at) ? { x: 1, y: 0 } : at;
}

/** How far the Map has to move to show a card whole: not at all when it is
 * seen whole already. `area` is what is clear of the bars over the Map. */
export function shiftToShow(card: Box, map: Box, covers: readonly Box[], area: Box): GraphPosition {
  const inside = card.x >= map.x && card.y >= map.y && card.x + card.w <= map.x + map.w && card.y + card.h <= map.y + map.h;
  if (inside && !covers.some((cover) => touch(card, cover))) return { x: 0, y: 0 };
  const along = (at: number, size: number, from: number, room: number) =>
    at < from || size > room ? from - at : Math.min(0, from + room - at - size);
  return { x: along(card.x, card.w, area.x, area.w), y: along(card.y, card.h, area.y, area.h) };
}
