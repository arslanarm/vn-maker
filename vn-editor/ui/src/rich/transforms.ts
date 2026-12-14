export interface RichTransformResult {
  value: string;
  start: number;
  end: number;
}

export interface RichTagSpec {
  /** Tag name used for matching closing tags and unwrapping. */
  name: string;
  /** Opening tag source, e.g. `{b}` or `{color=#ff0000}`. */
  open: string;
  /** Closing tag source, e.g. `{/b}`. */
  close: string;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function openingPattern(name: string): RegExp {
  return new RegExp(`\\{${escapeRegExp(name)}(?:=[^}]*)?\\}$`);
}

function wrappedPattern(spec: RichTagSpec): RegExp {
  return new RegExp(
    `^\\{${escapeRegExp(spec.name)}(?:=[^}]*)?\\}([\\s\\S]*)\\{/${escapeRegExp(spec.name)}\\}$`,
  );
}

/**
 * Wrap or unwrap the selection with a rich-text tag. Pure; used by the toolbar
 * and keyboard shortcuts. Unwrapping handles a selected wrapped span as well as
 * tags immediately surrounding the selection.
 */
export function toggleTag(
  value: string,
  start: number,
  end: number,
  spec: RichTagSpec,
): RichTransformResult {
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  const selected = value.slice(from, to);

  if (selected) {
    const whole = wrappedPattern(spec).exec(selected);
    if (whole) {
      const inner = whole[1];
      const next = value.slice(0, from) + inner + value.slice(to);
      return { value: next, start: from, end: from + inner.length };
    }
  }

  const before = value.slice(0, from);
  const after = value.slice(to);
  const openMatch = openingPattern(spec.name).exec(before);
  if (openMatch && after.startsWith(spec.close)) {
    const openLen = openMatch[0].length;
    const next =
      before.slice(0, before.length - openLen) +
      selected +
      after.slice(spec.close.length);
    return { value: next, start: from - openLen, end: to - openLen };
  }

  const next =
    before + spec.open + selected + spec.close + after;
  const innerStart = from + spec.open.length;
  return { value: next, start: innerStart, end: innerStart + selected.length };
}

export function simpleTag(name: "b" | "i" | "u" | "s"): RichTagSpec {
  return { name, open: `{${name}}`, close: `{/${name}}` };
}

export function valueTag(name: string, value: string): RichTagSpec {
  return { name, open: `{${name}=${value}}`, close: `{/${name}}` };
}

export function colorTag(color: string): RichTagSpec {
  return valueTag("color", color);
}

export function sizeTag(size: number): RichTagSpec {
  return valueTag("size", `${Math.round(size)}%`);
}

export function fontTag(font: string): RichTagSpec {
  return valueTag("font", font);
}

export function speedTag(speed: number): RichTagSpec {
  const rounded = Math.round(speed * 100) / 100;
  return valueTag("speed", String(rounded));
}

export function shakeTag(strength: number): RichTagSpec {
  return valueTag("shake", String(Math.round(strength)));
}

export function waveTag(strength: number): RichTagSpec {
  return valueTag("wave", String(Math.round(strength)));
}

export function waitTag(seconds: number): string {
  const rounded = Math.round(seconds * 100) / 100;
  return `{w=${rounded}}`;
}

/** Insert a zero-width `{w=...}` tag at the caret (or replace selection). */
export function insertWait(value: string, start: number, end: number, seconds: number): RichTransformResult {
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  const tag = waitTag(seconds);
  const next = value.slice(0, from) + tag + value.slice(to);
  const caret = from + tag.length;
  return { value: next, start: caret, end: caret };
}
