import { useEffect, useState } from "react";
import type { Issue } from "../gen/Issue";
import { useI18n } from "../I18nProvider";
import { presentIssue, targetActionLabel } from "../problems/present";
import { filterIssues, issueCategory, problemCounts, type IssueSource } from "../problems/filter";
import { navigateToTarget, targetIsFixable, targetStepIndex } from "../problems/navigate";
import { useEditor } from "../store";
import { DetailsFold } from "../components/DetailsFold";
import { cleanAssetName, groupSceneMoments, momentForStep, stepForMoment } from "../scene/moments";
import { setSceneStepIndex } from "../v2/stage";
import { t } from "../i18n";

export function issueKey(issue: Issue): string {
  const params = (issue.params ?? {}) as Record<string, unknown>;
  return [issue.kind, issue.reason ?? "", issue.scene ?? "", issue.step ?? "", issue.field ?? "", params.asset ?? params.file ?? params.path ?? ""].join("|");
}

export function isExitIssue(issue: Issue): boolean {
  return Boolean(issue.scene) && issue.kind !== "unreachable_scene" && (issue.field.startsWith("exit") || (issue.step == null && issue.field !== "scene"));
}

export function missingKind(issue: Issue, project: any): "background" | "character" | "sound" | "theme" | null {
  if (issue.kind !== "missing_asset" && issue.kind !== "insert_missing_asset" && issue.kind !== "theme_missing_asset") return null;
  const params = (issue.params ?? {}) as Record<string, unknown>;
  const rawFile = params.asset ?? params.file ?? params.path ?? "";
  if (typeof rawFile === "string" && /\.(ogg|mp3|wav|flac)$/i.test(rawFile)) return "sound";
  if (issue.kind === "theme_missing_asset") return "theme";
  const target = issue.target as any;
  const stepIndex = target?.stepIndex ?? issue.step;
  const scene = issue.scene ? project.scenes[issue.scene] : null;
  const step = scene && stepIndex != null ? scene.steps[stepIndex] : null;
  if (step?.type === "background") return "background";
  if (step?.type === "show" || step?.type === "insert_show") return "character";
  if (step?.type === "sound" || step?.type === "music") return "sound";
  return "background";
}

export function issueMomentIndex(scene: Parameters<typeof groupSceneMoments>[0], exit: Parameters<typeof groupSceneMoments>[1], issue: Issue): number {
  const moments = groupSceneMoments(scene, exit);
  if (moments.length === 0) return -1;
  if (issue.kind === "unreachable_scene") return 0;
  if (isExitIssue(issue) || issue.step == null) return moments.length - 1;
  return Math.max(0, momentForStep(moments, issue.step));
}

function consequence(issue: Issue, ru: boolean, project: any): string | null {
  if (issue.kind === "insert_missing_asset") return ru ? "Игроки не увидят эту картинку." : "Players won’t see this picture.";
  if (issue.kind === "theme_missing_asset") {
    if (missingKind(issue, project) === "sound") return ru ? "Игроки не услышат этот звук." : "Players won’t hear this sound.";
    return ru ? "Игроки не увидят эту картинку." : "Players won’t see this picture.";
  }
  if (issue.kind === "missing_asset") {
    const kind = missingKind(issue, project);
    if (kind === "sound") return ru ? "Игроки не услышат этот звук." : "Players won’t hear this sound.";
    if (kind === "character") return ru ? "Игроки не увидят этого персонажа." : "Players won’t see this character.";
    return ru ? "Игроки увидят чёрный экран." : "Players would see a black screen.";
  }
  if (issue.kind === "dead_end") return ru ? "Игроки, выбравшие этот путь, застрянут." : "Players who take this path get stuck.";
  if (issue.kind === "unreachable_scene") return ru ? "Игроки не смогут попасть в эту сцену." : "Players can’t reach this scene.";
  if (issue.kind === "cycle") return ru ? "История остановится, и игрок не сможет продолжить." : "The story stops and the player can’t continue.";
  return null;
}

function fileLabel(issue: Issue): string {
  const params = (issue.params ?? {}) as Record<string, unknown>;
  const raw = params.asset ?? params.file ?? params.path ?? params.image;
  return typeof raw === "string" ? (raw.split("/").pop() ?? raw) : "";
}

