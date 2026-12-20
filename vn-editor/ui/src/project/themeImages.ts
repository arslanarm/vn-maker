// Which pictures are part of the game's look (button frames, box and panel
// backgrounds, icons) rather than things the artist puts into a moment (QA N2,
// @designer). Decided by references, never by the file name, in this order:
//   1. a moment uses it now, or did earlier in this session → shelf;
//   2. a screen uses it as its background (title, menus) → shelf: the artist
//      may put such a picture into a scene at any time;
//   3. an interface detail uses it now, or did earlier in this session (a
//      style swapped it out) → game look;
//   4. otherwise (no references) → shelf.
// The session memory keeps a style from spilling the old theme's frames onto
// the shelf, and keeps a background the artist just replaced in a moment from
// leaving it. Nothing is saved: after reopening, rules 2 and 4 decide.
import type { AssetEntry, Theme } from "../api/types";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import { assetReferences } from "./references";

export type Slices = { project: Project; theme: Theme | null; screens: Screens | null; assets: AssetEntry[] };

/** What this session has seen, by picture path. */
export type Earlier = { moments: ReadonlySet<string>; look: ReadonlySet<string> };

const NOTHING: Earlier = { moments: new Set(), look: new Set() };

/** Theme fields that are a whole screen's background picture (vn-core
 * `Title.background`, `Menus.background_images`). Every other theme or
 * screens picture is an interface detail. Keep this list here, by field.
 * A new screen-background field in vn-core → add it here. */
export const SCREEN_BACKGROUNDS: readonly string[] = [
  "title.background",
  "menus.background_images.pause",
  "menus.background_images.save",
  "menus.background_images.load",
  "menus.background_images.settings",
  "menus.background_images.backlog",
];

const isPicture = (asset: AssetEntry) => asset.kind === "image" || asset.kind === "animation";

type Uses = { moment: boolean; screenBackground: boolean; detail: boolean };

function uses({ project, theme, screens }: Slices, path: string): Uses {
  const out: Uses = { moment: false, screenBackground: false, detail: false };
  for (const ref of assetReferences(project, theme, screens, path)) {
    if (ref.kind === "scene" || ref.kind === "character.expression" || ref.kind === "character.talk") out.moment = true;
    else if (ref.kind === "theme" && SCREEN_BACKGROUNDS.includes(ref.path)) out.screenBackground = true;
    else out.detail = true;
  }
  return out;
}

/** The game-look pictures, by the four rules above. */
export function gameLookImages(slices: Slices, earlier: Earlier = NOTHING): Set<string> {
  const out = new Set<string>();
  for (const asset of slices.assets) {
    if (!isPicture(asset)) continue;
    const now = uses(slices, asset.path);
    if (now.moment || earlier.moments.has(asset.path)) continue;
    if (now.screenBackground) continue;
    if (now.detail || earlier.look.has(asset.path)) out.add(asset.path);
  }
  return out;
}

/** The shelf's Pictures tab: pictures that are neither a character's face nor
 * part of the game's look. */
export function shelfPictures(slices: Slices, earlier: Earlier = NOTHING): AssetEntry[] {
  const faces = new Set(
    Object.values(slices.project.characters).flatMap((character) => [
      ...Object.values(character.expressions),
      ...Object.values(character.talk ?? {}),
    ]),
  );
  const look = gameLookImages(slices, earlier);
  return slices.assets.filter((asset) => isPicture(asset) && !faces.has(asset.path) && !look.has(asset.path));
}

/** What this session has seen, per project (not saved anywhere). */
const seen = { key: "", moments: new Set<string>(), look: new Set<string>() };

/** Notes which pictures moments and interface details use now, and returns
 * everything seen so far for this project. */
export function rememberThemeImages(key: string, slices: Slices): Earlier {
  if (seen.key !== key) {
    seen.key = key;
    seen.moments = new Set();
    seen.look = new Set();
  }
  for (const asset of slices.assets) {
    if (!isPicture(asset)) continue;
    const now = uses(slices, asset.path);
    if (now.moment) seen.moments.add(asset.path);
    if (now.detail) seen.look.add(asset.path);
  }
  return { moments: new Set(seen.moments), look: new Set(seen.look) };
}

/** Test hook: forget what this session has seen. */
export function forgetThemeImages(): void {
  seen.key = "";
  seen.moments = new Set();
  seen.look = new Set();
}

const unused = (u: Uses) => !u.moment && !u.screenBackground && !u.detail;

/** The pictures the old look used that nothing uses once `theme` replaces it
 * (a style was applied, #w3djrmeg): by the same uses as the N2 rules, a game-
 * look picture before and no use at all after. In the Library's order.
 * Applying the same look again leaves nothing. Files are never deleted for this. */
export function picturesLeftByLook(before: Slices, theme: Theme | null): string[] {
  return before.assets.filter(isPicture).map((asset) => asset.path).filter((path) => {
    const was = uses(before, path);
    return !was.moment && (was.detail || was.screenBackground) && unused(uses({ ...before, theme }, path));
  });
}

/** Of `paths`, the pictures still in the project that nothing uses now: the
 * note after a style counts these, so Undo (the old look uses them again) or
 * deleting them in the Library brings it to 0. */
export function stillUnused(slices: Slices, paths: readonly string[]): string[] {
  const present = new Set(slices.assets.filter(isPicture).map((asset) => asset.path));
  return paths.filter((path) => present.has(path) && unused(uses(slices, path)));
}
