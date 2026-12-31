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
export function namePlace({ stage, item, tag, avoid, end = false, answer = false, row = false, rowTag = DESTINATION_HEIGHT }: {
  stage: Size;
  item: Box;
  tag: Size;
  avoid: Box[];
  end?: boolean;
  answer?: boolean;
  row?: boolean;
  /** Height of the row's "→ …" tags. */
  rowTag?: number;
}): Spot | null {
  const right = item.left + item.width;
  const bottom = item.top + item.height;
  const past = rowTag + TAG_SPACE;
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

/** Between a column's button and its "→ …" tag, and between that tag and the
 * stage's edge, the button's edge or the answer's words. */
export const TAG_GAP = 8;

/** Where a column's "→ …" tags are: beside the buttons or on them. */
export type ColumnSide = "right" | "left" | "inside";

/** Height of a column's tags: never more than the lowest button, so that tags
 * of close answers don't meet. */
export function columnTagHeight(items: Box[]): number {
  return Math.min(DESTINATION_HEIGHT, ...items.map((item) => item.height));
}

/** The one side of a column where every tag has at least `least` pixels: the
 * right; the left first when the column stands at the right. */
export function columnSide(stage: Size, items: Box[], least: number[]): ColumnSide {
  const height = columnTagHeight(items);
  const fits = (side: "right" | "left") => items.every((item, at) => {
    // With the gap to the stage's edge.
    const tag = { width: (least[at] ?? 0) + TAG_GAP, height };
    const left = side === "right" ? item.left + item.width + TAG_GAP : item.left - TAG_GAP - tag.width;
    return freeSpot(stage, tag, [{ left, top: item.top + (item.height - height) / 2 }], items) !== null;
  });
  const atRight = items.some((item) => item.left + item.width >= 0.8 * stage.width);
  const sides = atRight ? (["left", "right"] as const) : (["right", "left"] as const);
  return sides.find(fits) ?? "inside";
}

/** Pixels for the tag of `item` on that side. On the button it has what is
 * free right of the words, which are centred and `words` wide: null when
 * that can't be known. */
export function columnRoom(stage: Size, item: Box, side: ColumnSide, words: number | null): number | null {
  if (side === "right") return stage.width - item.left - item.width - 2 * TAG_GAP;
  if (side === "left") return item.left - 2 * TAG_GAP;
  return words === null ? null : (item.width - words) / 2 - 2 * TAG_GAP;
}

/** What a column's tag shows in `room` pixels: the scene's name (the caller
 * cuts it), only its marks and the arrow, only the arrow, or null for no tag.
 * `least`, `marked`, `arrow`: how wide these three are. `room` is null where a
 * player can't tell how wide the words are: only the arrow then, so that the
 * menu can still be opened on the stage. */
export function tagShows(room: number | null, { least, marked, arrow }: { least: number; marked: number; arrow: number }): "name" | "marks" | "arrow" | null {
  if (room === null) return "arrow";
  if (room >= least) return "name";
  if (room >= marked) return "marks";
  return room >= arrow ? "arrow" : null;
}

/** Fewest letters and digits of a scene's name worth showing. */
const LEAST_LETTERS = 6;

/** The shortest cut of `name` that a tag shows. */
export function leastName(name: string): string {
  const letters = Array.from(name);
  for (let count = LEAST_LETTERS; count < letters.length - 1; count += 1) {
    const kept = trimCut(letters.slice(0, count).join(""));
    if ((kept.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= LEAST_LETTERS) return `${kept}…`;
  }
  return name;
}

/** The hint of an empty stage while answers are on it: in the middle of the
 * free strip over or under all of `taken`: the taller strip first, the one
 * under them when both are as tall. Null: it fits in neither, or nothing has a
 * size yet. */
export function hintPlace(stage: Size, hint: Size, taken: Box[]): Spot | null {
  if (taken.length === 0) return null;
  const top = Math.min(...taken.map((box) => box.top));
  const bottom = Math.max(...taken.map((box) => box.top + box.height));
  const left = (stage.width - hint.width) / 2;
  const strips = [
    { from: bottom, height: stage.height - bottom },
    { from: 0, height: top },
  ].sort((a, b) => (Math.abs(a.height - b.height) <= 1 ? 0 : b.height - a.height));
  const spots = strips
    .filter((strip) => strip.height >= hint.height + 2 * TAG_SPACE)
    .map((strip) => ({ left, top: strip.from + (strip.height - hint.height) / 2 }));
  return freeSpot(stage, hint, spots, taken);
}

/** Height of a tag whose words stand in two rows. */
export const TWO_ROWS_HEIGHT = 36;

/** Whether `text` stands whole in two rows of `max` pixels, broken between
 * words. */
export function fitsTwoRows(text: string, max: number, width: (text: string) => number): boolean {
  const words = text.split(" ");
  let first = 0;
  while (first < words.length && width(words.slice(0, first + 1).join(" ")) <= max) first += 1;
  return first > 0 && width(words.slice(first).join(" ")) <= max;
}

/** Whether every tag of the column or row has the height of two rows free:
 * on the stage and clear of the next answer's tag. */
export function roomForTwoRows(stage: Size, items: Box[], place: "row-under" | "row-over" | ColumnSide): boolean {
  if (place === "row-under") return items.every((item) => item.top + item.height + TAG_SPACE + TWO_ROWS_HEIGHT <= stage.height);
  if (place === "row-over") return items.every((item) => item.top - TAG_SPACE - TWO_ROWS_HEIGHT >= 0);
  const middles = items.map((item) => item.top + item.height / 2).sort((a, b) => a - b);
  return items.every((item) => place !== "inside" || item.height >= TWO_ROWS_HEIGHT)
    && middles.every((middle, at) => middle >= TWO_ROWS_HEIGHT / 2 && middle + TWO_ROWS_HEIGHT / 2 <= stage.height && (at === 0 || middle - middles[at - 1]! >= TWO_ROWS_HEIGHT + 2));
}

/** `kept` without the space, comma or dash that would hang before a "…". */
function trimCut(kept: string): string {
  for (;;) {
    let shorter = kept.trimEnd().replace(/[,，、—–]+$/u, "");
    // A hyphen inside a word stays.
    if (/(?:^|\s)-$/u.test(shorter)) shorter = shorter.slice(0, -1);
    if (shorter === kept) return kept;
    kept = shorter;
  }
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
  return `${trimCut(kept)}…`;
}
