import { describe, expect, it } from "vitest";
import { barPlace, nearestStep, SPEEDS, STRENGTH } from "./stageFormatModel";

describe("named steps", () => {
  it("shows the step nearest to a written value", () => {
    expect(nearestStep(SPEEDS, 1)).toBe("normal");
    expect(nearestStep(SPEEDS, 0.25)).toBe("slow");
    expect(nearestStep(SPEEDS, 3)).toBe("veryFast");
    expect(nearestStep(SPEEDS, 1.25)).toBe("normal");
    expect(nearestStep(STRENGTH.shake, 8)).toBe("medium");
    expect(nearestStep(STRENGTH.shake, 25)).toBe("strong");
    expect(nearestStep(STRENGTH.wave, 1)).toBe("weak");
  });

  it("keeps the steps inside the player's limits", () => {
    for (const step of SPEEDS) {
      expect(step.value).toBeGreaterThanOrEqual(0.25);
      expect(step.value).toBeLessThanOrEqual(4);
    }
    for (const step of STRENGTH.shake) expect(step.value).toBeLessThanOrEqual(25);
    for (const step of STRENGTH.wave) expect(step.value).toBeLessThanOrEqual(50);
  });
});

describe("the formatting bar's place", () => {
  const stage = { width: 1000, height: 560 };
  const bar = { width: 300, height: 32 };

  it("is centred on the selection, above the box", () => {
    expect(barPlace({ stage, bar, x: 0.5, top: 0.7, bottom: 0.95 })).toEqual({ left: 350, top: 0.7 * 560 - 6 - 32, below: false });
  });

  it("stays inside the stage at both edges", () => {
    expect(barPlace({ stage, bar, x: 0.02, top: 0.7, bottom: 0.95 }).left).toBe(6);
    expect(barPlace({ stage, bar, x: 0.98, top: 0.7, bottom: 0.95 }).left).toBe(1000 - 300 - 6);
  });

  it("shifts above the line when the selected line's label is at its end", () => {
    const spot = barPlace({
      stage, bar, x: 0.5, top: 0.1, bottom: 0.2,
      avoid: { left: 620, top: 10, width: 56, height: 20 },
    });
    expect(spot).toEqual({ left: 620 - 6 - 300, top: 0.1 * 560 - 6 - 32, below: false });
    const clear = barPlace({
      stage, bar, x: 0.2, top: 0.1, bottom: 0.2,
      avoid: { left: 620, top: 10, width: 56, height: 20 },
    });
    expect(clear).toEqual({ left: 50, top: 0.1 * 560 - 6 - 32, below: false });
    // No room either side of the label: still never over the line, go under.
    const narrow = barPlace({
      stage: { width: 320, height: 560 }, bar: { width: 300, height: 32 }, x: 0.5, top: 0.1, bottom: 0.2,
      avoid: { left: 80, top: 10, width: 160, height: 20 },
    });
    expect(narrow.below).toBe(true);
    expect(narrow.top).toBe(0.2 * 560 + 6);
  });

  it("goes under the box when there is no room above", () => {
    const spot = barPlace({ stage, bar, x: 0.5, top: 0.03, bottom: 0.3 });
    expect(spot).toEqual({ left: 350, top: 0.3 * 560 + 6, below: true });
    // Never over the line: the bar's top is under the box's bottom.
    expect(spot.top).toBeGreaterThanOrEqual(0.3 * 560);
  });
});
