import type { Issue } from "../gen/Issue";

/**
 * Does an issue at `issueField` belong to the form field at `field`?
 * `exact` is for list/section summaries (`help[0].rows`): they own only the
 * issue on the list itself, because each item renders its own issues.
 */
export function matchesIssueField(issueField: string, field: string, exact = false): boolean {
  if (issueField === field) return true;
  if (exact) return false;
  return issueField.startsWith(`${field}.`) || issueField.startsWith(`${field}[`);
}

/** Screens issues rendered inline for one Screens content field. */
export function screensIssuesForField(issues: Issue[], field: string, exact = false): Issue[] {
  return issues.filter((issue) => issue.kind.startsWith("screens_") && matchesIssueField(issue.field, field, exact));
}

/**
 * Issues for one settings row (v2 Design inspector / All settings): every
 * issue of the row's file at one of the row's concrete paths or below it,
 * each once and in the snapshot order.
 */
export function rowIssues(issues: Issue[], paths: string[], file: "theme" | "screens"): Issue[] {
  const prefix = file === "screens" ? "screens_" : "theme_";
  const wanted = paths.filter(Boolean);
  if (wanted.length === 0) return [];
  return issues.filter(
    (issue) => issue.kind.startsWith(prefix) && wanted.some((path) => matchesIssueField(issue.field, path)),
  );
}
