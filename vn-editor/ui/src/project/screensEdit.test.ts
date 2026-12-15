import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import { canonical_screens as canonicalScreens } from "../wasm/vn_core_wasm.js";
import type { Screens } from "../gen/Screens";
import { emptyScreens, screensHaveContent } from "./screens";
import {
  achievementReferenceCount,
  addAchievement,
  addCreditBlock,
  addCreditPage,
  addHelpRow,
  addHelpSection,
  addJukeboxTrack,
  addSplashEntry,
  effectiveExtrasOrder,
  freshScreensId,
  idError,
  moveAchievement,
  moveExtrasOrder,
  moveHelpRow,
  moveHelpSection,
  moveItem,
  moveJukeboxTrack,
  removeAchievement,
  removeSplashEntry,
  renameAchievement,
  updateAchievement,
  updateHelpRow,
  updateJukeboxTrack,
  updateSplashEntry,
} from "./screensEdit";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});

describe("screensEdit helpers", () => {
  it("generates stable unique ids and refuses duplicate/invalid ids", () => {
    let screens = emptyScreens();
    screens = addSplashEntry(addSplashEntry(screens));
    expect(screens.splash?.map((item) => item.id)).toEqual(["splash_1", "splash_2"]);
    expect(freshScreensId("track", ["track_1", "track_3"])).toBe("track_2");
    screens = addAchievement(screens);
    screens = addAchievement(screens);
    expect(idError(screens, "achievements", 0, "achievement_2")).toBe("duplicate");
    expect(idError(screens, "achievements", 0, "Bad Id")).toBe("invalid");
    expect(idError(screens, "achievements", 0, "")).toBe("empty");
  });

  it("updates, removes and reorders every collection", () => {
    let screens = emptyScreens();
    screens = addSplashEntry(addSplashEntry(screens));
    screens = updateSplashEntry(screens, 0, { text: "One", duration_ms: 1200 });
    screens = { ...screens, splash: moveItem(screens.splash ?? [], 0, 1) };
    expect(screens.splash?.map((item) => item.text)).toEqual(["", "One"]);
    screens = removeSplashEntry(screens, 0);
    expect(screens.splash?.map((item) => item.id)).toEqual(["splash_1"]);

    screens = addHelpSection(screens);
    screens = addHelpRow(screens, 0);
    screens = updateHelpRow(screens, 0, 1, { keys: "Esc", action: "Back" });
    screens = moveHelpRow(screens, 0, 1, 0);
    expect(screens.help?.[0].rows?.[0].keys).toBe("Esc");
    screens = addHelpSection(screens);
    screens = moveHelpSection(screens, 1, 0);
    expect(screens.help?.[0].id).toBe("help_2");

    screens = addCreditPage(screens);
    screens = addCreditBlock(screens, 0);
    expect(screens.credits?.[0].sections?.length).toBe(2);

    screens = addJukeboxTrack(screens);
    screens = updateJukeboxTrack(screens, 0, { asset: "assets/audio/theme.ogg", requires_achievement: "achievement_1" });
    screens = addJukeboxTrack(screens);
    screens = moveJukeboxTrack(screens, 0, 1);
    expect(screens.jukebox?.tracks?.[0].id).toBe("track_2");
  });

  it("renaming an achievement updates jukebox references and refuses bad ids", () => {
    let screens = emptyScreens();
    screens = addAchievement(screens);
    screens = updateAchievement(screens, 0, { title: "Rooftop" });
    screens = addJukeboxTrack(screens);
    screens = updateJukeboxTrack(screens, 0, { requires_achievement: "achievement_1" });
    const renamed = renameAchievement(screens, 0, "rooftop_talk");
    expect(renamed.error).toBeNull();
    expect(renamed.screens.jukebox?.tracks?.[0].requires_achievement).toBe("rooftop_talk");
    expect(renamed.screens.achievements?.[0].id).toBe("rooftop_talk");
    let two = addAchievement(renamed.screens);
    two = updateAchievement(two, 1, { title: "Second" });
    const duplicate = renameAchievement(two, 0, two.achievements![1].id);
    expect(duplicate.error).toBe("duplicate");
    expect(duplicate.screens).toBe(two);
  });


  it("deleting an achievement clears requires_achievement on every referencing track", () => {
    let screens = emptyScreens();
    screens = addAchievement(screens);
    screens = updateAchievement(screens, 0, { title: "First" });
    screens = addAchievement(screens);
    screens = updateAchievement(screens, 1, { title: "Second" });
    screens = addJukeboxTrack(screens);
    screens = updateJukeboxTrack(screens, 0, { requires_achievement: "achievement_1" });
    screens = addJukeboxTrack(screens);
    screens = updateJukeboxTrack(screens, 1, { requires_achievement: "achievement_1" });
    screens = addJukeboxTrack(screens);
    screens = updateJukeboxTrack(screens, 2, { requires_achievement: "achievement_2" });
    expect(achievementReferenceCount(screens, "achievement_1")).toBe(2);

    const after = removeAchievement(screens, 0);
    expect(after.achievements?.map((item) => item.id)).toEqual(["achievement_2"]);
    expect(after.jukebox?.tracks?.map((track) => track.requires_achievement)).toEqual([
      null,
      null,
      "achievement_2",
    ]);
    expect(achievementReferenceCount(after, "achievement_1")).toBe(0);
    // Input data is untouched (immutable action).
    expect(screens.jukebox?.tracks?.[0].requires_achievement).toBe("achievement_1");
  });

  it("reorders extras_order and keeps empty screens empty", () => {
    expect(effectiveExtrasOrder(null)).toEqual(["jukebox", "achievements", "credits"]);
    const empty = moveExtrasOrder(emptyScreens(), 0, 2);
    expect(screensHaveContent(empty)).toBe(false);
    let screens = addAchievement(emptyScreens());
    screens = moveExtrasOrder(screens, 0, 2);
    expect(screens.extras_order).toEqual(["achievements", "credits", "jukebox"]);
  });

  it("canonical output matches canonical_screens", () => {
    let screens: Screens = emptyScreens();
    screens = addHelpSection(screens);
    screens = updateHelpRow(screens, 0, 0, { keys: "H", action: "Hide UI" });
    screens = addAchievement(screens);
    screens = updateAchievement(screens, 0, {
      title: "Talk",
      condition: { all: [{ variable: "met_anna", op: "eq", value: true }] },
    });
    screens = addJukeboxTrack(screens);
    screens = updateJukeboxTrack(screens, 0, { title: "Theme", asset: "assets/audio/theme.ogg" });
    screens = moveAchievement(screens, 0, 0);
    const canonical = canonicalScreens(JSON.stringify(screens));
    const parsed = JSON.parse(canonical) as Screens;
    expect(parsed.help?.[0].rows?.[0]).toEqual({ keys: "H", action: "Hide UI" });
    expect(parsed.achievements?.[0].condition.all[0].variable).toBe("met_anna");
    expect(canonicalScreens(canonical)).toBe(canonical);
  });
});
