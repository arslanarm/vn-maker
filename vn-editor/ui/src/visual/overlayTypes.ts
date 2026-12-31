// Minimal shapes matching A-editor's visual/types.ts (origin/swarm/dev-ui3),
// copied so C-editor new files compile before #vaxfmzmm merges. Once A-editor
// is in main these aliases can point at ./types.
import type { Rect, VisualLayout } from "./geometry";

export type OverlayRect = Rect;
export type OverlayLayout = VisualLayout;

export interface DragElementInfo {
  id: string;
  screen: string;
  kind: string;
  theme_paths: string[];
  screens_paths: string[];
  popover: string[];
  move_fields: Array<{ path: string }>;
  resize_fields: Array<{ path: string }>;
  geometry: string;
}

export interface DragElementHit {
  id: string;
  /** Normalized 0..1 rect inside the preview canvas, as A-editor reports it. */
  rect: Rect;
  /** Layout box the placement positions, when it differs from `rect`. */
  place_rect?: Rect;
  /** The part of the screen its position is counted in, when not all of it. */
  room_rect?: Rect;
  source?: "theme" | "screens" | "scene";
  move?: "theme" | "screens" | "scene" | "none";
  resize?: "theme" | "screens" | "scene" | "none";
}

export function normalizedToCanvas(rect: Rect, layout: OverlayLayout): Rect {
  return {
    x: rect.x * layout.viewport.w,
    y: rect.y * layout.viewport.h,
    w: rect.w * layout.viewport.w,
    h: rect.h * layout.viewport.h,
  };
}
