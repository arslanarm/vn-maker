import type { Exit } from "../gen/Exit";
import type { Hotspot } from "../../../../vn-core/bindings/Hotspot";
import type { Step } from "../gen/Step";

export function exitTargets(exit: Exit): string[] {
  if (exit.type === "goto") return [exit.scene];
  if (exit.type === "choice") return exit.options.map((option) => option.target);
  if (exit.type === "branch") return [...exit.cases.map((c) => c.target), exit.default];
  return [];
}

function hotspotTargets(hotspots: Hotspot[], out: string[]) {
  for (const hotspot of hotspots) {
    const then = hotspot.then;
    if (!then) continue;
    if (typeof then !== "object" || then === null) continue;
    if ("goto" in then && typeof then.goto === "string") out.push(then.goto);
    else if ("examine" in then && then.examine && Array.isArray(then.examine.steps)) {
      for (const step of then.examine.steps) stepTargets(step, out);
    }
  }
}

export function stepTargets(step: Step, out: string[] = []): string[] {
  if (step.type === "jump") {
    if (step.to) out.push(step.to);
  }
  else if (step.type === "choice") {
    for (const option of step.options) {
      if (typeof option.then === "object" && option.then !== null && "goto" in option.then) out.push(option.then.goto);
    }
  } else if (step.type === "hotspots") {
    if (step.hotspots) hotspotTargets(step.hotspots, out);
    if (step.views) for (const view of step.views) hotspotTargets(view.hotspots ?? [], out);
  }
  return out;
}

export function sceneTargets(scene: { steps: Step[]; exit: Exit }): string[] {
  const out: string[] = [];
  for (const step of scene.steps) stepTargets(step, out);
  out.push(...exitTargets(scene.exit));
  return out;
}
