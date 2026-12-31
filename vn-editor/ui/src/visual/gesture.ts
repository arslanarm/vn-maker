// Pure drag/resize/nudge → theme patch mapping for Wave 8 C-editor.
import type { VisualElement } from "../gen/VisualElement";

export type VisualElementInfo = VisualElement;
import type { Rect, VisualLayout } from "./geometry";
import {
  anchorFractions,
  clampRect,
  dragRectToDrawer,
  dragRectToFraction,
  dragRectToPlacement,
  nearestAnchor,
  resizeFieldValue,
} from "./geometry";
import { nudgeFraction, nudgePositioning } from "./nudge";
import { DEFAULT_THEME, clone, defaultAt, getPath, setPath, type Theme } from "../theme/defaults";
import type { Positioning } from "./geometry";

export interface ThemePatch {
  path: string;
  value: unknown;
}

function activeFields(element: VisualElementInfo, kind: "move" | "resize"): string[] {
  return (kind === "move" ? element.move_fields : element.resize_fields).map((field) => field.path);
}

function isPositioningPath(path: string): boolean {
  return path.endsWith(".positioning") || path.endsWith("_positioning");
}

/** The placement box for a dragged frame: the element's layout box moved by
 * as much as its frame (`startFrame` → `frame`). Without a separate box the
 * frame is the box. Canvas pixels. */
export function placeRectOf(frame: Rect, startFrame: Rect, startPlace?: Rect | null): Rect {
  if (!startPlace) return frame;
  return {
    x: startPlace.x + (frame.x - startFrame.x),
    y: startPlace.y + (frame.y - startFrame.y),
    w: startPlace.w,
    h: startPlace.h,
  };
}

/** The layout a place on the screen is counted in: the room the player gives
 * the element (`room_rect`, canvas pixels), else the whole screen. */
export function roomLayout(layout: VisualLayout, room?: Rect | null): VisualLayout {
  return room ? { ...layout, area: room } : layout;
}

/** Theme patches that move `element` to `draftRect` (canvas pixels). */
export function movePatch(element: VisualElementInfo, draftRect: Rect, layout: VisualLayout): ThemePatch[] | null {
  const paths = activeFields(element, "move");
  if (paths.length === 0) return null;
  const placementPath = paths.find(isPositioningPath);
  const placement = dragRectToPlacement(draftRect, layout);
  if (placementPath) return [{ path: placementPath, value: placement }];
  const drawerSide = paths.find((path) => path === "quick_bar.drawer.side");
  const drawerMargin = paths.find((path) => path === "quick_bar.drawer.margin");
  if (drawerSide && drawerMargin) {
    const drawer = dragRectToDrawer(draftRect, layout);
    return [
      { path: drawerSide, value: drawer.side },
      { path: drawerMargin, value: drawer.margin },
    ];
  }
  const anchorPath = paths.find((path) => path.endsWith(".anchor"));
  if (anchorPath) {
    // Decorations specify the screen fraction where their matching anchor point
    // sits (anchor + position fraction, same as the player geometry).
    const anchor = placement.anchor;
    const f = anchorFractions(anchor);
    const rect = clampRect(draftRect, layout.area);
    const point = {
      x: rect.x + rect.w * f.x,
      y: rect.y + rect.h * f.y,
    };
    const out: ThemePatch[] = [{ path: anchorPath, value: anchor }];
    const xPath = paths.find((path) => path.endsWith(".position.x"));
    const yPath = paths.find((path) => path.endsWith(".position.y"));
    if (xPath) {
      out.push({ path: xPath, value: round3((point.x - layout.area.x) / layout.area.w) });
    }
    if (yPath) {
      out.push({ path: yPath, value: round3((point.y - layout.area.y) / layout.area.h) });
    }
    return out;
  }
  const fraction = dragRectToFraction(draftRect, layout);
  const out: ThemePatch[] = [];
  for (const path of paths) {
    if (path.endsWith(".position.x") || path.endsWith(".button_position.x")) {
      out.push({ path, value: fraction.x });
    } else if (path.endsWith(".position.y") || path.endsWith(".button_position.y")) {
      out.push({ path, value: fraction.y });
    }
  }
  return out.length > 0 ? out : null;
}

/** Theme patches for resizing `element` from `startRect` to `draftRect`. */
export function resizePatch(
  element: VisualElementInfo,
  startRect: Rect,
  draftRect: Rect,
  layout: VisualLayout,
  theme: Theme,
): ThemePatch[] | null {
  const paths = activeFields(element, "resize");
  if (paths.length === 0) return null;
  return paths.map((path) => {
    const current = Number(getPath(theme, path) ?? 0);
    return { path, value: resizeFieldValue(path, current, startRect, draftRect, layout) };
  });
}

