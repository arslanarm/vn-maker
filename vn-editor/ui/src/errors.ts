import { getLocale, t } from "./i18n";
import { hasErrorMessage, presentError, type AppError, type PresentedError } from "./problems/present";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function plainObject(value: unknown): Record<string, unknown> | null {
  return isRecord(value) && !Array.isArray(value) ? value : null;
}

function structuredAppError(error: unknown): AppError | null {
  const record = plainObject(error);
  if (!record) return null;
  const code = typeof record.code === "string" ? record.code.trim() : "";
  // Only codes in the P2 catalog go through the presenter. Legacy/unknown
  // CommandError codes (export/template/preview P4 paths) keep their own
  // backend message until they get a catalog entry.
  if (!code || !hasErrorMessage(code)) return null;
  const params: Record<string, string> = {};
  const rawParams = plainObject(record.params);
  if (rawParams) {
    for (const [key, value] of Object.entries(rawParams)) {
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        params[key] = String(value);
      }
    }
  }
  const target =
    plainObject(record.target) && typeof (record.target as { kind?: unknown }).kind === "string"
      ? (record.target as unknown as AppError["target"])
      : undefined;
  const app: AppError = {
    code,
    message: typeof record.message === "string" ? record.message : undefined,
    ...(Object.keys(params).length ? { params } : {}),
    ...(target ? { target } : {}),
    ...(typeof record.details === "string" ? { details: record.details } : {}),
    ...(typeof record.raw === "string" ? { raw: record.raw } : {}),
    ...(typeof record.path === "string" ? { path: record.path } : {}),
    ...(typeof record.line === "number" ? { line: record.line } : {}),
    ...(typeof record.column === "number" ? { column: record.column } : {}),
    ...(record.severity === "warning" ? { severity: "warning" as const } : {}),
  };
  return app;
}

/// Structured Tauri `CommandError` / host errors presented in the current locale.
export function errorPresentation(error: unknown): PresentedError | null {
  const app = structuredAppError(error);
  return app ? presentError(app, getLocale()) : null;
}

/// Tauri commands reject with `CommandError { code, message, params, target, details }`,
/// not an Error. Structured codes render through the shared presenter; plain
/// strings/Errors (already localized call-site input) stay as-is.
export function errorMessage(error: unknown): string {
  const presented = errorPresentation(error);
  if (presented) return presented.message;
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  const record = plainObject(error);
  if (record) {
    if (typeof record.message === "string" && record.message.trim() !== "") {
      return record.message;
    }
    if (typeof record.error === "string" && record.error.trim() !== "") {
      return record.error;
    }
    // Unknown command errors stay out of the artist's way: log the full
    // object for diagnostics and show a plain translated message.
    console.error(error);
    const code = typeof record.code === "string" && record.code.trim() !== ""
      ? record.code.trim()
      : null;
    return code
      ? t("error.unknownCode", { code })
      : t("error.unknown");
  }
  if (error === null) return "null";
  if (typeof error === "object") {
    console.error(error);
    return t("error.unknown");
  }
  return String(error);
}

export type PreviewErrorSource = "project" | "theme" | "screens";

export interface PreviewErrorInfo {
  /// Plain, translated sentence for the artist (never JSON or "[object Object]").
  message: string;
  /// Original backend/player text for the details fold only.
  raw?: string;
  /// Validation failures point at the Problems tab instead of dumping details.
  openProblems: boolean;
  source: PreviewErrorSource | null;
}

interface CollectedError {
  text: string;
  issues: Record<string, unknown>[];
  codes: string[];
}

function issueList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item) => isRecord(item) && typeof item.message === "string" && item.message.trim() !== "",
  ) as Record<string, unknown>[];
}

