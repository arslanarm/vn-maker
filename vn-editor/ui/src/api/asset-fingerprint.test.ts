import { describe, expect, it } from "vitest";
import { assetFingerprints, assetsChanged } from "./asset-fingerprint";
import type { AssetEntry } from "./types";

const old: AssetEntry[] = [
  { path: "assets/images/bg.png", kind: "image", bytes: 10, modified_ms: 1 },
  { path: "assets/audio/theme.ogg", kind: "audio", bytes: 20, modified_ms: 2 },
];

describe("asset fingerprints", () => {
  it("detects size and mtime changes from an external refresh", () => {
    const previous = assetFingerprints(old);
    expect(assetsChanged(previous, assetFingerprints(old))).toBe(false);
    expect(
      assetsChanged(
        previous,
        assetFingerprints([{ ...old[0], bytes: 11 }, old[1]]),
      ),
    ).toBe(true);
    expect(
      assetsChanged(
        previous,
        assetFingerprints([{ ...old[0], modified_ms: 99 }, old[1]]),
      ),
    ).toBe(true);
    expect(assetsChanged(previous, assetFingerprints([old[0]]))).toBe(true);
  });
});
