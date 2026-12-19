import { describe, expect, it } from "vitest";
import { previewQuery, screenForGroup, screenPreviewBase, screenPreviewPlan, showsCreditsTab } from "./preview-intent";

describe("theme group -> player preview screen", () => {
  it("maps groups to the matching screen", () => {
    expect(screenForGroup("title")).toBe("title");
    expect(screenForGroup("menus")).toBe("settings");
    expect(screenForGroup("controls")).toBe("settings");
    expect(screenForGroup("saves")).toBe("save");
    expect(screenForGroup("quick_bar")).toBe("game");
    expect(screenForGroup("dialogue")).toBe("game");
  });
  it("returns null for groups without a dedicated preview screen instead of falling back to Title", () => {
    for (const group of ["screen", "fonts", "transitions", "hotspots_captions", "sounds", "texts"] as const) {
      expect(screenForGroup(group)).toBeNull();
    }
  });
  it("adds state only for the game screen", () => {
    expect(previewQuery("game", "no_quicksave")).toBe("screen=game&state=no_quicksave");
    expect(previewQuery("load", "no_quicksave")).toBe("screen=load");
  });
});

import { SUPPORTED_GAME_STATES } from "./preview-intent";
it("offers the in-game preview states including the preview-only toast", () => {
  expect(SUPPORTED_GAME_STATES).toEqual([
    "normal",
    "choice",
    "end",
    "no_quicksave",
    "empty_backlog",
    "nothing_to_skip",
    "toast",
  ]);
});

import { debouncePreview } from "./preview-intent";
import { vi } from "vitest";
it("debounces rapid theme edits into one preview load and reloads after 300 ms", () => {
  vi.useFakeTimers();
  const run = vi.fn();
  const debouncer = debouncePreview<number>(300, run);
  debouncer.schedule(1);
  vi.advanceTimersByTime(100);
  debouncer.schedule(2);
  vi.advanceTimersByTime(100);
  debouncer.schedule(3);
  vi.advanceTimersByTime(299);
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith(3);
  debouncer.schedule(4);
  vi.advanceTimersByTime(300);
  expect(run).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

it("opens the Credits tab of Extras only while the credits are selected", () => {
  expect(showsCreditsTab("extras", "extras.credits.main")).toBe(true);
  expect(showsCreditsTab("extras", "extras.credits")).toBe(true);
  expect(showsCreditsTab("extras", "extras.jukebox")).toBe(false);
  expect(showsCreditsTab("extras", null)).toBe(false);
  expect(showsCreditsTab("title", "extras.credits.main")).toBe(false);
  expect(previewQuery("extras", "normal", true)).toBe("screen=extras&tab=credits");
  expect(previewQuery("extras", "normal")).toBe("screen=extras");
});

describe("Screens preview: swap a tried style in place, load a new player for edits", () => {
  const parts = {
    screen: "title",
    gameState: "normal",
    creditsTab: false,
    projectJson: '{"p":1}',
    themeJson: '{"t":1}',
    screensJson: "null",
    assetSignature: "a",
    startScene: "intro",
  };
  const loaded = screenPreviewBase(parts);

  it("swaps a tried style into the player loaded for the same base", () => {
    // The tried style is not part of the base, so trying one on keeps it.
    expect(screenPreviewPlan({ loadedBase: loaded, base: screenPreviewBase(parts), canSwap: true })).toBe("swap");
  });
  it("loads a new player for the first load, another screen, an edit, or when it cannot swap", () => {
    expect(screenPreviewPlan({ loadedBase: null, base: loaded, canSwap: true })).toBe("reload");
    for (const edit of [{ screen: "settings" }, { themeJson: '{"t":2}' }, { projectJson: '{"p":2}' }, { assetSignature: "b" }]) {
      expect(screenPreviewPlan({ loadedBase: loaded, base: screenPreviewBase({ ...parts, ...edit }), canSwap: true })).toBe("reload");
    }
    expect(screenPreviewPlan({ loadedBase: loaded, base: loaded, canSwap: false })).toBe("reload");
  });
});
