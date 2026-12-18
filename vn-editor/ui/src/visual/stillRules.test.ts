import { describe, expect, it } from "vitest";
import { HOVER_DELAY_MS, hoverPreviewDelay, hoverPreviewPlace, STILL_REFRESH_MS, stillCard, stillDelay } from "./stillRules";

describe("still rules", () => {
  it("fills an empty card at once and refreshes a filled one after a pause", () => {
    expect(stillDelay(false)).toBe(0);
    expect(stillDelay(true)).toBe(STILL_REFRESH_MS);
  });

  it("names a card by what it shows; only the game has states", () => {
    expect(stillCard.screen("title", "choice")).toBe(stillCard.screen("title", "normal"));
    expect(stillCard.screen("game", "choice")).not.toBe(stillCard.screen("game", "normal"));
    expect(stillCard.style("paper", "title", "normal")).not.toBe(stillCard.screen("title", "normal"));
    expect(stillCard.moment("s", "a")).not.toBe(stillCard.moment("s", "b"));
  });

  it("opens the large picture after a pause, at once beside an open one or by keyboard, never for the screen on the stage", () => {
    expect(hoverPreviewDelay("pointer", { selected: false, sinceOpen: Infinity })).toBe(HOVER_DELAY_MS);
    expect(hoverPreviewDelay("pointer", { selected: false, sinceOpen: 0 })).toBe(0);
    expect(hoverPreviewDelay("pointer", { selected: false, sinceOpen: HOVER_DELAY_MS })).toBe(HOVER_DELAY_MS);
    expect(hoverPreviewDelay("keyboard", { selected: false, sinceOpen: Infinity })).toBe(0);
    expect(hoverPreviewDelay("keyboard", { selected: true, sinceOpen: 0 })).toBeNull();
    expect(hoverPreviewDelay("pointer", { selected: true, sinceOpen: 0 })).toBeNull();
  });

  it("puts the large picture above the card and inside the window", () => {
    const viewport = { width: 1280, height: 720 };
    const middle = hoverPreviewPlace({ left: 600, top: 600, width: 118 }, 320, viewport);
    expect(middle).toEqual({ left: 499, bottom: 128, width: 320 });
    // Its lower edge stays above the card under the pointer.
    expect(viewport.height - middle.bottom).toBeLessThan(600);
    expect(hoverPreviewPlace({ left: 0, top: 600, width: 118 }, 320, viewport).left).toBe(8);
    expect(hoverPreviewPlace({ left: 1200, top: 600, width: 118 }, 320, viewport).left).toBe(952);
    expect(hoverPreviewPlace({ left: 0, top: 300, width: 118 }, 320, { width: 300, height: 500 }).width).toBe(284);
  });
});
