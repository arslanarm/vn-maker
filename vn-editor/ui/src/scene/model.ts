import { problemTone, type ProblemTone } from "../problems/tone";
import { expressionLabel } from "./expressionLabel";
import type { BranchCase } from "../gen/BranchCase";
import type { ChoiceOption } from "../gen/ChoiceOption";
import type { CompareOp } from "../gen/CompareOp";
import type { Comparison } from "../gen/Comparison";
import type { Condition } from "../gen/Condition";
import type { Effect } from "../gen/Effect";
import type { Exit } from "../gen/Exit";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import type { StepChoiceOption } from "../gen/StepChoiceOption";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import type { Theme } from "../api/types";
import { formatCondition } from "../graph/condition";
import { variableLabel } from "../variables/variables";
import { t, tp, type MessageKey } from "../i18n";
import { mayStandBefore } from "./mayStand";
import { clampSpriteY, SPRITE_DEFAULT_Y, SPRITE_X_MAX, SPRITE_X_MIN } from "./spriteLimits";

export type Value = boolean | number | string;
export type StepType = Step["type"];
export type ShowPosition = Extract<Step, { type: "show" }>["position"];
export type PositionMode = "left" | "center" | "right" | "custom";

const PRESET_X = { left: 0.18, center: 0.5, right: 0.82 } as const;

export function positionPoint(position: ShowPosition): { x: number; y: number } {
  if (typeof position === "string") return { x: PRESET_X[position], y: SPRITE_DEFAULT_Y };
  return { x: position.x, y: position.y ?? SPRITE_DEFAULT_Y };
}

export function positionMode(position: ShowPosition): PositionMode {
  if (typeof position === "string") return position;
  // A custom y on a preset x still reads as that preset in the form; only an
  // x that is not one of the three preset columns is Custom.
  if (position.y !== undefined && position.y !== SPRITE_DEFAULT_Y) {
    if (position.x === PRESET_X.left) return "left";
    if (position.x === PRESET_X.center) return "center";
    if (position.x === PRESET_X.right) return "right";
  }
  return "custom";
}

export function positionX(position: ShowPosition): number {
  return positionPoint(position).x;
}

export function positionY(position: ShowPosition): number {
  return positionPoint(position).y;
}

/// Legacy custom-x helper. Keeps an existing explicit `y` (clamped to the v8
/// range) so moving x in the form never loses vertical placement; a new y is
/// clamped to 0..3. `customPosition(x)` without y still returns `{ x }`.
export function customPosition(x: number, y?: number): { x: number; y?: number } {
  const out: { x: number; y?: number } = {
    x: Math.min(SPRITE_X_MAX, Math.max(SPRITE_X_MIN, x)),
  };
  if (y !== undefined && y !== SPRITE_DEFAULT_Y) out.y = clampSpriteY(y);
  return out;
}

/// Changing the preset keeps the artist's vertical position; the default y is
/// omitted so the core canonical preset stays a plain string.
export function showPositionForPreset(
  preset: "left" | "center" | "right",
  y: number,
): ShowPosition {
  const clamped = clampSpriteY(y);
  return clamped === SPRITE_DEFAULT_Y ? preset : { x: PRESET_X[preset], y: clamped };
}

/// Patch only `position.y` in the v8 sense: presets and `{x}` keep their x and
/// their string/short form when y is the default 0.92; a custom y becomes a
/// point with the same x, and a default y drops an explicit y back to `{x}`.
export function withShowPositionY(position: ShowPosition, rawY: number): ShowPosition {
  const y = clampSpriteY(rawY);
  if (typeof position === "string") {
    return y === SPRITE_DEFAULT_Y ? position : { x: PRESET_X[position], y };
  }
  if (y === SPRITE_DEFAULT_Y) {
    if (position.y === undefined) return position;
    if (position.x === PRESET_X.left) return "left";
    if (position.x === PRESET_X.center) return "center";
    if (position.x === PRESET_X.right) return "right";
    return { x: position.x };
  }
  return { x: position.x, y };
}

