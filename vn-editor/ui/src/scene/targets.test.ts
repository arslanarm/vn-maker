import { describe, expect, it } from "vitest";
import type { Step } from "../gen/Step";
import { nextSceneTargets } from "./moments";
import { sceneStoryOrder } from "./storyOrder";
import { sceneTargets, stepTargets } from "./targets";

const line = { id: "l", type: "line", text: "x" } as Step;
function hotspot(id: string, then: any) {
  return { id, cursor: "pointer", effects: [], once: false, required: false, tooltip: null, hover_image: null, condition: null, area: null, target: null, then };
}
function projectWith(scene: any) {
  return {
    meta: { start_scene: "start" },
    scenes: {
      start: scene,
      goal: { id: "goal", title: "Goal", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } },
    },
  } as any;
}

describe("shared scene target walker", () => {
  it("walks jumps, choice then.goto, hotspot goto in hotspots, views and nested examine steps", () => {
    const nested: Step = {
      id: "h2", type: "hotspots", complete: "all_required",
      hotspots: [hotspot("deep", { goto: "deep" })], views: [],
    } as any;
    const step: Step = {
      id: "h1", type: "hotspots", complete: "all_required",
      hotspots: [hotspot("top", { goto: "top" }), hotspot("ex", { examine: { steps: [nested] } })],
      views: [{ id: "v", hotspots: [hotspot("view", { goto: "viewed" })] }],
    } as any;
    expect(stepTargets(step)).toEqual(["top", "deep", "viewed"]);
    expect(sceneTargets({ steps: [
      { id: "j", type: "jump", to: "jumped" } as any,
      { id: "c", type: "choice", options: [{ label: "a", then: { goto: "chosen" } }, { label: "b", then: "continue" }] } as any,
      step,
    ], exit: { type: "goto", scene: "exited" } })).toEqual(["jumped", "chosen", "top", "deep", "viewed", "exited"]);
  });
  it("story order and where-next both count hotspot goto", () => {
    const scene = {
      id: "start", title: "Start", graph_pos: { x: 0, y: 0 },
      steps: [line, { id: "h", type: "hotspots", complete: "all_required", hotspots: [hotspot("only", { goto: "goal" })] } as any],
      exit: { type: "end" },
    } as any;
    const project = projectWith(scene);
    expect(sceneStoryOrder(project)).toEqual(["start", "goal"]);
    expect(nextSceneTargets(scene)).toEqual(["goal"]);
  });
});
