import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { setCurrentLocale } from "../i18n";
import { issueText } from "./translate";

const fixture = JSON.parse(
  fs.readFileSync(new URL("./__fixtures__/issues.json", import.meta.url), "utf8"),
) as Issue[];

afterEach(() => setCurrentLocale("en"));

describe("plain rendering of real validator issues", () => {
  it("renders every fixture issue in both locales without raw technical text", () => {
    const kinds = new Set(fixture.map((issue) => issue.kind));
    for (const kind of [
      "cycle", "dead_end", "duplicate_id", "font_fallback", "invalid_asset_path",
      "invalid_game_id", "invalid_id", "missing_asset", "missing_credits",
      "missing_start_scene", "theme_missing_asset", "theme_missing_font_license",
      "theme_value", "theme_invalid_asset_path", "type_mismatch",
      "unknown_character", "unknown_expression", "unknown_variable",
      "unrenderable_characters", "unreachable_scene", "animation_invalid",
      "animation_frames", "animated_gif_raw",
    ]) {
      expect(kinds.has(kind as never), kind).toBe(true);
    }
    for (const issue of fixture) {
      const code = issue.reason ? `${issue.kind}.${issue.reason}` : issue.kind;
      for (const locale of ["en", "ru"] as const) {
        setCurrentLocale(locale);
        const text = issueText(issue);
        expect(text.trim().length, `${code} ${locale}`).toBeGreaterThan(0);
        expect(text, `${code} ${locale}`).not.toContain("undefined");
        expect(text, `${code} ${locale}`).not.toMatch(/\{[a-zA-Z_]\w*\}/);
        expect(text, `${code} ${locale}`).not.toMatch(/assets\/|serde|os error|theme\.json|screens\.json/i);
        expect(text, `${code} ${locale}`).not.toContain(code);
        if (/[.[/]/.test(issue.field)) {
          expect(text, `${code} ${locale}`).not.toContain(issue.field);
        }
      }
    }
  });

  it("names an omitted settings-screen setting in words, not by its key", () => {
    const issue = fixture.find((item) => item.reason === "omitted" && item.params?.value === "skip.unread");
    expect(issue).toBeDefined();
    setCurrentLocale("en");
    expect(issueText(issue!)).toBe("The menu has no “Skip unread lines” setting. Add it to one of the groups.");
    setCurrentLocale("ru");
    expect(issueText(issue!)).toBe("В меню нет настройки «Пропускать непрочитанное». Добавьте её в одну из групп.");
  });
});
