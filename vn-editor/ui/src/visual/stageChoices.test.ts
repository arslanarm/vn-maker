import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import {
  addAnswer,
  answerIndex,
  answerInNote,
  answers,
  answerToNewScene,
  buttonsOf,
  choiceHome,
  choiceOnStage,
  moveAnswer,
  newSceneTitle,
  removeAnswer,
  sameChoice,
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
    // Anything but an answer's words names no answer.
    for (const field of ["", "options", "options[].label", "options[x].label", "options[1]", "options[1].text", "exit.options[1].label", "views[0].options[1].label"]) {
      expect(answerIndex(field), field).toBeNull();
    }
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

describe("which choice the stage's answers belong to (QA D8)", () => {
  // Two choices in one scene: the stage must edit the selected one.
  const two = {
    ...project,
    scenes: {
      ...project.scenes,
      a: {
        ...project.scenes.a,
        steps: [
          ...project.scenes.a.steps,
          { type: "line", id: "l2", text: "Later" },
          { type: "choice", id: "c2", options: [{ label: "Again", then: "continue" }] },
        ],
      },
    },
  } as unknown as Project;
  const c1: ChoiceHome = { kind: "step", sceneId: "a", stepId: "c1" };
  const c2: ChoiceHome = { kind: "step", sceneId: "a", stepId: "c2" };
  const exit: ChoiceHome = { kind: "exit", sceneId: "a" };

  it("a selected choice step wins over the choice the player reports", () => {
    expect(choiceOnStage(two, "a", 2, c1)).toEqual(c2);
    expect(choiceOnStage(two, "a", 0, null)).toEqual(c1);
  });

  it("otherwise the reported choice, else the scene's end choice", () => {
    expect(choiceOnStage(two, "a", 1, c1)).toEqual(c1);
    expect(choiceOnStage(two, "a", 1, null)).toEqual(exit);
    expect(choiceOnStage(two, "b", 0, null)).toBeNull();
  });

  it("the scene's ending owns the stage when its own card is selected, even after a last choice step", () => {
    // The ending's card keeps the last step (c2) as the step index.
    expect(choiceOnStage(two, "a", 2, null, true)).toEqual(exit);
    expect(choiceOnStage(two, "a", 2, c2, true)).toEqual(exit);
    expect(choiceOnStage(two, "a", 2, null, false)).toEqual(c2);
    // A scene without an end choice: the flag changes nothing.
    expect(choiceOnStage(two, "b", 0, null, true)).toBeNull();
  });

  it("tells choices apart by scene and step", () => {
    expect(sameChoice(c1, { ...c1 })).toBe(true);
    expect(sameChoice(c1, c2)).toBe(false);
    expect(sameChoice(exit, { kind: "exit", sceneId: "a" })).toBe(true);
    expect(sameChoice(exit, { kind: "exit", sceneId: "b" })).toBe(false);
    expect(sameChoice(c1, exit)).toBe(false);
    expect(sameChoice(null, c1)).toBe(false);
  });

  it("only the buttons of the edited choice take typing; another choice's are foreign", () => {
    const mine = [{ index: 0, home: c2 }, { index: 1, home: null }];
    expect(buttonsOf(c2, mine)).toEqual({ mine, foreign: false });
    const other = [{ index: 0, home: c1 }, { index: 1, home: c1 }];
    expect(buttonsOf(c2, other)).toEqual({ mine: [], foreign: true });
    expect(buttonsOf(null, other)).toEqual({ mine: [], foreign: true });
    expect(buttonsOf(c2, [])).toEqual({ mine: [], foreign: false });
  });
});

describe("the words of an answer in a note", () => {
  it("quotes a short answer in full, without formatting tags", () => {
    expect(answerInNote("Say hello")).toEqual({ text: "Say hello" });
    expect(answerInNote(" {b}Say{/b}  {color=#ff0000}hello{/color} {{now} ")).toEqual({ text: "Say hello {now}" });
    expect(answerInNote("a".repeat(32))).toEqual({ text: "a".repeat(32) });
  });

  it("cuts a long one at a word and keeps the whole text apart", () => {
    const long = "Привет! Давно не виделись, как ты поживаешь?";
    expect(answerInNote(long)).toEqual({ text: "Привет! Давно не виделись, как…", full: long });
    // A word that ends right at the limit stays; no comma before "…".
    expect(answerInNote(`${"a".repeat(15)} ${"b".repeat(16)} c`)?.text).toBe(`${"a".repeat(15)} ${"b".repeat(16)}…`);
    expect(answerInNote(`${"a".repeat(20)}, ${"b".repeat(20)}`)?.text).toBe(`${"a".repeat(20)}…`);
    // One long word, or a language without spaces; an emoji is never halved.
    expect(answerInNote("好".repeat(40))?.text).toBe(`${"好".repeat(32)}…`);
    expect(answerInNote("🙂".repeat(40))?.text).toBe(`${"🙂".repeat(32)}…`);
  });

  it("has nothing to quote without words", () => {
    for (const text of ["", "   ", "{b}{/b}"]) expect(answerInNote(text)).toBeNull();
  });
});
