import dagre from "@dagrejs/dagre";

export interface GraphPosition {
  x: number;
  y: number;
}

export interface LayoutEdge {
  id: string;
  source: string;
  target: string;
}

/// Node box used by both dagre and the canvas; keep them in sync in CSS
/// (`.graph-node` is sized from these numbers).
export const SCENE_NODE_SIZE = { width: 220, height: 180 } as const;

/// Room between two cards for the name of the arrow (`.graph-edge-label`).
const COLUMN_GAP = 210;

/// A scene at the format default `(0, 0)` has never been placed by hand: it is
/// laid out automatically. Any other position is the artist's choice.
export function isUnplaced(position: GraphPosition): boolean {
  return position.x === 0 && position.y === 0;
}

/// Deterministic left-to-right layout: starts on the left, ends on the right.
export function storyOrderedIds(
  nodeIds: readonly string[],
  edges: readonly LayoutEdge[],
  startId?: string | null,
): string[] {
  const sorted = [...nodeIds].sort((a, b) => a.localeCompare(b));
  if (!startId || !nodeIds.includes(startId)) return sorted;
  const outgoing = new Map<string, string[]>();
  for (const edge of [...edges].sort((a, b) => a.id.localeCompare(b.id))) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }
  const ordered: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id) || !nodeIds.includes(id)) return;
    seen.add(id);
    ordered.push(id);
    for (const target of outgoing.get(id) ?? []) visit(target);
  };
  visit(startId);
  for (const id of sorted) visit(id);
  return ordered;
}

export function layoutPositions(
  nodeIds: readonly string[],
  edges: readonly LayoutEdge[],
  startId?: string | null,
): Record<string, GraphPosition> {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({
    rankdir: "LR",
    ranksep: COLUMN_GAP,
    nodesep: 56,
    marginx: 24,
    marginy: 24,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const id of storyOrderedIds(nodeIds, edges, startId)) {
    graph.setNode(id, { ...SCENE_NODE_SIZE });
  }
  for (const edge of [...edges].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!nodeIds.includes(edge.source) || !nodeIds.includes(edge.target)) continue;
    graph.setEdge(edge.source, edge.target, {}, edge.id);
  }

  dagre.layout(graph);

  const ordered = storyOrderedIds(nodeIds, edges, startId);
  const positions: Record<string, GraphPosition> = {};
  if (ordered.length > 6) {
    // Long story chains wrap into readable rows instead of one tiny strip.
    const columns = 5;
    const gapX = COLUMN_GAP;
    const gapY = 72;
    ordered.forEach((id, index) => {
      const row = Math.floor(index / columns);
      const col = index % columns;
      positions[id] = {
        x: col * (SCENE_NODE_SIZE.width + gapX),
        y: row * (SCENE_NODE_SIZE.height + gapY),
      };
    });
    return positions;
  }
  for (const id of nodeIds) {
    const node = graph.node(id) as { x: number; y: number } | undefined;
    if (!node) continue;
    positions[id] = {
      x: Math.round(node.x - SCENE_NODE_SIZE.width / 2),
      y: Math.round(node.y - SCENE_NODE_SIZE.height / 2),
    };
  }
  return positions;
}

/// Final positions: hand-placed nodes stay where they are, everything else
/// comes from the LR layout. Used on open and by the "Arrange" button.
export function arrangeNodes(
  nodes: readonly { id: string; position: GraphPosition; manual: boolean }[],
  edges: readonly LayoutEdge[],
  startId?: string | null,
): Record<string, GraphPosition> {
  const computed = layoutPositions(
    nodes.map((node) => node.id),
    edges,
    startId,
  );
  const result: Record<string, GraphPosition> = {};
  for (const node of nodes) {
    result[node.id] = node.manual ? node.position : (computed[node.id] ?? node.position);
  }
  return result;
}

/// An edge that points against the LR flow (or a self-loop). Drawn with a
/// distinct dashed style so it does not read as a forward arrow.
export function isBackEdge(
  source: GraphPosition,
  target: GraphPosition,
): boolean {
  if (source.x === target.x && source.y === target.y) return true;
  return target.x < source.x - 1;
}
