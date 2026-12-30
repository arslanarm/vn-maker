import { describe, expect, it } from "vitest";
import { shownCondition } from "./hiddenTag";

const CONDITION = "Нашла ключ от старой мастерской = да";
/** 60 px for "hidden → scene", 30 px for "· if", 6 px a letter. */
const widthOf = (condition: string) => 90 + condition.length * 6;

describe("condition of a hidden answer by the room for its tag", () => {
  it("wide: at most 24 characters", () => {
    expect(shownCondition(CONDITION, 400, widthOf)).toBe("Нашла ключ от старой ма…");
    expect(shownCondition("Key = yes", 400, widthOf)).toBe("Key = yes");
  });

  it("medium: shorter, down to 8 characters", () => {
    expect(shownCondition(CONDITION, 90 + 12 * 6, widthOf)).toBe("Нашла ключ…");
    expect(shownCondition(CONDITION, 90 + 8 * 6, widthOf)).toBe("Нашла к…");
  });

  it("narrow: none", () => {
    expect(shownCondition(CONDITION, 90 + 7 * 6 - 1, widthOf)).toBeNull();
    expect(shownCondition("", 400, widthOf)).toBeNull();
  });
});