/** Keyboard nudge patches for a positioning or fraction-based element. */
export function nudgePatch(
  element: VisualElementInfo,
  rect: Rect,
  key: string,
  shiftKey: boolean,
  layout: VisualLayout,
  theme: Theme,
): ThemePatch[] | null {
  const paths = activeFields(element, "move");
  if (paths.length === 0) return null;
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) return null;
  const placementPath = paths.find(isPositioningPath);
  if (placementPath) {
    const current = (getPath(theme, placementPath) as Positioning | undefined) ?? {
      anchor: nearestAnchor(rect, layout.area),
      offset: { x: 0, y: 0 },
    };
    return [
      {
        path: placementPath,
        value: nudgePositioning(current, { w: rect.w, h: rect.h }, key, shiftKey, layout),
      },
    ];
  }
  const anchorPath = paths.find((path) => path.endsWith(".anchor"));
  const posX = paths.find((path) => path.endsWith(".position.x"));
  const posY = paths.find((path) => path.endsWith(".position.y"));
  if (anchorPath && posX && posY) {
    const current = { x: Number(getPath(theme, posX) ?? 0.5), y: Number(getPath(theme, posY) ?? 0.5) };
    const moved = nudgeFraction(current, key, shiftKey, layout);
    return [{ path: posX, value: moved.x }, { path: posY, value: moved.y }];
  }
  const fractionX = paths.find((path) => path.endsWith(".position.x") || path.endsWith(".button_position.x"));
  const fractionY = paths.find((path) => path.endsWith(".position.y") || path.endsWith(".button_position.y"));
  if (fractionX && fractionY) {
    const current = {
      x: Number(getPath(theme, fractionX) ?? 0.5),
      y: Number(getPath(theme, fractionY) ?? 0.5),
    };
    const moved = nudgeFraction(current, key, shiftKey, layout);
    return [
      { path: fractionX, value: moved.x },
      { path: fractionY, value: moved.y },
    ];
  }
  return null;
}


/** Apply patches to a theme without mutating the original. */
export function applyThemePatches(theme: Theme, patches: ThemePatch[]): Theme {
  let next = clone(theme);
  for (const patch of patches) next = setPath(next, patch.path, patch.value) as Theme;
  return next;
}

/** Reset-position patches: optional positioning fields are removed (undefined),
 * while existing position fields return to their theme defaults. */
/** A saved value that changes nothing: absent, or equal to the default key by
 * key (keys left out of the theme fall back to the default, as in the player). */
function matchesDefault(stored: unknown, fallback: unknown): boolean {
  if (stored === undefined || stored === null) return true;
  if (typeof stored !== "object") return stored === fallback;
  if (fallback === undefined || fallback === null || typeof fallback !== "object") return false;
  if (Array.isArray(stored) !== Array.isArray(fallback)) return false;
  const saved = stored as Record<string, unknown>;
  const base = fallback as Record<string, unknown>;
  return Object.keys(saved).every((key) => matchesDefault(saved[key], base[key]));
}

/** True when every place the element can be dragged to is still at its
 * default (absent or equal to the starter theme), i.e. "Reset position" would
 * change nothing. One rule for every movable element (#6ht9abd8). */
export function positionIsDefault(element: VisualElementInfo, theme: Theme | null | undefined): boolean {
  return activeFields(element, "move").every((path) => matchesDefault(getPath(theme ?? {}, path), defaultAt(path)));
}

export function resetMovePatches(element: VisualElementInfo, theme: Theme): ThemePatch[] {
  const out: ThemePatch[] = [];
  for (const path of activeFields(element, "move")) {
    const fallback = defaultAt(path);
    out.push({ path, value: fallback === undefined ? undefined : fallback });
  }
  if (out.length === 0) return out;
  // Keep the function pure w.r.t. theme and avoid unused-parameter warnings.
  void theme;
  return out;
}

/** Store helper: commit all patches as one undo step. */
export function commitThemePatches(
  store: {
    snapshot: { theme: Theme | null } | null;
    beginHistoryGroup(): void;
    endHistoryGroup(): void;
    updateTheme(theme: Theme): void;
  },
  patches: ThemePatch[],
): void {
  if (patches.length === 0) return;
  const base = store.snapshot?.theme ?? clone(DEFAULT_THEME);
  store.beginHistoryGroup();
  try {
    const next = applyThemePatches(base, patches);
    for (const patch of patches) {
      if (patch.value === undefined) {
        const keys = patch.path.split(".");
        const remove = (value: any, index: number): void => {
          if (index === keys.length - 1) {
            if (value && typeof value === "object") delete value[keys[index]];
            return;
          }
          remove(value?.[keys[index]], index + 1);
        };
        remove(next, 0);
      }
    }
    // Remove optional keys in a fresh clone so undefined never enters theme JSON.
    const cleaned = JSON.parse(JSON.stringify(next)) as Theme;
    store.updateTheme(cleaned);
  } finally {
    store.endHistoryGroup();
  }
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
