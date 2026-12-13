import { describe, expect, it } from "vitest";
import type { AssetEntry } from "../api/types";
import { filterAssets } from "./filter";

const assets: AssetEntry[] = [
  { path: "assets/images/bg_roof.png", kind: "image", bytes: 1 },
  { path: "assets/images/ui/button.png", kind: "image", bytes: 1 },
  { path: "assets/audio/theme.ogg", kind: "audio", bytes: 1 },
];

describe("asset picker filter", () => {
  it("filters by kind, search and folder", () => {
    expect(filterAssets(assets, "image", "", "").map((asset) => asset.path)).toEqual([
      "assets/images/bg_roof.png",
      "assets/images/ui/button.png",
    ]);
    expect(filterAssets(assets, "image", "roof", "").map((asset) => asset.path)).toEqual([
      "assets/images/bg_roof.png",
    ]);
    expect(filterAssets(assets, "image", "", "assets/images/ui").map((asset) => asset.path)).toEqual([
      "assets/images/ui/button.png",
    ]);
    expect(filterAssets(assets, "audio", "theme", "").map((asset) => asset.path)).toEqual([
      "assets/audio/theme.ogg",
    ]);
  });
});
