import { afterEach, describe, expect, it } from "vitest";
import type { Scene } from "../gen/Scene";
import { setCurrentLocale } from "../i18n";
import { assumedNote, stageAssumedLine, withAfterChoice, type LeadInNote } from "./assumedNote";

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
      "Shown: jumps before the selected moment are skipped; at moment 2, answer 1 is picked.",
    );
    setCurrentLocale("ru");
    expect(assumedNote(stayed, scene)).toBe(
      "Показано: переходы до выбранного момента пропущены; в моменте 2 выбран ответ 1.",
    );
  });

  it("a choice or active zones passed over name their moment", () => {
    expect(assumedNote(["step 2: passed over the choice to stay in this scene"], scene)).toBe(
      "Shown: at moment 2, the choice is skipped.",
    );
    setCurrentLocale("ru");
    expect(assumedNote(["step 5: passed over the active zones to stay in this scene"], scene)).toBe(
      "Показано: в моменте 5 активные зоны пропущены.",
    );
  });

  it("plain words with the strip's card number and the scene's title (QA D3)", () => {
    const titles = { other: "Hallway" };
    expect(assumedNote(["step 2: took the first visible choice option"], scene)).toBe(
      "Shown: at moment 2, the first answer the player can pick was chosen.",
    );
    expect(assumedNote(["step 5: took the first visible hotspot"], scene)).toBe(
      "Shown: at moment 5, the first zone the player can click was clicked.",
    );
    expect(assumedNote(['step 3 jumped to scene "other"'], scene, titles)).toBe(
      "Shown: at moment 3, the story went to “Hallway”.",
    );
    expect(assumedNote(["stopped after too many transitions"], scene)).toBe("Shown: preview stopped: too many jumps in a row.");
    // A scene with no title is named by its id; unknown words stay as they are.
    expect(assumedNote(['step 3 jumped to scene "other"'], scene)).toBe("Shown: at moment 3, the story went to “other”.");
    expect(assumedNote(["something new"], scene)).toBe("Shown: something new.");
    setCurrentLocale("ru");
    expect(assumedNote(["step 2: took the first visible choice option", 'step 3 jumped to scene "other"'], scene, { other: "Коридор" })).toBe(
      "Показано: в моменте 2 выбран первый доступный ответ; в моменте 3 история ушла в «Коридор».",
    );
    expect(assumedNote(["step 5: took the first visible hotspot"], scene)).toBe("Показано: в моменте 5 нажата первая доступная зона.");
    expect(assumedNote(["stopped after too many transitions"], scene)).toBe("Показано: показ остановлен: слишком много переходов подряд.");
  });

  it("says a choice was passed only once: not again when vn-core already named the answer", () => {
    const after = "earlier in the scene, the first answer the player can pick was chosen";
    expect(withAfterChoice(["step 2: took the first visible choice option"], after)).toEqual(["step 2: took the first visible choice option"]);
    expect(withAfterChoice(["step 2: took answer 1 to stay in this scene"], after)).toEqual(["step 2: took answer 1 to stay in this scene"]);
    expect(withAfterChoice(["step 2: passed over the choice to stay in this scene"], after)).toHaveLength(1);
    expect(withAfterChoice([], after)).toEqual([after]);
    expect(withAfterChoice(["step 5: took the first visible hotspot"], after)).toEqual(["step 5: took the first visible hotspot", after]);
  });
});

describe("stageAssumedLine", () => {
  it("names what came over from the scene leading in, first, under one prefix with the rest", () => {
    const rooftop = (what: "background" | "characters" | "both", count = 0) => ({ what, scene: "Rooftop", way: { kind: "exit" as const }, ways: count });
    expect(stageAssumedLine(rooftop("both"), [], scene)).toBe("Shown: background and characters as at the end of “Rooftop”.");
    expect(stageAssumedLine(rooftop("background"), [], scene)).toBe("Shown: background as at the end of “Rooftop”.");
    expect(stageAssumedLine(rooftop("characters"), [], scene)).toBe("Shown: characters as at the end of “Rooftop”.");
    expect(stageAssumedLine(rooftop("both", 3), [], scene)).toBe("Shown: background and characters as at the end of “Rooftop” (first of 3 ways in).");
    expect(stageAssumedLine(rooftop("background"), ["step 0: took the first visible choice option"], scene)).toBe(
      "Shown: background as at the end of “Rooftop”; at moment 1, the first answer the player can pick was chosen.",
    );
    expect(stageAssumedLine(null, [], scene)).toBeNull();
    setCurrentLocale("ru");
    expect(stageAssumedLine({ what: "both", scene: "Крыша", way: { kind: "exit" }, ways: 2 }, [], scene)).toBe("Показано: фон и персонажи — как в конце «Крыша» (первый из 2 путей сюда).");
    expect(stageAssumedLine({ what: "background", scene: "Крыша", way: { kind: "exit" }, ways: 0 }, [], scene)).toBe("Показано: фон — как в конце «Крыша».");
    expect(stageAssumedLine({ what: "characters", scene: "Крыша", way: { kind: "exit" }, ways: 0 }, [], scene)).toBe("Показано: персонажи — как в конце «Крыша».");
  });

  it("names the way it came: a jump, an answer, a zone (#wwv3udgy)", () => {
    const line = (way: LeadInNote["way"], ways = 0, full = false) =>
      stageAssumedLine({ what: "characters", scene: "Pier", way, ways }, [], scene, {}, full);
    expect(line({ kind: "jump" })).toBe("Shown: characters as in “Pier” before the jump.");
    expect(line({ kind: "answer", answer: "{b}Stay{/b}" }, 2)).toBe("Shown: characters as in “Pier” at the answer “Stay” (first of 2 ways in).");
    expect(line({ kind: "zone" })).toBe("Shown: characters as in “Pier” when the zone is clicked.");
    expect(line({ kind: "zone", zone: "Door" })).toBe("Shown: characters as in “Pier” when the zone “Door” is clicked.");
    // Without words an answer goes by its number.
    expect(line({ kind: "answer", answer: " ", option: 1 })).toBe("Shown: characters as in “Pier” at the answer “2”.");
    // A long answer is cut; the hint has all of it.
    const long = "Take the lantern and go down to the pier alone";
    expect(line({ kind: "answer", answer: long })).toBe("Shown: characters as in “Pier” at the answer “Take the lantern and go down to…”.");
    expect(line({ kind: "answer", answer: long }, 0, true)).toContain(long);
    setCurrentLocale("ru");
    expect(line({ kind: "jump" }, 3)).toBe("Показано: персонажи — как в сцене «Pier» перед переходом (первый из 3 путей сюда).");
    expect(line({ kind: "answer", answer: "Остаться" })).toBe("Показано: персонажи — как в сцене «Pier» при ответе «Остаться».");
    expect(line({ kind: "zone" })).toBe("Показано: персонажи — как в сцене «Pier» при нажатии на зону.");
    expect(line({ kind: "zone", zone: "Дверь" })).toBe("Показано: персонажи — как в сцене «Pier» при нажатии на зону «Дверь».");
  });
});
