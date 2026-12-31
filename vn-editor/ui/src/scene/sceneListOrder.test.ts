import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { keepSceneOrder, sceneListOrder } from "./sceneListOrder";

const scene = (id: string, to?: string) => ({ id, title: id, graph_pos: { x: 0, y: 0 }, steps: [], exit: to ? { type: "goto", scene: to } : { type: "end" } });
const project = (scenes: ReturnType<typeof scene>[], start = "start") =>
  ({ meta: { start_scene: start }, characters: {}, scenes: Object.fromEntries(scenes.map((one) => [one.id, one])) }) as unknown as Project;

describe("the list of scenes keeps its order", () => {
  it("a project without one is listed in story order, and a new ending does not move its scenes", () => {
    const before = project([scene("start", "b"), scene("a"), scene("b")]);
    expect(sceneListOrder(before)).toEqual(["start", "b", "a"]);
    const after = keepSceneOrder(before, project([scene("start", "a"), scene("a"), scene("b")]));
    expect(sceneListOrder(after)).toEqual(["start", "b", "a"]);
  });
  it("a new scene goes last, also when the story leads to it, and a deleted one leaves no gap", () => {
    const one = project([scene("start"), scene("park")]);
    const two = keepSceneOrder(one, project([scene("start"), scene("cafe"), scene("park")]));
    expect(sceneListOrder(two)).toEqual(["start", "park", "cafe"]);
    const led = keepSceneOrder(two, { ...two, scenes: { ...two.scenes, start: scene("start", "cafe") as never } });
    expect(sceneListOrder(led)).toEqual(["start", "park", "cafe"]);
    const { park: _park, ...left } = led.scenes as Record<string, never>;
    expect(sceneListOrder(keepSceneOrder(led, { ...led, scenes: left }))).toEqual(["start", "cafe"]);
  });
  it("another start scene stays where it is", () => {
    const before = project([scene("start"), scene("a")]);
    const after = keepSceneOrder(before, { ...before, meta: { ...before.meta, start_scene: "a" } });
    expect(sceneListOrder(after)).toEqual(["start", "a"]);
  });
  it("an edit that moves nothing writes nothing", () => {
    const before = project([scene("start", "a"), scene("a")]);
    const after = project([{ ...scene("start", "a"), title: "New" }, scene("a")]);
    expect(keepSceneOrder(before, after)).toBe(after);
  });
  it("a damaged order never breaks the list, and is not written back", () => {
    const plain = project([scene("start", "b"), scene("a"), scene("b")]);
    const damaged = (scene_order: unknown) => ({ ...plain, meta: { ...plain.meta, ui: { scene_order } } }) as unknown as Project;
    const story = ["start", "b", "a"];
    for (const value of [null, 7, "a", {}, { 0: "a" }, [], [7, null, ["a"]], ["gone"], ["toString", "constructor", "__proto__"]]) {
      expect(sceneListOrder(damaged(value)), JSON.stringify(value)).toEqual(story);
    }
    const mixed = damaged(["toString", "a", "gone", "a", 7, "start"]);
    expect(sceneListOrder(mixed)).toEqual(["a", "start", "b"]);
    const after = keepSceneOrder(mixed, { ...mixed, scenes: { ...mixed.scenes, new: scene("new", "toString") as never, about: scene("about") as never } });
    expect(after.meta.ui?.scene_order).toEqual(["a", "start", "b", "new", "about"]);
    expect(sceneListOrder(after)).toEqual(["a", "start", "b", "new", "about"]);
  });
  it("a way out to a scene that is only an object's own word is no scene", () => {
    expect(sceneListOrder(project([scene("start", "toString"), scene("a")]))).toEqual(["start", "a"]);
  });
});
