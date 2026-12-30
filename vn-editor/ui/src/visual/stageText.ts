/** Geometry and styles of the editor's text field over the player's dialogue
 * text. The player reports the text rectangle normalized to the iframe; font
 * sizes, line height and baseline are CSS pixels of the player's own window,
 * which the stage may show scaled (`StageFrame.scale`). */

import type { StageFrame } from "./gameFrame";

export interface StageFontFaces {
  regular: string | null;
  bold: string | null;
  italic: string | null;
  bold_italic: string | null;
  /** Fonts the player takes a letter from when these lack it, in order.
   * Missing from players that leave such a letter blank. */
  fallbacks?: string[];
}

export interface StageTextSpan {
  /** Character range in the text without tags. */
  start: number;
  end: number;
  bold: boolean;
  italic: boolean;
  /** The font has no such face: the player fakes it. */
  faux_bold: boolean;
  faux_italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string | null;
  /** Percent of the line's letter size. */
  size: number;
  font: string | null;
}

export interface StageTextMetrics {
  rect: { x: number; y: number; w: number; h: number };
  name_rect: { x: number; y: number; w: number; h: number } | null;
  wrap_width: number;
  hidden: boolean;
  /** The line as written, with its rich tags. */
  source: string;
  /** ADV quotes the player draws around a spoken line (not part of it).
   * Missing from players before R6. */
  quote_open?: string;
  quote_close?: string;
  /** A choice answer or caption: the rows are centred top to bottom in
   * `rect`; `center` also centres every row in its width. */
  align?: "left" | "center" | "right";
  choice?: number;
  /** An answer: the whole choice is too long for the screen, so the player
   * drew all its letters smaller than the theme's. Missing from players whose
   * answer buttons don't grow. */
  crowded?: boolean;
  font: {
    family: string | null;
    color: string;
    size: number;
    line_height: number;
    ascent: number;
    descent: number;
    /** First baseline, from the top of `rect`. */
    baseline: number;
    /** Extra space between letters, in window pixels (captions). */
    letter_spacing?: number;
    name_size: number;
    name_line_height: number;
  };
  /** Ask the player for its bytes with `StageClient.font`. */
  font_file: string;
  font_faces: Record<"dialogue" | "name" | "ui", StageFontFaces>;
  /** The player's own line breaks. */
  lines: Array<{ start: number; end: number; width: number }>;
  spans: StageTextSpan[];
}

/** How many times bigger to lay the field out, before scaling it back down.
 * WebKitGTK rounds every letter's advance to a whole pixel: a line drifts by up
 * to 20 px and wraps elsewhere. Enlarged, that rounding is a hundredth of a
 * pixel. Browsers that place letters exactly (Chromium) stay at 1, where their
 * letters sit closest to the player's. Call it after the font has loaded. */
export function stageTextZoom(element: HTMLElement, fontFamily: string, fontSize: number): number {
  const probe = element.ownerDocument.createElement("span");
  const width = (zoom: number) => {
    probe.style.cssText =
      "position:absolute;visibility:hidden;white-space:pre;font-kerning:none;text-rendering:geometricPrecision";
    probe.style.fontFamily = fontFamily;
    probe.style.fontSize = `${fontSize * zoom}px`;
    return probe.getBoundingClientRect().width / zoom;
  };
  const sample = "aeinorst";
  element.append(probe);
  const drift = Math.max(
    ...[...sample].map((letter) => {
      probe.textContent = letter.repeat(20);
      return Math.abs(width(1) - width(ROUNDED_TEXT_ZOOM)) / 20;
    }),
  );
  probe.remove();
  return drift > 0.05 ? ROUNDED_TEXT_ZOOM : 1;
}

const ROUNDED_TEXT_ZOOM = 32;

/** Distance from the top of a laid out text block to its first baseline.
 * Browsers round the line box each in their own way, so measure it rather than
 * calculate it. Call it after the field's font has loaded. */
/** Where the letters start inside a block from `stageTextStyle`: its
 * whole-pixel place plus the padding that carries the rest. */
export function letterOrigin(style: { left: number; top: number; paddingLeft: number; paddingTop: number }, zoom = 1, scale = 1) {
  return { left: style.left + (style.paddingLeft * scale) / zoom, top: style.top + (style.paddingTop * scale) / zoom };
}

/** The first baseline from the top of the block's letters (padding left out),
 * in the player's pixels. */
