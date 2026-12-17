import { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BaseEdge,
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
import { arrangeNodes, isBackEdge, isUnplaced, layoutPositions } from "../graph/layout";
import { connectScenes, stepKindKey, updateScene } from "../scene/model";
import { groupSceneMoments } from "../scene/moments";
import { variableLabel } from "../variables/variables";
import { scenePictureAsset } from "../graph/picture";
import { t, tp } from "../i18n";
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
  picture?: string | null;
  moments?: number;
}

type SceneNode = Node<SceneNodeData, "scene">;

function SceneNodePicture({ path }: { path?: string | null }) {
  const api = useEditor((state) => state.api);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    setUrl(null);
    if (!path) return;
    void api.assetPreview(path).then((value) => {
      if (!alive) return;
      if (value?.startsWith("blob:")) created = value;
      setUrl(value);
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [api, path]);
  return (
    <div className="graph-node-picture" aria-hidden="true">
      {url ? <img src={url} alt="" /> : <span>{path ? "▧" : "🎬"}</span>}
    </div>
  );
}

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
      <SceneNodePicture path={data.picture} />
      <div className="graph-node-text">
        <div className="graph-node-title">{data.title}</div>
        <div className="graph-node-moments">{tp("map.momentCount", data.moments ?? 0)}</div>
      </div>
      <div className="graph-node-badges">
        {data.start && <span className="badge">{t("shell.start")}</span>}
        {data.errors > 0 && <span className="badge error">{data.errors}</span>}
        {data.warnings > 0 && <span className="badge warn">{data.warnings}</span>}
      </div>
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
  labelOffset?: number;
  sourceTitle?: string;
  targetTitle?: string;
}

type SceneEdge = Edge<SceneEdgeData, "scene">;

