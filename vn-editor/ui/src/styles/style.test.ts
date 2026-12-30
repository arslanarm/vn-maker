// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import type { ProjectSnapshot, StylePreset } from "../api/types";
import { mockApi, mockLastStyleDownload, resetMock, seedMock } from "../api/mock";
import { styleErrorMessage, styleErrorRaw } from "../api/style";
import { setCurrentLocale, t } from "../i18n";
import { createEditorStore } from "../state/editor";
import { DEFAULT_THEME, setPath, themeForEditing } from "../theme/defaults";
import {
  activeStylePreset,
  buildStylePresetFromTheme,
  mergeStylePreset,
  presetDisplayDescription,
  presetDisplayName,
  styleHasPlacement,
  styleIdFromName,
  styleIssueMessages,
  styleApplyReady,
  styleMissingAssetsFromIssues,
  uniqueStyleId,
  uniqueStylePresetId,
} from "./style";

initSync({
  module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm"),
});

const snapshot: ProjectSnapshot = {
  project: {
    meta: {
      format_version: 7,
      title: "Style test",
      game_id: "style_test",
      start_scene: "start",
      variables: [],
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
  screens: null,
  assets: [],
  issues: [],
};

async function openStore() {
  resetMock();
  seedMock(snapshot);
  const store = createEditorStore(mockApi);
  await store.getState().openPath("demo");
  return store;
}

describe("style gallery helpers", () => {
  it("Apply is not ready while the merge is of a theme the store no longer holds (#n4dmst45)", () => {
    const before = themeForEditing(null) as any;
    const undone = themeForEditing(null) as any;
    const ready = { selectedId: "noir", merged: { id: "noir", base: before }, previewError: false, blocked: false, storedTheme: before };
    expect(styleApplyReady(ready)).toBe(true);
    // Undo replaced the store's theme: the merge is stale until the next one.
    expect(styleApplyReady({ ...ready, storedTheme: undone })).toBe(false);
    expect(styleApplyReady({ ...ready, merged: { id: "noir", base: undone }, storedTheme: undone })).toBe(true);
    // The other reasons stay.
    expect(styleApplyReady({ ...ready, merged: { id: "other", base: before } })).toBe(false);
    expect(styleApplyReady({ ...ready, selectedId: null })).toBe(false);
    expect(styleApplyReady({ ...ready, merged: null })).toBe(false);
    expect(styleApplyReady({ ...ready, previewError: true })).toBe(false);
    expect(styleApplyReady({ ...ready, blocked: true })).toBe(false);
  });


  beforeEach(() => {
    resetMock();
    seedMock(snapshot);
    setCurrentLocale("en");
  });
  afterEach(() => setCurrentLocale("en"));

  it("merges a bundled preset over the current theme leaf-wise without committing", async () => {
    const presets = await mockApi.bundledStylePresets();
    const paper = presets.find((preset) => preset.id === "paper")!;
    const base = setPath(themeForEditing(null), "hotspots.highlight.fill", "#123456");
    const before = JSON.stringify(base);
    const merged = await mergeStylePreset(paper, base, []);
    expect(merged.issues).toEqual([]);
    expect(merged.theme.dialogue.box.color).toBe("#fffaf0");
    expect(merged.theme.dialogue.text.color).toBe("#2b241d");
    // Unspecified keys and project content stay as they were.
    expect(merged.theme.hotspots.highlight.fill).toBe("#123456");
    expect(merged.theme.fonts).toEqual(base.fonts);
    expect(merged.theme.strings).toEqual(base.strings);
    expect(JSON.stringify(base)).toBe(before);
    expect(presetDisplayName(paper, true)).toBe("Paper");
    setCurrentLocale("ru");
    expect(presetDisplayName(paper, true)).toBe("Бумага");
    // A user style named like a bundled preset keeps its own name/description.
    const userPaper = { ...paper, name: "Paper", description: "My own paper" };
    expect(presetDisplayName(userPaper, false)).toBe("Paper");
    expect(presetDisplayDescription(userPaper, false)).toBe("My own paper");
    expect(presetDisplayName(paper, true)).toBe("Бумага");
    expect(presetDisplayDescription(paper, true)).toContain("Тёплый бумажный крем");
  });

  it("builds non-empty unique ids for Cyrillic names and preset collisions", () => {
    expect(styleIdFromName("Ночь")).toBe("noch");
    expect(styleIdFromName("Моя тема")).toBe("moya_tema");
    expect(styleIdFromName("Ёж и Юла")).toBe("ezh_i_yula");
    expect(styleIdFromName("!!!")).toBe("my_style");
    expect(styleIdFromName("Paper")).toBe("paper");
    expect(uniqueStyleId("noch", [])).toBe("noch");
    expect(uniqueStyleId("noch", ["noch"])).toBe("noch_2");
    expect(uniqueStyleId("noch", ["noch", "noch_2"])).toBe("noch_3");
    expect(uniqueStyleId("paper", ["classic_night", "paper", "paper_2"])).toBe("paper_3");
    const imported = {
      style_version: 1,
      id: "paper",
      name: "Paper",
      license: "MIT",
      theme: {},
    };
    const taken = ["classic_night", "paper", "my_night"];
    expect(uniqueStylePresetId(imported, taken).id).toBe("paper_2");
    expect(uniqueStylePresetId({ ...imported, id: "my_night" }, taken).id).toBe("my_night_2");
    expect(uniqueStylePresetId({ ...imported, id: "fresh" }, taken).id).toBe("fresh");
  });

  it("previews a preset with missing assets as plain issues and detects placement", async () => {
    const preset = {
      style_version: 1,
      id: "needs_art",
      name: "Needs art",
      license: "MIT",
      theme: {
        dialogue: { box: { image: "assets/images/missing.png" } },
        title: { logo_positioning: { anchor: "top_left", offset: { x: 1, y: 2 } } },
      },
    };
    expect(styleHasPlacement(preset)).toBe(true);
    expect(styleHasPlacement({ ...preset, theme: { dialogue: { box: { color: "#000000" } } } })).toBe(false);
    const merged = await mergeStylePreset(preset, themeForEditing(null), []);
    expect(styleMissingAssetsFromIssues(merged.issues)).toContain("assets/images/missing.png");
    setCurrentLocale("en");
    expect(styleIssueMessages(merged.issues).join(" ")).toContain("A theme image or sound is missing");
    expect(styleIssueMessages(merged.issues).join(" ")).not.toContain("assets/images/missing.png");
    setCurrentLocale("ru");
    expect(styleIssueMessages(merged.issues).join(" ")).toContain("не хватает изображения или звука темы");
    expect(styleIssueMessages(merged.issues).join(" ")).not.toContain("assets/images/missing.png");
  });

  it("applies a merged preset as exactly one undo step in the editor store", async () => {
    const store = await openStore();
    const presets = await mockApi.bundledStylePresets();
    const paper = presets.find((preset) => preset.id === "paper")!;
    const base = themeForEditing(store.getState().snapshot?.theme ?? null);
    const before = JSON.stringify(store.getState().snapshot?.theme ?? null);
    const merged = await mergeStylePreset(paper, base, []);
    store.getState().updateTheme(merged.theme);
    expect(store.getState().canUndo).toBe(true);
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().snapshot?.theme?.dialogue?.box?.color).toBe("#fffaf0");
    expect(store.getState().canRedo).toBe(false);
    store.getState().undo();
    expect(JSON.stringify(store.getState().snapshot?.theme ?? null)).toBe(before);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().dirty).toBe(false);
    store.getState().redo();
    expect(store.getState().snapshot?.theme?.dialogue?.box?.color).toBe("#fffaf0");
    store.getState().undo();
  });

  it("builds a look-only save payload with metadata and canonical style validation", async () => {
    let theme = themeForEditing(DEFAULT_THEME);
    theme = setPath(theme, "dialogue.box.color", "#112233") as typeof theme;
    theme = setPath(theme, "strings.menu.new_game", "Start") as typeof theme;
    theme = setPath(theme, "title.buttons", [{ action: "new_game", label: "Play" }]) as typeof theme;
    const preset = await buildStylePresetFromTheme(theme, {
      name: "  My Night  ",
      description: "  Cozy  ",
      author: " Artist ",
      license: "CC0-1.0",
    });
    expect(preset.theme_version).toBe(4);
    expect(preset.id).toBe("my_night");
    expect(preset.name).toBe("My Night");
    expect(preset.description).toBe("Cozy");
    expect(preset.author).toBe("Artist");
    expect(preset.license).toBe("CC0-1.0");
    const patch = preset.theme as Record<string, any>;
    expect(patch.dialogue.box.color).toBe("#112233");
    expect(patch.theme_version).toBeUndefined();
    expect(patch.strings).toBeUndefined();
    expect(patch.title?.buttons).toBeUndefined();
    expect(patch.options?.groups).toBeUndefined();
    expect(styleIdFromName("Мой стиль")).toBe("moy_stil");
    const suffixed = await buildStylePresetFromTheme(
      theme,
      { name: "Ночь", description: "", author: "", license: "CC0-1.0" },
      "noch_2",
    );
    expect(suffixed.id).toBe("noch_2");

    const saved = await mockApi.styleSave(JSON.stringify(preset));
    expect(saved).toBe("my_night.vnstyle.json");
    const download = mockLastStyleDownload();
    expect(download?.text).toBe(
      `${JSON.stringify(JSON.parse(download!.text), null, 2)}\n`,
    );
    expect(download?.text).toContain('"style_version": 1');
    expect(download?.text).toContain('"theme_version": 4');
    expect(download?.text).not.toContain("Start");
  });

  it("plainly explains a style from a newer theme version and keeps the raw version in Details", () => {
    const error = {
      code: "style.parse",
      message: "style.vnstyle.json: theme_version 5 is newer than this editor supports (v4)",
    };
    setCurrentLocale("en");
    expect(styleErrorMessage(error)).toBe("This style was made in a newer VN-Maker. Update VN-Maker to use it.");
    expect(styleErrorRaw(error)).toContain("theme_version 5");
    setCurrentLocale("ru");
    expect(styleErrorMessage(error)).toBe("Этот стиль сделан в более новой версии VN-Maker. Обновите VN-Maker, чтобы его использовать.");
    expect(styleErrorRaw(error)).toContain("theme_version 5");
  });

  it("maps style save/import errors to plain en and ru messages", async () => {
    const preset = {
      style_version: 1,
      id: "a",
      name: "A",
      license: "MIT",
      theme: { strings: { menu: { new_game: "Start" } } },
    };
    const forbidden = await mockApi.styleSave(JSON.stringify(preset)).catch((error: unknown) => error);
    setCurrentLocale("en");
    expect(styleErrorMessage(forbidden)).toContain("resolution or structure");
    setCurrentLocale("ru");
    expect(styleErrorMessage(forbidden)).toMatch(/[А-Яа-яЁё]/);
    expect(styleErrorMessage(forbidden)).toContain("разрешение или структуру");
    setCurrentLocale("en");
    const invalid = await mockApi.styleSave("{not json").catch((error: unknown) => error);
    expect(styleErrorMessage(invalid)).toContain("isn’t a valid VN-Maker style");
  });

  it("detects the active style only while every preset patch leaf matches", () => {
    const paper = {
      style_version: 1,
      id: "paper",
      name: "Paper",
      license: "CC0-1.0",
      theme: { dialogue: { box: { color: "#fffaf0", image: null } }, title: { background_color: "#e8dcc6" } },
    };
    const theme = {
      dialogue: { box: { color: "#fffaf0", opacity: 0.9 } },
      title: { background_color: "#e8dcc6" },
      fonts: { ui: { path: "own.ttf" } },
    };
    expect(activeStylePreset(theme, [paper])?.id).toBe("paper");
    expect(activeStylePreset({ ...theme, dialogue: { box: { color: "#000000" } } }, [paper])).toBeNull();
  });

  it("sees every built-in style right after it is applied, whichever was there before", async () => {
    const dir = path.resolve(__dirname, "../../../../presets");
    const presets = fs.readdirSync(dir).filter((file) => file.endsWith(".vnstyle.json")).map((file) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as StylePreset);
    expect(presets).toHaveLength(6);
    let theme = themeForEditing(null);
    for (const preset of [...presets, ...presets.slice().reverse()]) {
      theme = (await mergeStylePreset(preset, theme, [])).theme as typeof theme;
      expect(activeStylePreset(theme, presets)?.id).toBe(preset.id);
    }
  });

  it("still sees the style once applied over the artist's own files, which its null leaves (#cy9e4fyb)", () => {
    const paper = {
      style_version: 1,
      id: "paper",
      name: "Paper",
      license: "CC0-1.0",
      theme: { title: { background_color: "#e8dcc6", background: null, button: { normal: { image: null } } }, fonts: { dialogue: null } },
    };
    const applied = {
      title: { background_color: "#e8dcc6", background: "assets/images/own.png", button: { normal: {} } },
      fonts: { dialogue: { path: "assets/fonts/own.ttf" } },
    };
    expect(activeStylePreset(applied, [paper])?.id).toBe("paper");
    // A frame is the style's: the artist's own button picture means another look.
    const framed = { ...applied, title: { ...applied.title, button: { normal: { image: "assets/images/own_button.png" } } } };
    expect(activeStylePreset(framed, [paper])).toBeNull();
  });
});