/// Patch a show step while keeping every unrelated field (notably `position.y`
/// and `scale`) intact before editor-v2 R5 owns the stage form.
export function showStepWith(
  step: Extract<Step, { type: "show" }>,
  patch: Partial<Extract<Step, { type: "show" }>>,
): Extract<Step, { type: "show" }> {
  return { ...step, ...patch };
}

export const STEP_TYPES: { type: StepType; label: string }[] = [
  { type: "background", label: "Background" },
  { type: "show", label: "Show character" },
  { type: "hide", label: "Hide character" },
  { type: "line", label: "Dialogue line" },
  { type: "music", label: "Music" },
  { type: "sound", label: "Sound effect" },
  { type: "choice", label: "Choice (mid-scene)" },
  { type: "jump", label: "Jump to scene" },
  { type: "set", label: "Set variable" },
  { type: "camera", label: "Camera" },
  { type: "camera_shake", label: "Camera shake" },
  { type: "scene_effect", label: "Scene effect" },
  { type: "insert_show", label: "Show insert" },
  { type: "insert_hide", label: "Hide insert" },
  { type: "hotspots", label: "Hotspots" },
];

export function stepKindKey(type: StepType): MessageKey {
  return `step.${type}` as MessageKey;
}

export const EXIT_TYPES: { type: Exit["type"]; label: string }[] = [
  { type: "goto", label: "Go to scene" },
  { type: "choice", label: "Choice" },
  { type: "branch", label: "Branch on flags" },
  { type: "end", label: "End" },
];

export const COMPARE_OPS: { op: CompareOp; label: string }[] = [
  { op: "eq", label: "=" },
  { op: "ne", label: "≠" },
  { op: "lt", label: "<" },
  { op: "le", label: "≤" },
  { op: "gt", label: ">" },
  { op: "ge", label: "≥" },
];

/** Yes/No variables only compare equal or not: <, ≤, >, ≥ make no sense. */
export function compareOpsForKind(kind: VariableKind | undefined): { op: CompareOp; label: string }[] {
  return kind === "bool" ? COMPARE_OPS.filter((item) => item.op === "eq" || item.op === "ne") : COMPARE_OPS;
}

let nextId = 1;

export function freshStepId(scene: Scene): string {
  let id = `step_${nextId++}`;
  const used = new Set(scene.steps.map((step) => step.id));
  while (used.has(id)) id = `step_${nextId++}`;
  return id;
}

export function defaultFor(variable: Variable | undefined): Value {
  return variable?.default ?? false;
}

export function coerceValue(kind: "bool" | "int" | "text" | undefined, raw: string): Value {
  if (kind === "int") {
    const value = Number.parseInt(raw, 10);
    return Number.isFinite(value) ? value : 0;
  }
  if (kind === "bool") return raw === "true";
  return raw;
}

/** Who says a new line inserted at `at` (QA minor, @designer): the one
 * character on the stage; with several, the speaker of the line before if
 * still on the stage; otherwise the Narrator (`null`). */
export function defaultSpeaker(scene: Pick<Scene, "steps">, at: number): string | null {
  const before = scene.steps.slice(0, Math.max(0, at));
  const onStage = new Set<string>();
  for (const step of before) {
    if (step.type === "show") onStage.add(step.character);
    else if (step.type === "hide") onStage.delete(step.character);
  }
  if (onStage.size === 1) return [...onStage][0];
  if (onStage.size === 0) return null;
  for (let index = before.length - 1; index >= 0; index -= 1) {
    const step = before[index];
    if (step.type === "line") return step.speaker && onStage.has(step.speaker) ? step.speaker : null;
  }
  return null;
}

