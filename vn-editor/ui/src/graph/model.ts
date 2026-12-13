import type { Issue } from "../gen/Issue";
import type { Project } from "../gen/Project";

export interface GraphNode {
  id: string;
  position: { x: number; y: number };
  data: { title: string; start: boolean; errors: number; warnings: number };
}

export type GraphEdgeKind = "goto" | "choice" | "case" | "default";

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
          label: option.text || `Option ${index + 1}`,
          kind: "choice",
          conditional: Boolean(option.condition),
        });
      });
    } else if (exit.type === "branch") {
      exit.cases.forEach((branchCase, index) => {
        edges.push({
          id: `${scene.id}:cases:${index}`,
          source: scene.id,
          target: branchCase.target,
          label: `case ${index + 1}`,
          kind: "case",
          conditional: true,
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

  return { nodes, edges };
}
