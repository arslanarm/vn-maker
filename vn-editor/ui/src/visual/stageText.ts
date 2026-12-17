/** Geometry for the Editor v2 stage text overlay.
 * The player reports the dialogue text rect normalized to the iframe, while
 * wrap width and font sizes/line heights are already CSS pixels for the
 * current player window/scale. The editor maps the normalized rect onto the
 * iframe CSS box and reuses the font metrics as-is (no base-1280 rescaling). */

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
