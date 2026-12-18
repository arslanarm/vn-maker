import { describe, expect, it } from "vitest";
import { allowedKinds, cleanPatch, effectiveEffect, secondsText, themeCategory, useForEvery, withField, type ThemeTransition } from "./effectChoice";

const theme: ThemeTransition = { kind: "fade", duration_ms: 400, easing: "ease_in_out", skippable: true, wait: false };

describe("effect choice", () => {
  it("offers the kinds each moment allows (spec/transitions §3.2)", () => {
    expect(allowedKinds("entrance")).toEqual(["none", "fade", "dissolve", "slide", "zoom", "fade_zoom"]);
    expect(allowedKinds("insertOut")).toEqual(allowedKinds("exit"));
    expect(allowedKinds("move")).toEqual(["none", "slide"]);
    expect(allowedKinds("expression")).toEqual(["none", "dissolve"]);
    expect(allowedKinds("background")).toEqual(["none", "fade", "dissolve", "slide", "push", "wipe", "zoom"]);
    expect(themeCategory("insertIn")).toBe("show");
    expect(themeCategory("exit")).toBe("hide");
  });

  it("plays the step's own fields over the theme, field by field", () => {
    expect(effectiveEffect(null, theme)).toEqual({ kind: "fade", duration_ms: 400, easing: "ease_in_out", skippable: true });
    expect(effectiveEffect({ duration_ms: 900, easing: null } as never, theme)).toEqual({ kind: "fade", duration_ms: 900, easing: "ease_in_out", skippable: true });
    expect(effectiveEffect({ kind: "none", duration_ms: 900 }, theme).duration_ms).toBe(0);
  });

  it("edits one field and keeps the others the step already had", () => {
    expect(withField({ kind: "slide" }, "duration_ms", 600)).toEqual({ kind: "slide", duration_ms: 600 });
    expect(withField(null, "skippable", false)).toEqual({ skippable: false });
    expect(cleanPatch({ kind: null, duration_ms: null } as never)).toBeNull();
  });

  it("Use for every: nothing to do without an own setting", () => {
    expect(useForEvery(null, theme)).toEqual({ kind: "nothing" });
    expect(useForEvery({ kind: null } as never, theme)).toEqual({ kind: "nothing" });
  });

  it("Use for every: an own setting equal to the theme only drops the override", () => {
    expect(useForEvery({ kind: "fade", duration_ms: 400 }, theme)).toEqual({ kind: "same" });
  });

  it("Use for every: writes the own fields into the theme default and keeps its other fields", () => {
    expect(useForEvery({ kind: "slide", duration_ms: 700, direction: "left" }, theme)).toEqual({
      kind: "write",
      theme: { kind: "slide", duration_ms: 700, easing: "ease_in_out", skippable: true, wait: false, direction: "left" },
    });
    // The same request twice gives the same answer.
    expect(useForEvery({ skippable: false }, theme)).toEqual(useForEvery({ skippable: false }, theme));
  });

  it("shows seconds without trailing zeros", () => {
    expect(secondsText(600)).toBe("0.6");
    expect(secondsText(1250)).toBe("1.25");
    expect(secondsText(7000)).toBe("7");
  });
});
