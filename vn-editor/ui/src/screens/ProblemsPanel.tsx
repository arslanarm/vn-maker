import { useState } from "react";
import type { Issue } from "../gen/Issue";
import { filterIssues, problemCounts, type ProblemTab } from "../problems/filter";
import { useEditor } from "../store";

const TABS: { id: ProblemTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "story", label: "Story" },
  { id: "theme", label: "Theme" },
  { id: "runtime", label: "Runtime" },
];

const EMPTY: Record<ProblemTab, string> = {
  all: "No problems — your story is ready.",
  story: "No story problems.",
  theme: "No theme problems.",
  runtime: "No runtime problems. Play from here reports stuck scenes and endings.",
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
      <h2>Problems</h2>
      <div className="problems-tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            className={tab === item.id ? "active" : ""}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            <span className="count">{counts[item.id]}</span>
          </button>
        ))}
      </div>

      {issues.length === 0 ? (
        <p className="muted">{EMPTY[tab]}</p>
      ) : (
        <div className="problems-groups">
          {errors.length > 0 && <Group title="Errors" issues={errors} onPick={focusIssue} snapshot={snapshot} />}
          {warnings.length > 0 && (
            <Group title="Warnings" issues={warnings} onPick={focusIssue} snapshot={snapshot} />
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
}: {
  title: string;
  issues: Issue[];
  onPick: (issue: Issue) => void;
  snapshot: NonNullable<ReturnType<typeof useEditor.getState>["snapshot"]>;
}) {
  return (
    <div className="problems-group">
      <h3>{title}</h3>
      <ul className="issues">
        {issues.map((issue, index) => {
          const scene = issue.scene ? snapshot.project.scenes[issue.scene] : undefined;
          const location = [
            scene ? `${scene.title} (${scene.id})` : issue.scene,
            issue.step == null ? null : `step ${issue.step + 1}`,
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
                <span className="badge">{issue.severity}</span>
                <span className="issue-message">{issue.message}</span>
                {location && <span className="muted issue-location">{location}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
