import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  type ReactFlowState,
  useStore,
  useUpdateNodeInternals,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { keepMeasured } from "../graph/measured";
import { buildGraph } from "../graph/model";
import { arrangeNodes, isBackEdge, isUnplaced, layoutPositions, SCENE_NODE_SIZE } from "../graph/layout";
import { placeLabels, type Point } from "../graph/labels";
import { freePlace, pinPlaces, shiftToShow, type Box } from "../graph/places";
import { PopMenu, type PopMenuAt } from "../components/PopMenu";
import { useCommitOnSave } from "../commitOnSave";
import type { Project } from "../gen/Project";
import { askDeleteScene, deleteSceneRefusal } from "../scene/askDeleteScene";
import { connectScenes, replacedTargetTitle, stepKindKey, updateScene } from "../scene/model";
import { groupSceneMoments, momentThumbnail } from "../scene/moments";
import { variableLabel } from "../variables/variables";
import { scenePictureAsset } from "../graph/picture";
import { t, tp } from "../i18n";
import { useI18n } from "../I18nProvider";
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
  placeholderText?: string;
  dimmed?: boolean;
}

type SceneNode = Node<SceneNodeData, "scene">;

function SceneNodePicture({ path, placeholder }: { path?: string | null; placeholder?: string }) {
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
    <div className={`graph-node-picture${url ? "" : " empty"}`} aria-hidden="true">
      {url ? <img src={url} alt="" /> : <span className="graph-node-placeholder-text">{placeholder ?? ""}</span>}
    </div>
  );
}

/** The card in the page: it takes the focus when its menu or name field closes. */
const cardElement = (id: string) =>
  document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);

/** How high one line of a name is on a card: the field takes no more, so the card keeps its size. */
const NAME_LINE = 17;

/** The name of a scene, edited on its card. Enter or leaving it saves, Escape
 * keeps the name; a name wiped out is kept too, or the card could not be told
 * from others. */
function SceneNameField({ id, title }: { id: string; title: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(title);
  const done = useRef(false);
  const zoom = useStore((state: ReactFlowState) => state.transform[2]);
  // On a small map the field stays large enough to type in.
  const grow = 1 / Math.min(1, zoom);
  const write = () => {
    const name = typed.trim();
    if (name && name !== title) useEditor.getState().renameScene(id, name);
  };
  useCommitOnSave(write);
  const finish = (save: boolean, back: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save) write();
    useEditor.getState().nameScene(null);
    if (back) cardElement(id)?.focus({ preventScroll: true });
  };
  useEffect(() => {
    // A card just made is hidden until it is measured, and takes no focus.
    let frame = 0;
    const take = () => {
      field.current?.focus({ preventScroll: true });
      if (document.activeElement === field.current) field.current?.select();
      else frame = requestAnimationFrame(take);
    };
    take();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <input
      ref={field}
      className="graph-node-name nodrag nopan"
      style={{ width: `max(100%, ${140 * grow}px)`, fontSize: 13 * grow, height: 24 * grow, marginBlock: (NAME_LINE - 24 * grow) / 2 }}
      aria-label={t("scene.titleAria")}
      data-testid={`scene-name-${id}`}
      value={typed}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => finish(true, false)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter" && !event.nativeEvent.isComposing) finish(true, true);
        else if (event.key === "Escape") finish(false, true);
      }}
    />
  );
}

