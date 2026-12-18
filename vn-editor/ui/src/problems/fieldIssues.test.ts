import { describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { matchesIssueField, rowIssues, screensIssuesForField } from "./fieldIssues";

function issue(kind: string, field: string): Issue {
  return { kind, field, severity: "error", message: `${kind} at ${field}` } as unknown as Issue;
}

describe("inline field issues (P6 F2/F3)", () => {
  it("a list summary owns only its own issue, not its items' fields", () => {
    expect(matchesIssueField("help[0].rows", "help[0].rows", true)).toBe(true);
    expect(matchesIssueField("help[0].rows[1].action", "help[0].rows", true)).toBe(false);
    expect(matchesIssueField("help[0].rows[1].action", "help[0].rows")).toBe(true);
    expect(matchesIssueField("help[0].rows[1].action", "help[0].rows[1].action")).toBe(true);
    expect(matchesIssueField("help[0].rowsx", "help[0].rows")).toBe(false);
  });

  it("an empty help row action shows once in Screens content", () => {
    const issues = [issue("screens_invalid", "help[0].rows[1].action")];
    expect(screensIssuesForField(issues, "help[0].rows", true)).toHaveLength(0);
    expect(screensIssuesForField(issues, "help[0].rows[1].action")).toHaveLength(1);
    expect(screensIssuesForField(issues, "help[0].rows[1].keys")).toHaveLength(0);
  });

  it("settings rows take their file's issues at their paths or below", () => {
    const issues = [
      issue("theme_value", "screen.base_width"),
      issue("theme_value", "dialogue.box.padding.left"),
      issue("screens_invalid", "help[0].rows[1].action"),
      issue("missing_asset", "screen.base_width"),
    ];
    expect(rowIssues(issues, ["screen.base_width"], "theme").map((item) => item.field)).toEqual(["screen.base_width"]);
    expect(rowIssues(issues, ["dialogue.box.padding"], "theme").map((item) => item.field)).toEqual(["dialogue.box.padding.left"]);
    expect(rowIssues(issues, ["help[0].rows[1].action"], "screens")).toHaveLength(1);
    expect(rowIssues(issues, ["help[0].rows[1].action"], "theme")).toHaveLength(0);
    expect(rowIssues(issues, ["", "screen.base_height"], "theme")).toHaveLength(0);
  });
});
