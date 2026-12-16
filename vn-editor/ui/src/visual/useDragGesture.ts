import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { Rect, ResizeHandle, VisualLayout } from "./geometry";
import type { SnapGuide } from "./snap";
import { RESIZE_HANDLES } from "./geometry";
import { snapMove, snapResize, thresholdInCanvas } from "./snap";
import { applyThemePatches, commitThemePatches, movePatch, nudgePatch, resetMovePatches, resizePatch, type ThemePatch } from "./gesture";
import { useEditor } from "../store";
import type { DragElementHit, DragElementInfo } from "./overlayTypes";
import { normalizedToCanvas } from "./overlayTypes";

export interface DragGestureOptions {
  active: boolean;
  element: DragElementInfo | null;
  hit: DragElementHit | null;
  layout: VisualLayout | null;
  others: Rect[];
  iframeRef: RefObject<HTMLIFrameElement>;
  onDraft?: (patches: ThemePatch[] | null) => void;
  onGuides?: (guides: SnapGuide[]) => void;
}

interface Gesture {
  kind: "move" | "resize";
  handle?: ResizeHandle;
  start: Rect;
  pointerId: number;
  moved: boolean;
}

/** Pointer drag/resize + keyboard nudge controller for the selected element. */
export function useDragGesture(options: DragGestureOptions) {
  const { active, element, hit, layout, others, iframeRef, onDraft, onGuides } = options;
  const layoutPx = useMemo<VisualLayout | null>(() => {
    if (!layout) return null;
    return {
      ...layout,
      area: {
        x: layout.area.x * layout.viewport.w,
        y: layout.area.y * layout.viewport.h,
        w: layout.area.w * layout.viewport.w,
        h: layout.area.h * layout.viewport.h,
      },
    };
  }, [layout]);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const gesture = useRef<Gesture | null>(null);
  const nudgeGroup = useRef<{ open: boolean; original: unknown; timer?: number }>({ open: false, original: null });

  const canMove = Boolean(element && hit && element.move_fields.some((field) => !field.planned));
  const canResize = Boolean(element && hit && element.resize_fields.some((field) => !field.planned));

  function start(kind: "move" | "resize", event: ReactPointerEvent, handle?: ResizeHandle) {
    if (!active || !element || !hit || !layout || !layoutPx) return;
    if ((kind === "move" && !canMove) || (kind === "resize" && !canResize)) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      kind,
      handle,
      start: normalizedToCanvas(hit.rect, layoutPx!),
      pointerId: event.pointerId,
      moved: false,
    };
  }

  function update(event: ReactPointerEvent) {
    const current = gesture.current;
    if (!current || !element || !layout || !iframeRef.current) return;
    const box = iframeRef.current.getBoundingClientRect();
    const rawDelta = {
      x: (event.clientX - event.clientX + (event.movementX || 0)) * (layout.viewport.w / Math.max(1, box.width)),
      y: (event.movementY || 0) * (layout.viewport.h / Math.max(1, box.height)),
    };
    // Use accumulated client delta from the gesture start for stable snapping.
    const startClient = (current as Gesture & { clientX?: number; clientY?: number }).clientX;
    if (startClient === undefined) {
      (current as Gesture & { clientX?: number; clientY?: number }).clientX = event.clientX - rawDelta.x;
      (current as Gesture & { clientX?: number; clientY?: number }).clientY = event.clientY - rawDelta.y;
    }
    const sx = (current as Gesture & { clientX: number }).clientX;
    const sy = (current as Gesture & { clientY: number }).clientY;
    const delta = {
      x: (event.clientX - sx) * (layout.viewport.w / Math.max(1, box.width)),
      y: (event.clientY - sy) * (layout.viewport.h / Math.max(1, box.height)),
    };
    const baseOptions = {
      threshold: thresholdInCanvas(6, layoutPx!, { w: box.width, h: box.height }),
      gridStep: 8,
      disabled: event.altKey,
      lockAxis: event.shiftKey ? (Math.abs(delta.x) >= Math.abs(delta.y) ? ("x" as const) : ("y" as const)) : null,
      others,
    };
    let rect: Rect;
    let patches: ThemePatch[] | null;
    if (current.kind === "move") {
      const result = snapMove(current.start, delta, layoutPx!, baseOptions);
      rect = result.rect;
      setGuides(result.guides);
      onGuides?.(result.guides);
      patches = movePatch(element, rect, layoutPx!);
    } else {
      const result = snapResize(current.start, current.handle!, delta, layoutPx!, { ...baseOptions, minWidth: 8, minHeight: 8 });
      rect = result.rect;
      setGuides(result.guides);
      onGuides?.(result.guides);
      patches = resizePatch(element, current.start, rect, layoutPx!, useEditor.getState().snapshot?.theme ?? {});
    }
    current.moved = true;
    (current as Gesture & { lastPatches?: ThemePatch[] }).lastPatches = patches ?? undefined;
    if (patches) onDraft?.(patches);
  }

  function finish(event: ReactPointerEvent) {
    const current = gesture.current;
    if (!current || !element) return;
    gesture.current = null;
    setGuides([]);
    onGuides?.([]);
    if (current.moved) {
      const patches = (current as Gesture & { lastPatches?: ThemePatch[] }).lastPatches;
      if (patches) {
        const theme = useEditor.getState().snapshot?.theme;
        if (theme) commitThemePatches(useEditor.getState(), patches);
      }
    }
    onDraft?.(null);
    void event;
  }

  function cancel() {
    gesture.current = null;
    setGuides([]);
    onGuides?.([]);
    onDraft?.(null);
  }

  function resetPosition() {
    if (!element) return;
    const theme = useEditor.getState().snapshot?.theme;
    if (!theme) return;
    const patches = resetMovePatches(element, theme);
    if (patches.length > 0) commitThemePatches(useEditor.getState(), patches);
  }

  useEffect(() => {
    if (!active || !element || !hit || !layout || !layoutPx) return;
    if (!canMove) return;
    function isTyping(target: EventTarget | null): boolean {
      const el = target as HTMLElement | null;
      return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable));
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const store = useEditor.getState();
      const theme = store.snapshot?.theme;
      if (!theme) return;
      if (!nudgeGroup.current.open) {
        nudgeGroup.current.open = true;
        nudgeGroup.current.original = theme;
        store.beginHistoryGroup();
      }
      const patches = nudgePatch(element, normalizedToCanvas(hit.rect, layoutPx!), event.key, event.shiftKey, layoutPx!, theme);
      if (patches) {
        const next = applyThemePatches(theme, patches);
        store.updateTheme(next);
      }
      if (nudgeGroup.current.timer) window.clearTimeout(nudgeGroup.current.timer);
      nudgeGroup.current.timer = window.setTimeout(closeNudge, 600);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) closeNudge();
    };
    function closeNudge() {
      if (!nudgeGroup.current.open) return;
      nudgeGroup.current.open = false;
      if (nudgeGroup.current.timer) window.clearTimeout(nudgeGroup.current.timer);
      useEditor.getState().endHistoryGroup();
    }
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      closeNudge();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [active, element, hit, layout, canMove]);

  return {
    canMove,
    canResize,
    guides,
    startMove: (event: ReactPointerEvent) => start("move", event),
    startResize: (handle: ResizeHandle, event: ReactPointerEvent) => start("resize", event, handle),
    update,
    finish,
    cancel,
    resetPosition,
  };
}

export { RESIZE_HANDLES };
