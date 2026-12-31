import { describe, expect, it } from "vitest";
import type { Box } from "./stageMenuPlace";
import { answersInRow, columnRoom, columnSide, columnTagHeight, cutWords, destinationsUnder, fitsTwoRows, freeSpot, hintPlace, leastName, namePlace, roomForTwoRows, tagShows } from "./stageTagPlace";

const stage = { width: 750, height: 422 };
const tag = { width: 60, height: 19 };
const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });
/** `count` answers 40 high and 445 wide, one under another from `top`. */
const column = (top: number, count: number, left = 152, width = 445) =>
  Array.from({ length: count }, (_, at) => box(left, top + at * 44, width, 40));

describe("namePlace", () => {
  it("stays over the element where there is room", () => {
    expect(namePlace({ stage, item: box(152, 100, 445, 40), tag, avoid: column(100, 3), answer: true })).toEqual({ left: 152, top: 77 });
    // By the tag's own height, not by a share of the stage.
    expect(namePlace({ stage, item: box(152, 23, 80, 200), tag, avoid: [] })).toEqual({ left: 152, top: 0 });
    // Over the right end, for a line whose name plate is at the left one; and
    // in view when the element reaches past the stage.
    expect(namePlace({ stage, item: box(100, 300, 500, 80), tag, avoid: [], end: true })?.left).toBe(540);
    expect(namePlace({ stage, item: box(-90, 100, 300, 200), tag, avoid: [] })?.left).toBe(0);
  });

  it("goes to the right of the first answer of a tall column, or to its left past the destination tag", () => {
    const answers = column(14, 9);
    expect(namePlace({ stage, item: answers[0], tag, avoid: answers, answer: true })).toEqual({ left: 601, top: 24.5 });
    const destination = box(605, 23, 120, 22);
    expect(namePlace({ stage, item: answers[0], tag, avoid: [...answers, destination], answer: true })).toEqual({ left: 88, top: 24.5 });
  });

  it("never lies on the answer above", () => {
    const answers = column(100, 3);
    expect(namePlace({ stage, item: answers[1], tag, avoid: answers, answer: true })).toEqual({ left: 601, top: 154.5 });
  });

  it("goes beside a character that reaches the top", () => {
    expect(namePlace({ stage, item: box(200, -10, 150, 432), tag, avoid: [] })).toEqual({ left: 354, top: 0 });
  });

  it("in a row keeps to its own button, past the destination tag", () => {
    const row = [box(15, 4, 230, 40), box(260, 4, 230, 40), box(505, 4, 230, 40)];
    const under = row.map((button) => box(button.left + 40, 48, 150, 22));
    expect(namePlace({ stage, item: row[1], tag, avoid: [...row, ...under], answer: true, row: true })).toEqual({ left: 345, top: 74 });
    // At the bottom of the stage the destination tags are over the buttons.
    const low = row.map((button) => ({ ...button, top: 380 }));
    const over = low.map((button) => box(button.left, 354, 230, 22));
    expect(namePlace({ stage, item: low[1], tag, avoid: [...low, ...over], answer: true, row: true })).toEqual({ left: 345, top: 331 });
  });

  it("gives up only when every place is taken", () => {
    const wide = column(4, 9, 0, 750);
    expect(namePlace({ stage, item: wide[0], tag, avoid: wide, answer: true })).toBeNull();
    // Each free place alone is enough: over, on the right, on the left, under.
    const item = box(100, 100, 400, 40);
    const spots = [box(100, 77, 60, 19), box(504, 110.5, 60, 19), box(36, 110.5, 60, 19), box(270, 144, 60, 19)];
    spots.forEach((free, at) => {
      const avoid = spots.filter((_, other) => other !== at);
      expect(namePlace({ stage, item, tag, avoid, answer: true })).toEqual({ left: free.left, top: free.top });
    });
    expect(namePlace({ stage, item, tag, avoid: spots, answer: true })).toBeNull();
  });
});

describe("freeSpot", () => {
  it("wants all of the thing on the stage, and forgives rounding", () => {
    expect(freeSpot(stage, tag, [{ left: 691, top: 10 }, { left: 690.4, top: 10 }], [])).toEqual({ left: 690.4, top: 10 });
    expect(freeSpot(stage, tag, [{ left: 0, top: -1 }], [])).toBeNull();
    expect(freeSpot(stage, tag, [{ left: 0, top: 0 }], [box(0, 18.8, 60, 20)])).toEqual({ left: 0, top: 0 });
  });
});

describe("a row of answers", () => {
  const at = (x: number, y: number) => ({ x, y, w: 0.3, h: 0.1 });

  it("is told from a column", () => {
    expect(answersInRow([at(0.02, 0.4), at(0.35, 0.4), at(0.68, 0.4)])).toBe(true);
    expect(answersInRow([at(0.2, 0.4), at(0.2, 0.52)])).toBe(false);
    expect(answersInRow([at(0.2, 0.4)])).toBe(false);
    expect(answersInRow([])).toBe(false);
  });

  it("has its destination tags under it, over it at the bottom of the stage", () => {
    expect(destinationsUnder([at(0, 0.4), at(0.5, 0.4)], stage)).toBe(true);
    expect(destinationsUnder([at(0, 0.88), at(0.5, 0.88)], stage)).toBe(false);
  });
});

