import { useEffect, useRef, useState } from "react";
import type { AssetEntry, AssetSource, ImportReport } from "../api/types";
import { t, tp } from "../i18n";
import { invalidateAllPreviews } from "../assets/preview";
import { errorMessage, errorPresentation } from "../errors";
import { getLocale } from "../i18n";
import { presentError } from "../problems/present";
import { issueText } from "../problems/translate";
import { useEditor } from "../store";
import { AnimatedImage } from "../components/AnimatedImage";
import { AnimationImportDialog } from "../components/AnimationImportDialog";
import type { AnimationInfo, AnimationImportResult } from "../api/types";
import { estimateAnimationMemory } from "../assets/animation";

const KINDS = [
  { id: "image", labelKey: "assets.kind.image" },
  { id: "audio", labelKey: "assets.kind.audio" },
  { id: "font", labelKey: "assets.kind.font" },
] as const;

type Kind = (typeof KINDS)[number]["id"];

function assetKindLabel(kind: AssetEntry["kind"], source = false): string {
  if (source) return t("assets.kind.source");
  switch (kind) {
    case "animation": return t("assets.kind.animation");
    case "image": return t("assets.kind.image");
    case "audio": return t("assets.kind.audio");
    case "font": return t("assets.kind.font");
    case "licence": return t("assets.kind.licence");
    default: return t("assets.kind.other");
  }
}

