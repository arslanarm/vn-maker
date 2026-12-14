import { useEffect, useRef, useState } from "react";
import type { AssetEntry, AssetSource, ImportReport } from "../api/types";
import { t } from "../i18n";
import { invalidateAllPreviews } from "../assets/preview";
import { errorMessage } from "../errors";
import { useEditor } from "../store";

const KINDS = [
  { id: "image", labelKey: "assets.kind.image" },
  { id: "audio", labelKey: "assets.kind.audio" },
  { id: "font", labelKey: "assets.kind.font" },
] as const;

type Kind = (typeof KINDS)[number]["id"];

function assetKindLabel(kind: AssetEntry["kind"]): string {
  switch (kind) {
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

export function AssetsScreen() {
  const { snapshot, api, infoMock } = useEditor();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("image");
  const [files, setFiles] = useState<File[]>([]);
  const [licences, setLicences] = useState<File[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ asset: AssetEntry; refs: string[] } | null>(null);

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
      setError(errorMessage(cause));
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
      setError(errorMessage(cause));
    }
  }

  async function rename(asset: AssetEntry) {
    try {
      const result = await api.assetsRename({ asset: asset.path, new_name: newName.trim() });
      setRenaming(null);
      setNewName("");
      await refresh();
      if (result.references.length > 0) {
        setReport({
          imported: [],
          skipped: [],
          errors: [t("assets.renameWarning", { count: result.references.length })],
        });
      }
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <section className="panel grow assets-panel">
      <div className="row spread">
        <h2>{t("assets.title")}</h2>
        <button className="primary" onClick={() => setOpen(true)}>
          {t("assets.import")}
        </button>
      </div>
      <p className="muted">{t("assets.dropHint")}</p>
      {snapshot.assets.length === 0 ? (
        <p className="placeholder">{t("assets.empty")}</p>
      ) : (
        <ul className="asset-grid">
          {snapshot.assets.map((asset) => (
            <li key={asset.path} className="asset-card">
              {asset.kind === "image" ? <Thumb path={asset.path} /> : <div className="thumb kind">{assetKindLabel(asset.kind)}</div>}
              <strong>{asset.path.split("/").pop()}</strong>
              <span className="muted">{asset.path}</span>
              <span className="muted">{asset.bytes} B</span>
              <div className="row">
                <button className="small" onClick={() => { setRenaming(asset.path); setNewName(asset.path.split("/").pop() ?? ""); }}>
                  {t("common.rename")}
                </button>
                <button className="small danger" onClick={() => void remove(asset, false)}>
                  {t("common.delete")}
                </button>
              </div>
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
            {error && <div className="error" role="alert">{error}</div>}
            {report && (
              <div className="notice" role="status">
                {t("assets.imported", { imported: report.imported.length, errors: report.errors.length, skipped: report.skipped.length })}
                {report.licences ? `; ${t("assets.licences", { count: report.licences })}` : ""}
                {report.errors.length > 0 && <ul>{report.errors.map((item) => <li key={item}>{item}</li>)}</ul>}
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
