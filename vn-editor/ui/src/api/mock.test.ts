import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { mockApi, projectFileList, resetMock, seedMock } from "./mock";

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
    expect(projectFileList(project, { theme_version: 1 })).toContain("theme.json");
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
