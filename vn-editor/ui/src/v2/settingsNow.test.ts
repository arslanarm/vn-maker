// #ywu3cd6a: a setting field or "Reset" used right after Undo, before the
// panel draws the undone theme or screens, must change the document as it is
// now, not the one drawn before the Undo (which would silently undo the Undo).
import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import type { ProjectSnapshot } from "../api/types";
import type { Screens } from "../gen/Screens";
import { mockApi, resetMock, seedMock } from "../api/mock";
import { createEditorStore } from "../state/editor";
import { emptyScreens } from "../project/screens";
import { themeForEditing, type Theme } from "../theme/defaults";
import { getValueAtPath } from "../theme/themeEdit";
import { updateSettingDocument } from "../theme/inspector";
import { settingFor } from "../theme/settingsCatalog";
import { resetPaths, settingsEditor } from "./settingsEdit";

initSync({
  module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm"),
});

const SPEED = "extras.credits.scroll_speed";
const AUTO = "extras.credits.auto_scroll";
const WORDS = "splash[0].text";

const snapshot: ProjectSnapshot = {
  project: {
    meta: { format_version: 7, title: "Settings", game_id: "settings", start_scene: "start", variables: [] },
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

/** What a panel draws from the store, and its edit helper bound to that draw. */
function panel(store: Store) {
  const stored = {
    theme: () => store.getState().snapshot?.theme as Theme | null | undefined,
    screens: () => store.getState().snapshot?.screens,
  };
  const draw = () => ({
    theme: themeForEditing(stored.theme() ?? null),
    screens: stored.screens() ?? emptyScreens(),
  });
  const editorFor = (drawn: ReturnType<typeof draw>) =>
    settingsEditor(
      drawn.theme,
      drawn.screens,
      (next) => store.getState().updateTheme(next),
      (next) => store.getState().setScreens(next),
      stored,
    );
  return { draw, editorFor };
}

function themeValue(store: Store, path: string) {
  return getValueAtPath(themeForEditing(store.getState().snapshot!.theme as Theme), path);
}

describe("setting fields and Reset use the document at the key, not the last render's (#ywu3cd6a)", () => {
  beforeEach(() => resetMock());

  it("Undo then an immediate field edit with no render in between keeps the Undo", async () => {
    const store = await openStore();
    const { draw, editorFor } = panel(store);
    const auto = settingFor(AUTO)!;
    const speed = settingFor(SPEED)!;

    editorFor(draw())(false, (now) => updateSettingDocument(now, auto, true, false));
    expect(themeValue(store, AUTO)).toBe(true);
    editorFor(draw())(false, (now) => updateSettingDocument(now, speed, 120, false));
    expect(themeValue(store, SPEED)).toBe(120);

    // The panel draws the speed; then Undo (back to the speed before 120)
    // and the next key comes with no render in between.
    const drawn = draw();
    store.getState().undo();
    const undone = themeValue(store, SPEED);
    expect(undone).not.toBe(120);

    // A field elsewhere in the panel: turn auto scroll off.
    // The old handler built it on the drawn theme and brought 120 back.
    expect(getValueAtPath(updateSettingDocument(drawn.theme, auto, false, false), SPEED)).toBe(120);
    editorFor(drawn)(false, (now) => updateSettingDocument(now, auto, false, false));
    expect(themeValue(store, AUTO)).toBe(false);
    expect(themeValue(store, SPEED)).toBe(undone);

    // One more Undo takes back only the field edit.
    store.getState().undo();
    expect(themeValue(store, AUTO)).toBe(true);
    expect(themeValue(store, SPEED)).toBe(undone);
  });

  it("Undo then an immediate Reset resets the undone theme and keeps the Undo", async () => {
    const store = await openStore();
    const { draw, editorFor } = panel(store);
    const auto = settingFor(AUTO)!;
    const speed = settingFor(SPEED)!;

    editorFor(draw())(false, (now) => updateSettingDocument(now, speed, 120, false));
    editorFor(draw())(false, (now) => updateSettingDocument(now, auto, true, false));

    // Drawn with auto scroll on; Undo turns it back off; Reset on the speed row.
    const drawn = draw();
    store.getState().undo();
    expect(themeValue(store, AUTO)).not.toBe(true);
    const reset = (now: Theme | Screens) => resetPaths({ paths: [SPEED], setting: speed, document: now, isScreens: false });
    expect(getValueAtPath(reset(drawn.theme), AUTO)).toBe(true); // what the old handler wrote
    editorFor(drawn)(false, reset);
    expect(themeValue(store, AUTO)).not.toBe(true);
    expect(themeValue(store, SPEED)).not.toBe(120);

    // One more Undo takes back only the Reset.
    store.getState().undo();
    expect(themeValue(store, SPEED)).toBe(120);
    expect(themeValue(store, AUTO)).not.toBe(true);
  });

  it("screens (project content): Undo then an immediate field edit keeps the Undo", async () => {
    const store = await openStore();
    const { draw, editorFor } = panel(store);
    const words = settingFor(WORDS, "screens")!;
    const splash = () => (store.getState().snapshot!.screens?.splash ?? []).map((entry) => entry.text);

    store.getState().addSplashEntry();
    editorFor(draw())(true, (now) => updateSettingDocument(now, words, "Studio", true));
    store.getState().addSplashEntry();
    expect(splash()).toEqual(["Studio", expect.anything()]);

    // Drawn with two entries; Undo removes the second; then the first entry's words change.
    const drawn = draw();
    store.getState().undo();
    expect(splash()).toEqual(["Studio"]);
    editorFor(drawn)(true, (now) => updateSettingDocument(now, words, "Studio Two", true));
    expect(splash()).toEqual(["Studio Two"]);

    store.getState().undo();
    expect(splash()).toEqual(["Studio"]);
  });
});
