import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setConfirmBroken, useConfirm, type ConfirmAnswer } from "../confirm";
import type {
  AssetEntry,
  EditorApi,
  ProjectSnapshot,
  RecoveryReadResult,
  RecoverySlices,
  SaveResult,
  ValidationReport,
} from "../api/types";
import type { Screens } from "../gen/Screens";
import {
  CLOSE_AGAIN_MS,
  RECOVERY_FIRST_DELAY_MS,
  RECOVERY_INTERVAL_MS,
  RECOVERY_LONGEST_WAIT_MS,
  RECOVERY_PAUSE_MS,
  RECOVERY_REST,
  createEditorStore,
} from "./editor";

type Store = ReturnType<typeof createEditorStore>;

function makeSnapshot(overrides: Partial<ProjectSnapshot> = {}): ProjectSnapshot {
  return {
    project: {
      meta: {
        format_version: 2,
        title: "Recovery Test",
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
        second: {
          id: "second",
          title: "Second",
          graph_pos: { x: 200, y: 0 },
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
    recoveryWrite: vi.fn(async () => ({
      saved_at_ms: 1765820000000,
      base_hash: "fnv1a64:1111111111111111",
      editor_instance_id: "test-instance-1234",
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

function recoveryFrom(
  snapshot: ProjectSnapshot,
  overrides: Partial<RecoveryReadResult> & { recovery?: Partial<RecoveryReadResult["recovery"]> } = {},
): RecoveryReadResult {
  const slices: RecoverySlices = {
    project: structuredClone(snapshot.project),
    theme: snapshot.theme,
    screens: snapshot.screens,
  };
  return {
    recovery: {
      recovery_version: 1,
      project_path: "demo",
      project_title: slices.project.meta.title,
      saved_at_ms: 1765820000000,
      base_hash: "fnv1a64:1111111111111111",
      editor_instance_id: "opened-instance-1234",
      pid: null,
      snapshot: slices,
      ...overrides.recovery,
    },
    disk_changed: false,
    other_instance_alive: false,
    ...overrides,
  };
}

async function open(client: EditorApi) {
  const store = createEditorStore(client);
  await store.getState().openPath("demo");
  return store;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a restart after the page crashed", () => {
  const edited = () => {
    const recovered = makeSnapshot();
    recovered.project.scenes.start.title = "Edited before the crash";
    return recovered;
  };
  async function restart(read: RecoveryReadResult | null, project_path: string | null = "demo") {
    const client = api();
    client.recoveryRead = vi.fn(async () => read);
    client.windowRestarted = vi.fn(async () => ({ project_path }));
    const store = createEditorStore(client);
    await store.getState().reopenAfterRestart();
    return { client, state: store.getState() };
  }

  it("opens the project with its unsaved changes and asks nothing", async () => {
    const { client, state } = await restart(recoveryFrom(edited(), { own: true }));
    expect(client.projectOpen).toHaveBeenCalledWith("demo");
    expect(state.recoveryPrompt).toBeNull();
    expect(state.editingBlocked).toBe(false);
    expect(state.snapshot!.project.scenes.start.title).toBe("Edited before the crash");
    expect(state.dirty).toBe(true);
    expect(state.windowRestarted).toEqual({ restored: true });
    expect(client.recoveryClear).not.toHaveBeenCalled();
  });

  it("does not speak of changes when there were none", async () => {
    const { state } = await restart(null);
    expect(state.snapshot).not.toBeNull();
    expect(state.dirty).toBe(false);
    expect(state.windowRestarted).toEqual({ restored: false });
    expect((await restart(null, null)).state).toMatchObject({ snapshot: null, windowRestarted: { restored: false } });
  });

  it("asks as usual when the files changed or the copy is another editor's", async () => {
    for (const read of [
      recoveryFrom(edited(), { own: true, disk_changed: true }),
      recoveryFrom(edited(), { own: false }),
      recoveryFrom(edited(), { own: false, other_instance_alive: true }),
    ]) {
      const { state } = await restart(read);
      expect(state.recoveryPrompt).not.toBeNull();
      expect(state.snapshot!.project.scenes.start.title).toBe("Start");
      expect(state.windowRestarted).toEqual({ restored: false });
    }
  });

  it("changes nothing in a page that starts normally, and a later open asks again", async () => {
    const client = api();
    client.recoveryRead = vi.fn(async () => recoveryFrom(edited(), { own: true }));
    const store = createEditorStore(client);
    await store.getState().reopenAfterRestart();
    expect(client.projectOpen).not.toHaveBeenCalled();
    expect(store.getState().windowRestarted).toBeNull();
    client.windowRestarted = vi.fn(async () => ({ project_path: "demo" }));
    await store.getState().reopenAfterRestart();
    await store.getState().save();
    await store.getState().openPath("other");
    expect(store.getState().recoveryPrompt).not.toBeNull();
  });
});

describe("leaving a project", () => {
  const question = () => useConfirm.getState().question;
  /** Open "/a", edit it, go to "/b" and answer the question. */
  async function leave(answer: ConfirmAnswer | null, change: (client: EditorApi) => void = () => {}, go = (store: Store) => store.getState().openPath("/b") as Promise<unknown>) {
    const client = api();
    client.projectOpen = vi.fn(async (path: string) => ({ ...makeSnapshot(), path }));
    const calls: string[] = [];
    client.recoveryClear = vi.fn(async (path?: string) => { calls.push(`clear ${path ?? "open"}`); });
    client.projectSave = vi.fn(async () => { calls.push("save"); return { written: [], removed: [] }; });
    const store = createEditorStore(client);
    await store.getState().openPath("/a");
    if (answer !== null) store.getState().renameScene("start", "Edited");
    change(client);
    const gone = go(store);
    if (answer !== null) {
      await vi.waitFor(() => expect(question()).not.toBeNull());
      useConfirm.getState().answer(answer);
    }
    await gone;
    expect(question()).toBeNull();
    return { client, store, calls, state: store.getState() };
  }

  it("asks nothing without unsaved edits, and nothing of the last project stays", async () => {
    const { state, calls, client } = await leave(null, undefined, async (store) => {
      store.getState().selectScene("start");
      store.setState({ tab: "theme", sceneView: "graph", preview: { url: "/x", mock: true }, visualSelectedId: "game.dialogue.box", requestedField: "text" });
      store.getState().previewStuck("start");
      await store.getState().openPath("/b");
    });
    expect(state).toMatchObject({ path: "/b", dirty: false, canUndo: false, canRedo: false, tab: "scenes", sceneView: "editor", preview: null, runtimeIssues: [], visualSelectedId: null, requestedField: null, openings: 2 });
    expect(calls).toEqual([]);
    expect(client.previewClose).toHaveBeenCalledTimes(2);
  });

  it("Save writes the project first", async () => {
    const { state, calls } = await leave(true);
    expect(calls).toEqual(["save", "clear open"]);
    expect(state).toMatchObject({ path: "/b", dirty: false });
  });

  it("Don't save drops the edits with their copy, once the next project is open", async () => {
    const { state, calls, client } = await leave("other");
    expect(client.projectSave).not.toHaveBeenCalled();
    expect(calls).toEqual(["clear /a"]);
    expect(state).toMatchObject({ path: "/b", dirty: false });
  });

  it("Cancel leaves everything as it was", async () => {
    const { state, calls, client } = await leave(false);
    expect(calls).toEqual([]);
    expect(client.projectOpen).toHaveBeenCalledTimes(1);
    expect(state).toMatchObject({ path: "/a", dirty: true, canUndo: true, saving: false });
    expect(state.snapshot!.project.scenes.start.title).toBe("Edited");
  });

  it("a failed save keeps the project open and says why", async () => {
    const { state, client } = await leave(true, (client) => { client.projectSave = vi.fn(async () => { throw new Error("disk full"); }); });
    expect(client.projectOpen).toHaveBeenCalledTimes(1);
    expect(client.recoveryClear).not.toHaveBeenCalled();
    expect(state).toMatchObject({ path: "/a", dirty: true });
    expect(state.error).toContain("disk full");
  });

  it("a project that does not open leaves this one with its edits and its copy", async () => {
    const { state, client } = await leave("other", (client) => { client.projectOpen = vi.fn(async () => { throw new Error("no such folder"); }); });
    expect(client.recoveryClear).not.toHaveBeenCalled();
    expect(state).toMatchObject({ path: "/a", dirty: true, canUndo: true, saving: false });
    expect(state.snapshot!.project.scenes.start.title).toBe("Edited");
  });

  it("the project that is open already is not opened again", async () => {
    const client = api();
    client.projectOpen = vi.fn(async (path: string) => ({ ...makeSnapshot(), path }));
    const store = createEditorStore(client);
    await store.getState().openPath("/a");
    store.getState().renameScene("start", "Edited");
    await store.getState().openPath("/a/");
    expect(question()).toBeNull();
    expect(client.projectOpen).toHaveBeenCalledTimes(1);
    expect(store.getState().dirty).toBe(true);
  });

  it("goes to the start screen, with the form of a new project when asked for", async () => {
    for (const form of [false, true]) {
      const { state, calls, client } = await leave("other", undefined, (store) => store.getState().leaveToStart(form));
      expect(client.projectClose).toHaveBeenCalledTimes(1);
      expect(calls).toEqual(["clear /a"]);
      expect(state).toMatchObject({ snapshot: null, screens: null, path: null, sceneId: null, dirty: false, startsNew: form });
    }
    const { state, client } = await leave(false, undefined, (store) => store.getState().leaveToStart());
    expect(client.projectClose).not.toHaveBeenCalled();
    expect(state).toMatchObject({ path: "/a", dirty: true });
  });

  it("waits for a copy that is being written: it must not land in the next project", async () => {
    const order: string[] = [];
    let finish = () => {};
    await leave("other", (client) => {
      client.recoveryWrite = vi.fn(() => new Promise<any>((resolve) => { finish = () => { order.push("written"); resolve({}); }; }));
      client.projectOpen = vi.fn(async (path: string) => { order.push(`open ${path}`); return { ...makeSnapshot(), path }; });
    }, async (store) => {
      void store.getState().flushRecovery();
      setTimeout(() => finish(), 100);
      await store.getState().openPath("/b");
    });
    expect(order).toEqual(["written", "open /b"]);
  });

  it("a list of files asked for by the last project does not reach the next one", async () => {
    let list = (_: AssetEntry[]) => {};
    const { state } = await leave(null, (client) => {
      client.assetsList = vi.fn(() => new Promise<AssetEntry[]>((resolve) => { list = resolve; }));
    }, async (store) => {
      const refresh = store.getState().refreshAssets();
      await store.getState().openPath("/b");
      list([{ path: "assets/images/a.png" } as AssetEntry]);
      await refresh;
    });
    expect(state.snapshot!.assets).toEqual([]);
  });
});

describe("the copy of a big project", () => {
  it("is made rarely, in a pause of the edits, and never two at once", async () => {
    vi.useFakeTimers();
    const client = api();
    let running = 0;
    const starts: number[] = [];
    client.recoveryWrite = vi.fn(async () => {
      expect(running).toBe(0);
      running += 1;
      starts.push(Date.now());
      await new Promise((done) => setTimeout(done, 200));
      running -= 1;
      return { saved_at_ms: 1, base_hash: "h", editor_instance_id: "i" };
    });
    const store = await open(client);
    const begun = Date.now();
    // Typing without a pause for half a minute.
    for (let at = 0; at < 30_000; at += 100) {
      store.getState().renameScene("start", `T${at}`);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(starts[0] - begun).toBe(RECOVERY_FIRST_DELAY_MS);
    const gaps = starts.slice(1).map((start, index) => start - starts[index]);
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(200 * RECOVERY_REST);
      expect(gap).toBeLessThanOrEqual(200 + 200 * RECOVERY_REST + RECOVERY_LONGEST_WAIT_MS + RECOVERY_PAUSE_MS);
    }
    // The pause: the last edit is copied.
    await vi.advanceTimersByTimeAsync(200 * RECOVERY_REST + 1000);
    const calls = (client.recoveryWrite as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls[calls.length - 1][0].project.scenes.start.title).toBe("T29900");
  });
});

describe("the credits text", () => {
  it("of the project stays when the copy has none", async () => {
    const disk = makeSnapshot();
    disk.credits = { file: "CREDITS.md", text: "Art: Boris" };
    const recovered = makeSnapshot();
    recovered.project.scenes.start.title = "Edited";
    const client = api(disk);
    client.recoveryRead = vi.fn(async () => recoveryFrom(recovered));
    const store = await open(client);
    store.getState().restoreRecovery();
    expect(store.getState().snapshot!.credits?.text).toBe("Art: Boris");
    await store.getState().save();
    expect((client.projectSave as ReturnType<typeof vi.fn>).mock.calls[0][0]).not.toHaveProperty("credits");
  });

  it("is copied only when edited, and comes back", async () => {
    vi.useFakeTimers();
    const client = api();
    const store = await open(client);
    const copies = (client.recoveryWrite as ReturnType<typeof vi.fn>).mock.calls;
    store.getState().renameScene("start", "A");
    await vi.advanceTimersByTimeAsync(RECOVERY_FIRST_DELAY_MS);
    expect(copies[0][0]).not.toHaveProperty("credits");
    store.getState().setCreditsText("Music: Anna");
    await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
    expect(copies).toHaveLength(2);
    expect(copies[1][0].credits.text).toBe("Music: Anna");
    // The same text again is no change.
    await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS * 3);
    expect(copies).toHaveLength(2);

    const client2 = api();
    const found = recoveryFrom(makeSnapshot());
    found.recovery.snapshot.credits = { file: "CREDITS.md", text: "Music: Anna" };
    client2.recoveryRead = vi.fn(async () => found);
    const store2 = await open(client2);
    store2.getState().restoreRecovery();
    expect(store2.getState().snapshot!.credits?.text).toBe("Music: Anna");
    expect(store2.getState().dirty).toBe(true);
  });
});

describe("recovery timer", () => {
  it("writes 2s after the first dirty edit, then at most every 2s, skipping unchanged", async () => {
    vi.useFakeTimers();
    const client = api();
    const store = await open(client);
    store.getState().renameScene("start", "A");
    expect(client.recoveryWrite).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(RECOVERY_FIRST_DELAY_MS - 1);
    expect(client.recoveryWrite).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);
    expect((client.recoveryWrite as ReturnType<typeof vi.fn>).mock.calls[0][0].project.meta.title).toBe("Recovery Test");
    expect((client.recoveryWrite as ReturnType<typeof vi.fn>).mock.calls[0][0].project.scenes.start.title).toBe("A");

    // An unchanged tick is skipped.
    await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);

    // A newer edit waits for the next tick, then writes.
    vi.advanceTimersByTime(RECOVERY_INTERVAL_MS - 500);
    store.getState().renameScene("start", "B");
    await vi.advanceTimersByTimeAsync(499);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(2);
    expect((client.recoveryWrite as ReturnType<typeof vi.fn>).mock.calls[1][0].project.scenes.start.title).toBe("B");
  });

  it("clears the timer and recovery copy on Save and on returning to the saved baseline", async () => {
    vi.useFakeTimers();
    const client = api();
    const store = await open(client);
    store.getState().renameScene("start", "A");
    await vi.advanceTimersByTimeAsync(RECOVERY_FIRST_DELAY_MS);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);

    await expect(store.getState().save()).resolves.toBe(true);
    expect(client.recoveryClear).toHaveBeenCalledTimes(1);
    expect(store.getState().dirty).toBe(false);
    await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS * 2);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);

    store.getState().renameScene("start", "B");
    await vi.advanceTimersByTimeAsync(RECOVERY_FIRST_DELAY_MS);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(2);
    store.getState().undo();
    await Promise.resolve();
    expect(store.getState().dirty).toBe(false);
    expect(client.recoveryClear).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS * 2);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(2);
  });

  it("skips writes when a local save leaves a clean state and restarts for edits made during Save", async () => {
    vi.useFakeTimers();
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
    store.getState().renameScene("start", "B");
    resolveSave();
    await expect(saving).resolves.toBe(true);
    expect(store.getState().dirty).toBe(true);
    expect(client.recoveryClear).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(RECOVERY_FIRST_DELAY_MS - 1);
    expect(client.recoveryWrite).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);
    expect((client.recoveryWrite as ReturnType<typeof vi.fn>).mock.calls[0][0].project.scenes.start.title).toBe("B");
  });

  it("flushes immediately on demand and skips unchanged snapshots", async () => {
    vi.useFakeTimers();
    const client = api();
    const store = await open(client);
    store.getState().renameScene("start", "A");
    await store.getState().flushRecovery();
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);
    await store.getState().flushRecovery();
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);
    store.getState().renameScene("start", "B");
    await store.getState().flushRecovery();
    expect(client.recoveryWrite).toHaveBeenCalledTimes(2);
  });

  it("shows one notice per session on failure and retries only after a new edit", async () => {
    vi.useFakeTimers();
    const client = api();
    client.recoveryWrite = vi.fn(async () => {
      throw { code: "too_large", message: "too large" };
    });
    const store = await open(client);
    store.getState().renameScene("start", "A");
    await vi.advanceTimersByTimeAsync(RECOVERY_FIRST_DELAY_MS);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);
    expect(store.getState().notice).toContain("too large");
    store.getState().clearNotices();
    await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);
    expect(store.getState().notice).toBeNull();
    store.getState().renameScene("start", "B");
    await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(2);
    // The failure notice is shown only once per session.
    expect(store.getState().notice).toBeNull();
  });
});

