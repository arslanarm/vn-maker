import { describe, expect, it, vi } from "vitest";
import type { EditorApi, ProjectSnapshot, ValidationReport } from "../api/types";
import { createEditorStore } from "./editor";
import { DEFAULT_THEME } from "../theme/defaults";
import { setPlayerTakesLeadIn } from "../visual/playerLeadInSupport";
import { leadInChain, leadInScene, playerLeadIn } from "../scene/leadIn";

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
  screens: null,
  assets: [],
  issues: [],
};

function api(): EditorApi {
  return {
    info: vi.fn(async () => ({ version: "test", data_dir: "", templates_dir: "", mock: true })),
    audioPreviewSupport: vi.fn(async () => ({ available: true, reason: null })),
    recentProjects: vi.fn(async () => []),
    recentRemove: vi.fn(async () => undefined),
    projectCreate: vi.fn(async () => snapshot),
    projectOpen: vi.fn(async () => snapshot),
    projectSave: vi.fn(async () => ({ written: ["project.json"], removed: [] })),
    projectReveal: vi.fn(async () => undefined),
    recoveryRead: vi.fn(async () => null),
    windowRestarted: vi.fn(async () => null),
    projectClose: vi.fn(async () => undefined),
    previewClose: vi.fn(async () => undefined),
    recoveryWrite: vi.fn(async (req) => ({
      saved_at_ms: 1,
      base_hash: "fnv1a64:0000000000000000",
      editor_instance_id: "test-instance-1234",
      ...req,
    })),
    recoveryClear: vi.fn(async () => undefined),
    recoverySetAside: vi.fn(async () => undefined),
    recoveryDropAside: vi.fn(async () => undefined),
    assetsList: vi.fn(async () => []),
    fontFile: vi.fn(async () => new ArrayBuffer(0)),
    fontCheck: vi.fn(async () => ({ name: "", licence: null })),
    fontAdd: vi.fn(async () => ({ font: "", licence: "" })),
    assetsImport: vi.fn(async () => ({ imported: [], skipped: [], errors: [] })),
    animationImport: vi.fn(async () => ({ asset: "", frame_count: 0, width: 0, height: 0, frames: [], issues: [] })),
    animationFrame: vi.fn(async () => null),
    animationInfo: vi.fn(async () => ({
      asset: "",
      source: { kind: "sequence" as const, frames: [] },
      fps: 12,
      delays_ms: null,
      mode: "once" as const,
      loop_start: 0,
      rest_frame: null,
      scale: 1,
      frames: [],
      frame_count: 0,
      width: 1,
      height: 1,
    })),
    assetsDelete: vi.fn(async () => ({ removed: true, references: [] })),
    assetsRename: vi.fn(async () => ({ asset: "", references: [] })),
    assetPreview: vi.fn(async () => null),
    validateProject: vi.fn(async () => ({
      issues: [],
      theme_issues: [],
      screens_issues: [],
      runtime_stuck: null,
    })),
    defaultProjectsDir: vi.fn(async () => "/mock/Documents/VN-Maker"),
    pickFolder: vi.fn(async () => null),
    pickImportFiles: vi.fn(async () => []),
    pickSaveFolder: vi.fn(async () => null),
    styleSave: vi.fn(async () => "style.vnstyle.json"),
    styleImport: vi.fn(async () => null),
    myStylesList: vi.fn(async () => []),
    myStylesSave: vi.fn(async () => "style.vnstyle.json"),
    myStylesDelete: vi.fn(async () => undefined),
    bundledStylePresets: vi.fn(async () => []),
    tutorialInfo: vi.fn(async () => ({ available: false, reason: "missing", source_hash: "", working_project: null, baseline: null, completed: [], locale_variant: "en" as const, style_floor: {} })),
    tutorialStart: vi.fn(async () => snapshot),
    tutorialReset: vi.fn(async () => snapshot),
    tutorialSetProgress: vi.fn(async () => undefined),
    exampleOpen: vi.fn(async () => ({ path: "example", snapshot })),
    exportTargets: vi.fn(async () => []),
    buildTemplates: vi.fn(async () => undefined),
    fontStatus: vi.fn(async () => ({ source: "missing" as const })),
    exportProject: vi.fn(async () => ({
      target: "web" as const,
      output: "/tmp/out",
      game_name: "Test",
      bundle_size: 1,
      warnings: [],
    })),
    revealExport: vi.fn(async () => undefined),
    previewStart: vi.fn(async () => ({ url: "/?preview=1&scene=start", mock: true })),
    previewStill: vi.fn(async () => ({ url: "/mock-player/index.html?still=1&audio=0", mock: true })),
    previewStillCleanup: vi.fn(async () => undefined),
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
    // No banner over the preview: the status bar says "Saved" (#xxy9c2rp).
    expect(store.getState().notice).toBeNull();
    expect(store.getState().saveCount).toBe(1);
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

  it("presents a project open error instead of classifying it as preview validation", async () => {
    const client = api();
    client.projectOpen = vi.fn(async () => {
      throw {
        code: "format.parse",
        message: "theme.json: unknown field `foo` at line 3",
        details: "theme.json: unknown field `foo` at line 3",
      };
    });
    const store = createEditorStore(client);
    await store.getState().openPath("/tmp/broken");
    expect(store.getState().snapshot).toBeNull();
    expect(store.getState().error).toBe(
      "A project file couldn’t be read because it isn’t valid JSON. Restore it from a backup.",
    );
    expect(store.getState().error).not.toContain("theme.json");
    expect(store.getState().errorProblems).toBe(false);
    expect(store.getState().errorPreviewSource).toBeNull();
  });

  it("startPreview validation errors point at Problems and keep their source", async () => {
    const client = api();
    client.previewStart = vi.fn(async () => {
      throw {
        code: "validation",
        message: "preview validation failed",
        issues: [{ severity: "error", kind: "theme_value", field: "title.x", message: "bad" }],
      };
    });
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    await store.getState().startPreview();
    expect(store.getState().errorProblems).toBe(true);
    expect(store.getState().errorPreviewSource).toBe("theme");
    expect(store.getState().error).toContain("Theme has problems");
  });

  it("shows a preview audio warning as a runtime warning", async () => {
    const store = createEditorStore(api());
    await store.getState().openPath("demo");
    store.getState().previewWarning(
      "Sound is unavailable: this system has no OGG decoder (GStreamer) or audio output.",
    );
    const warnings = store.getState().runtimeIssues;
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      severity: "warning",
      field: "runtime",
      kind: "missing_asset",
    });
    expect(warnings[0].message).toContain("GStreamer");
  });

  it("marks dirty, validates after edits and refuses to delete the last scene", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.getState().renameScene("start", "Renamed");
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().snapshot?.project.scenes.start.title).toBe("Renamed");
    await store.getState().validateNow();
    expect(client.validateProject).toHaveBeenCalledOnce();

    store.getState().deleteScene("start");
    expect(store.getState().error).toContain("Choose another start scene");
    expect(store.getState().snapshot?.project.scenes.start).toBeTruthy();
  });

  it("adds, updates, moves and deletes steps and scenes", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.getState().addStep("start", "line");
    let scene = store.getState().snapshot!.project.scenes.start;
    expect(scene.steps).toHaveLength(1);
    const step = scene.steps[0];
    if (step.type === "line") {
      store.getState().updateStep("start", 0, { ...step, text: "Hello" });
    }
    scene = store.getState().snapshot!.project.scenes.start;
    expect(scene.steps[0].type === "line" && scene.steps[0].text).toBe("Hello");

    store.getState().duplicateAt("start", 0);
    expect(store.getState().snapshot!.project.scenes.start.steps).toHaveLength(2);
    store.getState().moveStepAt("start", 0, 1);
    store.getState().removeStep("start", 0);
    expect(store.getState().snapshot!.project.scenes.start.steps).toHaveLength(1);

    const sceneId = store.getState().addScene();
    expect(store.getState().snapshot!.project.scenes[sceneId]).toBeTruthy();
    store.getState().deleteScene(sceneId);
    expect(store.getState().snapshot!.project.scenes[sceneId]).toBeFalsy();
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

  it("adds, renames, retypes, reorders and deletes project variables", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    expect(
      store.getState().addVariable({ id: "trust", kind: "int", default: 0 }),
    ).toBe(true);
    expect(
      store.getState().addVariable({ id: "trust", kind: "int", default: 0 }),
    ).toBe(false);
    expect(store.getState().addVariable({ id: "Bad-Id", kind: "bool", default: false })).toBe(false);
    expect(
      store.getState().addVariable({ id: "has_key", kind: "bool", default: false }),
    ).toBe(true);
    expect(store.getState().renameVariable("trust", "courage")).toBe(true);
    expect(store.getState().renameVariable("courage", "has_key")).toBe(false);
    store.getState().retypeVariable("courage", "bool");
    expect(store.getState().snapshot?.project.meta.variables[0]).toMatchObject({
      id: "courage",
      kind: "bool",
      default: false,
    });
    store.getState().reorderVariables(1, 0);
    expect(store.getState().snapshot?.project.meta.variables[0].id).toBe("has_key");
    store.getState().setVariableDefault("has_key", true);
    expect(store.getState().snapshot?.project.meta.variables[0].default).toBe(true);
    store.getState().deleteVariable("courage");
    expect(store.getState().snapshot?.project.meta.variables.map((item) => item.id)).toEqual([
      "has_key",
    ]);
  });

  it("keeps a plain-data screens slice with get/set/patch and dirty validation", async () => {
    const client = api();
    const screens = {
      screens_version: 1,
      splash: [{ id: "s", text: "Hello" }],
      jukebox: { tracks: [{ id: "t", title: "T", asset: "assets/audio/theme.ogg" }] },
    };
    const withScreens: ProjectSnapshot = { ...snapshot, screens };
    client.projectOpen = vi.fn(async () => withScreens);
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    expect(store.getState().getScreens()?.splash?.[0].text).toBe("Hello");
    expect(store.getState().screens).toEqual(screens);

    store.getState().patchScreens((current) => ({
      ...current,
      jukebox: {
        tracks: current.jukebox?.tracks?.map((track) => ({ ...track, id: "renamed" })),
      },
    }));
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().getScreens()?.jukebox?.tracks?.[0].id).toBe("renamed");
    // Original plain data is untouched (undo-friendly immutable patch).
    expect(screens.jukebox.tracks[0].id).toBe("t");

    client.projectSave = vi.fn(async () => ({ written: ["screens.json"], removed: [] }));
    await store.getState().save();
    expect(client.projectSave).toHaveBeenCalledWith(
      expect.objectContaining({ screens: store.getState().getScreens() }),
    );

    store.getState().setScreens(null);
    expect(store.getState().getScreens()).toBeNull();
    expect(store.getState().snapshot?.screens).toBeNull();
  });

  it("drops a stale screens validation result after newer screens validation", async () => {
    const client = api();
    const staleIssue = {
      severity: "error" as const,
      kind: "screens_invalid" as const,
      field: "jukebox.tracks[0].asset",
      message: "stale missing jukebox asset",
      params: { reason: "missing_asset", asset: "assets/audio/old.ogg" },
      target: { kind: "screens_field" as const, path: "jukebox.tracks[0].asset" },
    };
    const freshIssue = {
      severity: "error" as const,
      kind: "screens_invalid" as const,
      field: "help.sections[0].title",
      message: "fresh screens issue",
      params: {},
      target: { kind: "screens_field" as const, path: "help.sections[0].title" },
    };
    let resolveStale!: (report: ValidationReport) => void;
    let calls = 0;
    client.validateProject = vi.fn((): Promise<ValidationReport> => {
      calls += 1;
      if (calls === 1) {
        return new Promise<ValidationReport>((resolve) => {
          resolveStale = resolve;
        });
      }
      return Promise.resolve({
        issues: [],
        theme_issues: [],
        screens_issues: [freshIssue],
        runtime_stuck: null,
      });
    });
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    const stale = store.getState().validateNow();
    store.getState().setScreens({
      screens_version: 1,
      help: [{ id: "h", title: "Help", rows: [] }],
    });
    await store.getState().validateNow();
    expect(
      store.getState().snapshot!.issues.some((item) => item.message === "fresh screens issue"),
    ).toBe(true);
    resolveStale({
      issues: [],
      theme_issues: [],
      screens_issues: [staleIssue],
      runtime_stuck: null,
    });
    await stale;
    const messages = store.getState().snapshot!.issues.map((item) => item.message);
    expect(messages).toContain("fresh screens issue");
    expect(messages).not.toContain("stale missing jukebox asset");
  });

  it("Play from here sends unsaved project, theme and screens without saving", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.getState().renameScene("start", "Unsaved scene title");
    store.getState().updateTheme(DEFAULT_THEME);
    const screens = {
      screens_version: 1,
      help: [{ id: "keys", title: "Keys", rows: [{ keys: "H", action: "Unsaved help" }] }],
    };
    store.getState().setScreens(screens);
    client.previewStart = vi.fn(async () => ({ url: "/mock-player/index.html?scene=start", mock: true }));
    expect(store.getState().dirty).toBe(true);
    await store.getState().startPreview();
    expect(client.projectSave).not.toHaveBeenCalled();
    expect(store.getState().dirty).toBe(true);
    expect(client.previewStart).toHaveBeenCalledWith(
      expect.objectContaining({
        start_scene: "start",
        project_json: JSON.stringify(store.getState().snapshot!.project),
        theme_json: JSON.stringify(DEFAULT_THEME),
        screens_json: JSON.stringify(screens),
      }),
    );
    expect(store.getState().preview?.mock).toBe(true);
  });

  it("Play from a scene sends the lead-in its still gets, only to a player that takes one (#f7na4bzp)", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.getState().mutateProject((project) => ({
      ...project,
      scenes: {
        start: { ...project.scenes.start, exit: { type: "goto", scene: "next" } },
        next: { id: "next", title: "Next", graph_pos: { x: 1, y: 0 }, steps: [], exit: { type: "end" } },
      },
    }) as never);
    store.getState().selectScene("next");
    client.previewStart = vi.fn(async () => ({ url: "/mock-player/index.html?scene=next", mock: true }));
    setPlayerTakesLeadIn(true);
    await store.getState().startPreview();
    expect(client.previewStart).toHaveBeenLastCalledWith(expect.objectContaining({ start_scene: "next", lead_in: ["start"] }));
    // An older player: no lead-in, as before.
    setPlayerTakesLeadIn(false);
    await store.getState().startPreview();
    expect(client.previewStart).toHaveBeenLastCalledWith(expect.not.objectContaining({ lead_in: expect.anything() }));
    // The start scene has none.
    setPlayerTakesLeadIn(true);
    store.getState().selectScene("start");
    await store.getState().startPreview();
    expect(client.previewStart).toHaveBeenLastCalledWith(expect.not.objectContaining({ lead_in: expect.anything() }));
    setPlayerTakesLeadIn(false);
  });

  it("Play from a moment with two paths sends the same lead-in its «Показано» note names (#f7na4bzp nit)", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.getState().mutateProject((project) => ({
      ...project,
      meta: { ...project.meta, start_scene: "a" },
      scenes: {
        a: {
          id: "a", title: "A", graph_pos: { x: 0, y: 0 }, steps: [],
          exit: { type: "choice", options: [{ text: "to c", target: "c" }, { text: "to b", target: "b" }] },
        },
        b: { id: "b", title: "B", graph_pos: { x: 1, y: 0 }, steps: [], exit: { type: "goto", scene: "d" } },
        c: { id: "c", title: "C", graph_pos: { x: 2, y: 0 }, steps: [], exit: { type: "goto", scene: "d" } },
        d: {
          id: "d", title: "D", graph_pos: { x: 3, y: 0 },
          steps: [{ type: "line", id: "l1", text: "Here" }], exit: { type: "end" },
        },
      },
    }) as never);
    const project = store.getState().snapshot!.project;
    const chain = leadInChain(project, "d");
    const noteScene = leadInScene(project, "d");
    // Two paths reach d; the note names the first in story order, c.
    expect(chain).toEqual(["a", "c"]);
    expect(noteScene).toBe("c");
    expect(chain.at(-1)).toBe(noteScene);

    store.getState().selectScene("d");
    client.previewStart = vi.fn(async () => ({ url: "/mock-player/index.html?scene=d", mock: true }));
    setPlayerTakesLeadIn(true);
    try {
      await store.getState().startPreview();
      expect(client.previewStart).toHaveBeenLastCalledWith(expect.objectContaining({ start_scene: "d", lead_in: chain }));
      const sent = vi.mocked(client.previewStart).mock.calls.at(-1)?.[0].lead_in;
      expect(sent).toEqual(playerLeadIn(project, "d", true));
      expect(sent?.at(-1)).toBe(leadInScene(project, "d"));
    } finally {
      setPlayerTakesLeadIn(false);
    }
  });

  it("patchScreens updates the unsaved snapshot seen by live previews", async () => {
    const client = api();
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.getState().setScreens({
      screens_version: 1,
      help: [{ id: "h", title: "Help", rows: [{ keys: "H", action: "Old" }] }],
    });
    const before = store.getState().snapshot;
    store.getState().patchScreens((screens) => ({
      ...screens,
      help: [{ id: "h", title: "Help", rows: [{ keys: "H", action: "Edited" }] }],
    }));
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().snapshot).not.toBe(before);
    expect(store.getState().getScreens()?.help?.[0].rows?.[0].action).toBe("Edited");
    expect(client.projectSave).not.toHaveBeenCalled();
  });

  it("keeps validation screens issues and opens the Content form on click", async () => {
    const client = api();
    client.validateProject = vi.fn(async () => ({
      issues: [],
      theme_issues: [],
      screens_issues: [
        {
          severity: "error" as const,
          kind: "screens_invalid" as const,
          field: "jukebox.tracks[0].asset",
          message: "missing jukebox asset",
          params: { reason: "missing_asset", asset: "assets/audio/missing.ogg" },
          target: { kind: "screens_field" as const, path: "jukebox.tracks[0].asset" },
        },
      ],
      runtime_stuck: null,
    }));
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    store.getState().setTab("problems");
    await store.getState().validateNow();
    const issue = store
      .getState()
      .snapshot!.issues.find((item) => item.kind === "screens_invalid")!;
    expect(issue.field).toBe("jukebox.tracks[0].asset");
    store.getState().focusIssue(issue);
    expect(store.getState().tab).toBe("theme");
    expect(store.getState().requestedScreensField).toBe("jukebox.tracks[0].asset");
    expect(store.getState().requestedField).toBeNull();
  });


  it("uses the path returned by exampleOpen instead of matching recents by title", async () => {
    const client = api();
    client.recentProjects = vi.fn(async () => [
      { path: "/wrong/recent-match", title: "Test", last_opened: 1 },
    ]);
    client.exampleOpen = vi.fn(async () => ({ path: "/bundled/example-copy", snapshot }));
    const store = createEditorStore(client);
    await store.getState().openExample();
    expect(store.getState().path).toBe("/bundled/example-copy");
    expect(store.getState().snapshot?.project.meta.title).toBe("Test");
  });
  it("keeps the rename save error visible and does not show the success notice", async () => {
    const client = api();
    const project = {
      ...snapshot.project,
      scenes: {
        start: {
          ...snapshot.project.scenes.start,
          steps: [{ id: "bg", type: "background" as const, asset: "assets/images/old.png" }],
        },
      },
    };
    const withAsset: ProjectSnapshot = {
      ...snapshot,
      project,
      assets: [{ path: "assets/images/old.png", kind: "image", bytes: 1 }],
    };
    client.projectOpen = vi.fn(async () => withAsset);
    client.assetsRename = vi.fn(async () => ({
      asset: "assets/images/new.png",
      references: ["scenes.start.steps[0].asset"],
    }));
    client.projectSave = vi.fn(async () => {
      throw new Error("disk full");
    });
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    await store.getState().applyAssetRename("assets/images/old.png", "assets/images/new.png");
    expect(store.getState().snapshot?.project.scenes.start.steps[0]).toMatchObject({
      asset: "assets/images/new.png",
    });
    expect(store.getState().notice).toBeNull();
    expect(store.getState().error).toContain("disk full");
    expect(store.getState().error).toContain("saving its new references failed");
    expect(store.getState().dirty).toBe(true);
    expect(client.projectSave).toHaveBeenCalledOnce();
  });

  it("drops a stale notice key when a rename reports its own notice", async () => {
    const client = api();
    const withAsset: ProjectSnapshot = {
      ...snapshot,
      assets: [{ path: "assets/images/old.png", kind: "image", bytes: 1 }],
    };
    client.projectOpen = vi.fn(async () => withAsset);
    const store = createEditorStore(client);
    await store.getState().openPath("demo");
    // A notice shown from a key (a save itself shows none since #xxy9c2rp).
    store.setState({ notice: "Saved", noticeKey: "notice.saved", noticeTone: "info" });
    expect(store.getState().noticeKey).toBe("notice.saved");
    await store.getState().applyAssetRename("assets/images/old.png", "assets/images/new.png");
    expect(store.getState().notice).toContain("new.png");
    expect(store.getState().noticeKey).toBeNull();
  });
});

describe("entering Screens (QA P2-4)", () => {
  it("drops what the scene's stage had selected, so the inspector shows the screen on view", async () => {
    const store = createEditorStore(api());
    await store.getState().openPath("demo");
    store.getState().setVisualSelectedId("game.choice.0");
    store.getState().setTab("theme");
    expect(store.getState().tab).toBe("theme");
    expect(store.getState().visualSelectedId).toBeNull();
    // Picked on Screens, it stays while there and after Problems closes.
    store.getState().setVisualSelectedId("title.button.0");
    store.getState().setTab("theme");
    expect(store.getState().visualSelectedId).toBe("title.button.0");
    store.getState().setTab("problems");
    store.getState().setTab("theme");
    expect(store.getState().visualSelectedId).toBe("title.button.0");
  });
});
