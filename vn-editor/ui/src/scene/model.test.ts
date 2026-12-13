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
  customPosition,
  paginationEstimate,
  positionMode,
  positionX,
  removeScene,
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

  it("maps show positions to presets or a custom x", () => {
    expect(positionMode("left")).toBe("left");
    expect(positionMode({ x: 0.23 })).toBe("custom");
    expect(positionX({ x: 0.23 })).toBeCloseTo(0.23);
    expect(customPosition(0.23)).toEqual({ x: 0.23 });
    expect(customPosition(2)).toEqual({ x: 1 });
    expect(customPosition(-1)).toEqual({ x: 0 });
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
});
