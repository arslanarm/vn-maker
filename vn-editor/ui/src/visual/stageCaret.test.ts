// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { caretAt, caretFromLetters, lettersAround, offsetIn, rangeIn, type Box, letterAt } from "./stageCaret";

const letter = { left: 10, top: 5, width: 8, height: 20 };

describe("stage caret", () => {
  it("stands before the next letter, or after the last one", () => {
    const next = { left: 0, top: 30, width: 8, height: 20 };
    expect(caretFromLetters(letter, next)).toEqual({ left: 0, top: 30, width: 2, height: 20 });
    expect(caretFromLetters(letter, null)).toEqual({ left: 18, top: 5, width: 2, height: 20 });
    expect(caretFromLetters(null, null)).toBeNull();
  });

  /** Letters 10 px wide, wrapped every `wrap`; bold ones are taller. */
  function field(html: string, wrap: number) {
    const root = document.createElement("div");
    root.innerHTML = html;
    const bold = root.querySelector("b")?.textContent ?? "";
    const from = root.textContent!.indexOf(bold);
    const measure = (start: number, end: number): Box[] => {
      const tall = bold !== "" && start >= from && start < from + bold.length;
      return [{ left: (start % wrap) * 10, top: Math.floor(start / wrap) * 30, width: (end - start) * 10, height: tall ? 24 : 20 }];
    };
    return (offset: number) => caretAt(root, offset, measure);
  }

  it("finds line start, line end and the place after a wrap", () => {
    const at = field("Hello brave world", 6);
    expect(at(0)).toMatchObject({ left: 0, top: 0 });
    expect(at(6)).toMatchObject({ left: 0, top: 30 });
    expect(at(17)).toMatchObject({ left: 50, top: 60 });
  });

  it("is as high as the letters inside a bold or {font} run", () => {
    const at = field("Hi <b>bold</b> x", 99);
    expect(at(2)).toMatchObject({ left: 20, height: 20 });
    expect(at(5)).toMatchObject({ left: 50, height: 24 });
  });

  it("never splits an emoji", () => {
    expect(lettersAround("a😀b", 3)).toEqual({ before: [1, 3], after: [3, 4] });
    expect(lettersAround("a😀b", 1)).toEqual({ before: [0, 1], after: [1, 3] });
    expect(field("a😀", 99)(3)).toMatchObject({ left: 30 });
  });

  it("stands in the middle of an empty answer, at the start of an empty line", () => {
    const root = document.createElement("div");
    root.getBoundingClientRect = () => ({ left: 100.4, top: 50.3, width: 440, height: 40, right: 540.4, bottom: 90.3 }) as DOMRect;
    Object.defineProperty(root, "offsetWidth", { value: 440 });
    root.style.paddingTop = "2.5px";
    root.style.lineHeight = "37.5px";
    expect(caretAt(root, 0, () => [])).toEqual({ left: 100.4, top: 52.8, width: 2, height: 37.5 });
    root.style.textAlign = "center";
    expect(caretAt(root, 0, () => [])).toMatchObject({ left: 100.4 + 220 - 1, top: 52.8 });
  });

  it("stands on an empty last line", () => {
    expect(field("ab\n", 99)(3)).toMatchObject({ top: 20, height: 20 });
    expect(lettersAround("ab\ncd", 2).after).toBeNull();
    expect(lettersAround("ab\ncd", 3).before).toBeNull();
  });

  it("counts letters across formatted runs, both ways", () => {
    const root = document.createElement("div");
    root.innerHTML = "<span>Hello </span><span><b>brave</b></span><span> world</span>";
    const word = rangeIn(root, 6, 11);
    expect(word.toString()).toBe("brave");
    expect(offsetIn(root, word.startContainer, word.startOffset)).toBe(6);
    expect(offsetIn(root, word.endContainer, word.endOffset)).toBe(11);
    expect(rangeIn(root, 4, 13).toString()).toBe("o brave w");
    expect(rangeIn(root, 17, 17).collapsed).toBe(true);
  });
});

describe("the letter a click means", () => {
  const at = (left: number, top: number) => ({ left, top, width: 2, height: 20 });
  // "ab" over "cde": carets after 0, 1, 2 letters, then after the line break.
  const carets = [at(0, 0), at(10, 0), at(20, 0), at(0, 30), at(10, 30), at(20, 30), at(30, 30)];
  it("is in the row at its height, at its end when right of it", () => {
    expect(letterAt(carets, 11, 5)).toBe(1);
    expect(letterAt(carets, 500, 5)).toBe(2);
    expect(letterAt(carets, 500, 35)).toBe(6);
    expect(letterAt(carets, 9, 35)).toBe(4);
  });
  it("is in the nearest row above and between, the last letter below", () => {
    expect(letterAt(carets, 500, -8)).toBe(2);
    expect(letterAt(carets, 0, 28)).toBe(3);
    expect(letterAt(carets, 0, 60)).toBe(6);
    expect(letterAt([null], 5, 5)).toBe(0);
  });
});
