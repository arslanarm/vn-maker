// The camera frame on the stage (design frame 09): the rectangle of the
// unzoomed picture that the player will see. Pure maths, the same as the
// player's `camera::clamp_to_view` and `world_to_screen`.

export type CameraValues = { zoom: number; x: number; y: number };
export type Size = { width: number; height: number };
/** A rectangle in game-frame pixels (the unzoomed stage). */
export type FrameRect = { x: number; y: number; width: number; height: number };
export type Corner = "nw" | "ne" | "sw" | "se";

export const CAMERA_ZOOM_MIN = 1;
export const CAMERA_ZOOM_MAX = 8;
export const USUAL_CAMERA: CameraValues = { zoom: 1, x: 0.5, y: 0.5 };

const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);

/** vn-core `clamp_camera`: zoom 1..8, focus 0..1. */
export function clampCamera(camera: CameraValues): CameraValues {
  return {
    zoom: Math.min(CAMERA_ZOOM_MAX, Math.max(CAMERA_ZOOM_MIN, finite(camera.zoom, 1))),
    x: Math.min(1, Math.max(0, finite(camera.x, 0.5))),
    y: Math.min(1, Math.max(0, finite(camera.y, 0.5))),
  };
}

/** The background as the player covers the frame with it. Without a
 * background the world is the frame. */
export function worldSize(background: Size | null, frame: Size): Size {
  if (!background || background.width <= 0 || background.height <= 0) return { ...frame };
  const cover = Math.max(frame.width / background.width, frame.height / background.height);
  return { width: background.width * cover, height: background.height * cover };
}

/** The player's `clamp_to_view`: the visible window stays inside the picture. */
export function clampToView(camera: CameraValues, background: Size | null, frame: Size): CameraValues {
  const clamped = clampCamera(camera);
  if (frame.width <= 0 || frame.height <= 0) return clamped;
  const world = worldSize(background, frame);
  const halfX = Math.min(0.5, Math.max(0, (0.5 * frame.width) / (world.width * clamped.zoom)));
  const halfY = Math.min(0.5, Math.max(0, (0.5 * frame.height) / (world.height * clamped.zoom)));
  return {
    zoom: clamped.zoom,
    x: Math.min(1 - halfX, Math.max(halfX, clamped.x)),
    y: Math.min(1 - halfY, Math.max(halfY, clamped.y)),
  };
}

/** Where the player's view lies on the unzoomed stage. */
export function cameraFrameRect(camera: CameraValues, background: Size | null, frame: Size): FrameRect {
  const view = clampToView(camera, background, frame);
  const world = worldSize(background, frame);
  const width = frame.width / view.zoom;
  const height = frame.height / view.zoom;
  const centreX = frame.width / 2 + (view.x - 0.5) * world.width;
  const centreY = frame.height / 2 + (view.y - 0.5) * world.height;
  return { x: centreX - width / 2, y: centreY - height / 2, width, height };
}

const round = (value: number, places: number) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};

/** The camera that shows `rect`, kept within the limits and the picture.
 * Values are rounded so a drag writes tidy numbers. */
export function cameraFromFrameRect(rect: FrameRect, background: Size | null, frame: Size): CameraValues {
  const world = worldSize(background, frame);
  const zoom = rect.width > 0 ? frame.width / rect.width : 1;
  const centreX = rect.x + rect.width / 2;
  const centreY = rect.y + rect.height / 2;
  const camera = clampToView(
    { zoom, x: 0.5 + (centreX - frame.width / 2) / world.width, y: 0.5 + (centreY - frame.height / 2) / world.height },
    background,
    frame,
  );
  return tidyCamera(camera, background, frame);
}

/** Round toward the middle so a rounded number never leaves the limits. */
const inward = (value: number, places: number) => {
  const scale = 10 ** places;
  const scaled = value * scale;
  // Ignore float noise (0.34 * 1000 = 340.00000000000006).
  const near = Math.round(scaled);
  if (Math.abs(scaled - near) < 1e-6) return near / scale;
  return (value < 0.5 ? Math.ceil(scaled) : Math.floor(scaled)) / scale;
};

/** Tidy numbers (zoom 2 places, aim 3) that stay inside the view's limits,
 * so the story check never warns that a drag's camera may be clamped. */
export function tidyCamera(camera: CameraValues, background: Size | null, frame: Size): CameraValues {
  const zoom = round(clampCamera(camera).zoom, 2);
  const view = clampToView({ ...camera, zoom }, background, frame);
  return { zoom, x: inward(view.x, 3), y: inward(view.y, 3) };
}

