import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { setCurrentLocale } from "../i18n";
import { issueText } from "./translate";

const fixture = JSON.parse(
  fs.readFileSync(new URL("./__fixtures__/issues.json", import.meta.url), "utf8"),
) as Issue[];

afterEach(() => setCurrentLocale("en"));

describe("Russian rendering of real validator issues", () => {
  it("covers every kind present and interpolates concrete params", () => {
    setCurrentLocale("ru");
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
      const text = issueText(issue);
      expect(text, issue.kind).not.toBe(issue.message);
      expect(text.replace(/\{(?:w|speed)\}/g, ""), issue.kind).not.toMatch(/«»|``|\{[a-z_]+\}/);
      expect(text, issue.kind).not.toMatch(/:\s*\.(?:\s|$)/);
      if (issue.kind.startsWith("animation_") || issue.kind === "animated_gif_raw") {
        const outsidePaths = text.replace(/`[^`]*`/g, "");
        expect(outsidePaths, `${issue.kind}: ${text}`).not.toMatch(/[a-z]+_[a-z]+/);
      }
      const values = Object.entries(issue.params ?? {})
        .filter(([key, value]) => value && !["field", "reason", "scene", "step"].includes(key))
        .map(([, value]) => value);
      if (values.length > 0) {
        expect(
          values.some((value) => text.includes(value)),
          `${issue.kind}${issue.params?.reason ? `/${issue.params.reason}` : ""}: ${text}`,
        ).toBe(true);
      }
    }
  });
});
