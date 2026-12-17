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
