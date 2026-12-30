import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { inFrontAt, setInFront } from "./inFront";
import { dropOnMoment, placeCharacter } from "./storyElements";
import { USUAL_PLACE } from "./storyPlacement";

const show = (id: string, expression = "calm", more: object = {}) =>
  ({ type: "show", id, character: "a", expression, position: "center", ...more }) as Extract<Step, { type: "show" }>;
const line = (id: string) => ({ type: "line", id, text: "Hi" }) as Step;
const now = { expression: "calm", place: USUAL_PLACE };

function story(scenes: Record<string, { steps: Step[]; exit?: unknown }>): Project {
  return {
    meta: { start_scene: Object.keys(scenes)[0] },
    characters: {},
    scenes: Object.fromEntries(Object.entries(scenes).map(([id, { steps, exit = { type: "end" } }]) => [id, { id, title: id, steps, exit }])),
  } as unknown as Project;
}
const one = (...steps: Step[]) => story({ s: { steps } });
const stepsOf = (edit: { project: Project } | null, scene = "s") => edit!.project.scenes[scene]!.steps;
describe("a new step for a character who may be here", () => {
  it("keeps the layer: emotion, place and size", () => {
    const p = one(show("s1"), line("l1"), line("l2"));
    const face = dropOnMoment(p, "s", 2, { kind: "character", character: "a", expression: "happy", asset: "h.png" }, now.place);
    expect(stepsOf(face)[2]).toMatchObject({ type: "show", expression: "happy", keep_layer: true });
    const moved = placeCharacter(p, "s", 2, "a", "calm", { x: 0.2, y: 1, scale: 1.5 });
    expect(stepsOf(moved)[2]).toMatchObject({ keep_layer: true, scale: 1.5 });
  });

  it("has no mark on a first appearance or after leaving", () => {
    expect(stepsOf(placeCharacter(one(line("l1")), "s", 0, "a", "calm", now.place))[0]).not.toHaveProperty("keep_layer");
    const left = one(show("s1"), line("l1"), { type: "hide", id: "h", character: "a" }, line("l2"), line("l3"));
    expect(stepsOf(placeCharacter(left, "s", 4, "a", "calm", now.place))[4]).not.toHaveProperty("keep_layer");
  });

  it("an edit of a step that is there neither adds nor drops the mark", () => {
    const old = one(show("s1"), line("l1"), show("s2", "happy"), line("l2"));
    expect(stepsOf(placeCharacter(old, "s", 3, "a", "happy", { x: 0.1, y: 1, scale: 1 }))[2]).not.toHaveProperty("keep_layer");
    const marked = one(show("s1"), line("l1"), show("s2", "happy", { keep_layer: true }), line("l2"));
    expect(stepsOf(placeCharacter(marked, "s", 3, "a", "happy", { x: 0.1, y: 1, scale: 1 }))[2]).toMatchObject({ keep_layer: true });
  });
});

describe("«Поверх остальных»", () => {
  it("is not there for someone who comes in at this moment", () => {
    expect(inFrontAt(one(show("s1"), line("l1")), "s", 1, "a")).toBeNull();
  });

  it("is on for an old step, off for a marked one and without a step", () => {
    expect(inFrontAt(one(show("s1"), line("l1"), show("s2", "happy"), line("l2")), "s", 3, "a")).toBe(true);
    expect(inFrontAt(one(show("s1"), line("l1"), show("s2", "happy", { keep_layer: true }), line("l2")), "s", 3, "a")).toBe(false);
    expect(inFrontAt(one(show("s1"), line("l1"), line("l2")), "s", 2, "a")).toBe(false);
  });

  it("sets and drops the mark on a step that changes something", () => {
    const old = one(show("s1"), line("l1"), show("s2", "happy"), line("l2"));
    const off = setInFront(old, "s", 3, "a", false, now);
    expect(stepsOf(off)[2]).toEqual(show("s2", "happy", { keep_layer: true }));
    expect(setInFront(off!.project, "s", 3, "a", true, now)!.project).toEqual(old);
    expect(setInFront(old, "s", 3, "a", true, now)).toBeNull();
  });

  it("adds a step with the same look, and takes it away again", () => {
    const p = one(show("s1"), line("l1"), line("l2"));
    const on = setInFront(p, "s", 2, "a", true, now)!;
    expect(on.stepIndex).toBe(3);
    expect(stepsOf(on)[2]).toEqual(show("", "calm", { id: expect.any(String) }));
    const off = setInFront(on.project, "s", on.stepIndex, "a", false, now)!;
    expect(off.project).toEqual(p);
    expect(off.stepIndex).toBe(2);
  });

  it("keeps a same-look step that has an animation of its own", () => {
    for (const key of ["transition", "move_transition", "expression_transition"]) {
      const p = one(show("s1"), line("l1"), show("s2", "calm", { [key]: { kind: "fade" } }), line("l2"));
      expect(stepsOf(setInFront(p, "s", 3, "a", false, now))[2]).toMatchObject({ id: "s2", keep_layer: true });
    }
  });

  it("keeps the step at a fork the character reaches in different ways", () => {
    const fork = (other: Step[]) => story({
      s: { steps: [line("q")], exit: { type: "choice", options: [{ target: "x" }, { target: "y" }] } },
      x: { steps: [show("x1")], exit: { type: "goto", scene: "m" } },
      y: { steps: other, exit: { type: "goto", scene: "m" } },
      m: { steps: [show("m1"), line("l1")] },
    });
    for (const other of [[show("y1", "happy")], [show("y1", "calm", { position: "left" })], []]) {
      expect(stepsOf(setInFront(fork(other), "m", 1, "a", false, now), "m")[0]).toMatchObject({ id: "m1", keep_layer: true });
    }
    expect(stepsOf(setInFront(fork([show("y1")]), "m", 1, "a", false, now), "m")).toEqual([line("l1")]);
  });

  it("never takes a whole moment away", () => {
    const p = one(show("s1"), line("l1"), show("s2"));
    expect(stepsOf(setInFront(p, "s", 2, "a", false, now))[2]).toMatchObject({ id: "s2", keep_layer: true });
  });
});
