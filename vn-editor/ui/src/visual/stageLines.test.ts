import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { lineStep, lineTextRows, removeStep, setLineText, setSpeaker, splitLineStep } from "./stageLines";

const project = {
  meta: { title: "T", start_scene: "a" },
  scenes: {
    a: {
      id: "a",
      title: "A",
      graph_pos: { x: 0, y: 0 },
      steps: [
        { type: "line", id: "s1", speaker: "anna", text: "Hello there", presentation: "box" },
        { type: "line", id: "s2", text: "Narration." },
      ],
      exit: { type: "end" },
    },
  },
} as unknown as Project;

describe("lines on the stage", () => {
  it("types and changes the speaker", () => {
    expect(lineStep(setLineText(project, "a", "s1", "Hi"), "a", "s1")?.text).toBe("Hi");
    expect(lineStep(setSpeaker(project, "a", "s1", null), "a", "s1")).not.toHaveProperty("speaker");
    expect(lineStep(setSpeaker(project, "a", "s2", "anna"), "a", "s2")?.speaker).toBe("anna");
    expect(lineStep(project, "a", "missing")).toBeNull();
  });

  it("Enter makes the next line with the same speaker, right after this one", () => {
    const split = splitLineStep(project, "a", "s1", "Hello", "there");
    expect(split).not.toBeNull();
    const steps = split!.project.scenes.a.steps;
    expect(steps.map((step) => step.id)).toEqual(["s1", split!.stepId, "s2"]);
    expect(steps[1]).toEqual({ type: "line", id: split!.stepId, speaker: "anna", text: "there", presentation: "box" });
    expect(lineStep(split!.project, "a", "s1")?.text).toBe("Hello");
    expect(new Set(steps.map((step) => step.id)).size).toBe(3);
    expect(splitLineStep(project, "a", "nope", "", "")).toBeNull();
  });

  it("removes a line", () => {
    expect(removeStep(project, "a", "s1").scenes.a.steps.map((step) => step.id)).toEqual(["s2"]);
  });
});

describe("the line as text in the panel", () => {
  it("shows all of a short line and the start of a long one", () => {
    expect(lineTextRows("")).toBe(3);
    expect(lineTextRows("One two three")).toBe(3);
    expect(lineTextRows("a\nb\nc\nd")).toBe(4);
    expect(lineTextRows("x".repeat(34 * 5))).toBe(5);
    expect(lineTextRows("x".repeat(2000))).toBe(10);
  });
});
