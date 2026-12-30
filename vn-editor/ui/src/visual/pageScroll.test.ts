import { describe, expect, it } from "vitest";
import { onPage, revealShift } from "./pageScroll";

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
});
