import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorApi, ProjectSnapshot, SaveResult, ValidationReport } from "../api/types";
import type { Screens } from "../gen/Screens";
import { createEditorStore } from "./editor";
import { DEFAULT_THEME, getPath, setPath } from "../theme/defaults";

function makeSnapshot(overrides: Partial<ProjectSnapshot> = {}): ProjectSnapshot {
  return {
    project: {
      meta: {
        format_version: 2,
        title: "Undo Test",
        start_scene: "start",
        variables: [
          { id: "flag", kind: "bool", default: false },
          { id: "score", kind: "int", default: 0 },
        ],
      },
      characters: {
        anna: {
          id: "anna",
          display_name: "Anna",
          expressions: { neutral: "assets/images/anna.png" },
        },
      },
      scenes: {
        start: {
          id: "start",
          title: "Start",
          graph_pos: { x: 0, y: 0 },
          steps: [],
          exit: { type: "end" },
        },
        second: {
          id: "second",
          title: "Second",
          graph_pos: { x: 200, y: 10 },
          steps: [],
          exit: { type: "end" },
        },
      },
    },
    theme: null,
    screens: null,
    assets: [],
    issues: [],
    ...overrides,
  };
}

function api(snapshot: ProjectSnapshot = makeSnapshot()): EditorApi {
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

async function open(client = api()) {
  const store = createEditorStore(client);
  await store.getState().openPath("demo");
  return store;
}

function sliceJson(store: ReturnType<typeof createEditorStore>) {
  const state = store.getState();
  return JSON.stringify({
    project: state.snapshot?.project ?? null,
    theme: state.snapshot?.theme ?? null,
    screens: state.snapshot?.screens ?? null,
    mirror: state.screens,
  });
}

async function expectOneUndoStep(
  store: ReturnType<typeof createEditorStore>,
  action: () => void,
) {
  const before = sliceJson(store);
  action();
  const after = sliceJson(store);
  expect(after).not.toBe(before);
  expect(store.getState().canUndo).toBe(true);
  store.getState().undo();
  expect(sliceJson(store)).toBe(before);
  expect(store.getState().canRedo).toBe(true);
  store.getState().redo();
  expect(sliceJson(store)).toBe(after);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("undo store wrappers", () => {
  it("records project, step, scene, graph and character wrappers once", async () => {
    const store = await open();
    await expectOneUndoStep(store, () => store.getState().addStep("start", "line"));
    const step = store.getState().snapshot!.project.scenes.start.steps[0];
    if (step.type !== "line") throw new Error("not a line");
    await expectOneUndoStep(store, () =>
      store.getState().updateStep("start", 0, { ...step, text: "Hello" }),
    );
    await expectOneUndoStep(store, () =>
      store.getState().updateStep("start", 0, { ...step, text: "Hello", speaker: "anna" }),
    );
    await expectOneUndoStep(store, () => store.getState().duplicateAt("start", 0));
    await expectOneUndoStep(store, () => store.getState().moveStepAt("start", 0, 1));
    await expectOneUndoStep(store, () => store.getState().reorderStep("start", 0, 1));
    await expectOneUndoStep(store, () =>
      store.getState().setExit("start", { type: "goto", scene: "second" }),
    );
    await expectOneUndoStep(store, () => store.getState().removeStep("start", 0));
    await expectOneUndoStep(store, () => store.getState().renameScene("start", "Renamed"));
    let newScene = "";
    await expectOneUndoStep(store, () => {
      newScene = store.getState().addScene();
    });
    await expectOneUndoStep(store, () => store.getState().setStartScene(newScene));
    await expectOneUndoStep(store, () => store.getState().deleteScene("second"));
    await expectOneUndoStep(store, () =>
      store.getState().mutateProject((project) => ({
        ...project,
        scenes: {
          ...project.scenes,
          start: { ...project.scenes.start, graph_pos: { x: 42, y: 24 } },
        },
      })),
    );
    await expectOneUndoStep(store, () =>
      store.getState().mutateProject((project) => ({
        ...project,
        characters: {
          ...project.characters,
          anna: { ...project.characters.anna, display_name: "Anne" },
        },
      })),
    );
    await expectOneUndoStep(store, () =>
      store.getState().mutateProject((project) => ({
        ...project,
        characters: {
          ...project.characters,
          mira: { id: "mira", display_name: "Mira", expressions: {} },
        },
      })),
    );
  });

  it("records variable wrappers once, including a reference-rewriting rename", async () => {
    const withRef: ProjectSnapshot = makeSnapshot();
    withRef.project.scenes.start.steps = [
      { type: "set", id: "s1", variable: "flag", value: true },
    ];
    const store = await open(api(withRef));
    await expectOneUndoStep(store, () =>
      store.getState().addVariable({ id: "trust", kind: "int", default: 0 }),
    );
    await expectOneUndoStep(store, () => store.getState().renameVariable("flag", "met"));
    expect(JSON.stringify(store.getState().snapshot!.project)).toContain('"variable":"met"');
    await expectOneUndoStep(store, () => store.getState().retypeVariable("trust", "text"));
    await expectOneUndoStep(store, () => store.getState().setVariableDefault("trust", "x"));
    await expectOneUndoStep(store, () => store.getState().reorderVariables(0, 1));
    await expectOneUndoStep(store, () => store.getState().deleteVariable("met"));
  });

  it("records theme, screens and screens-content wrappers once and keeps the mirror", async () => {
    const store = await open();
    await expectOneUndoStep(store, () => store.getState().updateTheme(structuredClone(DEFAULT_THEME)));
    const initial: Screens = { screens_version: 1 };
    await expectOneUndoStep(store, () => store.getState().setScreens(initial));
    await expectOneUndoStep(store, () =>
      store.getState().patchScreens((screens) => ({
        ...screens,
        jukebox: { tracks: [{ id: "t1", title: "One", asset: "assets/audio/theme.ogg" }] },
      })),
    );
    await expectOneUndoStep(store, () => store.getState().addSplashEntry());
    await expectOneUndoStep(store, () => store.getState().addSplashEntry());
    await expectOneUndoStep(store, () =>
      store.getState().updateSplashEntry(0, { text: "First" }),
    );
    await expectOneUndoStep(store, () => store.getState().moveSplashEntry(1, 0));
    await expectOneUndoStep(store, () => store.getState().removeSplashEntry(0));

    await expectOneUndoStep(store, () => store.getState().addHelpSection());
    await expectOneUndoStep(store, () => store.getState().addHelpSection());
    await expectOneUndoStep(store, () => store.getState().updateHelpSection(0, { title: "Keys" }));
    await expectOneUndoStep(store, () => store.getState().moveHelpSection(1, 0));
    await expectOneUndoStep(store, () => store.getState().addHelpRow(0));
    await expectOneUndoStep(store, () => store.getState().addHelpRow(0));
    await expectOneUndoStep(store, () =>
      store.getState().updateHelpRow(0, 0, { keys: "H", action: "Hide" }),
    );
    await expectOneUndoStep(store, () => store.getState().moveHelpRow(0, 1, 0));
    await expectOneUndoStep(store, () => store.getState().removeHelpRow(0, 0));
    await expectOneUndoStep(store, () => store.getState().removeHelpSection(0));

    await expectOneUndoStep(store, () => store.getState().addCreditPage());
    await expectOneUndoStep(store, () => store.getState().updateCreditPage(0, { title: "Credits" }));
    await expectOneUndoStep(store, () => store.getState().addCreditBlock(0));
    await expectOneUndoStep(store, () =>
      store.getState().updateCreditBlock(0, 0, { heading: "Art", body: "By me" }),
    );
    await expectOneUndoStep(store, () => store.getState().removeCreditBlock(0, 0));
    await expectOneUndoStep(store, () => store.getState().removeCreditPage(0));

    await expectOneUndoStep(store, () => store.getState().addJukeboxTrack());
    await expectOneUndoStep(store, () =>
      store.getState().updateJukeboxTrack(0, { title: "Track" }),
    );
    await expectOneUndoStep(store, () => store.getState().removeJukeboxTrack(0));

    await expectOneUndoStep(store, () => store.getState().addAchievement());
    await expectOneUndoStep(store, () =>
      store.getState().updateAchievement(0, { title: "Ach" }),
    );
    await expectOneUndoStep(store, () => {
      expect(store.getState().renameAchievement(0, "award")).toBe(true);
    });
    await expectOneUndoStep(store, () => store.getState().moveExtrasOrder(1, 0));
    await expectOneUndoStep(store, () => store.getState().removeAchievement(0));
    expect(store.getState().screens).toEqual(store.getState().snapshot!.screens);
  });
});

describe("undo coalescing and timing", () => {
  async function withLine() {
    const store = await open();
    store.getState().addStep("start", "line");
    const line = store.getState().snapshot!.project.scenes.start.steps[0];
    if (line.type !== "line") throw new Error("not a line");
    return { store, line };
  }

  it("coalesces typing in one field into one step and breaks on blur/end/timeout", async () => {
    let now = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { store, line } = await withLine();
    store.getState().updateStep("start", 0, { ...line, text: "a" });
    now += 100;
    store.getState().updateStep("start", 0, { ...line, text: "ab" });
    now += 100;
    store.getState().updateStep("start", 0, { ...line, text: "abc" });
    // One undo reverts the whole typed field, keeping the step.
    store.getState().undo();
    expect(store.getState().snapshot!.project.scenes.start.steps).toHaveLength(1);
    let step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.text).toBe("");
    store.getState().redo();
    step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.text).toBe("abc");

    // endHistoryGroup starts a new step even within the window.
    now += 100;
    store.getState().updateStep("start", 0, { ...line, text: "abcd" });
    store.getState().endHistoryGroup();
    now += 100;
    store.getState().updateStep("start", 0, { ...line, text: "abcde" });
    store.getState().undo();
    step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.text).toBe("abcd");

    // A different leaf path breaks the group.
    now += 100;
    store.getState().updateStep("start", 0, { ...line, text: "x" });
    now += 100;
    store.getState().updateStep("start", 0, { ...line, text: "x", speaker: "anna" });
    store.getState().undo();
    step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.speaker).toBeNull();

    // Timeout > 500 ms breaks the group.
    now += 100;
    store.getState().updateStep("start", 0, { ...line, text: "late1" });
    now += 600;
    store.getState().updateStep("start", 0, { ...line, text: "late2" });
    store.getState().undo();
    step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.text).toBe("late1");
  });

  it("coalesces repeated theme field edits on the same path", async () => {
    let now = 1000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const initialTheme = structuredClone(DEFAULT_THEME);
    const store = await open(api(makeSnapshot({ theme: initialTheme })));
    const before = getPath(initialTheme, "dialogue.text.color");
    store.getState().updateTheme(setPath(initialTheme, "dialogue.text.color", "#111111"));
    now += 100;
    store.getState().updateTheme(setPath(initialTheme, "dialogue.text.color", "#222222"));
    now += 100;
    store.getState().updateTheme(setPath(initialTheme, "dialogue.text.color", "#333333"));
    store.getState().undo();
    expect(getPath(store.getState().snapshot!.theme, "dialogue.text.color")).toBe(before);
    store.getState().redo();
    expect(getPath(store.getState().snapshot!.theme, "dialogue.text.color")).toBe("#333333");
  });

  it("keeps a held gesture (slow slider drag) as one step", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { store, line } = await withLine();
    store.getState().beginHistoryGroup();
    store.getState().updateStep("start", 0, { ...line, text: "1" });
    now += 5000;
    store.getState().updateStep("start", 0, { ...line, text: "12" });
    store.getState().endHistoryGroup();
    store.getState().undo();
    const step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.text).toBe("");
    // The earlier addStep is still its own undo step.
    store.getState().undo();
    expect(store.getState().snapshot!.project.scenes.start.steps).toHaveLength(0);
  });

  it("breaks the group on structural edits", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { store, line } = await withLine();
    store.getState().updateStep("start", 0, { ...line, text: "a" });
    now += 50;
    store.getState().addStep("start", "line");
    now += 50;
    store.getState().updateStep("start", 0, { ...line, text: "b" });
    store.getState().undo();
    expect(store.getState().snapshot!.project.scenes.start.steps).toHaveLength(2);
    let step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.text).toBe("a");
    store.getState().undo();
    expect(store.getState().snapshot!.project.scenes.start.steps).toHaveLength(1);
    step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.text).toBe("a");
    store.getState().undo();
    step = store.getState().snapshot!.project.scenes.start.steps[0];
    expect(step.type === "line" && step.text).toBe("");
  });
});

