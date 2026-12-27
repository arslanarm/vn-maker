import { describe, expect, it } from "vitest";
import { hiddenTag } from "./hiddenTag";

const CONDITION = "Нашла ключ от старой мастерской = да";
/** 60 px for "hidden → scene", 30 px for "· if", 6 px a letter. */
const widthOf = (condition: string | null) => (condition === null ? 60 : 90 + condition.length * 6);

describe("tag of a hidden answer by the room beside its button", () => {
  it("wide: the condition, at most 24 characters", () => {
    expect(hiddenTag(CONDITION, 400, widthOf)).toEqual({ fits: true, condition: "Нашла ключ от старой ма…" });
    expect(hiddenTag("Key = yes", 400, widthOf)).toEqual({ fits: true, condition: "Key = yes" });
  });

  it("medium: a shorter condition, down to 8 characters", () => {
    expect(hiddenTag(CONDITION, 90 + 12 * 6, widthOf)).toEqual({ fits: true, condition: "Нашла ключ…" });
    expect(hiddenTag(CONDITION, 90 + 8 * 6, widthOf)).toEqual({ fits: true, condition: "Нашла к…" });
  });

  it("narrow: no condition", () => {
    expect(hiddenTag(CONDITION, 90 + 7 * 6 - 1, widthOf)).toEqual({ fits: true, condition: null });
    expect(hiddenTag(CONDITION, 60, widthOf)).toEqual({ fits: true, condition: null });
    expect(hiddenTag("", 400, widthOf)).toEqual({ fits: true, condition: null });
  });

  it("no room at all: laid out as the other answers' tags", () => {
    expect(hiddenTag(CONDITION, 59, widthOf)).toEqual({ fits: false });
  });
});
