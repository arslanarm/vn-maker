import { useEffect, useState, type RefObject } from "react";
import { t } from "../i18n";
import { RESIZE_HANDLES, useDragGesture } from "./useDragGesture";
import { shouldShowResizeHandles, type Rect, type VisualLayout } from "./geometry";
import type { DragElementHit, DragElementInfo } from "./overlayTypes";

/** Handles, snap guides, drag/resize gestures, keyboard nudge and Reset
 * position for the selected visual element (Wave 8 C-editor).
 * Mount inside A-editor's overlay over the same iframe stage. */
export function DragHandles({
  active,
  element,
  hit,
  layout,
  others,
  iframeRef,
  onDraft,
}: {
  active: boolean;
  element: DragElementInfo | null;
  hit: DragElementHit | null;
  layout: VisualLayout | null;
  others: Rect[];
  iframeRef: RefObject<HTMLIFrameElement>;
  onDraft?: (patches: import("./gesture").ThemePatch[] | null) => void;
}) {
  const drag = useDragGesture({ active, element, hit, layout, others, iframeRef, onDraft });
  const [frameSize, setFrameSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const measure = () => {
      const box = iframeRef.current?.getBoundingClientRect();
      if (box) setFrameSize({ w: box.width, h: box.height });
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver !== "undefined" && iframeRef.current ? new ResizeObserver(measure) : null;
    if (observer && iframeRef.current) observer.observe(iframeRef.current);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [iframeRef, layout]);
  if (!active || !element || !hit || !layout || !(drag.canMove || drag.canResize)) return null;
  const rect = drag.draftRect ?? hit.rect;
  const cssW = frameSize.w > 0 ? rect.w * frameSize.w : rect.w * layout.viewport.w;
  const cssH = frameSize.h > 0 ? rect.h * frameSize.h : rect.h * layout.viewport.h;
  const showResize = shouldShowResizeHandles(drag.canResize, drag.resizing, cssW, cssH);
  const style = {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.w * 100}%`,
    height: `${rect.h * 100}%`,
  };
  return (
    <div className="visual-drag-root" data-testid="visual-drag-root" data-element-id={element.id}>
      {drag.canMove && (
        <div
          className="visual-drag-move"
          style={style}
          data-testid="visual-drag-move"
          title={t("visual.dragHint")}
          onPointerDown={drag.startMove}
          onPointerMove={drag.update}
          onPointerUp={drag.finish}
          onPointerCancel={drag.cancel}
          onKeyDown={(event) => {
            if (event.key === "Escape") drag.cancel();
          }}
          tabIndex={0}
        />
      )}
      {drag.canMove && (() => {
        const resetBelow = rect.y + rect.h <= 0.82;
        return (
          <button
            type="button"
            className="small visual-reset-position"
            data-testid="visual-reset-position"
            style={{
              left: `${(rect.x + rect.w) * 100}%`,
              top: `${(resetBelow ? rect.y + rect.h : rect.y) * 100}%`,
              transform: resetBelow ? "translate(-100%, 0)" : undefined,
            }}
            onClick={drag.resetPosition}
          >
            {t("visual.resetPosition")}
          </button>
        );
      })()}
      {showResize &&
        RESIZE_HANDLES.map((handle) => (
          <div
            key={handle}
            className={`visual-resize-handle visual-handle-${handle}`}
            data-testid={`visual-handle-${handle}`}
            style={{
              left: `${(rect.x + (handle.includes("e") ? rect.w : handle.includes("w") ? 0 : rect.w / 2)) * 100}%`,
              top: `${(rect.y + (handle.includes("s") ? rect.h : handle.includes("n") ? 0 : rect.h / 2)) * 100}%`,
            }}
            title={t("visual.resizeHint")}
            onPointerDown={(event) => drag.startResize(handle, event)}
            onPointerMove={drag.update}
            onPointerUp={drag.finish}
            onPointerCancel={drag.cancel}
          />
        ))}
      {drag.guides.map((guide, index) => (
        <div
          key={`${guide.axis}-${guide.position}-${index}`}
          className={`visual-snap-guide ${guide.axis === "x" ? "vertical" : "horizontal"} kind-${guide.kind}`}
          data-testid={`visual-snap-guide-${guide.axis}`}
          style={
            guide.axis === "x"
              ? { left: `${(guide.position / layout.viewport.w) * 100}%` }
              : { top: `${(guide.position / layout.viewport.h) * 100}%` }
          }
        />
      ))}
      {!showResize && drag.canMove && (
        <span className="visual-move-only" data-testid="visual-move-only">{t("visual.moveOnly")}</span>
      )}
    </div>
  );
}
