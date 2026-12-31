import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { swallowNextClick } from "./clickGuard";
import type { Rect, ResizeHandle, VisualLayout } from "./geometry";
import type { SnapGuide } from "./snap";
import { RESIZE_HANDLES } from "./geometry";
import { snapMove, snapResize, thresholdInCanvas } from "./snap";
import { applyThemePatches, commitThemePatches, movePatch, nudgePatch, placeRectOf, positionIsDefault, resetMovePatches, resizePatch, roomLayout, type ThemePatch } from "./gesture";
import { useEditor } from "../store";
import type { DragElementHit, DragElementInfo } from "./overlayTypes";
import { normalizedToCanvas } from "./overlayTypes";
import { pageY } from "./pageScroll";

export interface DragGestureOptions {
  active: boolean;
  /** `hit` is not of the theme of now. */
  paused?: boolean;
  element: DragElementInfo | null;
  hit: DragElementHit | null;
  layout: VisualLayout | null;
  others: Rect[];
  iframeRef: RefObject<HTMLIFrameElement>;
  clickThrough?: boolean;
  /** Off for an element that is dragged without being selected: the arrow keys
   * move the selected one. */
  keys?: boolean;
  onDraft?: (patches: ThemePatch[] | null) => void;
  /** Just before a finished drag is written to the theme. */
  onCommit?: (patches: ThemePatch[]) => void;
  onGuides?: (guides: SnapGuide[]) => void;
}

interface Gesture {
  kind: "move" | "resize";
  handle?: ResizeHandle;
  start: Rect;
  /** The element's frame as it was taken, in window fractions. */
  taken: Rect;
  /** Layout box at the start when the player sent one (`place_rect`). */
  place: Rect | null;
  /** The part of the screen its position is counted in (`room_rect`). */
  room: Rect | null;
  pointerId: number;
  clientX: number;
  clientY: number;
  capture: HTMLElement | null;
  moved: boolean;
}

/** Pointer drag/resize + keyboard nudge controller for the selected element. */
export function useDragGesture(options: DragGestureOptions) {
  const { active, paused = false, element, hit, layout, others, iframeRef, onDraft, onCommit, onGuides, clickThrough = false, keys = true } = options;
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
      taken: hit.rect,
      place: hit.place_rect ? normalizedToCanvas(hit.place_rect, layoutPx!) : null,
      room: hit.room_rect ? normalizedToCanvas(hit.room_rect, layoutPx!) : null,
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: pageY(event),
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
    if (!current.moved && event.clientX === current.clientX && pageY(event) === current.clientY) return;
    const delta = {
      x: (event.clientX - current.clientX) * (layout.viewport.w / Math.max(1, box.width)),
      y: (pageY(event) - current.clientY) * (layout.viewport.h / Math.max(1, box.height)),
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
      patches = movePatch(element, placeRectOf(rect, current.start, current.place), roomLayout(layoutPx, current.room));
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


  function finish(event: ReactPointerEvent) {
    const current = gesture.current;
    if (!current || !element) return;
    gesture.current = null;
    const still = event.clientX === current.clientX && pageY(event) === current.clientY;
    if (!clickThrough || !still) swallowNextClick();
    setGuides([]);
    setDraftRect(null);
    onGuides?.([]);
    if (current.moved) {
      const patches = (current as Gesture & { lastPatches?: ThemePatch[] }).lastPatches;
      if (patches) {
        const theme = useEditor.getState().snapshot?.theme;
        if (theme) {
          onCommit?.(patches);
          commitThemePatches(useEditor.getState(), patches);
        }
      }
    }
    onDraft?.(null);
    void event;
  }

  function cancel() {
    const current = gesture.current;
    if (current) swallowNextClick({ waitForPointerUp: true });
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

  // The element turned out to be somewhere else than where the drag took it:
  // going on would write a wrong place.
  useEffect(() => {
    const current = gesture.current;
    if (!current || !hit || !layout) return;
    const off = (key: "x" | "y" | "w" | "h", size: number) => Math.abs(hit.rect[key] - current.taken[key]) * size > 0.5;
    const { w, h } = layout.viewport;
    if (off("x", w) || off("w", w) || off("y", h) || off("h", h)) cancel();
  }, [hit, layout]);

  // The keys keep one listener while the element is selected: every step brings
  // new frames, and steps in a row are one undo step.
  const now = useRef({ paused, element, hit, layoutPx, canMove });
  now.current = { paused, element, hit, layoutPx, canMove };
  const listens = keys && active && Boolean(element && hit && layoutPx) && (canMove || canResize);
  const elementId = element?.id;
  useEffect(() => {
    if (!listens) return;
    function isTyping(target: EventTarget | null): boolean {
      const el = target as HTMLElement | null;
      return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable));
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const { paused, element, hit, layoutPx, canMove } = now.current;
      if (!element || !hit || !layoutPx) return;
      if (event.key === "Escape" && gesture.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        event.stopPropagation();
        cancel();
        return;
      }
      if (gesture.current || !canMove || isTyping(event.target)) return;
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== "function" || !target.closest(".visual-overlay, .stage-overlay")) return;
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const store = useEditor.getState();
      const theme = store.snapshot?.theme;
      if (!theme) return;
      // A saved place is moved on from itself; without one the first step
      // starts from the frame, so it waits for the right one.
      if (paused && positionIsDefault(element, theme)) return;
      if (!nudgeGroup.current.open) {
        nudgeGroup.current.open = true;
        nudgeGroup.current.original = theme;
        store.beginHistoryGroup();
      }
      const patches = nudgePatch(element, normalizedToCanvas(hit.place_rect ?? hit.rect, layoutPx!), event.key, event.shiftKey, roomLayout(layoutPx, hit.room_rect && normalizedToCanvas(hit.room_rect, layoutPx)), theme);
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
  }, [listens, elementId]);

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