describe("a project too big for a recovery copy", () => {
  const tooBig = async () => {
    const client = api();
    client.recoveryWrite = vi.fn(async () => {
      throw { code: "recovery.too_large", message: "too large", params: { mib: "16" } };
    });
    const store = await open(client);
    const edit = async (title: string) => {
      store.getState().renameScene("start", title);
      await store.getState().flushRecovery();
    };
    return { store, edit };
  };

  it("is said once each time the project is opened, not at every edit", async () => {
    const { store, edit } = await tooBig();
    expect(store.getState().recoveryTooBig).toBeNull();
    await edit("A");
    expect(store.getState().recoveryTooBig).toEqual({ mib: "16" });
    // A warning of its own: no error, and it does not wait in the queue of notices.
    expect(store.getState().notice).toBeNull();
    // Saving is what it asks for; it does not take it away.
    await store.getState().save();
    expect(store.getState().recoveryTooBig).toEqual({ mib: "16" });
    store.setState({ recoveryTooBig: null });
    await edit("B");
    await edit("C");
    expect(store.getState().recoveryTooBig).toBeNull();

    await store.getState().save();
    await store.getState().openPath("other");
    expect(store.getState().recoveryTooBig).toBeNull();
    await edit("D");
    expect(store.getState().recoveryTooBig).toEqual({ mib: "16" });
    await store.getState().save();
    await store.getState().leaveToStart();
    expect(store.getState().recoveryTooBig).toBeNull();
  });
});

