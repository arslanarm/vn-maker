/** Rows of the stage's text field, broken where the player breaks them
 * (`vn-player/src/rich_layout.rs`): only at a space. A word longer than a whole
 * row starts on a row of its own and then breaks after any letter.
 *
 * A browser also breaks after a hyphen or a dash ("какой-|то") and keeps some
 * signs together (Japanese and Chinese full stops and brackets), so left to
 * itself the field shows other rows than the game. Every word is therefore an
 * element of its own that never breaks, or breaks anywhere. */

import { rangeIn } from "./stageCaret";

/** Parts of a line in order: a word, or the spaces and line breaks between. */
export interface TextPart {
  start: number;
  end: number;
  word: boolean;
}

export function textParts(text: string): TextPart[] {
  return Array.from(text.matchAll(/[^ \n]+|[ \n]+/g), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
    word: match[0][0] !== " " && match[0][0] !== "\n",
  }));
}

/** An element with no meaning or style of its own; a `span` is a run of letters. */
export const WORD_TAG = "stage-word";

/** Put the runs of a line into `field`, a word at a time. `paint` makes the
 * element of one run's letters. The ADV quotes belong to the word they touch. */
export function drawWords(
  field: HTMLElement,
  text: string,
  runs: Array<{ start: number; end: number }>,
  paint: (run: number, letters: string) => HTMLElement,
): void {
  const parts = textParts(text);
  field.replaceChildren(
    ...parts.flatMap((part, index) => {
      const letters = runs.flatMap((run, at) => {
        const [start, end] = [Math.max(run.start, part.start), Math.min(run.end, part.end)];
        return start < end ? [paint(at, text.slice(start, end))] : [];
      });
      if (!part.word) return letters;
      const word = field.ownerDocument.createElement(WORD_TAG);
      if (index === 0) word.dataset.first = "";
      if (index === parts.length - 1) word.dataset.last = "";
      word.append(...letters);
      return [word];
    }),
  );
}

const width = (rects: Iterable<DOMRect>) => Array.from(rects).reduce((sum, rect) => sum + rect.width, 0);

/** Let the words longer than a row break. `row`: the width of a row in window
 * pixels; `spacing`: the space after each letter, which the last one in a row
 * does not need. Call it whenever the letters changed. */
export function fitWords(field: HTMLElement, row: number, spacing = 0): void {
  const words = Array.from(field.querySelectorAll<HTMLElement>(WORD_TAG));
  for (const word of words) {
    delete word.dataset.long;
    delete word.dataset.row;
    word.style.removeProperty("--stage-space");
  }
  const long = words.filter((word) => width(word.getClientRects()) - spacing > row + 0.01);
  if (long.length === 0) return;
  const text = field.textContent ?? "";
  const scale = field.offsetWidth > 0 ? field.getBoundingClientRect().width / field.offsetWidth : 1;
  const range = field.ownerDocument.createRange();
  const widths = new Map<HTMLElement, number>();
  for (const word of long) {
    range.selectNodeContents(field);
    range.setEndBefore(word);
    const before = text.slice(0, range.toString().length);
    // The spaces in front stay on the row above, outside its width.
    const spaces = before.length - before.replace(/ +$/, "").length;
    if (spaces > 0 && !/(^|\n) *$/.test(before)) {
      widths.set(word, width(rangeIn(field, before.length - spaces, before.length).getClientRects()) / scale);
    }
  }
  for (const word of long) {
    word.dataset.long = "";
    const space = widths.get(word);
    if (space === undefined) continue;
    word.dataset.row = "";
    word.style.setProperty("--stage-space", `${space}px`);
  }
}
