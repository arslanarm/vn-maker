import { describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { filterIssues, isScreensIssue, isThemeIssue, problemCounts } from "./filter";

const target = { kind: "none" as const, reason: "test" };
const issues: Issue[] = [
  { severity: "warning", kind: "unreachable_scene", scene: "a", field: "id", message: "warn", target },
  { severity: "error", kind: "dead_end", scene: "b", field: "exit", message: "err", target },
  { severity: "error", kind: "theme_value", field: "dialogue.box.color", message: "theme", target },
  { severity: "warning", kind: "screens_invalid", field: "jukebox.tracks[0].asset", message: "screens", target },
];

describe("problems filtering", () => {
  it("splits theme vs story", () => {
    expect(isThemeIssue(issues[2])).toBe(true);
    expect(isScreensIssue(issues[3])).toBe(true);
    expect(isThemeIssue(issues[0])).toBe(false);
    expect(problemCounts(issues)).toEqual({ all: 4, story: 2, theme: 1, screens: 1, runtime: 0 });
    expect(filterIssues(issues, "theme").map((issue) => issue.message)).toEqual(["theme"]);
    expect(filterIssues(issues, "screens").map((issue) => issue.message)).toEqual(["screens"]);
  });

  it("accepts a separate runtime issue list", () => {
    const runtime: Issue[] = [
      { severity: "warning", kind: "cycle", scene: "a", field: "runtime", message: "stuck", target },
    ];
    expect(problemCounts(issues, runtime)).toEqual({
      all: 5,
      story: 2,
      theme: 1,
      screens: 1,
      runtime: 1,
    });
    expect(filterIssues(issues, "runtime", runtime).map((issue) => issue.message)).toEqual([
      "stuck",
    ]);
    expect(filterIssues(issues, "story", runtime).map((issue) => issue.message)).not.toContain(
      "stuck",
    );
  });

  it("orders errors before warnings", () => {
    expect(filterIssues(issues, "all").map((issue) => issue.message)).toEqual([
      "err",
      "theme",
      "screens",
      "warn",
    ]);
  });
});
