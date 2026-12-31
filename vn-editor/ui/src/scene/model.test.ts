import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SPRITE_DEFAULT_Y, SPRITE_SCALE_MAX, SPRITE_SCALE_MIN, SPRITE_X_MAX, SPRITE_X_MIN, SPRITE_Y_MAX, SPRITE_Y_MIN, spritePercentToScale } from "./spriteLimits";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import {
  defaultSpeaker,
  coerceValue,
  compareOpsForKind,
  conditionValueFor,
  connectScenes,
  replacedTargetTitle,
  createBranchCase,
  createChoiceOption,
  createExit,
  createScene,
  createStep,
  defaultComparison,
  defaultFor,
  duplicateStep,
  moveStep,
  reorderStep,
  reorderItems,
  customPosition,
  positionY,
  showStepWith,
  showPositionForPreset,
  withShowPositionY,
  paginationEstimate,
  positionMode,
  positionX,
  removeScene,
  sceneReferences,
  sceneIssues,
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

  it("connectScenes edits the exit for end/choice/goto/branch and never appends a bypassing jump", () => {
    // end -> goto
    const endProject = {
      ...project,
      scenes: { ...project.scenes, start: { ...project.scenes.start, exit: { type: "end" as const } } },
    };
    const endResult = connectScenes(endProject, "start", "next");
    expect(endResult.status).toBe("connected");
    expect(endResult.project.scenes.start.exit).toEqual({ type: "goto", scene: "next" });
    expect(endResult.project.scenes.start.steps).toEqual([]);

    // choice -> add an answer targeting the new scene
    const choiceResult = connectScenes({
      ...endProject,
      scenes: {
        ...endProject.scenes,
        start: { ...endProject.scenes.start, exit: { type: "choice", options: [{ text: "Stay", target: "start" }] } },
      },
    }, "start", "next");
    expect(choiceResult.status).toBe("connected");
    expect(choiceResult.project.scenes.start.exit).toEqual({
      type: "choice",
      options: [
        { text: "Stay", target: "start" },
        { text: "Next", target: "next" },
      ],
    });

    // goto -> menu first, then replace or give the player a choice
    const gotoProject = {
      ...endProject,
      scenes: { ...endProject.scenes, start: { ...endProject.scenes.start, exit: { type: "goto" as const, scene: "start" } } },
    };
    const menu = connectScenes(gotoProject, "start", "next");
    expect(menu.status).toBe("menu");
    // The menu names what is replaced: where the scene goes now, not the new scene.
    expect(replacedTargetTitle(gotoProject, "start")).toBe("Start");
    expect(replacedTargetTitle(endProject, "start")).toBeNull();
    expect(menu.project).toBe(gotoProject);
    const replaced = connectScenes(gotoProject, "start", "next", "replace");
    expect(replaced.project.scenes.start.exit).toEqual({ type: "goto", scene: "next" });
    const choose = connectScenes(gotoProject, "start", "next", "choose");
    expect(choose.project.scenes.start.exit).toEqual({
      type: "choice",
      options: [
        { text: "Start", target: "start" },
        { text: "Next", target: "next" },
      ],
    });

    // branch -> untouched, caller tells the artist
    const branchProject = {
      ...endProject,
      scenes: {
        ...endProject.scenes,
        start: { ...endProject.scenes.start, exit: { type: "branch" as const, cases: [], default: "next" } },
      },
    };
    const branch = connectScenes(branchProject, "start", "next");
    expect(branch.status).toBe("branch");
    expect(branch.project).toBe(branchProject);
    expect(connectScenes(project, "start", "missing").status).toBe("noop");
  });

  it("uses variable display names in set-step summaries with id fallback", () => {
    const named = {
      ...project,
      meta: {
        ...project.meta,
        variables: project.meta.variables.map((variable) =>
          variable.id === "flag" ? { ...variable, name: "Познакомились с Анной" } : variable,
        ),
      },
    };
    const set = createStep("set", named, scene);
    if (set.type === "set") {
      set.variable = "flag";
      set.value = true;
      expect(stepSummary(set, named.meta.variables)).toBe("Познакомились с Анной = yes");
      set.variable = "score";
      set.value = 3;
      expect(stepSummary(set, named.meta.variables)).toBe("score = 3");
    }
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
    expect(customPosition(2)).toEqual({ x: 1.5 });
    expect(customPosition(-1)).toEqual({ x: -0.5 });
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

  it("counts the problems of a scene and takes the gravest", () => {
    const issues = [
      { scene: "start", severity: "warning" },
      { scene: "start", severity: "error" },
      { scene: "next", severity: "warning" },
      { scene: null, severity: "error" },
    ];
    expect(sceneIssues(issues, "start")).toEqual({ count: 2, severity: "error" });
    expect(sceneIssues(issues, "next")).toEqual({ count: 1, severity: "warning" });
    expect(sceneIssues(issues, "end")).toBeNull();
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
    expect(stepSummary(step.steps[0])).toBe("? 2 answers");
    const withChoice: Project = { ...project, scenes: { ...project.scenes, start: step } };
    expect(sceneReferences(withChoice, "next")).toContain("Start → step 1, answer 2");
  });
});

describe("v8 sprite placement semantics", () => {
  it("edits y without rewriting x or flipping a preset to Custom", () => {
    expect(positionMode("center")).toBe("center");
    const shown = withShowPositionY("center", 1.25);
    expect(shown).toEqual({ x: 0.5, y: 1.25 });
    expect(positionMode(shown)).toBe("center");
    expect(positionX(shown)).toBe(0.5);
    expect(positionY(shown)).toBe(1.25);
    expect(withShowPositionY(shown, 0.92)).toBe("center");
    expect(withShowPositionY({ x: 0.5, y: 1.25 }, 0.9)).toEqual({ x: 0.5, y: 0.9 });
    expect(positionMode(withShowPositionY({ x: 0.5, y: 1.25 }, 0.9))).toBe("center");
    expect(withShowPositionY({ x: 0.5, y: 0.9 }, 0.92)).toBe("center");
    expect(withShowPositionY({ x: 0.18, y: 1.4 }, 0.92)).toBe("left");
    expect(withShowPositionY({ x: 0.35, y: 1.4 }, 0.92)).toEqual({ x: 0.35 });
    expect(withShowPositionY("left", 0.92)).toBe("left");
    expect(withShowPositionY("right", 2.5)).toEqual({ x: 0.82, y: 2.5 });
    expect(withShowPositionY({ x: 0.35, y: 1.4 }, 1.5)).toEqual({ x: 0.35, y: 1.5 });
    expect(positionMode({ x: 0.35, y: 1.4 })).toBe("custom");
    expect(showPositionForPreset("left", 1.25)).toEqual({ x: 0.18, y: 1.25 });
    expect(showPositionForPreset("center", 0.92)).toBe("center");
  });

  it("keeps a valid x outside 0..1 and edits the custom x within the core range", () => {
    const existing = { x: 1.2 } as const;
    expect(positionMode(existing)).toBe("custom");
    expect(positionX(existing)).toBe(1.2);
    expect(positionY(existing)).toBe(0.92);
    const moved = customPosition(1.4, positionY(existing));
    expect(moved).toEqual({ x: 1.4 });
    expect(positionMode(moved)).toBe("custom");
    expect(customPosition(9)).toEqual({ x: SPRITE_X_MAX });
    expect(customPosition(-9)).toEqual({ x: SPRITE_X_MIN });
    expect(customPosition(1.2, 1.5)).toEqual({ x: 1.2, y: 1.5 });
    expect(withShowPositionY(existing, 0.92)).toEqual({ x: 1.2 });
    const sliderOnCustomY = customPosition(1.2, 1.4);
    expect(positionX(sliderOnCustomY)).toBe(1.2);
    expect(positionY(sliderOnCustomY)).toBe(1.4);
  });

  it("clamps y and converts size percent to the stored 0.1..4 scale", () => {
    expect(withShowPositionY("center", 9)).toEqual({ x: 0.5, y: SPRITE_Y_MAX });
    expect(withShowPositionY("center", -1)).toEqual({ x: 0.5, y: SPRITE_Y_MIN });
    expect(spritePercentToScale(150)).toBeCloseTo(1.5);
    expect(spritePercentToScale(10)).toBe(SPRITE_SCALE_MIN);
    expect(spritePercentToScale(400)).toBe(SPRITE_SCALE_MAX);
    expect(spritePercentToScale(900)).toBe(SPRITE_SCALE_MAX);
    expect(spritePercentToScale(1)).toBe(SPRITE_SCALE_MIN);
  });

  it("keeps sprite limits in sync with vn-core/src/model.rs", () => {
    const source = readFileSync(new URL("../../../../vn-core/src/model.rs", import.meta.url), "utf8");
    const number = (name: string) => Number(new RegExp(`pub const ${name}: f64 = (-?[0-9.]+);`).exec(source)?.[1]);
    expect(SPRITE_Y_MIN).toBe(number("SPRITE_Y_MIN"));
    expect(SPRITE_X_MIN).toBe(number("SPRITE_X_MIN"));
    expect(SPRITE_X_MAX).toBe(number("SPRITE_X_MAX"));
    expect(SPRITE_Y_MAX).toBe(number("SPRITE_Y_MAX"));
    expect(SPRITE_DEFAULT_Y).toBe(number("DEFAULT_SPRITE_Y"));
    expect(SPRITE_SCALE_MIN).toBe(number("SPRITE_SCALE_MIN"));
    expect(SPRITE_SCALE_MAX).toBe(number("SPRITE_SCALE_MAX"));
  });
  it("reports an existing exit connection instead of adding a duplicate answer", () => {
    const choiceProject = {
      ...project,
      scenes: {
        ...project.scenes,
        start: {
          ...project.scenes.start,
          exit: { type: "choice" as const, options: [{ text: "Next", target: "next" }] },
        },
      },
    };
    const result = connectScenes(choiceProject, "start", "next");
    expect(result.status).toBe("exists");
    expect(result.project).toBe(choiceProject);
    const gotoProject = {
      ...project,
      scenes: {
        ...project.scenes,
        start: { ...project.scenes.start, exit: { type: "goto" as const, scene: "next" } },
      },
    };
    expect(connectScenes(gotoProject, "start", "next").status).toBe("exists");
  });

});

describe("plainWords", () => {
  it("shows a line's words without its tags", async () => {
    const { plainWords } = await import("./model");
    expect(plainWords("{b}One{/b} two {{x} {w=0.5}three")).toBe("One two {x} three");
  });
});

describe("compareOpsForKind", () => {
  it("Yes/No variables only compare equal or not", () => {
    expect(compareOpsForKind("bool").map((item) => item.op)).toEqual(["eq", "ne"]);
    expect(compareOpsForKind("int").map((item) => item.op)).toEqual(["eq", "ne", "lt", "le", "gt", "ge"]);
    expect(compareOpsForKind("text").map((item) => item.op)).toEqual(["eq", "ne", "lt", "le", "gt", "ge"]);
  });
});

describe("defaultSpeaker (#ns9fqdp9)", () => {
  const show = (character: string) => ({ type: "show", id: `s_${character}`, character, expression: "neutral", position: "center" }) as Scene["steps"][number];
  const hide = (character: string) => ({ type: "hide", id: `h_${character}`, character }) as Scene["steps"][number];
  const line = (speaker: string | null) => ({ type: "line", id: `l_${speaker}`, speaker, text: "…" }) as Scene["steps"][number];

  it("is the one character on the stage", () => {
    expect(defaultSpeaker({ steps: [show("anna"), line(null)] }, 2)).toBe("anna");
    // Not one shown after the insertion point.
    expect(defaultSpeaker({ steps: [line(null), show("anna")] }, 1)).toBeNull();
    expect(defaultSpeaker({ steps: [show("anna"), hide("anna")] }, 2)).toBeNull();
  });

  it("with several, is the previous line's speaker if still there, else the Narrator", () => {
    const steps = [show("anna"), show("mira"), line("mira")];
    expect(defaultSpeaker({ steps }, 3)).toBe("mira");
    expect(defaultSpeaker({ steps: [...steps, hide("mira"), show("kai")] }, 5)).toBeNull();
    expect(defaultSpeaker({ steps: [show("anna"), show("mira")] }, 2)).toBeNull();
    expect(defaultSpeaker({ steps: [show("anna"), show("mira"), line(null)] }, 3)).toBeNull();
  });

  it("is used by a new line step at its place", () => {
    const scene = { id: "s", title: "S", graph_pos: { x: 0, y: 0 }, steps: [show("anna")], exit: { type: "end" } } as Scene;
    const project = { meta: { variables: [] }, characters: {}, scenes: { s: scene } } as unknown as Project;
    expect(createStep("line", project, scene)).toMatchObject({ type: "line", speaker: "anna" });
    expect(createStep("line", project, scene, 0)).toMatchObject({ type: "line", speaker: null });
  });
});

describe("stepSummary names things as the artist does (#ns9fqdp9)", () => {
  const names = {
    characters: { anna_neutral: { id: "anna_neutral", display_name: "Анна", expressions: { спокойная: "assets/images/anna_neutral.png" } } },
    scenes: { hall: { id: "hall", title: "Коридор" } },
  } as unknown as Pick<Project, "characters" | "scenes">;
  it("shows the character's name and the expression the artist typed, never ids or paths", () => {
    expect(stepSummary({ type: "show", id: "a", character: "anna_neutral", expression: "спокойная", position: "center" } as Scene["steps"][number], [], names)).toBe("Анна · спокойная");
    expect(stepSummary({ type: "hide", id: "b", character: "anna_neutral" } as Scene["steps"][number], [], names)).toBe("Анна");
    expect(stepSummary({ type: "background", id: "c", asset: "assets/images/bg_rooftop.png" } as Scene["steps"][number])).toBe("bg_rooftop");
    expect(stepSummary({ type: "sound", id: "d", asset: "assets/audio/door.ogg" } as Scene["steps"][number])).toBe("door");
    expect(stepSummary({ type: "jump", id: "e", to: "hall" } as Scene["steps"][number], [], names)).toBe("→ Коридор");
    // Without names (a character since deleted) the id is still something to go on.
    expect(stepSummary({ type: "hide", id: "f", character: "ghost" } as Scene["steps"][number], [], names)).toBe("ghost");
  });
});

describe("a new comparison in a condition", () => {
  const flag = { id: "found_key", kind: "bool" as const, default: false };
  const score = { id: "score", kind: "int" as const, default: 3 };
  const mood = { id: "mood", kind: "text" as const, default: "calm" };

  it("starts at yes for a yes/no variable, whatever the variable starts as", () => {
    expect(conditionValueFor(flag)).toBe(true);
    expect(defaultComparison([flag])).toEqual({ variable: "found_key", op: "eq", value: true });
    // Outside conditions ("Remember something") the variable's own default stays.
    expect(defaultFor(flag)).toBe(false);
  });

  it("keeps the variable's default for numbers and text", () => {
    expect(conditionValueFor(score)).toBe(3);
    expect(conditionValueFor(mood)).toBe("calm");
  });
});
