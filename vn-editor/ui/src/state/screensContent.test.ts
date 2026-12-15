import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import { canonical_screens as canonicalScreens } from "../wasm/vn_core_wasm.js";
import type { ProjectSnapshot } from "../api/types";
import { mockApi, mockSavedScreens, resetMock, seedMock } from "../api/mock";
import { createEditorStore } from "./editor";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});

function snapshot(withScreens: boolean): ProjectSnapshot {
  return {
    project: {
      meta: {
        format_version: 2,
        title: "Content",
        game_id: "content",
        start_scene: "start",
        variables: [
          { id: "met_anna", kind: "bool", default: false },
          { id: "score", kind: "int", default: 0 },
        ],
      },
      characters: {},
      scenes: {
        start: {
          id: "start",
          title: "Start",
          graph_pos: { x: 0, y: 0 },
          steps: [],
          exit: { type: "end" },
        },
      },
    },
    theme: null,
    screens: withScreens
      ? { screens_version: 1, jukebox: { tracks: [] } }
      : null,
    assets: [
      { path: "assets/audio/theme.ogg", kind: "audio", bytes: 10 },
      { path: "assets/images/icon.png", kind: "image", bytes: 10 },
    ],
    issues: [],
  };
}

async function open(withScreens = false) {
  resetMock();
  seedMock(snapshot(withScreens));
  const store = createEditorStore(mockApi);
  await store.getState().openPath("demo");
  return store;
}

describe("screens content store actions", () => {
  beforeEach(() => resetMock());

  it("adds, edits, reorders and removes splash/help/credits items", async () => {
    const store = await open(false);
    store.getState().addSplashEntry();
    store.getState().addSplashEntry();
    store.getState().updateSplashEntry(0, { text: "First" });
    store.getState().updateSplashEntry(1, { text: "Second" });
    store.getState().moveSplashEntry(1, 0);
    expect(store.getState().getScreens()?.splash?.map((item) => item.text)).toEqual([
      "Second",
      "First",
    ]);
    store.getState().removeSplashEntry(1);
    expect(store.getState().getScreens()?.splash).toHaveLength(1);

    store.getState().addHelpSection();
    store.getState().addHelpRow(0);
    store.getState().updateHelpRow(0, 0, { keys: "H", action: "Hide UI" });
    store.getState().updateHelpRow(0, 1, { keys: "Esc", action: "Pause" });
    store.getState().moveHelpRow(0, 1, 0);
    expect(store.getState().getScreens()?.help?.[0].rows?.[0].keys).toBe("Esc");
    store.getState().addHelpSection();
    store.getState().moveHelpSection(1, 0);
    expect(store.getState().getScreens()?.help?.[0].id).toBe("help_2");
    store.getState().removeHelpRow(0, 0);
    expect(store.getState().getScreens()?.help?.[0].rows).toHaveLength(0);
    store.getState().removeHelpSection(0);
    expect(store.getState().getScreens()?.help).toHaveLength(1);

    store.getState().addCreditPage();
    store.getState().updateCreditPage(0, { title: "Credits" });
    store.getState().addCreditBlock(0);
    store.getState().updateCreditBlock(0, 1, { heading: "Art", body: "By me" });
    store.getState().moveCreditBlock(0, 1, 0);
    expect(store.getState().getScreens()?.credits?.[0].sections?.[0].heading).toBe("Art");
    store.getState().removeCreditBlock(0, 0);
    expect(store.getState().getScreens()?.credits?.[0].sections).toHaveLength(1);
    store.getState().moveCreditPage(0, 0);
    store.getState().removeCreditPage(0);
    expect(store.getState().getScreens()?.credits).toHaveLength(0);
  });

  it("adds achievements and jukebox tracks, renames refs, and saves canonical screens.json", async () => {
    const store = await open(false);
    store.getState().addAchievement();
    store.getState().updateAchievement(0, {
      title: "Talk",
      description: "Meet Anna",
      condition: { all: [{ variable: "met_anna", op: "eq", value: true }] },
    });
    expect(store.getState().renameAchievement(0, "rooftop_talk")).toBe(true);
    store.getState().addJukeboxTrack();
    store.getState().updateJukeboxTrack(0, {
      title: "Theme",
      asset: "assets/audio/theme.ogg",
      loop: true,
      requires_achievement: "rooftop_talk",
    });
    store.getState().moveJukeboxTrack(0, 0);
    store.getState().updateJukeboxTrack(0, { requires_achievement: "rooftop_talk" });

    // Duplicate achievement id is refused and leaves the data untouched.
    store.getState().addAchievement();
    const before = store.getState().getScreens();
    expect(store.getState().renameAchievement(1, "rooftop_talk")).toBe(false);
    expect(store.getState().getScreens()).toBe(before);
    expect(store.getState().error).toContain("already used");
    store.getState().removeAchievement(1);

    store.getState().moveExtrasOrder(0, 2);
    expect(store.getState().getScreens()?.extras_order).toEqual([
      "achievements",
      "credits",
      "jukebox",
    ]);

    const current = store.getState().getScreens()!;
    expect(await store.getState().save()).toBe(true);
    const expected = canonicalScreens(JSON.stringify(current));
    expect(mockSavedScreens()).toBe(expected);
    const saved = JSON.parse(expected) as {
      jukebox: { tracks: Array<{ requires_achievement?: string }> };
      achievements: Array<{ id: string }>;
    };
    expect(saved.jukebox.tracks[0].requires_achievement).toBe("rooftop_talk");
    expect(saved.achievements[0].id).toBe("rooftop_talk");
  });

  it("saves no screens.json when content is empty", async () => {
    const store = await open(false);
    store.getState().addSplashEntry();
    store.getState().removeSplashEntry(0);
    expect(store.getState().getScreens()?.splash).toEqual([]);
    expect(await store.getState().save()).toBe(true);
    expect(mockSavedScreens()).toBeNull();

    // extras_order alone is not content and must not create screens.json.
    store.getState().patchScreens((screens) => ({
      ...screens,
      splash: [],
      help: [],
      credits: [],
      achievements: [],
      jukebox: { tracks: [] },
      extras_order: ["jukebox", "achievements", "credits"],
    }));
    expect(await store.getState().save()).toBe(true);
    expect(mockSavedScreens()).toBeNull();
  });
});
