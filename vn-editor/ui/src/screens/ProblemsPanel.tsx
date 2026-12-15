import { useState } from "react";
import type { Issue } from "../gen/Issue";
import { t } from "../i18n";
import {
  filterIssues,
  issueCategory,
  problemCounts,
  type IssueSource,
  type ProblemTab,
} from "../problems/filter";
import { issueDetail, issueText } from "../problems/translate";
import { useEditor } from "../store";

const TABS: { id: ProblemTab; labelKey: Parameters<typeof t>[0] }[] = [
  { id: "all", labelKey: "problems.tab.all" },
  { id: "story", labelKey: "problems.tab.story" },
  { id: "theme", labelKey: "problems.tab.theme" },
  { id: "screens", labelKey: "problems.tab.screens" },
  { id: "runtime", labelKey: "problems.tab.runtime" },
];

const EMPTY: Record<ProblemTab, Parameters<typeof t>[0]> = {
  all: "problems.empty.all",
  story: "problems.empty.story",
  theme: "problems.empty.theme",
  screens: "problems.empty.screens",
  runtime: "problems.empty.runtime",
};

export function ProblemsPanel() {
  const snapshot = useEditor((state) => state.snapshot);
  const focusIssue = useEditor((state) => state.focusIssue);
  const runtimeIssues = useEditor((state) => state.runtimeIssues);
  const [tab, setTab] = useState<ProblemTab>("all");
  if (!snapshot) return null;

  const counts = problemCounts(snapshot.issues, runtimeIssues);
  const issues = filterIssues(snapshot.issues, tab, runtimeIssues);
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");

  return (
    <section className="panel grow problems">
      <h2>{t("problems.title")}</h2>
      <div className="problems-tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            className={tab === item.id ? "active" : ""}
            onClick={() => setTab(item.id)}
          >
            {t(item.labelKey)}
            <span className="count">{counts[item.id]}</span>
          </button>
        ))}
      </div>

      {issues.length === 0 ? (
        <p className="muted">{t(EMPTY[tab])}</p>
      ) : (
        <div className="problems-groups">
          {errors.length > 0 && (
            <Group
              title={t("problems.errors")}
              issues={errors}
              onPick={focusIssue}
              snapshot={snapshot}
              runtimeIssues={runtimeIssues}
            />
          )}
          {warnings.length > 0 && (
            <Group
              title={t("problems.warnings")}
              issues={warnings}
              onPick={focusIssue}
              snapshot={snapshot}
              runtimeIssues={runtimeIssues}
            />
          )}
        </div>
      )}
    </section>
  );
}

function Group({
  title,
  issues,
  onPick,
  snapshot,
  runtimeIssues,
}: {
  title: string;
  issues: Issue[];
  onPick: (issue: Issue) => void;
  snapshot: NonNullable<ReturnType<typeof useEditor.getState>["snapshot"]>;
  runtimeIssues: Issue[];
}) {
  return (
    <div className="problems-group">
      <h3>{title}</h3>
      <ul className="issues">
        {issues.map((issue, index) => {
          const source: IssueSource = runtimeIssues.includes(issue)
            ? "runtime"
            : issueCategory(issue);
          const scene = issue.scene ? snapshot.project.scenes[issue.scene] : undefined;
          const location = [
            scene ? `${scene.title} (${scene.id})` : issue.scene,
            issue.step == null ? null : t("problems.step", { number: issue.step + 1 }),
            issue.field || null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li key={`${issue.kind}-${issue.scene ?? ""}-${issue.step ?? ""}-${issue.field}-${index}`}>
              <button
                className={`issue-row ${issue.severity}`}
                title={location}
                onClick={() => onPick(issue)}
              >
                <span className="badge">{issue.severity === "error" ? t("problems.severity.error") : t("problems.severity.warning")}</span>
                <span className="muted issue-source">
                  {t(`problems.source.${source}` as Parameters<typeof t>[0])}
                </span>
                <span className="issue-message">{issueText(issue)}</span>
                {issueDetail(issue) && <span className="muted issue-detail">{issueDetail(issue)}</span>}
                {location && <span className="muted issue-location">{location}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
