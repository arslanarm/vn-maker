// "Author and licence" in the Library's asset panel (format v10, #itrtuxc5).
import { useEffect, useRef } from "react";
import type { AssetEntry } from "../api/types";
import type { Licence } from "../gen/Licence";
import type { Issue } from "../gen/Issue";
import { getLocale, t } from "../i18n";
import { presentIssue } from "../problems/present";
import {
  creditFields,
  creditFor,
  licencesFor,
  setAssetCredit,
  themeFontLicence,
  themeFontLicenceField,
  trimAssetCredit,
} from "../project/assetCredits";
import { licenceBesideFont } from "../project/fontLicence";
import { navigateToTarget } from "../state/navigate";
import { useEditor } from "../store";

const NO_ISSUES: Issue[] = [];
const NO_ASSETS: AssetEntry[] = [];

type TextField = "author" | "source" | "licence_text";

/** Edits the store's project as it is at the key (never a render's copy). */
function edit(path: string, patch: Parameters<typeof setAssetCredit>[2]) {
  useEditor.getState().mutateProject((project) => setAssetCredit(project, path, patch));
}

export function AssetCreditBlock({ asset, focusIssue }: { asset: AssetEntry; focusIssue?: boolean }) {
  const project = useEditor((state) => state.snapshot?.project ?? null);
  const theme = useEditor((state) => state.snapshot?.theme ?? null);
  const issues = useEditor((state) => state.snapshot?.issues ?? NO_ISSUES);
  const assets = useEditor((state) => state.snapshot?.assets ?? NO_ASSETS);
  const block = useRef<HTMLDivElement | null>(null);
  const locale = getLocale();
  const fieldIssue = (field: TextField) =>
    issues.find((issue) => issue.kind === "missing_credits" && issue.field === `assets.${asset.path}.${field}`) ?? null;
  const authorIssue = fieldIssue("author");
  const termsIssue = fieldIssue("licence_text");

  // From Problems: put the cursor in the field the problem is about.
  useEffect(() => {
    if (!focusIssue) return;
    const field = authorIssue ? "author" : termsIssue ? "licence_text" : null;
    if (field) block.current?.querySelector<HTMLElement>(`[data-credit-field="${field}"]`)?.focus();
  }, [focusIssue, asset.path]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!project) return null;
  const themeLicence = themeFontLicence(theme, asset.path);
  if (themeLicence) {
    const field = themeFontLicenceField(theme, asset.path);
    return (
      <div className="library-credit" data-testid="asset-credit" ref={block}>
        <strong>{t("credits.block")}</strong>
        <p className="muted" data-testid="asset-credit-theme">{t("credits.themeFont", { file: themeLicence.split("/").pop() ?? themeLicence })}</p>
        {field && (
          <button type="button" className="small v2-link-button" data-testid="asset-credit-open-theme" onClick={() => navigateToTarget({ kind: "theme_field", path: field })}>
            {t("credits.openTheme")}
          </button>
        )}
      </div>
    );
  }
  const credit = creditFor(project, asset.path);
  const licence = credit.licence ?? null;
  const added = licence ? null : licenceBesideFont(asset.path, assets.map((item) => item.path));
  if (added) {
    return (
      <div className="library-credit" data-testid="asset-credit" ref={block}>
        <strong>{t("credits.block")}</strong>
        <p className="muted" data-testid="asset-credit-file">{t("credits.fontFile", { file: added.split("/").pop() ?? added })}</p>
      </div>
    );
  }
  const shown = creditFields(licence);
  const text = (field: TextField, label: string, issue: Issue | null, max: number, area = false) => {
    const props = {
      value: credit[field] ?? "",
      "aria-label": label,
      "data-credit-field": field,
      maxLength: max,
      "aria-invalid": issue ? true : undefined,
      onFocus: () => useEditor.getState().endHistoryGroup(),
      // Edges are trimmed when the field is left, not while typing.
      onBlur: () => {
        useEditor.getState().mutateProject((project) => trimAssetCredit(project, asset.path));
        useEditor.getState().endHistoryGroup();
      },
      onChange: (event: { target: { value: string } }) => edit(asset.path, { [field]: event.target.value }),
    };
    return (
      <label className="field">
        {label}
        {area ? <textarea rows={3} {...props} /> : <input {...props} />}
        {issue && (
          <span className="field-issue warning" role="status" data-testid={`asset-credit-issue-${field}`}>
            {presentIssue(issue, locale).message}
          </span>
        )}
      </label>
    );
  };
  return (
    <div className="library-credit" data-testid="asset-credit" ref={block}>
      <strong>{t("credits.block")}</strong>
      <label className="field">
        {t("credits.licence")}
        <select
          value={licence ?? ""}
          data-credit-field="licence"
          aria-label={t("credits.licence")}
          onChange={(event) => edit(asset.path, { licence: (event.target.value || null) as Licence | null })}
        >
          <option value="">{t("credits.notSet")}</option>
          {licencesFor(asset.path).map((item) => (
            <option key={item} value={item}>{t(`credits.licence.${item}` as Parameters<typeof t>[0])}</option>
          ))}
        </select>
        {licence && <span className="library-credit-hint" data-testid="asset-credit-hint">{t(`credits.hint.${licence}` as Parameters<typeof t>[0])}</span>}
      </label>
      {shown.author && text("author", t("credits.author"), authorIssue, 200)}
      {shown.source && text("source", t("credits.source"), null, 500)}
      {shown.licenceText && text("licence_text", t("credits.licenceText"), termsIssue, 1000, true)}
    </div>
  );
}
