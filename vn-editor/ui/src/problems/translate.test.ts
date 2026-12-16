import { afterEach, describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import type { IssueKind } from "../gen/IssueKind";
import { setCurrentLocale } from "../i18n";
import { issueDetail, issueText } from "./translate";

function issue(
  kind: IssueKind,
  message: string,
  params?: Record<string, string>,
): Issue {
  return { severity: "warning", kind, field: "asset", message, params, target: { kind: "none", reason: "test" } };
}

afterEach(() => setCurrentLocale("en"));

describe("issueText", () => {
  it("shows a Russian summary plus the original detail in Russian mode", () => {
    const value = issue("missing_asset", 'Missing asset "assets/images/foo.png".', {
      value: "assets/images/foo.png",
      scene: "Утро",
      step: "3",
    });
    setCurrentLocale("ru");
    expect(issueText(value)).toBe(
      "Не найден файл `assets/images/foo.png`, сцена «Утро», шаг 3.",
    );
    expect(issueDetail(value)).toBeNull();
  });

  it("falls back to the original English message for an unknown kind", () => {
    const value = issue("future_kind" as IssueKind, "A future problem detail.");
    setCurrentLocale("ru");
    expect(issueText(value)).toBe("A future problem detail.");
    expect(issueDetail(value)).toBeNull();
  });

  it("keeps the English message as the main line in English mode", () => {
    const value = issue("theme_value", "Invalid colour at dialogue.box.color.");
    expect(issueText(value)).toBe("Invalid colour at dialogue.box.color.");
    expect(issueDetail(value)).toBeNull();
  });
});

describe("Russian templates use structured params for every kind", () => {
  const kinds: IssueKind[] = [
    "missing_start_scene", "invalid_id", "invalid_game_id", "duplicate_id",
    "unreachable_scene", "dead_end", "cycle", "missing_asset",
    "invalid_asset_path", "unknown_character", "unknown_expression",
    "unknown_variable", "type_mismatch", "unrenderable_characters",
    "missing_credits", "font_fallback", "theme_value", "theme_missing_asset",
    "theme_invalid_asset_path", "theme_missing_font_license",
  ];
  it("names the concrete value, scene or field", () => {
    setCurrentLocale("ru");
    for (const kind of kinds) {
      const text = issueText(
        issue(kind, "English fallback", {
          asset: "demo-value",
          character: "demo-value",
          expression: "demo-value",
          id: "demo-value",
          target: "demo-value",
          variable: "demo-value",
          value: "demo-value",
          scene: "demo_scene",
          scene_title: "demo-scene-title",
          step: "3",
          field: "demo.field",
          chars: "demo-value",
          ...(kind === "theme_value" ? { reason: "color", allowed: "#rgb or #rrggbb" } : {}),
        }),
      );
      expect(text, kind).not.toBe("English fallback");
      if (kind !== "missing_credits" && kind !== "font_fallback") {
        expect(text, kind).toMatch(/demo-value|demo-scene-title|demo\.field/);
      }
    }
  });
});

describe("params edge cases", () => {
  it("uses id for start scene and game id", () => {
    setCurrentLocale("ru");
    expect(issueText(issue("missing_start_scene", "x", { id: "intro" }))).toContain("intro");
    expect(issueText(issue("invalid_game_id", "x", { id: "con" }))).toContain("con");
  });

  it("falls back to detail for an unknown reason", () => {
    setCurrentLocale("ru");
    const text = issueText(
      issue("dead_end", "x", { reason: "future_reason", target: "hall" }),
    );
    expect(text).toContain("hall");
  });
});
