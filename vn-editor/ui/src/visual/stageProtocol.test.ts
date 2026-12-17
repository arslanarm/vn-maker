import { describe, expect, it } from "vitest";
import { buildLivePatchMessage, buildTextQuery, parseLivePatchAck, parseStageCapabilities, supportsStageEditing } from "./stageProtocol";

describe("stage protocol client", () => {
  it("gates stage editing on R2 capability flags", () => {
    const caps = parseStageCapabilities({ type: "vn-preview-capabilities", visual_query: 1, text_overlay: 1, live_patch: 1, story_elements: 1, swap_project: true });
    expect(supportsStageEditing(caps)).toBe(true);
    const old = parseStageCapabilities({ type: "vn-preview-capabilities", visual_query: 1, swap_project: true });
    expect(supportsStageEditing(old)).toBe(false);
    expect(supportsStageEditing(null)).toBe(false);
    expect(parseStageCapabilities({ type: "other" })).toBeNull();
  });
  it("builds text/live messages and parses ok/error acks", () => {
    expect(buildTextQuery(4, true)).toEqual({ type: "vn-preview-visual", seq: 4, op: "text", hide_text: true });
    expect(buildLivePatchMessage(5, { sprites: { anna: { x: 0.5, scale: 1.2 } } })).toMatchObject({ type: "vn-preview-live-patch", seq: 5 });
    expect(parseLivePatchAck({ type: "vn-preview-live-result", seq: 5, revision: 9, frame_ms: 1.5 })).toEqual({ seq: 5, ok: true, revision: 9, frameMs: 1.5, error: undefined });
    expect(parseLivePatchAck({ type: "vn-preview-live-result", seq: 6, error: "bad" })).toMatchObject({ seq: 6, ok: false, error: "bad" });
    expect(parseLivePatchAck({ type: "nope", seq: 1 })).toBeNull();
  });
});
