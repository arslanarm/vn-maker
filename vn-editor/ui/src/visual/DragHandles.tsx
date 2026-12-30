import { useEffect, useRef, useState, type RefObject } from "react";
import { t } from "../i18n";
import { RESIZE_HANDLES, useDragGesture } from "./useDragGesture";
import { shouldShowResizeHandles, type Rect, type VisualLayout } from "./geometry";
import type { DragElementHit, DragElementInfo } from "./overlayTypes";
import { positionIsDefault } from "./gesture";
import { useEditor } from "../store";

const place = (rect: Rect) => ({
  left: `${rect.x * 100}%`,
  top: `${rect.y * 100}%`,
  width: `${rect.w * 100}%`,
  height: `${rect.h * 100}%`,
});

/** Handles, snap guides, drag/resize gestures, keyboard nudge and Reset
 * position for the selected visual element (Wave 8 C-editor).
 * Mount inside A-editor's overlay over the same iframe stage. */
export function DragHandles({
  active,
  paused = false,
  element,
  hit,
  layout,
  others,
  iframeRef,
  clickThrough = false,
  showReset = true,
  grabOnly = false,
  onDraft,
  onCommit,
}: {
  active: boolean;
  /** The frames are not of the look of now: nothing to take hold of. A drag
   * already going on keeps its handle. */
  paused?: boolean;
  element: DragElementInfo | null;
  hit: DragElementHit | null;
  layout: VisualLayout | null;
  others: Rect[];
  iframeRef: RefObject<HTMLIFrameElement>;
  /** A press without movement stays a click for what is around. */
  clickThrough?: boolean;
  /** Off while a note offers its own way back (the quick bar's "Put back in the box"). */
  showReset?: boolean;
  /** Only the place to take hold of, for an element that is not selected. */
  grabOnly?: boolean;
  onDraft?: (patches: import("./gesture").ThemePatch[] | null) => void;
  /** Just before a finished drag is written to the theme. */
  onCommit?: (patches: import("./gesture").ThemePatch[]) => void;
}) {
  const drag = useDragGesture({ active, paused, element, hit, layout, others, iframeRef, onDraft, onCommit, clickThrough: clickThrough || grabOnly, keys: !grabOnly });
  const theme = useEditor((store) => store.snapshot?.theme);
  const moveRef = useRef<HTMLDivElement>(null);
  const [frameSize, setFrameSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const measure = () => {
      const box = iframeRef.current?.getBoundingClientRect();
      if (box) setFrameSize({ w: box.width, h: box.height });
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver !== "undefined" && iframeRef.current ? new ResizeObserver(measure) : null;
    // The stage around it too: a frame scaled down as a picture keeps its size.
    if (observer && iframeRef.current) {
      observer.observe(iframeRef.current);
      if (iframeRef.current.parentElement) observer.observe(iframeRef.current.parentElement);
    }
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [iframeRef, layout]);
  if (!active || !element || !hit || !layout || !(drag.canMove || drag.canResize)) return null;
  if (grabOnly) {
    if (paused && !drag.draftRect) return null;
    return (
      <div className="visual-drag-root">
        <div
          className={`visual-drag-move grab${drag.draftRect ? " dragged" : ""}`}
          style={place(drag.draftRect ?? hit.rect)}
          data-testid="visual-grab"
          data-element-id={element.id}
          onPointerDown={drag.startMove}
          onPointerMove={drag.update}
          onPointerUp={drag.finish}
          onPointerCancel={drag.cancel}
        />
      </div>
    );
  }
  if (paused && !drag.draftRect) {
    // The keys go on moving it: the frame that has the focus stays for them.
    if (!moveRef.current || document.activeElement !== moveRef.current) return null;
    return (
      <div className="visual-drag-root" data-element-id={element.id}>
        <div ref={moveRef} className="visual-drag-move" style={{ ...place(hit.rect), pointerEvents: "none" }} aria-label={t("visual.dragHint")} tabIndex={0} />
      </div>
    );
  }
  const rect = drag.draftRect ?? hit.rect;
  const cssW = frameSize.w > 0 ? rect.w * frameSize.w : rect.w * layout.viewport.w;
  const cssH = frameSize.h > 0 ? rect.h * frameSize.h : rect.h * layout.viewport.h;
  const showResize = shouldShowResizeHandles(drag.canResize, drag.resizing, cssW, cssH);
  return (
    <div className="visual-drag-root" data-testid="visual-drag-root" data-element-id={element.id}>
      {drag.canMove && (
        <div
          className="visual-drag-move"
          ref={moveRef}
          style={place(rect)}
          data-testid="visual-drag-move"
          aria-label={t("visual.dragHint")}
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
      {drag.canMove && showReset && !positionIsDefault(element, theme) && (
        <button
          type="button"
          className="small visual-reset-position"
          data-testid="visual-reset-position"
          style={{ right: 4, top: 4, left: "auto", transform: "none" }}
          // A click on the button is not a click on the stage under it: it
          // must not select what lies there once the button is gone.
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            drag.resetPosition();
          }}
        >
          {t("visual.resetPosition")}
        </button>
      )}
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
            aria-label={t("visual.resizeHint")}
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
      {drag.canMove && !drag.draftRect && (
        // One hint, by the element, while it is pointed at or focused: never a
        // second tooltip over it, and gone with the selection (QA F20).
        <span
          className={`visual-drag-hint${rect.y < 0.08 ? " below" : ""}`}
          style={{ left: `${(rect.x + rect.w) * 100}%`, top: `${(rect.y < 0.08 ? rect.y + rect.h : rect.y) * 100}%` }}
          data-testid="visual-drag-hint"
        >
          {!showResize && <span className="visual-move-only" data-testid="visual-move-only">{t("visual.moveOnly")}</span>}
          <span>{t("visual.dragHint")}</span>
        </span>
      )}
    </div>
  );
}