function Thumb({ path }: { path: string }) {
  const api = useEditor((state) => state.api);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    void api.assetPreview(path).then((value) => {
      if (!alive) return;
      if (value?.startsWith("blob:")) created = value;
      setUrl(value);
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [api, path]);
  return url ? <img className="thumb" src={url} alt="" /> : <div className="thumb" aria-hidden="true" />;
}

function AnimationSummary({ asset }: { asset: string }) {
  const api = useEditor((state) => state.api);
  const [info, setInfo] = useState<AnimationInfo | null>(null);
  useEffect(() => {
    let alive = true;
    void api.animationInfo(asset).then((value) => { if (alive) setInfo(value); }).catch(() => undefined);
    return () => { alive = false; };
  }, [api, asset]);
  if (!info) return null;
  const estimate = estimateAnimationMemory(info);
  return (
    <div className="animation-summary" data-testid="animation-summary">
      <span className="muted">
        {t("animation.frames")}: {info.frame_count} · {info.width}×{info.height} · {info.fps ?? 12} fps · {info.mode} · ×{info.scale}
      </span>
      <span className="muted">{info.delays_ms?.length ? t("animation.previewFrame", { index: 1, count: info.frame_count }) : ""}</span>
      <span className="muted">{t("animation.estimate", { frames: info.frame_count, width: estimate.width, height: estimate.height, mb: estimate.mb.toFixed(1) })}</span>
      <span className="warning-text">{t("animation.fullscreenWarning")}</span>
    </div>
  );
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return t("assets.humanSize.bytes", { value: String(bytes) });
  if (bytes < 1024 * 1024) return t("assets.humanSize.kb", { value: (bytes / 1024).toFixed(1) });
  return t("assets.humanSize.mb", { value: (bytes / (1024 * 1024)).toFixed(1) });
}

export function AssetsScreen({
  search = "",
  dropFiles = null,
  onDropConsumed,
  focusPath = null,
}: {
  search?: string;
  dropFiles?: File[] | null;
  onDropConsumed?: () => void;
  focusPath?: string | null;
} = {}) {
  const { snapshot, api, infoMock, applyAssetRename } = useEditor();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("image");
  const [files, setFiles] = useState<File[]>([]);
  const [licences, setLicences] = useState<File[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorAction, setErrorAction] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ asset: AssetEntry; refs: string[] } | null>(null);
  const [animationOpen, setAnimationOpen] = useState(false);

  useEffect(() => {
    if (!dropFiles || dropFiles.length === 0) return;
    setKind("image");
    setFiles(dropFiles);
    setLicences([]);
    setReport(null);
    setError(null);
    setOpen(true);
    onDropConsumed?.();
  }, [dropFiles, onDropConsumed]);

  useEffect(() => {
    if (!focusPath) return;
    setRenaming(focusPath);
    setNewName(focusPath.split("/").pop() ?? "");
  }, [focusPath]);

  useEffect(() => {
    const receive = (event: Event) => {
      const dropped = (event as CustomEvent<File[]>).detail ?? [];
      if (dropped.length === 0) return;
      setKind("image");
      setFiles(dropped);
      setLicences([]);
      setReport(null);
      setError(null);
      setOpen(true);
    };
    window.addEventListener("vn-assets-drop", receive);
    return () => window.removeEventListener("vn-assets-drop", receive);
  }, []);

  if (!snapshot) return null;

  async function refresh() {
    const assets = await api.assetsList();
    invalidateAllPreviews();
    window.dispatchEvent(new Event("vn-assets-changed"));
    const current = useEditor.getState().snapshot;
    if (current) useEditor.setState({ snapshot: { ...current, assets } });
  }

  async function runImport() {
    setError(null);
    setReport(null);
    try {
      let sources: AssetSource[] = [];
      if (infoMock) {
        sources = await Promise.all(
          files.map(async (file) => ({
            kind: "bytes" as const,
            name: file.name,
            bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
          })),
        );
        if (kind === "font") {
          for (const licence of licences) {
            sources.push({
              kind: "bytes",
              name: licence.name,
              bytes: Array.from(new Uint8Array(await licence.arrayBuffer())),
            });
          }
        }
      } else {
        const paths = await api.pickImportFiles(kind);
        sources = paths.map((path) => ({ kind: "path" as const, path }));
        if (kind === "font") {
          const licencePaths = await api.pickImportFiles("licence");
          sources.push(...licencePaths.map((path) => ({ kind: "path" as const, path })));
        }
      }
      if (sources.length === 0) {
        setError(t("assets.chooseFile"));
        return;
      }
      if (kind === "font") {
        const hasLicence = infoMock
          ? licences.length > 0
          : sources.some(
              (source) =>
                source.kind === "path" && /\.(txt|md)$/i.test(source.path ?? ""),
            );
        if (!hasLicence) {
          setError(t("assets.fontLicence"));
          return;
        }
      }
      const result = await api.assetsImport({ kind, sources });
      setReport(result);
      await refresh();
      if (result.errors.length === 0) {
        setFiles([]);
        setLicences([]);
      }
    } catch (cause) {
      {
        const presented = errorPresentation(cause);
        setError(presented?.message ?? errorMessage(cause));
        setErrorAction(presented?.action?.label ?? null);
      }
    }
  }

  async function remove(asset: AssetEntry, force: boolean) {
    try {
      const result = await api.assetsDelete({ asset: asset.path, force });
      if (!result.removed && result.references.length > 0) {
        setPendingDelete({ asset, refs: result.references });
        return;
      }
      setPendingDelete(null);
      await refresh();
    } catch (cause) {
      {
        const presented = errorPresentation(cause);
        setError(presented?.message ?? errorMessage(cause));
        setErrorAction(presented?.action?.label ?? null);
      }
    }
  }

  async function rename(asset: AssetEntry) {
    setError(null);
        const nextName = newName.trim();
    if (!nextName) return;
    try {
      const oldPath = asset.path;
      const report = await api.assetsRename({ asset: oldPath, new_name: nextName });
      applyAssetRename(oldPath, report.asset);
      setRenaming(null);
      setNewName("");
      await refresh();
    } catch (cause) {
      const presented = errorPresentation(cause);
      setError(presented?.message ?? errorMessage(cause));
      setErrorAction(presented?.action?.label ?? null);
    }
  }

  const query = search.trim().toLowerCase();
  const artAssets = snapshot.assets.filter(
    (asset) =>
      asset.kind !== "licence" &&
      (!query ||
        `${asset.path.split("/").pop() ?? asset.path} ${asset.kind}`.toLowerCase().includes(query)),
  );

  return (
    <section className="panel grow assets-panel">
      <div className="row spread">
        <h2>{t("assets.title")}</h2>
        <div className="row">
          <button className="primary" onClick={() => setOpen(true)}>
            {t("assets.import")}
          </button>
          <button className="primary" onClick={() => setAnimationOpen(true)} data-testid="import-animation">
            {t("assets.importAnimation")}
          </button>
        </div>
      </div>
      <p className="muted">{t("assets.dropHint")}</p>
      {artAssets.length === 0 ? (
        <p className="placeholder">{t("assets.empty")}</p>
      ) : (
        <ul className="asset-grid">
          {artAssets.map((asset) => (
            <li key={asset.path} className="asset-card" data-asset-path={asset.path}>
              {asset.kind === "animation" ? (
                <AnimatedImage asset={asset.path} className="thumb" />
              ) : asset.kind === "image" ? (
                <Thumb path={asset.path} />
              ) : (
                <div className="thumb kind">{assetKindLabel(asset.kind, asset.animation_source)}</div>
              )}
              <strong title={asset.path}>{asset.path.split("/").pop()}</strong>
              <span className="muted asset-size">{humanSize(asset.bytes)}</span>
              {asset.kind === "animation" && <AnimationSummary asset={asset.path} />}
              {!asset.animation_source && (
                <div className="row">
                  <button className="small" onClick={() => { setRenaming(asset.path); setNewName(asset.path.split("/").pop() ?? ""); }}>
                    {t("common.rename")}
                  </button>
                  <button className="small danger" onClick={() => void remove(asset, false)}>
                    {t("common.delete")}
                  </button>
                </div>
              )}
              {renaming === asset.path && (
                <div className="row">
                  <input value={newName} onChange={(event) => setNewName(event.target.value)} aria-label={t("assets.newName", { path: asset.path })} />
                  <button className="small" onClick={() => void rename(asset)}>{t("common.ok")}</button>
                  <button className="small" onClick={() => setRenaming(null)}>{t("common.cancel")}</button>
                </div>
              )}
              {pendingDelete?.asset.path === asset.path && (
                <div className="reference-warning">
                  <p>{t("assets.usedBy")}</p>
                  <ul>{pendingDelete.refs.map((ref) => <li key={ref}>{ref}</li>)}</ul>
                  <button className="danger" onClick={() => void remove(asset, true)}>{t("assets.deleteAnyway")}</button>
                  <button onClick={() => setPendingDelete(null)}>{t("assets.keep")}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {animationOpen && (
        <AnimationImportDialog
          onClose={() => setAnimationOpen(false)}
          onImported={(result: AnimationImportResult) => {
            setAnimationOpen(false);
            setReport({
              imported: [result.asset],
              skipped: [],
              errors: [],
            });
            void refresh();
          }}
        />
      )}

      {open && (
        <div className="modal" role="dialog" aria-label={t("assets.importTitle")}>
          <div className="panel form">
            <h2>{t("assets.importTitle")}</h2>
            <label>
              {t("assets.kind")}
              <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
                {KINDS.map((item) => <option key={item.id} value={item.id}>{t(item.labelKey)}</option>)}
              </select>
            </label>
            <label>
              {t("assets.files")}
              <input type="file" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
            </label>
            {kind === "font" && (
              <label>
                {t("assets.licenceFiles")}
                <input
                  type="file"
                  multiple
                  accept=".txt,.md,text/plain,text/markdown"
                  onChange={(event) =>
                    setLicences(Array.from(event.target.files ?? []))
                  }
                />
              </label>
            )}
            {error && <div className="error" role="alert">{error}{errorAction ? ` — ${errorAction}` : ""}</div>}
            {report && (
              <div className="notice" role="status">
                {t("assets.imported", { imported: report.imported.length, errors: report.errors.length, skipped: report.skipped.length })}
                {report.licences ? `; ${t("assets.licences", { count: report.licences })}` : ""}
                {report.errors.length > 0 && (
                  <ul>
                    {report.errors.map((item, index) => {
                      const presented = presentError(item, getLocale());
                      return (
                        <li key={`${item.code}-${index}`} title={presented.details.raw}>
                          {presented.message}
                          {presented.action ? ` — ${presented.action.label}` : ""}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {report.skipped.length > 0 && <ul>{report.skipped.map((item) => <li key={item}>{item}</li>)}</ul>}
              </div>
            )}
            <div className="row">
              <button className="primary" onClick={() => void runImport()}>{t("assets.importButton")}</button>
              <button onClick={() => { setOpen(false); setError(null); setReport(null); }}>{t("common.close")}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
