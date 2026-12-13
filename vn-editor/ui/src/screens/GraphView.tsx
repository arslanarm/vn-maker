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
}

type SceneNode = Node<SceneNodeData, "scene">;

function SceneNodeView({ data }: NodeProps<SceneNode>) {
  const severity = data.errors > 0 ? "error" : data.warnings > 0 ? "warning" : "";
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
  if (!snapshot) return null;
  return (
    <GraphCanvas
      snapshot={snapshot}
      selectScene={selectScene}
      mutateProject={mutateProject}
    />
  );
}

function GraphCanvas({
  snapshot,
  selectScene,
  mutateProject,
}: {
  snapshot: NonNullable<ReturnType<typeof useEditor.getState>["snapshot"]>;
  selectScene: (id: string) => void;
  mutateProject: ReturnType<typeof useEditor.getState>["mutateProject"];
}) {
  const model = useMemo(
    () => buildGraph(snapshot.project, snapshot.issues),
    [snapshot.project, snapshot.issues],
  );

  const initialNodes: SceneNode[] = useMemo(
    () =>
      model.nodes.map((node) => ({
        id: node.id,
        type: "scene" as const,
        position: node.position,
        data: { ...node.data, sceneId: node.id },
      })),
    [model.nodes],
  );
  const initialEdges: Edge[] = useMemo(() => {
    const scenes = new Set(Object.keys(snapshot.project.scenes));
    return model.edges
      .filter((edge) => scenes.has(edge.target))
      .map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        labelStyle: { fill: "#e8eefc", fontSize: 12 },
        labelBgStyle: { fill: "#1b2334", fillOpacity: 0.92 },
        markerEnd: { type: MarkerType.ArrowClosed },
        className: `graph-edge ${edge.kind}`,
      }));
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
        onNodeClick={(_event, node) => selectScene(node.id)}
        onEdgeClick={(_event, edge) => selectScene(edge.target)}
        onNodeDragStop={(_event, node) =>
          mutateProject((project) =>
            updateScene(project, node.id, (scene) => ({
              ...scene,
              graph_pos: { x: node.position.x, y: node.position.y },
            })),
          )
        }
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
