import { describe, expect, it } from "vitest";
import { wheelPixels } from "./wheel";

describe("wheelPixels", () => {
  it("keeps pixels, turns lines and pages into them, both ways", () => {
    expect(wheelPixels(100, 0, 600)).toBe(100);
    expect(wheelPixels(3, 1, 600)).toBe(120);
    expect(wheelPixels(-3, 1, 600)).toBe(-120);
    expect(wheelPixels(1, 2, 600)).toBe(600);
    expect(wheelPixels(-1, 2, 600)).toBe(-600);
  });
});
