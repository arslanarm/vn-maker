/** Caret and composition underline of the stage's text field.
 *
 * In WebKitGTK the field is laid out many times bigger and scaled back (see
 * `stageTextZoom`). The browser draws its own caret one layout pixel wide, so on
 * the screen that is a small part of a pixel: invisible. The editor therefore hides
 * it and draws both marks over the field, in real screen pixels. */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const CARET_WIDTH = 2;

/** Where the caret goes, from the letters around it. The letter after it wins:
 * at a soft line break the caret belongs to the start of the next line. */
export function caretFromLetters(before: Box | null, after: Box | null): Box | null {
  if (after) return { left: after.left, top: after.top, width: CARET_WIDTH, height: after.height };
  if (before) {
    return { left: before.left + before.width, top: before.top, width: CARET_WIDTH, height: before.height };
  }
  return null;
}

function textNodes(root: Node): Text[] {
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

/** A DOM position as a letter count from the start of the field. */
export function offsetIn(root: Node, node: Node, offset: number): number {
  const range = root.ownerDocument!.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** The other way round. */
export function rangeIn(root: Node, start: number, end: number): Range {
  const range = root.ownerDocument!.createRange();
  range.selectNodeContents(root);
  let seen = 0;
  let started = false;
  for (const node of textNodes(root)) {
    const next = seen + node.data.length;
    if (!started && start < next) {
      range.setStart(node, start - seen);
      started = true;
    }
    if (started && end <= next) {
      range.setEnd(node, end - seen);
      return range;
    }
    seen = next;
  }
  if (!started) range.collapse(false);
  return range;
}

const boxes = (range: Range): Box[] =>
  Array.from(range.getClientRects()).map(({ left, top, width, height }) => ({ left, top, width, height }));

/** The letters on both sides of a caret, as [start, end): a whole emoji, never
 * half of one, and nothing across a line break. */
export function lettersAround(text: string, offset: number): { before: [number, number] | null; after: [number, number] | null } {
  const next = text.codePointAt(offset);
  const after: [number, number] | null = next === undefined || text[offset] === "\n" ? null : [offset, offset + (next > 0xffff ? 2 : 1)];
  if (offset <= 0 || text[offset - 1] === "\n") return { before: null, after };
  const pair = offset > 1 && text.codePointAt(offset - 2)! > 0xffff;
  return { before: [offset - (pair ? 2 : 1), offset], after };
}

/** Caret at `offset` letters, in client pixels. */
export function caretAt(root: HTMLElement, offset: number, measure = (start: number, end: number) => boxes(rangeIn(root, start, end))): Box | null {
  const text = root.textContent ?? "";
  const around = lettersAround(text, offset);
  const letter = (part: [number, number] | null) => (part ? measure(...part).pop() ?? null : null);
  const caret = caretFromLetters(letter(around.before), letter(around.after));
  if (caret) return caret;
  // An empty line: below the last letter before it, at the start of the line.
  const box = root.getBoundingClientRect();
  const inner = contentBox(root, box);
  const above = text.slice(0, offset).replace(/\n+$/, "");
  const last = letter(lettersAround(text, above.length).before);
  const height = last?.height ?? inner.lineHeight ?? inner.height / Math.max(1, text.split("\n").length);
  const top = last ? last.top + (offset - above.length) * height : inner.top + offset * height;
  // A centred field (an answer on its button) starts an empty line in the middle.
  const left = inner.centred ? inner.left + inner.width / 2 - CARET_WIDTH / 2 : inner.left;
  return { left, top, width: CARET_WIDTH, height };
}

/** Where a click at a point puts the caret: in the row at its height, at the end
 * of a row it is right of; under the last row, after the last letter. `carets`
 * are the places of the caret after 0, 1, 2… letters. */
export function letterAt(carets: ReadonlyArray<Box | null>, x: number, y: number): number {
  const last = carets.length - 1;
  const bottom = Math.max(...carets.map((box) => (box ? box.top + box.height : -Infinity)));
  if (y > bottom) return last;
  let best = last;
  let nearest = [Infinity, Infinity];
  carets.forEach((box, index) => {
    if (!box) return;
    const off = [Math.max(box.top - y, y - box.top - box.height, 0), Math.abs(box.left - x)];
    if (off[0] < nearest[0] || (off[0] === nearest[0] && off[1] < nearest[1])) [best, nearest] = [index, off];
  });
  return best;
}

/** The field's box inside its padding, in window pixels (the field may be
 * drawn scaled), with its line height and whether its rows are centred. */
function contentBox(root: HTMLElement, box: DOMRect) {
  const style = getComputedStyle(root);
  const scale = root.offsetWidth > 0 ? box.width / root.offsetWidth : 1;
  const px = (value: string) => (Number.parseFloat(value) || 0) * scale;
  const [top, left, right] = [px(style.paddingTop), px(style.paddingLeft), px(style.paddingRight)];
  const lineHeight = Number.parseFloat(style.lineHeight);
  return {
    left: box.left + left,
    top: box.top + top,
    width: Math.max(0, box.width - left - right),
    height: Math.max(0, box.height - top),
    lineHeight: Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight * scale : undefined,
    centred: (root.style.textAlign || style.textAlign) === "center",
  };
}

/** Lines under the letters that an input method is still composing. */
export function compositionLines(root: HTMLElement, start: number, end: number): Box[] {
  return boxes(rangeIn(root, start, end)).map((box) => ({
    left: box.left,
    top: box.top + box.height - CARET_WIDTH,
    width: box.width,
    height: CARET_WIDTH,
  }));
}
