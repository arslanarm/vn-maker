import { useEffect, useRef, useState } from "react";
import type { ExportReport, FontStatus, TargetInfo } from "../api/types";
import { t, tp } from "../i18n";
import { useI18n } from "../I18nProvider";
import { errorMessage, errorPresentation } from "../errors";
import { exportProblemsActionLabel, presentError, targetActionLabel } from "../problems/present";
import { navigateToTarget } from "../state/navigate";
import { exportWarningLines, exportLetterWarnings, exportWarnings } from "../problems/exportWarnings";
import { presentIssue } from "../problems/present";
import { DetailsFold } from "../components/DetailsFold";
import type { FixTarget } from "../gen/FixTarget";
import type { Issue } from "../gen/Issue";
import { useEditor } from "../store";
import { exportStepText, formatFileSize } from "../project/exportSteps";

const LABELS: Record<TargetInfo["target"], Parameters<typeof t>[0]> = {
  linux: "export.targetName.linux", windows: "export.targetName.windows", web: "export.targetName.web", macos: "export.targetName.macos",
};

/** Warnings in the words of «Problems», each with its button to the place. */
function ExportWarningList({ issues, testId, title }: { issues: Issue[]; testId: string; title?: string }) {
  const { locale } = useI18n();
  const snapshot = useEditor((state) => state.snapshot);
  return (
    <div className="v2-export-warning" role="note" data-testid={testId}>
      {title && <strong>{title}</strong>}
      <ul>
        {issues.map((issue, index) => {
          const presented = presentIssue(issue, locale);
          const scene = issue.scene ? snapshot?.project.scenes[issue.scene] : undefined;
          return (
            <li key={`${issue.kind}-${issue.scene ?? ""}-${index}`} data-testid="export-warning" data-kind={issue.kind}>
              <span className="v2-export-warning-text">{presented.message}</span>
              {exportWarningLines(issue, scene?.title).map((line) => <span key={line} className="muted">{line}</span>)}
              {presented.action && presented.action.target.kind !== "none" && (
                <button type="button" className="link" data-testid="export-warning-fix" onClick={() => navigateToTarget(presented.action!.target)}>
                  {targetActionLabel(presented.action.target, locale)}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ExportScreen({ onClose, active = true }: { onClose?: () => void; active?: boolean }) {
  const { api, snapshot, addIssues, saveIfDirty } = useEditor();
  const requestedExportTarget = useEditor((state) => state.requestedExportTarget ?? null);
  const { locale } = useI18n();
  const [targets, setTargets] = useState<TargetInfo[]>([]);
  const [font, setFont] = useState<FontStatus | null>(null);
  const [target, setTarget] = useState<TargetInfo["target"] | null>(null);
  const [outDir, setOutDir] = useState("");
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [report, setReport] = useState<ExportReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [canBuild, setCanBuild] = useState(false);
  const [building, setBuilding] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [list, status, info] = await Promise.all([api.exportTargets(), api.fontStatus(), api.info()]);
        setCanBuild(Boolean(info.can_build_templates));
        setTargets(list);
        setFont(status);
        setTarget((current) => current ?? (list.find((item) => item.available)?.target ?? list[0]?.target ?? null));
      } catch (cause) { setError(cause); }
    })();
  }, [api]);

  useEffect(() => { if (report) resultRef.current?.scrollIntoView({ block: "nearest" }); }, [report]);
  useEffect(() => {
    if (!requestedExportTarget || targets.length === 0) return;
    if (targets.some((item) => item.target === requestedExportTarget && item.available)) setTarget(requestedExportTarget as TargetInfo["target"]);
    useEditor.setState({ requestedExportTarget: null });
  }, [requestedExportTarget, targets]);


  if (!snapshot) return null;
  const selected = targets.find((item) => item.target === target);
  const errors = snapshot.issues.filter((issue) => issue.severity === "error").length;
  const canRun = !running && Boolean(target) && Boolean(selected?.available) && outDir.trim() !== "" && errors === 0;
  const staleTargets = targets.filter((item) => !item.available && item.target !== "macos").map((item) => item.target);
  const presented = error !== null ? errorPresentation(error) : null;
  const plainError = error !== null ? errorMessage(error) : null;
  const targetName = target ? t(LABELS[target]) : t("export.targetName.web");
  const checkAssets = !snapshot.issues.some((issue) => issue.kind === "missing_asset" || issue.kind === "theme_missing_asset" || issue.kind === "insert_missing_asset");
  const warnings = exportWarnings(snapshot.issues);
  const letterWarnings = exportLetterWarnings(report?.warnings ?? []);
  const checkScenes = !snapshot.issues.some((issue) => issue.kind === "unreachable_scene" || issue.kind === "dead_end");
  const reason = errors > 0 ? t("export.needProblems", { count: errors }) : !selected?.available ? t("export.needTarget") : outDir.trim() === "" ? t("export.needFolder") : "";

  const showErrorAction = presented?.action && (presented.code === "export.validation" || presented.action.target.kind !== "none");
  const errorActionLabel = presented?.code === "export.validation"
    ? exportProblemsActionLabel(locale)
    : presented?.action ? targetActionLabel(presented.action.target, locale) : "";
  async function runErrorAction(target: FixTarget) {
    if (presented?.code === "export.validation") { useEditor.getState().setTab("problems"); return; }
    if (target.kind === "export_target" && target.action === "build_templates" && canBuild) await buildTemplates();
    else navigateToTarget(target);
  }
  async function pickFolder() { const picked = await api.pickSaveFolder(t("export.pickFolder")); if (picked) setOutDir(picked); }
  async function buildTemplates() {
    if (staleTargets.length === 0) return;
    setBuilding(true); setError(null);
    try {
      await api.buildTemplates(staleTargets, (message) => setLog((lines) => [...lines, message]));
      const list = await api.exportTargets(); setTargets(list);
      setTarget((current) => current ?? list.find((item) => item.available)?.target ?? null);
    } catch (cause) { setError(cause); } finally { setBuilding(false); }
  }
  async function runExport() {
    if (!canRun || !target) return;
    const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setRunning(true); setLog([]); setReport(null); setError(null);
    try {
      if (!(await saveIfDirty())) throw new Error(t("export.saveFailed"));
      const result = await api.exportProject({ run_id: runId, target, out_dir: outDir.trim() }, (message) => setLog((lines) => [...lines, message]));
      setReport(result); addIssues(result.warnings);
      if (target === "web") void useEditor.getState().recordTutorialAction("export_web");
    } catch (cause) { setError(cause); } finally { setRunning(false); }
  }

  return (
    <section className={`v2-export-body-wrap${active ? "" : " hidden"}`} data-testid="export-screen">
      <header className="v2-export-head">
        <h2>{t("export.title")}</h2>
        {onClose && <button type="button" className="v2-export-close" aria-label={t("common.close")} data-testid="export-close" onClick={onClose}>✕</button>}
      </header>
      <div className="v2-export-body" data-testid="export-body">
        {!running && !report && (
          <>
            <fieldset className="targets v2-export-targets">
              <legend>{t("export.target")}</legend>
              {targets.map((item) => (
                <label key={item.target} className={`v2-export-target${item.available ? "" : " unavailable"}`}>
                  <input type="radio" name="export-target" value={item.target} checked={target === item.target} disabled={!item.available} onChange={() => setTarget(item.target)} />
                  <span className="v2-export-target-text">
                    <span className="v2-export-target-name">{t(("export.targetLabel." + item.target) as Parameters<typeof t>[0])}</span>
                    {item.available && t(("export.targetDesc." + item.target) as Parameters<typeof t>[0]) && <span className="muted">{t(("export.targetDesc." + item.target) as Parameters<typeof t>[0])}</span>}
                    {!item.available && <span className="muted">{item.target === "macos" ? t("export.noMacos") : staleTargets.includes(item.target) ? t("export.missingPart") : item.problem ? presentError(item.problem, locale).message : item.reason}</span>}
                  </span>
                </label>
              ))}
            </fieldset>
            <section className="v2-export-checks" aria-label={t("export.checks")}>
              <h3>{t("export.checks")}</h3>
              {warnings.length > 0 && (
                <ExportWarningList issues={warnings} testId="export-warnings" title={tp("export.warnings", warnings.length)} />
              )}
              <ul>
                <li className={checkAssets ? "ok" : "bad"}>{checkAssets ? "✓" : "✕"} {checkAssets ? t("export.check.assets") : t("export.check.assetsMissing")}</li>
                <li className={checkScenes ? "ok" : "bad"}>{checkScenes ? "✓" : "✕"} {checkScenes ? t("export.check.scenes") : t("export.check.scenesMissing")}</li>
              </ul>
              {errors > 0 && <p className="v2-export-warning" role="note">{tp("export.errorCount", errors)}</p>}
              {canBuild && staleTargets.length > 0 && <button type="button" disabled={building || running} onClick={() => void buildTemplates()}>{building ? t("export.buildingTemplates") : t("export.buildTemplates")}</button>}
            </section>
            <label className="v2-export-save">
              <span>{t("export.saveTo")}</span>
              <span className="row">
                <input
                  aria-label={t("export.outputFolder")}
                  value={outDir}
                  readOnly
                  placeholder={t("export.outputPlaceholder")}
                  onClick={() => void pickFolder()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      void pickFolder();
                    }
                  }}
                />
                <button type="button" onClick={() => void pickFolder()}>{t("export.chooseFolder")}</button>
              </span>
            </label>
          </>
        )}
        {log.length > 0 && (
          <ol className="progress" aria-label={t("export.progress")} data-testid="export-progress">{log.map((message, index) => <li key={`${index}-${message}`}>{exportStepText(message)}</li>)}</ol>
        )}
        {error !== null && (
          <div className="error" role="alert" data-testid="export-error">
            <span>{presented ? presented.message : plainError ?? t("error.unknown")}</span>
            {showErrorAction && <button type="button" className="small export-error-action" onClick={() => void runErrorAction(presented.action!.target)}>{errorActionLabel}</button>}
            <DetailsFold details={presented ? presented.details : { code: "error.unknown", raw: plainError ?? undefined }} />
          </div>
        )}
        {report && (
          <div className="export-result" role="status" ref={resultRef}>
            <strong>{t("export.finished")}</strong>
            <p>{report.output}</p>
            <p className="muted">{t(("export.targetLabel." + report.target) as Parameters<typeof t>[0])} · <span data-testid="export-size">{formatFileSize(report.output_size ?? report.bundle_size, locale)}</span>{report.warnings.length > 0 && ` · ${tp("export.warningCount", report.warnings.length)}`}{report.credits && report.credits.toLowerCase() !== "none" ? <> · <span data-testid="export-credits">{t("export.credits", { credits: report.credits })}</span></> : null}</p>
            {letterWarnings.length > 0 && <ExportWarningList issues={letterWarnings} testId="export-result-warnings" />}
            <div className="row">
              <button type="button" className="primary" onClick={() => void api.revealExport()}>{t("export.openFolder")}</button>
              <button type="button" data-testid="export-again" onClick={() => { setReport(null); setLog([]); setError(null); }}>{t("export.again")}</button>
            </div>
          </div>
        )}
      </div>
      {(!report || running) && <footer className="v2-export-foot">
        {!canRun && reason && !running && (
          <span className="v2-export-reason" data-testid="export-disabled-reason">{reason}{errors > 0 && <button type="button" className="link" onClick={() => useEditor.getState().setTab("problems")}>{t("shell.tab.problems")}</button>}</span>
        )}
        {running && <span className="muted">{t("export.oneAtATime")}</span>}
        <button type="button" className="primary" disabled={!canRun} onClick={() => void runExport()}>{running ? t("export.running") : t("export.startFor", { target: targetName })}</button>
      </footer>}
    </section>
  );
}
