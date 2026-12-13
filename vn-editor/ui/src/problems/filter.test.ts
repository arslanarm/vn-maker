import { describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { filterIssues, isThemeIssue, problemCounts } from "./filter";

const issues: Issue[] = [
  { severity: "warning", kind: "unreachable_scene", scene: "a", field: "id", message: "warn" },
  { severity: "error", kind: "dead_end", scene: "b", field: "exit", message: "err" },
  { severity: "error", kind: "theme_value", field: "dialogue.box.color", message: "theme" },
];

describe("problems filtering", () => {
  it("splits theme vs story", () => {
    expect(isThemeIssue(issues[2])).toBe(true);
    expect(isThemeIssue(issues[0])).toBe(false);
    expect(problemCounts(issues)).toEqual({ all: 3, story: 2, theme: 1, runtime: 0 });
    expect(filterIssues(issues, "theme").map((issue) => issue.message)).toEqual(["theme"]);
  });

  it("orders errors before warnings", () => {
    expect(filterIssues(issues, "all").map((issue) => issue.message)).toEqual([
      "err",
      "theme",
      "warn",
    ]);
  });
});
