import { describe, expect, it } from "vitest";
import { keepsTyping, type StageNow, type TypingAt, startsElsewhere } from "./stageLeave";

const line: TypingAt = { scene: "s", moment: 2, ending: false, answer: null };
const answer: TypingAt = { scene: "s", moment: 2, ending: false, answer: 1 };
const now = (patch: Partial<StageNow> = {}): StageNow => ({ scene: "s", moment: 2, ending: false, selectedId: "game.dialogue.text", live: true, ...patch });

describe("typing on the stage closes when the line is left", () => {
  it("stays while its line is selected on its moment", () => {
    expect(keepsTyping(line, now())).toBe(true);
  });

  it("closes when the selection goes or moves to something else", () => {
    expect(keepsTyping(line, now({ selectedId: null }))).toBe(false);
    expect(keepsTyping(line, now({ selectedId: "game.background" }))).toBe(false);
    expect(keepsTyping(line, now({ selectedId: "game.choice.0" }))).toBe(false);
    expect(keepsTyping(line, now({ selectedId: "game.dialogue.box" }))).toBe(false);
  });

  it("closes on another moment, another scene, or a stage that is not live", () => {
    expect(keepsTyping(line, now({ moment: 3 }))).toBe(false);
    expect(keepsTyping(line, now({ scene: "t" }))).toBe(false);
    expect(keepsTyping(line, now({ live: false }))).toBe(false);
  });

  it("an answer stays only while that answer is selected", () => {
    expect(keepsTyping(answer, now({ selectedId: "game.choice.1" }))).toBe(true);
    expect(keepsTyping(answer, now({ selectedId: "game.choice.0" }))).toBe(false);
    expect(keepsTyping(answer, now())).toBe(false);
    expect(keepsTyping(answer, now({ selectedId: "game.choice.1", moment: 1 }))).toBe(false);
  });

  it("closes on the ending's own card, which keeps the last step (#2fyyf28c)", () => {
    expect(keepsTyping(answer, now({ selectedId: "game.choice.1", ending: true }))).toBe(false);
    expect(keepsTyping({ ...answer, ending: true }, now({ selectedId: "game.choice.1", ending: true }))).toBe(true);
  });
});

describe("startsElsewhere: the stage waits to type, the artist goes on", () => {
  const key = (name: string, repeat = false) => ({ type: "keydown", key: name, repeat });

  it("a press anywhere but the stage's field and the shown card", () => {
    for (const place of ["field", "control", "none"] as const) expect(startsElsewhere({ type: "pointerdown" }, place)).toBe(true);
    for (const place of ["stage", "card"] as const) expect(startsElsewhere({ type: "pointerdown" }, place)).toBe(false);
  });

  it("focus in a field; a menu giving it back to its button is not the artist", () => {
    expect(startsElsewhere({ type: "focusin" }, "field")).toBe(true);
    for (const place of ["stage", "card", "control", "none"] as const) expect(startsElsewhere({ type: "focusin" }, place)).toBe(false);
  });

  it("keys that leave or press a control; never letters, nor keys held for the stage", () => {
    expect(startsElsewhere(key("Tab"), "none")).toBe(true);
    expect(startsElsewhere(key("Enter"), "control")).toBe(true);
    expect(startsElsewhere(key("Enter", true), "control")).toBe(false);
    expect(startsElsewhere(key("a"), "control")).toBe(false);
    expect(startsElsewhere(key("Enter"), "stage")).toBe(false);
    expect(startsElsewhere(key("Enter"), "none")).toBe(false);
  });
});
