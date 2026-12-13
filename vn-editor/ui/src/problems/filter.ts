import type { Issue } from "../gen/Issue";

export type ProblemTab = "all" | "story" | "theme" | "runtime";

export function isThemeIssue(issue: Issue): boolean {
  return issue.kind.startsWith("theme_");
}

export function issueCategory(issue: Issue): "story" | "theme" | "runtime" {
  if (isThemeIssue(issue)) return "theme";
  return "story";
}

export function filterIssues(
  issues: Issue[],
  tab: ProblemTab,
  runtimeIssues: Issue[] = [],
): Issue[] {
  const filtered =
    tab === "all"
      ? [...issues, ...runtimeIssues]
      : tab === "runtime"
        ? runtimeIssues
        : issues.filter((issue) => issueCategory(issue) === tab);
  return [...filtered].sort((left, right) => {
    if (left.severity !== right.severity) {
      return left.severity === "error" ? -1 : 1;
    }
    return left.message.localeCompare(right.message);
  });
}

export function problemCounts(
  issues: Issue[],
  runtimeIssues: Issue[] = [],
): Record<ProblemTab, number> {
  return {
    all: issues.length + runtimeIssues.length,
    story: issues.filter((issue) => issueCategory(issue) === "story").length,
    theme: issues.filter((issue) => issueCategory(issue) === "theme").length,
    runtime: runtimeIssues.length,
  };
}
