import { describe, expect, it } from "vitest";
import { stageMenuPlace } from "./stageMenuPlace";

const stage = { width: 900, height: 500 };
const menu = { width: 170, height: 110 };
const button = (left: number, top: number) => ({ left, top, width: 100, height: 22 });

describe("a menu on the stage", () => {
  it("opens under its button, lined up with either edge", () => {
    expect(stageMenuPlace({ stage, button: button(300, 100), menu })).toEqual({ left: 300, top: 126, maxHeight: 240 });
    expect(stageMenuPlace({ stage, button: button(300, 100), menu, end: true }).left).toBe(230);
  });

  it("opens over a button at the bottom", () => {
    expect(stageMenuPlace({ stage, button: button(300, 470), menu }).top).toBe(470 - 4 - 110);
  });

  it("stays inside the left and right edges", () => {
    expect(stageMenuPlace({ stage, button: button(850, 100), menu }).left).toBe(900 - 170 - 4);
    expect(stageMenuPlace({ stage, button: button(5, 100), menu, end: true }).left).toBe(4);
  });

  it("scrolls on the larger side when neither has room", () => {
    const low = { width: 900, height: 200 };
    const long = { width: 170, height: 400 };
    expect(stageMenuPlace({ stage: low, button: button(300, 40), menu: long })).toEqual({ left: 300, top: 66, maxHeight: 130 });
    const over = stageMenuPlace({ stage: low, button: button(300, 140), menu: long });
    expect(over).toEqual({ left: 300, top: 4, maxHeight: 132 });
  });

  it("stays in the part of the stage a narrow window shows", () => {
    // At the lower end there is room over the button, but under the bars.
    const seen = { top: 380, bottom: 650 };
    expect(stageMenuPlace({ stage: { width: 900, height: 700 }, button: button(300, 400), menu, seen }).top).toBe(426);
    // Under it is stage, but not on screen.
    expect(stageMenuPlace({ stage, button: button(300, 250), menu, seen: { top: 0, bottom: 300 } }).top).toBe(250 - 4 - 110);
    // Room for a part of a long one only.
    const long = { width: 170, height: 400 };
    expect(stageMenuPlace({ stage, button: button(300, 150), menu: long, seen: { top: 140, bottom: 300 } })).toEqual({ left: 300, top: 176, maxHeight: 120 });
  });

  it("opens as in a wide window where too little of the stage is seen", () => {
    const seen = { top: 90, bottom: 140 };
    expect(stageMenuPlace({ stage, button: button(300, 100), menu, seen })).toEqual(stageMenuPlace({ stage, button: button(300, 100), menu }));
  });
});
