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
  paletteFocusField,
  paletteKindsForScreen,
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
});
