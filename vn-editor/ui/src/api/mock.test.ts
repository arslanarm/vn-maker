import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import type { Project } from "../gen/Project";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});
import {
  mockApi,
  mockAssetText,
  mockSavedScreens,
  projectFileList,
  resetMock,
  seedMock,
} from "./mock";

const project: Project = {
  meta: {
    format_version: 2,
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

describe("mock adapter", () => {
  it("lists canonical project files with and without a theme", () => {
    expect(projectFileList(project, null)).toEqual([
      "project.json",
      "scenes/start.json",
    ]);
    expect(projectFileList(project, { theme_version: 2 })).toContain("theme.json");
  });
});

describe("mock export", () => {
  it("lists web as available and streams two progress messages", async () => {
    resetMock();
    seedMock({
      project: {
        ...project,
        meta: { ...project.meta, title: "Demo" },
      },
      theme: null,
      screens: null,
      assets: [],
      issues: [],
    });
    const targets = await mockApi.exportTargets();
    expect(targets.find((item) => item.target === "web")?.available).toBe(true);
    expect(targets.find((item) => item.target === "linux")?.available).toBe(false);

    const messages: string[] = [];
    const report = await mockApi.exportProject(
      { run_id: "run-1", target: "web", out_dir: "/mock/exports" },
      (message) => messages.push(message),
    );
    expect(messages).toHaveLength(2);
    expect(report.target).toBe("web");
    expect(report.bundle_size).toBeGreaterThan(0);
  });
});

describe("mock assets", () => {
  it("imports collision-safe files and deletes an unreferenced one", async () => {
    resetMock();
    seedMock({
      project: { ...project, characters: {}, scenes: { ...project.scenes } },
      theme: null,
      screens: null,
      assets: [],
      issues: [],
    });
    const source = { kind: "bytes" as const, name: "bg.png", bytes: [1, 2, 3] };
    const first = await mockApi.assetsImport({ kind: "image", sources: [source] });
    expect(first.imported).toEqual(["assets/images/bg.png"]);
    const second = await mockApi.assetsImport({ kind: "image", sources: [source] });
    expect(second.imported).toEqual(["assets/images/bg_2.png"]);

    const current = (await mockApi.assetsList())[0];
    const block = await mockApi.assetsDelete({ asset: current.path, force: false });
    expect(block.removed).toBe(true);
  });

  it("requires a licence for font imports", async () => {
    resetMock();
    seedMock({ project, theme: null, screens: null, assets: [], issues: [] });
    const report = await mockApi.assetsImport({
      kind: "font",
      sources: [{ kind: "bytes", name: "game.otf", bytes: [1] }],
    });
    expect(report.imported).toEqual([]);
    expect(report.errors.join(" ")).toContain("licence");
  });

  it("merges multiple font licences like the host", async () => {
    resetMock();
    seedMock({ project, theme: null, screens: null, assets: [], issues: [] });
    const report = await mockApi.assetsImport({
      kind: "font",
      sources: [
        { kind: "bytes", name: "game.otf", bytes: [1] },
        { kind: "bytes", name: "OFL.txt", bytes: Array.from(new TextEncoder().encode("ofl body")) },
        { kind: "bytes", name: "NOTICE.md", bytes: Array.from(new TextEncoder().encode("notice body")) },
      ],
    });
    expect(report.licences).toBe(2);
    const merged = mockAssetText("assets/fonts/game_LICENSE.txt");
    expect(merged).toContain("==== OFL.txt ====");
    expect(merged).toContain("==== NOTICE.md ====");
    expect(merged).toContain("ofl body");
    expect(merged).toContain("notice body");
  });

  it("throws command errors with the Tauri wire shape", async () => {
    resetMock();
    seedMock({ project, theme: null, screens: null, assets: [], issues: [] });
    await expect(
      mockApi.previewStart({ start_scene: "missing" }),
    ).rejects.toMatchObject({
      code: "preview.start",
      target: { kind: "project_field", field: "start_scene" },
      raw: expect.stringContaining('scene "missing"'),
    });
  });
});


describe("mock screens.json", () => {
  const screens = {
    screens_version: 1,
    splash: [{ id: "intro", text: "Hello", click_to_continue: true }],
    jukebox: {
      tracks: [{ id: "theme", title: "Theme", asset: "assets/audio/theme.ogg", loop: true }],
    },
  };

  it("lists screens.json and saves it through the canonical wasm writer", async () => {
    resetMock();
    seedMock({ project, theme: null, screens: null, assets: [], issues: [] });
    expect(projectFileList(project, null, screens)).toContain("screens.json");
    expect(projectFileList(project, null, null)).not.toContain("screens.json");
    const result = await mockApi.projectSave({ project, theme: null, screens });
    expect(result.written).toContain("screens.json");
    expect(result.removed).not.toContain("screens.json");
    const saved = mockSavedScreens();
    expect(saved).toBeTruthy();
    expect(saved).not.toContain("click_to_continue");
    expect(saved).not.toContain("\"loop\"");
    expect(JSON.parse(saved!).jukebox.tracks[0].asset).toBe("assets/audio/theme.ogg");
    expect(saved!.endsWith("\n")).toBe(true);
  });

  it("removes screens.json when the saved screens have no content", async () => {
    resetMock();
    seedMock({ project, theme: null, screens, assets: [], issues: [] });
    const result = await mockApi.projectSave({ project, theme: null, screens: null });
    expect(result.written).not.toContain("screens.json");
    expect(result.removed).toContain("screens.json");
    expect(mockSavedScreens()).toBeNull();

    // extras_order alone is not content: saving deletes screens.json and lists no file.
    resetMock();
    seedMock({ project, theme: null, screens, assets: [], issues: [] });
    const orderOnly = {
      screens_version: 1,
      extras_order: ["jukebox", "achievements", "credits"],
    };
    expect(projectFileList(project, null, orderOnly)).not.toContain("screens.json");
    const saved = await mockApi.projectSave({ project, theme: null, screens: orderOnly });
    expect(saved.written).not.toContain("screens.json");
    expect(saved.removed).toContain("screens.json");
    expect(mockSavedScreens()).toBeNull();
  });

  it("validates screens content against project assets and variables", async () => {
    resetMock();
    seedMock({
      project,
      theme: null,
      screens: null,
      assets: [{ path: "assets/audio/theme.ogg", kind: "audio", bytes: 1 }],
      issues: [],
    });
    const report = await mockApi.validateProject({
      project,
      theme: null,
      screens: {
        screens_version: 1,
        jukebox: { tracks: [{ id: "t", title: "T", asset: "assets/audio/missing.ogg" }] },
      },
    });
    expect(report.screens_issues.some((issue) => issue.kind === "screens_invalid")).toBe(true);
    expect(report.screens_issues[0].params?.reason).toBe("missing_asset");
  });
});
