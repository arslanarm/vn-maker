import { useEffect, useRef, useState } from "react";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import type { VisualStateAt } from "../scene/visual-state";
import { useEditor } from "../store";
import { useHotspotEdit } from "../scene/hotspot-edit";
import { addHotspotToStep, hotspotName, newHotspot, removeHotspotFromStep, updateHotspotInStep } from "../scene/hotspot-edit";
import { clientPointToNormalized, deletePolygonVertex, insertVertex, moveArea, normalizedRect, polygonFromStroke, stampBounds, type NormalizedPoint } from "../scene/hotspot-geometry";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { characterName } from "../scene/moments";
import { issueText } from "../problems/translate";
import type { Issue } from "../gen/Issue";

type HotspotData = NonNullable<Extract<Step, { type: "hotspots" }>["hotspots"]>[number];
type HotspotViewData = NonNullable<Extract<Step, { type: "hotspots" }>["views"]>[number];
type HotspotAreaData = NonNullable<HotspotData["area"]>;

const SNAP = 100;
const snapPoint = (p: NormalizedPoint): NormalizedPoint => ({
  x: Math.round(p.x * SNAP) / SNAP,
  y: Math.round(p.y * SNAP) / SNAP,
});
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

type DragState =
  | { kind: "draw-rect"; start: NormalizedPoint }
  | { kind: "resize"; handle: number; anchor: NormalizedPoint }
  | { kind: "move"; start: NormalizedPoint; source: NormalizedPoint }
  | { kind: "point"; index: number };