describe("recovery prompt", () => {
  it("blocks edits, undo, save and preview while open, then Restore applies recovered slices dirty", async () => {
    vi.useFakeTimers();
    const snapshot = makeSnapshot();
    const recoveredSnapshot = makeSnapshot();
    recoveredSnapshot.project.scenes.start.title = "Recovered scene";
    recoveredSnapshot.screens = {
      screens_version: 1,
      splash: [{ id: "intro", text: "Recovered splash" }],
    } satisfies Screens;
    const client = api(snapshot);
    client.recoveryRead = vi.fn(async () => recoveryFrom(recoveredSnapshot));
    const store = await open(client);
    const prompt = store.getState().recoveryPrompt;
    expect(prompt).toMatchObject({
      projectTitle: "Recovery Test",
      diskChanged: false,
      otherInstanceAlive: false,
    });
    expect(prompt?.snapshot.project.scenes.start.title).toBe("Recovered scene");

    store.getState().renameScene("start", "Blocked edit");
    store.getState().undo();
    await expect(store.getState().save()).resolves.toBe(false);
    await store.getState().startPreview();
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Start");
    expect(store.getState().screens).toBeNull();
    expect(client.projectSave).not.toHaveBeenCalled();
    expect(client.previewStart).not.toHaveBeenCalled();
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().editingBlocked).toBe(true);

    store.getState().restoreRecovery();
    expect(store.getState().recoveryPrompt).toBeNull();
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Recovered scene");
    expect(store.getState().screens).toEqual(recoveredSnapshot.screens);
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().canRedo).toBe(false);
    expect(store.getState().editingBlocked).toBe(false);
    // Restore keeps the recovery file until Save/Discard; it is rewritten after 2s.
    expect(client.recoveryClear).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(RECOVERY_FIRST_DELAY_MS);
    expect(client.recoveryWrite).toHaveBeenCalledTimes(1);
    expect((client.recoveryWrite as ReturnType<typeof vi.fn>).mock.calls[0][0].screens.splash[0].text).toBe("Recovered splash");
  });

  it("Discard clears the recovery copy and keeps the current disk snapshot clean", async () => {
    const snapshot = makeSnapshot();
    const recoveredSnapshot = makeSnapshot();
    recoveredSnapshot.project.scenes.start.title = "Recovered scene";
    const client = api(snapshot);
    client.recoveryRead = vi.fn(async () => recoveryFrom(recoveredSnapshot));
    const store = await open(client);
    expect(store.getState().recoveryPrompt).not.toBeNull();
    await store.getState().discardRecovery();
    expect(client.recoveryClear).toHaveBeenCalledTimes(1);
    expect(store.getState().recoveryPrompt).toBeNull();
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Start");
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().editingBlocked).toBe(false);
  });

  it("Discard keeps a live other instance's recovery copy untouched", async () => {
    const snapshot = makeSnapshot();
    const recoveredSnapshot = makeSnapshot();
    recoveredSnapshot.project.scenes.start.title = "Other window edit";
    const client = api(snapshot);
    client.recoveryRead = vi.fn(async () =>
      recoveryFrom(recoveredSnapshot, {
        other_instance_alive: true,
        other_instance_id: "other-instance-1234",
        other_pid: 4321,
      }),
    );
    const store = await open(client);
    expect(store.getState().recoveryPrompt?.otherInstanceAlive).toBe(true);
    await store.getState().discardRecovery();
    expect(store.getState().recoveryPrompt).toBeNull();
    expect(store.getState().editingBlocked).toBe(false);
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Start");
    expect(client.recoveryClear).not.toHaveBeenCalled();
  });

  it("blocks edits from project open until recoveryRead completes", async () => {
    const snapshot = makeSnapshot();
    const client = api(snapshot);
    let resolveRead!: (result: RecoveryReadResult | null) => void;
    client.recoveryRead = vi.fn(
      () =>
        new Promise<RecoveryReadResult | null>((resolve) => {
          resolveRead = resolve;
        }),
    );
    const store = createEditorStore(client);
    const opening = store.getState().openPath("demo");
    await vi.waitFor(() => expect(store.getState().snapshot).not.toBeNull());
    expect(store.getState().editingBlocked).toBe(true);
    store.getState().renameScene("start", "Blocked during check");
    store.getState().undo();
    await expect(store.getState().save()).resolves.toBe(false);
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("Start");
    expect(client.projectSave).not.toHaveBeenCalled();

    resolveRead(null);
    await opening;
    expect(store.getState().editingBlocked).toBe(false);
    store.getState().renameScene("start", "After check");
    expect(store.getState().snapshot!.project.scenes.start.title).toBe("After check");
  });

  it("unblocks editing when recoveryRead fails", async () => {
    const snapshot = makeSnapshot();
    const client = api(snapshot);
    client.recoveryRead = vi.fn(async () => {
      throw new Error("io error");
    });
    const store = await open(client);
    expect(store.getState().recoveryPrompt).toBeNull();
    expect(store.getState().editingBlocked).toBe(false);
  });

  it("passes disk conflict and other live instance flags to the prompt", async () => {
    const snapshot = makeSnapshot();
    const recoveredSnapshot = makeSnapshot();
    recoveredSnapshot.project.scenes.start.title = "Recovered scene";
    const client = api(snapshot);
    client.recoveryRead = vi.fn(async () =>
      recoveryFrom(recoveredSnapshot, {
        disk_changed: true,
        other_instance_alive: true,
        other_instance_id: "other-instance-1234",
        other_pid: 4321,
      }),
    );
    const store = await open(client);
    expect(store.getState().recoveryPrompt).toMatchObject({
      diskChanged: true,
      otherInstanceAlive: true,
      otherInstanceId: "other-instance-1234",
      otherPid: 4321,
    });
  });

  it("clears a recovery copy identical to disk without showing a prompt", async () => {
    const snapshot = makeSnapshot();
    const client = api(snapshot);
    client.recoveryRead = vi.fn(async () => recoveryFrom(snapshot));
    const store = await open(client);
    expect(store.getState().recoveryPrompt).toBeNull();
    expect(client.recoveryClear).toHaveBeenCalledTimes(1);
  });

  it("checks recovery when opening a tutorial or example snapshot", async () => {
    const snapshot = makeSnapshot();
    const recoveredSnapshot = makeSnapshot();
    recoveredSnapshot.project.scenes.start.title = "Recovered tutorial edit";
    const client = api(snapshot);
    client.recoveryRead = vi.fn(async () => recoveryFrom(recoveredSnapshot));
    const store = createEditorStore(client);
    await store.getState().startTutorial();
    expect(store.getState().recoveryPrompt?.snapshot.project.scenes.start.title).toBe(
      "Recovered tutorial edit",
    );
    expect(store.getState().editingBlocked).toBe(true);
    await store.getState().discardRecovery();

    const client2 = api(snapshot);
    client2.recoveryRead = vi.fn(async () => recoveryFrom(recoveredSnapshot));
    const store2 = createEditorStore(client2);
    await store2.getState().openExample();
    expect(store2.getState().recoveryPrompt?.snapshot.project.scenes.start.title).toBe(
      "Recovered tutorial edit",
    );
    expect(store2.getState().editingBlocked).toBe(true);
  });
});