export function measureFirstBaseline(element: HTMLElement, padding = 0, scale = 1): number {
  const probe = element.ownerDocument.createElement("span");
  probe.style.cssText = "display:inline-block;width:0;height:0";
  element.prepend(probe);
  const baseline = (probe.getBoundingClientRect().bottom - element.getBoundingClientRect().top) / scale - padding;
  probe.remove();
  return baseline;
}

/** Style of the field's text block, relative to the iframe. Apply it, then
 * apply it again with the block's own `measureFirstBaseline`: its first
 * baseline then lands on the player's. Without a measurement the place is an
 * estimate (off by up to two pixels).
 *
 * An answer (`align: "center"`) is centred on its button the way the player
 * does it: each row in the middle, and the rows together in the middle top
 * to bottom. `rows` is how many the field shows now; the player measured
 * `metrics.lines.length` of them. */
export function stageTextStyle(
  metrics: StageTextMetrics,
  frame: Omit<StageFrame, "scale"> & { scale?: number },
  measuredBaseline?: number,
  zoom = 1,
  rows?: number,
) {
  const { font } = metrics;
  // Letters are laid out in the player's pixels (times `zoom`), so rows break
  // where the player breaks them; the transform brings them to the stage's size.
  const scale = frame.scale ?? 1;
  const grow = zoom / scale;
  const cssBaseline =
    measuredBaseline ?? (font.line_height - font.ascent - font.descent) / 2 + font.ascent;
  const aligned = metrics.align;
  const centred = aligned === "center";
  const left = centred
    ? (metrics.rect.x + metrics.rect.w / 2) * frame.width - (metrics.wrap_width * scale) / 2
    : metrics.rect.x * frame.width;
  const shown = Math.max(1, metrics.lines.length);
  const moved = aligned !== undefined && rows !== undefined ? ((shown - rows) * font.line_height) / 2 : 0;
  const top = metrics.rect.y * frame.height + (font.baseline - cssBaseline + moved) * scale;
  // The box sits on whole pixels and the rest of the way is padding inside it:
  // WebKitGTK draws a scaled box from a whole pixel, which put every letter
  // about 0.3 px off the player's. The letters land on the exact place.
  const x = Math.floor(left);
  const y = Math.floor(top);
  return {
    left: x,
    top: y,
    paddingLeft: (left - x) * grow,
    paddingTop: (top - y) * grow,
    boxSizing: "content-box" as const,
    width: metrics.wrap_width * zoom,
    fontSize: font.size * zoom,
    lineHeight: `${font.line_height * zoom}px`,
    ...(grow === 1 ? {} : { transform: `scale(${1 / grow})`, transformOrigin: "0 0" }),
    color: font.color,
    // The player places letters one by one: no kerning, no ligatures.
    fontKerning: "none" as const,
    fontVariantLigatures: "none" as const,
    textRendering: "geometricPrecision" as const,
    // Spaces where a row wraps (or ends) hang outside it: the player leaves them
    // out of the row's width when it centres an answer.
    whiteSpace: "pre-wrap" as const,
    ...(aligned ? { textAlign: aligned } : {}),
    ...(font.letter_spacing ? { letterSpacing: `${font.letter_spacing * zoom}px` } : {}),
  };
}

/** Style of one rich run inside that block; `fontSize` is the player's
 * (`metrics.font.size`), `zoom` the block's. */
export function stageSpanStyle(span: StageTextSpan, fontSize: number, zoom = 1) {
  const size = Math.max(1, Math.round((fontSize * span.size) / 100));
  const lines = [span.underline && "underline", span.strike && "line-through"].filter(Boolean);
  return {
    fontSize: size * zoom,
    // A bigger or smaller run must not move the baseline of its line.
    lineHeight: 0,
    fontWeight: span.bold && !span.faux_bold ? 700 : 400,
    // Without an italic face the browser slants the letters about as much as the
    // player does (0.25 against 0.24). `oblique 13.5deg` would not slant at all.
    fontStyle: span.italic ? "italic" : "normal",
    // The player fakes bold by drawing the letters twice, not by widening them.
    ...(span.faux_bold ? { textShadow: `${Math.max(0.5, size * 0.04) * zoom}px 0 0 currentColor` } : {}),
    ...(span.color ? { color: span.color } : {}),
    ...(lines.length > 0 ? { textDecoration: lines.join(" ") } : {}),
  };
}
