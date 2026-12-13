import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { projectFileList } from "./mock";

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
