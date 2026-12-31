import { useEffect, useRef, useState, type RefObject } from "react";
import { closeAddFont, useAddFont, type AddFontRequest } from "../addFont";
import type { AssetSource } from "../api/types";
import { fileKind } from "../assets/fileKind";
import { roleReach } from "../project/fontLicence";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { presentError, type AppError } from "../problems/present";
import { useEditor } from "../store";
import { setRoleFont } from "../v2/roleFont";
import { useModalWindow } from "./modalWindow";

interface Picked {
  name: string;
  source: AssetSource;
}

type PickedLicence = Picked & { found: boolean };
type Failure = { field: "font" | "licence"; text: string };

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const isText = (name: string) => /\.(?:txt|md)$/i.test(name);

async function fromBrowser(file: File): Promise<Picked> {
  return { name: file.name, source: { kind: "bytes", name: file.name, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) } };
}

/** A font and its licence, chosen together and added in one Undo step. */
export function AddFontDialog() {
  useI18n();
  const request = useAddFont((state) => state.request);
  const path = useEditor((state) => state.path);
  const panel = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useModalWindow({ open: request, panel, first: cancel, cancel: closeAddFont });

  // The font is for this project: the window goes away with it.
  useEffect(() => () => closeAddFont(), [path]);

  if (!request) return null;
  return (
    <div className="modal add-font-modal" role="presentation">
      <div ref={panel} className="panel confirm-dialog add-font" role="dialog" aria-modal="true" aria-labelledby="add-font-title" data-testid="add-font">
        <AddFontForm key={`${request.role} ${request.font ?? ""}`} request={request} cancel={cancel} />
      </div>
    </div>
  );
}

function AddFontForm({ request, cancel }: { request: AddFontRequest; cancel: RefObject<HTMLButtonElement> }) {
  const { locale } = useI18n();
  const theme = useEditor((state) => state.snapshot?.theme);
  const browser = useEditor((state) => state.infoMock);
  const [font, setFont] = useState<Picked | null>(
    request.font ? { name: fileName(request.font), source: { kind: "asset", path: request.font } } : null,
  );
  const [licence, setLicence] = useState<PickedLicence | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const busy = useRef(false);
  const fontInput = useRef<HTMLInputElement>(null);
  const licenceInput = useRef<HTMLInputElement>(null);

  /** One thing at a time; a failure is told at the field it is about. */
  async function run(field: Failure["field"], work: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try {
      await work();
    } catch (error) {
      const known = error as Partial<AppError> | null;
      const about = known?.code?.startsWith("asset.import.licence_") ? "licence" : field;
      setFailure({ field: about, text: known?.code ? presentError(error as AppError, locale).message : String(error) });
    } finally {
      busy.current = false;
    }
  }

  async function takeFont(next: Picked, beside: Picked | null) {
    setFailure(null);
    setFont(null);
    // A licence found next to another font is not this font's.
    if (licence?.found) setLicence(null);
    const checked = await useEditor.getState().api.fontCheck(next.source);
    setFont({ ...next, name: checked.name });
    const found = checked.licence ? { name: fileName(checked.licence), source: { kind: "path" as const, path: checked.licence } } : beside;
    if (found) setLicence((now) => (now && !now.found ? now : { ...found, found: true }));
  }

  function takeLicence(next: Picked) {
    if (fileKind({ name: next.name }) === "font") {
      setFailure({ field: "licence", text: t("assets.why.font_as_licence") });
      return;
    }
    setFailure((now) => (now?.field === "licence" ? null : now));
    setLicence({ ...next, found: false });
  }

  function pickFont() {
    if (browser) return fontInput.current?.click();
    void run("font", async () => {
      const [path] = await useEditor.getState().api.pickImportFiles("one_font");
      if (path) await takeFont({ name: fileName(path), source: { kind: "path", path } }, null);
    });
  }

  function pickLicence() {
    if (browser) return licenceInput.current?.click();
    void run("licence", async () => {
      const [path] = await useEditor.getState().api.pickImportFiles("one_licence");
      if (path) takeLicence({ name: fileName(path), source: { kind: "path", path } });
    });
  }

  function add() {
    if (!font || !licence) return;
    void run("font", async () => {
      const { api, path } = useEditor.getState();
      const added = await api.fontAdd({ font: font.source, licence: licence.source });
      if (useEditor.getState().path !== path) return;
      // The files first: the preview must find them when the theme names them.
      await useEditor.getState().refreshAssets();
      if (useEditor.getState().path !== path) return;
      setRoleFont(request.role, { path: added.font, license: added.licence });
      closeAddFont();
    });
  }

  const missing = !font ? t("addFont.needFont") : !licence ? t("addFont.needLicence") : null;
  const failed = (field: Failure["field"]) =>
    failure?.field === field && <p className="add-font-error" role="alert" data-testid={`add-font-${field}-error`}>{failure.text}</p>;
  return (
    <>
      <h3 id="add-font-title">{request.font ? t("addFont.licenceTitle") : t("addFont.title")}</h3>
      <p data-testid="add-font-for">{t(`addFont.for.${roleReach(theme, request.role)}`)}</p>
      <div className="add-font-field">
        <span>{t("addFont.font")}</span>
        <b data-testid="add-font-file">{font?.name ?? "—"}</b>
        {!request.font && <button type="button" data-testid="add-font-pick" aria-label={`${t("addFont.font")}: ${t("common.choose")}`} onClick={pickFont}>{t("common.choose")}</button>}
        {failed("font")}
      </div>
      <div className="add-font-field">
        <span>{t("addFont.licence")}</span>
        <b data-testid="add-font-licence">
          {licence?.name ?? "—"}{" "}
          {licence?.found && <small>{t("addFont.found")}</small>}
        </b>
        <button type="button" data-testid="add-font-pick-licence" aria-label={`${t("addFont.licence")}: ${t("common.choose")}`} onClick={pickLicence}>{t("common.choose")}</button>
        {failed("licence")}
      </div>
      <div className="confirm-actions">
        <button type="button" className="primary" data-testid="add-font-accept" disabled={Boolean(missing)} aria-describedby={missing ? "add-font-missing" : undefined} onClick={add}>
          {t("common.add")}
        </button>
        <button ref={cancel} type="button" data-testid="add-font-cancel" onClick={closeAddFont}>{t("common.cancel")}</button>
      </div>
      {missing && <p id="add-font-missing" className="add-font-missing" data-testid="add-font-missing">{missing}</p>}
      {browser && (
        <>
          {/* The page cannot look into a folder: the font and its licence can be picked together. */}
          <input ref={fontInput} type="file" hidden multiple accept=".ttf,.otf,.txt,.md" data-testid="add-font-input"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              const main = files.find((file) => !isText(file.name)) ?? files[0];
              const text = files.find((file) => file !== main && isText(file.name));
              if (main) void run("font", async () => takeFont(await fromBrowser(main), text ? await fromBrowser(text) : null));
            }} />
          <input ref={licenceInput} type="file" hidden accept=".txt,.md" data-testid="add-font-licence-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void run("licence", async () => takeLicence(await fromBrowser(file)));
            }} />
        </>
      )}
    </>
  );
}
