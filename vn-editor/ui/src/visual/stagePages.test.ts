import { describe, expect, it } from "vitest";
import { measureShown, onSeveralPages, panelCaret } from "./stagePages";
import type { StageTextMetrics } from "./stageText";

/** Lines as the player reports them: letters `start..end` of the plain text. */
const page = (source: string, ...lines: Array<[number, number]>) => ({
  source,
  lines: lines.map(([start, end]) => ({ start, end, width: 100 })),
});

describe("onSeveralPages (QA C1)", () => {
  it("keeps a whole line on the stage", () => {
    expect(onSeveralPages(page("Abc def", [0, 7]))).toBe(false);
    expect(onSeveralPages(page("Abc def ghi", [0, 7], [8, 11]))).toBe(false);
  });

  it("is not fooled by a space the player lays out no letter for", () => {
    // Typed "Abc " and paused: the player's last letter is the c.
    expect(onSeveralPages(page("Abc ", [0, 3]))).toBe(false);
    expect(onSeveralPages(page("Отсюда город кажется ", [0, 20]))).toBe(false);
    expect(onSeveralPages(page("Hi! Let's make it yours — together. ", [0, 35]))).toBe(false);
    // A space typed in front, and a line break at the end.
    expect(onSeveralPages(page(" Ready", [1, 6]))).toBe(false);
    expect(onSeveralPages(page("One\n", [0, 3]))).toBe(false);
  });

  it("counts letters, not the tags around them", () => {
    expect(onSeveralPages(page("{b}Abc{/b} ", [0, 3]))).toBe(false);
    expect(onSeveralPages(page("{b}Abc def{/b}", [0, 3]))).toBe(true);
  });

  it("still sends a line that runs past its page to the panel", () => {
    expect(onSeveralPages(page("Abc def ghi", [0, 7]))).toBe(true);
    expect(onSeveralPages(page("Abc def ghi ", [0, 7]))).toBe(true);
    // The second page shown: its first letter is not the line's first.
    expect(onSeveralPages(page("Abc def", [4, 7]))).toBe(true);
  });

  it("has nothing to say about an empty line", () => {
    expect(onSeveralPages(page("", [0, 0]))).toBe(false);
    expect(onSeveralPages(page("   ", [0, 0]))).toBe(false);
    expect(onSeveralPages(page("Abc"))).toBe(false);
  });
});

describe("panelCaret (QA C1)", () => {
  it("opens at the start unless the line was being typed", () => {
    expect(panelCaret("Abc def", undefined)).toBeNull();
    expect(panelCaret("Abc def", null)).toBeNull();
  });

  it("goes on where the stage caret stood", () => {
    expect(panelCaret("Abc d", 5)).toBe(5);
    expect(panelCaret("Abc def", 3)).toBe(3);
    expect(panelCaret("Abc d", 99)).toBe(5);
  });

  it("finds the letter in the source, past the tags in front of it", () => {
    // Letters "Abc def": before the d is after its {b}, as on the stage.
    expect(panelCaret("Abc {b}def{/b}", 4)).toBe("Abc {b}".length);
    expect(panelCaret("Abc {b}def{/b}", 5)).toBe("Abc {b}d".length);
    expect(panelCaret("Abc {b}def{/b}", 7)).toBe("Abc {b}def{/b}".length);
  });
});

describe("measureShown (QA C1b)", () => {
  /** A player still showing `shows`; records every hide it is asked for. */
  function player(shows: () => string) {
    const hides: boolean[] = [];
    const ask = async (hide: boolean) => {
      hides.push(hide);
      return { source: shows(), lines: [] } as unknown as StageTextMetrics;
    };
    return { hides, ask };
  }

  it("waits until the player shows the words", async () => {
    let shown = "Ab";
    const { hides, ask } = player(() => shown);
    setTimeout(() => { shown = "Abc"; }, 120);
    const answer = await measureShown(ask, "Abc", true);
    expect(answer?.source).toBe("Abc");
    expect(hides.length).toBeGreaterThan(1);
  });

  it("asks nothing more once nobody waits: a late ask would hide the letters again", async () => {
    let closed = false;
    const { hides, ask } = player(() => "Ab");
    const pending = measureShown(ask, "Abc", true, () => closed);
    await new Promise((resolve) => setTimeout(resolve, 100));
    closed = true;
    const asked = hides.length;
    expect(await pending).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(hides.length).toBe(asked);
  });
});
