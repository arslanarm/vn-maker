// Which pictures are part of the game's look (buttons, frames, box
// backgrounds) rather than things the artist puts into a moment (QA N2).
// Decided by references, never by the file name: a picture the theme or the
// screens use is "game look", unless a scene uses it too. A picture a style
// swapped out earlier in this session still counts, so applying a style
// doesn't spill the old theme's frames onto the shelf.
import type { AssetEntry, Theme } from "../api/types";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import { assetReferences } from "./references";

export type Slices = { project: Project; theme: Theme | null; screens: Screens | null; assets: AssetEntry[] };

const isPicture = (asset: AssetEntry) => asset.kind === "image" || asset.kind === "animation";

/** Pictures the theme or screens use now, scenes and characters aside. */
export function themeUsedImages({ project, theme, screens, assets }: Slices): Set<string> {
  const out = new Set<string>();
  for (const asset of assets) {
    if (!isPicture(asset)) continue;
    const refs = assetReferences(project, theme, screens, asset.path);
    if (refs.some((ref) => ref.kind === "theme" || ref.kind === "screens")) out.add(asset.path);
  }
  return out;
}

/** The game-look pictures: used (now, or before a style replaced them) by the
 * theme or screens, and by no scene or character. */
export function gameLookImages(slices: Slices, earlier: ReadonlySet<string> = new Set()): Set<string> {
  const { project, theme, screens, assets } = slices;
  const now = themeUsedImages(slices);
  const out = new Set<string>();
  for (const asset of assets) {
    if (!isPicture(asset) || !(now.has(asset.path) || earlier.has(asset.path))) continue;
    const refs = assetReferences(project, theme, screens, asset.path);
    if (refs.some((ref) => ref.kind === "scene" || ref.kind === "character.expression" || ref.kind === "character.talk")) continue;
    out.add(asset.path);
  }
  return out;
}

/** The shelf's Pictures tab: pictures that are neither a character's face nor
 * part of the game's look. */
export function shelfPictures(slices: Slices, earlier: ReadonlySet<string> = new Set()): AssetEntry[] {
  const faces = new Set(
    Object.values(slices.project.characters).flatMap((character) => [
      ...Object.values(character.expressions),
      ...Object.values(character.talk ?? {}),
    ]),
  );
  const look = gameLookImages(slices, earlier);
  return slices.assets.filter((asset) => isPicture(asset) && !faces.has(asset.path) && !look.has(asset.path));
}

/** Theme pictures seen in this session, per project (not saved anywhere). */
const seen = { key: "", paths: new Set<string>() };

export function rememberThemeImages(key: string, slices: Slices): ReadonlySet<string> {
  if (seen.key !== key) {
    seen.key = key;
    seen.paths = new Set();
  }
  for (const path of themeUsedImages(slices)) seen.paths.add(path);
  return seen.paths;
}

/** Test hook: forget what this session has seen. */
export function forgetThemeImages(): void {
  seen.key = "";
  seen.paths = new Set();
}
