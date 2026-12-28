import { describe, expect, it } from "vitest";
import { gameFrame, stageFrame } from "./gameFrame";
import { GAME_WINDOWS, gameWindowMatters } from "./gameWindow";

describe("the player's window in the preview (#t7xs49sz)", () => {
  it("is the game's window, scaled to the stage, when sizes are in screen pixels", () => {
    for (const scaling of ["native", null, undefined]) {
      expect(gameFrame({ width: 640, height: 360 }, scaling)).toEqual({ width: 1280, height: 720, scaleX: 0.5, scaleY: 0.5 });
      expect(gameFrame({ width: 1600, height: 900 }, scaling)).toMatchObject({ width: 1280, height: 720, scaleX: 1.25 });
    }
  });

  it("fills a stage laid out on whole pixels exactly", () => {
    for (const [width, height] of [[956, 538], [957, 538], [1396, 785], [701, 394]]) {
      const frame = gameFrame({ width, height }, "native")!;
      expect([frame.width, frame.height]).toEqual([1280, 720]);
      expect(frame.width * frame.scaleX).toBeCloseTo(width, 6);
      expect(frame.height * frame.scaleY).toBeCloseTo(height, 6);
    }
  });

  it("keeps the game's width for other proportions", () => {
    expect(gameFrame({ width: 800, height: 600 }, "native")).toMatchObject({ width: 1280, height: 960 });
  });

  it("leaves the preview's own size to themes that scale by themselves", () => {
    for (const scaling of ["stretch", "fit"]) {
      expect(gameFrame({ width: 956, height: 538 }, scaling)).toBeNull();
      expect(stageFrame({ width: 956, height: 538 }, { screen: { scaling } }).scale).toBe(1);
    }
    expect(gameFrame({ width: 0, height: 0 }, "native")).toBeNull();
  });

  it("takes the window as a parameter", () => {
    expect(gameFrame({ width: 960, height: 540 }, "native", { width: 1920, height: 1080 })).toEqual({ width: 1920, height: 1080, scaleX: 0.5, scaleY: 0.5 });
  });
});

describe("the window Screens shows the game in (#rsgdsygx)", () => {
  it("fills the same stage at both sizes", () => {
    for (const { width, height } of Object.values(GAME_WINDOWS)) {
      const frame = gameFrame({ width: 957, height: 538 }, "native", { width, height })!;
      expect([frame.width, frame.height]).toEqual([width, height]);
      expect(frame.width * frame.scaleX).toBeCloseTo(957, 6);
      expect(frame.height * frame.scaleY).toBeCloseTo(538, 6);
    }
  });

  it("is a choice only when sizes are in screen pixels", () => {
    const theme = (scaling?: string) => ({ screen: scaling ? { scaling } : undefined }) as never;
    expect(gameWindowMatters(null)).toBe(true);
    expect(gameWindowMatters(theme())).toBe(true);
    expect(gameWindowMatters(theme("native"))).toBe(true);
    expect(gameWindowMatters(theme("stretch"))).toBe(false);
    expect(gameWindowMatters(theme("fit"))).toBe(false);
  });
});
