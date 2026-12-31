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

/** One way out of a scene: where it goes and where in the scene it leaves. */
export interface WayOut {
  to: string;
  kind: "exit" | "jump" | "answer" | "zone";
  /** The step it leaves from; null at the scene's end. */
  step: Step | null;
  /** The view the zone is in, for a zones step with views. */
  view?: string;
  /** The zone's hint, when it has one. */
  zone?: string;
  /** The answer's text and its place among all answers, for a choice step or a
   * choice at the end. */
  answer?: string;
  option?: number;
}

/** Every way out of a scene, in the order the story meets them. Conditions are
 * not weighed: a way that has one may be taken. Nothing after a jump without a
 * condition ever plays, the scene's end included. Steps inside an examine
 * cannot leave the scene (`examine_nested`). */
export function waysOut(scene: { steps: Step[]; exit: Exit }): WayOut[] {
  const out: WayOut[] = [];
  const zones = (step: Step, hotspots: Hotspot[] | undefined, view?: string) => {
    for (const { then, tooltip } of hotspots ?? []) {
      if (then && typeof then === "object" && "goto" in then) {
        out.push({ to: then.goto, kind: "zone", step, ...(view ? { view } : {}), ...(tooltip ? { zone: tooltip } : {}) });
      }
    }
  };
  for (const step of scene.steps) {
    if (step.type === "jump" && step.to) {
      out.push({ to: step.to, kind: "jump", step });
      if (!step.when) return out;
    } else if (step.type === "choice") {
      for (const [index, option] of step.options.entries()) {
        if (typeof option.then === "object" && option.then !== null && "goto" in option.then) {
          out.push({ to: option.then.goto, kind: "answer", step, answer: option.label, option: index });
        }
      }
    } else if (step.type === "hotspots") {
      zones(step, step.hotspots);
      for (const view of step.views ?? []) zones(step, view.hotspots, view.id);
    }
  }
  if (scene.exit.type === "choice") {
    for (const [index, option] of scene.exit.options.entries()) {
      out.push({ to: option.target, kind: "exit", step: null, answer: option.text, option: index });
    }
  } else {
    for (const to of exitTargets(scene.exit)) out.push({ to, kind: "exit", step: null });
  }
  return out;
}
