import { describe, expect, it } from "vitest";
import {
  cleanTransitionPatch,
  pruneTransitionPatch,
  updateTransitionPatch,
} from "./transitions";

describe("transition patch helpers", () => {
  it("writes only explicit patch fields and clears/reset fields without nulls", () => {
    expect(cleanTransitionPatch({ kind: "fade", duration_ms: null, easing: undefined })).toEqual({
      kind: "fade",
    });
    const kindOnly = updateTransitionPatch(null, { kind: "fade" });
    expect(kindOnly).toEqual({ kind: "fade" });
    const withDuration = updateTransitionPatch(kindOnly, { duration_ms: 450 });
    expect(withDuration).toEqual({ kind: "fade", duration_ms: 450 });
    expect(updateTransitionPatch(withDuration, { duration_ms: undefined })).toEqual({
      kind: "fade",
    });
  });

  it("prunes fields invalid for the chosen kind/context", () => {
    const patch = pruneTransitionPatch(
      { kind: "fade", color: "#ff0000", phase: "in", scale_from: 0.9, direction: "in", wait: true },
      "slide",
      "insert",
    );
    expect(patch).toEqual({ kind: "slide", wait: true });
  });
});
