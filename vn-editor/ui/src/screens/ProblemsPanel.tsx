import { useState } from "react";
import type { Issue } from "../gen/Issue";
import { useI18n } from "../I18nProvider";
import { presentIssue, targetActionLabel } from "../problems/present";
import { filterIssues, issueCategory, problemCounts, type IssueSource } from "../problems/filter";
import { navigateToTarget, targetIsFixable, targetStepIndex } from "../problems/navigate";
import { t } from "../i18n";
import { useEditor } from "../store";
import { DetailsFold } from "../components/DetailsFold";
import { getSceneStepIndex, setSceneStepIndex } from "../v2/stage";

export function ProblemsPanel() {
  const { locale } = useI18n();
  const snapshot = useEditor((state) => state.snapshot);
  const runtimeIssues = useEditor((state) => state.runtimeIssues);
  const [selected, setSelected] = useState<Issue | null>(null);
  if (!snapshot) return null;
  const ru = locale === "ru";
  const counts = problemCounts(snapshot.issues, runtimeIssues);
  const issues = filterIssues(snapshot.issues, "all", runtimeIssues);
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  const selectedPresented = selected ? presentIssue(selected, locale) : null;
  function pick(issue: Issue) {
    setSelected(issue);
    const presented = presentIssue(issue, locale);
    const target = presented.action?.target;
    if (target && targetIsFixable(target)) navigateToTarget(target, { keepTab: true });
    const step = target ? targetStepIndex(target) : null;
    if (issue.scene) {
      const s = useEditor.getState();
      s.selectScene(issue.scene);
      if (step == null && issue.step != null) setSceneStepIndex(issue.step);
    }
    const fallback = step ?? issue.step ?? (issue.scene ? 0 : getSceneStepIndex());
    if (issue.scene) setSceneStepIndex(fallback);
    window.dispatchEvent(new CustomEvent("vn-problem-select", { detail: { stepIndex: fallback, issue } }));
  }
  const card = (issue: Issue, index: number) => {
    const p = presentIssue(issue, locale);
    const target = p.action?.target;
    const active = selected === issue;
    const source: IssueSource = runtimeIssues.includes(issue) ? "runtime" : issueCategory(issue);
    const scene = issue.scene ? snapshot.project.scenes[issue.scene] : undefined;
    const location = [scene ? `${scene.title} (${scene.id})` : issue.scene, issue.step == null ? null : t("problems.step", { number: issue.step + 1 }), issue.field || null].filter(Boolean).join(" · ");
    return (
      <li key={`${issue.kind}-${issue.scene ?? ""}-${issue.step ?? ""}-${issue.field}-${index}`}>
        <div className={`v2-problem-card ${issue.severity}${active ? " selected" : ""}`} data-testid="problem-card">
          <button type="button" className="v2-problem-main" data-testid="issue-main" onClick={() => pick(issue)}>
            <span className="issue-message">{p.message}</span>
          </button>
          {p.action && targetIsFixable(target) && (
            <button type="button" className={`small issue-row${active ? " primary" : ""}`} title={location} data-testid="problem-action" onClick={() => { pick(issue); navigateToTarget(target!, {}); }}>
              {targetActionLabel(target!, locale)}
              <span className="v2-sr badge">{issue.severity === "error" ? t("problems.severity.error") : t("problems.severity.warning")}</span>
              <span className="v2-sr issue-source">{t(`problems.source.${source}` as Parameters<typeof t>[0])}</span>
            </button>
          )}
        </div>
      </li>
    );
  };
  return (
    <section className="problems v2-problems" data-testid="problems-panel">
      <div className="v2-problems-head"><h2>{ru ? "Проблемы" : "Problems"}</h2><span className="muted">{errors.length + warnings.length}</span></div>
      {issues.length === 0 ? (
        <p className="v2-problems-empty" data-testid="problems-empty">{ru ? "Нечего исправлять" : "Nothing to fix"}</p>
      ) : (
        <div className="v2-problems-body">
          {errors.length > 0 && <><h3>{ru ? "Ошибки" : "Errors"}</h3><ul className="issues">{errors.map(card)}</ul></>}
          {warnings.length > 0 && <><h3>{ru ? "Стоит посмотреть" : "Worth a look"}</h3><ul className="issues">{warnings.map(card)}</ul></>}
        </div>
      )}
      <div className="v2-problems-details">
        {selectedPresented ? <DetailsFold details={selectedPresented.details} /> : <p className="muted">{ru ? "Выберите проблему, чтобы увидеть подробности." : "Select a problem to see details."}</p>}
      </div>
      <span hidden data-testid="problem-count">{counts.all}</span>
    </section>
  );
}