export function createStep(
  type: StepType,
  project: Project,
  scene: Scene,
  at: number = scene.steps.length,
): Step {
  const id = freshStepId(scene);
  const firstCharacter = Object.keys(project.characters)[0] ?? "";
  const firstVariable = project.meta.variables[0];
  switch (type) {
    case "choice":
      return {
        type,
        id,
        options: [{ label: t("scene.continueDialogue"), then: "continue" }],
      };
    case "jump":
      return {
        type,
        id,
        // The artist chooses where: a guess here made loops (#8w93cge4).
        to: "",
      };
    case "camera":
      return { type, id, zoom: 1, x: 0.5, y: 0.5, duration_ms: 0, wait: false };
    case "camera_shake":
      return { type, id, strength: 0.5, duration_ms: 300 };
    case "background":
      return { type, id, asset: "" };
    case "show":
      return {
        type,
        id,
        character: firstCharacter,
        expression: firstCharacter
          ? Object.keys(project.characters[firstCharacter]?.expressions ?? {})[0] ?? "neutral"
          : "neutral",
        position: "center",
        ...(mayStandBefore(project, scene.id, at, firstCharacter) ? { keep_layer: true } : {}),
      };
    case "hide":
      return { type, id, character: firstCharacter };
    case "line":
      return { type, id, speaker: defaultSpeaker(scene, at), text: "" };
    case "music":
      return { type, id, asset: null, loop: true };
    case "sound":
      return { type, id, asset: "" };
    case "set":
      return {
        type,
        id,
        variable: firstVariable?.id ?? "",
        value: defaultFor(firstVariable),
      };
    case "scene_effect":
      return { type, id };
    case "insert_show":
      return {
        type,
        id,
        insert: "insert",
        asset: null,
        position: { x: 0.5, y: 0.43 },
        width: 0.24,
        style: "default",
        z: 0,
      };
    case "insert_hide":
      return { type, id, insert: "insert" };
    case "hotspots":
      return { type, id, complete: "manual" };
  }
}

export function duplicateStep(scene: Scene, index: number): Scene {
  const source = scene.steps[index];
  if (!source) return scene;
  const copy = structuredClone(source) as Step;
  copy.id = freshStepId(scene);
  const steps = [...scene.steps];
  steps.splice(index + 1, 0, copy);
  return { ...scene, steps };
}

export function moveStep(scene: Scene, index: number, delta: number): Scene {
  return reorderStep(scene, index, index + delta);
}

export function reorderStep(scene: Scene, from: number, to: number): Scene {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= scene.steps.length ||
    to >= scene.steps.length
  ) {
    return scene;
  }
  const steps = [...scene.steps];
  const [step] = steps.splice(from, 1);
  steps.splice(to, 0, step);
  return { ...scene, steps };
}

export function reorderItems<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return items;
  }
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function replaceScene(project: Project, scene: Scene): Project {
  return {
    ...project,
    scenes: { ...project.scenes, [scene.id]: scene },
  };
}

export function updateScene(
  project: Project,
  sceneId: string,
  mutator: (scene: Scene) => Scene,
): Project {
  const scene = project.scenes[sceneId];
  if (!scene) return project;
  return replaceScene(project, mutator(scene));
}

/** "New scene", then "New scene 2" and on: the first number that is free. */
export function freeSceneTitle(project: Project, base: string): string {
  const used = new Set(Object.values(project.scenes).map((scene) => scene.title.trim().toLocaleLowerCase()));
  let title = base;
  for (let number = 2; used.has(title.toLocaleLowerCase()); number += 1) title = `${base} ${number}`;
  return title;
}

export function createScene(project: Project): Scene {
  let index = 1;
  let id = "scene_1";
  while (project.scenes[id]) id = `scene_${++index}`;
  return {
    id,
    title: freeSceneTitle(project, t("scene.newScene")),
    graph_pos: { x: 0, y: 0 },
    steps: [],
    exit: { type: "end" },
  };
}

export function removeScene(project: Project, sceneId: string): Project | null {
  if (Object.keys(project.scenes).length <= 1) return null;
  const scenes = { ...project.scenes };
  delete scenes[sceneId];
  return { ...project, scenes };
}

export function emptyCondition(): Condition {
  return { all: [] };
}

/** What a condition first compares with: "yes" for a yes/no variable ("show
 * only if the key was found"), else the variable's own default. */
