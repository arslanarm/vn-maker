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
  return { severity: "warning", kind, field: "asset", message, params };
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
      "Не найден файл `assets/images/foo.png` в сцене «Утро», шаг 3.",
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
