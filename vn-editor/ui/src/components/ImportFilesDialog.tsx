import { useEffect, useRef, useState } from "react";
import type { AppError } from "../problems/present";
import type { AssetSource, ImportReport } from "../api/types";
import { fileKind } from "../assets/fileKind";
import { guessImportKind, IMPORT_KINDS, importCount, importRefusal, fontsOf, licencesOf, type ImportFile, type ImportKind } from "../assets/importPlan";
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

/** "Added 3 files and 1 licence." A licence the editor wrote beside its font is no file of its own here. */
function added(report: ImportReport & { used: number }): string {
  const files = tp("assets.fileCount", report.imported.filter((path) => fileKind({ name: path }) !== "licence").length);
  return report.used > 0 ? t("assets.addedBoth", { files, licences: tp("assets.licenceCount", report.used) }) : t("assets.added", { files });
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
  const [licenceError, setLicenceError] = useState<string | null>(null);
  const [report, setReport] = useState<(ImportReport & { used: number }) | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const nextId = useRef(0);

  /** A font is looked into at once: whether it can be read, and what licence lies next to it. */
  async function checked(item: Listed): Promise<Listed> {
    if (item.kind !== "font" || (importRefusal(item, [item]) ?? "font_needs_licence") !== "font_needs_licence") return item;
    try {
      const { licence } = await api.fontCheck(item.source);
      return { ...item, licence, refused: null };
    } catch (cause) {
      return { ...item, refused: presentError(cause as AppError, getLocale()).message };
    }
  }

  async function listed(chosen: Array<File | string>): Promise<Listed[]> {
    return Promise.all(chosen.map(async (file) => {
      const { name, source } = await sourceOf(file);
      nextId.current += 1;
      return checked({ id: nextId.current, name, source, path: typeof file === "string" ? file : undefined, kind: guessImportKind(name) });
    }));
  }

  async function take(chosen: Array<File | string>) {
    if (chosen.length === 0) return;
    setError(null);
    setReport(null);
    setLicenceError(null);
    try {
      setFiles(await listed(chosen));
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
    const names = chosen.map((file) => (typeof file === "string" ? baseOf(file) : file.name));
    if (names.some((name) => fileKind({ name }) === "font")) {
      setLicenceError(t("assets.why.font_as_licence"));
      return;
    }
    setLicenceError(null);
    const taken = (await listed(chosen)).map((file): Listed => ({ ...file, kind: "licence" }));
    // From here on it is one of the files, with its font named beside it.
    setFiles((now) => [...now, ...taken]);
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
    const ready = files.filter((file) => !file.refused && !importRefusal(file, files));
    const total: ImportReport = { imported: [], skipped: [], errors: [] };
    const used = new Set<string | number>();
    const left = new Set<number>();
    /** One file by itself, so the list keeps exactly those that failed; a refusal of the whole call is one of its errors. */
    const send = async (kind: "image" | "audio" | "font", file: Listed, extra: AssetSource[] = []) => {
      try {
        const part = await api.assetsImport({ kind, sources: [file.source, ...extra] });
        total.imported.push(...part.imported);
        total.skipped.push(...part.skipped);
        total.errors.push(...part.errors);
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
      for (const font of ready.filter((file) => file.kind === "font")) {
        const { listed: own, found } = licencesOf(font, files);
        await send("font", font, [...own.map(({ source }) => source), ...(found ? [{ kind: "path" as const, path: found }] : [])]);
        if (!left.has(font.id)) [...own.map(({ id }) => id), ...(found ? [found] : [])].forEach((licence) => used.add(licence));
      }
      setReport({ ...total, used: used.size });
      const rest = files.filter((file) => file.kind === "licence" || left.has(file.id) || !ready.includes(file));
      // Used licences leave with the last font; one that had no font stays, with its reason.
      setFiles(rest.filter((file) => file.kind !== "licence" || !used.has(file.id) || fontsOf(file, rest).length > 0));
      await onImported(total.imported);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  const count = importCount(files);
  const needsLicence = files.some((file) => importRefusal(file, files) === "font_needs_licence");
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
              const refusal = importRefusal(file, files);
              const found = refusal ? null : licencesOf(file, files).found;
              const fonts = refusal ? [] : fontsOf(file, files).map(({ name }) => name);
              const why = file.refused ?? (refusal && t(`assets.why.${refusal}`));
              return (
                <li key={file.id} className={why ? "refused" : ""} data-testid="import-file">
                  <span className="v2-import-name" title={file.name}>{file.name}</span>
                  <select aria-label={t("assets.kindOf", { name: file.name })} value={file.kind ?? ""} disabled={busy} onChange={(event) => void setKind(file.id, event.target.value as ImportKind)}>
                    {!file.kind && <option value="" disabled>{t("assets.kind.unknown")}</option>}
                    {IMPORT_KINDS.map((kind) => <option key={kind} value={kind}>{kind === "licence" && fonts.length > 0 ? t("assets.licenceFor", { names: fonts.join(", ") }) : t(`assets.kind.${kind}`)}</option>)}
                  </select>
                  {why && <small>{why}</small>}
                  {found && !why && <small>{t("addFont.licence")}: {baseOf(found)} ({t("addFont.found")})</small>}
                </li>
              );
            })}
          </ul>
        )}
        {needsLicence && (
          <label data-testid="import-licence">
            {t("assets.licenceFiles")}
            <span className="row">
              {browser ? (
                <input type="file" multiple accept=".txt,.md,text/plain,text/markdown" onChange={(event) => { const chosen = Array.from(event.target.files ?? []); event.target.value = ""; void takeLicences(chosen); }} />
              ) : (
                <button type="button" onClick={() => void pick("licence")}>{t("assets.chooseFiles")}</button>
              )}
            </span>
            {licenceError && <small role="alert" className="error-text">{licenceError}</small>}
          </label>
        )}
        <ErrorNotice error={error} />
        {report && (
          <div className="notice" role="status">
            <span data-testid="import-summary">{added(report)}</span>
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