function tryJson(value: string): unknown {
  const trimmed = value.trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

function collect(value: unknown, out: CollectedError, depth: number): void {
  if (depth > 4 || value === null || value === undefined) return;
  if (value instanceof Error) {
    if (value.message.trim() !== "") out.text = value.message.trim();
    const record = value as unknown as Record<string, unknown>;
    out.issues.push(...issueList(record.issues), ...issueList(record.errors));
    if (isRecord(record.cause)) collect(record.cause, out, depth + 1);
    return;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return;
    const parsed = tryJson(trimmed);
    if (parsed !== null) {
      collect(parsed, out, depth + 1);
      return;
    }
    if (!out.text) out.text = trimmed;
    return;
  }
  if (Array.isArray(value)) {
    const issues = issueList(value);
    if (issues.length > 0) {
      out.issues.push(...issues);
      return;
    }
    if (value.every((item) => typeof item === "string")) {
      if (!out.text) out.text = value.join(" ").trim();
      return;
    }
    for (const item of value) collect(item, out, depth + 1);
    return;
  }
  const record = plainObject(value);
  if (!record) {
    if (!out.text) out.text = String(value);
    return;
  }
  if (typeof record.code === "string" && record.code.trim() !== "") out.codes.push(record.code);
  out.issues.push(
    ...issueList(record.issues),
    ...issueList(record.errors),
    ...issueList(record.problems),
  );
  const details = plainObject(record.details);
  if (details) {
    out.issues.push(...issueList(details.issues), ...issueList(details.errors));
  }
  if (typeof record.message === "string" && record.message.trim() !== "") {
    const trimmed = record.message.trim();
    const parsed = tryJson(trimmed);
    if (parsed !== null) collect(parsed, out, depth + 1);
    else if (!out.text) out.text = trimmed;
  }
  if (typeof record.error === "string" && record.error.trim() !== "") {
    const trimmed = record.error.trim();
    const parsed = tryJson(trimmed);
    if (parsed !== null) collect(parsed, out, depth + 1);
    else if (!out.text) out.text = trimmed;
  } else if (record.error !== undefined) {
    collect(record.error, out, depth + 1);
  }
  if (record.cause !== undefined) collect(record.cause, out, depth + 1);
}

// Only host/preview validation shapes. A bare `theme.json: ...` can also be a
// project open/save error, so it must keep its original message.
const VALIDATION_MESSAGE = /blocking problem\(s\)/i;

function sourceFromIssues(issues: Record<string, unknown>[]): PreviewErrorSource | null {
  let theme = false;
  let screens = false;
  for (const issue of issues) {
    const kind = typeof issue.kind === "string" ? issue.kind : "";
    if (kind.startsWith("theme_") || kind.startsWith("theme.")) theme = true;
    if (kind.startsWith("screens_") || kind.startsWith("screens.")) screens = true;
  }
  if (theme && !screens) return "theme";
  if (screens && !theme) return "screens";
  if (theme && screens) return "project";
  return null;
}

function sourceFromText(text: string): PreviewErrorSource {
  if (/\btheme\b|theme\.json|theme format/i.test(text)) return "theme";
  if (/\bscreens\b|screens\.json/i.test(text)) return "screens";
  return "project";
}

/// Shared formatter for `preview_start` / `preview_still` failures and the
/// preview bridge. Host errors can be strings, `CommandError` objects, nested
/// `{ error }` wrappers or structured validator issues. Validation failures
/// become a short translated sentence plus the Problems action; raw JSON is
/// never shown to the artist.
export function previewErrorInfo(error: unknown): PreviewErrorInfo {
  const collected: CollectedError = { text: "", issues: [], codes: [] };
  collect(error, collected, 0);
  const hasIssues = collected.issues.length > 0;
  const looksValidation =
    hasIssues ||
    collected.codes.includes("validation") ||
    VALIDATION_MESSAGE.test(collected.text);
  const validation =
    looksValidation && !/invalid preview generation/i.test(collected.text);
  if (validation) {
    const source =
      sourceFromIssues(collected.issues) ??
      sourceFromText(collected.text);
    return {
      message: t(`preview.validation.${source}` as Parameters<typeof t>[0]),
      raw: collected.text || collected.codes.join(", "),
      openProblems: true,
      source,
    };
  }
  const text = collected.text;
  if (!text || text === "[object Object]") {
    return { message: t("error.unknown"), raw: text, openProblems: false, source: null };
  }
  return { message: text, raw: text, openProblems: false, source: null };
}
