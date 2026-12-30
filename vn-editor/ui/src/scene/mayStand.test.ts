import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { hasLayerMarks, withoutLayerMarks } from "./layerMarks";
import { ABSENT, looksBefore, lookOf, mayStandBefore } from "./mayStand";
import { createStep, duplicateStep, moveStep, reorderStep } from "./model";

const show = (character: string, expression = "calm", more: object = {}) =>
  ({ type: "show", id: `${character}_${expression}`, character, expression, position: "center", ...more }) as Extract<Step, { type: "show" }>;
const hide = (character: string) => ({ type: "hide", id: `hide_${character}`, character }) as Step;
const line = { type: "line", id: "l", text: "Hi" } as Step;
const jump = (to: string, when?: unknown) => ({ type: "jump", id: `j_${to}`, to, ...(when ? { when } : {}) }) as Step;
const goto = (scene: string) => ({ type: "goto", scene });
const end = { type: "end" };

function story(scenes: Record<string, { steps?: Step[]; exit?: unknown }>, start = Object.keys(scenes)[0]): Project {
  return {
    meta: { start_scene: start, variables: [] },
    characters: { a: { id: "a", expressions: { calm: "a.png" } } },
    scenes: Object.fromEntries(Object.entries(scenes).map(([id, { steps = [], exit = end }]) => [id, { id, title: id, steps, exit }])),
  } as unknown as Project;
}
const stands = (project: Project, scene: string, at = 0, who = "a") => mayStandBefore(project, scene, at, who);

describe("who may be on the stage", () => {
  it("follows the scene's own steps", () => {
    const p = story({ s: { steps: [line, show("a"), line, hide("a"), line] } });
    expect([0, 1, 2, 3, 4, 5].map((at) => stands(p, "s", at))).toEqual([false, false, true, true, false, false]);
  });

  it("comes over by every kind of way into the scene", () => {
    const choice = { type: "choice", id: "c", options: [{ label: "x", then: { goto: "t" } }, { label: "y", then: "continue" }] } as Step;
    const zones = { type: "hotspots", id: "h", hotspots: [{ id: "z", then: { goto: "t" } }] } as unknown as Step;
    const views = { type: "hotspots", id: "h", views: [{ id: "v", hotspots: [{ id: "z", then: { goto: "t" } }] }] } as unknown as Step;
    for (const steps of [[show("a"), jump("t")], [show("a"), jump("t", { var: "x" })], [show("a"), choice], [show("a"), zones], [show("a"), views]]) {
      expect(stands(story({ s: { steps }, t: {} }), "t")).toBe(true);
    }
    const branch = { type: "branch", cases: [{ when: {}, target: "t" }], default: "s" };
    const answers = { type: "choice", options: [{ text: "x", target: "t" }] };
    for (const exit of [goto("t"), branch, answers]) {
      expect(stands(story({ s: { steps: [show("a")], exit }, t: {} }), "t")).toBe(true);
    }
  });

  it("takes the stage of the moment of the jump, not of the scene's end", () => {
    expect(stands(story({ s: { steps: [jump("t", { var: "x" }), show("a")] }, t: {} }), "t")).toBe(false);
    expect(stands(story({ s: { steps: [show("a"), jump("t", { var: "x" }), hide("a")], exit: goto("u") }, t: {}, u: {} }), "t")).toBe(true);
    expect(stands(story({ s: { steps: [show("a"), jump("t", { var: "x" }), hide("a")], exit: goto("u") }, t: {}, u: {} }), "u")).toBe(false);
    // Nothing plays after a jump that is always taken.
    expect(stands(story({ s: { steps: [jump("t"), show("a")], exit: goto("u") }, t: {}, u: {} }), "u")).toBe(false);
  });

  it("one path of several is enough, through scenes that don't touch the character", () => {
    const p = story({ s: { exit: { type: "choice", options: [{ target: "x" }, { target: "y" }] } }, x: { steps: [show("a")], exit: goto("m") }, y: { exit: goto("m") }, m: { exit: goto("n") }, n: {} });
    expect(stands(p, "n")).toBe(true);
    expect(looksBefore(p, "n", 0, "a")).toEqual(new Set([lookOf(show("a")), ABSENT]));
  });

  it("settles in loops, also in those nothing leads into", () => {
    const loop = story({ s: { exit: goto("a1") }, a1: { exit: goto("b1") }, b1: { steps: [line, show("a")], exit: goto("a1") } });
    expect([stands(loop, "s"), stands(loop, "a1"), stands(loop, "b1")]).toEqual([false, true, true]);
    const apart = story({ s: {}, x: { steps: [show("a")], exit: goto("y") }, y: { exit: goto("x") } });
    expect([stands(apart, "s"), stands(apart, "x"), stands(apart, "y")]).toEqual([false, true, true]);
    expect(stands(story({ s: { steps: [line, show("a")], exit: goto("s") } }), "s")).toBe(true);
  });

  it("survives a way into a scene that is not there", () => {
    expect(stands(story({ s: { steps: [show("a")], exit: goto("gone") } }), "s")).toBe(false);
    expect(stands(story({ s: {} }), "gone")).toBe(false);
  });

  it("sees an edit of an earlier scene", () => {
    const before = story({ s: { steps: [show("a")], exit: goto("t") }, t: {} });
    expect(stands(before, "t")).toBe(true);
    const after = { ...before, scenes: { ...before.scenes, s: { ...before.scenes.s!, steps: [] } } };
    expect(stands(after, "t")).toBe(false);
  });

  it("is worked out once per change of the project", () => {
    let reads = 0;
    const p = story({ s: { steps: [show("a")], exit: goto("t") }, t: {} });
    const steps = p.scenes.s!.steps;
    Object.defineProperty(p.scenes.s!, "steps", { get: () => { reads += 1; return steps; } });
    for (let i = 0; i < 20; i += 1) stands(p, "t");
    expect(reads).toBe(1);
  });
});

describe("the mark on steps", () => {
  it("a new step from a menu gets it only for someone who may be here", () => {
    const p = story({ s: { steps: [line, show("a"), line] } });
    expect(createStep("show", p, p.scenes.s!, 1)).not.toHaveProperty("keep_layer");
    expect(createStep("show", p, p.scenes.s!, 3)).toMatchObject({ keep_layer: true });
  });

  it("goes along when a step is copied or moved", () => {
    const marked = show("a", "happy", { keep_layer: true });
    const scene = story({ s: { steps: [show("a"), marked, line] } }).scenes.s!;
    const copy = duplicateStep(scene, 1).steps;
    expect(copy.filter((step) => step.type === "show" && step.keep_layer)).toHaveLength(2);
    expect(moveStep(scene, 1, 1).steps[2]).toEqual(marked);
    expect(reorderStep(scene, 1, 0).steps[0]).toEqual(marked);
    expect(moveStep(scene, 0, 1).steps[1]).not.toHaveProperty("keep_layer");
  });

  it("is dropped from the copy for an older player, the project stays", () => {
    const p = story({ s: { steps: [show("a"), show("a", "happy", { keep_layer: true })] }, t: {} });
    const copy = withoutLayerMarks(p);
    expect(hasLayerMarks(p)).toBe(true);
    expect(JSON.stringify(copy)).not.toContain("keep_layer");
    expect(copy.scenes.t).toEqual(p.scenes.t);
    expect(withoutLayerMarks(copy)).toBe(copy);
  });
});
