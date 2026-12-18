import { describe, expect, it } from "vitest";
import { ease, msOfSeconds, pacePath, playhead, progressAt, scrubLabel, secondsOf, stepTime, timeAt, timeAtPointer } from "./scrub";

describe("ease", () => {
  it("matches the player's quadratic curves", () => {
    expect(ease("linear", 0.25)).toBe(0.25);
    expect(ease("ease_in", 0.5)).toBe(0.25);
    expect(ease("ease_out", 0.5)).toBe(0.75);
    expect(ease("ease_in_out", 0.25)).toBe(0.125);
    expect(ease("ease_in_out", 0.75)).toBe(0.875);
    for (const pace of ["linear", "ease_in", "ease_out", "ease_in_out"] as const) {
      expect(ease(pace, 0)).toBe(0);
      expect(ease(pace, 1)).toBe(1);
      expect(ease(pace, -3)).toBe(0);
      expect(ease(pace, 9)).toBe(1);
    }
  });
  it("draws each curve from the bottom left to the top right", () => {
    const path = pacePath("ease_in", 28, 14, 4);
    expect(path.startsWith("M0 14")).toBe(true);
    expect(path.endsWith("L28 0")).toBe(true);
    expect(pacePath("linear", 28, 14, 2)).toBe("M0 14 L14 7 L28 0");
  });
});

describe("scrub time ↔ progress", () => {
  it("maps both ways and stays inside the effect", () => {
    expect(progressAt(330, 600)).toBeCloseTo(0.55, 9);
    expect(timeAt(0.55, 600)).toBe(330);
    expect(progressAt(-10, 600)).toBe(0);
    expect(progressAt(900, 600)).toBe(1);
    expect(timeAt(2, 600)).toBe(600);
    expect(timeAt(Number.NaN, 600)).toBe(0);
  });
  it("shows an instant effect as finished", () => {
    expect(progressAt(0, 0)).toBe(1);
    expect(timeAt(0.5, 0)).toBe(0);
  });
  it("follows the pointer over the bar", () => {
    expect(timeAtPointer(150, 100, 200, 600)).toBe(150);
    expect(timeAtPointer(50, 100, 200, 600)).toBe(0);
    expect(timeAtPointer(400, 100, 200, 600)).toBe(600);
  });
  it("steps by 1/20 or a quarter with the arrow keys", () => {
    expect(stepTime(300, 600, 1, false)).toBe(330);
    expect(stepTime(300, 600, -1, true)).toBe(150);
    expect(stepTime(590, 600, 1, true)).toBe(600);
  });
});

describe("playing", () => {
  it("runs from where the knob was and stops at the end", () => {
    expect(playhead(100, 200, 600, false)).toEqual({ timeMs: 300, ended: false });
    expect(playhead(100, 900, 600, false)).toEqual({ timeMs: 600, ended: true });
  });
  it("loops when asked", () => {
    expect(playhead(0, 700, 600, true)).toEqual({ timeMs: 100, ended: false });
  });
});

describe("labels and seconds", () => {
  it("reads like the design", () => {
    expect(scrubLabel(330, 600)).toBe("0.33 / 0.60");
    expect(scrubLabel(330, 600, "ru")).toBe("0,33 / 0,60");
  });
  it("turns milliseconds into seconds and back, within 0..5 s", () => {
    expect(secondsOf(600)).toBe(0.6);
    expect(secondsOf(undefined)).toBe(0);
    expect(msOfSeconds(0.65)).toBe(650);
    expect(msOfSeconds(9)).toBe(5000);
    expect(msOfSeconds(-1)).toBe(0);
  });
});
