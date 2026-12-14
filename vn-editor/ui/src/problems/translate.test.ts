import { afterEach, describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import type { IssueKind } from "../gen/IssueKind";
import { setCurrentLocale } from "../i18n";
import { issueDetail, issueText } from "./translate";

function issue(kind: IssueKind, message: string): Issue {
  return { severity: "warning", kind, field: "asset", message };
}

afterEach(() => setCurrentLocale("en"));

describe("issueText", () => {
  it("shows a Russian summary plus the original detail in Russian mode", () => {
    const value = issue("missing_asset", 'Missing asset "assets/images/foo.png".');
    setCurrentLocale("ru");
    expect(issueText(value)).toBe("Не найден ресурс, на который есть ссылка.");
    expect(issueDetail(value)).toBe('Missing asset "assets/images/foo.png".');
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
