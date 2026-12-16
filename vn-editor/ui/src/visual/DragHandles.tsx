import type { RefObject } from "react";
import { t } from "../i18n";
import { RESIZE_HANDLES, useDragGesture } from "./useDragGesture";
import type { Rect, VisualLayout } from "./geometry";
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
  if (!active || !element || !hit || !layout || !(drag.canMove || drag.canResize)) return null;
  const style = {
    left: `${hit.rect.x * 100}%`,
    top: `${hit.rect.y * 100}%`,
    width: `${hit.rect.w * 100}%`,
    height: `${hit.rect.h * 100}%`,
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
      {drag.canMove && (
        <button
          type="button"
          className="small visual-reset-position"
          data-testid="visual-reset-position"
          style={{ left: `${hit.rect.x * 100}%`, top: `${hit.rect.y * 100}%` }}
          onClick={drag.resetPosition}
        >
          {t("visual.resetPosition")}
        </button>
      )}
      {drag.canResize &&
        RESIZE_HANDLES.map((handle) => (
          <div
            key={handle}
            className={`visual-resize-handle visual-handle-${handle}`}
            data-testid={`visual-handle-${handle}`}
            style={{
              left: `${(hit.rect.x + (handle.includes("e") ? hit.rect.w : handle.includes("w") ? 0 : hit.rect.w / 2)) * 100}%`,
              top: `${(hit.rect.y + (handle.includes("s") ? hit.rect.h : handle.includes("n") ? 0 : hit.rect.h / 2)) * 100}%`,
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
      {!drag.canResize && drag.canMove && <span className="visual-move-only">{t("visual.moveOnly")}</span>}
    </div>
  );
}
