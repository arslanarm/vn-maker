import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import {
  coerceValue,
  createBranchCase,
  createChoiceOption,
  createExit,
  createScene,
  createStep,
  duplicateStep,
  moveStep,
  reorderStep,
  reorderItems,
  customPosition,
  positionY,
  showStepWith,
  paginationEstimate,
  positionMode,
  positionX,
  removeScene,
  sceneReferences,
  sceneIssueCount,
  stepSummary,
} from "./model";

const project: Project = {
  meta: {
    format_version: 2,
    title: "Test",
    start_scene: "start",
    variables: [
      { id: "flag", kind: "bool", default: false },
      { id: "score", kind: "int", default: 0 },
      { id: "name", kind: "text", default: "Ann" },
    ],
  },
  characters: {
    anna: { id: "anna", display_name: "Anna", expressions: { neutral: "a.png" } },
  },
  scenes: {
    start: {
      id: "start",
      title: "Start",
      graph_pos: { x: 0, y: 0 },
      steps: [],
      exit: { type: "end" },
    },
    next: {
      id: "next",
      title: "Next",
      graph_pos: { x: 200, y: 0 },
      steps: [],
      exit: { type: "end" },
    },
  },
};

const scene = project.scenes.start;

describe("scene model", () => {
  it("coerces typed values without code", () => {
    expect(coerceValue("bool", "true")).toBe(true);
    expect(coerceValue("bool", "false")).toBe(false);
    expect(coerceValue("int", "12")).toBe(12);
    expect(coerceValue("int", "nope")).toBe(0);
    expect(coerceValue("text", "hello")).toBe("hello");
  });

  it("creates steps with unique ids and sensible defaults", () => {
    const first = createStep("line", project, scene);
    expect(first.type).toBe("line");
    expect(first.id).toMatch(/^[a-z0-9_]+$/);
    const sceneWithStep: Scene = { ...scene, steps: [first] };
    const show = createStep("show", project, sceneWithStep);
    expect(show.type).toBe("show");
    if (show.type === "show") expect(show.character).toBe("anna");
    expect(show.id).not.toBe(first.id);
    expect(stepSummary(first)).toBe("empty line");
  });

  it("duplicates and reorders steps without losing content", () => {
    const line = createStep("line", project, scene);
    if (line.type === "line") line.text = "hello";
    const set = createStep("set", project, { ...scene, steps: [line] });
    const base: Scene = { ...scene, steps: [line, set] };
    const duplicated = duplicateStep(base, 0);
    expect(duplicated.steps).toHaveLength(3);
    expect(duplicated.steps[1].id).not.toBe(duplicated.steps[0].id);
    const moved = moveStep(base, 0, 1);
    expect(moved.steps[0]).toBe(set);
    const reordered = reorderStep(base, 1, 0);
    expect(reordered.steps[0]).toBe(set);
    expect(reorderItems(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  });

  it("creates scenes/exits and refuses to remove the last scene", () => {
    const newScene = createScene(project);
    expect(newScene.id).toMatch(/^[a-z0-9_]+$/);
    expect(createExit("goto", project, "start")).toEqual({
      type: "goto",
      scene: "next",
    });
    const choice = createChoiceOption(project, "start");
    expect(choice.target).toBe("next");
    const branchCase = createBranchCase(project, "start");
    expect(branchCase.condition).toEqual({ all: [] });
    const twoScenes: Project = {
      ...project,
      scenes: { ...project.scenes, scene_1: newScene },
    };
    expect(removeScene(twoScenes, "next")).not.toBeNull();
    const oneScene: Project = {
      ...project,
      scenes: { start: project.scenes.start },
    };
    expect(removeScene(oneScene, "start")).toBeNull();
  });

  it("estimates pagination from the theme box width", () => {
    const text = "x".repeat(400);
    const defaultTheme = null;
    const narrow = {
      screen: { base_width: 800, base_height: 600 },
      dialogue: { box: { layout: { margin_left: 200, margin_right: 200 } }, text: { size: 40 } },
    };
    const wide = {
      screen: { base_width: 1920, base_height: 1080 },
      dialogue: { box: { layout: { margin_left: 24, margin_right: 24 } }, text: { size: 24 } },
    };
    const narrowEstimate = paginationEstimate(text, narrow as never);
    const wideEstimate = paginationEstimate(text, wide as never);
    expect(wideEstimate.columns).toBeGreaterThan(narrowEstimate.columns);
    expect(wideEstimate.pages).toBeLessThanOrEqual(narrowEstimate.pages);
    expect(paginationEstimate("", defaultTheme).pages).toBe(1);
  });

  it("lists scene references from goto/choice/branch exits", () => {
    const linked: Project = {
      ...project,
      scenes: {
        start: {
          ...project.scenes.start,
          exit: { type: "choice", options: [{ text: "Go", target: "next" }] },
        },
        next: {
          ...project.scenes.next,
          exit: { type: "branch", cases: [], default: "start" },
        },
      },
    };
    expect(sceneReferences(linked, "next")).toEqual(['Start → "Go"']);
    expect(sceneReferences(linked, "start")).toEqual(["Next → default target"]);
    expect(sceneReferences(project, "next")).toEqual([]);
  });

  it("subtracts dialogue box padding when estimating pagination", () => {
    const base = {
      screen: { base_width: 1280, base_height: 720 },
      dialogue: {
        box: { layout: { margin_left: 0, margin_right: 0 }, padding: { left: 0, right: 0 } },
        text: { size: 30 },
      },
    };
    const padded = {
      ...base,
      dialogue: {
        ...base.dialogue,
        box: { ...base.dialogue.box, padding: { left: 300, right: 300 } },
      },
    };
    expect(paginationEstimate("x".repeat(400), padded as never).columns).toBeLessThan(
      paginationEstimate("x".repeat(400), base as never).columns,
    );
  });

  it("maps show positions to presets or a custom x", () => {
    expect(positionMode("left")).toBe("left");
    expect(positionMode({ x: 0.23 })).toBe("custom");
    expect(positionX({ x: 0.23 })).toBeCloseTo(0.23);
    expect(customPosition(0.23)).toEqual({ x: 0.23 });
    expect(customPosition(2)).toEqual({ x: 1 });
    expect(customPosition(-1)).toEqual({ x: 0 });
    expect(positionY({ x: 0.3 })).toBe(0.92);
    expect(positionY({ x: 0.3, y: 1.4 })).toBe(1.4);
    // v8 `position.y` and `scale` survive edits to other fields in the current
    // step form (before editor-v2 R5 adds the stage drag/resize UI).
    const show = {
      type: "show" as const,
      id: "s1",
      character: "anna",
      expression: "neutral",
      position: { x: 0.35, y: 1.4 },
      scale: 1.5,
    };
    const edited = showStepWith(show, { expression: "smile" });
    expect(edited.expression).toBe("smile");
    expect(edited.position).toEqual({ x: 0.35, y: 1.4 });
    expect(edited.scale).toBe(1.5);
    const movedX = showStepWith(show, {
      position: customPosition(positionX(show.position), positionY(show.position)),
    });
    expect(movedX.position).toEqual({ x: 0.35, y: 1.4 });
    expect(showStepWith(show, { scale: 2.5 }).position).toEqual({ x: 0.35, y: 1.4 });
  });

  it("counts issues per scene", () => {
    expect(
      sceneIssueCount(
        [
          { scene: "start" },
          { scene: "start" },
          { scene: "next" },
          { scene: null },
        ],
        "start",
      ),
    ).toBe(2);
  });

  it("summarises jump steps and counts jump references", () => {
    const jump: Scene = {
      ...project.scenes.start,
      steps: [
        {
          type: "jump",
          id: "s1",
          to: "next",
          when: { all: [{ variable: "score", op: "ge", value: 2 }] },
        },
      ],
    };
    expect(stepSummary(jump.steps[0])).toBe("→ next [if score ≥ 2]");
    const projectWithJump: Project = {
      ...project,
      scenes: { ...project.scenes, start: jump },
    };
    expect(sceneReferences(projectWithJump, "next")).toContain("Start → step 1 jump");
  });

  it("summarises choice steps and counts goto references", () => {
    const step: Scene = {
      ...project.scenes.start,
      steps: [
        {
          type: "choice",
          id: "c1",
          options: [
            { label: "Stay", then: "continue" },
            { label: "Leave", then: { goto: "next" } },
          ],
        },
      ],
    };
    expect(stepSummary(step.steps[0])).toBe("? 2 options");
    const withChoice: Project = { ...project, scenes: { ...project.scenes, start: step } };
    expect(sceneReferences(withChoice, "next")).toContain("Start → step 1, option 2");
  });
});
