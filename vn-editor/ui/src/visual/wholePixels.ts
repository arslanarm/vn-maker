// «Сдвиг» / "Shift" of a `positioning` is whole pixels (#43fneev6): the field
// shows it rounded, and drags, arrow keys and typing write integers. A value an
// old project saved with a fraction is only shown rounded; nothing rewrites it
// until the author edits it.

/** Rounded to a whole pixel, never `-0`. */
export function wholePixels(value: number): number {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  return rounded === 0 ? 0 : rounded;
}

/** The shift of a 9-point placement: `…positioning.offset` or one of its `.x`/`.y`. */
export function isShiftPath(path: string): boolean {
  return /(^|[._])positioning\.offset(\.[xy])?$/.test(path);
}

/**
 * What the «Сдвиг» X/Y fields show for a stored shift, and the shift an edit of
 * one axis writes: the edited axis becomes whole, the other keeps its stored
 * number byte for byte.
 */
export function shownShift(stored: { x?: number; y?: number }): { x: number; y: number } {
  return { x: wholePixels(stored.x ?? 0), y: wholePixels(stored.y ?? 0) };
}

export function editShift(stored: { x?: number; y?: number }, axis: "x" | "y", typed: number): { x: number; y: number } {
  return { x: stored.x ?? 0, y: stored.y ?? 0, [axis]: wholePixels(typed) } as { x: number; y: number };
}
