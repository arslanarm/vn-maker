import type { Issue } from "../gen/Issue";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";

type HotspotData = NonNullable<Extract<Step, { type: "hotspots" }>["hotspots"]>[number];
import { t } from "../i18n";
import { caseLabel, choiceLabel, formatCondition } from "./condition";

export interface GraphNode {
  id: string;
  position: { x: number; y: number };
  data: { title: string; start: boolean; errors: number; warnings: number };
}

export type GraphEdgeKind = "goto" | "choice" | "case" | "default" | "jump" | "hotspot";

export interface EdgeTransitionInfo {
  explicit: unknown;
  sourceExit: unknown;
  targetEnter: unknown;
  override: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  kind: GraphEdgeKind;
  /// True when the edge is guarded by a condition (choice option condition or
  /// any branch case).
  conditional: boolean;
  transition?: EdgeTransitionInfo;
}

function edgeTransition(
  project: Project,
  scene: Scene,
  target: string,
  explicit: unknown,
): EdgeTransitionInfo | undefined {
  const sourceExit = scene.exit_transition ?? null;
  const targetEnter = project.scenes[target]?.enter_transition ?? null;
  if (explicit == null && sourceExit == null && targetEnter == null) return undefined;
  return { explicit: explicit ?? null, sourceExit, targetEnter, override: explicit != null };
}

export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /// Targets referenced by an exit but not present in the project (shown as
  /// ghost nodes; not saved).
  missingTargets: string[];
}

/// Build the branching graph from the project snapshot and validation issues.
/// Edge ids are deterministic: `<scene>:goto`, `<scene>:choice:<i>`,
/// `<scene>:cases:<i>`, `<scene>:default`.
export function buildGraph(project: Project, issues: Issue[]): GraphModel {
  const scenes = Object.values(project.scenes).sort((a, b) => a.id.localeCompare(b.id));
  const nodes = scenes.map((scene) => {
    const sceneIssues = issues.filter((issue) => issue.scene === scene.id);
    return {
      id: scene.id,
      position: { x: scene.graph_pos.x, y: scene.graph_pos.y },
      data: {
        title: scene.title,
        start: scene.id === project.meta.start_scene,
        errors: sceneIssues.filter((issue) => issue.severity === "error").length,
        warnings: sceneIssues.filter((issue) => issue.severity === "warning").length,
      },
    };
  });

  const edges: GraphEdge[] = [];
  for (const scene of scenes) {
    scene.steps.forEach((step, index) => {
      if (step.type === "jump" && step.to) {
        const condition = formatCondition(step.when, project);
        edges.push({
          id: `${scene.id}:jump:${step.id || index}`,
          source: scene.id,
          target: step.to,
          label: condition || t("graph.jump"),
          kind: "jump",
          conditional: condition !== "",
          ...((meta) => (meta ? { transition: meta } : {}))(edgeTransition(project, scene, step.to, step.transition)),
        });
      }
      if (step.type === "hotspots") {
        const groups: { view?: string; prefix: string; hotspots: HotspotData[] }[] = step.views?.length
          ? step.views.map((view, vi) => ({ view: view.id, prefix: `v${vi}`, hotspots: view.hotspots }))
          : [{ prefix: "flat", hotspots: step.hotspots ?? [] }];
        for (const group of groups) {
          group.hotspots.forEach((hotspot, hotspotIndex) => {
            if (!hotspot.then || typeof hotspot.then !== "object" || !("goto" in hotspot.then)) return;
            const target = hotspot.then.goto;
            const condition = formatCondition(hotspot.condition ?? null, project);
            edges.push({
              id: `${scene.id}:hotspot:${step.id || index}:${group.prefix}:${hotspot.id || hotspotIndex}`,
              source: scene.id,
              target,
              label: hotspot.tooltip || t("hotspots.zoneNumber", { number: hotspotIndex + 1 }),
              kind: "hotspot",
              conditional: condition !== "",
              transition: edgeTransition(project, scene, target, null),
            });
          });
        }
      }
      if (step.type === "choice") {
        step.options.forEach((option, optionIndex) => {
          if (typeof option.then !== "object" || !("goto" in option.then)) return;
          const condition = formatCondition(option.condition, project);
          edges.push({
            id: `${scene.id}:stepchoice:${step.id || index}:${optionIndex}`,
            source: scene.id,
            target: option.then.goto,
            label: choiceLabel(option.label || t("stage.answer", { n: optionIndex + 1 }), option.condition, project),
            kind: "choice",
            conditional: condition !== "",
          ...((meta) => (meta ? { transition: meta } : {}))(edgeTransition(project, scene, option.then.goto, option.transition)),
          });
        });
      }
    });
    const exit = scene.exit;
    if (exit.type === "goto") {
      edges.push({
        id: `${scene.id}:goto`,
        source: scene.id,
        target: exit.scene,
        kind: "goto",
        conditional: false,
          ...((meta) => (meta ? { transition: meta } : {}))(edgeTransition(project, scene, exit.scene, null)),
      });
    } else if (exit.type === "choice") {
      exit.options.forEach((option, index) => {
        edges.push({
          id: `${scene.id}:choice:${index}`,
          source: scene.id,
          target: option.target,
          label: choiceLabel(option.text || t("stage.answer", { n: index + 1 }), option.condition, project),
          kind: "choice",
          conditional: formatCondition(option.condition, project) !== "",
          ...((meta) => (meta ? { transition: meta } : {}))(edgeTransition(project, scene, option.target, option.transition)),
        });
      });
    } else if (exit.type === "branch") {
      exit.cases.forEach((branchCase, index) => {
        edges.push({
          id: `${scene.id}:cases:${index}`,
          source: scene.id,
          target: branchCase.target,
          label: caseLabel(index, branchCase.condition, project),
          kind: "case",
          conditional: formatCondition(branchCase.condition, project) !== "",
          ...((meta) => (meta ? { transition: meta } : {}))(edgeTransition(project, scene, branchCase.target, null)),
        });
      });
      edges.push({
        id: `${scene.id}:default`,
        source: scene.id,
        target: exit.default,
        label: t("graph.otherwise"),
        kind: "default",
        conditional: false,
          ...((meta) => (meta ? { transition: meta } : {}))(edgeTransition(project, scene, exit.default, null)),
      });
    }
  }

  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const missingTargets = [...new Set(edges.map((edge) => edge.target))]
    .filter((target) => !sceneIds.has(target))
    .sort();

  return { nodes, edges, missingTargets };
}