export function conditionValueFor(variable: Variable | undefined): Value {
  return variable?.kind === "bool" ? true : defaultFor(variable);
}

export function defaultComparison(variables: Variable[]): Comparison {
  const variable = variables[0];
  return {
    variable: variable?.id ?? "",
    op: "eq",
    value: conditionValueFor(variable),
  };
}

export function defaultEffect(variables: Variable[]): Effect {
  const variable = variables[0];
  return {
    type: "set",
    variable: variable?.id ?? "",
    value: defaultFor(variable),
  };
}

export function createExit(
  type: Exit["type"],
  project: Project,
  sceneId: string,
): Exit {
  const targets = Object.keys(project.scenes).filter((id) => id !== sceneId);
  const target = targets[0] ?? sceneId;
  switch (type) {
    case "goto":
      return { type, scene: target };
    case "choice":
      return { type, options: [] };
    case "branch":
      return { type, cases: [], default: target };
    case "end":
      return { type };
    default:
      return { type: "end" };
  }
}

export type ConnectChoiceMode = "replace" | "choose";

export type ConnectScenesResult =
  | { status: "connected"; project: Project; mode: "goto" | "choice_added" | "choice_created" }
  | { status: "menu"; project: Project }
  | { status: "branch"; project: Project }
  | { status: "exists"; project: Project }
  | { status: "noop"; project: Project };

/** Connect two scenes by editing the source scene's exit (never by appending
 * an unconditional jump that would bypass choices). Pure: returns a new
 * project and the UI records it as one undo step. */
export function connectScenes(
  project: Project,
  from: string,
  to: string,
  choiceMode?: ConnectChoiceMode,
): ConnectScenesResult {
  const source = project.scenes[from];
  const target = project.scenes[to];
  if (!source || !target) return { status: "noop", project };
  const targetTitle = target.title || to;
  switch (source.exit.type) {
    case "end":
      return {
        status: "connected",
        mode: "goto",
        project: updateScene(project, from, (scene) => ({
          ...scene,
          exit: { type: "goto", scene: to },
        })),
      };
    case "choice":
      if (source.exit.options.some((option) => option.target === to)) {
        return { status: "exists", project };
      }
      return {
        status: "connected",
        mode: "choice_added",
        project: updateScene(project, from, (scene) => ({
          ...scene,
          exit: {
            type: "choice",
            options: [
              ...(scene.exit.type === "choice" ? scene.exit.options : []),
              { text: targetTitle, target: to },
            ],
          },
        })),
      };
    case "goto": {
      const current = source.exit.scene;
      if (current === to) return { status: "exists", project };
      if (choiceMode === "replace") {
        return {
          status: "connected",
          mode: "goto",
          project: updateScene(project, from, (scene) => ({
            ...scene,
            exit: { type: "goto", scene: to },
          })),
        };
      }
      if (choiceMode === "choose") {
        const currentTitle = project.scenes[current]?.title ?? current;
        const options = [
          { text: currentTitle, target: current },
          ...(current === to ? [] : [{ text: targetTitle, target: to }]),
        ];
        return {
          status: "connected",
          mode: "choice_created",
          project: updateScene(project, from, (scene) => ({
            ...scene,
            exit: { type: "choice", options },
          })),
        };
      }
      return { status: "menu", project };
    }
    case "branch":
      return { status: "branch", project };
  }
}

/** The scene a "go to" exit leads to now: the one a replace would drop.
 * Its title, for the "Go here instead of …" menu. */
export function replacedTargetTitle(project: Project, from: string): string | null {
  const exit = project.scenes[from]?.exit;
  if (exit?.type !== "goto") return null;
  return project.scenes[exit.scene]?.title || exit.scene;
}

/** @deprecated Use connectScenes; retained for callers that only need a jump. */
export function connectScenesByJump(project: Project, from: string, to: string): Project {
  const scene = project.scenes[from];
  if (!scene || !project.scenes[to]) return project;
  const step = createStep("jump", project, scene);
  if (step.type !== "jump") return project;
  return updateScene(project, from, (current) => ({
    ...current,
    steps: [...current.steps, { ...step, to }],
  }));
}

