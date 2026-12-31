import type { FixTarget } from "../gen/FixTarget";
import { useEffect, useState } from "react";
import type { Issue } from "../gen/Issue";
import { useI18n } from "../I18nProvider";
import { presentIssue, targetActionLabel } from "../problems/present";
import { filterIssues, issueCategory, problemCounts, type IssueSource } from "../problems/filter";
import { navigateToTarget, targetIsFixable, targetStepIndex } from "../state/navigate";
import { useEditor } from "../store";
import { removeAssetCredit } from "../project/references";
import { DetailsFold } from "../components/DetailsFold";
import { cleanAssetName, groupSceneMoments, momentForStep, stepForMoment } from "../scene/moments";
import { placeLabel, sceneOptionLabel, stepKindName } from "../project/references";
import { setSceneStepIndex } from "../v2/stage";
import { t, tp } from "../i18n";
import { exportWarningLines } from "../problems/exportWarnings";

const CREDITS_FIELD: FixTarget = { kind: "project_field", field: "credits" };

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

function consequence(issue: Issue, project: any): string | null {
  if (issue.kind === "insert_missing_asset") return t("problems.consequence.insertMissing");
  if (issue.kind === "theme_missing_asset") {
    return missingKind(issue, project) === "sound"
      ? t("problems.consequence.themeMissingSound")
      : t("problems.consequence.themeMissingPicture");
  }
  if (issue.kind === "missing_asset") {
    const kind = missingKind(issue, project);
    if (kind === "sound") return t("problems.consequence.missingSound");
    if (kind === "character") return t("problems.consequence.missingCharacter");
    return t("problems.consequence.missingPicture");
  }
  if (issue.kind === "dead_end") return t("problems.consequence.deadEnd");
  if (issue.kind === "unreachable_scene") return t("problems.consequence.unreachable");
  if (issue.kind === "cycle") return t("problems.consequence.cycle");
  return null;
}

/** The file an issue is about; one that is about several says how many. */
function fileLabel(issue: Issue): string {
  const count = (issue.params?.assets ?? "").split("\n").filter(Boolean).length;
  if (count > 1) return tp("problems.files", count);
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
    const sceneOnly = issue.kind === "unreachable_scene" || issue.kind === "empty_scene";
    // Named as the strip and the Library's "Used:" name it: «Rooftop › момент 3: фон».
    const stepType = issue.step == null || isExitIssue(issue) ? null : scene?.steps[issue.step]?.type;
    const place = scene
      ? `${placeLabel(scene.title, scene.id, sceneOnly || momentIndex < 0 ? null : momentIndex + 1, stepType ? stepKindName(stepType) : null)}${file ? ` · ${file}` : ""}`
      : file;
    const location = [scene ? sceneOptionLabel(scene, Object.values(snapshot.project.scenes)) : issue.scene, issue.step == null ? null : t("problems.step", { number: issue.step + 1 }), issue.field || null].filter(Boolean).join(" · ");
    const why = consequence(issue, snapshot!.project);
    const licenceCredits = issue.kind === "asset_missing_licence"
      && !Object.values(snapshot.project.meta.assets ?? {}).some((credit) => Boolean(credit?.licence));
    return (
      <li key={`${issueKey(issue)}-${index}`} className="v2-problem-item">
        <div className={`v2-problem-card sev-${issue.severity}${active ? " selected" : ""}`} data-testid="problem-card">
          <span className="v2-sr badge">{issue.severity === "error" ? t("problems.severity.error") : t("problems.severity.warning")}</span>
          <span className="v2-sr issue-source">{t(`problems.source.${source}` as Parameters<typeof t>[0])}</span>
          <button type="button" className="v2-problem-main" data-testid="issue-main" onClick={() => pick(issue)}>
            <span className="issue-message">{p.message}</span>
            {place && <span className="v2-problem-place">{place}</span>}
            {why && <span className="v2-problem-why">{why}</span>}
            {exportWarningLines(issue, scene?.title).map((line) => <span key={line} className="v2-problem-why">{line}</span>)}
          </button>
          {issue.kind === "missing_credits" && issue.reason === "unknown_asset" && issue.params?.asset && (
            // The file is gone (e.g. Undo of a delete brought the entry back): drop the entry.
            <button type="button" className={`v2-repair${active ? " primary" : ""}`} data-testid="problem-remove-credit" onClick={() => { const path = issue.params!.asset; useEditor.getState().mutateProject((project) => removeAssetCredit(project, path)); }}>
              {t("credits.removeEntry")}
            </button>
          )}
          {p.action && targetIsFixable(target) && (
            <button type="button" className={`v2-repair${active ? " primary" : ""}`} title={location} data-testid="problem-action" onClick={() => { pick(issue); navigateToTarget(target!, {}); }}>
              {targetActionLabel(target!, locale)}
            </button>
          )}
          {licenceCredits && (
            // No file has a licence yet: text in Credits and licences covers them all.
            <button type="button" className="v2-repair" data-testid="problem-fill-credits" onClick={() => { pick(issue); navigateToTarget(CREDITS_FIELD, {}); }}>
              {t("problems.fillCredits")}
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <section className="problems v2-problems" data-testid="problems-panel">
      <div className="v2-problems-head">
        <h2>{t("problems.title")}</h2>
        {onClose && <button type="button" className="v2-problem-close" aria-label={t("common.close")} data-testid="problems-close" onClick={onClose}>✕</button>}
      </div>
      {issues.length === 0 ? (
        <p className="v2-problems-empty" data-testid="problems-empty">{t("problems.empty")}</p>
      ) : (
        <div className="v2-problems-body">
          {errors.length > 0 && <><h3>{t("problems.errorsHeading")}</h3><ul className="v2-problem-list">{errors.map(card)}</ul></>}
          {warnings.length > 0 && <><h3>{t("problems.warningsHeading")}</h3><ul className="v2-problem-list">{warnings.map(card)}</ul></>}
        </div>
      )}
      <div className="v2-problems-details">
        {selectedPresented ? <DetailsFold details={selectedPresented.details} /> : <p className="muted">{t("problems.selectDetails")}</p>}
      </div>
      <span hidden data-testid="problem-count">{counts.all}</span>
    </section>
  );
}
