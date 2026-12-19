// #n4dmst45: a Screens Content edit right after an undone add or delete,
// before the page draws the undone list, must hit the entry the artist sees,
// not whatever now sits at the drawn index.
import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import type { ProjectSnapshot } from "../api/types";
import type { Screens } from "../gen/Screens";
import { mockApi, resetMock, seedMock } from "../api/mock";
import { createEditorStore } from "../state/editor";
import { themeForEditing } from "../theme/defaults";
import { emptyScreens } from "./screens";
import { childNow, contentActionsNow, contentArgsNow, entryNow } from "./screensContentNow";

initSync({
  module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm"),
});

const snapshot: ProjectSnapshot = {
  project: {
    meta: { format_version: 7, title: "Content", game_id: "content", start_scene: "start", variables: [] },
    characters: {},
    scenes: { start: { id: "start", title: "Start", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } } },
  },
  theme: themeForEditing(null) as unknown as ProjectSnapshot["theme"],
  screens: null,
  assets: [],
  issues: [],
};

async function openStore() {
  resetMock();
  seedMock(structuredClone(snapshot));
  const store = createEditorStore(mockApi);
  await store.getState().openPath("demo");
  return store;
}

type Store = Awaited<ReturnType<typeof openStore>>;

const screensOf = (store: Store) => store.getState().snapshot!.screens;
const splashText = (store: Store) => (screensOf(store)?.splash ?? []).map((entry) => entry.text);
/** The page's actions as drawn with `drawn` (the last render's screens). */
const page = (store: Store, drawn: Screens | null) => contentActionsNow(store.getState(), drawn, () => screensOf(store));

async function twoSplashEntries(store: Store) {
  store.getState().addSplashEntry();
  page(store, screensOf(store)).updateSplashEntry(0, { text: "Studio" });
  store.getState().addSplashEntry();
  page(store, screensOf(store)).updateSplashEntry(1, { text: "Presents" });
  expect(splashText(store)).toEqual(["Studio", "Presents"]);
}

describe("Screens Content edits find the drawn entry in the screens now (#n4dmst45)", () => {
  beforeEach(() => resetMock());

  it("Undo of a delete, then an immediate edit, changes the entry the artist sees and keeps the Undo", async () => {
    const store = await openStore();
    await twoSplashEntries(store);
    page(store, screensOf(store)).removeSplashEntry(0);
    expect(splashText(store)).toEqual(["Presents"]);

    // The page draws ["Presents"]; Undo brings "Studio" back at 0, no render follows.
    const drawn = screensOf(store);
    store.getState().undo();
    expect(splashText(store)).toEqual(["Studio", "Presents"]);

    // Typing in the drawn row 0 ("Presents"). The old call hit index 0, "Studio".
    page(store, drawn).updateSplashEntry(0, { text: "Presents!" });
    expect(splashText(store)).toEqual(["Studio", "Presents!"]);

    // One more Undo takes back only the edit.
    store.getState().undo();
    expect(splashText(store)).toEqual(["Studio", "Presents"]);
  });

  it("Undo of an add, then an immediate edit or delete of the added entry, does nothing", async () => {
    const store = await openStore();
    await twoSplashEntries(store);
    store.getState().addSplashEntry();
    const drawn = screensOf(store);
    store.getState().undo();
    expect(splashText(store)).toEqual(["Studio", "Presents"]);

    page(store, drawn).updateSplashEntry(2, { text: "Gone" });
    page(store, drawn).removeSplashEntry(2);
    expect(splashText(store)).toEqual(["Studio", "Presents"]);
    expect(page(store, drawn).renameAchievement(0, "x")).toBe(false);
  });

  it("help rows and credit blocks (no id) are found by their content, then by an unchanged count", () => {
    const drawn: Screens = {
      ...emptyScreens(),
      help: [{ id: "keys", title: "Keys", rows: [{ keys: "Space", action: "Next" }, { keys: "Esc", action: "Menu" }] }],
    };
    // Undo brought a row back in front: "Esc" moved from 1 to 2.
    const now: Screens = {
      ...emptyScreens(),
      help: [
        { id: "other", title: "Other", rows: [] },
        { id: "keys", title: "Keys", rows: [{ keys: "Space", action: "Next" }, { keys: "F5", action: "Save" }, { keys: "Esc", action: "Menu" }] },
      ],
    };
    expect(entryNow(drawn, now, "help", 0)).toBe(1);
    expect(childNow(drawn, now, "help", 0, 1)).toEqual([1, 2]);
    expect(contentArgsNow("updateHelpRow", [0, 1, { keys: "Q" }], drawn, now)).toEqual([1, 2, { keys: "Q" }]);
    expect(contentArgsNow("moveHelpRow", [0, 0, 1], drawn, now)).toEqual([1, 0, 2]);

    // Typing changed the row's own text, nothing came or went: same index.
    const typed: Screens = {
      ...emptyScreens(),
      help: [{ id: "keys", title: "Keys", rows: [{ keys: "Space", action: "Next" }, { keys: "Esc", action: "Men" }] }],
    };
    expect(childNow(drawn, typed, "help", 0, 1)).toEqual([0, 1]);
    // The row is gone and the count changed: nothing to do.
    const fewer: Screens = { ...emptyScreens(), help: [{ id: "keys", title: "Keys", rows: [{ keys: "Space", action: "Next" }] }] };
    expect(childNow(drawn, fewer, "help", 0, 1)).toBeNull();
    // Two equal rows keep their order by copy.
    const twins: Screens = {
      ...emptyScreens(),
      credits: [{ id: "c", title: "C", sections: [{ heading: "A", body: "" }, { heading: "A", body: "" }] }],
    };
    const twinsNow: Screens = {
      ...emptyScreens(),
      credits: [{ id: "c", title: "C", sections: [{ heading: "B", body: "" }, { heading: "A", body: "" }, { heading: "A", body: "" }] }],
    };
    expect(childNow(twins, twinsNow, "credits", 0, 1)).toEqual([0, 2]);
  });

  it("without a project the drawn index is kept", async () => {
    const calls: unknown[][] = [];
    const store = { updateSplashEntry: (...args: unknown[]) => calls.push(args) } as any;
    contentActionsNow(store, null, () => undefined).updateSplashEntry(3, { text: "x" });
    expect(calls).toEqual([[3, { text: "x" }]]);
  });
});
