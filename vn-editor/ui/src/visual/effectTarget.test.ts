import { describe, expect, it } from "vitest";
import type { Step } from "../gen/Step";
import { autoplayFor, effectField, scrubModeFor, stepEffect } from "./effectTarget";

describe("effect targets", () => {
  it("names the effect each step plays", () => {
    const show = { id: "s", type: "show", character: "anna", expression: "calm", position: "center" } as Step;
    expect(stepEffect(show, { shown: false })).toBe("entrance");
    expect(stepEffect(show, { shown: true, expression: "calm" })).toBe("move");
    expect(stepEffect(show, { shown: true, expression: "sad" })).toBe("expression");
    expect(stepEffect({ id: "b", type: "background", asset: "a.png" } as Step, { shown: false })).toBe("background");
    expect(stepEffect({ id: "c", type: "camera" } as Step, { shown: false })).toBe("camera");
    expect(stepEffect({ id: "k", type: "camera_shake", strength: 1, duration_ms: 100 } as Step, { shown: false })).toBe("shake");
    expect(stepEffect({ id: "l", type: "line", text: "x" } as Step, { shown: false })).toBeNull();
  });

  it("edits the field the player reads", () => {
    expect(effectField("entrance")).toBe("transition");
    expect(effectField("insertOut")).toBe("transition");
    expect(effectField("move")).toBe("move_transition");
    expect(effectField("expression")).toBe("expression_transition");
    expect(effectField("sceneIn")).toBe("enter_transition");
    expect(effectField("sceneOut")).toBe("exit_transition");
    expect(effectField("camera")).toBeNull();
  });

  it("scrubs what has a start and an end, on a player that can", () => {
    expect(scrubModeFor("entrance", true)).toBe("scrub");
    expect(scrubModeFor("camera", true)).toBe("scrub");
    expect(scrubModeFor("entrance", false)).toBe("old");
    expect(scrubModeFor("sceneIn", true)).toBe("scene");
    expect(scrubModeFor("sceneOut", false)).toBe("scene");
    expect(scrubModeFor("shake", true)).toBe("noRange");
    expect(scrubModeFor("sceneEffect", false)).toBe("noRange");
  });

  it("scrubs a scene change only on a player with scene_transition_scrub", () => {
    expect(scrubModeFor("sceneIn", true, true)).toBe("scrub");
    expect(scrubModeFor("sceneOut", true, true)).toBe("scrub");
    // A player from R8 (effects only) or an old one: ▶ as before.
    expect(scrubModeFor("sceneIn", true, false)).toBe("scene");
    expect(scrubModeFor("sceneOut", false, true)).toBe("scene");
    // The flag changes nothing else.
    expect(scrubModeFor("entrance", false, true)).toBe("old");
    expect(scrubModeFor("shake", true, true)).toBe("noRange");
  });

  it("plays once on opening unless motion is reduced", () => {
    expect(autoplayFor("scrub", false)).toBe(true);
    expect(autoplayFor("scrub", true)).toBe(false);
    expect(autoplayFor("scene", false)).toBe(false);
  });
});
