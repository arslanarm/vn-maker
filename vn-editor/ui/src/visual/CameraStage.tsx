// The camera frame on the stage (design frame 09). While it is open the stage
// shows the whole picture (camera at 1×, a live patch) and the blue frame is
// what the player will see. Drag it to aim, drag a corner to zoom; arrows aim
// by 1% (Shift: 10%), + and − zoom. One drag is one undo step.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { getLocale, t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { aimText, cameraFrameRect, cameraOfStep, clampToView, moveFrame, nudgeCamera, USUAL_CAMERA, withCamera, zoomFromCorner, zoomText, type CameraValues, type Corner, type Size } from "./cameraFrame";
import { useEditor } from "../store";
import { visualStateAt } from "../scene/visual-state";
import { useStage } from "./stageSession";
import { pageY } from "./pageScroll";

const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
/** How often the stage is asked again to show the whole picture after it was
 * told to show the moment (the player may take a frame or two). */
const AIM_TRIES = 12;

type Drag = { kind: "move" } | { kind: "corner"; corner: Corner };

export function CameraStage({ camera, background, frame, revision, onChange }: {
  /** Where the step aims now. */
  camera: CameraValues;
  /** The background's own size; null fills the frame. */
  background: Size | null;
  /** The game's size (theme base width × height). */
  frame: Size;
  /** Changes each time the stage was told to show the moment again. */
  revision: unknown;
  /** `done` false: a draft during a drag (live); true: write it. */
  onChange: (camera: CameraValues, done: boolean) => void;
}) {
  useI18n();
  const client = useStage((state) => state.client);
  const view = useStage((state) => state.cameraView);
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<CameraValues | null>(null);
  const drag = useRef<{ kind: Drag; start: CameraValues; x: number; y: number; id: number; moved: boolean } | null>(null);
  const shown = draft ?? camera;
  const rect = cameraFrameRect(shown, background, frame);

  // Aiming shows the whole picture: patch the camera to 1× until the player
  // says it is there.
  useEffect(() => {
    if (view !== "aim" || !client) return;
    let stop = false;
    let timer = 0;
    const ensure = async (tries: number) => {
      if (stop || tries <= 0) return;
      await client.patch({ camera: { ...USUAL_CAMERA } });
      const answer = await client.elements();
      if (stop) return;
      const values = answer?.elements?.find((hit) => hit.id === "game.camera")?.values as Partial<CameraValues> | undefined;
      const whole = values && values.zoom === 1 && values.x === 0.5 && values.y === 0.5;
      if (!whole) timer = window.setTimeout(() => void ensure(tries - 1), 80);
    };
    void ensure(AIM_TRIES);
    return () => { stop = true; window.clearTimeout(timer); };
  }, [view, client, revision]);

  if (view !== "aim") return null;

  const toFrame = (clientX: number, clientY: number) => {
    const area = box.current!.getBoundingClientRect();
    return { x: ((clientX - area.left) / area.width) * frame.width, y: ((clientY - area.top) / area.height) * frame.height };
  };
  const start = (kind: Drag) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { kind, start: camera, x: event.clientX, y: pageY(event), id: event.pointerId, moved: false };
  };
  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const now = drag.current;
    if (!now || now.id !== event.pointerId || !box.current) return;
    const area = box.current.getBoundingClientRect();
    if (!now.moved && Math.hypot(event.clientX - now.x, pageY(event) - now.y) < 3) return;
    now.moved = true;
    const next = now.kind.kind === "move"
      ? moveFrame(now.start, ((event.clientX - now.x) / area.width) * frame.width, ((pageY(event) - now.y) / area.height) * frame.height, background, frame)
      : zoomFromCorner(now.start, now.kind.corner, toFrame(event.clientX, event.clientY), background, frame);
    setDraft(next);
    onChange(next, false);
  };
  const end = (event: ReactPointerEvent<HTMLElement>) => {
    const now = drag.current;
    if (!now || now.id !== event.pointerId) return;
    drag.current = null;
    if (now.moved && draft) onChange(draft, true);
    setDraft(null);
  };
  const key = (event: KeyboardEvent<HTMLButtonElement>) => {
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    let next: CameraValues | null = null;
    if (arrows[event.key]) next = nudgeCamera(camera, arrows[event.key][0], arrows[event.key][1], event.shiftKey, background, frame);
    else if (event.key === "+" || event.key === "=") next = clampToView({ ...camera, zoom: Math.round((camera.zoom + (event.shiftKey ? 1 : 0.25)) * 100) / 100 }, background, frame);
    else if (event.key === "-" || event.key === "_") next = clampToView({ ...camera, zoom: Math.round((camera.zoom - (event.shiftKey ? 1 : 0.25)) * 100) / 100 }, background, frame);
    if (!next) return;
    event.preventDefault();
    onChange({ zoom: Math.round(next.zoom * 100) / 100, x: next.x, y: next.y }, true);
  };
  const percent = (value: number, of: number) => `${(value / of) * 100}%`;
  const locale = getLocale();
  const label = t("camera.frame", { zoom: zoomText(shown.zoom, locale), x: aimText(shown.x, locale), y: aimText(shown.y, locale) });
  return (
    <div className="camera-stage" ref={box} data-testid="camera-stage" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <button
        type="button"
        className={`camera-frame${draft ? " dragging" : ""}`}
        data-testid="camera-frame"
        data-zoom={shown.zoom}
        data-x={shown.x}
        data-y={shown.y}
        aria-label={label}
        title={label}
        style={{ left: percent(rect.x, frame.width), top: percent(rect.y, frame.height), width: percent(rect.width, frame.width), height: percent(rect.height, frame.height) }}
        onPointerDown={start({ kind: "move" })}
        onKeyDown={key}
      >
        <span className={`camera-tag${rect.y / frame.height < 0.06 ? " inside" : ""}`}>{t("camera.endsHere")}</span>
        {CORNERS.map((corner) => (
          <i key={corner} className={`camera-corner ${corner}`} data-corner={corner} data-testid={`camera-corner-${corner}`} onPointerDown={start({ kind: "corner", corner })} />
        ))}
      </button>
    </div>
  );
}