export function createStepChoiceOption(
  project: Project,
  sceneId: string,
): StepChoiceOption {
  const target = Object.keys(project.scenes).find((id) => id !== sceneId) ?? sceneId;
  return { label: "", then: { goto: target } };
}

export function createChoiceOption(project: Project, sceneId: string): ChoiceOption {
  const target = Object.keys(project.scenes).find((id) => id !== sceneId) ?? sceneId;
  return { text: "", target };
}

export function createBranchCase(project: Project, sceneId: string): BranchCase {
  const target = Object.keys(project.scenes).find((id) => id !== sceneId) ?? sceneId;
  return { condition: emptyCondition(), target };
}

/** A line's words without its formatting tags: authors never see code. */
export function plainWords(text: string): string {
  return text.replace(/\{\{/g, "\u0000").replace(/\{[^}]*\}/g, "").replace(/\u0000/g, "{");
}

/** The names the artist gave: characters' names and scenes' titles. */
export type SummaryNames = { characters?: Project["characters"]; scenes?: Project["scenes"] };

/** A file's name without its folder and extension: "bg_rooftop". */
function fileName(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.anim\.json$/, "").replace(/\.[^.]+$/, "");
}

/** A step in a few plain words, by the names the artist gave, never ids or
 * paths (QA minor: "Анна · спокойная", not "anna_neutral · neutral"). */
export function stepSummary(step: Step, variables: Variable[] = [], names: SummaryNames = {}): string {
  const who = (id: string | null | undefined) => (id ? names.characters?.[id]?.display_name || id : "");
  switch (step.type) {
    case "background":
      return step.asset ? fileName(step.asset) : t("summary.noImage");
    case "show":
      return `${who(step.character) || "?"} · ${expressionLabel(step.expression) || "?"}`;
    case "choice":
      return `? ${tp("scene.optionCount", step.options.length)}`;
    case "jump": {
      const condition = formatCondition(step.when, { meta: { variables } });
      return `→ ${names.scenes?.[step.to]?.title || step.to || t("scene.pickScene")}${condition ? ` ${t("summary.if", { condition })}` : ""}`;
    }
    case "camera": {
      const num = (value: number) => String(Math.round(value * 100) / 100);
      return t("summary.camera", {
        zoom: num(step.zoom ?? 1),
        x: num(step.x ?? 0.5),
        y: num(step.y ?? 0.5),
        duration: step.duration_ms ?? 0,
      });
    }
    case "camera_shake":
      return t("summary.cameraShake", {
        strength: Math.round(step.strength * 100) / 100,
        duration: step.duration_ms,
      });
    case "hide":
      return who(step.character) || "?";
    case "line":
      return step.text ? `${step.speaker ? who(step.speaker) : t("summary.narration")}: ${plainWords(step.text).slice(0, 40)}` : t("summary.emptyLine");
    case "music":
      return step.asset ? `${fileName(step.asset)}${step.loop ? ` ${t("summary.loop")}` : ""}` : t("summary.stopMusic");
    case "sound":
      return step.asset ? fileName(step.asset) : t("summary.noSound");
    case "scene_effect": {
      const parts: string[] = [];
      if (step.blur != null) parts.push(`blur ${Math.round(step.blur * 10) / 10}`);
      if (step.dim != null) parts.push(`dim ${Math.round(step.dim * 100) / 100}`);
      if (step.tint) parts.push(`tint ${step.tint}`);
      if (step.desaturate != null) parts.push(`desat ${Math.round(step.desaturate * 100) / 100}`);
      return parts.length ? parts.join(" · ") : t("summary.emptyEffect");
    }
    case "insert_show":
      return `${step.insert || "?"} · ${step.style || "default"}`;
    case "insert_hide":
      return step.insert || "?";
    case "hotspots": {
      const count = step.views?.length
        ? step.views.reduce((total, view) => total + view.hotspots.length, 0)
        : step.hotspots?.length ?? 0;
      return `${count} · ${step.complete ?? "manual"}`;
    }
    case "set":
      {
        const variable = variables.find((item) => item.id === step.variable);
        const value =
          variable?.kind === "bool"
            ? step.value
              ? t("project.yes")
              : t("project.no")
            : String(step.value);
        const label = step.variable
          ? variableLabel({ meta: { variables } }, step.variable)
          : "?";
        return `${label} = ${value}`;
      }
    default:
      return "";
  }
}

