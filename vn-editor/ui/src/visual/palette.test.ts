import fs from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { initSync, visual_elements as wasmVisualElements } from "../wasm/vn_core_wasm.js";
import type { ProjectSnapshot, Theme } from "../api/types";
import type { Screens } from "../gen/Screens";
import { mockApi, resetMock, seedMock } from "../api/mock";
import { createEditorStore } from "../state/editor";
import {
  TITLE_BUTTON_ACTIONS,
  UNSUPPORTED_PALETTE_KINDS,
  actionsForKind,
  applyPaletteInsertion,
  defaultPaletteAction,
  insertPaletteEntry,
  isPaletteActionShown,
  paletteFocusField,
  paletteInsertionIndex,
  paletteKindsForScreen,
  parseScreensFocusTarget,
  type PaletteSupportedKind,
} from "./palette";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});

function snapshot(theme: Theme | null = null, screens: Screens | null = null): ProjectSnapshot {
  return {
    project: {
      meta: {
        format_version: 7,
        title: "Palette",
        game_id: "palette",
        start_scene: "start",
        variables: [{ id: "met_anna", kind: "bool", default: false }],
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
    theme,
    screens,
    assets: [
      { path: "assets/audio/theme.ogg", kind: "audio", bytes: 10 },
      { path: "assets/images/icon.png", kind: "image", bytes: 10 },
    ],
    issues: [],
  };
}

async function openStore(theme: Theme | null = null, screens: Screens | null = null) {
  resetMock();
  seedMock(snapshot(theme, screens));
  const store = createEditorStore(mockApi);
  await store.getState().openPath("demo");
  return store;
}

describe("palette kinds per preview screen", () => {
  it("lists the E-core kinds that make sense on each screen", () => {
    expect(paletteKindsForScreen("title")).toEqual(["title_decoration", "title_button"]);
    expect(paletteKindsForScreen("splash")).toEqual(["splash"]);
    expect(paletteKindsForScreen("help")).toEqual(["help_section", "help_row", "menu_chrome_decoration"]);
    expect(paletteKindsForScreen("extras")).toEqual([
      "credit_page",
      "credit_block",
      "jukebox_track",
      "achievement",
      "menu_chrome_decoration",
    ]);
    expect(paletteKindsForScreen("game")).toEqual(["quick_button"]);
    for (const screen of ["settings", "save", "load", "pause", "backlog"]) {
      expect(paletteKindsForScreen(screen)).toEqual(["menu_chrome_decoration"]);
    }
    const reachable = new Set(
      ["title", "splash", "help", "extras", "game", "settings", "save", "load", "pause", "backlog"].flatMap(
        paletteKindsForScreen,
      ),
    );
    expect([...reachable].sort()).toEqual(
      [
        "achievement",
        "credit_block",
        "credit_page",
        "help_row",
        "help_section",
        "jukebox_track",
        "menu_chrome_decoration",
        "quick_button",
        "splash",
        "title_button",
        "title_decoration",
      ].sort(),
    );
    expect(UNSUPPORTED_PALETTE_KINDS).toEqual([
      "custom_element",
      "new_screen",
      "nvl",
      "per_screen_element",
    ]);
  });

  it("offers hidden/absent actions first and keeps both action lists stable", () => {
    expect(actionsForKind("title_button")).toEqual(TITLE_BUTTON_ACTIONS);
    expect(defaultPaletteAction("title_button", null)).toBe("new_game");
    expect(defaultPaletteAction("quick_button", null)).toBe("back");
    const theme = {
      title: { buttons: [{ action: "new_game", show: true }, { action: "help", show: false }] },
      quick_bar: { buttons: [{ action: "back", show: true }] },
    } as unknown as Theme;
    expect(defaultPaletteAction("title_button", theme)).toBe("continue");
    expect(defaultPaletteAction("quick_button", theme)).toBe("backlog");
    expect(paletteFocusField("achievement", "achievements[2]")).toBe("achievements[2].condition");
    expect(paletteFocusField("splash", "splash[1]")).toBe("splash[1]");
  });

  it("marks already-shown title/quick actions and resolves the selected help/credit scope", () => {
    const theme = {
      title: { buttons: [{ action: "new_game", show: true }, { action: "help", show: false }] },
      quick_bar: { buttons: [{ action: "back", show: true }, { action: "skip", show: false }] },
    } as unknown as Theme;
    expect(isPaletteActionShown("title_button", "new_game", theme)).toBe(true);
    expect(isPaletteActionShown("title_button", "help", theme)).toBe(false);
    expect(isPaletteActionShown("title_button", "credits", theme)).toBe(false);
    expect(isPaletteActionShown("quick_button", "back", theme)).toBe(true);
    expect(isPaletteActionShown("quick_button", "skip", theme)).toBe(false);
    expect(isPaletteActionShown("quick_button", "hint", theme)).toBe(false);
    expect(isPaletteActionShown("quick_button", "back", null)).toBe(false);

    expect(parseScreensFocusTarget("help[1]")).toEqual({ collection: "help", index: 1 });
    expect(parseScreensFocusTarget("help[1].rows[0].keys")).toEqual({ collection: "help", index: 1 });
    expect(parseScreensFocusTarget("credits[2].title")).toEqual({ collection: "credits", index: 2 });
    expect(parseScreensFocusTarget("splash[0].text")).toBeNull();
    expect(parseScreensFocusTarget(null)).toBeNull();

    const screens = {
      screens_version: 1,
      help: [{ id: "a" }, { id: "b" }, { id: "c" }],
      credits: [{ id: "p1" }, { id: "p2" }, { id: "p3" }],
      jukebox: { tracks: [] },
    } as unknown as Screens;
    expect(paletteInsertionIndex("help_row", screens, "help[1].rows[0]", null)).toBe(1);
    expect(paletteInsertionIndex("help_row", screens, null, "help.section.b")).toBe(1);
    expect(paletteInsertionIndex("help_row", screens, "help[0]", "help.section.b")).toBe(0);
    expect(paletteInsertionIndex("help_row", screens, "credits[0]", null)).toBe(2);
    expect(paletteInsertionIndex("help_row", screens, null, "help.rows")).toBe(2);
    expect(paletteInsertionIndex("help_row", screens, null, null)).toBe(2);
    expect(paletteInsertionIndex("credit_block", screens, "credits[1].sections[0]", null)).toBe(1);
    expect(paletteInsertionIndex("credit_block", screens, null, "extras.credits.p2")).toBe(1);
    expect(paletteInsertionIndex("credit_block", screens, null, "extras.credits")).toBe(2);
    expect(paletteInsertionIndex("credit_block", screens, "help[0]", null)).toBe(2);
    expect(paletteInsertionIndex("splash", screens, "help[0]", null)).toBeNull();
    expect(paletteInsertionIndex("help_row", null, null, null)).toBeNull();
  });
});

describe("palette registry consistency", () => {
  it("every element_id returned by E-core exists in visual_elements for the new value", async () => {
    let theme: Theme | null = null;
    let screens: Screens | null = null;
    const seen = new Set<PaletteSupportedKind>();

    async function insert(
      kind: PaletteSupportedKind,
      extra: { action?: string; asset?: string } = {},
    ) {
      seen.add(kind);
      const insertion = await insertPaletteEntry({ kind, theme, screens, ...extra });
      if (insertion.target === "theme") theme = insertion.value as Theme;
      else screens = insertion.value as Screens;
      const registry = JSON.parse(
        wasmVisualElements(JSON.stringify(theme), JSON.stringify(screens)),
      ) as Array<{ id: string }>;
      expect(registry.map((element) => element.id), `${kind} -> ${insertion.element_id}`).toContain(
        insertion.element_id,
      );
      expect(insertion.changed).toBe(true);
      return insertion;
    }

    const splash = await insert("splash");
    expect(splash.editor_path).toBe("splash[0]");
    await insert("help_section");
    const row = await insert("help_row");
    expect(row.editor_path).toBe("help[0].rows[1]");
    await insert("credit_page");
    const block = await insert("credit_block");
    expect(block.editor_path).toBe("credits[0].sections[1]");
    const track = await insert("jukebox_track", { asset: "assets/audio/theme.ogg" });
    expect(track.element_id).toBe("extras.jukebox.track.new_track");
    const achievement = await insert("achievement");
    expect(achievement.element_id).toBe("extras.achievement.new_achievement");
    const titleDecoration = await insert("title_decoration");
    expect(titleDecoration.element_id).toBe("title.decoration.0");
    const menuDecoration = await insert("menu_chrome_decoration");
    expect(menuDecoration.element_id).toBe("menus.chrome.decoration.0");
    const titleButton = await insert("title_button", { action: "help" });
    expect(titleButton.element_id).toBe("title.button.help");
    const quickButton = await insert("quick_button", { action: "hint" });
    expect(quickButton.element_id).toBe("game.quick.button.hint");

    for (const kind of [
      "splash",
      "help_section",
      "help_row",
      "credit_page",
      "credit_block",
      "jukebox_track",
      "achievement",
      "title_decoration",
      "menu_chrome_decoration",
      "title_button",
      "quick_button",
    ] as const) {
      expect(seen).toContain(kind);
    }
  });
});

describe("palette insertion scope", () => {
  it("inserts help rows and credit blocks into the requested index, otherwise into the last one", async () => {
    let screens: Screens | null = null;
    for (let i = 0; i < 3; i += 1) {
      screens = (await insertPaletteEntry({ kind: "help_section", theme: null, screens })).value as Screens;
    }
    const row = await insertPaletteEntry({ kind: "help_row", theme: null, screens, index: 1 });
    expect(row.editor_path).toBe("help[1].rows[1]");
    expect((row.value as Screens).help?.[0].rows).toHaveLength(1);
    expect((row.value as Screens).help?.[1].rows).toHaveLength(2);
    expect((row.value as Screens).help?.[2].rows).toHaveLength(1);
    const fallbackRow = await insertPaletteEntry({ kind: "help_row", theme: null, screens, index: 99 });
    expect(fallbackRow.editor_path).toBe("help[2].rows[1]");

    let credits: Screens | null = null;
    for (let i = 0; i < 3; i += 1) {
      credits = (await insertPaletteEntry({ kind: "credit_page", theme: null, screens: credits })).value as Screens;
    }
    const block = await insertPaletteEntry({ kind: "credit_block", theme: null, screens: credits, index: 1 });
    expect(block.editor_path).toBe("credits[1].sections[1]");
    expect((block.value as Screens).credits?.[0].sections).toHaveLength(1);
    expect((block.value as Screens).credits?.[1].sections).toHaveLength(2);
    expect((block.value as Screens).credits?.[2].sections).toHaveLength(1);
    const fallbackBlock = await insertPaletteEntry({ kind: "credit_block", theme: null, screens: credits, index: -1 });
    expect(fallbackBlock.editor_path).toBe("credits[2].sections[1]");
  });
});

describe("palette insert -> select -> form", () => {
  beforeEach(() => resetMock());

  it("commits a new achievement in one undo step, selects it and requests its condition field", async () => {
    const store = await openStore();
    const insertion = await insertPaletteEntry({
      kind: "achievement",
      theme: store.getState().snapshot?.theme ?? null,
      screens: store.getState().snapshot?.screens ?? null,
    });
    expect(applyPaletteInsertion(store, insertion, "achievement")).toBe(true);
    const state = store.getState();
    expect(state.snapshot?.screens?.achievements?.map((item) => item.id)).toEqual(["new_achievement"]);
    expect(state.visualEditMode).toBe(true);
    expect(state.visualSelectedId).toBe("extras.achievement.new_achievement");
    expect(state.tab).toBe("theme");
    expect(state.requestedScreensField).toBe("achievements[0].condition");
    expect(state.requestedThemeField).toBeNull();
    expect(state.notice).toBe("Element added — Ctrl+Z undoes it");
    expect(state.dirty).toBe(true);
    expect(state.canUndo).toBe(true);

    state.undo();
    expect(store.getState().snapshot?.screens?.achievements ?? []).toEqual([]);
    expect(store.getState().canUndo).toBe(false);
  });

  it("commits a new quick button in one undo step, selects it and requests its theme field", async () => {
    const store = await openStore();
    const before = JSON.stringify(store.getState().snapshot?.theme ?? null);
    const insertion = await insertPaletteEntry({
      kind: "quick_button",
      theme: store.getState().snapshot?.theme ?? null,
      screens: store.getState().snapshot?.screens ?? null,
      action: "back",
    });
    expect(applyPaletteInsertion(store, insertion, "quick_button")).toBe(true);
    const state = store.getState();
    expect(state.visualEditMode).toBe(true);
    expect(state.visualSelectedId).toBe("game.quick.button.back");
    expect(state.requestedThemeField).toMatch(/^quick_bar\.buttons\[\d+\]$/);
    expect(state.requestedScreensField).toBeNull();
    expect(
      (state.snapshot?.theme as unknown as { quick_bar?: { buttons?: Array<{ action?: string }> } })
        ?.quick_bar?.buttons?.map((button) => button.action),
    ).toContain("back");
    expect(state.canUndo).toBe(true);
    state.undo();
    expect(JSON.stringify(store.getState().snapshot?.theme ?? null)).toBe(before);
    expect(store.getState().canUndo).toBe(false);
  });

  it("selects an already-shown button and shows the already-shown notice without an undo step", async () => {
    const store = await openStore();
    const before = await snapshotJson(store);
    const insertion = await insertPaletteEntry({
      kind: "title_button",
      theme: store.getState().snapshot?.theme ?? null,
      screens: store.getState().snapshot?.screens ?? null,
      action: "new_game",
    });
    expect(insertion.changed).toBe(false);
    expect(applyPaletteInsertion(store, insertion, "title_button")).toBe(true);
    const state = store.getState();
    expect(state.visualSelectedId).toBe("title.button.new_game");
    expect(state.requestedThemeField).toMatch(/^title\.buttons\[\d+\]$/);
    expect(state.notice).toBe("This button is already shown");
    expect(state.canUndo).toBe(false);
    expect(await snapshotJson(store)).toBe(before);
  });
});

async function snapshotJson(store: Awaited<ReturnType<typeof openStore>>): Promise<string> {
  return JSON.stringify({
    theme: store.getState().snapshot?.theme ?? null,
    screens: store.getState().snapshot?.screens ?? null,
  });
}