describe("tags of a column", () => {
  const least = [100, 100, 100];

  it("are on the right of the buttons, on the left when the column stands at the right", () => {
    expect(columnSide(stage, column(100, 3), least)).toBe("right");
    expect(columnSide(stage, column(100, 3, 290), least)).toBe("left");
    expect(columnSide(stage, column(100, 3, 10), least)).toBe("right");
  });

  it("are all on the other side when one of them has too little room", () => {
    expect(columnSide(stage, column(100, 3, 145), [100, 145, 100])).toBe("inside");
    expect(columnSide(stage, column(100, 3, 154), [100, 137, 100])).toBe("left");
  });

  it("are on the buttons when no side has room", () => {
    expect(columnSide(stage, column(100, 3, 0, 750), least)).toBe("inside");
    expect(columnSide(stage, column(100, 3, 100, 550), least)).toBe("inside");
  });

  it("have the room up to the stage's edge, or right of the words", () => {
    const wide = box(0, 100, 750, 40);
    expect(columnRoom(stage, box(152, 100, 445, 40), "right", null)).toBe(137);
    expect(columnRoom(stage, box(152, 100, 445, 40), "left", null)).toBe(136);
    expect(columnRoom(stage, wide, "inside", 150)).toBe(284);
    // Several rows: the caller gives the longest.
    expect(columnRoom(stage, wide, "inside", 700)).toBe(9);
  });

  it("show less with less room, and only the arrow where a player can't measure the words", () => {
    const widths = { least: 110, marked: 60, arrow: 26 };
    expect(tagShows(110, widths)).toBe("name");
    expect(tagShows(109, widths)).toBe("marks");
    expect(tagShows(59, widths)).toBe("arrow");
    expect(tagShows(25, widths)).toBeNull();
    expect(columnRoom(stage, box(0, 100, 750, 40), "inside", null)).toBeNull();
    expect(tagShows(null, widths)).toBe("arrow");
  });

  it("are no higher than the lowest button", () => {
    expect(columnTagHeight(column(0, 3))).toBe(22);
    expect(columnTagHeight([box(0, 0, 750, 40), box(0, 44, 750, 18)])).toBe(18);
  });

  it("show at least six letters of a longer name, spaces and commas not counted", () => {
    // "The lo" has five.
    expect(leastName("The long night")).toBe("The lon…");
    expect(leastName("Долгая ночь")).toBe("Долгая…");
    expect(leastName("Roof, before dawn")).toBe("Roof, be…");
    expect(leastName("Финал")).toBe("Финал");
    expect(leastName("Rooftop")).toBe("Rooftop");
  });
});

describe("hintPlace", () => {
  const hint = { width: 260, height: 34 };

  it("goes to the middle of the taller free strip, the one under the answers when both are as tall", () => {
    expect(hintPlace(stage, hint, [box(152, 60, 445, 200)])).toEqual({ left: 245, top: 324 });
    expect(hintPlace(stage, hint, [box(152, 222, 445, 140)])).toEqual({ left: 245, top: 94 });
    expect(hintPlace(stage, hint, [box(152, 111, 445, 200)])).toEqual({ left: 245, top: 349.5 });
  });

  it("counts the tags as taken, and is not shown where it does not fit whole", () => {
    expect(hintPlace(stage, hint, [box(152, 100, 445, 200), box(152, 304, 60, 22)])?.top).toBe(33);
    expect(hintPlace(stage, hint, column(20, 9))).toBeNull();
    expect(hintPlace({ width: 250, height: 422 }, hint, [box(0, 0, 100, 40)])).toBeNull();
  });

  it("is not shown while no answer has a size yet", () => {
    expect(hintPlace(stage, hint, [])).toBeNull();
  });
});

describe("cutWords", () => {
  const width = (text: string) => Array.from(text).length;

  it("cuts as the save slots do", () => {
    expect(cutWords("→ Hallway", 9, width)).toBe("→ Hallway");
    expect(cutWords("→ Talking with Anna", 15, width)).toBe("→ Talking with…");
    expect(cutWords("→ Talking with Anna", 16, width)).toBe("→ Talking with…");
    expect(cutWords("→ Крыша, вечер", 9, width)).toBe("→ Крыша…");
    expect(cutWords("→ Крыша — вечер", 11, width)).toBe("→ Крыша…");
    expect(cutWords("→ Крыша - вечер", 10, width)).toBe("→ Крыша…");
    expect(cutWords("→ Кто-то пришёл", 7, width)).toBe("→ Кто-…");
  });
});

describe("a tag in two rows", () => {
  const width = (text: string) => text.length * 10;
  it("breaks between words and only when both rows hold", () => {
    expect(fitsTwoRows("→ Go on here", 70, width)).toBe(true);
    expect(fitsTwoRows("→ Go on somewhere", 70, width)).toBe(false);
    expect(fitsTwoRows("Somewhere", 70, width)).toBe(false);
  });
  it("needs the height beside every answer", () => {
    const stage = { width: 600, height: 300 };
    const at = (top: number) => ({ left: 100, top, width: 200, height: 30 });
    expect(roomForTwoRows(stage, [at(50), at(90)], "right")).toBe(true);
    expect(roomForTwoRows(stage, [at(50), at(84)], "right")).toBe(false);
    expect(roomForTwoRows(stage, [at(50), at(90)], "inside")).toBe(false);
    expect(roomForTwoRows(stage, [at(240)], "row-under")).toBe(false);
    expect(roomForTwoRows(stage, [at(240)], "row-over")).toBe(true);
  });
});
