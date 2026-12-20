import { create } from "zustand";
import { t } from "../i18n";
import { plainWords } from "./model";

/** `free`: draw a free shape with the pointer (R8, frame 10). */
export type HotspotTool = "select" | "rect" | "free";

export interface HotspotEditState {
  stepId: string | null;
  path: string;
  index: number | null;
  tool: HotspotTool;
  /** "Show as player sees": the stage without the editor's outlines. */
  playerView: boolean;
  select: (stepId: string, path: string, index: number | null) => void;
  setTool: (tool: HotspotTool) => void;
  clear: () => void;
}

export const useHotspotEdit = create<HotspotEditState>((set) => ({
  stepId: null,
  path: "hotspots",
  index: null,
  tool: "select",
  playerView: false,
  select: (stepId, path, index) => set({ stepId, path, index }),
  setTool: (tool) => set({ tool }),
  clear: () => set({ stepId: null, index: null, tool: "select" }),
}));

/** What the stage shows: a scene, a step of it, or the choice the scene
 * ends with (which has no step and shares the last step's index). */
export interface StageSelection {
  sceneId: string;
  stepId: string | null;
  stepType: string | null;
  exitShown: boolean;
}

/** The zones moment the stage edits for `shown`, or null. The scene's end
 * choice is not its last step, even when that step is a zones moment
 * (#nxnj7eyy F3). */
export function hotspotsStepShown(shown: StageSelection): string | null {
  return !shown.exitShown && shown.stepType === "hotspots" ? shown.stepId : null;
}

/** Whether a zone edit session on step `editing` (of `editingScene`) ends
 * when the stage shows `shown`: another moment, the end choice or another
 * scene ends it; the same zones moment keeps it. */
export function endsHotspotEdit(editing: { sceneId: string; stepId: string | null }, shown: StageSelection): boolean {
  if (editing.stepId == null) return false;
  return editing.sceneId !== shown.sceneId || hotspotsStepShown(shown) !== editing.stepId;
}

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

/** The hotspots under `path` ("hotspots" or "views[N].hotspots"). */
export function hotspotList(step: any, path: string): any[] {
  if (path === "hotspots") return step?.hotspots ?? [];
  const match = /^views\[(\d+)\]\.hotspots$/.exec(path);
  return match ? step?.views?.[Number(match[1])]?.hotspots ?? [] : [];
}

function withList(step: any, path: string, list: any[]): any {
  const copy = structuredClone(step);
  if (path === "hotspots") copy.hotspots = list;
  else {
    const match = /^views\[(\d+)\]\.hotspots$/.exec(path);
    if (match && copy.views?.[Number(match[1])]) copy.views[Number(match[1])].hotspots = list;
  }
  return copy;
}

/** A hotspots step with no zone to click yet (a newly added moment). */
export function hotspotsStepIsEmpty(step: any): boolean {
  if (!step || step.type !== "hotspots") return false;
  const views: any[] = Array.isArray(step.views) ? step.views : [];
  if (views.length > 0) return views.every((view) => (view?.hotspots ?? []).length === 0);
  return (step.hotspots ?? []).length === 0;
}

/** `hotspot_1`, `hotspot_2`, …: the first id the list does not use. */
export function nextHotspotId(list: Array<{ id?: string }>): string {
  let n = 1;
  while (list.some((item) => item.id === `hotspot_${n}`)) n += 1;
  return `hotspot_${n}`;
}

/** A new hotspot over `area`, or wrapped around a character or insert. */
export function newHotspot(list: Array<{ id?: string }>, place: { area: unknown } | { target: unknown }): any {
  return {
    id: nextHotspotId(list),
    area: "area" in place ? place.area : null,
    target: "target" in place ? place.target : null,
    tooltip: null,
    cursor: "pointer",
    hover_image: null,
    condition: null,
    effects: [],
    once: false,
    required: false,
    then: "continue",
  };
}

/** The step with `hotspot` added at the end of `path`; its index. */
export function addHotspotToStep(step: any, path: string, hotspot: any): { step: any; index: number } {
  const list = hotspotList(step, path);
  return { step: withList(step, path, [...list, hotspot]), index: list.length };
}

/** The step without hotspot `index` of `path`. */
export function removeHotspotFromStep(step: any, path: string, index: number): any {
  return withList(step, path, hotspotList(step, path).filter((_: unknown, i: number) => i !== index));
}

/** What a hotspot is called on the stage and in the panel. */
/** What the author reads for a zone: «Зона N» by order, then its hint in one
 * plain line («Зона 2 · Дверь»). The id is only in the error details (§13.2). */
export function hotspotName(hotspot: { id?: string; tooltip?: string | null } | undefined, index: number): string {
  const zone = t("hotspots.zoneNumber", { number: index + 1 });
  const hint = plainWords(hotspot?.tooltip ?? "").replace(/\s+/g, " ").trim();
  return hint ? `${zone} · ${hint}` : zone;
}

/**
 * Whether the still on the stage is shown «Как видит игрок»: the zones of the
 * moment on the stage take the mouse and keys as in the game (`play` in
 * `show_state`, still_play_version 1, #hmr64dus). Off for any other moment.
 */
export function stillPlays(playerView: boolean, zonesShown: boolean): boolean {
  return playerView && zonesShown;
}
