/** One line of a wheel that counts in lines (`deltaMode` 1: Firefox with an
 * ordinary mouse). Three lines a notch then turn as far as Chrome's 120 px. */
export const WHEEL_LINE_PX = 40;

/** How far a wheel turn goes in pixels, whatever unit the mouse reports.
 * `page` is the visible size of what scrolls, for a turn counted in pages. */
export function wheelPixels(delta: number, deltaMode: number, page: number): number {
  if (deltaMode === 1) return delta * WHEEL_LINE_PX;
  if (deltaMode === 2) return delta * page;
  return delta;
}