/// Rough pagination estimate for the line form. Uses the theme's dialogue box
/// width and text size; it is a preview, not the player's real font metrics.
export function paginationEstimate(text: string, theme: Theme | null): {
  lines: number;
  pages: number;
  columns: number;
} {
  const dialogue = (theme?.dialogue ?? {}) as Record<string, unknown>;
  const box = (dialogue.box ?? {}) as Record<string, unknown>;
  const layout = (box.layout ?? {}) as Record<string, unknown>;
  const padding = (box.padding ?? {}) as Record<string, unknown>;
  const textStyle = (dialogue.text ?? {}) as Record<string, unknown>;
  const screen = (theme?.screen ?? {}) as Record<string, unknown>;
  const baseWidth = Number(screen.base_width ?? 1280);
  const marginLeft = Number(layout.margin_left ?? 24);
  const marginRight = Number(layout.margin_right ?? 24);
  const size = Math.max(8, Number(textStyle.size ?? 30));
  const boxWidth =
    layout.width != null ? Number(layout.width) : baseWidth - marginLeft - marginRight;
  const width = boxWidth - Number(padding.left ?? 0) - Number(padding.right ?? 0);
  const columns = Math.max(10, Math.floor(width / (size * 0.58)));
  const lines = text
    .split("\n")
    .map((line) => Math.max(1, Math.ceil(line.length / columns)))
    .reduce((sum, count) => sum + count, 0);
  const perPage = 3;
  return { lines, pages: Math.max(1, Math.ceil(lines / perPage)), columns };
}

/// Human-readable references to `sceneId` from other scenes' exits.
export function sceneReferences(project: Project, sceneId: string): string[] {
  const references: string[] = [];
  for (const scene of Object.values(project.scenes)) {
    if (scene.id === sceneId) continue;
    scene.steps.forEach((step, index) => {
      if (step.type === "jump" && step.to === sceneId) {
        references.push(t("scene.refJump", { scene: scene.title, step: index + 1 }));
      }
      if (step.type === "choice") {
        step.options.forEach((option, optionIndex) => {
          if (typeof option.then === "object" && option.then.goto === sceneId) {
            references.push(
              t("scene.refChoiceStep", { scene: scene.title, step: index + 1, option: optionIndex + 1 }),
            );
          }
        });
      }
    });
    const exit = scene.exit;
    if (exit.type === "goto" && exit.scene === sceneId) {
      references.push(t("scene.refGoto", { scene: scene.title }));
    }
    if (exit.type === "choice") {
      for (const option of exit.options) {
        if (option.target === sceneId) {
          references.push(t("scene.refChoiceExit", { scene: scene.title, label: option.text || t("scene.untitledOption") }));
        }
      }
    }
    if (exit.type === "branch") {
      if (exit.default === sceneId) {
        references.push(t("scene.refDefault", { scene: scene.title }));
      }
      exit.cases.forEach((branchCase, index) => {
        if (branchCase.target === sceneId) {
          references.push(t("scene.refCase", { scene: scene.title, case: index + 1 }));
        }
      });
    }
  }
  return references;
}

/** The problems of a scene for its row in the list: how many, and the gravest. */
export function sceneIssues(
  issues: { scene?: string | null; severity: string }[],
  sceneId: string,
): { count: number; severity: ProblemTone } | null {
  const own = issues.filter((issue) => issue.scene === sceneId);
  if (own.length === 0) return null;
  return { count: own.length, severity: problemTone(own)! };
}