describe("saved baseline, dirty and lifecycle", () => {
  it("save sets baseline; undo after save re-dirties; back to saved is clean; redo retained", async () => {
    const store = await open();
    store.getState().renameScene("start", "A");
    expect(store.getState().dirty).toBe(true);
    await expect(store.getState().save()).resolves.toBe(true);
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().canUndo).toBe(true);

    store.getState().renameScene("start", "B");
    expect(store.getState().dirty).toBe(true);
    store.getState().undo();
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("A");
    expect(store.getState().dirty).toBe(false);
    store.getState().redo();
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("B");
    expect(store.getState().dirty).toBe(true);
    store.getState().undo();
    expect(store.getState().dirty).toBe(false);
    // Undo past the save point makes the project dirty again.
    store.getState().undo();
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Start");
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().canRedo).toBe(true);
  });

  it("keeps dirty, baseline and history on a failed save", async () => {
    const client = api();
    client.projectSave = vi.fn(async (): Promise<SaveResult> => {
      throw new Error("disk full");
    });
    const store = await open(client);
    store.getState().renameScene("start", "A");
    await expect(store.getState().save()).resolves.toBe(false);
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().error).toContain("disk full");
    expect(store.getState().canUndo).toBe(true);
    store.getState().undo();
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Start");
    expect(store.getState().dirty).toBe(false);
  });

  it("resets history and baseline on open and create, and resets cleared fields", async () => {
    const client = api();
    const store = await open(client);
    store.getState().renameScene("start", "A");
    expect(store.getState().canUndo).toBe(true);
    await store.getState().save();
    await store.getState().openPath("other");
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().dirty).toBe(false);

    store.getState().renameScene("start", "B");
    await store.getState().save();
    await store.getState().create({
      parent_dir: "/tmp",
      title: "New",
      base_width: 1280,
      base_height: 720,
    });
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().dirty).toBe(false);
  });

  it("caps store history at 100 entries (oldest evicted)", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const store = await open();
    for (let i = 1; i <= 105; i += 1) {
      now += 2000;
      store.getState().renameScene("start", `Title ${i}`);
    }
    let count = 0;
    while (store.getState().canUndo) {
      store.getState().undo();
      count += 1;
    }
    expect(count).toBe(100);
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Title 5");
  });

  it("clamps an invalid selection and clears requested fields on undo/redo", async () => {
    const store = await open();
    let newScene = "";
    store.getState().addScene();
    newScene = store.getState().sceneId!;
    store.getState().focusIssue({
      severity: "warning",
      kind: "unreachable_scene",
      scene: newScene,
      step: null,
      field: "scene",
      message: "warn",
      target: { kind: "story_scene", sceneId: newScene },
    });
    store.getState().setTab("theme");
    store.setState({ requestedScreensField: "help.0.title", requestedThemeField: "title.x" });
    store.getState().undo();
    expect(store.getState().sceneId).toBe("start");
    expect(store.getState().requestedStep).toBeNull();
    expect(store.getState().requestedField).toBeNull();
    expect(store.getState().requestedScreensField).toBeNull();
    expect(store.getState().requestedThemeField).toBeNull();
    expect(store.getState().historyRevision).toBeGreaterThan(0);
  });

  it("does not record assets, issues, selection/view or preview state changes", async () => {
    const client = api();
    client.assetsList = vi.fn(async () => [
      { path: "assets/images/new.png", kind: "image" as const, bytes: 1 },
    ]);
    const store = await open(client);
    await store.getState().refreshAssets();
    expect(store.getState().snapshot!.assets).toHaveLength(1);
    store.getState().addIssues([
      { severity: "warning", kind: "missing_credits", scene: null, step: null, field: "credits", message: "Add credits", target: { kind: "project_folder" } },
    ]);
    store.getState().setTab("project");
    store.getState().selectScene("second");
    store.getState().previewWarning("audio warning");
    store.getState().markPreviewEnded();
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().historyRevision).toBeGreaterThan(0); // from open
    expect(store.getState().dirty).toBe(false);
  });

  it("blocks undo/redo while a save is in flight and preserves edits made meanwhile", async () => {
    const client = api();
    let resolveSave!: () => void;
    client.projectSave = vi.fn(
      (): Promise<SaveResult> =>
        new Promise<SaveResult>((resolve) => {
          resolveSave = () => resolve({ written: ["project.json"], removed: [] });
        }),
    );
    const store = await open(client);
    store.getState().renameScene("start", "A");
    const saving = store.getState().save();
    expect(store.getState().saving).toBe(true);
    store.getState().undo();
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("A");
    store.getState().renameScene("start", "B");
    resolveSave();
    await expect(saving).resolves.toBe(true);
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("B");
  });

  it("schedules validation on undo/redo", async () => {
    vi.useFakeTimers();
    const client = api();
    const store = await open(client);
    store.getState().renameScene("start", "A");
    await vi.advanceTimersByTimeAsync(300);
    const calls = (client.validateProject as ReturnType<typeof vi.fn>).mock.calls.length;
    store.getState().undo();
    await vi.advanceTimersByTimeAsync(300);
    expect((client.validateProject as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls + 1);
    store.getState().redo();
    await vi.advanceTimersByTimeAsync(300);
    expect((client.validateProject as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls + 2);
  });

  it("drops stale validation results when theme changed (including undo/redo)", async () => {
    const client = api();
    const staleIssue = {
      severity: "error" as const,
      kind: "theme_value" as const,
      field: "title.x",
      message: "stale theme issue",
      params: {},
      target: { kind: "theme_field" as const, path: "title.x" },
    };
    const freshIssue = {
      severity: "error" as const,
      kind: "theme_value" as const,
      field: "title.y",
      message: "fresh theme issue",
      params: {},
      target: { kind: "theme_field" as const, path: "title.y" },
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
        theme_issues: [freshIssue],
        screens_issues: [],
        runtime_stuck: null,
      });
    });
    const store = await open(client);
    const stale = store.getState().validateNow();
    store.getState().updateTheme(structuredClone(DEFAULT_THEME));
    await store.getState().validateNow();
    expect(store.getState().snapshot!.issues.some((issue) => issue.message === "fresh theme issue")).toBe(true);
    resolveStale({
      issues: [],
      theme_issues: [staleIssue],
      screens_issues: [],
      runtime_stuck: null,
    });
    await stale;
    const messages = store.getState().snapshot!.issues.map((issue) => issue.message);
    expect(messages).toContain("fresh theme issue");
    expect(messages).not.toContain("stale theme issue");
  });

  it("blocks undo/redo while a modal marks editing as blocked", async () => {
    const store = await open(api());
    store.getState().updateTheme(structuredClone(DEFAULT_THEME));
    expect(store.getState().canUndo).toBe(true);
    const changed = store.getState().snapshot!.theme;
    store.getState().setEditingBlocked(true);
    expect(store.getState().editingBlocked).toBe(true);
    store.getState().undo();
    expect(store.getState().snapshot!.theme).toBe(changed);
    expect(store.getState().canUndo).toBe(true);
    store.getState().setEditingBlocked(false);
    store.getState().undo();
    expect(store.getState().canUndo).toBe(false);
  });

  it("a colour window closed by Undo has nothing to take back", async () => {
    const store = await open(api());
    const first = sliceJson(store);
    store.getState().renameScene("start", "Before the window");
    store.getState().beginTrial();
    store.getState().updateTheme(structuredClone(DEFAULT_THEME));
    store.getState().undo();
    store.getState().undo();
    expect(sliceJson(store)).toBe(first);
    store.getState().cancelTrial();
    // Not the snapshot of the moment the window opened.
    expect(sliceJson(store)).toBe(first);
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Start");
    expect(store.getState().canRedo).toBe(true);
    expect(store.getState().trialsCancelled).toBe(0);
  });

  it("a colour window closed by a renamed file does not bring the old name back", async () => {
    const store = await open(api());
    store.getState().beginTrial();
    store.getState().updateTheme(structuredClone(DEFAULT_THEME));
    await store.getState().applyAssetRename("assets/images/anna.png", "assets/images/anna-new.png");
    const renamed = sliceJson(store);
    expect(renamed).toContain("anna-new.png");
    store.getState().cancelTrial();
    expect(sliceJson(store)).toBe(renamed);
    expect(store.getState().snapshot!.theme).not.toBeNull();
  });

  it("keeps previous snapshot slices unchanged (immutability)", async () => {
    const screens: Screens = {
      screens_version: 1,
      splash: [{ id: "s", text: "Original" }],
      help: [{ id: "h", title: "Help", rows: [{ keys: "H", action: "Hide" }] }],
    };
    const initial = makeSnapshot({ screens });
    const store = await open(api(initial));
    const beforeProject = store.getState().snapshot!.project;
    const beforeScreens = store.getState().snapshot!.screens!;
    const beforeProjectJson = JSON.stringify(beforeProject);
    const beforeScreensJson = JSON.stringify(beforeScreens);

    store.getState().addStep("start", "line");
    const step = store.getState().snapshot!.project.scenes.start.steps[0];
    if (step.type === "line") {
      store.getState().updateStep("start", 0, { ...step, text: "edited" });
    }
    store.getState().updateTheme(structuredClone(DEFAULT_THEME));
    store.getState().patchScreens((current) => ({
      ...current,
      splash: [{ id: "s", text: "Edited" }],
    }));
    expect(JSON.stringify(beforeProject)).toBe(beforeProjectJson);
    expect(JSON.stringify(beforeScreens)).toBe(beforeScreensJson);
    expect(JSON.stringify(initial.project)).toBe(beforeProjectJson);
    expect(JSON.stringify(initial.screens)).toBe(beforeScreensJson);
  });
});

