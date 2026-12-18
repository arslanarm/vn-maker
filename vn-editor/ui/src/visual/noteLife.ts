/** How long a note on the stage stays ("Answer removed. Undo", "Changed in
 * every scene. Undo", …). It must stay long enough to reach its button. */

/** A note never goes before this. */
export const NOTE_MIN_MS = 8_000;
/** With nothing else happening, a note goes after this. */
export const NOTE_IDLE_MS = 20_000;

export type NoteLife = {
  /** Time since the note appeared. */
  elapsed: number;
  /** The author did something else since: an edit, another selection, another moment. */
  acted: boolean;
  /** Undo or redo ran: the note speaks of a change that is no longer there. */
  undone: boolean;
  /** The pointer is over the note, or the focus is in it. */
  held: boolean;
};

export function noteGone({ elapsed, acted, undone, held }: NoteLife): boolean {
  if (undone) return true;
  if (held) return false;
  if (elapsed < NOTE_MIN_MS) return false;
  return acted || elapsed >= NOTE_IDLE_MS;
}