/** The frame for camera step `stepId`, with the numbers it writes. */
export function CameraOnStage({ sceneId, stepId, revision }: { sceneId: string; stepId: string; revision: unknown }) {
  const snapshot = useEditor((state) => state.snapshot);
  const api = useEditor((state) => state.api);
  const before = useCameraBefore(sceneId, stepId);
  const scene = snapshot?.project.scenes[sceneId];
  const index = scene ? scene.steps.findIndex((item) => item.id === stepId) : -1;
  const step = index >= 0 ? scene!.steps[index] : undefined;
  const asset = scene && index >= 0
    ? [...scene.steps.slice(0, index + 1)].reverse().find((item) => item.type === "background")?.asset ?? null
    : null;
  const background = useImageSize(asset, api);
  const screen = (snapshot?.theme as { screen?: { base_width?: number; base_height?: number } } | null)?.screen;
  const frame = { width: Number(screen?.base_width ?? 1280), height: Number(screen?.base_height ?? 720) };
  if (!step || step.type !== "camera") return null;
  const camera = cameraOfStep(step, before);
  return (
    <CameraStage camera={camera} background={background} frame={frame} revision={revision}
      onChange={(next, done) => {
        if (!done) { useStage.setState({ cameraDraft: next }); return; }
        useStage.setState({ cameraDraft: null });
        writeCamera(sceneId, stepId, next);
      }} />
  );
}

/** Write the frame's numbers into the camera step: one undo step. */
export function writeCamera(sceneId: string, stepId: string, camera: CameraValues) {
  useEditor.getState().mutateProject((project) => {
    const scene = project.scenes[sceneId];
    if (!scene) return project;
    const steps = scene.steps.map((item) => (item.id === stepId && item.type === "camera" ? withCamera(item, camera) : item));
    return { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps } } };
  });
}

/** Where the camera was just before the step (the story's state there). */
export function useCameraBefore(sceneId: string, stepId: string): CameraValues | null {
  const project = useEditor((state) => state.snapshot?.project);
  const [before, setBefore] = useState<CameraValues | null>(null);
  useEffect(() => {
    let alive = true;
    const scene = project?.scenes[sceneId];
    const index = scene ? scene.steps.findIndex((item) => item.id === stepId) : -1;
    if (!project || index < 0) { setBefore(null); return; }
    if (index === 0) { setBefore(USUAL_CAMERA); return; }
    void visualStateAt(project, sceneId, index - 1)
      .then((state) => { if (alive) setBefore((state.visual.camera as CameraValues | undefined) ?? USUAL_CAMERA); })
      .catch(() => { if (alive) setBefore(USUAL_CAMERA); });
    return () => { alive = false; };
  }, [project, sceneId, stepId]);
  return before;
}

export function useImageSize(asset: string | null, api: { assetPreview: (path: string) => Promise<string | null> }): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useEffect(() => {
    let alive = true;
    setSize(null);
    if (!asset) return;
    void api.assetPreview(asset).then((url) => {
      if (!alive || !url) return;
      const image = new Image();
      image.onload = () => { if (alive && image.naturalWidth > 0) setSize({ width: image.naturalWidth, height: image.naturalHeight }); };
      image.src = url;
    });
    return () => { alive = false; };
  }, [asset, api]);
  return size;
}
