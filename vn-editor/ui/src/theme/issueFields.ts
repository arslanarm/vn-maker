import type { Issue } from "../gen/Issue";

/** Does a theme issue belong to the form field at `field`? */
export function matchesThemeField(issue: Issue, field: string): boolean {
  return (
    issue.field === field ||
    issue.field.startsWith(`${field}.`) ||
    issue.field.startsWith(`${field}[`)
  );
}

/** Theme issues rendered inline for one form field (exact or child paths). */
export function themeIssuesForField(issues: Issue[], field: string): Issue[] {
  return issues.filter(
    (issue) => issue.kind.startsWith("theme_") && matchesThemeField(issue, field),
  );
}

/** The rendered `data-theme-path` that owns a (possibly nested) issue field. */
export function themeTargetPath(field: string, availablePaths: string[]): string | null {
  let best: string | null = null;
  for (const path of availablePaths) {
    if (path === field || field.startsWith(`${path}.`) || field.startsWith(`${path}[`)) {
      if (best === null || path.length > best.length) best = path;
    }
  }
  return best;
}
