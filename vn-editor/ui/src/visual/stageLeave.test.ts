import { describe, expect, it } from "vitest";
import { keepsTyping, type StageNow, type TypingAt } from "./stageLeave";

const line: TypingAt = { scene: "s", moment: 2, answer: null };
const answer: TypingAt = { scene: "s", moment: 2, answer: 1 };
const now = (patch: Partial<StageNow> = {}): StageNow => ({ scene: "s", moment: 2, selectedId: "game.dialogue.text", live: true, ...patch });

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
});
