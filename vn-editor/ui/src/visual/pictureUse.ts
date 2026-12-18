/** A picture put on the stage becomes a background or a character. The label
 * names the result before the button is released, and the drop does exactly
 * that (board 06). The default comes from the picture itself; Shift switches. */
import type { Project } from "../gen/Project";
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

/** `assets/images/anna_neutral.png` → "Anna neutral". The whole file name:
 * pictures are never merged into one character by a shared prefix (decision 7). */
export function nameFromFile(asset: string): string {
  const words = cleanAssetName(asset).replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();
  if (!words) return "Character";
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
}

/** A free character id from the file name: lowercase letters, digits and _. */
export function characterIdFor(project: Pick<Project, "characters">, asset: string): string {
  let base = cleanAssetName(asset)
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

/** The expression a new character gets for its one picture. */
export const FIRST_EXPRESSION = "neutral";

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
  return {
    character: id,
    expression: FIRST_EXPRESSION,
    created: { id, display_name: nameFromFile(asset), expressions: { [FIRST_EXPRESSION]: asset } },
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
