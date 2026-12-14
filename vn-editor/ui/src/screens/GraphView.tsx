import { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  getBezierPath,
  useEdgesState,
  useNodesState,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { buildGraph } from "../graph/model";
import { truncateLabel } from "../graph/condition";
import { arrangeNodes, isBackEdge, isUnplaced, layoutPositions } from "../graph/layout";
import { updateScene } from "../scene/model";
import { t } from "../i18n";
import {
  resolveTransition,
  transitionThemePatch,
  TRANSITION_KIND_LABEL_KEYS,
  type ResolvedTransition,
} from "../scene/transitions";
import { useEditor } from "../store";

interface SceneNodeData extends Record<string, unknown> {
  title: string;
  sceneId: string;
  start: boolean;
  errors: number;
  warnings: number;
  missing?: boolean;
}

type SceneNode = Node<SceneNodeData, "scene">;

function SceneNodeView({ data, selected }: NodeProps<SceneNode>) {
  const severity = data.missing
    ? "missing"
    : data.errors > 0
      ? "error"
      : data.warnings > 0
        ? "warning"
        : "";
  return (
    <div
      className={`graph-node ${severity}${selected ? " selected" : ""}`}
      data-testid={`scene-node-${data.sceneId}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="graph-handle"
      />
      <div className="graph-node-title">{data.title}</div>
      <div className="graph-node-id">{data.sceneId}</div>
      <div className="graph-node-badges">
        {data.start && <span className="badge">{t("shell.start")}</span>}
        {data.errors > 0 && <span className="badge error">{data.errors}</span>}
        {data.warnings > 0 && <span className="badge warn">{data.warnings}</span>}
      </div>
      {selected && !data.missing && (
        <button
          className="graph-open-scene nodrag"
          onClick={(event) => {
            event.stopPropagation();
            useEditor.getState().openSceneInEditor(data.sceneId);
          }}
        >
          {t("graph.openScene")}
        </button>
      )}
      <Handle
        type="source"
        position={Position.Right}
        className="graph-handle"
      />
    </div>
  );
}

interface SceneEdgeData extends Record<string, unknown> {
  full: string;
  kind: string;
  conditional: boolean;
  missing: boolean;
  back: boolean;
  transitionLabel?: string;
  transitionTitle?: string;
  transitionOverride?: boolean;
  transitionSkippable?: boolean;
}

type SceneEdge = Edge<SceneEdgeData, "scene">;

function SceneEdgeView({
  id,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<SceneEdge>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} />
      <EdgeLabelRenderer>
        <div
          className={`graph-edge-label nodrag nopan ${data?.kind ?? ""}${
            data?.conditional ? " conditional" : ""
          }${data?.missing ? " missing" : ""}${data?.back ? " back" : ""}`}
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
          title={data?.full}
          data-testid={`edge-label-${id}`}
          onClick={(event) => {
            event.stopPropagation();
            if (!target.startsWith("missing:")) {
              useEditor.getState().selectScene(target);
            }
          }}
        >
          {truncateLabel(data?.full ?? "", 42)}
          {data?.transitionLabel && (
            <span
              className={`graph-transition-badge${data.transitionOverride ? " override" : ""}${
                data.transitionSkippable === false ? " locked" : ""
              }`}
              data-testid={`edge-transition-${id}`}
              title={data.transitionTitle}
            >
              {data.transitionLabel}
              {data.transitionSkippable === false && <span className="transition-lock" aria-label={t("graph.transitionLocked")}>🔒</span>}
            </span>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { scene: SceneNodeView };
const edgeTypes = { scene: SceneEdgeView };

export function GraphView() {
  const snapshot = useEditor((state) => state.snapshot);
  const selectScene = useEditor((state) => state.selectScene);
  const mutateProject = useEditor((state) => state.mutateProject);
  const focusIssue = useEditor((state) => state.focusIssue);
  const setTab = useEditor((state) => state.setTab);
  if (!snapshot) return null;

  const openMissing = (target: string) => {
    const issue = snapshot.issues.find(
      (item) => item.message.includes(target) || item.field.includes(target),
    );
    if (issue) focusIssue(issue);
    else setTab("problems");
  };

  return (
    <GraphCanvas
      snapshot={snapshot}
      selectScene={selectScene}
      mutateProject={mutateProject}
      openMissing={openMissing}
    />
  );
}

function GraphCanvas({
  snapshot,
  selectScene,
  mutateProject,
  openMissing,
}: {
  snapshot: NonNullable<ReturnType<typeof useEditor.getState>["snapshot"]>;
  selectScene: (id: string) => void;
  mutateProject: ReturnType<typeof useEditor.getState>["mutateProject"];
  openMissing: (target: string) => void;
}) {
  const sceneId = useEditor((state) => state.sceneId);
  const graphFocus = useEditor((state) => state.graphFocus);
  const flow = useRef<ReactFlowInstance<SceneNode, Edge> | null>(null);
  const [fitAll, setFitAll] = useState(0);

  const model = useMemo(
    () => buildGraph(snapshot.project, snapshot.issues),
    [snapshot.project, snapshot.issues],
  );
  const [edgeTransitions, setEdgeTransitions] = useState<Record<string, ResolvedTransition>>({});
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const themeDefault = await transitionThemePatch(snapshot.theme, "scene");
        const next: Record<string, ResolvedTransition> = {};
        for (const edge of model.edges) {
          const meta = edge.transition ?? { explicit: null, sourceExit: null, targetEnter: null, override: false };
          next[edge.id] = await resolveTransition(
            [meta.explicit, meta.sourceExit, meta.targetEnter] as never[],
            themeDefault,
          );
        }
        if (!cancelled) setEdgeTransitions(next);
      } catch {
        if (!cancelled) setEdgeTransitions({});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [model.edges, snapshot.theme]);

  const layout = useMemo(() => {
    const sceneNodes = model.nodes.map((node) => ({
      id: node.id,
      position: node.position,
      manual: !isUnplaced(node.position),
    }));
    const missingNodes = model.missingTargets.map((target) => ({
      id: `missing:${target}`,
      position: { x: 0, y: 0 },
      manual: false,
    }));
    const edges = model.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: model.missingTargets.includes(edge.target)
        ? `missing:${edge.target}`
        : edge.target,
    }));
    const positions = arrangeNodes([...sceneNodes, ...missingNodes], edges);
    const back = new Set<string>();
    for (const edge of edges) {
      const source = positions[edge.source];
      const target = positions[edge.target];
      if (source && target && isBackEdge(source, target)) back.add(edge.id);
    }
    return { positions, back, edges };
  }, [model]);

  const initialNodes: SceneNode[] = useMemo(() => {
    const nodes: SceneNode[] = model.nodes.map((node) => ({
      id: node.id,
      type: "scene" as const,
      position: layout.positions[node.id] ?? node.position,
      selected: node.id === sceneId,
      data: { ...node.data, sceneId: node.id },
    }));
    model.missingTargets.forEach((target) => {
      const id = `missing:${target}`;
      nodes.push({
        id,
        type: "scene" as const,
        position: layout.positions[id] ?? { x: 720, y: 0 },
        selected: false,
        data: {
          title: t("graph.missing", { target }),
          sceneId: target,
          start: false,
          errors: 1,
          warnings: 0,
          missing: true,
        },
      });
    });
    return nodes;
  }, [model.nodes, model.missingTargets, layout, sceneId]);

  const initialEdges: Edge[] = useMemo(() => {
    return model.edges.map((edge) => {
      const missing = model.missingTargets.includes(edge.target);
      const full = missing ? t("graph.missing", { target: edge.target }) : (edge.label ?? "");
      const className = `graph-edge ${edge.kind}${edge.conditional ? " conditional" : ""}${
        missing ? " missing" : ""
      }${layout.back.has(edge.id) ? " back" : ""}`;
      return {
        id: edge.id,
        type: "scene",
        source: edge.source,
        target: missing ? `missing:${edge.target}` : edge.target,
        data: {
          full,
          kind: edge.kind,
          conditional: edge.conditional,
          missing,
          back: layout.back.has(edge.id),
          ...(edgeTransitions[edge.id]
            ? {
                transitionLabel: (() => {
                  const resolved = edgeTransitions[edge.id];
                  if (resolved.kind === "none") return "";
                  const kindLabel = t((TRANSITION_KIND_LABEL_KEYS[resolved.kind] ?? "scene.transitionNone") as Parameters<typeof t>[0]);
                  return `${kindLabel} · ${Math.round(resolved.duration_ms)} ms`;
                })(),
                transitionTitle: (() => {
                  const resolved = edgeTransitions[edge.id];
                  const kindLabel = t((TRANSITION_KIND_LABEL_KEYS[resolved.kind] ?? "scene.transitionNone") as Parameters<typeof t>[0]);
                  const directionPart = resolved.direction && ["slide", "push", "wipe", "zoom"].includes(resolved.kind)
                    ? ` · ${t(`transition.direction.${resolved.direction}` as Parameters<typeof t>[0])}`
                    : "";
                  return `${kindLabel} · ${Math.round(resolved.duration_ms)} ms${directionPart} · ${t(resolved.skippable ? "scene.transitionSkippable" : "graph.transitionLocked")}${(edge.transition?.override ?? false) ? ` · ${t("graph.transitionOverride")}` : ""}`;
                })(),
                transitionOverride: edge.transition?.override ?? false,
                transitionSkippable: edgeTransitions[edge.id].skippable,
              }
            : {}),
        },
        markerEnd: { type: MarkerType.ArrowClosed },
        className,
      };
    });
  }, [model.edges, model.missingTargets, layout.back, edgeTransitions]);

  const [nodes, setNodes, onNodesChange] = useNodesState<SceneNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => ({ ...node, selected: node.id === sceneId })),
    );
  }, [sceneId, setNodes]);

  useEffect(() => {
    if (!graphFocus) return;
    const frame = requestAnimationFrame(() => {
      void flow.current?.fitView({
        nodes: [{ id: graphFocus.sceneId }],
        padding: 1.4,
        duration: 300,
        maxZoom: 1.2,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [graphFocus]);

  useEffect(() => {
    if (!fitAll) return;
    // One-shot: fit after Arrange, then go back to 0 so selection/drag changes
    // never reset the user's zoom and pan.
    const frame = requestAnimationFrame(() => {
      void flow.current?.fitView({ padding: 0.2, duration: 300 });
      setFitAll(0);
    });
    return () => cancelAnimationFrame(frame);
  }, [fitAll]);

  const arrange = () => {
    const ids = model.nodes.map((node) => node.id);
    const computed = layoutPositions(ids, layout.edges);
    mutateProject((project) =>
      ids.reduce(
        (next, id) =>
          updateScene(next, id, (scene) => ({
            ...scene,
            graph_pos: computed[id] ?? scene.graph_pos,
          })),
        project,
      ),
    );
    setFitAll((value) => value + 1);
  };

  return (
    <div className="graph-shell">
      <div className="graph-toolbar">
        <button className="small" onClick={arrange}>
          {t("graph.arrange")}
        </button>
        <span className="muted">
          {t("graph.hint")}
        </span>
      </div>
      <div className="graph-view">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={(instance) => {
            flow.current = instance;
          }}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_event, node) => {
            if (node.id.startsWith("missing:")) openMissing(node.id.slice("missing:".length));
            else selectScene(node.id);
          }}
          onNodeDoubleClick={(_event, node) => {
            if (node.id.startsWith("missing:")) openMissing(node.id.slice("missing:".length));
            else useEditor.getState().openSceneInEditor(node.id);
          }}
          onEdgeClick={(_event, edge) => {
            if (!edge.target.startsWith("missing:")) selectScene(edge.target);
          }}
          onNodeDragStop={(_event, _node, dragged) => {
            const moved = dragged.filter((item) => !item.id.startsWith("missing:"));
            if (moved.length === 0) return;
            mutateProject((project) =>
              moved.reduce(
                (next, item) =>
                  updateScene(next, item.id, (scene) => ({
                    ...scene,
                    graph_pos: { x: item.position.x, y: item.position.y },
                  })),
                project,
              ),
            );
          }}
          elevateNodesOnSelect={false}
          fitView
          minZoom={0.2}
          maxZoom={2}
        >
          <Background gap={16} />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
      </div>
    </div>
  );
}
