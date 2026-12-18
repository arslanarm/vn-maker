import type { Issue } from "../gen/Issue";

/**
 * Does an issue at `issueField` belong to the form field at `field`?
 * `exact` is for list/section summaries (`help[0].rows`): they own only the
 * issue on the list itself, because each item renders its own issues.
 */
export function matchesIssueField(issueField: string, field: string, exact = false): boolean {
  if (issueField === field) return true;
  if (exact) return false;
  return issueField.startsWith(`${field}.`) || issueField.startsWith(`${field}[`);
}

/** Screens issues rendered inline for one Screens content field. */
export function screensIssuesForField(issues: Issue[], field: string, exact = false): Issue[] {
  return issues.filter((issue) => issue.kind.startsWith("screens_") && matchesIssueField(issue.field, field, exact));
}

/**
 * Issues for one settings row (v2 Design inspector / All settings): every
 * issue of the row's file at one of the row's concrete paths or below it,
 * each once and in the snapshot order.
 */
export function rowIssues(issues: Issue[], paths: string[], file: "theme" | "screens"): Issue[] {
  const prefix = file === "screens" ? "screens_" : "theme_";
  const wanted = paths.filter(Boolean);
  if (wanted.length === 0) return [];
  return issues.filter(
    (issue) => issue.kind.startsWith(prefix) && wanted.some((path) => matchesIssueField(issue.field, path)),
  );
}

/** How a settings row shows its numbers (`Setting.show`) and its unit text. */
export interface RowNumberShape {
  show?: "percent" | "see_through" | "seconds" | string;
  unit?: string;
}

function shownNumber(show: RowNumberShape["show"], stored: number): number {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  if (show === "percent") return round(stored * 100);
  if (show === "see_through") return round((1 - stored) * 100);
  if (show === "seconds") return round(stored / 1000);
  return stored;
}

function numberText(value: number): string {
  return String(value).replace(/^-/, "−");
}

const ROW_EMPTY_TEXT = {
  en: "This field is empty. Fill it in or remove the line.",
  ru: "Поле пустое. Заполните его или уберите строку.",
};

/**
 * The issue as a settings row shows it (designer §13.2 p. 8): a range in the
 * control's own units (`see_through` 0–1 → 0–100 %, inverted). Problems and
 * the Details fold keep the stored values; only the row's text changes.
 */
export function rowIssueForDisplay(issue: Issue, shape: RowNumberShape | null): Issue {
  const params = issue.params ?? {};
  if (issue.kind !== "theme_value" || !shape) return issue;
  if (issue.reason !== "range" && issue.reason !== "min") return issue;
  const unit = shape.unit ? `\u00a0${shape.unit}` : "";
  const read = (key: string) => (params[key] !== undefined && params[key] !== "" ? Number(params[key]) : NaN);
  const min = read("min");
  const max = read("max");
  const value = read("value");
  const next: Record<string, string> = { ...params };
  if (Number.isFinite(min) && Number.isFinite(max)) {
    const a = shownNumber(shape.show, min);
    const b = shownNumber(shape.show, max);
    next.min = numberText(Math.min(a, b));
    next.max = `${numberText(Math.max(a, b))}${unit}`;
  } else if (Number.isFinite(min)) {
    next.min = `${numberText(shownNumber(shape.show, min))}${unit}`;
  }
  if (Number.isFinite(value)) next.value = `${numberText(shownNumber(shape.show, value))}${unit}`;
  return { ...issue, params: next };
}

/** Main text of an issue at its settings row (the fold keeps `presentIssue` details). */
export function rowIssueMessage(
  issue: Issue,
  shape: RowNumberShape | null,
  locale: "en" | "ru",
  present: (issue: Issue, locale: "en" | "ru") => { message: string },
): string {
  if (issue.kind === "screens_invalid" && issue.reason === "empty_text") return ROW_EMPTY_TEXT[locale];
  return present(rowIssueForDisplay(issue, shape), locale).message;
}
