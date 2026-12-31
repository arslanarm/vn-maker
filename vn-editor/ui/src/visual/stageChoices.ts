/** Answers of a choice, edited on the stage. A choice is either a step in the
 * middle of a scene (an answer can go on with the scene) or the end of a scene
 * (every answer leads to a scene). Pure: no DOM, no store. */
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Condition } from "../gen/Condition";
import { createScene, updateScene } from "../scene/model";

export type ChoiceHome = { kind: "step"; sceneId: string; stepId: string } | { kind: "exit"; sceneId: string };

/** Where an answer leads: another scene, or on with this one. */
export type Destination = { scene: string } | "continue";

export interface Answer {
  text: string;
  to: Destination;
  /** It has a condition: shown only when something is remembered. */
  conditional: boolean;
}

/** The choice that the player draws with these answers, from the field the
 * player reports for its buttons (`options[1].label`, `exit.options[0].text`). */
export function choiceHome(project: Project, sceneId: string, stepId: string | undefined, field: string | undefined): ChoiceHome | null {
  const scene = project.scenes[sceneId];
  if (!scene || !field) return null;
  if (field.startsWith("exit.options[")) return scene.exit.type === "choice" ? { kind: "exit", sceneId } : null;
  const step = stepId ? scene.steps.find((item) => item.id === stepId) : undefined;
  return step?.type === "choice" ? { kind: "step", sceneId, stepId: step.id } : null;
}

/** Which choice the stage's answers belong to (QA D8). The scene's ending
 * when its own card is selected (`exitShown`: the step index then still
 * points at the last step, which may be a choice). Otherwise a selected choice
 * step always wins: the stage and the panel edit the same answers. Otherwise
 * the choice the player reports for its buttons, else the scene's end choice. */
export function choiceOnStage(
  project: Project,
  sceneId: string,
  stepIndex: number,
  reported: ChoiceHome | null,
  exitShown = false,
): ChoiceHome | null {
  const scene = project.scenes[sceneId];
  if (exitShown && scene?.exit.type === "choice") return { kind: "exit", sceneId };
  const step = scene?.steps[stepIndex];
  if (step?.type === "choice") return { kind: "step", sceneId, stepId: step.id };
  if (reported) return reported;
  return scene?.exit.type === "choice" ? { kind: "exit", sceneId } : null;
}

export function sameChoice(a: ChoiceHome | null, b: ChoiceHome | null): boolean {
  if (!a || !b) return false;
  if (a.kind !== b.kind || a.sceneId !== b.sceneId) return false;
  return a.kind === "exit" || (b.kind === "step" && a.stepId === b.stepId);
}

/** The answer buttons the stage may type on: only those the player drew for
 * `home`. A button from another choice (an older player that shows another
 * one) gets no field: its answers are not the ones being edited. A button
 * that does not say whose it is counts as `home`'s. */
export function buttonsOf<T extends { home: ChoiceHome | null }>(home: ChoiceHome | null, buttons: T[]): { mine: T[]; foreign: boolean } {
  if (!home) return { mine: [], foreign: buttons.length > 0 };
  const mine = buttons.filter((button) => button.home === null || sameChoice(button.home, home));
  return { mine, foreign: mine.length < buttons.length };
}

/** Which answer of the choice a button is, from the same field. Null when the
 * field is missing or is not an answer's words. */
export function answerIndex(field: string | undefined): number | null {
  const match = field ? /^(?:options\[(?=\d+\]\.label$)|exit\.options\[(?=\d+\]\.text$))(\d+)\]/.exec(field) : null;
  return match ? Number(match[1]) : null;
}

export function answers(project: Project, home: ChoiceHome): Answer[] {
  const scene = project.scenes[home.sceneId];
  if (!scene) return [];
  if (home.kind === "exit") {
    return scene.exit.type === "choice"
      ? scene.exit.options.map((option) => ({ text: option.text, to: { scene: option.target }, conditional: Boolean(option.condition) }))
      : [];
  }
  const step = scene.steps.find((item) => item.id === home.stepId);
  if (step?.type !== "choice") return [];
  return step.options.map((option) => ({
    text: option.label,
    to: option.then === "continue" ? "continue" : { scene: option.then.goto },
    conditional: Boolean(option.condition),
  }));
}

type Lists = {
  exit: Extract<Scene["exit"], { type: "choice" }>["options"];
  step: Extract<Scene["steps"][number], { type: "choice" }>["options"];
};

/** Change the list of answers of either kind of choice. */
function editAnswers(
  project: Project,
  home: ChoiceHome,
  edit: <T extends Lists["exit"][number] | Lists["step"][number]>(options: T[], make: (from?: T) => T) => T[],
): Project {
  return updateScene(project, home.sceneId, (scene) => {
    if (home.kind === "exit") {
      if (scene.exit.type !== "choice") return scene;
      const fallback = scene.exit.options[0]?.target ?? scene.id;
      const options = edit(scene.exit.options, (from) => ({ text: "", target: from?.target ?? fallback }));
      return { ...scene, exit: { ...scene.exit, options } };
    }
    return {
      ...scene,
      steps: scene.steps.map((step) =>
        step.id === home.stepId && step.type === "choice"
          ? { ...step, options: edit(step.options, () => ({ label: "", then: "continue" as const })) }
          : step,
      ),
    };
  });
}

