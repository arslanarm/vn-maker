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
  const above = text.slice(0, offset).replace(/\n+$/, "");
  const last = letter(lettersAround(text, above.length).before);
  const height = last?.height ?? box.height / Math.max(1, text.split("\n").length);
  const top = last ? last.top + (offset - above.length) * height : box.top + offset * height;
  return { left: box.left, top, width: CARET_WIDTH, height };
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
