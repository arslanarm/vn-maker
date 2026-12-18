/** Lines of a scene, edited on the stage. Pure: no DOM, no store. */
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { freshStepId, updateScene } from "../scene/model";

export type LineStep = Extract<Step, { type: "line" }>;

export function lineStep(project: Project, sceneId: string, stepId: string): LineStep | null {
  const step = project.scenes[sceneId]?.steps.find((item) => item.id === stepId);
  return step?.type === "line" ? step : null;
}

function editLine(project: Project, sceneId: string, stepId: string, edit: (step: LineStep) => LineStep): Project {
  return updateScene(project, sceneId, (scene) => ({
    ...scene,
    steps: scene.steps.map((step) => (step.id === stepId && step.type === "line" ? edit(step) : step)),
  }));
}

export function setLineText(project: Project, sceneId: string, stepId: string, text: string): Project {
  return editLine(project, sceneId, stepId, (step) => ({ ...step, text }));
}

/** `null` makes it narration. */
export function setSpeaker(project: Project, sceneId: string, stepId: string, speaker: string | null): Project {
  return editLine(project, sceneId, stepId, (step) => {
    const { speaker: _old, ...rest } = step;
    return speaker ? { ...rest, speaker } : rest;
  });
}

/** Enter while typing: this line keeps `first`, and a new line after it, said
 * by the same speaker in the same way, gets `second`. */
export function splitLineStep(
  project: Project,
  sceneId: string,
  stepId: string,
  first: string,
  second: string,
): { project: Project; stepId: string } | null {
  const scene = project.scenes[sceneId];
  const at = scene?.steps.findIndex((step) => step.id === stepId) ?? -1;
  const step = at >= 0 ? scene.steps[at] : null;
  if (!scene || step?.type !== "line") return null;
  const id = freshStepId(scene);
  const next: LineStep = { ...step, id, text: second };
  const steps = [...scene.steps];
  steps.splice(at, 1, { ...step, text: first }, next);
  return { project: { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } }, stepId: id };
}

export function removeStep(project: Project, sceneId: string, stepId: string): Project {
  return updateScene(project, sceneId, (scene) => ({ ...scene, steps: scene.steps.filter((step) => step.id !== stepId) }));
}

/** The line shown at this step: the latest line up to it. */
export function lineAt(project: Project, sceneId: string, stepIndex: number): LineStep | null {
  const steps = project.scenes[sceneId]?.steps ?? [];
  for (let index = Math.min(stepIndex, steps.length - 1); index >= 0; index -= 1) {
    const step = steps[index];
    if (step.type === "line") return step;
  }
  return null;
}

/** Rows the panel's text box takes: all of a short line, the start of a long
 * one (it scrolls past eight rows). */
const LINE_TEXT_ROWS = { min: 3, max: 8, letters: 34 };
export function lineTextRows(text: string): number {
  const rows = text.split("\n").reduce((sum, row) => sum + Math.max(1, Math.ceil(row.length / LINE_TEXT_ROWS.letters)), 0);
  return Math.min(LINE_TEXT_ROWS.max, Math.max(LINE_TEXT_ROWS.min, rows));
}
