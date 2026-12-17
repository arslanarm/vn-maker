import { describe, expect, it } from "vitest";
import {
  arrangeNodes,
  isBackEdge,
  isUnplaced,
  layoutPositions,
  storyOrderedIds,
} from "./layout";

const edges = [
  { id: "a:choice:0", source: "a", target: "b" },
  { id: "a:choice:1", source: "a", target: "c" },
  { id: "b:goto", source: "b", target: "c" },
];

describe("graph layout", () => {
  it("lays nodes out deterministically from left to right", () => {
    const first = layoutPositions(["a", "b", "c"], edges);
    const second = layoutPositions(["c", "b", "a"], [...edges].reverse());
    expect(first).toEqual(second);
    expect(first.a.x).toBeLessThan(first.b.x);
    expect(first.b.x).toBeLessThan(first.c.x);
  });

  it("treats only the format default (0, 0) as unplaced", () => {
    expect(isUnplaced({ x: 0, y: 0 })).toBe(true);
    expect(isUnplaced({ x: 0.5, y: 0 })).toBe(false);
    expect(isUnplaced({ x: 0, y: 10 })).toBe(false);
  });

  it("keeps manual positions and fills the rest", () => {
    const positions = arrangeNodes(
      [
        { id: "a", position: { x: 0, y: 0 }, manual: false },
        { id: "b", position: { x: 400, y: 120 }, manual: true },
        { id: "c", position: { x: 0, y: 0 }, manual: false },
      ],
      edges,
    );
    expect(positions.b).toEqual({ x: 400, y: 120 });
    expect(positions.a.x).toBeLessThan(positions.c.x);
  });

  it("orders the story from the start scene before disconnected scenes", () => {
    expect(storyOrderedIds(["z", "a", "m"], edges, "m")).toEqual(["m", "a", "z"]);
    expect(storyOrderedIds(["z", "a", "m"], edges)).toEqual(["a", "m", "z"]);
    // layoutPositions accepts the start scene and keeps determinism.
    const positions = layoutPositions(["a", "b", "c"], edges, "a");
    expect(positions.a.x).toBeLessThan(positions.b.x);
    expect(positions.b.x).toBeLessThan(positions.c.x);
  });

  it("marks backward edges and self-loops, not forward ones", () => {
    expect(isBackEdge({ x: 0, y: 0 }, { x: 200, y: 0 })).toBe(false);
    expect(isBackEdge({ x: 200, y: 0 }, { x: 0, y: 0 })).toBe(true);
    expect(isBackEdge({ x: 10, y: 10 }, { x: 10, y: 10 })).toBe(true);
  });
});
