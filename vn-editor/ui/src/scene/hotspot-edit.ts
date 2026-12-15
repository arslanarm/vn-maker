import { create } from "zustand";

export type HotspotTool = "select" | "rect" | "polygon" | "sprite" | "insert";

export interface HotspotEditState {
  stepId: string | null;
  path: string;
  index: number | null;
  tool: HotspotTool;
  select: (stepId: string, path: string, index: number | null) => void;
  setTool: (tool: HotspotTool) => void;
  clear: () => void;
}

export const useHotspotEdit = create<HotspotEditState>((set) => ({
  stepId: null,
  path: "hotspots",
  index: null,
  tool: "select",
  select: (stepId, path, index) => set({ stepId, path, index }),
  setTool: (tool) => set({ tool }),
  clear: () => set({ stepId: null, index: null, tool: "select" }),
}));

/** Apply an area/target edit from the preview to a hotspots step by list path. */
export function updateHotspotInStep(
  step: any,
  path: string,
  index: number,
  patch: Record<string, unknown>,
): any {
  const copy = structuredClone(step);
  const apply = (list: any[]) =>
    list.map((item, i) => (i === index ? { ...item, ...patch } : item));
  if (path === "hotspots") {
    copy.hotspots = apply(copy.hotspots ?? []);
  } else {
    const match = /^views\[(\d+)\]\.hotspots$/.exec(path);
    if (match) {
      const vi = Number(match[1]);
      if (copy.views?.[vi]) copy.views[vi].hotspots = apply(copy.views[vi].hotspots ?? []);
    }
  }
  return copy;
}
