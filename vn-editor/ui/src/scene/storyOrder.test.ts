import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { sceneStoryOrder, sceneTargets } from "./storyOrder";

function project(): Project {
  return {
    meta: { start_scene: "start" },
    scenes: {
      orphan: { id: "orphan", title: "Orphan", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } },
      hall: { id: "hall", title: "Hall", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } },
      roof: { id: "roof", title: "Roof", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "goto", scene: "hall" } },
      start: {
        id: "start", title: "Start", graph_pos: { x: 0, y: 0 },
        steps: [
          { id: "c", type: "choice", options: [{ label: "a", then: { goto: "roof" } }, { label: "b", then: { word: "continue" } }] } as any,
        ],
        exit: { type: "branch", cases: [{ condition: {} as any, target: "hall" }], default: "roof" },
      },
      second: { id: "second", title: "Second", graph_pos: { x: 0, y: 0 }, steps: [{ id: "j", type: "jump", to: "orphan" } as any], exit: { type: "end" } },
    },
  } as unknown as Project;
}

describe("scenes in story order", () => {
  it("collects goto/choice/branch/jump targets", () => {
    const p = project();
    expect(sceneTargets(p.scenes.roof)).toEqual(["hall"]);
    expect(sceneTargets(p.scenes.start)).toEqual(["roof", "hall", "roof"]);
  });
  it("does BFS from the start scene and puts unreachable scenes last", () => {
    const p = project();
    const order = sceneStoryOrder(p);
    expect(order.slice(0, 3)).toEqual(["start", "roof", "hall"]);
    expect(order.slice(3)).toEqual(["orphan", "second"]);
  });
  it("honours a non-alphabetical start and ignores missing start/targets", () => {
    const p = project();
    p.meta.start_scene = "roof";
    expect(sceneStoryOrder(p).slice(0, 2)).toEqual(["roof", "hall"]);
    p.meta.start_scene = "missing";
    expect(sceneStoryOrder(p)[0]).toBe("hall");
  });
});
