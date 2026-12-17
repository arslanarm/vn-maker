import type { Step } from "../gen/Step";

export type Moment = {
  index: number;
  start: number;
  end: number;
  stepIds: string[];
  waits: boolean;
};

export function isWaitStep(step: Step): boolean {
  if (step.type === "line" || step.type === "choice" || step.type === "hotspots") return true;
  if (step.type === "camera" && step.wait) return true;
  return false;
}

export function groupMoments(steps: Step[]): Moment[] {
  const moments: Moment[] = [];
  let start = 0;
  const push = (end: number, waits: boolean) => {
    moments.push({
      index: moments.length,
      start,
      end,
      stepIds: steps.slice(start, end + 1).map((s) => s.id),
      waits,
    });
    start = end + 1;
  };
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (isWaitStep(step)) push(i, true);
    else if (step.type === "jump") push(i, false);
  }
  if (start < steps.length) push(steps.length - 1, false);
  return moments;
}

export function momentForStep(moments: Moment[], stepIndex: number): number {
  if (moments.length === 0 || stepIndex < 0) return -1;
  const found = moments.findIndex((m) => stepIndex >= m.start && stepIndex <= m.end);
  if (found >= 0) return found;
  return stepIndex >= moments[moments.length - 1].end ? moments.length - 1 : -1;
}

export function stepForMoment(moments: Moment[], momentIndex: number): number {
  if (moments.length === 0) return 0;
  const clamped = Math.min(Math.max(0, momentIndex), moments.length - 1);
  return moments[clamped].end;
}

export function momentPreviewStep(moments: Moment[], momentIndex: number): number {
  return stepForMoment(moments, momentIndex);
}

export type MomentChip = { kind: string; label: string };

export function momentChips(moment: Moment, steps: Step[], translate: (key: any, vars?: Record<string, string | number>) => string): MomentChip[] {
  const chips: MomentChip[] = [];
  for (const step of steps.slice(moment.start, moment.end + 1)) {
    if (step.type === "background") chips.push({ kind: "background", label: translate("step.background") });
    else if (step.type === "show") chips.push({ kind: "show", label: `+ ${step.character || "?"}` });
    else if (step.type === "hide") chips.push({ kind: "hide", label: `− ${step.character || "?"}` });
    else if (step.type === "music") chips.push({ kind: "music", label: translate("step.music") });
    else if (step.type === "sound") chips.push({ kind: "sound", label: translate("step.sound") });
    else if (step.type === "choice") chips.push({ kind: "choice", label: translate("step.choice") });
    else if (step.type === "jump") chips.push({ kind: "jump", label: translate("step.jump") });
    else if (step.type === "camera") chips.push({ kind: "camera", label: translate("step.camera") });
    else if (step.type === "insert_show" || step.type === "insert_hide") chips.push({ kind: "insert", label: translate("step.insert_show") });
    else if (step.type === "set") chips.push({ kind: "set", label: translate("step.set") });
    else if (step.type === "scene_effect") chips.push({ kind: "effect", label: translate("step.scene_effect") });
    else if (step.type === "camera_shake") chips.push({ kind: "effect", label: translate("step.camera_shake") });
    else if (step.type === "hotspots") chips.push({ kind: "hotspots", label: translate("step.hotspots") });
  }
  return chips;
}

export function momentThumbnail(moment: Moment, steps: Step[]) {
  let background: string | null = null;
  for (const step of steps.slice(moment.start, moment.end + 1)) {
    if (step.type === "background") background = step.asset;
  }
  const wait = steps[moment.end];
  return {
    background,
    waiting: wait?.type ?? null,
    src: null as string | null,
    key: moment.stepIds.join("|"),
  };
}

export function momentMusicLane(steps: Step[], sceneId: string) {
  let asset: string | null = null;
  let from = -1;
  const lanes: { asset: string; from: number; to: number }[] = [];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (step.type !== "music") continue;
    if (from < 0) from = i;
    if (asset && step.asset !== asset) {
      lanes.push({ asset, from, to: i - 1 });
      from = i;
    }
    asset = step.asset;
    if (!step.asset) {
      lanes.push({ asset: asset ?? "", from, to: i });
      from = -1;
      asset = null;
    }
  }
  if (from >= 0 && asset) lanes.push({ asset, from, to: steps.length - 1 });
  return lanes.map((lane) => ({
    ...lane,
    label: lane.asset.split("/").pop() ?? lane.asset,
    key: `${sceneId}:${lane.asset}:${lane.from}`,
  }));
}

export function nextSceneTargets(scene: { steps: Step[]; exit: import("../gen/Scene").Scene["exit"] }): string[] {
  const targets: string[] = [];
  const add = (id: string | null | undefined) => { if (id) targets.push(id); };
  for (let i = scene.steps.length - 1; i >= 0; i -= 1) {
    const step = scene.steps[i];
    if (step.type === "jump") { add(step.to); if (!step.when) break; }
    if (step.type === "line" || step.type === "choice" || step.type === "hotspots") break;
  }
  if (scene.exit.type === "goto") add(scene.exit.scene);
  else if (scene.exit.type === "choice") for (const option of scene.exit.options) add(option.target);
  else if (scene.exit.type === "branch") {
    for (const c of scene.exit.cases) add(c.target);
    add(scene.exit.default);
  }
  return [...new Set(targets)];
}
