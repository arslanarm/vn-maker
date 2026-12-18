import { describe, expect, it } from "vitest";
import type { Exit } from "../gen/Exit";
import type { Step } from "../gen/Step";
import { sceneChangeScrub } from "./sceneScrub";

const bg = (id: string) => ({ id, type: "background", asset: "a.png" }) as Step;
const line = (id: string) => ({ id, type: "line", text: "x" }) as Step;
const scene = (id: string, steps: Step[], exit: Exit) => ({ id, steps, exit });
const choice = (...targets: string[]): Exit => ({ type: "choice", options: targets.map((target) => ({ text: target, target })) }) as Exit;

// start → (choice: hall | garden); hall → garden; garden ends; lonely is not reached.
const project = {
  meta: { start_scene: "start" },
  scenes: {
    start: scene("start", [bg("s1"), line("s2"), line("s3")], choice("hall", "garden")),
    hall: scene("hall", [bg("h1"), line("h2")], { type: "goto", scene: "garden" } as Exit),
    garden: scene("garden", [bg("g1"), line("g2"), bg("g3"), line("g4")], { type: "end" } as Exit),
    lonely: scene("lonely", [], { type: "end" } as Exit),
  },
};

describe("sceneChangeScrub", () => {
  it("Scene ends: this scene's last moment into the first scene it leads to", () => {
    expect(sceneChangeScrub(project, "start", "sceneOut")).toEqual({
      from: { scene: "start", step: "s3" },
      to: { scene: "hall", step: "h2" },
      option: 0,
    });
    // A goto has no answer of its own.
    expect(sceneChangeScrub(project, "hall", "sceneOut")).toEqual({
      from: { scene: "hall", step: "h2" },
      to: { scene: "garden", step: "g2" },
      option: undefined,
    });
  });

  it("Scene starts: from the first scene in story order that leads here, through its answer", () => {
    // start reaches garden by its second answer before hall does.
    expect(sceneChangeScrub(project, "garden", "sceneIn")).toEqual({
      from: { scene: "start", step: "s3" },
      to: { scene: "garden", step: "g2" },
      option: 1,
    });
    expect(sceneChangeScrub(project, "hall", "sceneIn")?.from).toEqual({ scene: "start", step: "s3" });
  });

  it("the start scene, or one nothing leads to, comes from the colour", () => {
    expect(sceneChangeScrub(project, "start", "sceneIn")).toEqual({ from: null, to: { scene: "start", step: "s2" } });
    expect(sceneChangeScrub(project, "lonely", "sceneIn")).toEqual({ from: null, to: { scene: "lonely", step: "" } });
  });

  it("an ending scene or a missing one has no scene change", () => {
    expect(sceneChangeScrub(project, "garden", "sceneOut")).toBeNull();
    expect(sceneChangeScrub(project, "nowhere", "sceneIn")).toBeNull();
    const broken = { ...project, scenes: { ...project.scenes, hall: scene("hall", [], { type: "goto", scene: "gone" } as Exit) } };
    expect(sceneChangeScrub(broken, "hall", "sceneOut")).toBeNull();
  });

  it("a scene that leads to itself is not its own way in", () => {
    const loop = { meta: { start_scene: "a" }, scenes: { a: scene("a", [line("a1")], { type: "goto", scene: "a" } as Exit) } };
    expect(sceneChangeScrub(loop, "a", "sceneIn")).toEqual({ from: null, to: { scene: "a", step: "a1" } });
  });
});
