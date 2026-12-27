/** How long a note on the stage stays ("Answer “Yes” removed. Undo", "Changed in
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

export type NoteState = {
  snapshot?: { project: unknown; theme: unknown; screens: unknown } | null;
  visualSelectedId: string | null;
  sceneId: string | null;
};

/** A real author action closes the note after its minimum life. A snapshot
 * refresh that only carries new validation issues is not an author action. */
export function noteActionHappened(start: NoteState, current: NoteState): boolean {
  if (start.visualSelectedId !== current.visualSelectedId || start.sceneId !== current.sceneId) {
    return true;
  }
  const before = start.snapshot;
  const after = current.snapshot;
  if (!before || !after) return before !== after;
  return (
    before.project !== after.project ||
    before.theme !== after.theme ||
    before.screens !== after.screens
  );
}
