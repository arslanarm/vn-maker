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
  return {
    severity: "warning",
    kind,
    reason: params?.reason,
    field: "asset",
    message,
    params,
    target: { kind: "none", reason: "test" },
  };
}

afterEach(() => setCurrentLocale("en"));

describe("issueText presenter wrapper", () => {
  it("uses the catalog for both locales instead of the raw core message", () => {
    const value = issue("missing_asset", 'Missing asset "assets/images/foo.png".', {
      asset: "assets/images/foo.png",
      scene: "Утро",
      step: "3",
    });
    setCurrentLocale("en");
    expect(issueText(value)).toContain("missing from the project");
    expect(issueText(value)).not.toContain("assets/images/foo.png");
    setCurrentLocale("ru");
    expect(issueText(value)).toContain("В проекте не хватает");
    expect(issueText(value)).not.toContain("assets/images/foo.png");
    expect(issueDetail(value)).toBeNull();
  });

  it("falls back to a plain unknown-problem sentence for unknown kinds", () => {
    const value = issue("future_kind" as IssueKind, "A future problem detail.");
    setCurrentLocale("ru");
    expect(issueText(value)).toContain("Неизвестная проблема");
    expect(issueText(value)).not.toBe("A future problem detail.");
    setCurrentLocale("en");
    expect(issueText(value)).toContain("Unknown problem");
  });

  it("uses the English catalog instead of the raw message for known issues", () => {
    const value = issue("theme_value", "Invalid colour at dialogue.box.color.", {
      reason: "color",
      field: "dialogue.box.color",
      value: "red",
      allowed: "#rgb or #rrggbb",
    });
    expect(issueText(value)).toContain("The colour “red” isn’t valid");
    expect(issueText(value)).not.toBe("Invalid colour at dialogue.box.color.");
  });

  it("names concrete ids and scenes from params", () => {
    setCurrentLocale("ru");
    expect(issueText(issue("missing_start_scene", "x", { id: "intro" }))).not.toContain("intro");
    expect(issueText(issue("unreachable_scene", "x", { scene: "hall" }))).toContain("hall");
    setCurrentLocale("en");
    expect(issueText(issue("invalid_game_id", "x", { id: "con" }))).toContain("con");
    expect(issueText(issue("dead_end", "x", { reason: "missing_target", target: "hall" }))).toContain("hall");
  });
});
