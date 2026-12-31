// Which scene change the "Scene starts" / "Scene ends" chips scrub on the
// stage (`scene_transition_scrub_version`). Pure: the player builds both
// moments settled and resolves the transition as in play.
//
// - "Scene ends" on S: S's last moment → the first scene S's exit leads to,
//   at its first moment (through the first answer that leads there).
// - "Scene starts" on S: the way in its stills open after (`leadInWay`), at
//   the moment it leaves its scene → S's first moment. Nothing leads to S (the
//   start scene): from the theme's transition colour.

import type { Exit } from "../gen/Exit";
import type { Step } from "../gen/Step";
import { firstMomentStep, groupSceneMoments, stepForMoment } from "../scene/moments";
import { inboundScenes, leadInChain, leadInWay, LEAD_IN_MIDDLES, sceneInChain } from "../scene/leadIn";
import { exitTargets } from "../scene/targets";

export interface SceneSide {
  scene: string;
  /** The step of the moment shown ("" when the scene has no steps). */
  step: string;
}

export interface SceneChangeScrub {
  /** null: from the theme's transition colour. */
  from: SceneSide | null;
  to: SceneSide;
  /** The answer that leads to `to`: of `from`'s ending, or of its choice step
   * when it `leaves` there. */
  option?: number;
  /** `from.step` is a jump, a choice or zones the story leaves from, not the
   * scene's last moment. */
  leaves?: true;
}

type SceneLike = { id: string; steps: Step[]; exit: Exit; enter_transition?: unknown; exit_transition?: unknown };
type ProjectLike = { meta: { start_scene: string }; scenes: Record<string, SceneLike> };

/** The step whose still is the scene's first or last moment, as its card shows it. */
function momentStep(scene: SceneLike, last: boolean): string {
  if (scene.steps.length === 0) return "";
  if (!last) return scene.steps[firstMomentStep(scene)]?.id ?? "";
  const moments = groupSceneMoments(scene.steps, scene.exit);
  return scene.steps[stepForMoment(moments, moments.length - 1)]?.id ?? "";
}

function optionTo(exit: Exit, target: string): number | undefined {
  if (exit.type !== "choice") return undefined;
  const index = exit.options.findIndex((option) => option.target === target);
  return index >= 0 ? index : undefined;
}

/** Scenes `sceneId`'s ending leads to, first route first, each once. */
function outbound(project: ProjectLike, sceneId: string): string[] {
  return [...new Set(exitTargets(project.scenes[sceneId].exit))].filter((id) => project.scenes[id]);
}

export function sceneChangeScrub(project: ProjectLike, sceneId: string, kind: "sceneIn" | "sceneOut", version = LEAD_IN_MIDDLES): SceneChangeScrub | null {
  const scene = project.scenes[sceneId];
  if (!scene) return null;
  if (kind === "sceneOut") {
    const target = outbound(project, sceneId)[0];
    if (!target) return null;
    return {
      from: { scene: sceneId, step: momentStep(scene, true) },
      to: { scene: target, step: momentStep(project.scenes[target], false) },
      option: optionTo(scene.exit, target),
    };
  }
  const to = { scene: sceneId, step: momentStep(scene, false) };
  const way = leadInWay(project, sceneId, version);
  if (!way) return { from: null, to };
  if (way.step) return { from: { scene: way.from, step: way.step.id }, to, option: way.kind === "answer" ? way.option : undefined, leaves: true };
  return { from: { scene: way.from, step: momentStep(project.scenes[way.from], true) }, to, option: way.option };
}

/** The ways into the change's second scene, oldest first, as the player takes
 * them: the first scene then stands on what was carried into it and is left
 * where the way leaves it. Only for a version 2 player. */
export function sceneChangeLeadIn(project: ProjectLike, sceneId: string, kind: "sceneIn" | "sceneOut", version: number): string[] {
  if (version < LEAD_IN_MIDDLES) return [];
  return kind === "sceneIn" ? sceneInChain(project, sceneId, version) : [...leadInChain(project, sceneId, version), sceneId];
}