describe("the edits when a screen breaks", () => {
  const written = (client: EditorApi) => vi.mocked(client.recoveryWrite).mock.calls.map(([slices]) => slices.project.scenes.start.title);

  it("are written down at once, the last ones too", async () => {
    const client = api();
    const store = await open(client);
    await expect(store.getState().keepCopy()).resolves.toBe(true);
    expect(client.recoveryWrite).not.toHaveBeenCalled();
    let finish = () => {};
    vi.mocked(client.recoveryWrite).mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ saved_at_ms: 1, base_hash: "", editor_instance_id: "" });
    }));
    store.getState().renameScene("start", "A");
    void store.getState().flushRecovery();
    // Typed while an older copy was on its way to the disk.
    store.getState().renameScene("start", "B");
    const kept = store.getState().keepCopy();
    finish();
    await expect(kept).resolves.toBe(true);
    expect(written(client)).toEqual(["A", "B"]);
    await store.getState().keepCopy();
    expect(client.recoveryWrite).toHaveBeenCalledTimes(2);
  });

  it("are not said to be kept when they are not, and a failed copy is tried again", async () => {
    const client = api();
    vi.mocked(client.recoveryWrite).mockRejectedValueOnce(new Error("disk full")).mockRejectedValueOnce(new Error("disk full"));
    const store = await open(client);
    store.getState().renameScene("start", "A");
    await store.getState().flushRecovery();
    await expect(store.getState().keepCopy()).resolves.toBe(false);
    await expect(store.getState().keepCopy()).resolves.toBe(true);
  });
});

