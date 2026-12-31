// Which licence belongs to a font of the project, and giving a role a font
// with its licence in one edit (#7rpcdwri).
import type { AssetEntry, Theme } from "../api/types";
import { themeFontLicence } from "./assetCredits";

export type ThemeFontRole = "dialogue" | "name" | "ui";

export const THEME_FONT_ROLES: readonly ThemeFontRole[] = ["dialogue", "name", "ui"];

export function isThemeFontRole(role: string): role is ThemeFontRole {
  return (THEME_FONT_ROLES as readonly string[]).includes(role);
}

/** The licence file the editor put next to a font when it was added,
 * `<font name>_LICENSE.txt`; older editors wrote that name in small ASCII
 * letters. The same rule as `licence_beside_font` in vn-core's credits.rs. */
export function licenceBesideFont(font: string, paths: readonly string[]): string | null {
  const match = /^(.*)\/([^/]+)\.(?:ttf|otf)$/i.exec(font);
  if (!match) return null;
  const [, folder, stem] = match;
  const old = Array.from(stem, (letter) => (/[a-z0-9]/i.test(letter) ? letter.toLowerCase() : "_"))
    .join("")
    .replace(/^_+|_+$/g, "");
  for (const name of old ? [stem, old] : [stem]) {
    const path = `${folder}/${name}_LICENSE.txt`;
    if (paths.includes(path)) return path;
  }
  return null;
}

/** The licence of a project's font, when it is known: the one the theme gives
 * it already, or the one added with it. */
export function knownFontLicence(theme: Theme | null | undefined, assets: readonly AssetEntry[], font: string): string | null {
  const paths = assets.map((asset) => asset.path);
  const used = themeFontLicence(theme, font);
  return used && paths.includes(used) ? used : licenceBesideFont(font, paths);
}

/** The font file of a role; names and menus follow the lines until they get
 * their own. Null: the player's own font. */
export function roleFontPath(theme: Theme | null | undefined, role: string): string | null {
  const fonts = (theme as { fonts?: Record<string, any> } | null | undefined)?.fonts;
  const path = fonts?.[role] ? fonts[role].path : fonts?.dialogue?.path;
  return typeof path === "string" && path ? path : null;
}

/** Which words tell what a role's font changes (`addFont.for.*`): the font of
 * the lines is that of all text, but for names or menus with one of their own. */
export function roleReach(theme: Theme | null | undefined, role: ThemeFontRole): ThemeFontRole | "dialogue.rest" {
  const fonts = (theme as { fonts?: Record<string, any> } | null | undefined)?.fonts;
  return role === "dialogue" && (fonts?.name || fonts?.ui) ? "dialogue.rest" : role;
}

/** `theme` with this font for the whole role, or with none of its own. The
 * bold and italic faces belonged to the font before, so they go with it. */
export function withRoleFont(theme: Theme, role: ThemeFontRole, font: { path: string; license: string } | null): Theme {
  return { ...theme, fonts: { ...(theme.fonts ?? {}), [role]: font } } as Theme;
}
