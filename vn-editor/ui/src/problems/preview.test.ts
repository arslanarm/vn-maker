import { describe, expect, it } from "vitest";
import { issueBlocksPreview } from "./preview";

describe("preview-blocking issues", () => {
  it("lets an empty hotspots step through while other errors still block", () => {
    expect(issueBlocksPreview({ kind: "hotspot_invalid", reason: "empty_hotspots" })).toBe(false);
    expect(issueBlocksPreview({ kind: "hotspot_invalid", reason: "missing_target" })).toBe(true);
    expect(issueBlocksPreview({ kind: "missing_start_scene" })).toBe(true);
    expect(issueBlocksPreview({ kind: "rich_text_unknown_tag", reason: null })).toBe(true);
  });
});
