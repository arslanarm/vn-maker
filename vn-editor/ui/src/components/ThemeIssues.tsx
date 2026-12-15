import type { Issue } from "../gen/Issue";
import { issueText } from "../problems/translate";

export function matchesThemeField(issue: Issue, field: string): boolean {
  return (
    issue.field === field ||
    issue.field.startsWith(`${field}.`) ||
    issue.field.startsWith(`${field}[`)
  );
}

export function ThemeIssues({ issues, field }: { issues: Issue[]; field: string }) {
  const list = issues.filter(
    (issue) => issue.kind.startsWith("theme_") && matchesThemeField(issue, field),
  );
  if (list.length === 0) return null;
  return (
    <div className="theme-issues" data-theme-issues={field}>
      {list.map((issue, index) => (
        <p
          key={`${issue.field}-${issue.message}-${index}`}
          className={issue.severity === "error" ? "error-text theme-issue" : "muted theme-warning theme-issue"}
          data-theme-issue-field={issue.field}
        >
          {issueText(issue)}
        </p>
      ))}
    </div>
  );
}
