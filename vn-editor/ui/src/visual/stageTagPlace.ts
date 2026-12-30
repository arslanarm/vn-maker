/** Where the editor's own words on the stage go: the name of the framed
 * element, where an answer leads, the hint of an empty stage (#e9htg3ve). They
 * never lie over an answer or over each other. All in the stage's own pixels. */
import type { Box } from "./stageMenuPlace";
import type { VisualRect } from "./types";

export type Size = { width: number; height: number };
type Spot = { left: number; top: number };

/** Between a tag and what it belongs to. */
export const TAG_SPACE = 4;
/** Height of an answer's "→ …" tag (`.stage-destination-button`). */
export const DESTINATION_HEIGHT = 22;

/** Rounding is not an overlap. */
const EPSILON = 0.5;

const apart = (a: Box, b: Box) =>
  a.left + a.width <= b.left + EPSILON || b.left + b.width <= a.left + EPSILON ||
  a.top + a.height <= b.top + EPSILON || b.top + b.height <= a.top + EPSILON;

/** The first of `spots` where all of `size` is on the stage and clear of
 * `avoid`; null when there is none. */
export function freeSpot(stage: Size, size: Size, spots: Spot[], avoid: Box[]): Spot | null {
  return spots.find(({ left, top }) => {
    if (left < -EPSILON || top < -EPSILON || left + size.width > stage.width + EPSILON || top + size.height > stage.height + EPSILON) return false;
    return avoid.every((box) => apart({ left, top, ...size }, box));
  }) ?? null;
}

const within = (value: number, size: number, room: number) => Math.max(0, Math.min(value, room - size));

/** The name of `item`: over it, else on its right, on its left, under it.
 * `answer`: beside it the tag is on the button's middle. `row`: the answers
 * stand side by side, so it goes over or under its own button, past that
 * button's "→ …" tag. `end`: over the item's right end. Null: no free place. */
export function namePlace({ stage, item, tag, avoid, end = false, answer = false, row = false }: {
  stage: Size;
  item: Box;
  tag: Size;
  avoid: Box[];
  end?: boolean;
  answer?: boolean;
  row?: boolean;
}): Spot | null {
  const right = item.left + item.width;
  const bottom = item.top + item.height;
  const past = DESTINATION_HEIGHT + TAG_SPACE;
  const over = { left: within(end ? right - tag.width : item.left, tag.width, stage.width), top: item.top - TAG_SPACE - tag.height };
  const middle = item.left + (item.width - tag.width) / 2;
  const under = { left: answer ? middle : over.left, top: bottom + TAG_SPACE };
  if (row) {
    return freeSpot(stage, tag, [over, { left: middle, top: over.top - past }, under, { left: middle, top: under.top + past }], avoid);
  }
  const beside = answer ? item.top + (item.height - tag.height) / 2 : within(item.top, tag.height, stage.height);
  return freeSpot(stage, tag, [
    over,
    { left: right + TAG_SPACE, top: beside },
    { left: item.left - TAG_SPACE - tag.width, top: beside },
    under,
  ], avoid);
}

/** Whether the answers stand side by side. One alone is laid out as a column. */
export function answersInRow(rects: VisualRect[]): boolean {
  const [first, second] = rects;
  return first !== undefined && second !== undefined && Math.abs(first.y - second.y) < Math.min(first.h, second.h) / 2;
}

/** Whether a row's "→ …" tags go under their buttons; over them only when
 * there is no room under. */
export function destinationsUnder(rects: VisualRect[], stage: Size): boolean {
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.h)) * stage.height;
  const top = Math.min(...rects.map((rect) => rect.y)) * stage.height;
  const takes = TAG_SPACE + DESTINATION_HEIGHT;
  return bottom + takes <= stage.height || top < takes;
}

/** `text` in at most `max` pixels, cut with "…" as the player cuts a title in
 * a save slot (`cut_words` in vn-player's `slot_list.rs`): no space, comma or
 * dash hangs before the "…". */
export function cutWords(text: string, max: number, width: (text: string) => number): string {
  if (width(text) <= max) return text;
  let kept = "";
  for (const letter of text) {
    if (width(`${kept}${letter}…`) > max) break;
    kept += letter;
  }
  for (;;) {
    let shorter = kept.trimEnd().replace(/[,，、—–]+$/u, "");
    // A hyphen inside a word stays.
    if (/(?:^|\s)-$/u.test(shorter)) shorter = shorter.slice(0, -1);
    if (shorter === kept) return `${kept}…`;
    kept = shorter;
  }
}
