import { describe, expect, it } from "vitest";
import { NOTE_IDLE_MS, NOTE_MIN_MS, noteActionHappened, noteGone } from "./noteLife";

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

describe("a note's author action", () => {
  const base = {
    visualSelectedId: "game.choice.0",
    sceneId: "rooftop",
    snapshot: { project: { id: "p" }, theme: { id: "t" }, screens: null },
  };

  it("ignores a validation refresh with the same project, theme and screens", () => {
    const validated = { ...base, snapshot: { ...base.snapshot, issues: ["new issue"] } };
    expect(noteActionHappened(base, validated)).toBe(false);
  });

  it("counts a selection, scene or content change", () => {
    expect(noteActionHappened(base, { ...base, visualSelectedId: null })).toBe(true);
    expect(noteActionHappened(base, { ...base, sceneId: "hallway" })).toBe(true);
    expect(noteActionHappened(base, { ...base, snapshot: { ...base.snapshot, project: { id: "p2" } } })).toBe(true);
    expect(noteActionHappened(base, { ...base, snapshot: { ...base.snapshot, theme: { id: "t2" } } })).toBe(true);
  });
});
