import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNoticeTimer, INFO_NOTICE_MS } from "./noticeTimer";

describe("information notice timer (#xxy9c2rp)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("closes the notice after about 4 s", () => {
    const expire = vi.fn();
    createNoticeTimer(expire);
    expect(INFO_NOTICE_MS).toBe(4000);
    vi.advanceTimersByTime(3999);
    expect(expire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("holds while the pointer is over a button and counts the full time again after", () => {
    const expire = vi.fn();
    const timer = createNoticeTimer(expire);
    vi.advanceTimersByTime(3000);
    timer.pause("pointer");
    expect(timer.paused()).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(expire).not.toHaveBeenCalled();
    timer.resume("pointer");
    vi.advanceTimersByTime(3999);
    expect(expire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("holds until both the pointer and the focus have left", () => {
    const expire = vi.fn();
    const timer = createNoticeTimer(expire);
    timer.pause("focus");
    timer.pause("pointer");
    timer.resume("pointer");
    vi.advanceTimersByTime(10_000);
    expect(expire).not.toHaveBeenCalled();
    timer.resume("focus");
    vi.advanceTimersByTime(INFO_NOTICE_MS);
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("ignores a resume without a pause and never fires after dispose", () => {
    const expire = vi.fn();
    const timer = createNoticeTimer(expire);
    vi.advanceTimersByTime(2000);
    timer.resume("pointer");
    vi.advanceTimersByTime(2000);
    expect(expire).toHaveBeenCalledTimes(1);
    const other = vi.fn();
    const gone = createNoticeTimer(other);
    gone.dispose();
    gone.resume("focus");
    vi.advanceTimersByTime(10_000);
    expect(other).not.toHaveBeenCalled();
  });
});
