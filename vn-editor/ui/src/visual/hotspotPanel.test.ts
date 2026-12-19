import { describe, expect, it } from "vitest";
import { changedTransitions, fractionOf, hotspotEffects, percentOf, zoneOfField, type HotspotThemeDefaults } from "./hotspotPanel";

const usual = { kind: "none", duration_ms: 0, easing: "linear", skippable: true } as const;
const defaults: HotspotThemeDefaults = {
  appear_transition: { ...usual },
  hover_transition: { ...usual },
  view_transition: { kind: "slide", duration_ms: 300, easing: "ease_in_out", skippable: true },
};
const names = { zonesIn: "Zones appear", hoverIn: "Hover image", viewChange: "View change" };

describe("hotspot panel values (§13.2)", () => {
  it("shows a zone's 0..1 values as percent with one decimal and stores them back", () => {
    expect(percentOf(0.1)).toBe(10);
    expect(percentOf(0.1234)).toBe(12.3);
    expect(percentOf(1)).toBe(100);
    expect(fractionOf(12.34)).toBe(0.123);
    expect(fractionOf(-5)).toBe(0);
    expect(fractionOf(140)).toBe(1);
    expect(fractionOf(percentOf(0.456))).toBe(0.456);
  });

  it("lists «View change» only for a step with views", () => {
    expect(hotspotEffects({})).toEqual(["zonesIn", "hoverIn"]);
    expect(hotspotEffects({ views: [] })).toEqual(["zonesIn", "hoverIn"]);
    expect(hotspotEffects({ views: [{}] })).toEqual(["zonesIn", "hoverIn", "viewChange"]);
  });

  it("names only the changed transitions, with the language's decimal mark", () => {
    expect(changedTransitions({}, defaults, names, false)).toEqual([]);
    const step = { appear_transition: { kind: "fade", duration_ms: 600 } };
    expect(changedTransitions(step, defaults, names, false)).toEqual(["Zones appear — Fade · 0.6 s"]);
    expect(changedTransitions(step, defaults, { ...names, zonesIn: "Появление зон" }, true)).toEqual(["Появление зон — Затухание · 0,6 с"]);
    // A view change counts only with views; "none" has no time.
    const viewed = { views: [{}], hover_transition: { kind: "none" }, view_transition: { duration_ms: 450 } };
    expect(changedTransitions(viewed, defaults, names, false)).toEqual(["Hover image — Cut", "View change — Slide · 0.45 s"]);
    expect(changedTransitions({ view_transition: { duration_ms: 450 } }, defaults, names, false)).toEqual([]);
  });

  it("reads which zone a Problems field points at, for this step only", () => {
    expect(zoneOfField("steps[6].hotspots[1].area", 6)).toEqual({ path: "hotspots", index: 1, rest: ".area" });
    expect(zoneOfField("views[2].hotspots[0].tooltip", 3)).toEqual({ path: "views[2].hotspots", index: 0, rest: ".tooltip" });
    expect(zoneOfField("steps[5].hotspots[1].area", 6)).toBeNull();
    expect(zoneOfField("steps[6].text", 6)).toBeNull();
    expect(zoneOfField(null, 6)).toBeNull();
  });
});
