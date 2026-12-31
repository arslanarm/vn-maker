import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import {
  COALESCE_WINDOW_MS,
  HISTORY_LIMIT,
  History,
  diffSlices,
  slicesEqual,
  type SnapshotSlices,
} from "./history";

function projectWith(title: string, text = ""): Project {
  return {
    meta: {
      format_version: 2,
      title,
      start_scene: "start",
      variables: [{ id: "flag", kind: "bool", default: false }],
    },
    characters: {
      anna: { id: "anna", display_name: "Anna", expressions: { neutral: "assets/images/a.png" } },
    },
    scenes: {
      start: {
        id: "start",
        title,
        graph_pos: { x: 0, y: 0 },
        steps: [
          { type: "line", id: "s1", speaker: "anna", text },
          { type: "line", id: "s2", speaker: "", text: "second" },
        ],
        exit: { type: "end" },
      },
    },
  };
}

function themeWith(color: string) {
  return { theme_version: 3, dialogue: { text: { color } } };
}

function screensWith(helpTitle: string): Screens {
  return {
    screens_version: 1,
    help: [{ id: "h", title: helpTitle, rows: [{ keys: "H", action: "Hide" }] }],
  };
}

function slices(
  project: Project = projectWith("Start"),
  theme: SnapshotSlices["theme"] = null,
  screens: Screens | null = null,
): SnapshotSlices {
  return { project, theme, screens };
}

function setText(state: SnapshotSlices, text: string): SnapshotSlices {
  const project = structuredClone(state.project);
  const step = project.scenes.start.steps[0];
  if (step.type === "line") step.text = text;
  return { ...state, project };
}

function setThemeColor(state: SnapshotSlices, color: string): SnapshotSlices {
  return { ...state, theme: themeWith(color) };
}

describe("history diff", () => {
  it("finds leaf paths across project, theme and screens", () => {
    const before = slices(projectWith("Start"), themeWith("#ffffff"), screensWith("A"));
    const afterProject = structuredClone(before.project);
    const step = afterProject.scenes.start.steps[0];
    if (step.type === "line") step.text = "edited";
    const after: SnapshotSlices = {
      project: afterProject,
      theme: { ...before.theme, dialogue: { text: { color: "#000000" } } },
      screens: screensWith("B"),
    };
    const diff = diffSlices(before, after);
    expect(diff.structural).toBe(false);
    expect(diff.paths.sort()).toEqual(
      [
        "project.scenes.start.steps.0.text",
        "theme.dialogue.text.color",
        "screens.help.0.title",
      ].sort(),
    );
    expect(slicesEqual(before, before)).toBe(true);
    expect(slicesEqual(before, after)).toBe(false);
  });

  it("marks array length, replacement and key changes as structural", () => {
    const base = slices(projectWith("Start"));
    const added = structuredClone(base);
    added.project.scenes.start.steps.push({ type: "line", id: "s3", speaker: "", text: "x" });
    expect(diffSlices(base, added)).toMatchObject({ structural: true });
    const withTheme = { ...base, theme: themeWith("#ffffff") };
    expect(diffSlices(base, withTheme)).toMatchObject({ structural: true });
    const withScreens = { ...base, screens: screensWith("A") };
    expect(diffSlices(base, withScreens)).toMatchObject({ structural: true });
    const removedKey = { ...withTheme, theme: { theme_version: 3 } as unknown as SnapshotSlices["theme"] };
    expect(diffSlices(withTheme, removedKey)).toMatchObject({ structural: true });
  });

  it("treats reordered arrays as a change (multiple leaf paths)", () => {
    const before = slices(projectWith("Start"));
    const after = structuredClone(before);
    const steps = after.project.scenes.start.steps;
    steps.reverse();
    const diff = diffSlices(before, after);
    expect(diff.paths.length).toBeGreaterThan(1);
    expect(diff.structural).toBe(false);
  });
});

