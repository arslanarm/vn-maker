import { describe, expect, it } from "vitest";
import { stillPlays, useHotspotEdit } from "./hotspot-edit";

describe("hotspot edit store", () => {
  it("selects a hotspot/tool and clears", () => {
    useHotspotEdit.getState().select("h1", "hotspots", 2);
    useHotspotEdit.getState().setTool("free");
    expect(useHotspotEdit.getState()).toMatchObject({ stepId: "h1", path: "hotspots", index: 2, tool: "free" });
    useHotspotEdit.getState().clear();
    expect(useHotspotEdit.getState()).toMatchObject({ stepId: null, index: null, tool: "select" });
  });
});

import { addHotspotToStep, hotspotList, hotspotName, hotspotsStepIsEmpty, newHotspot, nextHotspotId, removeHotspotFromStep } from "./hotspot-edit";

describe("hotspot list edits (stage drawing)", () => {
  const flat = { id: "h", type: "hotspots", complete: "manual", hotspots: [{ id: "hotspot_1" }] };
  const viewed = { id: "h", type: "hotspots", complete: "manual", views: [{ id: "v1", hotspots: [] }, { id: "v2", hotspots: [{ id: "hotspot_1" }, { id: "hotspot_3" }] }] };

  it("adds a drawn rectangle or a free shape as a new hotspot and says where it went", () => {
    const rect = { kind: "rect", x: 0.1, y: 0.2, w: 0.3, h: 0.2 };
    const added = addHotspotToStep(flat, "hotspots", newHotspot(flat.hotspots, { area: rect }));
    expect(added.index).toBe(1);
    expect(hotspotList(added.step, "hotspots")[1]).toMatchObject({ id: "hotspot_2", area: rect, target: null, then: "continue" });
    expect(flat.hotspots).toHaveLength(1);
    const inView = addHotspotToStep(viewed, "views[1].hotspots", newHotspot(viewed.views[1].hotspots, { target: { kind: "sprite", character: "anna" } }));
    expect(inView.index).toBe(2);
    expect(hotspotList(inView.step, "views[1].hotspots")[2]).toMatchObject({ id: "hotspot_2", area: null, target: { kind: "sprite", character: "anna" } });
  });

  it("removes a hotspot and names it «Zone N» by order, then its plain hint (never the id)", () => {
    expect(hotspotList(removeHotspotFromStep(viewed, "views[1].hotspots", 0), "views[1].hotspots")).toEqual([{ id: "hotspot_3" }]);
    expect(nextHotspotId([{ id: "hotspot_1" }, { id: "hotspot_2" }])).toBe("hotspot_3");
    expect(hotspotName({ id: "door", tooltip: " Open the door " }, 0)).toBe("Zone 1 · Open the door");
    expect(hotspotName({ id: "door", tooltip: null }, 0)).toBe("Zone 1");
    expect(hotspotName({ id: "hotspot_7", tooltip: "  " }, 2)).toBe("Zone 3");
    // The hint without its formatting, on one line.
    expect(hotspotName({ id: "door", tooltip: "{b}Old{/b}\n door" }, 1)).toBe("Zone 2 · Old door");
    expect(hotspotList(flat, "views[9].hotspots")).toEqual([]);
  });
});

describe("empty hotspots moment", () => {
  it("tells a new moment with no zone from one that has zones or another step", () => {
    expect(hotspotsStepIsEmpty({ type: "hotspots", complete: "manual" })).toBe(true);
    expect(hotspotsStepIsEmpty({ type: "hotspots", complete: "manual", hotspots: [] })).toBe(true);
    expect(hotspotsStepIsEmpty({ type: "hotspots", complete: "manual", views: [{ hotspots: [] }] })).toBe(true);
    expect(hotspotsStepIsEmpty({ type: "hotspots", complete: "manual", hotspots: [{ id: "hotspot_1" }] })).toBe(false);
    expect(hotspotsStepIsEmpty({ type: "hotspots", complete: "manual", views: [{ hotspots: [] }, { hotspots: [{ id: "hotspot_1" }] }] })).toBe(false);
    expect(hotspotsStepIsEmpty({ type: "line" })).toBe(false);
  });
});

import { endsHotspotEdit, hotspotsStepShown } from "./hotspot-edit";

describe("the zone edit session follows the selection (#nxnj7eyy F3)", () => {
  const zones = { sceneId: "rooftop", stepId: "step_7", stepType: "hotspots", exitShown: false };

  it("edits the zones moment only while the stage shows it, not the end choice sharing its index", () => {
    expect(hotspotsStepShown(zones)).toBe("step_7");
    expect(hotspotsStepShown({ ...zones, exitShown: true })).toBeNull();
    expect(hotspotsStepShown({ ...zones, stepId: "s5", stepType: "line" })).toBeNull();
  });

  it("ends on another moment, the end choice or another scene; keeps on the same zones moment", () => {
    const editing = { sceneId: "rooftop", stepId: "step_7" };
    expect(endsHotspotEdit(editing, zones)).toBe(false);
    expect(endsHotspotEdit(editing, { ...zones, exitShown: true })).toBe(true);
    expect(endsHotspotEdit(editing, { ...zones, stepId: "s5", stepType: "line" })).toBe(true);
    expect(endsHotspotEdit(editing, { ...zones, stepId: "step_9" })).toBe(true);
    // A zones step with the same id in another scene is another moment.
    expect(endsHotspotEdit(editing, { ...zones, sceneId: "talk" })).toBe(true);
    // Nothing in edit: nothing to end.
    expect(endsHotspotEdit({ sceneId: "rooftop", stepId: null }, { ...zones, sceneId: "talk" })).toBe(false);
  });
});

describe("stillPlays (#hmr64dus)", () => {
  it("is on only «Как видит игрок» on a zones moment", () => {
    expect(stillPlays(true, true)).toBe(true);
    expect(stillPlays(false, true)).toBe(false);
    expect(stillPlays(true, false)).toBe(false);
  });
});