/** Dragging the frame by (dx, dy) pixels aims the camera. */
export function moveFrame(start: CameraValues, dx: number, dy: number, background: Size | null, frame: Size): CameraValues {
  const rect = cameraFrameRect(start, background, frame);
  return cameraFromFrameRect({ ...rect, x: rect.x + dx, y: rect.y + dy }, background, frame);
}

/** Dragging a corner zooms: the opposite corner stays, the frame keeps the
 * game's shape, and it is never smaller than 1/8 nor larger than the frame. */
export function zoomFromCorner(
  start: CameraValues,
  corner: Corner,
  pointer: { x: number; y: number },
  background: Size | null,
  frame: Size,
): CameraValues {
  const rect = cameraFrameRect(start, background, frame);
  const aspect = frame.width / frame.height;
  const anchorX = corner === "nw" || corner === "sw" ? rect.x + rect.width : rect.x;
  const anchorY = corner === "nw" || corner === "ne" ? rect.y + rect.height : rect.y;
  // The larger of the two pointer distances decides, so the frame follows
  // the pointer whichever way it is pulled.
  const wanted = Math.max(Math.abs(pointer.x - anchorX), Math.abs(pointer.y - anchorY) * aspect);
  const width = Math.min(frame.width, Math.max(frame.width / CAMERA_ZOOM_MAX, wanted));
  const height = width / aspect;
  const x = corner === "nw" || corner === "sw" ? anchorX - width : anchorX;
  const y = corner === "nw" || corner === "ne" ? anchorY - height : anchorY;
  return cameraFromFrameRect({ x, y, width, height }, background, frame);
}

/** Arrow keys: 1% of the picture, or 10% with Shift. */
export function nudgeCamera(start: CameraValues, dx: number, dy: number, big: boolean, background: Size | null, frame: Size): CameraValues {
  const step = big ? 0.1 : 0.01;
  return tidyCamera({ zoom: start.zoom, x: start.x + dx * step, y: start.y + dy * step }, background, frame);
}

/** What a camera step aims at: its own numbers over where the camera was
 * (vn-core: an absent field keeps the current value). */
export function cameraOfStep(step: { zoom?: number | null; x?: number | null; y?: number | null }, before: CameraValues | null | undefined): CameraValues {
  const was = before ?? USUAL_CAMERA;
  return clampCamera({ zoom: step.zoom ?? was.zoom, x: step.x ?? was.x, y: step.y ?? was.y });
}

/** The step with the frame's numbers written in. */
export function withCamera<T extends object>(step: T, camera: CameraValues): T {
  return { ...step, zoom: camera.zoom, x: camera.x, y: camera.y };
}

/** "×1.75" for the zoom, "40.5%" for an aim number, in the language's own
 * decimal mark (×1,75 / 40,5% in Russian). */
function localeNumber(value: number, locale: string, maxFractionDigits: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: maxFractionDigits, useGrouping: false }).format(value);
}
export function zoomText(zoom: number, locale = "en"): string {
  return `×${localeNumber(Math.round(zoom * 100) / 100, locale, 2)}`;
}
export function aimText(value: number, locale = "en"): string {
  return `${localeNumber(Math.round(value * 1000) / 10, locale, 1)}%`;
}

export type FramePoint = { x: number; y: number };

/** A point on the picture (0..1 of the background: how hotspot zones are
 * stored) -> where the game shows it, as 0..1 of the frame. The player's
 * `hotspots::world_to_screen`: the clamped camera over the covering picture. */
export function backgroundToFrame(point: FramePoint, camera: CameraValues, background: Size | null, frame: Size): FramePoint {
  if (frame.width <= 0 || frame.height <= 0) return { ...point };
  const view = clampToView(camera, background, frame);
  const world = worldSize(background, frame);
  return {
    x: (frame.width / 2 + (point.x - view.x) * world.width * view.zoom) / frame.width,
    y: (frame.height / 2 + (point.y - view.y) * world.height * view.zoom) / frame.height,
  };
}

/** The other way: a pointer at 0..1 of the frame -> the picture point under
 * it, which is what a zone stores. */
export function frameToBackground(point: FramePoint, camera: CameraValues, background: Size | null, frame: Size): FramePoint {
  if (frame.width <= 0 || frame.height <= 0) return { ...point };
  const view = clampToView(camera, background, frame);
  const world = worldSize(background, frame);
  return {
    x: view.x + ((point.x - 0.5) * frame.width) / (world.width * view.zoom),
    y: view.y + ((point.y - 0.5) * frame.height) / (world.height * view.zoom),
  };
}
