import { useEffect, useState } from "react";
import type { ExportReport, FontStatus, TargetInfo } from "../api/types";
import { t, tp } from "../i18n";
import { errorMessage } from "../errors";
import { useEditor } from "../store";

const LABELS: Record<TargetInfo["target"], Parameters<typeof t>[0]> = {
  linux: "export.linux",
  windows: "export.windows",
  web: "export.web",
  macos: "export.macos",
};

function formatSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} kB`;
  return `${bytes} B`;
}

export function ExportScreen() {
  const { api, snapshot, addIssues, saveIfDirty } = useEditor();
  const [targets, setTargets] = useState<TargetInfo[]>([]);
  const [font, setFont] = useState<FontStatus | null>(null);
  const [target, setTarget] = useState<TargetInfo["target"] | null>(null);
  const [outDir, setOutDir] = useState("");
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [report, setReport] = useState<ExportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canBuild, setCanBuild] = useState(false);
  const [building, setBuilding] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [list, status, info] = await Promise.all([
          api.exportTargets(),
          api.fontStatus(),
          api.info(),
        ]);
        setCanBuild(Boolean(info.can_build_templates));
        setTargets(list);
        setFont(status);
        setTarget(list.find((item) => item.available)?.target ?? list[0]?.target ?? null);
      } catch (cause) {
        setError(errorMessage(cause));
      }
    })();
  }, [api]);

  if (!snapshot) return null;
  const selected = targets.find((item) => item.target === target);
  const errors = snapshot.issues.filter((issue) => issue.severity === "error").length;
  const canRun = !running && Boolean(target) && Boolean(selected?.available) && outDir.trim() !== "";
  const staleTargets = targets
    .filter((item) => !item.available && item.target !== "macos")
    .map((item) => item.target);

  async function pickFolder() {
    const picked = await api.pickSaveFolder(t("export.pickFolder"));
    if (picked) setOutDir(picked);
  }

  async function buildTemplates() {
    if (staleTargets.length === 0) return;
    setBuilding(true);
    setError(null);
    try {
      await api.buildTemplates(staleTargets, (message) =>
        setLog((lines) => [...lines, message]),
      );
      const list = await api.exportTargets();
      setTargets(list);
      setTarget((current) => current ?? list.find((item) => item.available)?.target ?? null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBuilding(false);
    }
  }

  async function runExport() {
    if (!canRun || !target) return;
    const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setRunning(true);
    setLog([]);
    setReport(null);
    setError(null);
    try {
      if (!(await saveIfDirty())) {
        throw new Error(t("export.saveFailed"));
      }
      const result = await api.exportProject(
        { run_id: runId, target, out_dir: outDir.trim() },
        (message) => setLog((lines) => [...lines, message]),
      );
      setReport(result);
      addIssues(result.warnings);
      if (target === "web") void useEditor.getState().recordTutorialAction("export_web");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="panel grow export">
      <h2>{t("export.title")}</h2>
      <p className="muted">
        {t("export.hint")}
      </p>

      <fieldset className="targets">
        <legend>{t("export.target")}</legend>
        {targets.map((item) => (
          <label key={item.target} className={item.available ? "" : "unavailable"}>
            <input
              type="radio"
              name="export-target"
              value={item.target}
              checked={target === item.target}
              disabled={!item.available}
              onChange={() => setTarget(item.target)}
            />
            <span>{t(LABELS[item.target])}</span>
            {!item.available && <span className="muted"> — {item.reason}</span>}
          </label>
        ))}
      </fieldset>

      <div className="form">
        <label>
          {t("export.outputFolder")}
          <span className="row">
            <input
              value={outDir}
              onChange={(event) => setOutDir(event.target.value)}
              placeholder="/path/to/exports"
            />
            <button type="button" onClick={() => void pickFolder()}>
              {t("export.chooseFolder")}
            </button>
          </span>
        </label>
      </div>

      <p className="muted">
        {t("export.font", { font: font ? `${font.source === "full" ? t("export.fontSource.full") : font.source === "placeholder" ? t("export.fontSource.placeholder") : t("export.fontSource.missing")}${font.path ? ` (${font.path})` : ""}` : t("export.checking") })}
      </p>
      {errors > 0 && (
        <p className="muted" role="note">
          {tp("export.errorCount", errors)}
        </p>
      )}

      <div className="row">
        {canBuild && staleTargets.length > 0 && (
          <button disabled={building || running} onClick={() => void buildTemplates()}>
            {building ? t("export.buildingTemplates") : t("export.buildTemplates")}
          </button>
        )}
        <button className="primary" disabled={!canRun} onClick={() => void runExport()}>
          {running ? t("export.running") : t("export.start")}
        </button>
        {running && <span className="muted">{t("export.oneAtATime")}</span>}
      </div>

      {log.length > 0 && (
        <ol className="progress" aria-label={t("export.progress")}>
          {log.map((message, index) => (
            <li key={`${index}-${message}`}>{message}</li>
          ))}
        </ol>
      )}

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {report && (
        <div className="export-result" role="status">
          <strong>{t("export.finished")}</strong>
          <p>{report.output}</p>
          <p className="muted">
            {t(LABELS[report.target])} · {formatSize(report.bundle_size)}
            {report.warnings.length > 0 &&
              ` · ${tp("export.warningCount", report.warnings.length)}`}
            {` · ${t("export.credits", { credits: report.credits ?? t("common.none") })}`}
          </p>
          <button type="button" onClick={() => void api.revealExport()}>
            {t("export.openFolder")}
          </button>
        </div>
      )}
    </section>
  );
}
