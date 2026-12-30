/** The condition on the tag of an answer that it hides from the player
 * (#chg7frkn): it gets shorter, then goes, before the scene's name is cut.
 * "hidden" and the arrow stay. Pure: the caller measures. */
import { truncateLabel } from "../graph/condition";

/** The longest and the shortest condition a tag shows. */
const CONDITION_MAX = 24;
const CONDITION_MIN = 8;

/** The condition as shown in `available` pixels, null when there is room only
 * for "hidden". `widthOf`: how wide the tag with all of its scene's name is
 * with this condition. */
export function shownCondition(condition: string, available: number, widthOf: (condition: string) => number): string | null {
  if (!condition) return null;
  for (let max = CONDITION_MAX; max >= CONDITION_MIN; max -= 1) {
    const shown = truncateLabel(condition, max);
    if (widthOf(shown) <= available) return shown;
  }
  return null;
}

let context: CanvasRenderingContext2D | null | undefined;

/** Width of `text` in the editor's own font. */
export function editorTextWidth(text: string, size: number): number {
  if (context === undefined) context = document.createElement("canvas").getContext("2d");
  if (!context) return text.length * size * 0.6;
  const shell = document.querySelector(".v2-shell") ?? document.body;
  context.font = `${size}px ${getComputedStyle(shell).getPropertyValue("--v2-font").trim() || "sans-serif"}`;
  return context.measureText(text).width;
}
