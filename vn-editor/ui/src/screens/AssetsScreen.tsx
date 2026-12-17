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
import { assetReferences, formatAssetReference, type AssetReference } from "../project/references";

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

export function AssetsScreen() {
  const { snapshot, api, infoMock } = useEditor();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("image");
  const [files, setFiles] = useState<File[]>([]);
  const [licences, setLicences] = useState<File[]>([]);
  const [nativeFiles, setNativeFiles] = useState<string[]>([]);
  const [nativeLicences, setNativeLicences] = useState<string[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorAction, setErrorAction] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ asset: AssetEntry; refs: string[] } | null>(null);
  const [renameWarning, setRenameWarning] = useState<{ asset: string; refs: AssetReference[] } | null>(null);
  const [animationOpen, setAnimationOpen] = useState(false);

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

  async function pickNativeFiles(nextKind: Kind | "licence") {
    setError(null);
    try {
      const paths = await api.pickImportFiles(nextKind);
      if (nextKind === "licence") setNativeLicences(paths);
      else setNativeFiles(paths);
    } catch (cause) {
      const presented = errorPresentation(cause);
      setError(presented?.message ?? errorMessage(cause));
      setErrorAction(presented?.action?.label ?? null);
    }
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
        // Native: the modal's choose buttons store paths; Import without a
        // prior choice opens one picker and imports exactly that selection.
        let paths = nativeFiles;
        if (paths.length === 0) {
          paths = await api.pickImportFiles(kind);
          if (paths.length > 0) setNativeFiles(paths);
        }
        sources = paths.map((path) => ({ kind: "path" as const, path }));
        if (kind === "font") {
          let licencePaths = nativeLicences;
          if (licencePaths.length === 0) {
            licencePaths = await api.pickImportFiles("licence");
            if (licencePaths.length > 0) setNativeLicences(licencePaths);
          }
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
        setNativeFiles([]);
        setNativeLicences([]);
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
    setRenameWarning(null);
    const current = useEditor.getState().snapshot;
    const refs = current
      ? assetReferences(current.project, current.theme, current.screens, asset.path)
      : [];
    if (refs.length > 0) {
      setRenaming(null);
      setNewName("");
      setRenameWarning({ asset: asset.path, refs });
      return;
    }
    try {
      await api.assetsRename({ asset: asset.path, new_name: newName.trim() });
      setRenaming(null);
      setNewName("");
      await refresh();
    } catch (cause) {
      {
        const presented = errorPresentation(cause);
        setError(presented?.message ?? errorMessage(cause));
        setErrorAction(presented?.action?.label ?? null);
      }
    }
  }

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
      {renameWarning && (
        <div className="reference-warning" role="status" data-testid="asset-rename-warning">
          <p>{t("assets.renameBlocked", { count: tp("assets.referenceCount", renameWarning.refs.length) })}</p>
          <p>{t("assets.usedBy")}</p>
          <ul>
            {renameWarning.refs.map((ref, index) => (
              <li key={`${ref.kind}-${index}`}>{formatAssetReference(ref)}</li>
            ))}
          </ul>
          <button onClick={() => setRenameWarning(null)}>{t("common.close")}</button>
        </div>
      )}
      {snapshot.assets.length === 0 ? (
        <p className="placeholder">{t("assets.empty")}</p>
      ) : (
        <ul className="asset-grid">
          {snapshot.assets.map((asset) => (
            <li key={asset.path} className="asset-card">
              {asset.kind === "animation" ? (
                <AnimatedImage asset={asset.path} className="thumb" />
              ) : asset.kind === "image" ? (
                <Thumb path={asset.path} />
              ) : (
                <div className="thumb kind">{assetKindLabel(asset.kind, asset.animation_source)}</div>
              )}
              <strong>{asset.path.split("/").pop()}</strong>
              <span className="muted">{asset.path}</span>
              <span className="muted">{asset.bytes} B</span>
              {asset.kind === "animation" && <AnimationSummary asset={asset.path} />}
              {!asset.animation_source && (
                <div className="row">
                  <button className="small" onClick={() => { setRenaming(asset.path); setNewName(asset.path.split("/").pop() ?? ""); setRenameWarning(null); }}>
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
              <select value={kind} onChange={(event) => { setKind(event.target.value as Kind); setNativeFiles([]); setNativeLicences([]); }}>
                {KINDS.map((item) => <option key={item.id} value={item.id}>{t(item.labelKey)}</option>)}
              </select>
            </label>
            <label>
              {t("assets.files")}
              {infoMock ? (
                <input type="file" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
              ) : (
                <span className="row">
                  <button type="button" onClick={() => void pickNativeFiles(kind)}>
                    {t("assets.chooseFiles")}
                  </button>
                  <span className="muted">
                    {nativeFiles.length > 0
                      ? nativeFiles.map((path) => path.split(/[\\/]/).pop() ?? path).join(", ")
                      : t("assets.noFilesChosen")}
                  </span>
                </span>
              )}
            </label>
            {kind === "font" && (
              <label>
                {t("assets.licenceFiles")}
                {infoMock ? (
                  <input
                    type="file"
                    multiple
                    accept=".txt,.md,text/plain,text/markdown"
                    onChange={(event) =>
                      setLicences(Array.from(event.target.files ?? []))
                    }
                  />
                ) : (
                  <span className="row">
                    <button type="button" onClick={() => void pickNativeFiles("licence")}>
                      {t("assets.chooseFiles")}
                    </button>
                    <span className="muted">
                      {nativeLicences.length > 0
                        ? nativeLicences.map((path) => path.split(/[\\/]/).pop() ?? path).join(", ")
                        : t("assets.noFilesChosen")}
                    </span>
                  </span>
                )}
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
              <button onClick={() => { setOpen(false); setError(null); setReport(null); setNativeFiles([]); setNativeLicences([]); }}>{t("common.close")}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
