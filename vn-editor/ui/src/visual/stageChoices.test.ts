import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import {
  addAnswer,
  answerIndex,
  answers,
  answerToNewScene,
  choiceHome,
  moveAnswer,
  newSceneTitle,
  removeAnswer,
  setAnswerText,
  setAnswerCondition,
  setDestination,
  answerCondition,
  type ChoiceHome,
} from "./stageChoices";

const project = {
  format_version: 8,
  meta: { title: "T", start_scene: "a" },
  characters: {},
  variables: [],
  scenes: {
    a: {
      id: "a",
      title: "Start",
      graph_pos: { x: 100, y: 50 },
      steps: [
        {
          type: "choice",
          id: "c1",
          options: [
            { label: "Stay", then: "continue" },
            { label: "Run {b}away{/b}", then: { goto: "b" }, condition: { all: [] } },
          ],
        },
      ],
      exit: { type: "choice", options: [{ text: "Left", target: "b" }, { text: "Right", target: "a" }] },
    },
    b: { id: "b", title: "Run away", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } },
  },
} as unknown as Project;

const step: ChoiceHome = { kind: "step", sceneId: "a", stepId: "c1" };
const exit: ChoiceHome = { kind: "exit", sceneId: "a" };
const texts = (next: Project, home: ChoiceHome) => answers(next, home).map((answer) => answer.text);

describe("which choice a button belongs to", () => {
  it("reads the player's field", () => {
    expect(choiceHome(project, "a", "c1", "options[1].label")).toEqual(step);
    expect(choiceHome(project, "a", undefined, "exit.options[0].text")).toEqual(exit);
    expect(choiceHome(project, "a", "missing", "options[0].label")).toBeNull();
    expect(answerIndex("exit.options[12].text")).toBe(12);
    expect(answerIndex(undefined)).toBeNull();
  });

  it("lists answers with where they lead", () => {
    expect(answers(project, step)).toEqual([
      { text: "Stay", to: "continue", conditional: false },
      { text: "Run {b}away{/b}", to: { scene: "b" }, conditional: true },
    ]);
    expect(answers(project, exit).map((answer) => answer.to)).toEqual([{ scene: "b" }, { scene: "a" }]);
  });
});

describe("editing answers", () => {
  it("types an answer", () => {
    expect(texts(setAnswerText(project, step, 0, "Wait"), step)).toEqual(["Wait", "Run {b}away{/b}"]);
    expect(texts(setAnswerText(project, exit, 1, "East"), exit)).toEqual(["Left", "East"]);
  });

  it("adds an empty answer after the one being typed", () => {
    const added = addAnswer(project, step, 0);
    expect(texts(added, step)).toEqual(["Stay", "", "Run {b}away{/b}"]);
    expect(answers(added, step)[1].to).toBe("continue");
    // At the end of a scene it leads where the answer before it leads.
    expect(answers(addAnswer(project, exit, 0), exit)[1]).toEqual({ text: "", to: { scene: "b" }, conditional: false });
  });

  it("removes and reorders answers, keeping their conditions", () => {
    const one = removeAnswer(project, step, 0);
    expect(texts(one, step)).toEqual(["Run {b}away{/b}"]);
    // The last answer stays: a choice needs one.
    expect(removeAnswer(one, step, 0)).toBe(one);
    const moved = moveAnswer(project, step, 1, 0);
    expect(texts(moved, step)).toEqual(["Run {b}away{/b}", "Stay"]);
    expect(answers(moved, step)[0].conditional).toBe(true);
    expect(moveAnswer(project, step, 0, 5)).toEqual(project);
  });

  it("adds, edits and removes an answer condition, for step and exit choices", () => {
    expect(answerCondition(project, step, 0)).toBeNull();
    expect(answerCondition(project, step, 1)).toEqual({ all: [] });
    const added = setAnswerCondition(project, step, 0, { all: [] });
    expect(answerCondition(added, step, 0)).toEqual({ all: [] });
    expect(answers(added, step)[0].conditional).toBe(true);
    const edited = setAnswerCondition(added, step, 0, { all: [{ variable: "flag", op: "eq", value: true }] });
    expect(answerCondition(edited, step, 0)).toEqual({ all: [{ variable: "flag", op: "eq", value: true }] });
    const removed = setAnswerCondition(edited, step, 0, null);
    expect(answerCondition(removed, step, 0)).toBeNull();
    expect(answers(removed, step)[0].conditional).toBe(false);
    // Exit answers live on the scene exit; other answers are untouched.
    const exitAdded = setAnswerCondition(project, exit, 1, { all: [] });
    expect(answerCondition(exitAdded, exit, 0)).toBeNull();
    expect(answerCondition(exitAdded, exit, 1)).toEqual({ all: [] });
    expect((setAnswerCondition(exitAdded, exit, 1, null).scenes.a.exit as { options: Record<string, unknown>[] }).options[1]).not.toHaveProperty("condition");
  });

  it("changes where an answer leads", () => {
    expect(answers(setDestination(project, step, 0, { scene: "b" }), step)[0].to).toEqual({ scene: "b" });
    expect(answers(setDestination(project, step, 1, "continue"), step)[1].to).toBe("continue");
    // A scene's last choice has nothing to go on with.
    expect(setDestination(project, exit, 0, "continue")).toBe(project);
  });
});

describe("new scene from an answer", () => {
  it("names the scene after the answer, without tags, and never twice", () => {
    expect(newSceneTitle("Run {b}away{/b}", ["Start"], "New scene")).toBe("Run away");
    expect(newSceneTitle("Run away", ["Run away", "run away (2)"], "New scene")).toBe("Run away (3)");
    expect(newSceneTitle("  ", [], "New scene")).toBe("New scene");
    expect(newSceneTitle("{{braces}", [], "New scene")).toBe("{braces}");
    expect(newSceneTitle("A very long answer that keeps going on and on and on", [], "x")).toBe("A very long answer that keeps going on…");
  });

  it("makes the scene beside this one and links the answer to it", () => {
    const made = answerToNewScene(project, step, 0, "New scene");
    expect(made.sceneId).toBe("scene_1");
    expect(made.project.scenes.scene_1).toMatchObject({ title: "Stay", graph_pos: { x: 380, y: 50 }, steps: [], exit: { type: "end" } });
    expect(answers(made.project, step)[0].to).toEqual({ scene: "scene_1" });
    const fromExit = answerToNewScene(project, exit, 1, "New scene");
    expect(fromExit.project.scenes[fromExit.sceneId].title).toBe("Right");
    expect(answers(fromExit.project, exit)[1].to).toEqual({ scene: fromExit.sceneId });
  });
});
