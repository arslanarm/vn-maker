import { describe, expect, it } from "vitest";
import {
  colorTag,
  fontTag,
  insertWait,
  shakeTag,
  simpleTag,
  sizeTag,
  speedTag,
  toggleTag,
  waveTag,
} from "./transforms";

describe("rich text toolbar transforms", () => {
  it("wraps and unwraps bold around the selection", () => {
    const wrapped = toggleTag("hello world", 0, 5, simpleTag("b"));
    expect(wrapped).toEqual({ value: "{b}hello{/b} world", start: 3, end: 8 });
    const unwrapped = toggleTag(wrapped.value, wrapped.start, wrapped.end, simpleTag("b"));
    expect(unwrapped).toEqual({ value: "hello world", start: 0, end: 5 });
  });

  it("unwraps a selection that includes its tags or is surrounded by them", () => {
    expect(toggleTag("{i}cat{/i} sat", 0, 10, simpleTag("i"))).toEqual({
      value: "cat sat",
      start: 0,
      end: 3,
    });
    expect(toggleTag("{i}cat{/i} sat", 3, 6, simpleTag("i"))).toEqual({
      value: "cat sat",
      start: 0,
      end: 3,
    });
  });

  it("inserts an empty tag pair at the caret and selects the text inside", () => {
    expect(toggleTag("ab", 1, 1, simpleTag("u"))).toEqual({
      value: "a{u}{/u}b",
      start: 4,
      end: 4,
    });
  });

  it("wraps and unwraps parameter tags regardless of the old value", () => {
    const colored = toggleTag("red", 0, 3, colorTag("#ff0000"));
    expect(colored.value).toBe("{color=#ff0000}red{/color}");
    expect(toggleTag(colored.value, colored.start, colored.end, colorTag("#00ff00"))).toEqual({
      value: "red",
      start: 0,
      end: 3,
    });
    const sized = toggleTag("big", 0, 3, sizeTag(150));
    expect(sized.value).toBe("{size=150%}big{/size}");
    const fonted = toggleTag("hi", 0, 2, fontTag("name"));
    expect(fonted.value).toBe("{font=name}hi{/font}");
  });

  it("wraps shake, wave and speed with their strength values", () => {
    expect(toggleTag("jitter", 0, 6, shakeTag(12)).value).toBe("{shake=12}jitter{/shake}");
    expect(toggleTag("sea", 0, 3, waveTag(20)).value).toBe("{wave=20}sea{/wave}");
    expect(toggleTag("fast", 0, 4, speedTag(2)).value).toBe("{speed=2}fast{/speed}");
  });

  it("inserts a pause tag at the caret without deleting a selection", () => {
    expect(insertWait("abcd", 2, 2, 0.5)).toEqual({
      value: "ab{w=0.5}cd",
      start: 9,
      end: 9,
    });
    expect(insertWait("abcd", 1, 3, 1)).toEqual({
      value: "a{w=1}bcd",
      start: 6,
      end: 6,
    });
  });
});