function SceneNodeView({ data, selected }: NodeProps<SceneNode>) {
  const naming = useEditor((state) => !data.missing && state.namingScene === data.sceneId);
  const severity = data.missing
    ? "missing"
    : data.errors > 0
      ? "error"
      : data.warnings > 0
        ? "warning"
        : "";
  return (
    <div
      className={`graph-node ${severity}${selected ? " selected" : ""}${data.dimmed ? " search-dim" : ""}`}
      data-testid={`scene-node-${data.sceneId}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="graph-handle"
      />
      <SceneNodePicture path={data.picture} placeholder={data.placeholderText} />
      <div className="graph-node-text">
        {naming
          ? <SceneNameField id={data.sceneId} title={data.title} />
          : <div className="graph-node-title">{data.title}</div>}
        <div className="graph-node-moments">{tp("map.momentCount", data.moments ?? 0)}</div>
      </div>
      <div className="graph-node-badges">
        {data.start && <span className="badge">{t("shell.start")}</span>}
        {/* As in the list of scenes: a bare number read as the scene's own (#epdah6ze). */}
        {data.errors + data.warnings > 0 && (
          <span className={`badge scene-problems ${data.errors > 0 ? "of-error" : "of-warning"}`} title={tp("scene.problemCount", data.errors + data.warnings)}>
            <span aria-hidden="true">⚠ </span>{data.errors + data.warnings}
          </span>
        )}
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
  sourceTitle?: string;
  targetTitle?: string;
  selected?: boolean;
}

type SceneEdge = Edge<SceneEdgeData, "scene">;

interface Places {
  at: Record<string, Point>;
  /** Names that lie on a scene card: read there, but a press is the card's. */
  over: Set<string>;
  /** The arrow under the pointer, or the one whose name is. */
  hovered: string | null;
}
const LabelPlaces = createContext<Places>({ at: {}, over: new Set(), hovered: null });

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
  const [path] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const { at, over, hovered } = useContext(LabelPlaces);
  const place = at[id];
  const lit = hovered === id;
  // A plain way on has no name: no empty tag for it.
  if (!data?.full && !data?.transitionLabel) return <BaseEdge id={id} path={path} markerEnd={markerEnd} />;
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} className={lit ? "lit" : undefined} />
      <EdgeLabelRenderer>
        <div
          data-edge-label={id}
          className={`graph-edge-label${over.has(id) ? " over-card" : ""}${lit ? " lit" : ""} nodrag nopan ${data?.kind ?? ""}${
            data?.conditional ? " conditional" : ""
          }${data?.missing ? " missing" : ""}${data?.back ? " back" : ""}${
            data?.selected ? " selected" : ""
          }`}
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${place?.x ?? (sourceX + targetX) / 2}px, ${place?.y ?? (sourceY + targetY) / 2}px)`,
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
          <span className="graph-edge-text">{data?.full ?? ""}</span>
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

/** Cards that React Flow has not measured, or whose measurement was lost to an
 * update that came in the middle (the Map opened right after an edit), are
 * measured again: without it their arrows are never drawn. */
function MeasureCards() {
  const missing = useStore((state: ReactFlowState) =>
    [...state.nodeLookup.values()].filter((node) => !node.measured.width || !node.internals.handleBounds).map((node) => node.id).join("\n"));
  const measure = useUpdateNodeInternals();
  useEffect(() => {
    if (!missing) return;
    const timer = window.setInterval(() => measure(missing.split("\n")), 60);
    return () => window.clearInterval(timer);
  }, [missing, measure]);
  return null;
}

function plainText(value: string): string {
  return value.replace(/\{[^{}]*\}/g, "").replace(/\s+/g, " ").trim();
}

function firstLineText(
  steps: import("../gen/Step").Step[],
  project: import("../gen/Project").Project,
): string {
  const line = steps.find((step) => step.type === "line");
  if (line && line.type === "line") {
    const text = plainText(line.text);
    if (text) return text;
  }
  return "";
}

function momentText(
  moment: import("../scene/moments").Moment,
  scene: import("../gen/Scene").Scene,
  project: import("../gen/Project").Project,
): string {
  const steps = scene.steps.slice(moment.start, moment.end + 1);
  const line = [...steps].reverse().find((step) => step.type === "line");
  if (line && line.type === "line") {
    const speaker = line.speaker
      ? project.characters[line.speaker]?.display_name ?? line.speaker
      : "";
    const text = plainText(line.text);
    return `${speaker ? `${speaker}: ` : ""}${text}`;
  }
  if (moment.exitChoice) {
    if (scene.exit.type === "choice") {
      const answers = scene.exit.options
        .map((option) => option.text.trim() || project.scenes[option.target]?.title || "")
        .filter(Boolean);
      if (answers.length > 0) return answers.join(" / ");
    }
    return tp("scene.optionCount", moment.exitChoice);
  }
  const choice = steps.find((step) => step.type === "choice");
  if (choice && choice.type === "choice") {
    const labels = choice.options
      .map((option) => {
        if (option.label.trim()) return option.label.trim();
        const then = option.then;
        return typeof then === "object" && then !== null && "goto" in then
          ? project.scenes[then.goto]?.title ?? ""
          : "";
      })
      .filter(Boolean);
    if (labels.length > 0) return labels.join(" / ");
    return tp("scene.optionCount", choice.options.length);
  }
  const jump = steps.find((step) => step.type === "jump");
  if (jump && jump.type === "jump") return project.scenes[jump.to]?.title ?? t(jump.to ? "map.missingScene" : "scene.pickScene");
  const wait = steps.find((step) => step.type === "hotspots");
  if (wait) return t("step.hotspots");
  return t(stepKindKey(steps[0]?.type ?? "line"));
}

function MomentPicture({ path, text }: { path?: string | null; text: string }) {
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
    <div className={`map-moment-picture${url ? "" : " empty"}`} aria-hidden="true">
      {url ? <img src={url} alt="" /> : <span>{text}</span>}
    </div>
  );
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
  const moments = useMemo(
    () => (scene ? groupSceneMoments(scene.steps, scene.exit) : []),
    [scene],
  );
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
        {moments.length === 0 ? (
          <p className="muted">{t("map.noMoments")}</p>
        ) : (
          <ol>
            {moments.map((moment) => {
              const text = momentText(moment, scene, project);
              const thumb = momentThumbnail(moment, scene.steps);
              return (
                <li key={moment.stepIds.join("|") || `exit-${moment.index}`} data-testid={`map-moment-${moment.index}`}>
                  <MomentPicture path={thumb.background} text={text} />
                  <div className="map-moment-text">
                    <span className="map-moment-index">{moment.index + 1}</span>
                    <span>{text}</span>
                  </div>
                </li>
              );
            })}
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

/** The longest pause between the presses of a double click, for most systems 400 to 500 ms. */
const SECOND_PRESS_MS = 500;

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
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [fitAll, setFitAll] = useState(0);
  const [cardHidden, setCardHidden] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [search, setSearch] = useState("");
  const [minimapNeeded, setMinimapNeeded] = useState(false);
  const [connectDrag, setConnectDrag] = useState<{ source: string; target: string | null } | null>(null);
  const [menu, setMenu] = useState<
    { at: PopMenuAt } & ({ kind: "connect"; source: string; target: string } | { kind: "card"; id: string }) | null
  >(null);
  const [connectNotice, setConnectNotice] = useState<string | null>(null);
  useEffect(() => {
    document.querySelectorAll(".react-flow__node").forEach((el) => {
      el.classList.toggle(
        "map-connect-target",
        el.getAttribute("data-id") !== null && el.getAttribute("data-id") === connectDrag?.target,
      );
    });
  }, [connectDrag]);

  const { locale } = useI18n();
  const model = useMemo(
    () => buildGraph(snapshot.project, snapshot.issues),
    // Labels without the author's words are in the editor's language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshot.project, snapshot.issues, locale],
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

  /** What every edit made on the Map takes along: the cards stay where they are. */
  const keepPlaces = (project: Project) => pinPlaces(project, layout.positions);

  const cardVisible = Boolean(sceneId && snapshot.project.scenes[sceneId] && !cardHidden);
  const fitMap = (mode: "auto" | "all" | "focus", duration = 0) => {
    const instance = flow.current;
    const wrapper = wrapperRef.current;
    if (!instance || !wrapper) return;
    const items = instance.getNodes().filter((node) => !node.hidden);
    if (items.length === 0) return;
    if (mode === "focus" && graphFocus?.sceneId && !items.some((node) => node.id === graphFocus.sceneId)) {
      let tries = 0;
      const retry = () => {
        if (tries++ > 30 || !flow.current) return;
        if (!flow.current.getNodes().some((node) => node.id === graphFocus.sceneId)) {
          requestAnimationFrame(retry);
          return;
        }
        fitMap(mode, duration);
      };
      requestAnimationFrame(retry);
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of items) {
      const width = node.measured?.width ?? node.width ?? 220;
      const height = node.measured?.height ?? node.height ?? 180;
      minX = Math.min(minX, node.position.x);
      minY = Math.min(minY, node.position.y);
      maxX = Math.max(maxX, node.position.x + width);
      maxY = Math.max(maxY, node.position.y + height);
    }
    const rect = wrapper.getBoundingClientRect();
    const leftPad = 24;
    const topPad = 64;
    const bottomPad = 48;
    const rightPad = (cardVisible ? 340 : 24) + 140;
    const freeWidth = Math.max(120, rect.width - leftPad - rightPad);
    const freeHeight = Math.max(80, rect.height - topPad - bottomPad);
    const boundsWidth = Math.max(1, maxX - minX);
    const boundsHeight = Math.max(1, maxY - minY);
    const zoomAll = Math.min(freeWidth / boundsWidth, freeHeight / boundsHeight);
    setMinimapNeeded(zoomAll < 0.72);
    const padding = {
      top: `${topPad}px` as `${number}px`,
      right: `${rightPad}px` as `${number}px`,
      bottom: `${bottomPad}px` as `${number}px`,
      left: `${leftPad}px` as `${number}px`,
    };
    if (mode === "all" || (mode === "auto" && zoomAll >= 0.72)) {
      void instance.fitView({ padding, maxZoom: 1.08, duration });
      return;
    }
    const preferred = [
      graphFocus?.sceneId,
      sceneId,
      snapshot.project.meta.start_scene,
      items[0]?.id,
    ].find((id) => id && items.some((node) => node.id === id));
    if (preferred) {
      void instance.fitView({
        nodes: [{ id: preferred }],
        padding,
        maxZoom: 1.02,
        duration,
      });
    }
  };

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
        placeholderText:
          firstLineText(snapshot.project.scenes[node.id]?.steps ?? [], snapshot.project) ||
          node.data.title,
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
          title: t("map.missingScene"),
          sceneId: target,
          start: false,
          errors: 1,
          warnings: 0,
          missing: true,
        },
      });
    });
    return nodes;
  }, [model.nodes, model.missingTargets, layout, sceneId, snapshot.project]);

  const initialEdges: Edge[] = useMemo(() => {
    return model.edges.map((edge) => {
      const missing = model.missingTargets.includes(edge.target);
      const full = missing ? t("map.missingScene") : (edge.label ?? "");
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
          sourceTitle: snapshot.project.scenes[edge.source]?.title ?? "",
          targetTitle: snapshot.project.scenes[edge.target]?.title ?? "",
          selected: edge.source === sceneId || edge.target === sceneId,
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
  }, [model.edges, model.missingTargets, layout.back, edgeTransitions, snapshot.project.scenes, sceneId]);

  const [nodes, setNodes, onNodesChange] = useNodesState<SceneNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);

  useEffect(() => {
    setNodes((current) => keepMeasured(initialNodes, current));
    setEdges(initialEdges);
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => ({ ...node, selected: node.id === sceneId })),
    );
  }, [sceneId, setNodes]);

  // The names' real sizes: they are placed clear of each other by them.
  const [labelSizes, setLabelSizes] = useState<Record<string, { w: number; h: number }>>({});
  const [hovered, setHovered] = useState<string | null>(null);
  const knownSizes = useRef(labelSizes);
  const measureLabels = useCallback(() => {
    const known = knownSizes.current;
    const next = { ...known };
    let changed = false;
    wrapperRef.current?.querySelectorAll<HTMLElement>("[data-edge-label]").forEach((label) => {
      const id = label.dataset.edgeLabel!;
      const [w, h] = [label.offsetWidth, label.offsetHeight];
      // Shown whole under the pointer, or hidden on a small map: as it was.
      if (!w || label.classList.contains("lit") || (known[id]?.w === w && known[id]?.h === h)) return;
      next[id] = { w, h };
      changed = true;
    });
    // This runs after every redraw, so the state is set only for a new size. Setting it to what it
    // was asks for one more redraw while a card's change is waiting, and that one for the next:
    // React stops at fifty by taking the whole editor down (#3m3263gh).
    if (!changed) return;
    knownSizes.current = next;
    setLabelSizes(next);
  }, []);
  useLayoutEffect(measureLabels);
  useEffect(() => {
    void document.fonts?.ready.then(measureLabels);
  }, [measureLabels]);
  const places = useMemo(() => {
    const cards = new Map(nodes.map((node) => [node.id, {
      x: node.position.x, y: node.position.y,
      w: node.measured?.width ?? SCENE_NODE_SIZE.width, h: node.measured?.height ?? SCENE_NODE_SIZE.height,
    }]));
    const arrows = edges.flatMap((edge) => {
      const from = cards.get(edge.source);
      const to = cards.get(edge.target);
      const size = labelSizes[edge.id];
      return from && to && size
        ? [{ id: edge.id, size, from: { x: from.x + from.w, y: from.y + from.h / 2 }, to: { x: to.x, y: to.y + to.h / 2 } }]
        : [];
    });
    const boxes = [...cards.values()];
    const at = placeLabels(arrows, boxes);
    const over = new Set(arrows.filter(({ id, size }) => boxes.some((card) =>
      at[id].x - size.w / 2 < card.x + card.w && at[id].x + size.w / 2 > card.x &&
      at[id].y - size.h / 2 < card.y + card.h && at[id].y + size.h / 2 > card.y)).map(({ id }) => id));
    return { at, over };
  }, [nodes, edges, labelSizes]);
  const labelPlaces = useMemo(() => ({ ...places, hovered }), [places, hovered]);
  /** A name on a card lets the pointer through: it is found by its place. */
  const nameUnder = (event: React.MouseEvent) =>
    [...(wrapperRef.current?.querySelectorAll<HTMLElement>("[data-edge-label]") ?? [])].find((label) => {
      const box = label.getBoundingClientRect();
      return event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    })?.dataset.edgeLabel ?? null;
  const arrowUnder = useRef<string | null>(null);

  useEffect(() => {
    if (!fitAll) return;
    // One-shot: fit after Arrange, then go back to 0 so selection/drag changes
    // never reset the user's zoom and pan.
    const frame = requestAnimationFrame(() => {
      fitMap("all", 200);
      setFitAll(0);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitAll]);

  useEffect(() => {
    if (!flow.current || !graphFocus) return;
    const frame = requestAnimationFrame(() => fitMap("focus", 0));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphFocus]);

  // The Map never moves for a card that is seen whole (#ir83228z). One that is
  // not, or that the panel of the scene would cover, waits for the second press
  // of a double click first: what moves in between loses it.
  const settle = useRef(0);
  const menuOpen = useRef(false);
  menuOpen.current = menu !== null;
  const settleLater = (run: () => void) => {
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(run, SECOND_PRESS_MS);
  };
  useEffect(() => () => window.clearTimeout(settle.current), []);
  /** The card, the Map and what lies over it, in the window's pixels. */
  const seen = (id: string) => {
    const wrapper = wrapperRef.current;
    const element = wrapper && cardElement(id)?.getBoundingClientRect();
    if (!wrapper || !element) return null;
    const box = (rect: DOMRect): Box => ({ x: rect.x, y: rect.y, w: rect.width, h: rect.height });
    const map = box(wrapper.getBoundingClientRect());
    const toolbar = box(wrapper.querySelector(".map-toolbar")!.getBoundingClientRect());
    const open = wrapper.querySelector(".map-scene-card")?.getBoundingClientRect();
    // Its place when it is closed: `.map-scene-card` in styles.css.
    const panel = open ? box(open) : { x: map.x + map.w - 316, y: map.y + 16, w: 300, h: map.h - 32 };
    const top = toolbar.y + toolbar.h + 8;
    const area = { x: map.x + 8, y: top, w: panel.x - map.x - 16, h: map.y + map.h - 44 - top };
    return { card: box(element), map, toolbar, panel, area };
  };
  const reveal = () => {
    const id = useEditor.getState().sceneId;
    const at = id && seen(id);
    const instance = flow.current;
    // A menu stands on its card: the Map waits for it.
    if (!at || !instance || menuOpen.current) return;
    const shift = shiftToShow(at.card, at.map, [at.toolbar, at.panel], at.area);
    if (!shift.x && !shift.y) return;
    const view = instance.getViewport();
    void instance.setViewport({ x: view.x + shift.x, y: view.y + shift.y, zoom: view.zoom }, { duration: 200 });
  };
  const showPanel = () => {
    const at = cardHidden && sceneId ? seen(useEditor.getState().sceneId ?? sceneId) : null;
    const covered = at && shiftToShow(at.card, at.map, [at.panel], at.area);
    if (covered && (covered.x || covered.y)) {
      settleLater(() => {
        setCardHidden(false);
        // The panel is as high as its moments: it may leave the card in sight.
        requestAnimationFrame(reveal);
      });
      return;
    }
    setCardHidden(false);
    settleLater(reveal);
  };
  const opened = useRef(true);
  useEffect(() => {
    // The Map opens fitted: only a scene chosen later is brought into view.
    if (opened.current) opened.current = false;
    else showPanel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneId]);

  /** The Map's own move ends here: its last steps would close the menu again,
   * also a move to where the Map already is ("Show all" twice). */
  const openMenu = (next: NonNullable<typeof menu>) => {
    const instance = flow.current;
    if (instance) void instance.setViewport(instance.getViewport());
    setMenu(next);
  };
  const openCardMenu = (id: string, pointer?: { x: number; y: number }) => {
    if (id.startsWith("missing:")) return;
    const opener = cardElement(id);
    const box = opener?.getBoundingClientRect();
    selectScene(id);
    openMenu({ kind: "card", id, at: { x: pointer?.x || (box?.left ?? 0) + 8, y: pointer?.y || (box?.top ?? 0) + 8, opener } });
  };
  const closeMenu = () => setMenu(null);
  const newScene = () => {
    const instance = flow.current;
    const map = wrapperRef.current?.getBoundingClientRect();
    if (!instance || !map) return;
    // The free place is looked for in what the Map shows, clear of the bars and
    // of the panel that opens for the new scene.
    const toolbar = wrapperRef.current!.querySelector(".map-toolbar")!.getBoundingClientRect();
    const from = instance.screenToFlowPosition({ x: map.x + 12, y: toolbar.bottom + 12 });
    const to = instance.screenToFlowPosition({ x: map.right - 328, y: map.bottom - 48 });
    const place = freePlace(
      { x: from.x, y: from.y, w: to.x - from.x, h: to.y - from.y },
      instance.getNodes().map((node) => ({
        ...node.position, w: node.measured?.width ?? SCENE_NODE_SIZE.width, h: node.measured?.height ?? SCENE_NODE_SIZE.height,
      })).map(({ x, y, w, h }) => ({ x, y, w, h })),
    );
    useEditor.getState().addScene(place, keepPlaces);
  };

  useEffect(() => {
    const query = search.trim().toLowerCase();
    setNodes((current) =>
      current.map((node) => ({
        ...node,
        data: {
          ...node.data,
          dimmed: Boolean(query) && !node.data.title.toLowerCase().includes(query),
        },
      })),
    );
  }, [search, setNodes]);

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
      mutateProject(() => keepPlaces(result.project));
      setConnectNotice(null);
    } else if (result.status === "menu") {
      openMenu({
        kind: "connect",
        source,
        target,
        at: {
          x: menuAt?.x ?? Math.round(window.innerWidth / 2),
          y: menuAt?.y ?? Math.round(window.innerHeight / 2),
          opener: cardElement(source),
        },
      });
    } else if (result.status === "branch") {
      setConnectNotice(
        t("map.branchCannotConnect", {
          scene: snapshot.project.scenes[source]?.title ?? source,
        }),
      );
      selectScene(source);
    } else if (result.status === "exists") {
      setConnectNotice(t("map.alreadyConnected"));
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
      <div className={`graph-view${zoom < 0.65 ? " map-zoom-compact" : ""}`} ref={wrapperRef}
        onMouseMove={(event) => setHovered(event.buttons ? null : nameUnder(event) ?? arrowUnder.current)}
        onMouseLeave={() => setHovered(null)}
        onPointerDownCapture={() => window.clearTimeout(settle.current)}
        onKeyDown={(event) => {
          const id = (event.target as HTMLElement).closest<HTMLElement>(".react-flow__node")?.dataset.id;
          if (!id || id.startsWith("missing:")) return;
          if (event.key === "F2") {
            event.preventDefault();
            useEditor.getState().nameScene(id);
          } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
            event.preventDefault();
            openCardMenu(id);
          }
        }}
      >
        <div className="map-toolbar" data-testid="map-toolbar">
          <button
            type="button"
            className="small"
            onClick={newScene}
          >
            {t("map.newScene")}
          </button>
          <button type="button" className="small" onClick={arrange}>
            {t("graph.arrange")}
          </button>
          <input
            type="search"
            className="map-search"
            value={search}
            placeholder={t("map.search")}
            aria-label={t("map.search")}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setSearch("");
                return;
              }
              if (event.key !== "Enter") return;
              const query = search.trim().toLowerCase();
              const hit = model.nodes.find((node) => node.data.title.toLowerCase().includes(query));
              if (query && hit) selectScene(hit.id);
            }}
          />
          <button type="button" className="small" onClick={() => { closeMenu(); fitMap("all", 200); }}>
            {t("map.showAll")}
          </button>
        </div>
        <LabelPlaces.Provider value={labelPlaces}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={(instance) => {
            flow.current = instance;
            setZoom(instance.getViewport().zoom);
            requestAnimationFrame(() => fitMap(graphFocus ? "focus" : "auto", 0));
          }}
          onMove={(_event, viewport) => {
            setZoom(viewport.zoom);
            // The menu stands where a card was.
            closeMenu();
          }}
          // Backspace took a card off the Map, but not out of the story.
          deleteKeyCode={null}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onPaneClick={() => setCardHidden(true)}
          onNodeClick={(_event, node) => {
            if (node.id.startsWith("missing:")) openMissing(node.id.slice("missing:".length));
            else if (node.id === sceneId) showPanel();
            else selectScene(node.id);
          }}
          onNodeContextMenu={(event, node) => {
            event.preventDefault();
            openCardMenu(node.id, { x: event.clientX, y: event.clientY });
          }}
          onNodeDoubleClick={(event, node) => {
            if (node.id.startsWith("missing:")) openMissing(node.id.slice("missing:".length));
            else if ((event.target as HTMLElement).closest(".graph-node-title")) useEditor.getState().nameScene(node.id);
            else useEditor.getState().openSceneInEditor(node.id);
          }}
          onEdgeMouseEnter={(_event, edge) => { arrowUnder.current = edge.id; }}
          onEdgeMouseLeave={() => { arrowUnder.current = null; }}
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
          // The card is held where it was pressed. With a threshold it is held where the first
          // move ended, so a quick drag leaves it behind the pointer and misses the scene under it.
          nodeDragThreshold={0}
          onNodeDrag={(_event, node) => {
            if (node.id.startsWith("missing:")) return;
            const target = overlapTarget(node, nodes);
            setConnectDrag({ source: node.id, target: target?.id ?? null });
          }}
          onNodeDragStop={(event, node, dragged) => {
            const moved = dragged.filter((item) => !item.id.startsWith("missing:"));
            setConnectDrag(null);
            if (moved.length === 0) return;
            const home = new Map(initialNodes.map((item) => [item.id, item.position]));
            const putBack = () =>
              setNodes((current) =>
                current.map((item) => ({ ...item, position: home.get(item.id) ?? item.position })),
              );
            // Every press ends here, a plain click too. A card within a pixel of its place has not
            // been moved: it saves nothing, and is put back only if it did shift, since redrawing the
            // cards between the two clicks of a quick double click loses the second one.
            const scale = flow.current?.getZoom() ?? 1;
            const shift = Math.max(...moved.map((item) => {
              const from = home.get(item.id) ?? item.position;
              return Math.hypot(item.position.x - from.x, item.position.y - from.y) * scale;
            }));
            if (shift <= 1.01) {
              if (shift > 0) putBack();
              return;
            }
            const source = moved[0];
            const target = overlapTarget(source, nodes);
            if (target) {
              // A drop on another scene asks for a connection, it never moves the card: put it back
              // whether the scenes get connected or the connection is refused.
              putBack();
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
          {minimapNeeded && (
            <MiniMap
              pannable
              zoomable
              bgColor="#18181a"
              maskColor="rgba(10,10,12,0.66)"
              nodeColor="#8a8a90"
              nodeStrokeColor="#c8c8ce"
            />
          )}
          <MeasureCards />
        </ReactFlow>
        </LabelPlaces.Provider>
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
        {menu?.kind === "connect" && (
          <PopMenu
            at={menu.at}
            testId="map-connect-menu"
            label={t("map.connectMenu", {
              source: snapshot.project.scenes[menu.source]?.title ?? "",
              target: snapshot.project.scenes[menu.target]?.title ?? "",
            })}
            onClose={closeMenu}
          >
            {(["replace", "choose"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="menuitem"
                onClick={() => {
                  closeMenu();
                  applyConnection(menu.source, menu.target, mode);
                }}
              >
                {mode === "replace"
                  ? t("map.connectReplace", { target: replacedTargetTitle(snapshot.project, menu.source) ?? "" })
                  : t("map.connectChoose")}
              </button>
            ))}
          </PopMenu>
        )}
        {menu?.kind === "card" && snapshot.project.scenes[menu.id] && (() => {
          const { id, at } = menu;
          const start = id === snapshot.project.meta.start_scene;
          const item = (label: string, testId: string, run: () => void, more: { disabled?: boolean; title?: string; className?: string } = {}) => (
            <button type="button" role="menuitem" data-testid={testId} {...more} onClick={() => { closeMenu(); run(); }}>
              {label}
            </button>
          );
          const back = () => at.opener?.focus({ preventScroll: true });
          return (
            <PopMenu at={at} testId="map-card-menu" label={t("map.cardMenu", { scene: snapshot.project.scenes[id].title || id })} onClose={closeMenu}>
              {item(t("map.menuOpen"), "map-card-open", () => useEditor.getState().openSceneInEditor(id))}
              {item(t("map.menuRename"), "map-card-rename", () => useEditor.getState().nameScene(id))}
              {item(t("map.menuStart"), "map-card-start", () => { useEditor.getState().setStartScene(id, keepPlaces); back(); }, { disabled: start, title: start ? t("map.alreadyStart") : undefined })}
              <hr />
              {item(t("map.menuDelete"), "map-card-delete", () => { back(); void askDeleteScene(id, keepPlaces); }, {
                disabled: start, title: deleteSceneRefusal(snapshot.project, id) ?? undefined, className: "danger",
              })}
            </PopMenu>
          );
        })()}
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
