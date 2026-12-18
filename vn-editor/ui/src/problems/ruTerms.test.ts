import { describe, expect, it } from "vitest";
import { APP_ERROR_MESSAGES, ISSUE_MESSAGES, TARGET_ACTIONS } from "./present";
import { ru } from "../i18n";

// «Активная зона» is a hard-stem adjective: активной / активные / активных / активными.
// A word-for-word swap from «горячая точка» once left soft endings (активней, активние, …).
const SOFT_ENDING = /[Аа]ктивн(?:ей|ие|их|ими|ее|юю|ья|яя)(?![\p{L}])/u;

describe("ru hotspot term", () => {
  it("uses hard-stem endings of «активная зона» in problem texts and editor strings", () => {
    const texts: [string, string][] = [
      ...Object.entries(ISSUE_MESSAGES).map(([code, t]) => [`issue ${code}`, t.ru] as [string, string]),
      ...Object.entries(APP_ERROR_MESSAGES).map(([code, t]) => [`app ${code}`, t.ru] as [string, string]),
      ...Object.entries(TARGET_ACTIONS).map(([kind, t]) => [`target ${kind}`, t.ru] as [string, string]),
      ...Object.entries(ru).map(([key, text]) => [`i18n ${key}`, text] as [string, string]),
    ];
    const wrong = texts.filter(([, text]) => SOFT_ENDING.test(text)).map(([where, text]) => `${where}: ${text}`);
    expect(wrong).toEqual([]);
    // The checked texts really contain the term.
    expect(texts.some(([, text]) => text.includes("64 активных зон"))).toBe(true);
    expect(texts.some(([, text]) => text.includes("с активными зонами"))).toBe(true);
  });

  it("the guard catches the soft endings it is meant to catch", () => {
    for (const bad of ["с активними зонами", "64 активних зон", "активней зоны", "активние зоны"]) expect(bad).toMatch(SOFT_ENDING);
    for (const good of ["с активными зонами", "64 активных зон", "активной зоны", "активные зоны", "Активный стиль"]) expect(good).not.toMatch(SOFT_ENDING);
  });
});
