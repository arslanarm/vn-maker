// @vitest-environment jsdom
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import { setCurrentLocale } from "../i18n";
import type { Project } from "../gen/Project";
import {
  mockApi,
  mockLastStyleDownload,
  resetMock,
  seedMock,
} from "./mock";
import { localizeStyleError, styleErrorMessage } from "./style";

initSync({
  module: fs.readFileSync("src/wasm/vn_core_wasm_bg.wasm"),
});

const project: Project = {
  meta: {
    format_version: 7,
    title: "Test",
    game_id: "test",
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
};

function style(theme: Record<string, unknown>, id = "night") {
  return JSON.stringify({
    style_version: 1,
    id,
    name: "Night",
    license: "MIT",
    theme,
  });
}

async function waitForStyleInput(): Promise<HTMLInputElement> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const input = document.querySelector<HTMLInputElement>('input[data-style-import="1"]');
    if (input) return input;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("style file input was not created");
}

async function importFile(text: string, name = "night.vnstyle.json") {
  const promise = mockApi.styleImport();
  const input = await waitForStyleInput();
  const file = {
    name,
    size: new TextEncoder().encode(text).length,
    text: async () => text,
  };
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  input.dispatchEvent(new Event("change"));
  return promise;
}

describe("mock style API", () => {
  beforeEach(() => {
    resetMock();
    seedMock({ project, theme: null, screens: null, assets: [], issues: [] });
    setCurrentLocale("en");
  });
  afterEach(() => setCurrentLocale("en"));

  it("saves canonical JSON through the wasm validator and triggers a download", async () => {
    const name = await mockApi.styleSave(style({ dialogue: { box: { color: "#112233" } } }));
    expect(name).toBe("night.vnstyle.json");
    const download = mockLastStyleDownload();
    expect(download?.file_name).toBe("night.vnstyle.json");
    expect(download?.text.endsWith("\n")).toBe(true);
    expect(download?.text.startsWith('{\n  "style_version": 1,')).toBe(true);
    const parsed = JSON.parse(download!.text);
    expect(parsed.theme.dialogue.box.color).toBe("#112233");
  });

  it("maps save errors to localized codes", async () => {
    await expect(
      mockApi.styleSave(style({ strings: { menu: { new_game: "Start" } } })),
    ).rejects.toMatchObject({ code: "style.forbidden_key" });
    await expect(
      mockApi.styleSave(style({ screen: { base_width: 1920 } })),
    ).rejects.toMatchObject({ code: "style.forbidden_key" });
    await expect(mockApi.styleSave("{not json")).rejects.toMatchObject({ code: "style.parse" });
    await expect(mockApi.styleSave("x".repeat(1024 * 1024 + 1))).rejects.toMatchObject({
      code: "style.too_large",
    });
    await expect(
      mockApi.styleSave(`${style({})}${" ".repeat(300 * 1024)}`),
    ).rejects.toMatchObject({ code: "style.too_large" });
  });

  it("imports through a file input using the real wasm validator", async () => {
    const result = await importFile(style({ dialogue: { box: { color: "#112233" } } }));
    expect(result?.preset.id).toBe("night");
    expect(result?.issues).toEqual([]);
    const cancelledPromise = mockApi.styleImport();
    const input = await waitForStyleInput();
    input.dispatchEvent(new Event("cancel"));
    await expect(cancelledPromise).resolves.toBeNull();
  });

  it("reports missing assets as structured issues and formats them", async () => {
    const result = await importFile(
      style({ dialogue: { box: { image: "assets/images/missing.png" } } }),
    );
    expect(result?.issues.some((issue) => issue.kind === "theme_missing_asset")).toBe(true);
    expect(styleErrorMessage(result?.issues)).toContain("This style uses an image or sound");
    setCurrentLocale("ru");
    expect(styleErrorMessage(result?.issues)).toContain("Этот стиль использует изображение или звук");
  });

  it("returns the six bundled presets with catalogue ids", async () => {
    const presets = await mockApi.bundledStylePresets();
    expect(presets.map((preset) => preset.id)).toEqual([
      "classic_night",
      "paper",
      "high_contrast",
      "warm_ink",
      "mono",
      "arcade_blue",
    ]);
  });

  it("has en and ru error strings for every failure kind", () => {
    const cases = [
      { code: "style.cancelled" },
      { code: "style.too_large" },
      { code: "style.parse" },
      { code: "style.forbidden_key" },
      { code: "style.exists" },
      {
        issues: [
          {
            kind: "theme_missing_asset",
            field: "dialogue.box.image",
            params: { asset: "assets/images/missing.png" },
          },
        ],
      },
    ];
    for (const input of cases) {
      setCurrentLocale("en");
      const english = styleErrorMessage(input);
      setCurrentLocale("ru");
      const russian = styleErrorMessage(input);
      expect(english.length).toBeGreaterThan(0);
      expect(russian.length).toBeGreaterThan(0);
      expect(russian).not.toBe(english);
      expect(russian).toMatch(/[А-Яа-яЁё]/);
    }
  });

  it("keeps the parser error and the file name of a broken style for Details (P6 F5b)", async () => {
    const failure = await importFile("not json{", "broken.vnstyle.json").catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "style.parse", path: "broken.vnstyle.json" });
    const record = failure as { message: string; raw?: string };
    expect(record.message).toContain("This file isn’t a valid VN-Maker style");
    expect(record.raw).toBeTruthy();
    expect(record.raw).not.toBe(record.message);
    expect(record.raw).not.toContain("valid VN-Maker style");
  });

  it("native style.parse keeps raw details and params.file", () => {
    const localized = localizeStyleError({
      code: "style.parse",
      message: "style.vnstyle.json: expected value at line 1 column 1",
      details: "style.vnstyle.json: expected value at line 1 column 1",
      params: { file: "broken.vnstyle.json" },
    });
    expect(localized).toEqual({
      code: "style.parse",
      message: "This file isn’t a valid VN-Maker style. Choose a style file exported from VN-Maker.",
      raw: "style.vnstyle.json: expected value at line 1 column 1",
      path: "broken.vnstyle.json",
    });
    // Other codes keep the plain sentence only.
    expect(localizeStyleError({ code: "style.too_large", message: "Style file is larger than 1024 KiB." })).toEqual({
      code: "style.too_large",
      message: "This style file is too large. Choose a smaller style file.",
    });
  });
});
