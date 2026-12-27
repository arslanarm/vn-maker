/** The tag beside an answer that its condition hides from the player
 * (#chg7frkn). It never covers the button: with little room the condition gets
 * shorter, then goes. Pure: the caller measures. */
import { truncateLabel } from "../graph/condition";

/** The longest and the shortest condition a tag shows. */
const CONDITION_MAX = 24;
const CONDITION_MIN = 8;

export type HiddenTag =
  /** `condition` as shown, null when there is room only for "hidden". */
  | { fits: true; condition: string | null }
  /** Not even "hidden" fits: the tag is laid out as any other answer's. */
  | { fits: false };

/** `widthOf`: how wide the tag is with this condition (null: without one). */
export function hiddenTag(condition: string, available: number, widthOf: (condition: string | null) => number): HiddenTag {
  if (condition) {
    for (let max = CONDITION_MAX; max >= CONDITION_MIN; max -= 1) {
      const shown = truncateLabel(condition, max);
      if (widthOf(shown) <= available) return { fits: true, condition: shown };
    }
  }
  return widthOf(null) <= available ? { fits: true, condition: null } : { fits: false };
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