describe("credits text (M7)", () => {
  it("is undoable, marks the project unsaved, is validated live and saved only when changed", async () => {
    const client = api(makeSnapshot({ credits: { file: "ASSETS.md", text: "old\n" } }));
    const store = await open(client);
    const state = () => store.getState();
    // A project edit keeps the credits text.
    state().mutateProject((project) => ({ ...project, meta: { ...project.meta, title: "Renamed" } }));
    expect(state().snapshot?.credits).toEqual({ file: "ASSETS.md", text: "old\n" });
    state().endHistoryGroup();

    state().setCreditsText("old\nnew\n");
    expect(state().snapshot?.credits).toEqual({ file: "ASSETS.md", text: "old\nnew\n" });
    expect(state().dirty).toBe(true);
    await state().validateNow();
    expect(client.validateProject).toHaveBeenLastCalledWith(
      expect.objectContaining({ credits: { file: "ASSETS.md", text: "old\nnew\n" } }),
    );

    state().undo();
    expect(state().snapshot?.credits?.text).toBe("old\n");
    expect(state().snapshot?.project.meta.title).toBe("Renamed");
    state().redo();
    expect(state().snapshot?.credits?.text).toBe("old\nnew\n");

    await state().save();
    expect(client.projectSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ credits: { file: "ASSETS.md", text: "old\nnew\n" } }),
    );
    expect(state().dirty).toBe(false);
    // A later save with untouched credits doesn't send them (the file stays as it is).
    state().mutateProject((project) => ({ ...project, meta: { ...project.meta, title: "Again" } }));
    await state().save();
    expect(client.projectSave).toHaveBeenLastCalledWith(expect.not.objectContaining({ credits: expect.anything() }));
    // Typing back to the saved text is not an unsaved change.
    state().setCreditsText("old\nnew\nx");
    expect(state().dirty).toBe(true);
    state().setCreditsText("old\nnew\n");
    expect(state().dirty).toBe(false);
  });
});
