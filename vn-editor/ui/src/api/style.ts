import { errorMessage } from "../errors";
import { getLocale } from "../i18n";
import { presentError } from "../problems/present";

/// Host read cap for style files (the core parser additionally enforces the
/// 256 KiB `.vnstyle.json` format cap).
export const MAX_STYLE_IMPORT_BYTES = 1024 * 1024;

export interface LocalizedStyleError {
  code: string;
  message: string;
  raw?: string;
  /** The chosen style file's name, for the Details fold. */
  path?: string;
}

function issuesOf(error: unknown): Record<string, unknown>[] {
  if (Array.isArray(error)) {
    return error.filter(
      (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
    );
  }
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    if (Array.isArray(record.issues)) return issuesOf(record.issues);
    if (Array.isArray(record.errors)) return issuesOf(record.errors);
  }
  return [];
}

export function styleMissingAssets(error: unknown): string[] {
  const assets = new Set<string>();
  for (const issue of issuesOf(error)) {
    const kind = typeof issue.kind === "string" ? issue.kind : "";
    if (
      kind !== "theme_missing_asset" &&
      kind !== "theme_invalid_asset_path" &&
      kind !== "theme_missing_font_license" &&
      kind !== "missing_asset" &&
      kind !== "invalid_asset_path"
    ) {
      continue;
    }
    const params = (issue.params ?? {}) as Record<string, unknown>;
    const asset =
      (typeof params.asset === "string" && params.asset) ||
      (typeof params.value === "string" && params.value) ||
      (typeof issue.field === "string" && issue.field) ||
      "";
    if (asset) assets.add(asset);
  }
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    if (typeof record.asset === "string" && record.asset) assets.add(record.asset);
  }
  return [...assets];
}

function textOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    if (typeof record.message === "string") return record.message;
    if (typeof record.error === "string") return record.error;
  }
  return "";
}

export function styleErrorRaw(error: unknown): string {
  if (typeof error === "object" && error !== null && !Array.isArray(error)) {
    const record = error as Record<string, unknown>;
    if (typeof record.raw === "string" && record.raw) return record.raw;
    if (typeof record.details === "string" && record.details) return record.details;
  }
  return textOf(error);
}

export function styleErrorCode(error: unknown): string {
  const raw = textOf(error);
  if (/newer than this editor supports|made in a newer VN-Maker/i.test(raw)) {
    return "style.newer_version";
  }
  if (typeof error === "object" && error !== null && !Array.isArray(error)) {
    const code = (error as Record<string, unknown>).code;
    if (
      code === "style.cancelled" ||
      code === "style.too_large" ||
      code === "style.parse" ||
      code === "style.forbidden_key" ||
      code === "style.missing_asset" ||
      code === "style.exists" ||
      code === "style.io" ||
      code === "style.newer_version"
    ) {
      return code;
    }
    if (code === "cancelled" || code === "too_large" || code === "parse" || code === "forbidden_key" || code === "missing_asset" || code === "exists") {
      return `style.${code}`;
    }
  }
  if (styleMissingAssets(error).length > 0) return "style.missing_asset";
  const text = textOf(error);
  if (/larger than \d+ KiB|too large/i.test(text)) return "style.too_large";
  if (/not a look field|not allowed in a style patch/i.test(text)) return "style.forbidden_key";
  if (/missing asset|points at missing|theme_missing_asset/i.test(text)) return "style.missing_asset";
  if (/^cancelled$|cancelled/i.test(text)) return "style.cancelled";
  if (typeof error === "object" && error !== null && !Array.isArray(error)) {
    const code = (error as Record<string, unknown>).code;
    if (typeof code === "string" && code) return code;
  }
  if (/style|vnstyle|unknown field|invalid type|expected/i.test(text)) return "style.parse";
  return "style.unknown";
}

export function styleErrorMessage(error: unknown): string {
  const code = styleErrorCode(error);
  if (
    code === "style.cancelled" ||
    code === "style.too_large" ||
    code === "style.forbidden_key" ||
    code === "style.missing_asset" ||
    code === "style.exists" ||
    code === "style.parse" ||
    code === "style.io" ||
    code === "style.newer_version"
  ) {
    return presentError({ code }, getLocale()).message;
  }
  return errorMessage(error);
}

/** The style file name a host/mock error carries (`path` or `params.file`). */
export function styleErrorPath(error: unknown): string {
  if (typeof error !== "object" || error === null || Array.isArray(error)) return "";
  const record = error as Record<string, unknown>;
  if (typeof record.path === "string" && record.path) return record.path;
  const params = record.params;
  if (params && typeof params === "object" && typeof (params as Record<string, unknown>).file === "string") {
    return (params as Record<string, string>).file;
  }
  return "";
}

const RAW_STYLE_CODES = new Set(["style.newer_version", "style.parse"]);

/**
 * Localized main message + the technical text for the Details fold. For
 * `style.newer_version` and `style.parse` the raw backend/parser error and the
 * file name are kept, so a bug report has more than the plain sentence.
 */
export function localizeStyleError(error: unknown): LocalizedStyleError {
  const code = styleErrorCode(error);
  const raw = styleErrorRaw(error);
  const message = styleErrorMessage(error);
  const path = styleErrorPath(error);
  const keepRaw = RAW_STYLE_CODES.has(code) && raw && raw !== message;
  return {
    code,
    message,
    ...(keepRaw ? { raw } : {}),
    ...(path ? { path } : {}),
  };
}