describe("closing the window when no question can be shown", () => {
  beforeEach(() => vi.stubGlobal("document", { activeElement: null }));
  afterEach(() => {
    setConfirmBroken(false);
    vi.unstubAllGlobals();
  });

  it("goes on with a copy; without one only a second press in time counts", async () => {
    const client = api();
    const store = await open(client);
    setConfirmBroken(true);
    vi.useFakeTimers();
    vi.mocked(client.recoveryWrite).mockRejectedValue(new Error("disk full"));
    store.getState().renameScene("start", "A");
    await expect(store.getState().closeWindow()).resolves.toBe(false);
    expect(store.getState().closeWarning).toBe(true);
    await vi.advanceTimersByTimeAsync(CLOSE_AGAIN_MS + 1);
    expect(store.getState().closeWarning).toBe(false);
    // Too late: a first press again.
    await expect(store.getState().closeWindow()).resolves.toBe(false);
    await vi.advanceTimersByTimeAsync(CLOSE_AGAIN_MS - 1);
    await expect(store.getState().closeWindow()).resolves.toBe(true);

    const other = api();
    const kept = await open(other);
    kept.getState().renameScene("start", "A");
    await expect(kept.getState().closeWindow()).resolves.toBe(true);
    expect(other.recoveryWrite).toHaveBeenCalledTimes(1);
    expect(other.recoveryClear).not.toHaveBeenCalled();
    expect(kept.getState().closeWarning).toBe(false);
  });
});

