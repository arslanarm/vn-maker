/** Characters on the stage: between what the artist sees (the drawing without
 * its transparent border) and what the format stores (x, y of the bottom centre
 * of the whole picture, and one scale). Pure: no DOM, no store.
 *
 * `rect` and `visible` are the player's, as fractions of the screen and with
 * the camera already applied. Placement is in fractions of the game stage. */
import type { Point, Rect } from "./geometry";
import {
  SPRITE_DEFAULT_SCALE,
  SPRITE_DEFAULT_Y,
  SPRITE_SCALE_MIN,
  SPRITE_X_MAX,
  SPRITE_X_MIN,
  SPRITE_Y_MAX,
  SPRITE_Y_MIN,
} from "../scene/spriteLimits";

export interface Placement {
  x: number;
  y: number;
  scale: number;
}

export interface SpriteBox {
  placement: Placement;
  rect: Rect;
  /** Null when the player could not read the picture: use all of it. */
  visible: Rect | null;
}

export interface Size {
  w: number;
  h: number;
}

/** Same as `sprite_stage_rect` in the player: a character at 100% is 0.8 of
 * the stage high. */
const BASE_HEIGHT = 0.8;
/** Artists size characters up to 300%; the format itself allows more. */
export const STAGE_SCALE_MAX = 3;

export const USUAL_X = [0.18, 0.5, 0.82] as const;
export const USUAL_PLACE: Placement = { x: 0.5, y: SPRITE_DEFAULT_Y, scale: SPRITE_DEFAULT_SCALE };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** 0.0001 of the stage is 0.13 px at 1280: finer than the eye, short in files. */
const round = (value: number) => Math.round(value * 10000) / 10000;

export function clampPlacement(place: Placement, scaleMax = STAGE_SCALE_MAX): Placement {
  return {
    x: round(clamp(place.x, SPRITE_X_MIN, SPRITE_X_MAX)),
    y: round(clamp(place.y, SPRITE_Y_MIN, SPRITE_Y_MAX)),
    scale: round(clamp(place.scale, SPRITE_SCALE_MIN, scaleMax)),
  };
}

