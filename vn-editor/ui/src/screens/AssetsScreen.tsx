import { useEffect, useRef, useState } from "react";
import type { AssetEntry, AssetSource, ImportReport } from "../api/types";
import { invalidateAllPreviews } from "../assets/preview";
import { errorMessage } from "../errors";
import { useEditor } from "../store";

const KINDS = [
  { id: "image", label: "Image" },
  { id: "audio", label: "Audio" },
  { id: "font", label: "Font" },
] as const;

type Kind = (typeof KINDS)[number]["id"];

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
        setError("Choose at least one file.");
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
          setError("A font import needs its licence file.");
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
          errors: [`Renamed; ${result.references.length} reference(s) now point to the old path.`],
        });
      }
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <section className="panel grow assets-panel">
      <div className="row spread">
        <h2>Assets</h2>
        <button className="primary" onClick={() => setOpen(true)}>
          Import…
        </button>
      </div>
      <p className="muted">Drop PNG/JPEG/WebP, OGG/MP3/WAV, TTF/OTF anywhere in the window.</p>
      {snapshot.assets.length === 0 ? (
        <p className="placeholder">No assets yet. Import files or drop them here.</p>
      ) : (
        <ul className="asset-grid">
          {snapshot.assets.map((asset) => (
            <li key={asset.path} className="asset-card">
              {asset.kind === "image" ? <Thumb path={asset.path} /> : <div className="thumb kind">{asset.kind}</div>}
              <strong>{asset.path.split("/").pop()}</strong>
              <span className="muted">{asset.path}</span>
              <span className="muted">{asset.bytes} B</span>
              <div className="row">
                <button className="small" onClick={() => { setRenaming(asset.path); setNewName(asset.path.split("/").pop() ?? ""); }}>
                  Rename
                </button>
                <button className="small danger" onClick={() => void remove(asset, false)}>
                  Delete
                </button>
              </div>
              {renaming === asset.path && (
                <div className="row">
                  <input value={newName} onChange={(event) => setNewName(event.target.value)} aria-label={`New name for ${asset.path}`} />
                  <button className="small" onClick={() => void rename(asset)}>OK</button>
                  <button className="small" onClick={() => setRenaming(null)}>Cancel</button>
                </div>
              )}
              {pendingDelete?.asset.path === asset.path && (
                <div className="reference-warning">
                  <p>Used by:</p>
                  <ul>{pendingDelete.refs.map((ref) => <li key={ref}>{ref}</li>)}</ul>
                  <button className="danger" onClick={() => void remove(asset, true)}>Delete anyway</button>
                  <button onClick={() => setPendingDelete(null)}>Keep</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="modal" role="dialog" aria-label="Import assets">
          <div className="panel form">
            <h2>Import assets</h2>
            <label>
              Kind
              <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
                {KINDS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
            <label>
              Files
              <input type="file" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
            </label>
            {kind === "font" && (
              <label>
                Licence files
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
                Imported {report.imported.length}; errors {report.errors.length}; skipped {report.skipped.length}
                {report.licences ? `; licences ${report.licences}` : ""}
                {report.errors.length > 0 && <ul>{report.errors.map((item) => <li key={item}>{item}</li>)}</ul>}
                {report.skipped.length > 0 && <ul>{report.skipped.map((item) => <li key={item}>{item}</li>)}</ul>}
              </div>
            )}
            <div className="row">
              <button className="primary" onClick={() => void runImport()}>Import</button>
              <button onClick={() => { setOpen(false); setError(null); setReport(null); }}>Close</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
