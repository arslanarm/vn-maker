import { describe, expect, it } from "vitest";
import { previewQuery, screenForGroup, screenPreviewBase, screenPreviewPlan, screenSwapStep, showsAchievementsTab, showsCreditsTab,
  PREVIEW_SCREENS,
  takesLookInPlace,
} from "./preview-intent";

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

it("opens the Achievements tab of Extras only while an achievement is selected", () => {
  expect(showsAchievementsTab("extras", "extras.achievement.first")).toBe(true);
  expect(showsAchievementsTab("extras", "extras.achievements")).toBe(false);
  expect(showsAchievementsTab("extras", "extras.jukebox.track.theme")).toBe(false);
  expect(showsAchievementsTab("extras", null)).toBe(false);
  expect(showsAchievementsTab("title", "extras.achievement.first")).toBe(false);
  expect(previewQuery("extras", "normal", false, 0, 0, null, true)).toBe("screen=extras&tab=achievements");
  expect(previewQuery("extras", "normal", true, 0, 0, null, true)).toBe("screen=extras&tab=credits");
});

it("opens a Settings tab only while the Settings screen is shown", () => {
  expect(previewQuery("settings", "normal", false, 0, 0, null, false, 2)).toBe("screen=settings&options_tab=2");
  expect(previewQuery("settings", "normal")).toBe("screen=settings");
  expect(previewQuery("title", "normal", false, 0, 0, null, false, 2)).toBe("screen=title");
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
    for (const edit of [{ screen: "settings" }, { achievementsTab: true }, { optionsTab: 1 }, { themeJson: '{"t":2}' }, { projectJson: '{"p":2}' }, { assetSignature: "b" }]) {
      expect(screenPreviewPlan({ loadedBase: loaded, base: screenPreviewBase({ ...parts, ...edit }), canSwap: true })).toBe("reload");
    }
    expect(screenPreviewPlan({ loadedBase: loaded, base: loaded, canSwap: false })).toBe("reload");
  });
});

describe("Screens preview: a look goes to the ready player once, never in a reload loop", () => {
  const step = (o: Partial<Parameters<typeof screenSwapStep>[0]>) =>
    screenSwapStep({ content: "A", handed: "", built: "A", known: true, supported: true, refused: null, ...o });

  it("hands a swapping player its look once, then a tried style by swap", () => {
    expect(step({})).toBe("swap");
    expect(step({ handed: "A" })).toBe("none");
    expect(step({ content: "B", handed: "A" })).toBe("swap");
    expect(step({ known: false })).toBe("wait");
  });

  it("reloads a player without swap_project once: the new one, loaded with the look, is not reloaded again", () => {
    expect(step({ content: "B", handed: "A", supported: false })).toBe("reload");
    // The reload loads the player with "B"; it says again that it cannot swap.
    expect(step({ content: "B", handed: "", built: "B", supported: false })).toBe("skip");
  });

  it("a refused look reloads once and is not sent again to the player loaded with it", () => {
    // The refusal itself reloads; the new player was loaded with "B".
    expect(step({ content: "B", handed: "", built: "B", refused: "B" })).toBe("skip");
    // Another look still goes by swap.
    expect(step({ content: "C", handed: "B", built: "B", refused: "B" })).toBe("swap");
  });
});

describe("takesLookInPlace", () => {
  it("gives every screen its look in place when the player keeps the stage", () => {
    for (const screen of PREVIEW_SCREENS) {
      expect(takesLookInPlace(screen, { swap_project: true, swap_keeps_stage: 1 })).toBe(true);
      expect(takesLookInPlace(screen, { swap_keeps_stage: 1 })).toBe(false);
    }
  });

  it("loads a page for the screens that show the story in an older player", () => {
    const pages = PREVIEW_SCREENS.filter((screen) => !takesLookInPlace(screen, { swap_project: true }));
    expect([...pages].sort()).toEqual(["backlog", "game", "pause"]);
  });

  it("then shows a fresh page as it was built and reloads for another look", () => {
    const player = { handed: "", built: "A", known: true, supported: takesLookInPlace("game", { swap_project: true }), refused: null };
    expect(screenSwapStep({ ...player, content: "A" })).toBe("skip");
    expect(screenSwapStep({ ...player, content: "B" })).toBe("reload");
  });
});
