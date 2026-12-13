import { useEffect, useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { buildGraph } from "../graph/model";
import { updateScene } from "../scene/model";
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

function SceneNodeView({ data }: NodeProps<SceneNode>) {
  const severity = data.missing
    ? "missing"
    : data.errors > 0
      ? "error"
      : data.warnings > 0
        ? "warning"
        : "";
  return (
    <div className={`graph-node ${severity}`} data-testid={`scene-node-${data.sceneId}`}>
      <Handle type="target" position={Position.Top} className="graph-handle" />
      <div className="graph-node-title">{data.title}</div>
      <div className="graph-node-id">{data.sceneId}</div>
      <div className="graph-node-badges">
        {data.start && <span className="badge">start</span>}
        {data.errors > 0 && <span className="badge error">{data.errors}</span>}
        {data.warnings > 0 && <span className="badge warn">{data.warnings}</span>}
      </div>
      <Handle type="source" position={Position.Bottom} className="graph-handle" />
    </div>
  );
}

const nodeTypes = { scene: SceneNodeView };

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
  const model = useMemo(
    () => buildGraph(snapshot.project, snapshot.issues),
    [snapshot.project, snapshot.issues],
  );

  const initialNodes: SceneNode[] = useMemo(() => {
    const nodes: SceneNode[] = model.nodes.map((node) => ({
      id: node.id,
      type: "scene" as const,
      position: node.position,
      data: { ...node.data, sceneId: node.id },
    }));
    const scenes = new Set(Object.keys(snapshot.project.scenes));
    let index = 0;
    for (const target of model.missingTargets) {
      nodes.push({
        id: `missing:${target}`,
        type: "scene" as const,
        position: { x: 720 + (index % 3) * 220, y: Math.floor(index / 3) * 140 },
        data: {
          title: `⚠ missing: ${target}`,
          sceneId: target,
          start: false,
          errors: 1,
          warnings: 0,
          missing: true,
        },
      });
      index += 1;
    }
    return nodes;
  }, [model.nodes, model.missingTargets, snapshot.project.scenes]);
  const initialEdges: Edge[] = useMemo(() => {
    const scenes = new Set(Object.keys(snapshot.project.scenes));
    return model.edges.map((edge) => {
      const missing = !scenes.has(edge.target);
      return {
        id: edge.id,
        source: edge.source,
        target: missing ? `missing:${edge.target}` : edge.target,
        label: missing ? `missing: ${edge.target}` : edge.label,
        labelStyle: { fill: "#e8eefc", fontSize: 12 },
        labelBgStyle: { fill: "#1b2334", fillOpacity: 0.92 },
        markerEnd: { type: MarkerType.ArrowClosed },
        className: `graph-edge ${edge.kind}${edge.conditional ? " conditional" : ""}${
          missing ? " missing" : ""
        }`,
      };
    });
  }, [model.edges, snapshot.project.scenes]);

  const [nodes, setNodes, onNodesChange] = useNodesState<SceneNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  return (
    <div className="graph-view">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_event, node) => {
          if (node.id.startsWith("missing:")) openMissing(node.id.slice("missing:".length));
          else selectScene(node.id);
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
        fitView
        minZoom={0.2}
        maxZoom={2}
      >
        <Background gap={16} />
        <Controls />
        <MiniMap pannable zoomable />
      </ReactFlow>
    </div>
  );
}
