import { describe, expect, it } from "vitest";
import { NOTE_IDLE_MS, NOTE_MIN_MS, noteGone } from "./noteLife";

const life = (over: Partial<Parameters<typeof noteGone>[0]>) =>
  noteGone({ elapsed: 0, acted: false, undone: false, held: false, ...over });

describe("a note on the stage", () => {
  it("stays at least 8 s, even if the author goes on", () => {
    expect(life({ elapsed: NOTE_MIN_MS - 1, acted: true })).toBe(false);
  });

  it("goes with the next action after that", () => {
    expect(life({ elapsed: NOTE_MIN_MS, acted: true })).toBe(true);
    expect(life({ elapsed: NOTE_MIN_MS + 5_000 })).toBe(false);
  });

  it("goes after a while when nothing happens", () => {
    expect(life({ elapsed: NOTE_IDLE_MS })).toBe(true);
  });

  it("stays while the pointer or the focus is on it", () => {
    expect(life({ elapsed: NOTE_IDLE_MS * 3, acted: true, held: true })).toBe(false);
  });

  it("goes at once after Undo or Redo", () => {
    expect(life({ elapsed: 10, undone: true })).toBe(true);
    expect(life({ elapsed: 10, undone: true, held: true })).toBe(true);
  });
});
