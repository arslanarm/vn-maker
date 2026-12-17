/** Geometry and styles of the editor's text field over the player's dialogue
 * text. The player reports the text rectangle normalized to the iframe; font
 * sizes, line height and baseline are already CSS pixels of that iframe. */

export interface StageFontFaces {
  regular: string | null;
  bold: string | null;
  italic: string | null;
  bold_italic: string | null;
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
  font: {
    family: string | null;
    color: string;
    size: number;
    line_height: number;
    ascent: number;
    descent: number;
    /** First baseline, from the top of `rect`. */
    baseline: number;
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

/** Style of the field's text block, relative to the iframe. The first baseline
 * lands on the player's: CSS centres the font's ascent + descent in the line
 * box. `fontBox` is what the browser measured for the loaded font
 * (`fontBoundingBoxAscent/Descent`); without it the player's metrics are used. */
export function stageTextStyle(
  metrics: StageTextMetrics,
  frame: { width: number; height: number },
  fontBox: { ascent: number; descent: number } = metrics.font,
) {
  const { font } = metrics;
  const cssBaseline = (font.line_height - fontBox.ascent - fontBox.descent) / 2 + fontBox.ascent;
  return {
    left: metrics.rect.x * frame.width,
    top: metrics.rect.y * frame.height + font.baseline - cssBaseline,
    width: metrics.wrap_width,
    fontSize: font.size,
    lineHeight: `${font.line_height}px`,
    color: font.color,
    // The player places letters one by one: no kerning, no ligatures.
    fontKerning: "none" as const,
    fontVariantLigatures: "none" as const,
    textRendering: "geometricPrecision" as const,
    whiteSpace: "pre-wrap" as const,
  };
}

/** Slope the player leans upright letters by when the font has no italic. */
const FAUX_ITALIC_DEGREES = (Math.atan(0.24) * 180) / Math.PI;

/** Style of one rich run inside that block. */
export function stageSpanStyle(span: StageTextSpan, fontSize: number) {
  const size = Math.max(1, Math.round((fontSize * span.size) / 100));
  const lines = [span.underline && "underline", span.strike && "line-through"].filter(Boolean);
  return {
    fontSize: size,
    // A bigger or smaller run must not move the baseline of its line.
    lineHeight: 0,
    fontWeight: span.bold && !span.faux_bold ? 700 : 400,
    fontStyle: span.italic
      ? span.faux_italic
        ? `oblique ${FAUX_ITALIC_DEGREES.toFixed(1)}deg`
        : "italic"
      : "normal",
    // The player fakes bold by drawing the letters twice, not by widening them.
    ...(span.faux_bold ? { textShadow: `${Math.max(0.5, size * 0.04)}px 0 0 currentColor` } : {}),
    ...(span.color ? { color: span.color } : {}),
    ...(lines.length > 0 ? { textDecoration: lines.join(" ") } : {}),
  };
}
