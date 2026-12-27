/** A picture put on the stage becomes a background or a character. The label
 * names the result before the button is released, and the drop does exactly
 * that (board 06). The default comes from the picture itself; Shift switches. */
import type { Project } from "../gen/Project";
import type { AssetEntry } from "../api/types";
import { filterAssets } from "../assets/filter";
import { slugify, uniqueSlug } from "../project/slug";
import { cleanAssetName } from "../scene/moments";

export type PictureUse = "background" | "character";

export type PictureShape = {
  width: number;
  height: number;
  /** Share of the edge pixels that are see-through, 0…1. */
  clearEdge: number;
};

/** A cut-out figure has see-through edges; a scene fills its frame. */
const CLEAR_EDGE = 0.2;
/** Clearly narrower than the stage: a figure, not a scene. */
const NARROW = 0.75;

export function guessPictureUse(shape: PictureShape | null, stageAspect: number): PictureUse {
  if (!shape || shape.width <= 0 || shape.height <= 0) return "background";
  if (shape.clearEdge >= CLEAR_EDGE) return "character";
  return shape.width / shape.height < stageAspect * NARROW ? "character" : "background";
}

export function chosenUse(guess: PictureUse, shift: boolean): PictureUse {
  if (!shift) return guess;
  return guess === "background" ? "character" : "background";
}

/** `mira_smile.png` → who (`mira`) and the mood (`smile`), split at the last
 * `_`, `-` or space. A name with nothing before or after it, or without a
 * letter after it (`mira_2`), has no mood: all of it is the name. */
export function splitPictureName(asset: string): { who: string; mood: string | null } {
  const base = cleanAssetName(asset);
  const parts = /^(.*[^_\-\s])[_\-\s]+([^_\-\s]+)$/su.exec(base);
  if (!parts || !/\p{L}/u.test(parts[1]) || !/\p{L}/u.test(parts[2])) return { who: base, mood: null };
  return { who: parts[1].replace(/^[_\-\s]+/, ""), mood: parts[2] };
}

/** `assets/images/mira_neutral.png` → "Mira"; without a mood, the whole file
 * name in words. Pictures are never merged into one character by a shared
 * name (decision 7): a second Mira is a character of its own. */
export function nameFromFile(asset: string): string {
  const words = splitPictureName(asset).who.replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();
  if (!words) return "Character";
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
}

/** A free character id from the file name: lowercase letters, digits and _. */
export function characterIdFor(project: Pick<Project, "characters">, asset: string): string {
  let base = splitPictureName(asset).who
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!base) base = "character";
  if (/^[0-9]/.test(base)) base = `c_${base}`;
  let id = base;
  for (let n = 2; project.characters[id]; n += 1) id = `${base}_${n}`;
  return id;
}

/** The expression of a new character's first picture when its file names none. */
export const FIRST_EXPRESSION = "neutral";

/** The expression a picture stands for, from its file name; `whole` is used
 * when the name has no mood in it. */
export function expressionFromFile(asset: string, whole = FIRST_EXPRESSION): string {
  return slugify(splitPictureName(asset).mood ?? whole, FIRST_EXPRESSION);
}

export interface OfferedPicture {
  asset: string;
  expression: string;
}

const sameName = (who: string) => who.normalize("NFC").toLocaleLowerCase().replace(/[_\-\s]+/g, " ").trim();

/** The other pictures of the one `asset` shows: the same name with another
 * mood. Pictures that some character already wears are left out. */
export function siblingPictures(project: Pick<Project, "characters">, assets: AssetEntry[], asset: string): OfferedPicture[] {
  const own = splitPictureName(asset);
  if (!own.mood) return [];
  const worn = new Set(Object.values(project.characters).flatMap((character) => Object.values(character.expressions)));
  const taken = [expressionFromFile(asset)];
  return filterAssets(assets, "image", "", "").flatMap(({ path }) => {
    const other = splitPictureName(path);
    if (path === asset || worn.has(path) || !other.mood || sameName(other.who) !== sameName(own.who)) return [];
    const expression = uniqueSlug(other.mood, taken, "expression");
    taken.push(expression);
    return [{ asset: path, expression }];
  });
}

/** The character who already wears this picture, or a new one named after it. */
export function characterForPicture(
  project: Pick<Project, "characters">,
  asset: string,
): { character: string; expression: string; created: Project["characters"][string] | null } {
  for (const character of Object.values(project.characters)) {
    const found = Object.entries(character.expressions).find(([, path]) => path === asset);
    if (found) return { character: character.id, expression: found[0], created: null };
  }
  const id = characterIdFor(project, asset);
  const expression = expressionFromFile(asset);
  return {
    character: id,
    expression,
    created: { id, display_name: nameFromFile(asset), expressions: { [expression]: asset } },
  };
}

/** Reads the shape of a picture: its size and how see-through its edges are. */
export function shapeOfPixels(width: number, height: number, alpha: (x: number, y: number) => number): PictureShape {
  if (width <= 0 || height <= 0) return { width, height, clearEdge: 0 };
  let clear = 0;
  let total = 0;
  const step = Math.max(1, Math.floor(Math.max(width, height) / 64));
  const look = (x: number, y: number) => {
    total += 1;
    if (alpha(x, y) < 16) clear += 1;
  };
  for (let x = 0; x < width; x += step) {
    look(x, 0);
    look(x, height - 1);
  }
  for (let y = 0; y < height; y += step) {
    look(0, y);
    look(width - 1, y);
  }
  return { width, height, clearEdge: total === 0 ? 0 : clear / total };
}
