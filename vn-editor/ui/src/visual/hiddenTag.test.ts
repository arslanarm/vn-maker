import { describe, expect, it } from "vitest";
import { hiddenTag } from "./hiddenTag";

const CONDITION = "Нашла ключ от старой мастерской = да";
/** 48 px for "hidden scene", 12 px for the arrow, 30 px for "· if", 6 px a letter. */
const widthOf = (condition: string | null, arrow: boolean) => 48 + (arrow ? 12 : 0) + (condition === null ? 0 : 30 + condition.length * 6);

describe("tag of a hidden answer by the room beside its button", () => {
  it("wide: the condition, at most 24 characters", () => {
    expect(hiddenTag(CONDITION, 400, widthOf)).toEqual({ fits: true, condition: "Нашла ключ от старой ма…", arrow: true });
    expect(hiddenTag("Key = yes", 400, widthOf)).toEqual({ fits: true, condition: "Key = yes", arrow: true });
  });

  it("medium: a shorter condition, down to 8 characters", () => {
    expect(hiddenTag(CONDITION, 90 + 12 * 6, widthOf)).toEqual({ fits: true, condition: "Нашла ключ…", arrow: true });
    expect(hiddenTag(CONDITION, 90 + 8 * 6, widthOf)).toEqual({ fits: true, condition: "Нашла к…", arrow: true });
  });

  it("narrow: no condition", () => {
    expect(hiddenTag(CONDITION, 90 + 7 * 6 - 1, widthOf)).toEqual({ fits: true, condition: null, arrow: true });
    expect(hiddenTag(CONDITION, 60, widthOf)).toEqual({ fits: true, condition: null, arrow: true });
    expect(hiddenTag("", 400, widthOf)).toEqual({ fits: true, condition: null, arrow: true });
  });

  it("narrower: the arrow goes before the scene's name is cut", () => {
    expect(hiddenTag(CONDITION, 59, widthOf)).toEqual({ fits: true, condition: null, arrow: false });
    expect(hiddenTag(CONDITION, 48, widthOf)).toEqual({ fits: true, condition: null, arrow: false });
  });

  it("no room at all: laid out as the other answers' tags, without the arrow", () => {
    expect(hiddenTag(CONDITION, 47, widthOf)).toEqual({ fits: false, condition: null, arrow: false });
  });
});
