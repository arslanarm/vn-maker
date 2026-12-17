/** A line as letters with their formatting, for typing on the stage.
 *
 * The project keeps a line as text with rich tags (`{b}`, `{color=#f00}`,
 * `{w=0.5}`…). On the stage the author sees and edits only the letters; this
 * module turns one into the other and applies formatting to a range of
 * letters. Pure: no DOM, no store. Offsets count UTF-16 units, like the
 * browser's selection. */

export interface LetterStyle {
  b?: true;
  i?: true;
  u?: true;
  s?: true;
  color?: string;
  /** Percent of the line's letter size; nested sizes are multiplied out. */
  size?: number;
  font?: string;
  shake?: number;
  wave?: number;
  speed?: number;
}

export type StyleKey = keyof LetterStyle;

export interface RichDoc {
  text: string;
  /** One per UTF-16 unit of `text`. */
  styles: LetterStyle[];
  /** Pauses before the letter at `at`. */
  waits: Array<{ at: number; seconds: number }>;
}

export const DEFAULT_SHAKE = 8;
export const DEFAULT_WAVE = 10;

/** Order in which tags are opened, the outermost first. */
const ORDER: StyleKey[] = ["font", "size", "color", "speed", "shake", "wave", "b", "i", "u", "s"];
const FLAGS = new Set<StyleKey>(["b", "i", "u", "s"]);
const KNOWN = new Set<string>([...ORDER, "w"]);

const number = (raw: string | undefined): number | null => {
  if (raw === undefined) return null;
  const value = Number(raw.trim().replace(/%$/, ""));
  return Number.isFinite(value) ? value : null;
};

interface Frame {
  key: StyleKey;
  value: string | number | true;
}

function styleOf(stack: Frame[]): LetterStyle {
  const style: Record<string, unknown> = {};
  let size = 100;
  let sized = false;
  for (const frame of stack) {
    if (frame.key === "size") {
      sized = true;
      size *= (frame.value as number) / 100;
    } else style[frame.key] = frame.value;
  }
  if (sized) style.size = Math.round(size * 100) / 100;
  return style as LetterStyle;
}

interface Token {
  /** Source range. */
  start: number;
  end: number;
  kind: "letter" | "open" | "close" | "wait";
  letter?: string;
  frame?: Frame;
  seconds?: number;
}

/** Splits a line into letters and tags; null when it has something the stage
 * cannot show as formatting (an unknown or broken tag). */
function tokenize(source: string): Token[] | null {
  const tokens: Token[] = [];
  let at = 0;
  while (at < source.length) {
    const char = source[at];
    if (char !== "{") {
      tokens.push({ start: at, end: at + 1, kind: "letter", letter: char });
      at += 1;
      continue;
    }
    if (source[at + 1] === "{") {
      tokens.push({ start: at, end: at + 2, kind: "letter", letter: "{" });
      at += 2;
      continue;
    }
    const close = source.indexOf("}", at);
    const nextOpen = source.indexOf("{", at + 1);
    if (close < 0 || (nextOpen >= 0 && nextOpen < close)) return null;
    const body = source.slice(at + 1, close);
    const closing = body.startsWith("/");
    const [name, raw] = (closing ? body.slice(1) : body).split(/=(.*)/s, 2) as [string, string | undefined];
    if (!KNOWN.has(name)) return null;
    const token: Token = { start: at, end: close + 1, kind: closing ? "close" : "open" };
    if (name === "w") {
      const seconds = number(raw);
      if (closing || seconds === null) return null;
      token.kind = "wait";
      token.seconds = seconds;
    } else if (closing) {
      if (raw !== undefined) return null;
      token.frame = { key: name as StyleKey, value: true };
    } else {
      const key = name as StyleKey;
      let value: string | number | true = true;
      if (FLAGS.has(key)) {
        if (raw !== undefined) return null;
      } else if (key === "color" || key === "font") {
        if (!raw) return null;
        value = raw;
      } else if (key === "shake" || key === "wave") {
        const amount = raw === undefined ? (key === "shake" ? DEFAULT_SHAKE : DEFAULT_WAVE) : number(raw);
        if (amount === null) return null;
        value = amount;
      } else {
        const amount = number(raw);
        if (amount === null) return null;
        value = amount;
      }
      token.frame = { key, value };
    }
    tokens.push(token);
    at = close + 1;
  }
  return tokens;
}

/** The line as letters and formatting; null when it cannot be typed on the
 * stage (then the panel's text box edits it). */
