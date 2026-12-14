import type { Issue } from "../gen/Issue";
import type { Project } from "../gen/Project";
import { caseLabel, choiceLabel, formatCondition } from "./condition";

export interface GraphNode {
  id: string;
  position: { x: number; y: number };
  data: { title: string; start: boolean; errors: number; warnings: number };
}

export type GraphEdgeKind = "goto" | "choice" | "case" | "default" | "jump";

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  kind: GraphEdgeKind;
  /// True when the edge is guarded by a condition (choice option condition or
  /// any branch case).
  conditional: boolean;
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
      if (step.type === "jump") {
        const condition = formatCondition(step.when);
        edges.push({
          id: `${scene.id}:jump:${step.id || index}`,
          source: scene.id,
          target: step.to,
          label: condition || "jump",
          kind: "jump",
          conditional: condition !== "",
        });
      }
      if (step.type === "choice") {
        step.options.forEach((option, optionIndex) => {
          if (typeof option.then !== "object" || !("goto" in option.then)) return;
          const condition = formatCondition(option.condition);
          edges.push({
            id: `${scene.id}:stepchoice:${step.id || index}:${optionIndex}`,
            source: scene.id,
            target: option.then.goto,
            label: choiceLabel(option.label, option.condition),
            kind: "choice",
            conditional: condition !== "",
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
      });
    } else if (exit.type === "choice") {
      exit.options.forEach((option, index) => {
        edges.push({
          id: `${scene.id}:choice:${index}`,
          source: scene.id,
          target: option.target,
          label: choiceLabel(option.text || `Option ${index + 1}`, option.condition),
          kind: "choice",
          conditional: formatCondition(option.condition) !== "",
        });
      });
    } else if (exit.type === "branch") {
      exit.cases.forEach((branchCase, index) => {
        edges.push({
          id: `${scene.id}:cases:${index}`,
          source: scene.id,
          target: branchCase.target,
          label: caseLabel(index, branchCase.condition),
          kind: "case",
          conditional: formatCondition(branchCase.condition) !== "",
        });
      });
      edges.push({
        id: `${scene.id}:default`,
        source: scene.id,
        target: exit.default,
        label: "default",
        kind: "default",
        conditional: false,
      });
    }
  }

  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const missingTargets = [...new Set(edges.map((edge) => edge.target))]
    .filter((target) => !sceneIds.has(target))
    .sort();

  return { nodes, edges, missingTargets };
}
