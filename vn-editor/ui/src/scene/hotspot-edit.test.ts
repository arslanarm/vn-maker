import { describe, expect, it } from "vitest";
import { useHotspotEdit } from "./hotspot-edit";

describe("hotspot edit store", () => {
  it("selects a hotspot/tool and clears", () => {
    useHotspotEdit.getState().select("h1", "hotspots", 2);
    useHotspotEdit.getState().setTool("polygon");
    expect(useHotspotEdit.getState()).toMatchObject({ stepId: "h1", path: "hotspots", index: 2, tool: "polygon" });
    useHotspotEdit.getState().clear();
    expect(useHotspotEdit.getState()).toMatchObject({ stepId: null, index: null, tool: "select" });
  });
});
