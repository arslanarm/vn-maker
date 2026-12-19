import { afterEach, describe, expect, it } from "vitest";
import type { Scene } from "../gen/Scene";
import { setCurrentLocale } from "../i18n";
import { assumedNote, stageAssumedLine } from "./assumedNote";

afterEach(() => setCurrentLocale("en"));

// Moments as on the strip: [bg, line] = 1, [choice] = 2, [jump] = 3, [line] = 4, [choice] = 5.
const scene = {
  steps: [
    { type: "background", id: "b", asset: "assets/bg.png" },
    { type: "line", id: "l1", text: "Hi" },
    { type: "choice", id: "c1", options: [{ label: "Ask", then: "continue" }] },
    { type: "jump", id: "j", to: "other" },
    { type: "line", id: "l2", text: "Later" },
    { type: "choice", id: "c2", options: [{ label: "Stay", then: "continue" }] },
  ],
  exit: { type: "end" },
} as unknown as Pick<Scene, "steps" | "exit">;

const stayed = [
  "stayed in this scene: no jump before the selected step was taken",
  "step 2: took answer 1 to stay in this scene",
];

describe("the note above the stage says what the still assumed (#29ztwput)", () => {
  it("a still that stayed in the scene reads as one sentence with moment numbers", () => {
    expect(assumedNote(stayed, scene)).toBe(
      "Shown as if you stay in this scene: jumps before the selected moment are skipped; at moment 2, answer 1 is picked.",
    );
    setCurrentLocale("ru");
    expect(assumedNote(stayed, scene)).toBe(
      "Показано, если остаться в этой сцене: переходы до выбранного момента пропущены; в моменте 2 выбран ответ 1.",
    );
  });

  it("a choice or active zones passed over name their moment", () => {
    expect(assumedNote(["step 2: passed over the choice to stay in this scene"], scene)).toBe(
      "Shown as if you stay in this scene: at moment 2, the choice is skipped.",
    );
    setCurrentLocale("ru");
    expect(assumedNote(["step 5: passed over the active zones to stay in this scene"], scene)).toBe(
      "Показано, если остаться в этой сцене: в моменте 5 активные зоны пропущены.",
    );
  });

  it("other assumptions keep the old line", () => {
    expect(assumedNote(["step 2: took the first visible choice option"], scene)).toBe(
      "Shown assuming: step 2: took the first visible choice option",
    );
  });
});

describe("stageAssumedLine", () => {
  it("says where the carried-over stage comes from, first, in one line with the rest", () => {
    expect(stageAssumedLine({ scene: "Rooftop", count: 1 }, [], scene)).toBe("Shown: background and characters as at the end of “Rooftop”.");
    expect(stageAssumedLine({ scene: "Rooftop", count: 3 }, [], scene)).toBe("Shown: background and characters as at the end of “Rooftop” (first of 3 scenes).");
    expect(stageAssumedLine({ scene: "Rooftop", count: 1 }, ["step 0: took the first visible choice option"], scene)).toBe(
      "Shown: background and characters as at the end of “Rooftop”; Shown assuming: step 0: took the first visible choice option",
    );
    expect(stageAssumedLine(null, [], scene)).toBeNull();
    setCurrentLocale("ru");
    expect(stageAssumedLine({ scene: "Крыша", count: 2 }, [], scene)).toBe("Показано: фон и персонажи — как в конце «Крыша» (первая из 2 сцен).");
  });
});
