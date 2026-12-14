import { describe, expect, it } from "vitest";
import {
  cleanTransitionPatch,
  resolveShowTransitionInherited,
  updateTransitionPatch,
} from "./transitions";

describe("transition patch helpers", () => {
  it("resolves theme show defaults with fallback fade 200/ease_in_out", () => {
    expect(resolveShowTransitionInherited(null)).toEqual({
      kind: "fade",
      duration_ms: 200,
      easing: "ease_in_out",
    });
    expect(
      resolveShowTransitionInherited({
        transitions: { show: { kind: "slide", duration_ms: 350, easing: "linear" } },
      }),
    ).toEqual({ kind: "slide", duration_ms: 350, easing: "linear" });
    expect(
      resolveShowTransitionInherited({ transitions: { show: { kind: "none", duration_ms: 0 } } }),
    ).toEqual({ kind: "fade", duration_ms: 200, easing: "ease_in_out" });
  });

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
});