export function parseLine(source: string): RichDoc | null {
  const tokens = tokenize(source);
  if (!tokens) return null;
  const stack: Frame[] = [];
  const doc: RichDoc = { text: "", styles: [], waits: [] };
  for (const token of tokens) {
    if (token.kind === "letter") {
      doc.text += token.letter;
      doc.styles.push(styleOf(stack));
    } else if (token.kind === "wait") {
      doc.waits.push({ at: doc.text.length, seconds: token.seconds! });
    } else if (token.kind === "open") {
      stack.push(token.frame!);
    } else {
      const index = stack.map((frame) => frame.key).lastIndexOf(token.frame!.key);
      // A closer without its opener, or one that would close across another
      // tag: the player reads those differently, so leave them to the panel.
      if (index < 0 || index !== stack.length - 1) return null;
      stack.pop();
    }
  }
  return doc;
}

const sameValue = (a: unknown, b: unknown) => a === b;

export function sameStyle(a: LetterStyle, b: LetterStyle): boolean {
  return ORDER.every((key) => sameValue(a[key], b[key]));
}

const formatNumber = (value: number) => String(Math.round(value * 100) / 100);

function openTag(key: StyleKey, value: unknown): string {
  if (FLAGS.has(key)) return `{${key}}`;
  if (key === "size") return `{size=${formatNumber(value as number)}%}`;
  if (key === "shake" && value === DEFAULT_SHAKE) return "{shake}";
  if (key === "wave" && value === DEFAULT_WAVE) return "{wave}";
  if (typeof value === "number") return `{${key}=${formatNumber(value)}}`;
  return `{${key}=${value as string}}`;
}

/** The line as written in the project. Tags are opened in a fixed order and
 * closed as late as they can be, so `{b}one {i}two{/i}{/b}` stays nested. */
export function writeLine(doc: RichDoc): string {
  const open: Array<{ key: StyleKey; value: unknown }> = [];
  let out = "";
  const waits = [...doc.waits].sort((a, b) => a.at - b.at);
  let nextWait = 0;
  const closeTo = (keep: number) => {
    while (open.length > keep) out += `{/${open.pop()!.key}}`;
  };
  for (let index = 0; index <= doc.text.length; index += 1) {
    const style = index < doc.text.length ? doc.styles[index] ?? {} : {};
    const wanted = ORDER.filter((key) => style[key] !== undefined).map((key) => ({ key, value: style[key] }));
    let keep = 0;
    while (keep < open.length && wanted.some((item) => item.key === open[keep].key && sameValue(item.value, open[keep].value))) keep += 1;
    closeTo(keep);
    while (nextWait < waits.length && waits[nextWait].at <= index) {
      out += `{w=${formatNumber(waits[nextWait].seconds)}}`;
      nextWait += 1;
    }
    if (index === doc.text.length) break;
    for (const item of wanted) {
      if (open.some((frame) => frame.key === item.key)) continue;
      out += openTag(item.key, item.value);
      open.push(item);
    }
    const letter = doc.text[index];
    out += letter === "{" ? "{{" : letter;
  }
  closeTo(0);
  return out;
}

/** Replace letters [start, end) with `insert`. New letters take the style of
 * the letter before them, or of the one after at the start of the line. */
export function replaceText(doc: RichDoc, start: number, end: number, insert: string): RichDoc {
  const from = Math.max(0, Math.min(start, doc.text.length));
  const to = Math.max(from, Math.min(end, doc.text.length));
  const like = doc.styles[from - 1] ?? doc.styles[to] ?? {};
  const shift = insert.length - (to - from);
  return {
    text: doc.text.slice(0, from) + insert + doc.text.slice(to),
    styles: [...doc.styles.slice(0, from), ...Array.from({ length: insert.length }, () => ({ ...like })), ...doc.styles.slice(to)],
    waits: doc.waits
      .filter((wait) => wait.at <= from || wait.at >= to)
      // A pause belongs to the letter after it.
      .map((wait) => (wait.at >= to ? { ...wait, at: wait.at + shift } : wait)),
  };
}

/** The edit that turns `before` into `after`. `caret` (where the caret is in
 * `after`) decides between equal answers, as in "aa" → "aaa". */
