import { afterEach, describe, expect, it } from "vitest";
import type { Step } from "../gen/Step";
import { setCurrentLocale } from "../i18n";
import { stepCardLabel } from "./cardLabel";

const names = {
  characters: { anna: { display_name: "Анна" } } as never,
  scenes: { hall: { title: "Hallway" } } as never,
};
const variables = [{ id: "met_anna", name: "Met Anna", kind: "bool", default: false }] as never;

// One step of every kind, and what its card says in each language (QA P2-3).
const steps: Array<[Step, string, string]> = [
  [{ id: "1", type: "line", speaker: "anna", text: "Nice {b}view{/b}" } as Step, "Анна: Nice view", "Анна: Nice view"],
  [{ id: "2", type: "line", text: "The bell rings." } as Step, "The bell rings.", "The bell rings."],
  [{ id: "3", type: "line", text: "Chapter one", presentation: "caption" } as Step, "Caption: Chapter one", "Субтитр: Chapter one"],
  [{ id: "4", type: "line", text: "" } as Step, "empty line", "пустая реплика"],
  [{ id: "5", type: "choice", options: [{ label: "a", then: "continue" }, { label: "b", then: "continue" }] } as Step, "Choice: 2 answers", "Выбор: 2 ответа"],
  [{ id: "6", type: "hotspots", complete: "all_required", hotspots: [{}, {}, {}] } as unknown as Step, "Hotspots: 3 hotspots", "Активные зоны: 3 зоны"],
  [{ id: "7", type: "background", asset: "assets/images/bg_roof.png" } as Step, "Background: bg_roof", "Фон: bg_roof"],
  [{ id: "8", type: "show", character: "anna", expression: "smile", position: "center" } as Step, "Character enters: Анна · smile", "Персонаж входит: Анна · smile"],
  [{ id: "9", type: "hide", character: "anna" } as Step, "Character leaves: Анна", "Персонаж уходит: Анна"],
  [{ id: "10", type: "insert_show", insert: "letter", asset: "assets/images/letter.png", position: "center", width: 0.3, style: "default", z: 0 } as unknown as Step, "Picture on top: letter", "Картинка поверх: letter"],
  [{ id: "11", type: "insert_hide", insert: "letter" } as Step, "Hide picture on top: letter", "Скрыть картинку поверх: letter"],
  [{ id: "12", type: "music", asset: "assets/audio/theme.ogg", loop: true } as Step, "Music: theme (loop)", "Музыка: theme (повтор)"],
  [{ id: "13", type: "music", asset: null } as Step, "Music: stop music", "Музыка: остановить музыку"],
  [{ id: "14", type: "sound", asset: "assets/audio/chime.ogg" } as Step, "Sound effect: chime", "Звуковой эффект: chime"],
  [{ id: "15", type: "camera", zoom: 1.5, duration_ms: 400 } as Step, "Camera: ×1.5 · 400 ms", "Камера: ×1.5 · 400 мс"],
  [{ id: "16", type: "scene_effect", blur: 2, dim: 0.5 } as Step, "Blur, dim, tint: blur 2 · dim 0.5", "Размытие, затемнение, оттенок: размытие 2 · затемнение 0.5"],
  [{ id: "17", type: "camera_shake", strength: 0.4, duration_ms: 250 } as Step, "Shake: 250 ms", "Тряска: 250 мс"],
  [{ id: "18", type: "set", variable: "met_anna", value: true } as Step, "Remember something: Met Anna = Yes", "Запомнить значение: Met Anna = Да"],
  [{ id: "19", type: "jump", to: "hall" } as Step, "Jump to scene: Hallway", "Переход к сцене: Hallway"],
];

describe("a step card says what the step holds, in words (QA P2-3)", () => {
  afterEach(() => setCurrentLocale("en"));
  for (const locale of ["en", "ru"] as const) {
    it(`names every kind of step (${locale})`, () => {
      setCurrentLocale(locale);
      const said = steps.map(([step]) => stepCardLabel(step, variables, names).text);
      expect(said).toEqual(steps.map(([, en, ru]) => (locale === "en" ? en : ru)));
      for (const text of said) expect(text).not.toMatch(/^(line|choice)$|\b(manual|all_required|default|insert_show|scene_effect)\b/);
    });
  }
  it("gives the steps view its kind and detail apart", () => {
    setCurrentLocale("ru");
    expect(stepCardLabel(steps[4][0])).toMatchObject({ kind: "Выбор", detail: "2 ответа" });
    expect(stepCardLabel(steps[0][0], [], names)).toMatchObject({ kind: "Реплика", detail: "Анна: Nice view" });
  });
});
