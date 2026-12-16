import { describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { matchesThemeField, themeIssuesForField, themeTargetPath } from "./issueFields";

function issue(partial: Partial<Issue> & Pick<Issue, "kind" | "field" | "message">): Issue {
  return {
    severity: "error",
    scene: null,
    step: null,
    params: {},
    ...partial,
  } as Issue;
}

const baseWidth = issue({
  kind: "theme_value",
  field: "screen.base_width",
  message: "screen.base_width must be between 320 and 7680 (got 0).",
});
const padding = issue({
  kind: "theme_value",
  field: "dialogue.box.padding.left",
  message: "dialogue.box.padding.left must be >= 0.",
});
const decorationImage = issue({
  kind: "theme_missing_asset",
  field: "title.decorations[0].image",
  message: "Missing asset missing-deco.png.",
});
const projectIssue = issue({
  kind: "missing_asset",
  field: "screen.base_width",
  message: "not a theme issue",
});
const warning = issue({
  severity: "warning",
  kind: "theme_value",
  field: "screen.base_width",
  message: "warning on the same field",
});

describe("theme issue field mapping", () => {
  it("matches exact fields and child paths, not sibling prefixes", () => {
    expect(matchesThemeField(baseWidth, "screen.base_width")).toBe(true);
    expect(matchesThemeField(padding, "dialogue.box.padding")).toBe(true);
    expect(matchesThemeField(decorationImage, "title.decorations")).toBe(true);
    expect(matchesThemeField(decorationImage, "title.decorations[0]")).toBe(true);
    expect(matchesThemeField(baseWidth, "screen.base")).toBe(false);
    expect(matchesThemeField(issue({ kind: "theme_value", field: "screen.base_width2", message: "x" }), "screen.base_width")).toBe(false);
  });

  it("filters theme issues for a field and keeps warnings in order", () => {
    expect(themeIssuesForField([baseWidth, warning], "screen.base_width")).toEqual([baseWidth, warning]);
    expect(themeIssuesForField([baseWidth, projectIssue], "screen.base_width")).toEqual([baseWidth]);
    expect(themeIssuesForField([padding], "dialogue.box")).toEqual([padding]);
    expect(themeIssuesForField([baseWidth], "dialogue.box.padding")).toEqual([]);
  });

  it("picks the closest rendered path for focusing a nested issue", () => {
    const paths = [
      "screen.base_width",
      "title.decorations",
      "title.decorations[0]",
      "dialogue.box.padding",
    ];
    expect(themeTargetPath("screen.base_width", paths)).toBe("screen.base_width");
    expect(themeTargetPath("title.decorations[0].image", paths)).toBe("title.decorations[0]");
    expect(themeTargetPath("title.decorations[1].image", paths)).toBe("title.decorations");
    expect(themeTargetPath("dialogue.box.padding.left", paths)).toBe("dialogue.box.padding");
    expect(themeTargetPath("unknown.field", paths)).toBeNull();
  });
});
