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
  clientX: number;
  clientY: number;
  capture: HTMLElement | null;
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
  const [draftRect, setDraftRect] = useState<Rect | null>(null);
  const [resizing, setResizing] = useState(false);
  const gesture = useRef<Gesture | null>(null);
  const nudgeGroup = useRef<{ open: boolean; original: unknown; timer?: number }>({ open: false, original: null });

  const canMove = Boolean(element && hit && element.move_fields.length > 0);
  const canResize = Boolean(element && hit && element.resize_fields.length > 0);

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
      clientX: event.clientX,
      clientY: event.clientY,
      capture: event.currentTarget as HTMLElement,
      moved: false,
    };
    setDraftRect(hit.rect);
    setResizing(kind === "resize");
  }

  function update(event: ReactPointerEvent) {
    const current = gesture.current;
    if (!current || !element || !layout || !layoutPx || !iframeRef.current) return;
    const box = iframeRef.current.getBoundingClientRect();
    const delta = {
      x: (event.clientX - current.clientX) * (layout.viewport.w / Math.max(1, box.width)),
      y: (event.clientY - current.clientY) * (layout.viewport.h / Math.max(1, box.height)),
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
    setDraftRect({
      x: rect.x / layout.viewport.w,
      y: rect.y / layout.viewport.h,
      w: rect.w / layout.viewport.w,
      h: rect.h / layout.viewport.h,
    });
    if (patches) onDraft?.(patches);
  }

  function swallowNextClick() {
    let timer: number | undefined;
    const cleanup = () => {
      window.removeEventListener("click", swallow, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      if (timer !== undefined) window.clearTimeout(timer);
    };
    const swallow = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      cleanup();
    };
    const onPointerUp = () => {
      // The click event follows pointerup in the same task; remove the guard
      // on the next task so an Escape-cancel before mouseup still swallows it.
      window.removeEventListener("pointerup", onPointerUp, true);
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(cleanup, 0);
    };
    window.addEventListener("click", swallow, true);
    window.addEventListener("pointerup", onPointerUp, true);
    timer = window.setTimeout(cleanup, 1000);
  }

  function finish(event: ReactPointerEvent) {
    const current = gesture.current;
    if (!current || !element) return;
    gesture.current = null;
    swallowNextClick();
    setGuides([]);
    setDraftRect(null);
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
    const current = gesture.current;
    if (current) swallowNextClick();
    if (current?.capture) {
      try {
        current.capture.releasePointerCapture(current.pointerId);
      } catch {
        // capture may already be released by the browser
      }
    }
    gesture.current = null;
    setGuides([]);
    setDraftRect(null);
    setResizing(false);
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
    if (!canMove && !canResize) return;
    function isTyping(target: EventTarget | null): boolean {
      const el = target as HTMLElement | null;
      return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable));
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && gesture.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        event.stopPropagation();
        cancel();
        return;
      }
      if (gesture.current || !canMove || isTyping(event.target)) return;
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== "function" || !target.closest(".visual-overlay")) return;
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
  }, [active, element, hit, layout, canMove, canResize]);

  return {
    canMove,
    canResize,
    guides,
    draftRect,
    resizing,
    startMove: (event: ReactPointerEvent) => start("move", event),
    startResize: (handle: ResizeHandle, event: ReactPointerEvent) => start("resize", event, handle),
    update,
    finish,
    cancel,
    resetPosition,
  };
}

export { RESIZE_HANDLES };
