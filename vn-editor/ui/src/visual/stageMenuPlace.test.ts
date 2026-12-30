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
});
