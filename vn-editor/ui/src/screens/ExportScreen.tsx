import { useEffect, useState } from "react";
import type { ExportReport, FontStatus, TargetInfo } from "../api/types";
import { errorMessage } from "../errors";
import { useEditor } from "../store";

const LABELS: Record<TargetInfo["target"], string> = {
  linux: "Linux",
  windows: "Windows",
  web: "web",
  macos: "macOS",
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
    const picked = await api.pickSaveFolder("Choose the export folder");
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
        throw new Error("Saving the project failed; export cancelled.");
      }
      const result = await api.exportProject(
        { run_id: runId, target, out_dir: outDir.trim() },
        (message) => setLog((lines) => [...lines, message]),
      );
      setReport(result);
      addIssues(result.warnings);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="panel grow export">
      <h2>Export</h2>
      <p className="muted">
        Build a playable copy with the prebuilt player. Save first if you have unsaved changes.
      </p>

      <fieldset className="targets">
        <legend>Target</legend>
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
            <span>{LABELS[item.target]}</span>
            {!item.available && <span className="muted"> — {item.reason}</span>}
          </label>
        ))}
      </fieldset>

      <div className="form">
        <label>
          Output folder
          <span className="row">
            <input
              value={outDir}
              onChange={(event) => setOutDir(event.target.value)}
              placeholder="/path/to/exports"
            />
            <button type="button" onClick={() => void pickFolder()}>
              Choose folder…
            </button>
          </span>
        </label>
      </div>

      <p className="muted">
        Font: {font ? `${font.source}${font.path ? ` (${font.path})` : ""}` : "checking…"}
      </p>
      {errors > 0 && (
        <p className="muted" role="note">
          {errors} error(s) in Problems — the export will be refused until they are fixed.
        </p>
      )}

      <div className="row">
        {canBuild && staleTargets.length > 0 && (
          <button disabled={building || running} onClick={() => void buildTemplates()}>
            {building ? "Building templates…" : "Build templates"}
          </button>
        )}
        <button className="primary" disabled={!canRun} onClick={() => void runExport()}>
          {running ? "Exporting…" : "Start export"}
        </button>
        {running && <span className="muted">One export at a time.</span>}
      </div>

      {log.length > 0 && (
        <ol className="progress" aria-label="Export progress">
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
          <strong>Export finished</strong>
          <p>{report.output}</p>
          <p className="muted">
            {LABELS[report.target]} · {formatSize(report.bundle_size)}
            {report.warnings.length > 0 &&
              ` · ${report.warnings.length} warning(s) added to Problems`}
            {` · credits: ${report.credits ?? "none"}`}
          </p>
          <button type="button" onClick={() => void api.revealExport()}>
            Open folder
          </button>
        </div>
      )}
    </section>
  );
}
