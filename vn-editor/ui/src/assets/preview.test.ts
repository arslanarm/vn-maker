import { describe, expect, it } from "vitest";
import { createPreviewCache } from "./preview-cache";

describe("preview cache", () => {
  it("loads lazily, limits concurrency and caches results", async () => {
    const started: string[] = [];
    const waiters: (() => void)[] = [];
    const cache = createPreviewCache(
      (path) =>
        new Promise((resolve) => {
          started.push(path);
          waiters.push(() => resolve(`url:${path}`));
        }),
      2,
    );

    const first = cache.get("a");
    const second = cache.get("b");
    const third = cache.get("c");
    expect(started).toEqual(["a", "b"]);
    expect(cache.get("a")).toBe(first);

    waiters.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started).toEqual(["a", "b", "c"]);
    waiters.shift()!();
    waiters.shift()!();
    await expect(first).resolves.toBe("url:a");
    await expect(second).resolves.toBe("url:b");
    await expect(third).resolves.toBe("url:c");

    cache.invalidate("a");
    expect(cache.get("a")).not.toBe(first);
  });
});
