// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { caretFromLetters, offsetIn, rangeIn } from "./stageCaret";

const letter = { left: 10, top: 5, width: 8, height: 20 };

describe("stage caret", () => {
  it("stands before the next letter, or after the last one", () => {
    const next = { left: 0, top: 30, width: 8, height: 20 };
    expect(caretFromLetters(letter, next)).toEqual({ left: 0, top: 30, width: 2, height: 20 });
    expect(caretFromLetters(letter, null)).toEqual({ left: 18, top: 5, width: 2, height: 20 });
    expect(caretFromLetters(null, null)).toBeNull();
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
