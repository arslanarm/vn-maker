// Per-asset author, source and licence (format v10, `spec/asset-credits`):
// pure helpers behind the Library's "Author and licence" block, the card
// badges, the "No licence" chip and "All the rest is my work…" (#itrtuxc5).
import type { AssetEntry, Theme } from "../api/types";
import type { AssetCredit } from "../gen/AssetCredit";
import type { Licence } from "../gen/Licence";
import type { Project } from "../gen/Project";
import { licenceBesideFont } from "./fontLicence";

/** In the order the select and the generated credits file list them. */
export const LICENCES: readonly Licence[] = ["cc0", "cc_by", "cc_by_sa", "ofl", "own", "other"];

/** OFL is offered only for fonts. */
export function licencesFor(path: string): Licence[] {
  return LICENCES.filter((licence) => licence !== "ofl" || path.startsWith("assets/fonts/"));
}

export function needsAuthor(licence: Licence | null | undefined): boolean {
  return licence === "cc_by" || licence === "cc_by_sa";
}

/** Which fields the block shows: only "Licence" until one is picked; author
 * and source once picked (not for own work); terms only for "Other". */
export function creditFields(licence: Licence | null | undefined): { author: boolean; source: boolean; licenceText: boolean } {
  const picked = Boolean(licence) && licence !== "own";
  return { author: picked, source: picked, licenceText: licence === "other" };
}

export function creditFor(project: Project, path: string): AssetCredit {
  return project.meta.assets?.[path] ?? {};
}

function blank(value: string | null | undefined): boolean {
  return !value || value.trim() === "";
}

export function creditIsEmpty(credit: AssetCredit): boolean {
  return !credit.licence && blank(credit.author) && blank(credit.source) && blank(credit.licence_text);
}

/** An entry with only its edges trimmed (author, source, terms): what the
 * field keeps once the artist leaves it. Spaces alone become empty. */
export function trimAssetCredit(project: Project, path: string): Project {
  const credit = creditFor(project, path);
  const patch: Partial<AssetCredit> = {};
  for (const key of ["author", "source", "licence_text"] as const) {
    const value = credit[key];
    if (typeof value === "string" && value.trim() !== value) patch[key] = value.trim();
  }
  return Object.keys(patch).length ? setAssetCredit(project, path, patch) : project;
}

/** The project with `patch` applied to the asset's entry. An entry left with
 * no data is removed, and so is the map when it empties (the writer omits it). */
export function setAssetCredit(project: Project, path: string, patch: Partial<AssetCredit>): Project {
  const before = creditFor(project, path);
  const next: AssetCredit = { ...before, ...patch };
  for (const key of Object.keys(next) as (keyof AssetCredit)[]) {
    if (next[key] === null || next[key] === undefined || next[key] === "") delete next[key];
  }
  const assets = { ...(project.meta.assets ?? {}) };
  if (creditIsEmpty(next)) delete assets[path];
  else assets[path] = next;
  const meta = { ...project.meta };
  if (Object.keys(assets).length === 0) delete meta.assets;
  else meta.assets = assets;
  return { ...project, meta };
}

/** The licence file the theme sets for this font (`fonts.*.license`,
 * `fonts.player_choices[].license`), or null. Such a font is credited there. */
export function themeFontLicence(theme: Theme | null | undefined, path: string): string | null {
  const fonts = (theme as { fonts?: Record<string, any> } | null | undefined)?.fonts;
  if (!fonts) return null;
  const faces: { path?: unknown; license?: unknown }[] = [];
  const addSpec = (spec: any) => {
    if (!spec || typeof spec !== "object") return;
    faces.push(spec);
    for (const style of ["bold", "italic", "bold_italic"]) if (spec[style]) faces.push(spec[style]);
  };
  for (const role of ["dialogue", "name", "ui"]) addSpec(fonts[role]);
  if (Array.isArray(fonts.player_choices)) for (const choice of fonts.player_choices) addSpec(choice);
  for (const face of faces) {
    if (face.path === path && typeof face.license === "string" && face.license.trim() !== "") return face.license;
  }
  return null;
}

/** The theme field that sets the licence of this font, for "Open in theme". */
export function themeFontLicenceField(theme: Theme | null | undefined, path: string): string | null {
  const fonts = (theme as { fonts?: Record<string, any> } | null | undefined)?.fonts;
  if (!fonts) return null;
  for (const role of ["dialogue", "name", "ui"]) {
    const spec = fonts[role];
    if (spec?.path === path && spec.license) return `fonts.${role}.license`;
    for (const style of ["bold", "italic", "bold_italic"]) {
      if (spec?.[style]?.path === path && spec[style].license) return `fonts.${role}.${style}.license`;
    }
  }
  return themeFontLicence(theme, path) ? "fonts.player_choices" : null;
}

/** Library files that need a credit of their own: not licence texts, not
 * animation parts (they share the animation's), not fonts the theme credits or
 * whose licence was added with them. `assets` is the whole list. */
export function creditableAssets(assets: readonly AssetEntry[], theme: Theme | null | undefined): AssetEntry[] {
  const paths = assets.map((asset) => asset.path);
  return assets.filter(
    (asset) =>
      asset.kind !== "licence" &&
      !asset.animation_source &&
      !themeFontLicence(theme, asset.path) &&
      !licenceBesideFont(asset.path, paths),
  );
}

/** Creditable files with no licence picked yet. */
export function assetsWithoutLicence(project: Project, assets: readonly AssetEntry[], theme: Theme | null | undefined): AssetEntry[] {
  return creditableAssets(assets, theme).filter((asset) => !creditFor(project, asset.path).licence);
}

/** "All the rest is my work": `own` for every listed file without a licence;
 * files that have one are never changed. */
export function markOwnWork(project: Project, paths: readonly string[]): Project {
  let next = project;
  for (const path of paths) {
    if (!creditFor(next, path).licence) next = setAssetCredit(next, path, { licence: "own" });
  }
  return next;
}

export type CreditBadge = { kind: "licence"; licence: Licence | "theme_ofl" | "file" } | { kind: "missing" };

/** The card badge: the short licence label, "OFL" for a font the theme
 * credits, "Licence" for one whose licence file was added with it, or the amber
 * dot for no licence. Null for files that need none. */
export function creditBadge(project: Project, asset: AssetEntry, theme: Theme | null | undefined, assets: readonly AssetEntry[]): CreditBadge | null {
  if (asset.kind === "licence" || asset.animation_source) return null;
  const picked = creditFor(project, asset.path).licence;
  if (!picked && licenceBesideFont(asset.path, assets.map((item) => item.path))) return { kind: "licence", licence: "file" };
  if (themeFontLicence(theme, asset.path)) return { kind: "licence", licence: "theme_ofl" };
  return picked ? { kind: "licence", licence: picked } : { kind: "missing" };
}