/** How much bigger the camera shows the stage: 1 without zoom. */
function cameraZoom(box: SpriteBox): number {
  const zoom = box.rect.h / (BASE_HEIGHT * box.placement.scale);
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

export function shownRect(box: SpriteBox): Rect {
  return box.visible && box.visible.w > 0 && box.visible.h > 0 ? box.visible : box.rect;
}

/** **The** conversion: the same character at another placement, as the screen
 * rectangles it will have. */
export function boxAt(box: SpriteBox, placement: Placement): SpriteBox {
  const zoom = cameraZoom(box);
  const ratio = placement.scale / box.placement.scale;
  const feet = {
    x: box.rect.x + box.rect.w / 2 + (placement.x - box.placement.x) * zoom,
    y: box.rect.y + box.rect.h + (placement.y - box.placement.y) * zoom,
  };
  const rect = {
    x: feet.x - (box.rect.w * ratio) / 2,
    y: feet.y - box.rect.h * ratio,
    w: box.rect.w * ratio,
    h: box.rect.h * ratio,
  };
  const visible = box.visible && {
    x: rect.x + (box.visible.x - box.rect.x) * ratio,
    y: rect.y + (box.visible.y - box.rect.y) * ratio,
    w: box.visible.w * ratio,
    h: box.visible.h * ratio,
  };
  return { placement, rect, visible };
}

/** And back: the placement that shows the drawing at `feet` (the middle of its
 * lower edge on the screen) with the given scale. Every edit goes through here,
 * so a picture with empty space under the paws never slides. */
export function placementForFeet(box: SpriteBox, feet: Point, scale: number): Placement {
  const zoom = cameraZoom(box);
  const now = box.placement;
  const shown = shownRect(box);
  const ratio = scale / now.scale;
  // From the drawing's feet to the bottom centre of the whole picture.
  const gap = {
    x: box.rect.x + box.rect.w / 2 - (shown.x + shown.w / 2),
    y: box.rect.y + box.rect.h - (shown.y + shown.h),
  };
  return {
    x: now.x + (feet.x + gap.x * ratio - (box.rect.x + box.rect.w / 2)) / zoom,
    y: now.y + (feet.y + gap.y * ratio - (box.rect.y + box.rect.h)) / zoom,
    scale,
  };
}

export function shownFeet(box: SpriteBox): Point {
  const shown = shownRect(box);
  return { x: shown.x + shown.w / 2, y: shown.y + shown.h };
}

/** New size with the visible feet where they are. */
export function scaleKeepingFeet(box: SpriteBox, scale: number): Placement {
  // A character that already is bigger than 300% must not shrink on a touch.
  const max = Math.max(STAGE_SCALE_MAX, box.placement.scale);
  const size = round(clamp(scale, SPRITE_SCALE_MIN, max));
  return clampPlacement(placementForFeet(box, shownFeet(box), size), max);
}

export interface StageGuide {
  axis: "x" | "y";
  /** Fraction of the screen. */
  position: number;
  snapped: boolean;
}

export interface SnapSettings {
  /** Size of the stage on the screen, CSS px. */
  stage: Size;
  thresholdPx?: number;
  /** Alt is held. */
  off?: boolean;
}

const SNAP_PX = 6;

function nearest(value: number, targets: readonly number[], limit: number): number | null {
  let best: number | null = null;
  for (const target of targets) {
    const distance = Math.abs(target - value);
    if (distance <= limit && (best === null || distance < Math.abs(best - value))) best = target;
  }
  return best;
}

/** Where characters added without pointing at a place go, first to last: the
 * second one stands opposite the first, not at the edge. */
const FILL_X: readonly number[] = [USUAL_X[1], USUAL_X[2], USUAL_X[0]];

/** The usual column with the fewest characters; `taken` is where they stand.
 * One placed by hand takes the column it is nearest to, unless it is more than
 * half the way to the next one off. Height and size don't count. */
export function freeUsualX(taken: readonly number[]): number {
  const half = (USUAL_X[1] - USUAL_X[0]) / 2;
  const columns = taken.map((x) => nearest(x, USUAL_X, half));
  const count = (column: number) => columns.filter((x) => x === column).length;
  return FILL_X.reduce((best, column) => (count(column) < count(best) ? column : best));
}

/** Drag by `delta` (fractions of the screen). Usual places are always shown as
 * guides; the ones the character sits on are `snapped`. */
export function dragCharacter(
  box: SpriteBox,
  delta: Point,
  settings: SnapSettings,
): { placement: Placement; guides: StageGuide[] } {
  const zoom = cameraZoom(box);
  const now = box.placement;
  const limit = settings.thresholdPx ?? SNAP_PX;
  const raw = { x: now.x + delta.x / zoom, y: now.y + delta.y / zoom };
  const snapX = settings.off ? null : nearest(raw.x, USUAL_X, limit / (settings.stage.w * zoom));
  const snapY = settings.off
    ? null
    : nearest(raw.y, [USUAL_PLACE.y], limit / (settings.stage.h * zoom));
  const placement = clampPlacement(
    { x: snapX ?? raw.x, y: snapY ?? raw.y, scale: now.scale },
    Math.max(STAGE_SCALE_MAX, now.scale),
  );
  return { placement, guides: usualGuides(box, snapX, snapY) };
}

function usualGuides(box: SpriteBox, snapX: number | null, snapY: number | null): StageGuide[] {
  const zoom = cameraZoom(box);
  const anchor = { x: box.rect.x + box.rect.w / 2, y: box.rect.y + box.rect.h };
  return [
    ...USUAL_X.map((x) => ({
      axis: "x" as const,
      position: anchor.x + (x - box.placement.x) * zoom,
      snapped: x === snapX,
    })),
    {
      axis: "y" as const,
      position: anchor.y + (USUAL_PLACE.y - box.placement.y) * zoom,
      snapped: snapY !== null,
    },
  ];
}

export type Corner = "nw" | "ne" | "sw" | "se";
export const CORNERS: readonly Corner[] = ["nw", "ne", "sw", "se"];

/** Drag a corner by `delta` (fractions of the screen). Only the part of the
 * movement along the line from the feet to that corner counts. */
export function resizeCharacter(
  box: SpriteBox,
  corner: Corner,
  delta: Point,
  settings: SnapSettings & { otherScales?: readonly number[] },
): { placement: Placement; snappedTo: number | null } {
  const shown = shownRect(box);
  const { stage } = settings;
  const arm = {
    x: ((corner.endsWith("w") ? -1 : 1) * shown.w * stage.w) / 2,
    y: corner.startsWith("n") ? -shown.h * stage.h : 0,
  };
  const length = Math.hypot(arm.x, arm.y);
  if (length < 1) return { placement: box.placement, snappedTo: null };
  const along = (delta.x * stage.w * arm.x + delta.y * stage.h * arm.y) / length;
  const raw = box.placement.scale * (1 + along / length);
  const limit = ((settings.thresholdPx ?? SNAP_PX) / length) * box.placement.scale;
  const snappedTo = settings.off
    ? null
    : nearest(raw, [SPRITE_DEFAULT_SCALE, ...(settings.otherScales ?? [])], limit);
  return { placement: scaleKeepingFeet(box, snappedTo ?? raw), snappedTo };
}

/** Arrow keys: whole pixels of the game (`base` is its size, 1280×720). */
export function nudgePlacement(
  place: Placement,
  key: string,
  big: boolean,
  base: Size,
): Placement | null {
  const px = big ? 10 : 1;
  const step = {
    ArrowLeft: { x: -px, y: 0 },
    ArrowRight: { x: px, y: 0 },
    ArrowUp: { x: 0, y: -px },
    ArrowDown: { x: 0, y: px },
  }[key];
  if (!step) return null;
  return clampPlacement(
    { x: place.x + step.x / base.w, y: place.y + step.y / base.h, scale: place.scale },
    Math.max(STAGE_SCALE_MAX, place.scale),
  );
}

/** The camera as the player reports it: the whole background picture on the
 * screen, and the zoom. */
export interface StageCamera {
  background: Rect | null;
  zoom: number;
}

function cameraOrigin({ background, zoom }: StageCamera): Point {
  if (!background) return { x: 0.5 - zoom / 2, y: 0.5 - zoom / 2 };
  // The stage is the middle part of the background picture.
  return {
    x: background.x + (background.w - zoom) / 2,
    y: background.y + (background.h - zoom) / 2,
  };
}

/** A point of the screen in fractions of the game stage. */
export function screenToStage(point: Point, camera: StageCamera): Point {
  const origin = cameraOrigin(camera);
  return { x: (point.x - origin.x) / camera.zoom, y: (point.y - origin.y) / camera.zoom };
}

/** Where a character that is not on the stage yet will stand. `aspect` is its
 * picture's width by height, `stageAspect` the stage's. */
export function newCharacterBox(
  placement: Placement,
  aspect: number,
  stageAspect: number,
  camera: StageCamera,
): SpriteBox {
  const origin = cameraOrigin(camera);
  const h = BASE_HEIGHT * placement.scale * camera.zoom;
  const w = (h * aspect) / stageAspect;
  return {
    placement,
    rect: {
      x: origin.x + placement.x * camera.zoom - w / 2,
      y: origin.y + placement.y * camera.zoom - h,
      w,
      h,
    },
    visible: null,
  };
}

/** A dropped character stands at the usual height, under the pointer, and
 * snaps to the usual columns. */
export function dropPlacement(point: Point, camera: StageCamera, settings: SnapSettings): Placement {
  const { x } = screenToStage(point, camera);
  const limit = (settings.thresholdPx ?? 3 * SNAP_PX) / (settings.stage.w * camera.zoom);
  const snapped = settings.off ? null : nearest(x, USUAL_X, limit);
  return clampPlacement({ ...USUAL_PLACE, x: snapped ?? x });
}
