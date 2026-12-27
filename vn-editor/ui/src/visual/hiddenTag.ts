/** The tag beside an answer that its condition hides from the player
 * (#chg7frkn). It never covers the button: with little room the condition gets
 * shorter, then goes, then the arrow goes, and only then the scene's name is
 * cut. Pure: the caller measures. */
import { truncateLabel } from "../graph/condition";

/** The longest and the shortest condition a tag shows. */
const CONDITION_MAX = 24;
const CONDITION_MIN = 8;

export interface HiddenTag {
  /** False when even "hidden" and the name are too wide: the tag is laid out
   * as any other answer's, which cuts the name. */
  fits: boolean;
  /** The condition as shown, null when there is room only for "hidden". */
  condition: string | null;
  /** The arrow before the scene's name. */
  arrow: boolean;
}

/** `widthOf`: how wide the tag is with this condition (null: without one),
 * with or without the arrow. */
export function hiddenTag(condition: string, available: number, widthOf: (condition: string | null, arrow: boolean) => number): HiddenTag {
  if (condition) {
    for (let max = CONDITION_MAX; max >= CONDITION_MIN; max -= 1) {
      const shown = truncateLabel(condition, max);
      if (widthOf(shown, true) <= available) return { fits: true, condition: shown, arrow: true };
    }
  }
  if (widthOf(null, true) <= available) return { fits: true, condition: null, arrow: true };
  return { fits: widthOf(null, false) <= available, condition: null, arrow: false };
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