describe("a copy set aside", () => {
  const read = (title: string, overrides: Partial<RecoveryReadResult> = {}) => {
    const snapshot = makeSnapshot();
    snapshot.project.scenes.start.title = title;
    return recoveryFrom(snapshot, overrides);
  };

  it("is kept by the saved version, and the question stays when it can't be", async () => {
    const client = api();
    client.recoveryRead = vi.fn(async () => read("Fresh"));
    vi.mocked(client.recoverySetAside).mockRejectedValueOnce(new Error("disk full"));
    const store = await open(client);
    await store.getState().setRecoveryAside();
    expect(store.getState().recoveryPrompt).toMatchObject({ notKept: true });
    expect(store.getState().editingBlocked).toBe(true);
    await store.getState().setRecoveryAside();
    expect(store.getState()).toMatchObject({ recoveryPrompt: null, editingBlocked: false, dirty: false });
    expect(client.recoveryClear).not.toHaveBeenCalled();
  });

  it("another window's copy is neither set aside nor removed", async () => {
    const client = api();
    client.recoveryRead = vi.fn(async () => read("Theirs", { other_instance_alive: true }));
    const store = await open(client);
    await store.getState().setRecoveryAside();
    expect(store.getState().recoveryPrompt).toBeNull();
    expect(client.recoverySetAside).not.toHaveBeenCalled();
    expect(client.recoveryClear).not.toHaveBeenCalled();
  });

  it("goes only when discarded, and then the next is offered", async () => {
    const client = api();
    client.recoveryRead = vi.fn()
      .mockResolvedValueOnce(read("Fresh", { earlier_ms: 2 }))
      .mockResolvedValueOnce(read("Second", { aside: 2, earlier_ms: 1 }))
      .mockResolvedValueOnce(read("First", { aside: 1 }));
    const store = await open(client);
    expect(store.getState().recoveryPrompt).toMatchObject({ aside: null, earlierMs: 2 });
    await store.getState().discardRecovery();
    expect(store.getState().recoveryPrompt).toMatchObject({ aside: 2, earlierMs: 1 });
    expect(client.recoveryDropAside).not.toHaveBeenCalled();
    await store.getState().discardRecovery();
    expect(client.recoveryDropAside).toHaveBeenCalledWith(2);
    expect(store.getState().recoveryPrompt).toMatchObject({ aside: 1, earlierMs: null });
    await store.getState().setRecoveryAside();
    expect(client.recoveryDropAside).toHaveBeenCalledTimes(1);
    expect(client.recoverySetAside).not.toHaveBeenCalled();
    expect(store.getState().recoveryPrompt).toBeNull();
  });

  it("restored, it goes with a save that worked, not with \"Don't save\"", async () => {
    const client = api();
    client.recoveryRead = vi.fn(async () => read("First", { aside: 1 }));
    const store = await open(client);
    store.getState().restoreRecovery();
    vi.mocked(client.projectSave).mockRejectedValueOnce(new Error("disk full"));
    await store.getState().save();
    const leaving = store.getState().leaveToStart();
    await vi.waitFor(() => expect(useConfirm.getState().question).not.toBeNull());
    useConfirm.getState().answer("other");
    await leaving;
    expect(client.recoveryDropAside).not.toHaveBeenCalled();
    await store.getState().openPath("demo");
    store.getState().restoreRecovery();
    await expect(store.getState().save()).resolves.toBe(true);
    expect(client.recoveryDropAside).toHaveBeenCalledWith(1);
  });
});
