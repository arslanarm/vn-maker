// The camera transform between the stored zone coordinates (0..1 of the
// background picture, `spec/hotspots`) and the game frame the artist draws
// on. The maths is the player's (`visual/cameraFrame.ts`); this only gathers
// its inputs: the stage's shape, the camera and the picture's size.
import { useEffect, useMemo, useState, type RefObject } from "react";
import { useEditor } from "../store";
import type { VisualStateAt } from "./visual-state";
import { backgroundToFrame, frameToBackground, USUAL_CAMERA, type CameraValues, type Size } from "../visual/cameraFrame";
import { useImageSize } from "../visual/CameraStage";
import { SAME_SPACE, type ZoneSpace } from "./hotspot-geometry";

/** The mapping for one camera, picture and frame. */
export function zoneSpace(camera: CameraValues | null | undefined, background: Size | null, frame: Size | null): ZoneSpace {
  if (!frame || frame.width <= 0 || frame.height <= 0) return SAME_SPACE;
  const view = camera ?? USUAL_CAMERA;
  return {
    toFrame: (point) => backgroundToFrame(point, view, background, frame),
    toPicture: (point) => frameToBackground(point, view, background, frame),
  };
}

/** The picture a still shows: an animated background's first frame. */
export function backgroundPicture(stateAt: VisualStateAt | null): string | null {
  const background = stateAt?.visual.background ?? null;
  if (!background) return null;
  if (background.endsWith(".anim.json")) return stateAt?.animations?.[background]?.frames?.[0] ?? null;
  return background;
}

function useElementSize(ref: RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      setSize((was) => (was && was.width === box.width && was.height === box.height ? was : { width: box.width, height: box.height }));
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => observer?.disconnect();
  });
  return size;
}

/** The zone space of the shown step (view camera and background included,
 * as the preview draws them). */
export function useZoneSpace(stateAt: VisualStateAt | null, stage: RefObject<HTMLElement | null>): ZoneSpace & { ready: boolean } {
  const api = useEditor((state) => state.api);
  const picture = backgroundPicture(stateAt);
  const background = useImageSize(picture, api);
  const frame = useElementSize(stage);
  const camera = stateAt?.visual.camera ?? null;
  const key = `${camera?.zoom},${camera?.x},${camera?.y},${background?.width}x${background?.height},${frame?.width}x${frame?.height}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ ...zoneSpace(camera, background, frame), ready: Boolean(frame) && (!picture || Boolean(background)) }), [key, picture]);
}
