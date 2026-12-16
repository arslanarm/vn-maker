import { afterEach, describe, expect, it } from "vitest";
import type { ProjectSnapshot } from "./types";
import {
  mockApi,
  mockDiskHash,
  mockMarkRecoveryOtherInstance,
  mockSimulateDiskEdit,
  mockSnapshotHash,
  resetMock,
  seedMock,
} from "./mock";

function snapshot(title = "Disk title"): ProjectSnapshot {
  return {
    project: {
      meta: {
        format_version: 2,
        title,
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
    },
    theme: null,
    screens: null,
    assets: [],
    issues: [],
  };
}

afterEach(() => {
  resetMock();
});

describe("mock recovery", () => {
  it("writes, reads and clears a recovery copy with the disk base hash", async () => {
    seedMock(snapshot());
    await mockApi.projectOpen("demo");
    expect(mockDiskHash()).toBe(
      mockSnapshotHash(snapshot().project, null, null),
    );
    const edited = snapshot("Edited title");
    const result = await mockApi.recoveryWrite({
      project: edited.project,
      theme: null,
      screens: null,
    });
    expect(result.base_hash).toBe(mockDiskHash());
    expect(result.editor_instance_id.length).toBeGreaterThanOrEqual(8);
    const read = await mockApi.recoveryRead();
    expect(read).not.toBeNull();
    expect(read?.disk_changed).toBe(false);
    expect(read?.other_instance_alive).toBe(false);
    expect(read?.recovery.project_title).toBe("Edited title");
    expect(read?.recovery.pid).toBeNull();
    await mockApi.recoveryClear();
    expect(await mockApi.recoveryRead()).toBeNull();
    // Clearing an absent copy is idempotent.
    await mockApi.recoveryClear();
  });

  it("detects an external disk edit without touching the recovery copy", async () => {
    seedMock(snapshot());
    await mockApi.projectOpen("demo");
    await mockApi.recoveryWrite({
      project: snapshot("Unsaved title").project,
      theme: null,
      screens: null,
    });
    mockSimulateDiskEdit("New disk title");
    const read = await mockApi.recoveryRead();
    expect(read?.disk_changed).toBe(true);
    expect(read?.recovery.project_title).toBe("Unsaved title");
    expect(read?.recovery.snapshot.project.meta.title).toBe("Unsaved title");
  });

  it("reports another live instance and ignores a dead/unknown one", async () => {
    seedMock(snapshot());
    await mockApi.projectOpen("demo");
    await mockApi.recoveryWrite({ project: snapshot("Unsaved").project, theme: null, screens: null });
    mockMarkRecoveryOtherInstance(true, 4321);
    let read = await mockApi.recoveryRead();
    expect(read?.other_instance_alive).toBe(true);
    expect(read?.other_pid).toBe(4321);
    expect(read?.other_instance_id).toBe("other-instance-4321");

    mockMarkRecoveryOtherInstance(false);
    read = await mockApi.recoveryRead();
    expect(read?.other_instance_alive).toBe(false);
    expect(read?.other_pid).toBeUndefined();
    expect(read?.other_instance_id).toBeUndefined();
  });

  it("a local Save clears the recovery and updates the base hash for the next copy", async () => {
    seedMock(snapshot());
    await mockApi.projectOpen("demo");
    const oldHash = mockDiskHash();
    const first = await mockApi.recoveryWrite({
      project: snapshot("First edit").project,
      theme: null,
      screens: null,
    });
    expect(first.base_hash).toBe(oldHash);
    const saved = snapshot("Saved edit");
    await mockApi.projectSave({ project: saved.project, theme: null, screens: null });
    expect(await mockApi.recoveryRead()).toBeNull();
    expect(mockDiskHash()).not.toBe(oldHash);
    expect(mockDiskHash()).toBe(
      mockSnapshotHash(saved.project, null, null),
    );
    const second = await mockApi.recoveryWrite({
      project: snapshot("Second edit").project,
      theme: null,
      screens: null,
    });
    expect(second.base_hash).toBe(mockDiskHash());
    expect(second.base_hash).not.toBe(first.base_hash);
  });

  it("resetMock removes recovery state for the next test", async () => {
    seedMock(snapshot());
    await mockApi.projectOpen("demo");
    await mockApi.recoveryWrite({ project: snapshot("Unsaved").project, theme: null, screens: null });
    resetMock();
    seedMock(snapshot());
    await mockApi.projectOpen("demo");
    expect(await mockApi.recoveryRead()).toBeNull();
  });
});
