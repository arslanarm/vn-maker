import init, { merge_style, style_patch } from "../wasm/vn_core_wasm.js";
import type { StylePreset, Theme } from "../api/types";
import type { Issue } from "../gen/Issue";
import { styleMissingAssets } from "../api/style";
import { hasMessageKey, t } from "../i18n";
import { issueText } from "../problems/translate";

export const STYLE_LICENSES = [
  "CC0-1.0",
  "CC-BY-4.0",
  "CC-BY-SA-4.0",
  "MIT",
  "Apache-2.0",
  "personal",
] as const;

export interface StyleMetadata {
  name: string;
  description: string;
  author: string;
  license: string;
}

export interface MergedStylePreview {
  theme: Theme;
  issues: Issue[];
}

let wasmReady: Promise<unknown> | null = null;

async function ensureStyleWasm(): Promise<void> {
  if (!wasmReady) wasmReady = init();
  await wasmReady;
}

function parseWasmObject(raw: string, action: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error(`${action} returned invalid JSON`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${action} returned an unexpected result`);
  }
  const record = value as Record<string, unknown>;
  if (typeof record.error === "string") throw new Error(record.error);
  return record;
}

/// Merge a style preset over the current editing theme with the core rules
/// (leaf-wise objects, arrays replaced, look keys only) and validate against
/// the project's asset paths. Nothing is committed.
export async function mergeStylePreset(
  preset: StylePreset,
  baseTheme: Theme,
  assets: string[],
): Promise<MergedStylePreview> {
  await ensureStyleWasm();
  const raw = merge_style(JSON.stringify(preset), JSON.stringify(baseTheme ?? null), assets);
  const result = parseWasmObject(raw, "style merge");
  if (typeof result.theme !== "object" || result.theme === null) {
    throw new Error("style merge did not return a theme");
  }
  return {
    theme: result.theme as Theme,
    issues: Array.isArray(result.issues) ? (result.issues as Issue[]) : [],
  };
}

/// Build a canonical-style preset from the current theme's non-default look
/// delta. `style_patch` omits content words, structural lists and version.
export async function buildStylePresetFromTheme(
  theme: Theme,
  meta: StyleMetadata,
): Promise<StylePreset> {
  await ensureStyleWasm();
  const patch = parseWasmObject(style_patch(JSON.stringify(theme)), "style patch");
  const name = meta.name.trim();
  const description = meta.description.trim();
  const author = meta.author.trim();
  return {
    style_version: 1,
    id: styleIdFromName(name),
    name,
    ...(description ? { description } : {}),
    ...(author ? { author } : {}),
    license: meta.license,
    theme: patch,
  };
}

export function styleIdFromName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return slug || "my_style";
}

/// True when the style patch carries any optional placement field (the narrow
/// `placement_version: 1` export gate).
export function styleHasPlacement(preset: StylePreset): boolean {
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(visit);
    if (typeof value !== "object" || value === null) return false;
    return Object.entries(value as Record<string, unknown>).some(([key, child]) => {
      if ((key === "positioning" || key.endsWith("_positioning")) && child !== null && child !== undefined) {
        return true;
      }
      return visit(child);
    });
  };
  return visit(preset.theme);
}

export function styleMissingAssetsFromIssues(issues: Issue[]): string[] {
  return styleMissingAssets({ issues });
}

export function styleIssueMessages(issues: Issue[]): string[] {
  return issues.map((issue) => issueText(issue));
}

export function styleHasBlockingIssues(issues: Issue[]): boolean {
  return (
    styleMissingAssetsFromIssues(issues).length > 0 ||
    issues.some((issue) => issue.severity === "error")
  );
}

export function presetDisplayName(preset: StylePreset): string {
  const key = `visual.preset.${preset.id}`;
  return hasMessageKey(key) ? t(key as Parameters<typeof t>[0]) : preset.name;
}

export function presetDisplayDescription(preset: StylePreset): string {
  const key = `visual.preset.${preset.id}.desc`;
  if (hasMessageKey(key)) return t(key as Parameters<typeof t>[0]);
  return preset.description ?? "";
}
