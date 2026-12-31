/** Where a line's words and the speaker's name are inside the dialogue box:
 * a click on the box around them is for the box itself (#g8qjncuz). Pure. */
import type { StageFrame } from "./gameFrame";
import type { StageTextMetrics } from "./stageText";
import { hitsAt, storyTarget } from "./storyElements";
import type { VisualElementHit, VisualRect } from "./types";

export interface DrawnLine {
  /** The step the words belong to. */
  step: string;
  /** The line's own place: from margin to margin, also right of a short row
   * (#njcjg6pz), and half a row above and below its rows. The frame on the
   * stage and what a click takes are both this. */
  strip: VisualRect;
  name: VisualRect | null;
}

export type LinePart = "words" | "name";

/** Null when the whole area is the line's: nothing is written yet (there must
 * be a place to click), or a caption, which has no box under it. */
export function drawnLine(step: string, metrics: StageTextMetrics | null, frame: StageFrame): DrawnLine | null {
  if (!metrics || metrics.align !== undefined || frame.width <= 0 || frame.height <= 0) return null;
  const { font, rect } = metrics;
  const down = (pixels: number) => (pixels * frame.scale) / frame.height;
  const room = font.line_height / 2;
  const first = font.baseline - (font.line_height + font.ascent - font.descent) / 2;
  const written = metrics.lines.flatMap((line, index) => (line.width <= 0 || line.end <= line.start ? [] : [index]));
  if (written.length === 0) return null;
  // The ADV look has no plate: the name is a row above the words.
  const above = down(first);
  const name = metrics.name_rect ?? (above > down(room) ? { x: rect.x, y: rect.y, w: rect.w, h: above } : null);
  const top = rect.y + down(first + written[0] * font.line_height - room);
  const bottom = rect.y + down(first + (written[written.length - 1] + 1) * font.line_height + room);
  // The room above does not reach over the name.
  const y = name && name.y < top ? Math.max(top, name.y + name.h) : top;
  return { step, strip: { x: rect.x, y, w: rect.w, h: bottom - y }, name };
}

const inside = (rect: VisualRect, x: number, y: number) =>
  x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;

/** The dialogue box in its two looks. */
export const DIALOGUE_BOXES = new Set(["game.dialogue.box", "game.dialogue.adv.gradient"]);

/** Everything under a point, the topmost first, as `hitsAt`; the line is there
 * only on its strip and on the name of who says it. */
export function stackAt(hits: VisualElementHit[], line: DrawnLine | null, x: number, y: number): { stack: VisualElementHit[]; part: LinePart | null } {
  const stack = hitsAt(hits, x, y);
  const words = hits.find((hit) => storyTarget(hit)?.kind === "text");
  if (!words || !line || (words.step_id !== undefined && words.step_id !== line.step)) {
    return { stack, part: stack[0] && stack[0] === words ? "words" : null };
  }
  const rest = stack.filter((hit) => hit !== words);
  const part = line.name && inside(line.name, x, y) ? "name" : inside(line.strip, x, y) ? "words" : null;
  if (!part) return { stack: rest, part };
  // Over the name plate and the box, under what lies on them (the quick menu).
  const at = rest.findIndex((hit) => hit.id === "game.dialogue.name" || DIALOGUE_BOXES.has(hit.id));
  // Room around the words that reaches out of the box is not the line's.
  if (at < 0) return stack.includes(words) ? { stack, part } : { stack: rest, part: null };
  const found = [...rest.slice(0, at), words, ...rest.slice(at)];
  return { stack: found, part: at === 0 ? part : null };
}

/** The frame of the line on the stage: what a click takes it by. Null when it
 * is not known (see `drawnLine`) or belongs to another moment's line. */
export function lineFrame(hit: VisualElementHit, line: DrawnLine | null): VisualRect | null {
  if (!line || storyTarget(hit)?.kind !== "text" || (hit.step_id !== undefined && hit.step_id !== line.step)) return null;
  return line.strip;
}
