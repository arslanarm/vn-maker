import type { Issue } from "../gen/Issue";
import { issueText } from "../problems/translate";
import { matchesThemeField, themeIssuesForField } from "../theme/issueFields";

export { matchesThemeField };

export function ThemeIssues({ issues, field }: { issues: Issue[]; field: string }) {
  const list = themeIssuesForField(issues, field);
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
