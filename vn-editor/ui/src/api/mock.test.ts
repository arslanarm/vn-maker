import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { mockApi, mockAssetText, projectFileList, resetMock, seedMock } from "./mock";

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
    seedMock({ project, theme: null, assets: [], issues: [] });
    const report = await mockApi.assetsImport({
      kind: "font",
      sources: [{ kind: "bytes", name: "game.otf", bytes: [1] }],
    });
    expect(report.imported).toEqual([]);
    expect(report.errors.join(" ")).toContain("licence");
  });

  it("merges multiple font licences like the host", async () => {
    resetMock();
    seedMock({ project, theme: null, assets: [], issues: [] });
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
    seedMock({ project, theme: null, assets: [], issues: [] });
    await expect(
      mockApi.previewStart({ start_scene: "missing" }),
    ).rejects.toMatchObject({
      code: "validation",
      message: expect.stringContaining('scene "missing"'),
    });
  });
});
