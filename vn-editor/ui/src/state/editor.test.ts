import { describe, expect, it, vi } from "vitest";
import type { EditorApi, ProjectSnapshot } from "../api/types";
import { createEditorStore } from "./editor";

const snapshot: ProjectSnapshot = {
  project: {
    meta: {
      format_version: 2,
      title: "Test",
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
  assets: [],
  issues: [],
};

function api(): EditorApi {
  return {
    info: vi.fn(async () => ({ version: "test", data_dir: "", templates_dir: "", mock: true })),
    recentProjects: vi.fn(async () => []),
    recentRemove: vi.fn(async () => undefined),
    projectCreate: vi.fn(async () => snapshot),
    projectOpen: vi.fn(async () => snapshot),
    projectSave: vi.fn(async () => ({ written: ["project.json"], removed: [] })),
    projectReveal: vi.fn(async () => undefined),
    assetsList: vi.fn(async () => []),
    validateProject: vi.fn(async () => ({
      issues: [],
      theme_issues: [],
      runtime_stuck: null,
    })),
    pickFolder: vi.fn(async () => null),
    pickImportFiles: vi.fn(async () => []),
    pickSaveFolder: vi.fn(async () => null),
    exportTargets: vi.fn(async () => []),
    fontStatus: vi.fn(async () => ({ source: "missing" as const })),
    exportProject: vi.fn(async () => ({
      target: "web" as const,
      output: "/tmp/out",
      game_name: "Test",
      bundle_size: 1,
      warnings: [],
    })),
    revealExport: vi.fn(async () => undefined),
  };
}

describe("editor store", () => {
  it("opens a project, selects the start scene and saves cleanly", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    expect(store.getState().snapshot?.project.meta.title).toBe("Test");
    expect(store.getState().sceneId).toBe("start");
    expect(store.getState().dirty).toBe(false);

    await store.getState().save();
    expect(client.projectSave).toHaveBeenCalledOnce();
    expect(store.getState().notice).toBe("Saved");
    expect(store.getState().dirty).toBe(false);
  });

  it("keeps the project and reports a save error", async () => {
    const client = api();
    client.projectSave = vi.fn(async () => {
      throw new Error("disk full");
    });
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    await store.getState().save();
    expect(store.getState().snapshot).not.toBeNull();
    expect(store.getState().error).toContain("disk full");
  });

  it("creates a new project and selects its start scene", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().create({
      parent_dir: "/tmp",
      title: "New",
      base_width: 1280,
      base_height: 720,
    });
    expect(store.getState().snapshot).not.toBeNull();
    expect(store.getState().sceneId).toBe("start");
    expect(store.getState().saving).toBe(false);
  });
});

describe("save before export", () => {
  it("saves a dirty project before the export proceeds", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.setState({ dirty: true });
    await expect(store.getState().saveIfDirty()).resolves.toBe(true);
    expect(client.projectSave).toHaveBeenCalledOnce();
    expect(store.getState().dirty).toBe(false);
  });

  it("keeps export blocked when the pre-export save fails", async () => {
    const client = api();
    client.projectSave = vi.fn(async () => {
      throw new Error("disk full");
    });
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.setState({ dirty: true });
    await expect(store.getState().saveIfDirty()).resolves.toBe(false);
    expect(store.getState().error).toContain("disk full");
  });
});
