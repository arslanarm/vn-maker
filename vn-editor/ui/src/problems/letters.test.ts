import { describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { presentIssue } from "./present";

const issue = (params: Record<string, string>): Issue =>
  ({ severity: "warning", kind: "unrenderable_characters", field: params.field, params, message: "", target: { kind: "none", scope: "global" } }) as unknown as Issue;
const say = (params: Record<string, string>) =>
  (["ru", "en"] as const).map((locale) => presentIssue(issue(params), locale).message);

describe("letters a font can't show", () => {
  it("names the letter, the font's role, the scene and the line", () => {
    expect(say({ field: "text", role: "dialogue", chars: "☕", scene: "s", scene_title: "Крыша", line_number: "3" })).toEqual([
      "Шрифт реплик не может показать знак ☕ (сцена «Крыша», реплика 3). Замените знак или выберите другой шрифт.",
      "The font for lines can’t show ☕ (scene “Крыша”, line 3). Replace the character or choose another font.",
    ]);
  });

  it("names the artist's own font and counts the letters past five", () => {
    expect(say({ field: "options[1].text", role: "dialogue", font: "Lora", chars: "a b c d e", more: "4", scene: "s", scene_title: "Roof" })).toEqual([
      "Шрифт «Lora» не может показать знаки a b c d e и ещё 4 (сцена «Roof», ответ 2). Замените знаки или выберите другой шрифт.",
      "The font “Lora” can’t show a b c d e and 4 more (scene “Roof”, answer 2). Replace the characters or choose another font.",
    ]);
  });

  it("tells places outside the lines", () => {
    const place = (params: Record<string, string>) => say({ role: "ui", chars: "☕", ...params }).map((text) => /\((.*)\)/.exec(text)?.[1]);
    expect(place({ field: "title" })).toEqual(["название игры", "the game title"]);
    expect(place({ field: "title", scene: "s", scene_title: "S" })).toEqual(["название сцены «S»", "the name of scene “S”"]);
    expect(place({ field: "characters/ann.display_name", character: "ann", character_name: "Анна" })).toEqual(["имя персонажа «Анна»", "the character name “Анна”"]);
    expect(place({ field: "hotspots[0].tooltip", scene: "s", scene_title: "S" })).toEqual(["сцена «S», подсказка", "scene “S”, hotspot tooltip"]);
    expect(place({ field: "strings.menu.load" })).toEqual(["надписи в игре", "texts of the game’s screens"]);
    expect(say({ role: "name", field: "title", chars: "☕" })[0]).toContain("Шрифт имён");
  });
});
