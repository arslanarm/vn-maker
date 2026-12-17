import { describe, expect, it } from "vitest";
import type { Step } from "../gen/Step";
import { groupMoments, isWaitStep, momentForStep, stepForMoment } from "./moments";

const line = (id: string) => ({ id, type: "line", text: "x" }) as Step;
const bg = (id: string) => ({ id, type: "background", asset: "a" }) as Step;
const choice = (id: string) => ({ id, type: "choice", options: [] }) as Step;
const hotspots = (id: string) => ({ id, type: "hotspots", complete: "all_required" }) as Step;
const jump = (id: string) => ({ id, type: "jump", to: "next" }) as Step;
const camera = (id: string, wait: boolean) => ({ id, type: "camera", wait }) as Step;

describe("step → moments", () => {
  it("groups setup steps with the waiting step that ends the moment", () => {
    const ms = groupMoments([bg("a"), line("b"), bg("c"), choice("d")]);
    expect(ms.map((m) => [m.start, m.end, m.waits])).toEqual([[0, 1, true], [2, 3, true]]);
    expect(ms[0].stepIds).toEqual(["a", "b"]);
  });
  it("turns a scene with no waiting step into one trailing moment", () => {
    const ms = groupMoments([bg("a"), bg("b")]);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ start: 0, end: 1, waits: false });
  });
  it("keeps trailing non-waiting steps after the last wait", () => {
    const ms = groupMoments([line("a"), bg("b")]);
    expect(ms.map((m) => [m.start, m.end, m.waits])).toEqual([[0, 0, true], [1, 1, false]]);
  });
  it("handles a choice as the last step", () => {
    const ms = groupMoments([bg("a"), choice("b")]);
    expect(ms.map((m) => m.end)).toEqual([1]);
  });
  it("makes every consecutive wait its own moment", () => {
    const ms = groupMoments([line("a"), line("b"), hotspots("c")]);
    expect(ms.map((m) => m.stepIds)).toEqual([["a"], ["b"], ["c"]]);
  });
  it("ends the moment at jumps and keeps empty scenes empty", () => {
    expect(groupMoments([bg("a"), jump("b"), line("c")]).map((m) => m.stepIds)).toEqual([["a", "b"], ["c"]]);
    expect(groupMoments([])).toEqual([]);
  });
  it("treats camera wait as a wait and camera without wait as setup", () => {
    expect(isWaitStep(camera("a", true))).toBe(true);
    expect(isWaitStep(camera("b", false))).toBe(false);
    expect(groupMoments([bg("a"), camera("b", false), camera("c", true)])).toHaveLength(1);
  });
  it("maps moments and steps both ways, including out-of-range fallbacks", () => {
    const ms = groupMoments([bg("a"), line("b"), bg("c"), line("d")]);
    expect(momentForStep(ms, 0)).toBe(0);
    expect(momentForStep(ms, 1)).toBe(0);
    expect(momentForStep(ms, 3)).toBe(1);
    expect(stepForMoment(ms, 0)).toBe(1);
    expect(stepForMoment(ms, 1)).toBe(3);
    expect(stepForMoment(ms, 99)).toBe(3);
    expect(stepForMoment([], 0)).toBe(0);
    expect(momentForStep([], 0)).toBe(-1);
  });
});
