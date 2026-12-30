// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { drawWords, textParts, WORD_TAG } from "./stageWords";

const words = (text: string) => textParts(text).filter((part) => part.word).map((part) => text.slice(part.start, part.end));

describe("words of the stage's text field", () => {
  it("breaks at spaces only: hyphens, dashes and other scripts stay in their word", () => {
    expect(words("Там какой-то свет — или нет?")).toEqual(["Там", "какой-то", "свет", "—", "или", "нет?"]);
    expect(words("кто-нибудь—никто")).toEqual(["кто-нибудь—никто"]);
    expect(words("灯台の光が、見えた。「本当に?」")).toEqual(["灯台の光が、見えた。「本当に?」"]);
    // Neither is a space for the player.
    expect(words("10\u00a0км a\tb")).toEqual(["10\u00a0км", "a\tb"]);
  });

  it("covers every letter once", () => {
    for (const text of ["", " ", "a", " a  b\n\n c ", "a\n"]) {
      expect(textParts(text).map((part) => text.slice(part.start, part.end)).join("")).toBe(text);
    }
  });

  it("keeps a word whole when its letters differ, and every letter in place", () => {
    const field = document.createElement("div");
    const text = "one two-three";
    drawWords(field, text, [{ start: 0, end: 6 }, { start: 6, end: 13 }], (run, letters) => {
      const span = document.createElement("span");
      span.dataset.run = String(run);
      span.textContent = letters;
      return span;
    });
    expect(field.textContent).toBe(text);
    const drawn = Array.from(field.querySelectorAll(WORD_TAG));
    expect(drawn.map((word) => word.textContent)).toEqual(["one", "two-three"]);
    expect(Array.from(drawn[1].children, (span) => (span as HTMLElement).dataset.run)).toEqual(["0", "1"]);
    expect(drawn[0].hasAttribute("data-first") && drawn[1].hasAttribute("data-last")).toBe(true);
  });
});
