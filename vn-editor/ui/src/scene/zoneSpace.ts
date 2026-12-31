// The camera transform between the stored zone coordinates (0..1 of the
// background picture, `spec/hotspots`) and the game frame the artist draws
// on. The maths is the player's (`visual/cameraFrame.ts`, via
// `hotspot-geometry.zoneSpace`); this gathers its inputs for the shown step:
// the stage's shape, the camera and the picture's size.
//
// The camera and picture come from vn-core's own state at the step (what the
// game has when it checks a click there), with the shown view's camera and
// background on top, like the preview and like `Story::switch_view`. The
// overlay works them out itself so a preview that cannot start yet (a new
// hotspots step with no zone is a problem) never leaves it without a camera.
import { useEffect, useMemo, useState, type RefObject } from "react";
import { useEditor } from "../store";
import { visualStateAt, type VisualStateAt } from "./visual-state";
import { LEAD_IN_MIDDLES, leadInChain } from "./leadIn";
import { playerLeadInVersion } from "../visual/playerLeadInSupport";
import type { CameraValues, Size } from "../visual/cameraFrame";
import { useImageSize } from "../visual/CameraStage";
import { zoneSpace, type ZoneSpace } from "./hotspot-geometry";

type ZoneView = { background?: string | null; camera?: CameraValues | null };

/** The picture a still shows: an animated background's first frame. */
export function backgroundPicture(background: string | null | undefined, animations: VisualStateAt["animations"]): string | null {
  if (!background) return null;
  if (background.endsWith(".anim.json")) return animations?.[background]?.frames?.[0] ?? null;
  return background;
}

/** The camera and picture the game has at the step, for the shown view. */
export function zoneVisual(state: Pick<VisualStateAt, "visual" | "animations">, view: ZoneView | null | undefined): { camera: CameraValues | null; picture: string | null } {
  const background = view?.background ?? state.visual.background ?? null;
  return {
    camera: view?.camera ?? state.visual.camera ?? null,
    picture: backgroundPicture(background, state.animations),
  };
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

/** The zone space of step `stepIndex` of `sceneId`, view `view`. `ready`
 * once the camera, the picture's size and the stage's size are known. */
export function useZoneSpace(sceneId: string, stepIndex: number, view: ZoneView | null | undefined, stage: RefObject<HTMLElement | null>): ZoneSpace & { ready: boolean } {
  const api = useEditor((state) => state.api);
  const project = useEditor((state) => state.snapshot?.project);
  const [found, setFound] = useState<{ key: string; camera: CameraValues | null; picture: string | null } | null>(null);
  const viewKey = JSON.stringify([view?.background ?? null, view?.camera ?? null]);
  const key = `${sceneId}\u0000${stepIndex}\u0000${viewKey}`;
  useEffect(() => {
    let alive = true;
    if (!project?.scenes?.[sceneId]) return;
    void visualStateAt(project, sceneId, stepIndex, leadInChain(project, sceneId, playerLeadInVersion() || LEAD_IN_MIDDLES))
      .then((state) => { if (alive) setFound({ key, ...zoneVisual(state, view) }); })
      .catch(() => { if (alive) setFound({ key, camera: view?.camera ?? null, picture: backgroundPicture(view?.background, undefined) }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, key]);
  const current = found?.key === key ? found : null;
  const background = useImageSize(current?.picture ?? null, api);
  const frame = useElementSize(stage);
  const camera = current?.camera ?? null;
  const ready = Boolean(current) && Boolean(frame) && (!current?.picture || Boolean(background));
  const memo = `${camera?.zoom},${camera?.x},${camera?.y},${background?.width}x${background?.height},${frame?.width}x${frame?.height},${ready}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ ...zoneSpace(camera, background, frame), ready }), [memo]);
}
