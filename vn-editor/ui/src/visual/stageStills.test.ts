import { describe, expect, it } from "vitest";
import { STAGE_STILL_SMALL_CAP, StageStillCache, stillContentKey } from "./stageStills";

const base = { scene: "welcome", step: "intro_line", content: "project+theme" };

describe("stage still cache", () => {
  it("keys by scene, step and content hash", () => {
    expect(stillContentKey(base)).toMatch(/^still:[0-9a-f]{16}$/);
    expect(stillContentKey(base)).not.toBe(stillContentKey({ ...base, step: "bg" }));
    expect(stillContentKey(base)).not.toBe(stillContentKey({ ...base, content: "changed" }));
  });

  it("renders one at a time, enforces byte caps and reuses cached bytes", async () => {
    const cache = new StageStillCache();
    let active = 0;
    let maxActive = 0;
    let renders = 0;
    const render = async (req: { large?: boolean }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      renders += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return new Uint8Array(req.large ? 40 * 1024 : 10 * 1024).fill(7);
    };
    const [a, b] = await Promise.all([
      cache.enqueue(base, render),
      cache.enqueue({ ...base, step: "bg" }, render),
    ]);
    expect(a?.length).toBe(10 * 1024);
    expect(b?.length).toBe(10 * 1024);
    expect(maxActive).toBe(1);
    expect(renders).toBe(2);
    expect(cache.get(base)).toBe(a);
    expect(await cache.enqueue(base, render)).toBe(a);
    expect(renders).toBe(2);
    // Too large for the cap is not cached.
    expect(await cache.enqueue({ ...base, step: "big", large: true }, async () => new Uint8Array(130 * 1024))).toBeNull();
    expect(await cache.enqueue({ ...base, step: "big", large: false }, async () => new Uint8Array(STAGE_STILL_SMALL_CAP + 1))).toBeNull();
    expect(cache.get({ ...base, step: "big" })).toBeNull();
  });
});
