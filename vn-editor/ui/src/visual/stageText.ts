/** Prototype geometry for the Editor v2 stage text overlay (R1 spike).
 * The player reports the dialogue text rect (normalized), wrap width and font
 * metrics in its 1280x720 layout units; the editor scales them into the iframe
 * CSS box and draws a contenteditable field at exactly that rectangle. */

export interface StageTextMetrics {
  rect: { x: number; y: number; w: number; h: number };
  name_rect?: { x: number; y: number; w: number; h: number } | null;
  wrap_width: number;
  font: {
    family: string | null;
    size: number;
    line_height: number;
    name_size: number;
    name_line_height: number;
  };
}

export interface StageTextStyle {
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  wrapWidth: number;
}

/** Place player text metrics in the preview's CSS box. The player reports the
 * rect normalized to the iframe, while font sizes, line heights and wrap width
 * are already CSS pixels for the current window/scale (not base 1280 px). */
export function stageTextStyle(
  metrics: StageTextMetrics,
  frame: { width: number; height: number },
): StageTextStyle {
  return {
    left: metrics.rect.x * frame.width,
    top: metrics.rect.y * frame.height,
    width: metrics.rect.w * frame.width,
    height: metrics.rect.h * frame.height,
    fontSize: metrics.font.size,
    lineHeight: metrics.font.line_height,
    wrapWidth: metrics.wrap_width,
  };
}

export interface RenderedTextBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Signed drift between the editor's rendered text box and the player's. */
export function textOverlayDrift(expected: RenderedTextBox, rendered: RenderedTextBox) {
  return {
    dx: rendered.x - expected.x,
    dy: rendered.y - expected.y,
    dw: rendered.w - expected.w,
    dh: rendered.h - expected.h,
  };
}
