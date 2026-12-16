import { errorMessage } from "../errors";
import { t } from "../i18n";

/// Host read cap for style files (the core parser additionally enforces the
/// 256 KiB `.vnstyle.json` format cap).
export const MAX_STYLE_IMPORT_BYTES = 1024 * 1024;

export interface LocalizedStyleError {
  code: string;
  message: string;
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

export function styleErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && !Array.isArray(error)) {
    const code = (error as Record<string, unknown>).code;
    if (
      code === "cancelled" ||
      code === "too_large" ||
      code === "parse" ||
      code === "forbidden_key" ||
      code === "missing_asset" ||
      code === "exists"
    ) {
      return code;
    }
  }
  if (styleMissingAssets(error).length > 0) return "missing_asset";
  const text = textOf(error);
  if (/larger than \d+ KiB|too large/i.test(text)) return "too_large";
  if (/not a look field|not allowed in a style patch/i.test(text)) return "forbidden_key";
  if (/missing asset|points at missing|theme_missing_asset/i.test(text)) return "missing_asset";
  if (/^cancelled$|cancelled/i.test(text)) return "cancelled";
  if (typeof error === "object" && error !== null && !Array.isArray(error)) {
    const code = (error as Record<string, unknown>).code;
    if (typeof code === "string" && code) return code;
  }
  if (/style|vnstyle|unknown field|invalid type|expected/i.test(text)) return "parse";
  return "unknown";
}

export function styleErrorMessage(error: unknown): string {
  switch (styleErrorCode(error)) {
    case "cancelled":
      return t("visual.styleCancelled");
    case "too_large":
      return t("visual.styleTooLarge");
    case "forbidden_key":
      return t("visual.styleForbiddenKey");
    case "missing_asset": {
      const assets = styleMissingAssets(error);
      return t("visual.styleMissingAsset", {
        list: assets.length > 0 ? assets.join(", ") : t("common.none"),
      });
    }
    case "exists":
      return t("visual.styleExists");
    case "parse":
      return t("visual.styleInvalid");
    default:
      return errorMessage(error);
  }
}

export function localizeStyleError(error: unknown): LocalizedStyleError {
  return { code: styleErrorCode(error), message: styleErrorMessage(error) };
}

