import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { connectScenes } from "../scene/model";
import { arrangeNodes, isUnplaced, SCENE_NODE_SIZE } from "./layout";
import { freePlace, pinPlaces, shiftToShow } from "./places";

const project = (places: Record<string, { x: number; y: number }>): Project => ({
  meta: { start_scene: "a", variables: [] },
  characters: {},
  scenes: Object.fromEntries(Object.entries(places).map(([id, graph_pos]) =>
    [id, { id, title: id, graph_pos, steps: [], exit: { type: "end" } }])),
}) as unknown as Project;
const drawn = (of: Project) => arrangeNodes(
  Object.values(of.scenes).map((scene) => ({ id: scene.id, position: scene.graph_pos, manual: !isUnplaced(scene.graph_pos) })),
  Object.values(of.scenes).flatMap((scene) => scene.exit.type === "goto" ? [{ id: scene.id, source: scene.id, target: scene.exit.scene }] : []),
  "a",
);

describe("pinPlaces", () => {
  it("keeps every card where it was when an arrow appears", () => {
    const none = { x: 0, y: 0 };
    const before = project({ a: none, b: none, c: none, d: { x: 900, y: 40 } });
    const shown = drawn(before);
    const linked = connectScenes(before, "a", "c").project;
    expect(drawn(linked)).not.toEqual(shown);
    expect(drawn(pinPlaces(linked, shown))).toEqual(shown);
    expect(pinPlaces(linked, shown).scenes.d.graph_pos).toBe(before.scenes.d.graph_pos);
  });

  it("changes nothing when all are placed, and places a card shown in the corner", () => {
    const placed = project({ a: { x: 5, y: 5 } });
    expect(pinPlaces(placed, { a: { x: 70, y: 70 } })).toBe(placed);
    expect(isUnplaced(pinPlaces(project({ a: { x: 0, y: 0 } }), { a: { x: 0, y: 0 } }).scenes.a.graph_pos)).toBe(false);
  });
});

describe("freePlace", () => {
  const size = { w: SCENE_NODE_SIZE.width, h: SCENE_NODE_SIZE.height };
  const area = { x: 0, y: 0, w: 1000, h: 600 };

  it("takes the middle, or the nearest place clear of the cards", () => {
    const middle = freePlace(area, []);
    expect(middle).toEqual({ x: 390, y: 210 });
    const at = freePlace(area, [{ ...middle, ...size }]);
    expect(Math.abs(at.x - middle.x) >= size.w || Math.abs(at.y - middle.y) >= size.h).toBe(true);
    expect(at.x >= 0 && at.y >= 0 && at.x + size.w <= 1000 && at.y + size.h <= 600).toBe(true);
  });

  it("goes under the cards when the area is full, and never to the unplaced corner", () => {
    expect(freePlace(area, [{ x: -10, y: -10, w: 1100, h: 700 }])).toEqual({ x: -10, y: 714 });
    expect(isUnplaced(freePlace({ x: 0, y: 0, ...size }, []))).toBe(false);
  });
});

describe("shiftToShow", () => {
  const map = { x: 0, y: 0, w: 1000, h: 600 };
  const area = { x: 8, y: 50, w: 676, h: 542 };
  const covers = [{ x: 0, y: 0, w: 400, h: 42 }, { x: 684, y: 16, w: 300, h: 400 }];
  const show = (x: number, y: number, w = 220, h = 180) => shiftToShow({ x, y, w, h }, map, covers, area);

  it("leaves a card that is seen whole, also past the edge of the clear area", () => {
    expect(show(300, 200)).toEqual({ x: 0, y: 0 });
    expect(show(420, 2)).toEqual({ x: 0, y: 0 });
    expect(show(760, 418)).toEqual({ x: 0, y: 0 });
  });

  it("moves no further than needed", () => {
    expect(show(600, 200)).toEqual({ x: -136, y: 0 });
    expect(show(-50, 500)).toEqual({ x: 58, y: -88 });
    expect(show(100, 20)).toEqual({ x: 0, y: 30 });
    expect(show(100, 100, 900, 100)).toEqual({ x: -92, y: 0 });
  });
});
