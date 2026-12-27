// The timer of an information notice (#xxy9c2rp): it closes the notice after
// `duration` ms, and holds while anything pauses it (the pointer over one of
// its buttons, the focus inside it). When the last pause ends, it counts the
// full duration again, so the artist always gets the whole time to read.
//
// The notice box lets clicks through to the preview, so it gets no pointer
// events of its own; only its buttons report the pointer. Over the preview
// iframe the editor's window sees no pointer moves at all, so the pause never
// compares a pointer position with the box.

export type PauseReason = "pointer" | "focus";

export interface NoticeTimer {
  pause(reason: PauseReason): void;
  resume(reason: PauseReason): void;
  /** True while at least one reason holds the timer. */
  paused(): boolean;
  dispose(): void;
}

export interface TimerClock {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(handle: number): void;
}

export const INFO_NOTICE_MS = 4000;

// The global timers, read at call time so tests with fake timers see theirs.
const globalClock: TimerClock = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms) as unknown as number,
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
};

export function createNoticeTimer(onExpire: () => void, duration = INFO_NOTICE_MS, clock: TimerClock = globalClock): NoticeTimer {
  const reasons = new Set<PauseReason>();
  let handle: number | null = null;
  let disposed = false;
  const stop = () => {
    if (handle != null) clock.clearTimeout(handle);
    handle = null;
  };
  const start = () => {
    stop();
    if (disposed || reasons.size > 0) return;
    handle = clock.setTimeout(() => {
      handle = null;
      if (!disposed) onExpire();
    }, duration);
  };
  start();
  return {
    pause(reason) {
      reasons.add(reason);
      stop();
    },
    resume(reason) {
      if (!reasons.delete(reason)) return;
      if (reasons.size === 0) start();
    },
    paused: () => reasons.size > 0,
    dispose() {
      disposed = true;
      stop();
    },
  };
}
