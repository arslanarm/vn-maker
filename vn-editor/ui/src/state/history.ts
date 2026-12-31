import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import type { CreditsText, Theme } from "../api/types";

/** The editable slices covered by undo/redo (project, theme and screens also
 * by recovery). `credits` is the credits file text; `undefined` means "not
 * part of this snapshot" (old callers, recovery copies) and compares equal. */
export interface SnapshotSlices {
  project: Project;
  theme: Theme | null;
  screens: Screens | null;
  credits?: CreditsText | null;
}

export interface SliceDiff {
  paths: string[];
  structural: boolean;
  /// A new object key was added (e.g. first editing an absent optional field);
  /// unlike array/key removal changes it may start a coalescing group.
  addedKey?: boolean;
}

export const HISTORY_LIMIT = 100;
export const COALESCE_WINDOW_MS = 500;

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  const aArray = Array.isArray(a);
  const bArray = Array.isArray(b);
  if (aArray !== bArray) return false;
  if (aArray) {
    const left = a as unknown[];
    const right = b as unknown[];
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!deepEqual(left[i], right[i])) return false;
    }
    return true;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false;
    if (!deepEqual(left[key], right[key])) return false;
  }
  return true;
}

export function slicesEqual(a: SnapshotSlices, b: SnapshotSlices): boolean {
  return (
    deepEqual(a.project, b.project) &&
    deepEqual(a.theme, b.theme) &&
    deepEqual(a.screens, b.screens) &&
    (a.credits === undefined || b.credits === undefined || deepEqual(a.credits, b.credits))
  );
}

function diffValue(a: unknown, b: unknown, path: string, out: SliceDiff): void {
  if (Object.is(a, b)) return;
  const aObject = a !== null && typeof a === "object";
  const bObject = b !== null && typeof b === "object";
  if (aObject !== bObject) {
    out.structural = true;
    out.paths.push(path);
    return;
  }
  if (!aObject) {
    if (!deepEqual(a, b)) out.paths.push(path);
    return;
  }
  const aArray = Array.isArray(a);
  const bArray = Array.isArray(b);
  if (aArray !== bArray) {
    out.structural = true;
    out.paths.push(path);
    return;
  }
  if (aArray) {
    const left = a as unknown[];
    const right = b as unknown[];
    if (left.length !== right.length) {
      out.structural = true;
      out.paths.push(path);
    }
    for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
      diffValue(left[i], right[i], `${path}.${i}`, out);
    }
    return;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Array.from(new Set([...Object.keys(left), ...Object.keys(right)])).sort();
  for (const key of keys) {
    const hasLeft = Object.prototype.hasOwnProperty.call(left, key);
    const hasRight = Object.prototype.hasOwnProperty.call(right, key);
    if (!hasLeft || !hasRight) {
      out.structural = true;
      if (!hasLeft && hasRight) out.addedKey = true;
      out.paths.push(`${path}.${key}`);
    } else {
      diffValue(left[key], right[key], `${path}.${key}`, out);
    }
  }
}

/** Changed leaf paths between two editable snapshots plus a structural flag
 * (array length or object-key changes). Paths use dot-separated segments. */
export function diffSlices(before: SnapshotSlices, after: SnapshotSlices): SliceDiff {
  const out: SliceDiff = { paths: [], structural: false };
  diffValue(before.project, after.project, "project", out);
  diffValue(before.theme, after.theme, "theme", out);
  diffValue(before.screens, after.screens, "screens", out);
  if (before.credits !== undefined && after.credits !== undefined) {
    diffValue(before.credits, after.credits, "credits", out);
  }
  return out;
}

export interface HistoryEntry {
  before: SnapshotSlices;
  after: SnapshotSlices;
  paths: string[];
  coalesceKey: string | null;
  at: number;
}

export interface HistoryOptions {
  limit?: number;
  windowMs?: number;
}

/** One global per-project history: bounded past/future stacks of immutable
 * slice references, with leaf-path coalescing for continuous fields. */