export function setAnswerText(project: Project, home: ChoiceHome, index: number, text: string): Project {
  return editAnswers(project, home, (options) =>
    options.map((option, at) => (at !== index ? option : "label" in option ? { ...option, label: text } : { ...option, text })),
  );
}

/** Enter: a new empty answer after `index`. In a scene's last choice it leads
 * where the answer before it leads; in the middle of a scene it goes on. */
export function addAnswer(project: Project, home: ChoiceHome, index: number): Project {
  return editAnswers(project, home, (options, make) => [
    ...options.slice(0, index + 1),
    make(options[index]),
    ...options.slice(index + 1),
  ]);
}

/** A choice keeps at least one answer: removing the last one does nothing. */
export function removeAnswer(project: Project, home: ChoiceHome, index: number): Project {
  if (answers(project, home).length <= 1) return project;
  return editAnswers(project, home, (options) => options.filter((_, at) => at !== index));
}

export function moveAnswer(project: Project, home: ChoiceHome, from: number, to: number): Project {
  return editAnswers(project, home, (options) => {
    if (from === to || from < 0 || to < 0 || from >= options.length || to >= options.length) return options;
    const next = [...options];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
  });
}

/** A scene's last choice cannot go on with the scene: there is nothing after it. */
export function setDestination(project: Project, home: ChoiceHome, index: number, to: Destination): Project {
  if (home.kind === "exit" && to === "continue") return project;
  return editAnswers(project, home, (options) =>
    options.map((option, at) => {
      if (at !== index) return option;
      if ("label" in option) return { ...option, then: to === "continue" ? ("continue" as const) : { goto: to.scene } };
      return { ...option, target: (to as { scene: string }).scene };
    }),
  );
}

/** The condition of one answer, or null when it is always shown. */
export function answerCondition(project: Project, home: ChoiceHome, index: number): Condition | null {
  const scene = project.scenes[home.sceneId];
  if (!scene) return null;
  if (home.kind === "exit") {
    if (scene.exit.type !== "choice") return null;
    return scene.exit.options[index]?.condition ?? null;
  }
  const step = scene.steps.find((item) => item.id === home.stepId);
  if (step?.type !== "choice") return null;
  return step.options[index]?.condition ?? null;
}

/** Set, replace or remove (null) the condition of one answer. */
export function setAnswerCondition(project: Project, home: ChoiceHome, index: number, condition: Condition | null): Project {
  return editAnswers(project, home, (options) =>
    options.map((option, at) => {
      if (at !== index) return option;
      const next = { ...option } as typeof option & { condition?: Condition };
      if (condition) next.condition = condition;
      else delete next.condition;
      return next;
    }),
  );
}

/** An answer's words without their formatting tags, on one line. */
export function plainAnswer(text: string): string {
  return text.replace(/\{\{/g, "\u0000").replace(/\{[^}]*\}/g, "").replace(/\u0000/g, "{").replace(/\s+/g, " ").trim();
}

/** The longest answer a note quotes in full. */
const NOTE_ANSWER_MAX = 32;

/** An answer's words in a note: cut at a word, with "…". `full` is set only
 * when they were cut. Null for an answer without words. */
export function answerInNote(text: string): { text: string; full?: string } | null {
  const full = plainAnswer(text);
  if (!full) return null;
  const letters = Array.from(full);
  if (letters.length <= NOTE_ANSWER_MAX) return { text: full };
  // One letter more shows whether the last word ends right at the limit.
  const head = letters.slice(0, NOTE_ANSWER_MAX + 1).join("");
  const words = /\s/.test(head) ? head.replace(/\s+\S*$/, "") : letters.slice(0, NOTE_ANSWER_MAX).join("");
  return { text: `${words.replace(/[\s,;:–—-]+$/, "") || words}…`, full };
}

/** A title for the scene an answer opens: the answer's words, short. `fallback`
 * is a free title for an answer without words. */
export function newSceneTitle(answer: string, taken: string[], fallback: string): string {
  const plain = plainAnswer(answer);
  const words = plain.length > 40 ? `${plain.slice(0, 39).replace(/\s+\S*$/, "")}…` : plain;
  if (!words) return fallback;
  const base = words;
  const used = new Set(taken.map((title) => title.toLocaleLowerCase()));
  if (!used.has(base.toLocaleLowerCase())) return base;
  let number = 2;
  while (used.has(`${base} (${number})`.toLocaleLowerCase())) number += 1;
  return `${base} (${number})`;
}

/** "New scene" from an answer: the scene is made beside this one on the Map
 * and the answer leads to it. */
export function answerToNewScene(project: Project, home: ChoiceHome, index: number): { project: Project; sceneId: string } {
  const from = project.scenes[home.sceneId];
  const answer = answers(project, home)[index];
  if (!from || !answer) return { project, sceneId: home.sceneId };
  const scene = createScene(project);
  const title = newSceneTitle(answer.text, Object.values(project.scenes).map((item) => item.title), scene.title);
  const position = { x: from.graph_pos.x + 280, y: from.graph_pos.y + index * 120 };
  const added: Project = { ...project, scenes: { ...project.scenes, [scene.id]: { ...scene, title, graph_pos: position } } };
  return { project: setDestination(added, home, index, { scene: scene.id }), sceneId: scene.id };
}
