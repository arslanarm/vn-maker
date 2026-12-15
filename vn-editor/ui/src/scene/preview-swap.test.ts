import { describe, expect, it } from "vitest";
import { canHotSwap, PREVIEW_SWAP_LIMIT_BYTES, previewAssetSignature, previewSwapBytes } from "./preview-swap";

describe("preview hot-swap gating", () => {
  it("sends small project/theme swaps only when player supports them and a frame exists", () => {
    const project = JSON.stringify({ meta: { title: "A" } });
    const theme = JSON.stringify({ theme_version: 3 });
    expect(canHotSwap({ supported: true, currentUrl: "/preview", projectJson: project, themeJson: theme })).toBe(true);
    expect(canHotSwap({ supported: false, currentUrl: "/preview", projectJson: project, themeJson: theme })).toBe(false);
    expect(canHotSwap({ supported: true, currentUrl: "", projectJson: project, themeJson: theme })).toBe(false);
    expect(canHotSwap({ supported: true, currentUrl: "/preview", projectJson: project, themeJson: theme, assetsUnchanged: false })).toBe(false);
  });

  it("detects asset set changes (new path, modified time, size) that require a reload", () => {
    const before = previewAssetSignature([{ path: "assets/images/a.png", modified_ms: 10, bytes: 5 }]);
    const same = previewAssetSignature([{ path: "assets/images/a.png", modified_ms: 10, bytes: 5 }]);
    const added = previewAssetSignature([
      { path: "assets/images/a.png", modified_ms: 10, bytes: 5 },
      { path: "assets/images/new.png", modified_ms: 20, bytes: 7 },
    ]);
    const changed = previewAssetSignature([{ path: "assets/images/a.png", modified_ms: 11, bytes: 5 }]);
    expect(same).toBe(before);
    expect(added).not.toBe(before);
    expect(changed).not.toBe(before);
  });

  it("rejects payloads above the 8 MB limit and falls back to reload", () => {
    const big = "x".repeat(PREVIEW_SWAP_LIMIT_BYTES);
    expect(previewSwapBytes(big, "")).toBe(PREVIEW_SWAP_LIMIT_BYTES);
    expect(canHotSwap({ supported: true, currentUrl: "/preview", projectJson: big, themeJson: " " })).toBe(false);
    expect(PREVIEW_SWAP_LIMIT_BYTES).toBe(8 * 1024 * 1024);
  });
});
