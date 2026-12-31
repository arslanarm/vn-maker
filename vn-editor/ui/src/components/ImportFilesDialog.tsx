import { useEffect, useRef, useState } from "react";
import type { AppError } from "../problems/present";
import type { AssetSource, ImportReport } from "../api/types";
import { fileKind } from "../assets/fileKind";
import { guessImportKind, IMPORT_KINDS, importCount, importRefusal, needsLicence, type ImportFile, type ImportKind } from "../assets/importPlan";
import { getLocale, t, tp } from "../i18n";
import { presentError } from "../problems/present";
import { useEditor } from "../store";
import { DetailsFold } from "./DetailsFold";
import { ErrorNotice } from "./ErrorNotice";

type Listed = ImportFile & { id: number; source: AssetSource };

const baseOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

async function sourceOf(file: File | string): Promise<{ name: string; source: AssetSource }> {
  if (typeof file === "string") return { name: baseOf(file), source: { kind: "path", path: file } };
  return { name: file.name, source: { kind: "bytes", name: file.name, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) } };
}

/** "Import files" of the Library: the files first, then what each of them is. */
export function ImportFilesDialog({ dropped, onImported, onClose }: {
  /** Files dropped on the window, already chosen. */
  dropped: File[];
  /** Files are in the project: the list of files has to be read again. */
  onImported: (paths: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const browser = useEditor((state) => state.infoMock);
  const api = useEditor((state) => state.api);
  const [files, setFiles] = useState<Listed[]>([]);
  const [licences, setLicences] = useState<{ name: string; source: AssetSource }[]>([]);
  const [licenceError, setLicenceError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const nextId = useRef(0);

  /** A font is looked into at once: whether it can be read, and what licence lies next to it. */
  async function checked(item: Listed): Promise<Listed> {
    if (item.kind !== "font" || importRefusal(item, [item], 1)) return item;
    try {
      const { licence } = await api.fontCheck(item.source);
      return { ...item, licence, refused: null };
    } catch (cause) {
      return { ...item, refused: presentError(cause as AppError, getLocale()).message };
    }
  }

  async function take(chosen: Array<File | string>) {
    if (chosen.length === 0) return;
    setError(null);
    setReport(null);
    try {
      setFiles(await Promise.all(chosen.map(async (file) => {
        const { name, source } = await sourceOf(file);
        nextId.current += 1;
        return checked({ id: nextId.current, name, source, kind: guessImportKind(name) });
      })));
    } catch (cause) {
      setError(cause);
    }
  }

  useEffect(() => {
    void take(dropped);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropped]);

  async function setKind(id: number, kind: ImportKind) {
    const item = files.find((file) => file.id === id);
    if (!item) return;
    const next = await checked({ ...item, kind, licence: null, refused: null });
    setFiles((now) => now.map((file) => (file.id === id ? next : file)));
  }

  async function takeLicences(chosen: Array<File | string>) {
    if (chosen.length === 0) return;
    const taken = await Promise.all(chosen.map(sourceOf));
    if (taken.some(({ name }) => fileKind({ name }) === "font")) {
      setLicenceError(t("assets.why.font_as_licence"));
      return;
    }
    setLicenceError(null);
    setLicences(taken);
  }

  async function pick(kind: "files" | "licence") {
    setError(null);
    try {
      const paths = await api.pickImportFiles(kind);
      await (kind === "files" ? take(paths) : takeLicences(paths));
    } catch (cause) {
      setError(cause);
    }
  }

  async function run() {
    const ready = files.filter((file) => !file.refused && !importRefusal(file, files, licences.length));
    const listed = ready.filter((file) => file.kind === "licence").map(({ source }) => source);
    const total: ImportReport = { imported: [], skipped: [], errors: [], licences: 0 };
    const left = new Set<number>();
    /** One file by itself, so the list keeps exactly those that failed; a refusal of the whole call is one of its errors. */
    const send = async (kind: "image" | "audio" | "font", file: Listed, extra: AssetSource[] = []) => {
      try {
        const part = await api.assetsImport({ kind, sources: [file.source, ...extra] });
        total.imported.push(...part.imported);
        total.skipped.push(...part.skipped);
        total.errors.push(...part.errors);
        total.licences = (total.licences ?? 0) + (part.licences ?? 0);
        if (part.errors.length > 0) left.add(file.id);
      } catch (cause) {
        const known = cause as Partial<AppError> | null;
        if (!known?.code) throw cause;
        total.errors.push(cause as AppError);
        left.add(file.id);
      }
    };
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      for (const file of ready) if (file.kind === "image" || file.kind === "audio") await send(file.kind, file);
      // Each font takes its own licence: the chosen ones, those of the list, or the one found.
      const given = [...licences.map(({ source }) => source), ...listed];
      for (const font of ready.filter((file) => file.kind === "font")) {
        await send("font", font, given.length > 0 ? given : [{ kind: "path", path: font.licence! }]);
      }
      setReport(total);
      const done = new Set(ready.filter(({ id, kind }) => kind !== "licence" && !left.has(id)).map(({ id }) => id));
      const rest = files.filter(({ id }) => !done.has(id));
      // Used licences leave with the last font; one that had no font stays, with its reason.
      setFiles(needsLicence(rest) ? rest : rest.filter((file) => file.kind !== "licence" || !ready.includes(file)));
      if (!needsLicence(rest)) setLicences([]);
      await onImported(total.imported);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  const count = importCount(files, licences.length);
  const found = [...new Set(files.flatMap((file) => (file.kind === "font" && file.licence ? [baseOf(file.licence)] : [])))];
  const inList = files.filter((file) => file.kind === "licence" && !importRefusal(file, files, 0)).map(({ name }) => name);
  const given = [...licences.map(({ name }) => name), ...inList];
  return (
    <div className="modal v2-import-modal" role="dialog" aria-label={t("assets.importTitle")}>
      <div className="panel form v2-import-panel">
        <h2>{t("assets.importTitle")}</h2>
        <label>
          {t("assets.files")}
          {browser ? (
            <input type="file" multiple onChange={(event) => { const chosen = Array.from(event.target.files ?? []); event.target.value = ""; void take(chosen); }} />
          ) : (
            <button type="button" onClick={() => void pick("files")}>{t("assets.chooseFiles")}</button>
          )}
        </label>
        {files.length === 0 ? !report && <p className="muted v2-import-hint">{t("assets.importHint")}</p> : (
          <ul className="v2-import-files" aria-label={t("assets.importList")}>
            {files.map((file) => {
              const refusal = importRefusal(file, files, licences.length);
              const why = file.refused ?? (refusal && t(`assets.why.${refusal}`));
              return (
                <li key={file.id} className={why ? "refused" : ""} data-testid="import-file">
                  <span className="v2-import-name" title={file.name}>{file.name}</span>
                  <select aria-label={t("assets.kindOf", { name: file.name })} value={file.kind ?? ""} disabled={busy} onChange={(event) => void setKind(file.id, event.target.value as ImportKind)}>
                    {!file.kind && <option value="" disabled>{t("assets.kind.unknown")}</option>}
                    {IMPORT_KINDS.map((kind) => <option key={kind} value={kind}>{t(`assets.kind.${kind}`)}</option>)}
                  </select>
                  {why && <small>{why}</small>}
                </li>
              );
            })}
          </ul>
        )}
        {needsLicence(files) && (
          <label data-testid="import-licence">
            {t("assets.licenceFiles")}
            <span className="row">
              {browser ? (
                <input type="file" multiple accept=".txt,.md,text/plain,text/markdown" onChange={(event) => { const chosen = Array.from(event.target.files ?? []); event.target.value = ""; void takeLicences(chosen); }} />
              ) : (
                <button type="button" onClick={() => void pick("licence")}>{t("assets.chooseFiles")}</button>
              )}
              {/* The browser's own field says itself that nothing is chosen. */}
              <span className="v2-import-given">
                {given.length > 0 ? given.join(", ") : found.length > 0 ? `${found.join(", ")} (${t("addFont.found")})` : browser ? "" : t("assets.noFilesChosen")}
              </span>
            </span>
            {licenceError && <small role="alert" className="error-text">{licenceError}</small>}
          </label>
        )}
        <ErrorNotice error={error} />
        {report && (
          <div className="notice" role="status">
            <span>
              {/* A licence the editor wrote beside its font is counted by itself. */}
              <span data-testid="import-summary">{tp("assets.addedFiles", report.imported.filter((path) => fileKind({ name: path }) !== "licence").length)}</span>
              {report.licences ? `; ${t("assets.licences", { count: report.licences })}` : ""}
            </span>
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
            {report.errors.length > 0 && <DetailsFold details={{ code: "asset.import", raw: report.errors.map((item) => { const p = presentError(item, getLocale()); return `${p.details.code}${p.details.path ? ` path: ${p.details.path}` : ""}${p.details.raw ? ` raw: ${p.details.raw}` : ""}`; }).join("\n") }} />}
            {report.skipped.length > 0 && <ul>{report.skipped.map((item) => <li key={item}>{item.split("/").pop()}</li>)}</ul>}
          </div>
        )}
        <div className="row">
          <button type="button" className="primary" data-testid="import-run" disabled={busy || count === 0} onClick={() => void run()}>
            {count > 0 ? t("assets.importCount", { count }) : t("assets.importButton")}
          </button>
          <button type="button" onClick={onClose}>{t("common.close")}</button>
        </div>
      </div>
    </div>
  );
}