function SceneEdgeView({
  id,
  source,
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
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY + (data?.labelOffset ?? 0)}px)`,
          }}
          title={data?.full}
          aria-label={`${t("graph.edgeFrom", {
            source: data?.sourceTitle ?? "",
            target: data?.targetTitle ?? "",
          })}: ${data?.full ?? ""}`}
          data-testid={`edge-label-${id}`}
          onClick={(event) => {
            event.stopPropagation();
            if (!target.startsWith("missing:")) {
              useEditor.getState().selectScene(target);
            }
          }}
        >
          {data?.full ?? ""}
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

function momentSummary(step: import("../gen/Step").Step, project: import("../gen/Project").Project): string {
  const kind = t(stepKindKey(step.type));
  switch (step.type) {
    case "background":
    case "music":
    case "sound":
    case "camera":
    case "camera_shake":
    case "scene_effect":
    case "insert_hide":
    case "hotspots":
      return kind;
    case "insert_show":
      return step.character
        ? `${kind}: ${project.characters[step.character]?.display_name ?? kind}`
        : kind;
    case "show":
    case "hide":
      return `${kind}: ${project.characters[step.character]?.display_name ?? kind}`;
    case "line": {
      const speaker = step.speaker
        ? project.characters[step.speaker]?.display_name ?? step.speaker
        : "";
      const text = step.text.replace(/\{[^{}]*\}/g, "").trim();
      return `${kind}${speaker ? ` — ${speaker}` : ""}${text ? `: ${text}` : ""}`;
    }
    case "jump": {
      const target = project.scenes[step.to]?.title ?? t("map.missingScene");
      return `${kind}: ${target}`;
    }
    case "choice":
      return `${kind}: ${tp("scene.optionCount", step.options.length)}`;
    case "set": {
      const value = typeof step.value === "boolean"
        ? t(step.value ? "project.yes" : "project.no")
        : String(step.value);
      return `${kind}: ${variableLabel(project, step.variable)} = ${value}`;
    }
    default:
      return kind;
  }
}

function MapSceneCard({
  project,
  sceneId,
  onClose,
}: {
  project: NonNullable<ReturnType<typeof useEditor.getState>["snapshot"]>["project"];
  sceneId: string;
  onClose: () => void;
}) {
  const scene = project.scenes[sceneId];
  const [more, setMore] = useState(false);
  if (!scene) return null;
  const flow = useEditor.getState();
  return (
    <aside className="map-scene-card" data-testid="map-scene-card">
      <div className="map-scene-card-head">
        <strong>{scene.title || scene.id}</strong>
        <button type="button" className="small" aria-label={t("common.close")} onClick={onClose}>✕</button>
      </div>
      <div className="map-scene-card-moments">
        <span className="muted">{t("map.moments")}</span>
        {scene.steps.length === 0 ? (
          <p className="muted">{t("map.noMoments")}</p>
        ) : (
          <ol>
            {scene.steps.map((step, index) => (
              <li key={step.id || index}>
                <span className="map-moment-index">{index + 1}</span>
                <span className="map-moment-kind">{t(stepKindKey(step.type))}</span>
                <em>{momentSummary(step, project)}</em>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="map-scene-card-actions">
        <button
          type="button"
          className="primary"
          onClick={() => useEditor.getState().openSceneInEditor(sceneId)}
        >
          {t("map.openOnStage")}
        </button>
        <button
          type="button"
          onClick={() => {
            useEditor.getState().selectScene(sceneId);
            void useEditor.getState().startPreview();
          }}
        >
          {t("map.play")}
        </button>
        <button type="button" onClick={() => setMore((value) => !value)}>
          {t("map.more")}
        </button>
      </div>
      {more && (
        <div className="map-scene-card-more">
          <button type="button" className="small" onClick={() => flow.selectScene(sceneId)}>
            {t("map.closeCard")}
          </button>
        </div>
      )}
    </aside>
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
  const [cardHidden, setCardHidden] = useState(false);
  const [connectDrag, setConnectDrag] = useState<{ source: string; target: string | null } | null>(null);
  const [connectMenu, setConnectMenu] = useState<{ source: string; target: string; x: number; y: number } | null>(null);
  const [connectNotice, setConnectNotice] = useState<string | null>(null);
  useEffect(() => setCardHidden(false), [sceneId]);
  useEffect(() => {
    document.querySelectorAll(".react-flow__node").forEach((el) => {
      el.classList.toggle(
        "map-connect-target",
        el.getAttribute("data-id") !== null && el.getAttribute("data-id") === connectDrag?.target,
      );
    });
  }, [connectDrag]);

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
    const positions = arrangeNodes([...sceneNodes, ...missingNodes], edges, snapshot.project.meta.start_scene);
    const back = new Set<string>();
    for (const edge of edges) {
      const source = positions[edge.source];
      const target = positions[edge.target];
      if (source && target && isBackEdge(source, target)) back.add(edge.id);
    }
    return { positions, back, edges };
  }, [model, snapshot.project.meta.start_scene]);

  const initialNodes: SceneNode[] = useMemo(() => {
    const nodes: SceneNode[] = model.nodes.map((node) => ({
      id: node.id,
      type: "scene" as const,
      position: layout.positions[node.id] ?? node.position,
      selected: node.id === sceneId,
      data: {
        ...node.data,
        sceneId: node.id,
        picture: scenePictureAsset(snapshot.project.scenes[node.id]),
        moments: (() => {
          const scene = snapshot.project.scenes[node.id];
          return scene ? groupSceneMoments(scene.steps, scene.exit).length : 0;
        })(),
      },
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
  }, [model.nodes, model.missingTargets, layout, sceneId, snapshot.project.scenes]);

  const initialEdges: Edge[] = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const edge of model.edges) {
      const key = `${edge.source}->${edge.target}`;
      groups.set(key, [...(groups.get(key) ?? []), edge.id]);
    }
    return model.edges.map((edge) => {
      const group = groups.get(`${edge.source}->${edge.target}`) ?? [edge.id];
      const index = group.indexOf(edge.id);
      const labelOffset = (index - (group.length - 1) / 2) * 20;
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
          labelOffset,
          sourceTitle: snapshot.project.scenes[edge.source]?.title ?? "",
          targetTitle: snapshot.project.scenes[edge.target]?.title ?? "",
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
  }, [model.edges, model.missingTargets, layout.back, edgeTransitions, snapshot.project.scenes]);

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

  const overlapTarget = (source: SceneNode, current: SceneNode[]): SceneNode | undefined => {
    if (source.id.startsWith("missing:")) return undefined;
    const width = source.measured?.width ?? source.width ?? 220;
    const height = source.measured?.height ?? source.height ?? 176;
    const cx = source.position.x + width / 2;
    const cy = source.position.y + height / 2;
    return current.find((item) => {
      if (item.id === source.id || item.id.startsWith("missing:")) return false;
      const w = item.measured?.width ?? item.width ?? 220;
      const h = item.measured?.height ?? item.height ?? 176;
      return (
        cx >= item.position.x && cx <= item.position.x + w &&
        cy >= item.position.y && cy <= item.position.y + h
      );
    });
  };
  const applyConnection = (
    source: string,
    target: string,
    mode?: "replace" | "choose",
    menuAt?: { x: number; y: number },
  ) => {
    const result = connectScenes(snapshot.project, source, target, mode);
    if (result.status === "connected") {
      mutateProject(() => result.project);
      setConnectNotice(null);
    } else if (result.status === "menu") {
      setConnectMenu({
        source,
        target,
        x: menuAt?.x ?? Math.round(window.innerWidth / 2),
        y: menuAt?.y ?? Math.round(window.innerHeight / 2),
      });
    } else if (result.status === "branch") {
      setConnectNotice(
        t("map.branchCannotConnect", {
          scene: snapshot.project.scenes[source]?.title ?? source,
        }),
      );
      selectScene(source);
    }
  };

  const arrange = () => {
    const ids = model.nodes.map((node) => node.id);
    const computed = layoutPositions(ids, layout.edges, snapshot.project.meta.start_scene);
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
        <div className="view-toggle graph-view-toggle">
          <button
            type="button"
            className={useEditor.getState().sceneView === "editor" ? "active" : ""}
            onClick={() => useEditor.getState().setSceneView("editor")}
          >
            {t("shell.sceneEditor")}
          </button>
          <button type="button" className="active">
            {t("shell.branchingGraph")}
          </button>
        </div>
        <button className="small" onClick={arrange}>
          {t("graph.arrange")}
        </button>
        <span className="muted">
          {t("graph.hint")}
        </span>
        <span className="muted graph-connect-hint">{t("graph.connectHint")}</span>
      </div>
      <div className="graph-view">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={(instance) => {
            flow.current = instance;
            requestAnimationFrame(() => {
              if (sceneId && snapshot.project.scenes[sceneId]) {
                void instance.fitView({ nodes: [{ id: sceneId }], padding: 0.7, duration: 0, maxZoom: 1.05 });
              } else {
                void instance.fitView({ padding: 0.2, duration: 0 });
              }
            });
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
          onConnect={(connection) => {
            if (
              !connection.source ||
              !connection.target ||
              connection.source === connection.target ||
              connection.source.startsWith("missing:") ||
              connection.target.startsWith("missing:")
            ) {
              return;
            }
            applyConnection(connection.source, connection.target);
            setConnectDrag(null);
          }}
          onNodeDrag={(_event, node) => {
            if (node.id.startsWith("missing:")) return;
            const target = overlapTarget(node, nodes);
            setConnectDrag({ source: node.id, target: target?.id ?? null });
          }}
          onNodeDragStop={(event, node, dragged) => {
            const moved = dragged.filter((item) => !item.id.startsWith("missing:"));
            setConnectDrag(null);
            if (moved.length === 0) return;
            const source = moved[0];
            const target = overlapTarget(source, nodes);
            if (target) {
              const point = "clientX" in event ? { x: event.clientX, y: event.clientY } : undefined;
              applyConnection(source.id, target.id, undefined, point);
              return;
            }
            void node;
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
          minZoom={0.2}
          maxZoom={2}
        >
          <Background gap={16} />
          {model.nodes.length > 4 && (
            <MiniMap
              pannable
              zoomable
              bgColor="#18181a"
              maskColor="rgba(10,10,12,0.66)"
              nodeColor="#8a8a90"
              nodeStrokeColor="#c8c8ce"
            />
          )}
        </ReactFlow>
        <div className="graph-controls" role="group" aria-label={t("graph.controls")}>
          <button
            type="button"
            className="small"
            aria-label={t("graph.zoomIn")}
            title={t("graph.zoomIn")}
            onClick={() => void flow.current?.zoomIn({ duration: 150 })}
          >
            +
          </button>
          <button
            type="button"
            className="small"
            aria-label={t("graph.zoomOut")}
            title={t("graph.zoomOut")}
            onClick={() => void flow.current?.zoomOut({ duration: 150 })}
          >
            −
          </button>
          <button
            type="button"
            className="small"
            aria-label={t("graph.fitView")}
            title={t("graph.fitView")}
            onClick={() => void flow.current?.fitView({ padding: 0.2, duration: 200 })}
          >
            ⤢
          </button>
        </div>
        {connectDrag && snapshot.project.scenes[connectDrag.source] && (
          <div className="map-connect-chip" data-testid="map-connect-chip">
            {t("map.connectChip", {
              source: snapshot.project.scenes[connectDrag.source]?.title ?? "",
              target: connectDrag.target
                ? snapshot.project.scenes[connectDrag.target]?.title ?? ""
                : "…",
            })}
          </div>
        )}
        {connectNotice && (
          <div className="map-connect-notice" role="status" data-testid="map-connect-notice">
            {connectNotice}
            <button type="button" className="small" onClick={() => setConnectNotice(null)}>✕</button>
          </div>
        )}
        {connectMenu && (
          <div
            className="map-connect-menu"
            role="menu"
            data-testid="map-connect-menu"
            style={{ left: connectMenu.x, top: connectMenu.y }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                applyConnection(connectMenu.source, connectMenu.target, "replace");
                setConnectMenu(null);
              }}
            >
              {t("map.connectReplace", {
                target: snapshot.project.scenes[connectMenu.target]?.title ?? "",
              })}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                applyConnection(connectMenu.source, connectMenu.target, "choose");
                setConnectMenu(null);
              }}
            >
              {t("map.connectChoose")}
            </button>
            <button type="button" role="menuitem" onClick={() => setConnectMenu(null)}>
              {t("common.cancel")}
            </button>
          </div>
        )}
        {sceneId && snapshot.project.scenes[sceneId] && !cardHidden && (
          <MapSceneCard
            project={snapshot.project}
            sceneId={sceneId}
            onClose={() => setCardHidden(true)}
          />
        )}
      </div>
    </div>
  );
}