export class History {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private group: { key: string; lastAt: number } | null = null;
  private held = false;
  private joining: string | null = null;
  private heldBase = 0;
  private trial: { past: HistoryEntry[]; future: HistoryEntry[]; entry: HistoryEntry | null } | null = null;
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(options: HistoryOptions = {}) {
    this.limit = Math.max(1, options.limit ?? HISTORY_LIMIT);
    this.windowMs = Math.max(0, options.windowMs ?? COALESCE_WINDOW_MS);
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Keep the current coalescing group open until `endGroup()` (e.g. while a
   * slider/key is held). */
  beginGroup(): void {
    if (!this.held) this.heldBase = this.past.length;
    this.held = true;
  }

  /** End the current coalescing group (blur, pointer release, Save/open,
   * undo/redo, or explicit call). */
  endGroup(): void {
    this.held = false;
    this.group = null;
    this.heldBase = this.past.length;
  }

  /** The next edit joins the last one if it changes the same single value,
   * however late it comes and even after `endGroup()`: typing that moves to
   * another field goes on as one step. Any other edit, undo, redo or Save
   * drops it. */
  joinNext(): void {
    this.joining = this.past[this.past.length - 1]?.coalesceKey ?? null;
  }

  /** Save: what is typed next is a step of its own. */
  dropJoin(): void {
    this.joining = null;
  }

  /** A window opens where every choice is seen at once and can still be taken
   * back (the system's colour window). Until `endTrial()` all edits are one
   * step; `cancelTrial()` leaves the history as it was. */
  beginTrial(): void {
    this.endGroup();
    this.trial = { past: [...this.past], future: [...this.future], entry: null };
  }

  get inTrial(): boolean {
    return this.trial !== null;
  }

  /** What was chosen stays, as a step of its own. */
  endTrial(): void {
    if (!this.trial) return;
    this.trial = null;
    this.endGroup();
  }

  cancelTrial(): void {
    if (!this.trial) return;
    this.past = this.trial.past;
    this.future = this.trial.future;
    this.trial = null;
    this.endGroup();
  }

  reset(): void {
    this.trial = null;
    this.joining = null;
    this.past = [];
    this.future = [];
    this.held = false;
    this.heldBase = 0;
    this.group = null;
  }

  /** Apply a pure snapshot transform to every past/future entry, so a
   * non-undoable disk rename never reintroduces a stale path through undo. */
  rewriteSnapshots(transform: (slices: SnapshotSlices) => SnapshotSlices): void {
    this.endTrial();
    const rewrite = (entry: HistoryEntry): HistoryEntry => ({
      ...entry,
      before: transform(entry.before),
      after: transform(entry.after),
    });
    this.past = this.past.map(rewrite);
    this.future = this.future.map(rewrite);
  }

  /** Record one committed edit. No-op snapshot changes record nothing and keep
   * the redo stack. A new edit clears redo. */
  push(before: SnapshotSlices, after: SnapshotSlices, now: number = Date.now()): void {
    const diff = diffSlices(before, after);
    if (diff.paths.length === 0 && !diff.structural) return;
    this.future = [];
    const joining = this.joining;
    this.joining = null;
    if (this.trial?.entry) {
      this.trial.entry.after = after;
      this.trial.entry.at = now;
      return;
    }
    if (this.held && !this.trial && this.past.length > this.heldBase) {
      const entry = this.past[this.past.length - 1];
      entry.after = after;
      entry.at = now;
      entry.paths = diff.paths;
      if (deepEqual(entry.before, after)) {
        this.past.pop();
        this.heldBase = this.past.length;
      }
      return;
    }
    const key =
      diff.paths.length === 1 && (!diff.structural || diff.addedKey === true)
        ? diff.paths[0]
        : null;
    // As if the last edit had just been made.
    if (joining !== null && joining === key && this.past.length > 0) this.group = { key, lastAt: now };
    if (
      key !== null &&
      this.group !== null &&
      this.group.key === key &&
      (this.held || now - this.group.lastAt <= this.windowMs) &&
      this.past.length > 0
    ) {
      const entry = this.past[this.past.length - 1];
      entry.after = after;
      entry.at = now;
      this.group.lastAt = now;
      // Typing then deleting back to the group start leaves no real edit.
      if (deepEqual(entry.before, after)) {
        this.past.pop();
        this.group = null;
      }
      return;
    }
    const entry: HistoryEntry = {
      before,
      after,
      paths: diff.paths,
      coalesceKey: key,
      at: now,
    };
    this.past.push(entry);
    if (this.trial) this.trial.entry = entry;
    if (this.past.length > this.limit) {
      this.past.splice(0, this.past.length - this.limit);
    }
    this.group = key === null ? null : { key, lastAt: now };
  }

  /** Undo one entry and return the slices to restore (null when empty). */
  undo(): SnapshotSlices | null {
    this.endTrial();
    this.joining = null;
    this.endGroup();
    const entry = this.past.pop();
    if (!entry) return null;
    this.future.push(entry);
    return entry.before;
  }

  /** Redo one entry and return the slices to restore (null when empty). */
  redo(): SnapshotSlices | null {
    this.endTrial();
    this.joining = null;
    this.endGroup();
    const entry = this.future.pop();
    if (!entry) return null;
    this.past.push(entry);
    return entry.after;
  }
}
