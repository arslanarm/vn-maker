import { describe, expect, it } from "vitest";
import type { Step } from "../gen/Step";
import type { Project } from "../gen/Project";
import { askedStep, keepSelectedStep, putHere, takenOffStage } from "./selectedStep";

const show = (id: string): Step => ({ type: "show", id, character: id, expression: "calm", position: "center" });
const line = (id: string): Step => ({ type: "line", id, text: "Hi" });
const bg: Step = { type: "background", id: "bg", asset: "day.png" };

/** The id selected after the change; `selected` is an id of `before`. */
const kept = (before: Step[], selected: string, after: Step[]) =>
  after[keepSelectedStep(before, before.findIndex((step) => step.id === selected), after)]?.id;

describe("the selected step after a change (#uigudbxq)", () => {
  it("Undo of an added character goes back to the last step left, Redo shows it again", () => {
    const one = [bg, show("mira")];
    const two = [bg, show("mira"), show("anna")];
    expect(kept(two, "anna", one)).toBe("mira");
    expect(kept(one, "mira", two)).toBe("anna");
    expect(keepSelectedStep([bg], 0, [])).toBe(0);
    expect(keepSelectedStep([], 0, [bg])).toBe(0);
  });

  it("stays on the same step when steps come, go or move around it", () => {
    const steps = [bg, line("a"), show("mira"), line("b")];
    expect(kept(steps, "b", [line("a"), show("mira"), line("b")])).toBe("b");
    expect(kept(steps, "b", [bg, line("b"), line("a"), show("mira")])).toBe("b");
    expect(kept(steps, "bg", [line("new"), ...steps])).toBe("bg");
    expect(kept(steps, "a", [bg, line("a"), line("split"), show("mira"), line("b")])).toBe("a");
  });

  it("a removed step gives way to the last one left of its moment", () => {
    const steps = [line("a"), show("mira"), show("anna"), line("b")];
    expect(kept(steps, "b", steps.slice(0, 3))).toBe("anna");
    // Not at the end of the moment: that step's own card was selected.
    expect(kept(steps, "mira", [line("a"), show("anna"), line("b")])).toBe("b");
    expect(kept(steps, "anna", [line("a"), show("mira"), line("b")])).toBe("b");
    // The whole moment is gone: the one before it.
    expect(kept(steps, "b", [line("a")])).toBe("a");
    expect(kept([line("a"), line("b")], "a", [line("b")])).toBe("b");
  });

  it("keeps the card when its step is replaced in place", () => {
    expect(kept([line("a"), line("b"), line("c")], "b", [line("a"), line("x"), line("c")])).toBe("x");
  });

  it("always gives a step that exists, also from an index past the end", () => {
    const all = [bg, line("a"), show("mira"), line("b"), show("anna")];
    for (let from = 0; from <= all.length; from += 1)
      for (let to = 1; to <= all.length; to += 1)
        for (let index = 0; index <= from + 1; index += 1) {
          const next = keepSelectedStep(all.slice(0, from), index, all.slice(all.length - to));
          expect(next).toBeGreaterThanOrEqual(0);
          expect(next).toBeLessThan(to);
        }
  });
});

describe("what the player is asked for (#uigudbxq)", () => {
  it("names no step only for an empty scene or the choice a scene ends with", () => {
    expect(askedStep([bg], bg, false)).toEqual({ step: "bg" });
    expect(askedStep([], undefined, false)).toEqual({});
    expect(askedStep([bg], undefined, true)).toEqual({});
    expect(askedStep([bg], undefined, false)).toBeUndefined();
  });
});

describe("the selected thing after a change (#7sqvr5up)", () => {
  const at = (steps: Step[], index = steps.length - 1, exit = false, options: string[] = []) => ({
    project: {
      scenes: { s: { id: "s", steps, exit: options.length ? { type: "choice", options: options.map((text) => ({ text, target: "s" })) } : { type: "end" } } },
    } as unknown as Project,
    sceneId: "s",
    stepIndex: index,
    exit,
  });
  const insert = (id: string): Step => ({ type: "insert_show", id, insert: "map", asset: "map.png" }) as unknown as Step;
  const choice = (id: string, ...labels: string[]): Step => ({ type: "choice", id, options: labels.map((label) => ({ label, then: "continue" })) }) as unknown as Step;

  it("goes with a character, an insert, a line and an answer the change took out", () => {
    expect(takenOffStage("game.sprite.mira", at([bg, show("mira")]), at([bg]))).toBe(true);
    expect(takenOffStage("game.scene_insert.map", at([bg, insert("i")]), at([bg]))).toBe(true);
    expect(takenOffStage("game.dialogue.text", at([line("a"), line("b")]), at([line("a")]))).toBe(true);
    expect(takenOffStage("game.choice.1", at([choice("c", "x", "y")]), at([choice("c", "x")]))).toBe(true);
    expect(takenOffStage("game.choice.0", at([bg, choice("c", "x")]), at([bg]))).toBe(true);
    expect(takenOffStage("game.choice.1", at([bg], 0, true, ["x", "y"]), at([bg], 0, true, ["x"]))).toBe(true);
  });

  it("stays while the thing is there, whatever else changed", () => {
    expect(takenOffStage("game.sprite.mira", at([bg, show("mira"), show("anna")]), at([show("mira")]))).toBe(false);
    expect(takenOffStage("game.scene_insert.map", at([insert("i")]), at([bg, insert("i")]))).toBe(false);
    expect(takenOffStage("game.dialogue.text", at([line("a")]), at([bg, line("a")]))).toBe(false);
    expect(takenOffStage("game.choice.0", at([choice("c", "x", "y")]), at([choice("c", "x")]))).toBe(false);
  });

  it("leaves what was not in the scene before the change to the player: just added, or from the scene before", () => {
    expect(takenOffStage("game.sprite.mira", at([bg]), at([bg, show("mira")]))).toBe(false);
    expect(takenOffStage("game.sprite.mira", at([bg]), at([bg, line("a")]))).toBe(false);
    expect(takenOffStage("game.dialogue.text", at([bg]), at([]))).toBe(false);
    expect(takenOffStage("game.choice.2", at([choice("c", "x")]), at([choice("c", "x", "y")]))).toBe(false);
  });

  it("leaves the background, the theme's things and no selection alone", () => {
    for (const id of [null, "game.background", "game.dialogue.box"]) expect(takenOffStage(id, at([bg]), at([]))).toBe(false);
  });

  it("is in the project already when the stage's state is still the one from before it was added", () => {
    expect(putHere("game.sprite.mira", at([bg, show("mira")]))).toBe(true);
    expect(putHere("game.scene_insert.map", at([insert("i")]))).toBe(true);
    expect(putHere("game.dialogue.text", at([bg, line("a")]))).toBe(true);
    // Another moment: the state is right, the selection goes.
    expect(putHere("game.sprite.mira", at([bg, show("mira")], 0))).toBe(false);
    expect(putHere("game.dialogue.text", at([line("a"), bg]))).toBe(false);
    expect(putHere("game.dialogue.text", at([line("a")], 0, true, ["x"]))).toBe(false);
  });
});