export function HotspotEditOverlay({
  scene,
  step,
  stepIndex,
  viewIndex,
  stateAt,
}: {
  scene: Scene;
  step: Extract<Step, { type: "hotspots" }>;
  stepIndex: number;
  viewIndex: number;
  stateAt: VisualStateAt | null;
}) {
  const edit = useHotspotEdit();
  const snapshot = useEditor((state) => state.snapshot);
  const stage = useRef<HTMLDivElement | null>(null);
  const drag = useRef<DragState | null>(null);
  const canUndo = useEditor((state) => state.canUndo);
  const undo = useEditor((state) => state.undo);
  const [preview, setPreview] = useState<{ index: number; area: HotspotAreaData } | null>(null);
  const previewRef = useRef<{ index: number; area: HotspotAreaData } | null>(null);
  const suppressClick = useRef(false);
  const addTimer = useRef<number | null>(null);
  const updatePreview = (value: { index: number; area: HotspotAreaData } | null) => {
    previewRef.current = value;
    setPreview(value);
  };
  const raw = step;
  const views: HotspotViewData[] | undefined = raw.views?.length ? raw.views : undefined;
  const hasViews = Boolean(views?.length);
  const listPrefix = hasViews ? `views[${viewIndex}].hotspots` : "hotspots";
  const list: HotspotData[] = (hasViews ? views?.[viewIndex]?.hotspots : raw.hotspots) ?? [];
  const active = edit.stepId === step.id && edit.index != null && edit.index >= 0 && edit.index < list.length && edit.path === listPrefix ? edit : null;
  const selectedIndex = active?.index ?? null;
  const tool = edit.stepId === step.id && edit.path === listPrefix ? edit.tool : "select";
  const selected = selectedIndex != null ? list[selectedIndex] : null;
  const selectedArea = selected?.area ?? null;
  const stageBounds = () => stage.current?.getBoundingClientRect();
  const norm = (clientX: number, clientY: number): NormalizedPoint => {
    const bounds = stageBounds();
    return bounds ? snapPoint(clientPointToNormalized(bounds, clientX, clientY)) : { x: 0, y: 0 };
  };
  const areaFromCurrent = (index: number): HotspotAreaData | null => {
    const current = currentStep();
    if (!current) return null;
    const rawCurrent = current as { views?: HotspotViewData[]; hotspots?: HotspotData[] };
    const listCurrent = hasViews ? rawCurrent.views?.[viewIndex]?.hotspots : rawCurrent.hotspots;
    return (listCurrent?.[index]?.area as HotspotAreaData | null | undefined) ?? null;
  };
  const currentStep = (): Extract<Step, { type: "hotspots" }> | null => {
    const current = useEditor.getState().snapshot?.project.scenes[scene.id]?.steps[stepIndex];
    return current?.type === "hotspots" ? current : null;
  };
  const commit = (index: number, patch: Record<string, unknown>) => {
    const current = currentStep();
    if (!current) return;
    useEditor.getState().updateStep(scene.id, stepIndex, updateHotspotInStep(current, listPrefix, index, patch));
    updatePreview(null);
  };

  /** A new hotspot from the stage: selected, and the tool goes back to select. */
  const create = (place: { area: HotspotAreaData } | { target: unknown }) => {
    const current = currentStep();
    if (!current) return;
    const added = addHotspotToStep(current, listPrefix, newHotspot((hasViews ? current.views?.[viewIndex]?.hotspots : current.hotspots) ?? [], place));
    useEditor.getState().updateStep(scene.id, stepIndex, added.step);
    updatePreview(null);
    select(step.id, listPrefix, added.index);
    setTool("select");
  };
  const remove = (index: number) => {
    const current = currentStep();
    if (!current) return;
    useEditor.getState().updateStep(scene.id, stepIndex, removeHotspotFromStep(current, listPrefix, index));
    select(step.id, listPrefix, null);
  };

  useEffect(() => () => { if (addTimer.current != null) window.clearTimeout(addTimer.current); }, []);

  useEffect(() => {
    if (edit.stepId !== step.id) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === "Enter" && tool === "polygon") {
        setTool("select");
      } else if (event.key === "Escape") {
        setTool("select");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [edit.stepId, step.id, tool]);

  const setTool = useHotspotEdit((state) => state.setTool);
  const select = useHotspotEdit((state) => state.select);
  const playerView = useHotspotEdit((state) => state.playerView);
  useI18n();
  // The hotspots on the stage are always editable (frame 10): the shown step
  // is the one being edited.
  useEffect(() => {
    if (edit.stepId !== step.id || edit.path !== listPrefix) select(step.id, listPrefix, null);
  }, [edit.stepId, edit.path, step.id, listPrefix, select]);
  if (edit.stepId !== step.id) return null;

  const shapeArea = (index: number) => (preview?.index === index ? preview.area : list[index]?.area);
  const drawing = preview && preview.index < 0 ? preview.area : null;
  const keyOnZone = (index: number) => (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); remove(index); return; }
    const arrow = arrows[event.key];
    const area = list[index]?.area;
    if (!arrow || !area) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.1 : 0.01;
    commit(index, { area: moveArea(area as never, arrow[0] * step, arrow[1] * step) });
  };
  const issueFor = (index: number): Issue | null => {
    const prefix = `${listPrefix}[${index}]`;
    return snapshot?.issues.find((issue) => issue.scene === scene.id && issue.step === stepIndex && issue.field.includes(prefix)) ?? null;
  };

  function startMove(index: number, event: React.PointerEvent) {
    event.stopPropagation();
    event.preventDefault();
    suppressClick.current = true;
    if (addTimer.current != null) { window.clearTimeout(addTimer.current); addTimer.current = null; }
    const area = shapeArea(index);
    if (!area) return;
    if (area.kind === "rect") {
      const source = { x: area.x, y: area.y };
      const start = norm(event.clientX, event.clientY);
      const move = (ev: PointerEvent) => {
        const now = norm(ev.clientX, ev.clientY);
        const x = Math.round(clamp01(source.x + now.x - start.x) * 1000) / 1000;
        const y = Math.round(clamp01(source.y + now.y - start.y) * 1000) / 1000;
        const nx = Math.min(x, 1 - area.w), ny = Math.min(y, 1 - area.h);
        updatePreview({ index, area: { ...area, x: nx, y: ny } });
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        { const p = previewRef.current; updatePreview(null); if (p) commit(index, { area: p.area }); }
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    } else if (area.kind === "polygon") {
      const xs = area.points.map((p: NormalizedPoint) => p.x);
      const ys = area.points.map((p: NormalizedPoint) => p.y);
      const source = { x: Math.min(...xs), y: Math.min(...ys) };
      const start = norm(event.clientX, event.clientY);
      const move = (ev: PointerEvent) => {
        const now = norm(ev.clientX, ev.clientY);
        const dx = clamp01(source.x + now.x - start.x) - source.x;
        const dy = clamp01(source.y + now.y - start.y) - source.y;
        const points = area.points.map((p: NormalizedPoint) => ({ x: Math.round(clamp01(p.x + dx) * 1000) / 1000, y: Math.round(clamp01(p.y + dy) * 1000) / 1000 }));
        updatePreview({ index, area: { kind: "polygon", points } });
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        { const p = previewRef.current; updatePreview(null); if (p) commit(index, { area: p.area }); }
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    }
  }

  function startResize(index: number, handle: number, event: React.PointerEvent) {
    event.stopPropagation();
    event.preventDefault();
    suppressClick.current = true;
    if (addTimer.current != null) { window.clearTimeout(addTimer.current); addTimer.current = null; }
    const area = shapeArea(index);
    if (!area || area.kind !== "rect") return;
    const corners: [number, number][] = [
      [area.x, area.y], [area.x + area.w, area.y], [area.x + area.w, area.y + area.h], [area.x, area.y + area.h],
    ];
    const anchor = { x: corners[(handle + 2) % 4][0], y: corners[(handle + 2) % 4][1] };
    const move = (ev: PointerEvent) => {
      const now = norm(ev.clientX, ev.clientY);
      const rect = normalizedRect(anchor.x, anchor.y, now.x, now.y, 0.02);
      updatePreview({ index, area: { kind: "rect", ...rect } });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      { const p = previewRef.current; updatePreview(null); if (p) commit(index, { area: p.area }); }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function startPointDrag(index: number, pointIndex: number, event: React.PointerEvent) {
    event.stopPropagation();
    event.preventDefault();
    suppressClick.current = true;
    if (addTimer.current != null) { window.clearTimeout(addTimer.current); addTimer.current = null; }
    const area = shapeArea(index);
    if (!area || area.kind !== "polygon") return;
    if (event.altKey) {
      const points = deletePolygonVertex(area.points, pointIndex);
      if (points) commit(index, { area: { kind: "polygon", points } });
      return;
    }
    const move = (ev: PointerEvent) => {
      const now = norm(ev.clientX, ev.clientY);
      const points = area.points.map((p: NormalizedPoint, i: number) => (i === pointIndex ? { x: now.x, y: now.y } : p));
      updatePreview({ index, area: { kind: "polygon", points } });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      { const p = previewRef.current; updatePreview(null); if (p) commit(index, { area: p.area }); }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function beginRectDraw(event: React.PointerEvent) {
    if (tool === "free") { beginFreeDraw(event); return; }
    if (tool !== "rect") return;
    if ((event.target as Element).closest(".hotspot-edit-control")) return;
    event.preventDefault();
    const start = norm(event.clientX, event.clientY);
    // A selected hotspot gets the new rectangle; otherwise it is a new one.
    const index = selectedIndex ?? -1;
    const move = (ev: PointerEvent) => {
      const now = norm(ev.clientX, ev.clientY);
      updatePreview({ index, area: { kind: "rect", ...normalizedRect(start.x, start.y, now.x, now.y) } });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const p = previewRef.current;
      updatePreview(null);
      if (!p) return;
      if (index >= 0) commit(index, { area: p.area, target: null });
      else create({ area: p.area });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /** Free shape: the pointer's path becomes the zone's outline. */
  function beginFreeDraw(event: React.PointerEvent) {
    if ((event.target as Element).closest(".hotspot-edit-control")) return;
    event.preventDefault();
    const index = selectedIndex ?? -1;
    const bounds = stageBounds();
    if (!bounds) return;
    const stroke: NormalizedPoint[] = [clientPointToNormalized(bounds, event.clientX, event.clientY)];
    const move = (ev: PointerEvent) => {
      stroke.push(clientPointToNormalized(bounds, ev.clientX, ev.clientY));
      if (stroke.length >= 3) updatePreview({ index, area: { kind: "polygon", points: stroke.slice() } });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      updatePreview(null);
      const points = polygonFromStroke(stroke);
      if (!points) return;
      if (index >= 0) commit(index, { area: { kind: "polygon", points }, target: null });
      else create({ area: { kind: "polygon", points } });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function beginPolygonAdd(event: React.MouseEvent) {
    if (tool !== "polygon" || selectedIndex == null) return;
    if (suppressClick.current) { suppressClick.current = false; return; }
    if ((event.target as Element).closest(".hotspot-edit-control, .hotspot-edit-handle")) return;
    if (addTimer.current != null) window.clearTimeout(addTimer.current);
    const point = norm(event.clientX, event.clientY);
    const index = selectedIndex;
    addTimer.current = window.setTimeout(() => {
      addTimer.current = null;
      const latest = areaFromCurrent(index);
      const base = latest?.kind === "polygon" ? latest.points : [];
      if (base.length >= 64) return;
      commit(index, { area: { kind: "polygon", points: [...base, point] }, target: null });
    }, 180);
  }

  const interactive = tool === "rect" || tool === "polygon" || tool === "free";
  const sprites = Object.keys(stateAt?.visual.sprites ?? {});
  const insertIds = Object.keys(stateAt?.visual.inserts ?? {});
  return (
    <div
      ref={stage}
      className={`hotspot-edit-overlay${interactive ? " drawing" : ""}${playerView ? " player-view" : ""}`}
      data-testid="hotspot-edit-overlay"
      data-tool={tool}
      onPointerDownCapture={() => { suppressClick.current = false; }}
      onPointerDown={beginRectDraw}
      onClick={beginPolygonAdd}
      onDoubleClick={(event) => {
        if (addTimer.current != null) { window.clearTimeout(addTimer.current); addTimer.current = null; }
        suppressClick.current = false;
        if (tool === "polygon") { setTool("select"); return; }
        // Double-click on a chosen free shape's edge adds a point there.
        if (tool === "select" && selectedIndex != null && selectedArea?.kind === "polygon") {
          const added = insertVertex(selectedArea.points, norm(event.clientX, event.clientY));
          if (added) commit(selectedIndex, { area: { kind: "polygon", points: added.points } });
        }
      }}
    >
      {active && (
        <div className="hotspot-edit-controls hotspot-edit-control">
          <button type="button" className="small" data-testid="hotspot-undo" disabled={!canUndo} onClick={() => { updatePreview(null); undo(); }}>
            ↶
          </button>
          {(tool === "sprite" || tool === "insert") && (
            <span className="hotspot-stamp-options">
              {tool === "sprite" && sprites.map((id) => (
                <button type="button" key={id} className="small" data-testid={`hotspot-stamp-option-${id}`} onClick={() => selectedIndex != null && commit(selectedIndex, { target: { kind: "sprite", character: id }, area: null })}>
                  {id}
                </button>
              ))}
              {tool === "insert" && insertIds.map((id) => (
                <button type="button" key={id} className="small" data-testid={`hotspot-stamp-option-${id}`} onClick={() => selectedIndex != null && commit(selectedIndex, { target: { kind: "insert", insert: id }, area: null })}>
                  {id}
                </button>
              ))}
            </span>
          )}
        </div>
      )}
      {!playerView && list.map((hotspot, index) => {
        const area = shapeArea(index);
        const target = (hotspot as { target?: { kind: string; character?: string; insert?: string } | null }).target;
        const box = area ? stampBounds(area as never) : null;
        const name = hotspotName(hotspot as never, index);
        return (
          <button key={`zone-${index}`} type="button" className={`hotspot-zone hotspot-edit-control${selectedIndex === index ? " selected" : ""}${box ? "" : " listed"}`}
            data-testid={`hotspot-zone-${index}`} aria-pressed={selectedIndex === index}
            aria-label={t("hotspots.zone", { name: target ? `${name} (${target.kind === "sprite" ? characterName(snapshot?.project ?? {}, target.character) : target.insert})` : name })}
            style={box ? { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` } : undefined}
            onPointerDown={(event) => { if (selectedIndex === index && tool === "select") startMove(index, event); }}
            onClick={(event) => { event.stopPropagation(); select(step.id, listPrefix, index); }}
            onKeyDown={keyOnZone(index)}>
            {box && <span className="hotspot-zone-name">{name}</span>}
          </button>
        );
      })}
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="hotspot-edit-svg">
        {drawing && (drawing.kind === "rect"
          ? <rect className="hotspot-shape drawing" x={drawing.x} y={drawing.y} width={drawing.w} height={drawing.h} vectorEffect="non-scaling-stroke" />
          : <polygon className="hotspot-shape drawing" points={drawing.points.map((p: NormalizedPoint) => `${p.x},${p.y}`).join(" ")} vectorEffect="non-scaling-stroke" />)}
        {list.map((hotspot, index) => {
          const area = shapeArea(index);
          if (!area) return null;
          const issue = issueFor(index);
          const cls = `hotspot-shape${selectedIndex === index ? " selected" : ""}${issue ? " error" : ""}`;
          if (area.kind === "rect") {
            return (
              <rect key={index} className={cls} x={area.x} y={area.y} width={area.w} height={area.h} vectorEffect="non-scaling-stroke">
                {issue && <title>{issueText(issue)}</title>}
              </rect>
            );
          }
          return (
            <polygon key={index} className={cls} points={area.points.map((p: NormalizedPoint) => `${p.x},${p.y}`).join(" ")} vectorEffect="non-scaling-stroke">
              {issue && <title>{issueText(issue)}</title>}
            </polygon>
          );
        })}
      </svg>
      {selectedIndex != null && selectedArea && selectedArea.kind === "rect" && (
        <>
          {([[selectedArea.x, selectedArea.y], [selectedArea.x + selectedArea.w, selectedArea.y], [selectedArea.x + selectedArea.w, selectedArea.y + selectedArea.h], [selectedArea.x, selectedArea.y + selectedArea.h]] as [number, number][]).map(([hx, hy], handle) => (
            <div
              key={handle}
              className="hotspot-edit-handle"
              data-handle={handle}
              style={{ left: `${hx * 100}%`, top: `${hy * 100}%` }}
              onPointerDown={(event) => startResize(selectedIndex, handle, event)}
            />
          ))}
          <div
            className="hotspot-edit-handle move"
            data-testid="hotspot-move-handle"
            style={{ left: `${(selectedArea.x + selectedArea.w / 2) * 100}%`, top: `${selectedArea.y * 100}%` }}
            onPointerDown={(event) => startMove(selectedIndex, event)}
          />
        </>
      )}
      {selectedIndex != null && selectedArea && selectedArea.kind === "polygon" && (
        <>
          {selectedArea.points.map((point: NormalizedPoint, pi: number) => (
            <div
              key={pi}
              className="hotspot-edit-handle point"
              data-point={pi}
              style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
              onPointerDown={(event) => startPointDrag(selectedIndex, pi, event)}
            />
          ))}
          <div
            className="hotspot-edit-handle move"
            data-testid="hotspot-move-handle"
            style={{
              left: `${(stampBounds({ kind: "polygon", points: selectedArea.points }).x + stampBounds({ kind: "polygon", points: selectedArea.points }).w / 2) * 100}%`,
              top: `${stampBounds({ kind: "polygon", points: selectedArea.points }).y * 100}%`,
            }}
            onPointerDown={(event) => startMove(selectedIndex, event)}
          />
        </>
      )}
      <div className="hotspot-toolbar hotspot-edit-control" role="toolbar" aria-label={t("hotspots.tools")} data-testid="hotspot-toolbar">
        <button type="button" aria-pressed={tool === "rect"} data-testid="hotspot-tool-rect" onClick={() => { select(step.id, listPrefix, null); setTool(tool === "rect" ? "select" : "rect"); }}>▭ {t("hotspots.toolRect")}</button>
        <button type="button" aria-pressed={tool === "free"} data-testid="hotspot-tool-free" onClick={() => { select(step.id, listPrefix, null); setTool(tool === "free" ? "select" : "free"); }}>✎ {t("hotspots.toolFree")}</button>
        {[...sprites.map((id) => ({ kind: "sprite", id })), ...insertIds.map((id) => ({ kind: "insert", id }))].map((item) => (
          <button key={`${item.kind}-${item.id}`} type="button" data-testid={`hotspot-tool-around-${item.id}`}
            onClick={() => create({ target: item.kind === "sprite" ? { kind: "sprite", character: item.id } : { kind: "insert", insert: item.id } })}>
            ◌ {t("hotspots.toolAround", { name: item.kind === "sprite" ? characterName(snapshot?.project ?? {}, item.id) : item.id })}
          </button>
        ))}
        <span className="hotspot-toolbar-gap" />
        <button type="button" aria-pressed={playerView} data-testid="hotspot-tool-player" onClick={() => { setTool("select"); useHotspotEdit.setState({ playerView: !playerView }); }}>◉ {t("hotspots.toolPlayer")}</button>
      </div>
    </div>
  );
}