export function textEdit(before: string, after: string, caret = after.length): { start: number; end: number; insert: string } {
  const most = Math.min(before.length, after.length);
  let start = 0;
  const added = after.length - before.length;
  const prefixLimit = Math.min(most, Math.max(0, caret - Math.max(0, added)));
  while (start < prefixLimit && before[start] === after[start]) start += 1;
  let tail = 0;
  while (tail < most - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  // Never cut a pair of UTF-16 units (an emoji) in half.
  const low = (text: string, at: number) => at > 0 && at < text.length && /[\udc00-\udfff]/.test(text[at]);
  while (start > 0 && (low(before, start) || low(after, start))) start -= 1;
  while (tail > 0 && (low(before, before.length - tail) || low(after, after.length - tail))) tail -= 1;
  return { start, end: before.length - tail, insert: after.slice(start, after.length - tail) };
}

/** Bring the letters typed in the field into the line. */
export function retype(doc: RichDoc, text: string, caret?: number): RichDoc {
  if (text === doc.text) return doc;
  const edit = textEdit(doc.text, text, caret);
  return replaceText(doc, edit.start, edit.end, edit.insert);
}

export type StylePatch = { [K in StyleKey]?: LetterStyle[K] | null };

/** Set (or with `null` remove) formatting on letters [start, end). A letter
 * moves one way at a time: shaking replaces waving and the other way round. */
export function applyStyle(doc: RichDoc, start: number, end: number, patch: StylePatch): RichDoc {
  if (end <= start) return doc;
  return {
    ...doc,
    styles: doc.styles.map((style, index) => {
      if (index < start || index >= end) return style;
      const next: Record<string, unknown> = { ...style };
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === false) delete next[key];
        else next[key] = value;
      }
      if (patch.shake) delete next.wave;
      if (patch.wave) delete next.shake;
      if (next.size === 100) delete next.size;
      return next as LetterStyle;
    }),
  };
}

/** Formatting shared by every letter in [start, end): a value, `undefined`
 * when none has it, or "mixed". An empty range reads the letter before it. */
export function styleIn(doc: RichDoc, start: number, end: number): { [K in StyleKey]?: LetterStyle[K] | "mixed" } {
  const letters = end > start ? doc.styles.slice(start, end) : [doc.styles[start - 1] ?? doc.styles[start] ?? {}];
  const out: Record<string, unknown> = {};
  for (const key of ORDER) {
    const values = new Set(letters.map((style) => style[key]));
    if (values.size > 1) out[key] = "mixed";
    else {
      const [value] = values;
      if (value !== undefined) out[key] = value;
    }
  }
  return out;
}

/** Bold, italic…: on for all letters if any lacks it, otherwise off. */
export function toggleFlag(doc: RichDoc, start: number, end: number, key: "b" | "i" | "u" | "s"): RichDoc {
  const on = styleIn(doc, start, end)[key] === true;
  return applyStyle(doc, start, end, { [key]: on ? null : true });
}

/** A pause before the letter at `at` (seconds); 0 removes it. */
export function setWait(doc: RichDoc, at: number, seconds: number): RichDoc {
  const waits = doc.waits.filter((wait) => wait.at !== at);
  if (seconds > 0) waits.push({ at, seconds });
  return { ...doc, waits: waits.sort((a, b) => a.at - b.at) };
}

/** Enter: the line ends at `at` and the rest starts the next line. Spaces at
 * the cut are dropped from both lines. */
export function splitLine(doc: RichDoc, at: number): [RichDoc, RichDoc] {
  let left = at;
  while (left > 0 && doc.text[left - 1] === " ") left -= 1;
  let right = at;
  while (right < doc.text.length && doc.text[right] === " ") right += 1;
  return [
    { text: doc.text.slice(0, left), styles: doc.styles.slice(0, left), waits: doc.waits.filter((wait) => wait.at <= left) },
    {
      text: doc.text.slice(right),
      styles: doc.styles.slice(right),
      waits: doc.waits.filter((wait) => wait.at > right || (wait.at === right && right > left)).map((wait) => ({ ...wait, at: wait.at - right })),
    },
  ];
}

/** Runs of letters with the same formatting, for drawing the field. */
export function runsOf(doc: RichDoc): Array<{ start: number; end: number; style: LetterStyle }> {
  const runs: Array<{ start: number; end: number; style: LetterStyle }> = [];
  for (let index = 0; index < doc.text.length; index += 1) {
    const last = runs[runs.length - 1];
    if (last && sameStyle(last.style, doc.styles[index])) last.end = index + 1;
    else runs.push({ start: index, end: index + 1, style: doc.styles[index] });
  }
  return runs;
}

/** Where letter `offset` of the line is in its source: after the tags in front
 * of it, so text typed there takes the letter's own formatting. */
export function sourceOffset(source: string, offset: number): number {
  const tokens = tokenize(source);
  if (!tokens) return Math.min(offset, source.length);
  let letters = 0;
  for (const token of tokens) {
    if (token.kind !== "letter") continue;
    if (letters === offset) return token.start;
    letters += 1;
  }
  return source.length;
}

/** The other way round: how many letters come before `at` in the source. */
export function letterOffset(source: string, at: number): number {
  const tokens = tokenize(source);
  if (!tokens) return at;
  let letters = 0;
  for (const token of tokens) {
    if (token.start >= at) break;
    if (token.kind === "letter") letters += 1;
  }
  return letters;
}