export function ProblemsPanel({ onClose }: { onClose?: () => void } = {}) {
  const { locale } = useI18n();
  const snapshot = useEditor((state) => state.snapshot);
  const runtimeIssues = useEditor((state) => state.runtimeIssues);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const issues = snapshot ? filterIssues(snapshot.issues, "all", runtimeIssues) : [];
  const selected = selectedKey ? issues.find((issue) => issueKey(issue) === selectedKey) ?? null : null;

  useEffect(() => {
    if (selectedKey && !selected) {
      setSelectedKey(null);
      window.dispatchEvent(new CustomEvent("vn-problem-select", { detail: { stepIndex: null, issue: null } }));
    }
  }, [selectedKey, selected]);
  if (!snapshot) return null;
  const ru = locale === "ru";
  const counts = problemCounts(snapshot.issues, runtimeIssues);
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  const selectedPresented = selected ? presentIssue(selected, locale) : null;

  function pick(issue: Issue) {
    setSelectedKey(issueKey(issue));
    const presented = presentIssue(issue, locale);
    const target = presented.action?.target;
    if (target && targetIsFixable(target)) navigateToTarget(target, { keepTab: true });
    const scene = issue.scene ? snapshot!.project.scenes[issue.scene] : undefined;
    let step: number | null = target ? targetStepIndex(target) : null;
    if (scene) {
      if (step == null && issue.step != null) step = issue.step;
      if (step == null) {
        const ms = groupSceneMoments(scene.steps, scene.exit);
        step = issue.kind === "unreachable_scene" ? 0 : ms.length ? stepForMoment(ms, ms.length - 1) : 0;
      }
      if (!target || target.kind === "story_field" || target.kind === "story_scene") {
        useEditor.getState().selectScene(scene.id);
        setSceneStepIndex(step);
      }
    }
    window.dispatchEvent(new CustomEvent("vn-problem-select", { detail: { stepIndex: step, issue } }));
  }

  const card = (issue: Issue, index: number) => {
    const p = presentIssue(issue, locale);
    const target = p.action?.target;
    const active = selected ? issueKey(selected) === issueKey(issue) : false;
    const source: IssueSource = runtimeIssues.includes(issue) ? "runtime" : issueCategory(issue);
    const scene = issue.scene ? snapshot.project.scenes[issue.scene] : undefined;
    const momentIndex = scene ? issueMomentIndex(scene.steps, scene.exit, issue) : -1;
    const file = fileLabel(issue);
    const sceneOnly = issue.kind === "unreachable_scene";
    const place = scene ? `${scene.title}${sceneOnly ? "" : `, ${ru ? "момент" : "moment"} ${momentIndex + 1}`}${file ? `${sceneOnly ? "" : ""} · ${file}` : ""}` : file;
    const location = [scene ? `${scene.title} (${scene.id})` : issue.scene, issue.step == null ? null : t("problems.step", { number: issue.step + 1 }), issue.field || null].filter(Boolean).join(" · ");
    const why = consequence(issue, ru, snapshot!.project);
    return (
      <li key={`${issueKey(issue)}-${index}`} className="v2-problem-item">
        <div className={`v2-problem-card sev-${issue.severity}${active ? " selected" : ""}`} data-testid="problem-card">
          <span className="v2-sr badge">{issue.severity === "error" ? t("problems.severity.error") : t("problems.severity.warning")}</span>
          <span className="v2-sr issue-source">{t(`problems.source.${source}` as Parameters<typeof t>[0])}</span>
          <button type="button" className="v2-problem-main" data-testid="issue-main" onClick={() => pick(issue)}>
            <span className="issue-message">{p.message}</span>
            {place && <span className="v2-problem-place">{place}</span>}
            {why && <span className="v2-problem-why">{why}</span>}
          </button>
          {p.action && targetIsFixable(target) && (
            <button type="button" className={`v2-repair${active ? " primary" : ""}`} title={location} data-testid="problem-action" onClick={() => { pick(issue); navigateToTarget(target!, {}); }}>
              {targetActionLabel(target!, locale)}
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <section className="problems v2-problems" data-testid="problems-panel">
      <div className="v2-problems-head">
        <h2>{ru ? "Проблемы" : "Problems"}</h2>
        {onClose && <button type="button" className="v2-problem-close" aria-label={t("common.close")} data-testid="problems-close" onClick={onClose}>✕</button>}
      </div>
      {issues.length === 0 ? (
        <p className="v2-problems-empty" data-testid="problems-empty">{ru ? "Нечего исправлять" : "Nothing to fix"}</p>
      ) : (
        <div className="v2-problems-body">
          {errors.length > 0 && <><h3>{ru ? "Ошибки" : "Errors"}</h3><ul className="v2-problem-list">{errors.map(card)}</ul></>}
          {warnings.length > 0 && <><h3>{ru ? "Стоит посмотреть" : "Worth a look"}</h3><ul className="v2-problem-list">{warnings.map(card)}</ul></>}
        </div>
      )}
      <div className="v2-problems-details">
        {selectedPresented ? <DetailsFold details={selectedPresented.details} /> : <p className="muted">{ru ? "Выберите проблему, чтобы увидеть подробности." : "Select a problem to see details."}</p>}
      </div>
      <span hidden data-testid="problem-count">{counts.all}</span>
    </section>
  );
}