describe("History engine", () => {
  it("pushes, undoes and redoes immutable slice references", () => {
    const history = new History();
    const s0 = slices(projectWith("Start"));
    const s1 = setText(s0, "one");
    const s2 = setText(s1, "two");
    history.push(s0, s1, 0);
    history.push(s1, s2, 1000);
    expect(history.canUndo()).toBe(true);
    expect(history.canRedo()).toBe(false);
    expect(history.undo()).toBe(s1);
    expect(history.canRedo()).toBe(true);
    expect(history.undo()).toBe(s0);
    expect(history.undo()).toBeNull();
    expect(history.redo()).toBe(s1);
    expect(history.redo()).toBe(s2);
    expect(history.redo()).toBeNull();
    expect(s0.project.scenes.start.steps[0]).toMatchObject({ text: "" });
    expect(s1.project.scenes.start.steps[0]).toMatchObject({ text: "one" });
  });

  it("clears redo on a new edit and ignores no-op snapshots", () => {
    const history = new History();
    const s0 = slices(projectWith("Start"));
    const s1 = setText(s0, "one");
    const s2 = setThemeColor(s1, "#abcdef");
    history.push(s0, s1, 0);
    history.undo();
    expect(history.canRedo()).toBe(true);
    // No-op push keeps redo.
    history.push(s1, structuredClone(s1), 10);
    expect(history.canRedo()).toBe(true);
    history.push(s1, s2, 2000);
    expect(history.canRedo()).toBe(false);
    expect(history.canUndo()).toBe(true);
    // The new edit starts a branch at s1: undo restores s1, not the undone s0.
    expect(history.undo()).toBe(s1);
    expect(history.canUndo()).toBe(false);
    expect(history.redo()).toBe(s2);
  });

  it("coalesces the same leaf path within the 500 ms window and breaks on timeout", () => {
    const history = new History();
    let state = slices(projectWith("Start"));
    const start = state;
    history.push(state, (state = setText(state, "a")), 0);
    history.push(state, (state = setText(state, "ab")), COALESCE_WINDOW_MS - 1);
    history.push(state, (state = setText(state, "abc")), 2 * COALESCE_WINDOW_MS - 2);
    // Window is measured from the last edit in the group: all merge.
    expect(history.canUndo()).toBe(true);
    expect(history.undo()).toBe(start);
    expect(history.canUndo()).toBe(false);
    expect(history.redo()).toBe(state);

    const split = new History();
    let current = slices(projectWith("Start"));
    const first = current;
    split.push(current, (current = setText(current, "a")), 0);
    const afterFirstGroup = current;
    split.push(current, (current = setText(current, "ab")), COALESCE_WINDOW_MS + 1);
    expect(split.undo()).toBe(afterFirstGroup);
    expect(split.undo()).toBe(first);
  });

  it("coalesces a held group beyond the time window and ends on endGroup", () => {
    const history = new History();
    let state = slices(projectWith("Start"));
    const start = state;
    history.beginGroup();
    history.push(state, (state = setText(state, "a")), 0);
    history.push(state, (state = setText(state, "ab")), 5000);
    const afterHeld = state;
    history.endGroup();
    history.push(state, (state = setText(state, "abc")), 5100);
    // The held gesture stayed one step; the edit after endGroup is a new one.
    expect(history.undo()).toBe(afterHeld);
    expect(history.undo()).toBe(start);
  });

  it("does not coalesce different leaf paths or structural edits", () => {
    const history = new History();
    const s0 = slices(projectWith("Start"));
    const s1 = setText(s0, "a");
    const s2 = setThemeColor(s1, "#111111");
    history.push(s0, s1, 0);
    history.push(s1, s2, 10);
    expect(history.undo()).toBe(s1);
    expect(history.undo()).toBe(s0);

    const structural = new History();
    const p0 = slices(projectWith("Start"));
    const p1 = structuredClone(p0);
    p1.project.scenes.start.steps.push({ type: "line", id: "s3", speaker: "", text: "x" });
    const p2 = setText(p1, "a");
    structural.push(p0, p1, 0);
    structural.push(p1, p2, 10);
    expect(structural.undo()).toBe(p1);
    expect(structural.undo()).toBe(p0);
  });

  it("coalesces the first character typed into a missing optional field as one step", () => {
    const history = new History();
    const start = slices(projectWith("Start"), { theme_version: 3 } as unknown as SnapshotSlices["theme"]);
    const typedOne = {
      ...start,
      theme: { ...(start.theme as object), logo: "a" },
    } as SnapshotSlices;
    const typedTwo = {
      ...typedOne,
      theme: { ...(typedOne.theme as object), logo: "ab" },
    } as SnapshotSlices;
    history.push(start, typedOne, 0);
    history.push(typedOne, typedTwo, 100);
    expect(history.undo()).toBe(start);
    expect(history.canUndo()).toBe(false);
    expect(history.redo()).toBe(typedTwo);
  });

  it("drops a coalesced entry when typing is deleted back to the group start", () => {
    const history = new History();
    const start = slices(projectWith("Start"));
    const earlier = setThemeColor(start, "#123456");
    const typed = setText(earlier, "a");
    const deleted = setText(typed, "");
    history.push(start, earlier, 0);
    history.push(earlier, typed, 1000);
    history.push(typed, deleted, 1100);
    // The empty typing group is gone; only the earlier theme edit remains.
    expect(history.canUndo()).toBe(true);
    expect(history.undo()).toBe(start);
    expect(history.canUndo()).toBe(false);
  });

  it("joinNext makes the next typing in the same value one step, after a pause and a lost focus", () => {
    const history = new History();
    const start = slices(projectWith("Start"));
    const held = setText(start, "Mi");
    const typed = setText(held, "Mira");
    history.push(start, held, 0);
    history.joinNext();
    history.endGroup();
    history.push(held, typed, 60_000);
    // Typing then goes on as usual: within the window one step, later another.
    const more = setText(typed, "Mira!");
    const later = setText(more, "Mira!!");
    history.push(typed, more, 60_100);
    history.push(more, later, 70_000);
    expect(history.undo()).toBe(more);
    expect(history.undo()).toBe(start);
    expect(history.canUndo()).toBe(false);
  });

  it("joinNext never joins another value, nor typing after Undo or Save", () => {
    const start = slices(projectWith("Start"));
    const held = setText(start, "Mi");
    const other = new History();
    other.push(start, held, 0);
    other.joinNext();
    const coloured = setThemeColor(held, "#123456");
    other.push(held, coloured, 100);
    // The other edit used the join up: this one is a step of its own.
    other.push(coloured, setText(coloured, "Mira"), 5000);
    expect(other.undo()).toBe(coloured);
    expect(other.undo()).toBe(held);
    expect(other.undo()).toBe(start);

    const saved = new History();
    saved.push(start, held, 0);
    saved.joinNext();
    saved.endGroup();
    saved.dropJoin();
    saved.push(held, setText(held, "Mira"), 100);
    expect(saved.undo()).toBe(held);

    const undone = new History();
    const two = setText(held, "Mira");
    undone.push(start, held, 0);
    undone.push(held, two, 5000);
    undone.joinNext();
    expect(undone.undo()).toBe(held);
    undone.push(held, setText(held, "Mio"), 6000);
    expect(undone.undo()).toBe(held);
  });

  it("resets and caps history at 100 (oldest evicted)", () => {
    const history = new History();
    let state = slices(projectWith("Start"));
    const states: SnapshotSlices[] = [state];
    for (let i = 1; i <= HISTORY_LIMIT + 5; i += 1) {
      const next = setText(state, `v${i}`);
      history.push(state, next, i * 2000);
      states.push(next);
      state = next;
    }
    let undone = 0;
    while (history.canUndo()) {
      history.undo();
      undone += 1;
    }
    expect(undone).toBe(HISTORY_LIMIT);
    // 105 edits recorded; the 6 oldest entries were evicted, so the final undo
    // stops at state[5] rather than the original start.
    expect(history.redo()).toBe(states[6]);
    history.reset();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
  });

  it("respects a custom limit and starts a fresh group after reset", () => {
    const history = new History({ limit: 3 });
    let state = slices(projectWith("Start"));
    for (let i = 1; i <= 5; i += 1) {
      const next = setText(state, `v${i}`);
      history.push(state, next, i * 2000);
      state = next;
    }
    let count = 0;
    while (history.canUndo()) {
      history.undo();
      count += 1;
    }
    expect(count).toBe(3);
    history.reset();
    const fresh = slices(projectWith("Start"));
    history.push(fresh, setText(fresh, "fresh"), 0);
    expect(history.canUndo()).toBe(true);
  });

  describe("a window whose choices can be taken back", () => {
    const at = (color: string): SnapshotSlices => ({ project: projectWith("a"), theme: themeWith(color) as never, screens: null });

    it("makes one step of everything chosen in it, whenever it was", () => {
      const history = new History();
      history.push(at("#0"), at("#1"), 0);
      history.beginTrial();
      history.push(at("#1"), at("#2"), 10);
      history.endGroup();
      history.push(at("#2"), at("#3"), 10_000);
      history.endTrial();
      history.push(at("#3"), at("#4"), 10_010);
      expect(history.undo()).toEqual(at("#3"));
      expect(history.undo()).toEqual(at("#1"));
      expect(history.undo()).toEqual(at("#0"));
      expect(history.undo()).toBeNull();
    });

    it("cancelled, gives back Undo and Redo as they were, at the limit too", () => {
      const history = new History({ limit: 2 });
      for (const n of [0, 1, 2]) history.push(at(`#${n}`), at(`#${n + 1}`), n * 10_000);
      history.undo();
      history.push(at("#2"), at("#9"), 50_000);
      history.undo();
      history.beginTrial();
      history.push(at("#2"), at("#5"), 60_000);
      expect(history.canRedo()).toBe(false);
      history.push(at("#5"), at("#2"), 61_000);
      history.cancelTrial();
      expect(history.redo()).toEqual(at("#9"));
      expect(history.undo()).toEqual(at("#2"));
      expect(history.undo()).toEqual(at("#1"));
      expect(history.canUndo()).toBe(false);
    });

    it("closed by Undo, has nothing to go back to", () => {
      const history = new History();
      history.beginTrial();
      history.push(at("#1"), at("#2"), 0);
      expect(history.inTrial).toBe(true);
      history.undo();
      expect(history.inTrial).toBe(false);
      history.cancelTrial();
      expect(history.redo()).toEqual(at("#2"));
    });
  });
});
