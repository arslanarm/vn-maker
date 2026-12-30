import { describe, expect, it } from "vitest";
import { armEdges, edgeSpeed, onPage, revealShift } from "./pageScroll";

const span = { top: 90, bottom: 780 };

describe("the page of a narrow window", () => {
  it("scrolls no further than what is to be shown needs", () => {
    expect(revealShift({ top: 100, bottom: 300 }, span)).toBe(0);
    expect(revealShift({ top: 40, bottom: 300 }, span)).toBe(-50);
    expect(revealShift({ top: 700, bottom: 800 }, span)).toBe(20);
    // Higher than the page: its top.
    expect(revealShift({ top: 200, bottom: 1200 }, span)).toBe(110);
  });

  it("is only between the bars, and everywhere in a wider window", () => {
    expect([89, 90, 780, 781].map((y) => onPage(y, span))).toEqual([false, true, true, false]);
    expect(onPage(5, null)).toBe(true);
  });

  it("scrolls under what is carried at an edge, faster nearer to it", () => {
    const armed = { top: true, bottom: true };
    expect(edgeSpeed(400, span, armed)).toBe(0);
    expect(edgeSpeed(138, span, armed)).toBe(0);
    expect(edgeSpeed(114, span, armed)).toBe(-450);
    expect(edgeSpeed(90, span, armed)).toBe(-900);
    expect(edgeSpeed(20, span, armed)).toBe(-900);
    expect(edgeSpeed(756, span, armed)).toBe(450);
    expect(edgeSpeed(800, span, armed)).toBe(900);
  });

  it("does not scroll at the edge a drag began at until it has left it", () => {
    let armed = armEdges({ top: false, bottom: false }, 760, span);
    expect(armed).toEqual({ top: true, bottom: false });
    expect(edgeSpeed(770, span, armed)).toBe(0);
    armed = armEdges(armed, 700, span);
    expect(edgeSpeed(armed.bottom ? 770 : 0, span, armed)).toBeGreaterThan(0);
    // Straight over the bar next to it: that is where it is taken.
    expect(armEdges({ top: false, bottom: false }, 80, span).top).toBe(true);
  });
});
