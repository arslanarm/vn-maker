import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { initSync } from "../wasm/vn_core_wasm.js";
import type { Project } from "../gen/Project";
import { presentError } from "../problems/present";

initSync({
  module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)),
});
import {
  mockApi,
  mockAssetText,
  mockFailRecoveryWrite,
  mockSavedScreens,
  mockSetProjectDisk,
  mockSetProjectMissing,
  projectFileList,
  resetMock,
  seedMock,
} from "./mock";

const REAL_FONT = Array.from(fs.readFileSync(new URL("../../../../examples/demo/assets/fonts/LiberationSerif-Regular.ttf", import.meta.url)));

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
  it("lists web as available and streams vn-export's progress lines", async () => {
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
    expect(messages).toEqual([
      "Reading the project",
      "Checking the story",
      "Packing the game bundle",
      "Writing the web build",
      "Export finished",
    ]);
    expect(report.target).toBe("web");
    expect(report.bundle_size).toBeGreaterThan(0);
    expect(report.output_size).toBeGreaterThan(report.bundle_size);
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
    await expect(
      mockApi.assetsImport({
        kind: "font",
        sources: [{ kind: "bytes", name: "game.otf", bytes: [1] }],
      }),
    ).rejects.toMatchObject({
      code: "asset.import.licence_required",
      params: { name: "game.otf" },
      target: { kind: "none", reason: "global" },
    });
  });

  it("merges multiple font licences like the host", async () => {
    resetMock();
    seedMock({ project, theme: null, screens: null, assets: [], issues: [] });
    const report = await mockApi.assetsImport({
      kind: "font",
      sources: [
        { kind: "bytes", name: "game.otf", bytes: REAL_FONT },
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


describe("mock plain host errors", () => {
  it("uses stable codes for missing/corrupted/unsupported projects", async () => {
    resetMock();
    mockSetProjectMissing("missing-folder", true);
    await expect(mockApi.projectOpen("missing-folder")).rejects.toMatchObject({
      code: "io.open",
      target: { kind: "project_folder" },
    });
    mockSetProjectMissing("missing-folder", false);
    mockSetProjectDisk("broken", "{ not json");
    await expect(mockApi.projectOpen("broken")).rejects.toMatchObject({
      code: "format.parse",
      target: { kind: "project_folder" },
    });
    mockSetProjectDisk("future", JSON.stringify({ meta: { format_version: 12 } }));
    await expect(mockApi.projectOpen("future")).rejects.toMatchObject({
      code: "format.unsupported_version",
      params: { found: "12", supported: "11" },
      target: { kind: "project_folder" },
    });
    mockSetProjectDisk("broken", null);
    mockSetProjectDisk("future", null);
  });

  it("reports wrong kind and duplicate asset targets like the host", async () => {
    resetMock();
    seedMock({
      project,
      theme: null,
      screens: null,
      assets: [
        { path: "assets/images/a.png", kind: "image", bytes: 1 },
        { path: "assets/images/b.png", kind: "image", bytes: 1 },
      ],
      issues: [],
    });
    const report = await mockApi.assetsImport({
      kind: "audio",
      sources: [{ kind: "bytes", name: "cover.png", bytes: [1] }],
    });
    expect(report.errors).toEqual([
      expect.objectContaining({
        code: "asset.import.not_kind",
        params: { name: "cover.png", kind: "audio" },
        target: { kind: "none", reason: "global" },
      }),
    ]);
    await expect(
      mockApi.assetsRename({ asset: "assets/images/a.png", new_name: "b.png" }),
    ).rejects.toMatchObject({
      code: "asset.rename.exists",
      params: { name: "b.png" },
      target: { kind: "asset", assetPath: "assets/images/b.png" },
    });
  });

  it("presents every P5 mock failure in plain en and ru with a target or explicit none", async () => {
    const capture = async (promise: Promise<unknown>) => {
      try {
        await promise;
        throw new Error("expected rejection");
      } catch (error) {
        return error as { code: string; message: string; params?: Record<string, string>; target?: { kind: string } };
      }
    };
    const check = (
      error: unknown,
      enPart: string,
      ruPart: string,
      actionEn: string | null,
    ) => {
      const en = presentError(error as never, "en");
      const ru = presentError(error as never, "ru");
      expect(en.message).toContain(enPart);
      expect(ru.message).toContain(ruPart);
      expect(en.message).not.toBe(ru.message);
      if (actionEn === null) expect(en.action).toBeUndefined();
      else {
        expect(en.action?.label).toBe(actionEn);
        expect(ru.action?.label).not.toBe(actionEn);
      }
    };

    resetMock();
    mockSetProjectMissing("missing-folder", true);
    check(await capture(mockApi.projectOpen("missing-folder")), "project folder couldn’t be opened", "Папку проекта не удалось открыть", "Open project folder");
    mockSetProjectMissing("missing-folder", false);
    mockSetProjectDisk("broken", "{ not json");
    check(await capture(mockApi.projectOpen("broken")), "isn’t valid JSON", "некорректный JSON", "Open project folder");
    mockSetProjectDisk("future", JSON.stringify({ meta: { format_version: 12 } }));
    check(await capture(mockApi.projectOpen("future")), "newer version of VN-Maker", "более новой версии VN-Maker", "Open project folder");
    mockSetProjectDisk("broken", null);
    mockSetProjectDisk("future", null);

    seedMock({
      project,
      theme: null,
      screens: null,
      assets: [
        { path: "assets/images/a.png", kind: "image", bytes: 1 },
        { path: "assets/images/b.png", kind: "image", bytes: 1 },
      ],
      issues: [],
    });
    const report = await mockApi.assetsImport({
      kind: "audio",
      sources: [{ kind: "bytes", name: "cover.png", bytes: [1] }],
    });
    check(report.errors[0], "“cover.png” isn’t an audio file", "«cover.png» не является аудиофайлом", null);
    check(
      await capture(mockApi.assetsRename({ asset: "assets/images/a.png", new_name: "b.png" })),
      "“b.png” already exists",
      "«b.png» уже существует",
      "Open in Library",
    );
    check(
      await capture(mockApi.assetsImport({ kind: "font", sources: [{ kind: "bytes", name: "game.otf", bytes: [1] }] })),
      "“game.otf” needs its licence file",
      "Для «game.otf» нужен файл лицензии",
      null,
    );

    seedMock({ project, theme: null, screens: null, assets: [], issues: [] });
    await mockApi.projectOpen("demo");
    mockFailRecoveryWrite("quota");
    check(await capture(mockApi.recoveryWrite({ project, theme: null, screens: null })), "couldn’t write a recovery copy", "не смогло записать резервную копию", null);
    mockFailRecoveryWrite(null);
    const huge = { ...project, meta: { ...project.meta, title: "x".repeat(2 * 1024 * 1024 + 10) } };
    check(await capture(mockApi.recoveryWrite({ project: huge, theme: null, screens: null })), "project is too big", "Проект слишком большой", null);
    const other = presentError({ code: "recovery.other_window", params: { pid: "4321" }, details: "pid 4321" }, "en");
    expect(other.message).toContain("another VN-Maker window");
    expect(other.message).not.toContain("4321");
  });

  it("reports recovery failures with structured codes", async () => {
    resetMock();
    seedMock({ project, theme: null, screens: null, assets: [], issues: [] });
    await mockApi.projectOpen("demo");
    mockFailRecoveryWrite("quota");
    await expect(
      mockApi.recoveryWrite({ project, theme: null, screens: null }),
    ).rejects.toMatchObject({
      code: "recovery.write_failed",
      target: { kind: "none", reason: "global" },
    });
    mockFailRecoveryWrite(null);
    const huge = { ...project, meta: { ...project.meta, title: "x".repeat(2 * 1024 * 1024 + 10) } };
    await expect(
      mockApi.recoveryWrite({ project: huge, theme: null, screens: null }),
    ).rejects.toMatchObject({
      code: "recovery.too_large",
      params: { mib: "2" },
      target: { kind: "none", reason: "global" },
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


describe("mock asset rename extension", () => {
  it("rejects a wrong extension like the native host", async () => {
    resetMock();
    seedMock({
      project,
      theme: null,
      screens: null,
      assets: [{ path: "assets/images/a.png", kind: "image", bytes: 1 }],
      issues: [],
    });
    await expect(
      mockApi.assetsRename({ asset: "assets/images/a.png", new_name: "a.ogg" }),
    ).rejects.toMatchObject({
      code: "asset.rename.not_kind",
      params: { name: "a.ogg" },
      target: { kind: "asset", assetPath: "assets/images/a.png" },
    });
  });
});
