// #dgpepc7a: a list key or click right after Undo, before the panel draws the
// undone theme, must change the theme as it is now, not the one drawn before
// the Undo (which would silently undo the Undo).
import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import type { ProjectSnapshot } from "../api/types";
import { mockApi, resetMock, seedMock } from "../api/mock";
import { createEditorStore } from "../state/editor";
import { themeForEditing } from "./defaults";
import {
  moveOptionGroupItem,
  optionGroupItems,
  optionItemsNow,
  rowNow,
} from "./themeLists";
import { themeEditor, themeNow } from "./editNow";

initSync({
  module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm"),
});

const OWNER = "options.group.display";

function theme() {
  return {
    ...themeForEditing(null),
    options: {
      groups: [
        { id: "display", tab: "", title_key: "", column: 0, items: ["display.fullscreen", "skip.unread", "skip.after_choices"] },
        { id: "sound", tab: "", title_key: "", column: 1, items: ["volume.master"] },
      ],
    },
  };
}

const snapshot: ProjectSnapshot = {
  project: {
    meta: { format_version: 7, title: "Lists", game_id: "lists", start_scene: "start", variables: [] },
    characters: {},
    scenes: { start: { id: "start", title: "Start", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } } },
  },
  theme: theme() as unknown as ProjectSnapshot["theme"],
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

describe("list edits use the theme at the key, not the last render's (#dgpepc7a)", () => {
  beforeEach(() => resetMock());

  it("Undo then an immediate Alt+↓ with no render in between moves the undone list and keeps the Undo", async () => {
    const store = await openStore();
    const stored = () => {
      const current = store.getState().snapshot;
      return current ? current.theme : undefined;
    };
    const items = () => optionGroupItems(themeForEditing(store.getState().snapshot!.theme), 0);
    const onTheme = (next: ReturnType<typeof themeForEditing>) => store.getState().updateTheme(next);

    // Remove "skip.unread" from the drawn list.
    let drawn = themeForEditing(stored()!);
    themeEditor(stored, drawn, onTheme)((now) => optionItemsNow.remove(now, drawn, OWNER, 1));
    expect(items()).toEqual(["display.fullscreen", "skip.after_choices"]);

    // The panel draws the removal; then Undo, and no render follows.
    drawn = themeForEditing(stored()!);
    store.getState().undo();
    expect(items()).toEqual(["display.fullscreen", "skip.unread", "skip.after_choices"]);

    // What the old handler did: build on the drawn theme and lose the Undo.
    expect(optionGroupItems(moveOptionGroupItem(drawn, 0, 0, 1), 0)).toEqual(["skip.after_choices", "display.fullscreen"]);

    // Alt+↓ on the drawn first row ("display.fullscreen"), with the stale drawn theme.
    themeEditor(stored, drawn, onTheme)((now) => optionItemsNow.move(now, drawn, OWNER, 0, 1));
    expect(items()).toEqual(["skip.unread", "display.fullscreen", "skip.after_choices"]);

    // One Undo takes back only the move.
    store.getState().undo();
    expect(items()).toEqual(["display.fullscreen", "skip.unread", "skip.after_choices"]);
  });

  it("a row is found by its key in the theme now; a row that is gone does nothing", () => {
    expect(rowNow(["a", "c"], ["a", "b", "c"], 1)).toBe(2);
    expect(rowNow(["a", "c"], ["a", "b"], 1)).toBeNull();
    expect(rowNow(["a"], ["a"], 3)).toBeNull();

    const drawn = theme();
    const now = { ...theme(), options: { groups: [{ ...theme().options.groups[0], items: ["skip.unread", "display.fullscreen"] }, theme().options.groups[1]] } };
    // Remove the drawn row 2 ("skip.after_choices"): it is gone now.
    expect(optionItemsNow.remove(now, drawn, OWNER, 2)).toBeNull();
    // Remove the drawn row 0 ("display.fullscreen"): it is row 1 now.
    expect(optionGroupItems(optionItemsNow.remove(now, drawn, OWNER, 0)!, 0)).toEqual(["skip.unread"]);
    // Moving past the end does nothing.
    expect(optionItemsNow.move(now, drawn, OWNER, 0, 1)).toBeNull();
    // Adding a setting the group now has already does nothing.
    expect(optionItemsNow.add(now, OWNER, "skip.unread")).toBeNull();
  });

  it("without a project the drawn theme is used; with one, the stored theme for editing", () => {
    const drawn = theme();
    expect(themeNow(undefined, drawn)).toBe(drawn);
    expect(themeNow(null, drawn)).toEqual(themeForEditing(null));
  });
});
