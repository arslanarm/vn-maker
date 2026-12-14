import { describe, expect, it } from "vitest";
import type { AnimationInfo } from "../api/types";
import {
  estimateAnimationMemory,
  initialFrame,
  nextFrameIndex,
  restFrame,
} from "./animation";

function info(overrides: Partial<AnimationInfo> = {}): AnimationInfo {
  return {
    asset: "assets/images/a.anim.json",
    source: { kind: "sequence", frames: ["a/1.png", "a/2.png", "a/3.png", "a/4.png"], fps: 12 },
    fps: 12,
    delays_ms: null,
    mode: "loop",
    loop_start: 1,
    rest_frame: null,
    scale: 1,
    frames: ["a/1.png", "a/2.png", "a/3.png", "a/4.png"],
    frame_count: 4,
    width: 100,
    height: 50,
    ...overrides,
  };
}

describe("animation playback helpers", () => {
  it("wraps loop to loop_start, holds once at rest, and ping-pongs", () => {
    expect(nextFrameIndex(info(), 3, 1)).toEqual({ index: 1, direction: 1 });
    const once = info({ mode: "once", rest_frame: 2 });
    expect(nextFrameIndex(once, 2, 1).index).toBe(2);
    expect(restFrame(info())).toBe(1);
    expect(restFrame(once)).toBe(2);
    const ping = info({ mode: "ping_pong", loop_start: 0, rest_frame: 0 });
    expect(nextFrameIndex(ping, 3, 1)).toEqual({ index: 2, direction: -1 });
    expect(nextFrameIndex(ping, 0, -1)).toEqual({ index: 1, direction: 1 });
  });

  it("starts once at 0, loops at loop_start, and reduced motion at rest", () => {
    expect(initialFrame(info(), false)).toBe(1);
    expect(initialFrame(info({ mode: "once" }), false)).toBe(0);
    expect(initialFrame(info({ mode: "once", rest_frame: 2 }), true)).toBe(2);
  });

  it("estimates scaled atlas memory from frame count and dims", () => {
    const estimate = estimateAnimationMemory(info({ scale: 0.5 }));
    expect(estimate).toMatchObject({ width: 50, height: 25 });
    expect(estimate.mb).toBeCloseTo((50 * 25 * 4 * 4) / (1024 * 1024), 5);
  });
});