/** The transition the way itself sets: a jump's, or its answer's. */
function routeTransition(project: ProjectLike, change: SceneChangeScrub): unknown {
  const from = change.from ? project.scenes[change.from.scene] : undefined;
  if (!from) return undefined;
  if (change.leaves) {
    const step = from.steps.find((item) => item.id === change.from?.step);
    if (step?.type === "jump") return step.transition;
    return step?.type === "choice" ? step.options[change.option ?? -1]?.transition : undefined;
  }
  return from.exit.type === "choice" ? from.exit.options[change.option ?? -1]?.transition : undefined;
}

/** Which setting the scene change plays, as in play (spec/transitions §4):
 * the jump's or answer's own transition > the source scene's end > the target scene's
 * start > the theme. */
export type SceneChangeWinner = "route" | "exit" | "enter" | "theme";

export function sceneChangeWinner(project: ProjectLike, change: SceneChangeScrub): SceneChangeWinner {
  const from = change.from ? project.scenes[change.from.scene] : undefined;
  if (routeTransition(project, change)) return "route";
  if (from?.exit_transition) return "exit";
  if (project.scenes[change.to.scene]?.enter_transition) return "enter";
  return "theme";
}

/** Whether the scene change resolves to a real effect (not `none`/no object),
 * so a 0 ms bar says to set a time rather than to pick an effect. */
export function sceneChangeHasEffect(
  project: ProjectLike,
  change: SceneChangeScrub,
  themeScene?: unknown,
): boolean {
  const winner = sceneChangeWinner(project, change);
  const from = change.from ? project.scenes[change.from.scene] : undefined;
  let transition: unknown;
  if (winner === "route") {
    transition = routeTransition(project, change);
  } else if (winner === "exit") {
    transition = from?.exit_transition;
  } else if (winner === "enter") {
    transition = project.scenes[change.to.scene]?.enter_transition;
  } else {
    transition = themeScene;
  }
  const kind = transition && typeof transition === "object" ? (transition as { kind?: unknown }).kind : undefined;
  return typeof kind === "string" && kind !== "none";
}

/** The panel's lines for a scene chip: which scenes the bar blends ("Shown:
 * …"), and, when a setting that comes first plays instead of this chip's, what
 * that is and where to open it. Scene ids; the panel shows their titles. */
export interface SceneChangeLines {
  shown:
    | { key: "from" | "to"; scene: string }
    | { key: "fromMany" | "toMany"; scene: string; count: number }
    | { key: "start" | "noInbound" };
  /** `exit`: that scene's "Scene ends" plays; `route`: the way out of it has its
   * own, set at its ending or at `step`. */
  override: { kind: "exit" | "route"; scene: string; step?: string } | null;
}

export function sceneChangeLines(project: ProjectLike, sceneId: string, kind: "sceneIn" | "sceneOut", version = LEAD_IN_MIDDLES): SceneChangeLines | null {
  const change = sceneChangeScrub(project, sceneId, kind, version);
  if (!change) return null;
  const others = kind === "sceneIn" ? inboundScenes(project, sceneId, version) : outbound(project, sceneId);
  const scene = kind === "sceneIn" ? change.from?.scene : change.to.scene;
  const shown: SceneChangeLines["shown"] = !scene
    ? { key: project.meta.start_scene === sceneId ? "start" : "noInbound" }
    : others.length > 1
      ? { key: kind === "sceneIn" ? "fromMany" : "toMany", scene, count: others.length }
      : { key: kind === "sceneIn" ? "from" : "to", scene };
  // This chip's own setting is the target's start ("Scene starts") or the
  // source's end ("Scene ends"); only what comes before it can win over it.
  const winner = sceneChangeWinner(project, change);
  const beats = kind === "sceneIn" ? winner === "route" || winner === "exit" : winner === "route";
  const override = beats && change.from 
    ? { kind: winner as "exit" | "route", scene: change.from.scene, ...(winner === "route" && change.leaves ? { step: change.from.step } : {}) }
    : null;
  return { shown, override };
}
