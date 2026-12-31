import { describe, expect, it } from "vitest";
import { issueBlocksPreview } from "./preview";

describe("preview-blocking issues", () => {
  it("lets an empty hotspots step through while other errors still block", () => {
    expect(issueBlocksPreview({ kind: "hotspot_invalid", reason: "empty_hotspots" })).toBe(false);
    expect(issueBlocksPreview({ kind: "hotspot_invalid", reason: "missing_target" })).toBe(true);
    expect(issueBlocksPreview({ kind: "missing_start_scene" })).toBe(true);
    expect(issueBlocksPreview({ kind: "rich_text_unknown_tag", reason: null })).toBe(true);
  });

  it("lets a step without a chosen variable through, but not a deleted variable or an answer's effect", () => {
    const unset = { kind: "unknown_variable", step: 2, field: "variable", reason: "unset" } as const;
    expect(issueBlocksPreview(unset)).toBe(false);
    expect(issueBlocksPreview({ ...unset, reason: null })).toBe(true);
    expect(issueBlocksPreview({ ...unset, field: "options[0].condition" })).toBe(true);
  });

  it("lets a jump without a chosen scene through, but not one to a deleted scene", () => {
    const unset = { kind: "dead_end", step: 0, field: "to", reason: "unset_target" } as const;
    expect(issueBlocksPreview(unset)).toBe(false);
    expect(issueBlocksPreview({ ...unset, reason: "missing_target" })).toBe(true);
  });
});
