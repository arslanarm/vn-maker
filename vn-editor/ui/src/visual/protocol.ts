import type {
  VisualElementHit,
  VisualElementInfo,
  VisualFocusTarget,
  VisualLayout,
  VisualRect,
  VisualResultPayload,
} from "./types";

export const VISUAL_QUERY_CAPABILITY = 1;

export interface CssFrameRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function clientToNormalized(
  clientX: number,
  clientY: number,
  frame: CssFrameRect,
): { x: number; y: number } | null {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || frame.width <= 0 || frame.height <= 0) {
    return null;
  }
  const x = (clientX - frame.left) / frame.width;
  const y = (clientY - frame.top) / frame.height;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

export function normalizedRectToCss(rect: VisualRect, frame: CssFrameRect): CssFrameRect {
  return {
    left: rect.x * frame.width,
    top: rect.y * frame.height,
    width: rect.w * frame.width,
    height: rect.h * frame.height,
  };
}

export function normalizedAreaToCss(area: VisualRect, frame: CssFrameRect): CssFrameRect {
  return normalizedRectToCss(area, frame);
}

export function isNormalizedNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

export function isValidRect(value: unknown): value is VisualRect {
  if (!value || typeof value !== "object") return false;
  const rect = value as Partial<VisualRect>;
  return (
    isNormalizedNumber(rect.x) &&
    isNormalizedNumber(rect.y) &&
    isNormalizedNumber(rect.w) &&
    isNormalizedNumber(rect.h) &&
    rect.x + rect.w <= 1.000001 &&
    rect.y + rect.h <= 1.000001
  );
}

function isFiniteRect(value: unknown): value is VisualRect {
  if (!value || typeof value !== "object") return false;
  const rect = value as Partial<VisualRect>;
  return (
    typeof rect.x === "number" &&
    Number.isFinite(rect.x) &&
    typeof rect.y === "number" &&
    Number.isFinite(rect.y) &&
    typeof rect.w === "number" &&
    Number.isFinite(rect.w) &&
    rect.w >= 0 &&
    typeof rect.h === "number" &&
    Number.isFinite(rect.h) &&
    rect.h >= 0
  );
}

function parseElementHit(value: unknown): VisualElementHit | null {
  if (!value || typeof value !== "object") return null;
  const hit = value as Partial<VisualElementHit>;
  if (typeof hit.id !== "string" || hit.id.length === 0) return null;
  // Story elements may reach past the stage: a close-up character, a zoomed
  // background. One of them must not turn the whole answer into "unsupported".
  if (!(hit.source === "scene" ? isFiniteRect(hit.rect) : isValidRect(hit.rect))) return null;
  if (hit.visible_rect != null && !isFiniteRect(hit.visible_rect)) return null;
  if (hit.hit_rect != null && !isValidRect(hit.hit_rect)) return null;
  if (hit.place_rect != null && !isFiniteRect(hit.place_rect)) return null;
  if (hit.room_rect != null && !isValidRect(hit.room_rect)) return null;
  if (hit.item_rects != null && (!Array.isArray(hit.item_rects) || hit.item_rects.some((rect) => !isFiniteRect(rect)))) return null;
  if (hit.item_section != null && (typeof hit.item_section !== "number" || !Number.isInteger(hit.item_section) || hit.item_section < 0)) return null;
  return hit as VisualElementHit;
}

function parseLayout(value: unknown): VisualLayout | null {
  if (!value || typeof value !== "object") return null;
  const layout = value as Partial<VisualLayout>;
  if (!layout.viewport || !layout.area) return null;
  if (!Number.isFinite(layout.viewport.w) || !Number.isFinite(layout.viewport.h)) return null;
  if (
    !isValidRect(layout.area) ||
    (layout.scaling !== "native" && layout.scaling !== "stretch" && layout.scaling !== "fit")
  ) {
    return null;
  }
  if (
    !Number.isFinite(layout.scale_x) ||
    !Number.isFinite(layout.scale_y) ||
    !Number.isFinite(layout.font_scale)
  ) {
    return null;
  }
  return layout as VisualLayout;
}

export function parseVisualResult(value: unknown): VisualResultPayload | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Partial<VisualResultPayload>;
  if (data.type !== "vn-preview-visual-result") return null;
  if (typeof data.seq !== "number" || !Number.isInteger(data.seq) || (data.op !== "elements" && data.op !== "element_at")) return null;
  if (typeof data.screen !== "string" || typeof data.state !== "string" || typeof data.revision !== "number") {
    return null;
  }
  if (data.op === "elements") {
    if (!Array.isArray(data.elements)) return null;
    const elements = data.elements.map(parseElementHit);
    if (elements.some((item) => item === null)) return null;
    const layout = parseLayout(data.layout);
    if (!layout) return null;
    return {
      type: "vn-preview-visual-result",
      seq: data.seq,
      op: data.op,
      screen: data.screen,
      state: data.state,
      revision: data.revision,
      scene: data.scene ?? null,
      step_id: data.step_id ?? null,
      generation: data.generation ?? null,
      layout,
      elements: elements as VisualElementHit[],
    };
  }
  const element = data.element == null ? null : parseElementHit(data.element);
  if (data.element != null && element === null) return null;
  return {
    type: "vn-preview-visual-result",
    seq: data.seq,
    op: data.op,
    screen: data.screen,
    state: data.state,
    revision: data.revision,
    scene: data.scene ?? null,
    step_id: data.step_id ?? null,
    generation: data.generation ?? null,
    element,
  };
}

export interface VisualExpectation {
  seq: number;
  screen: string;
  state: string;
  revision?: number | null;
  scene?: string | null;
  stepId?: string | null;
  generation?: string | null;
}

export function matchesVisualExpectation(
  result: VisualResultPayload,
  expected: VisualExpectation,
): boolean {
  if (result.seq !== expected.seq) return false;
  if (result.screen !== expected.screen || result.state !== expected.state) return false;
  if (expected.revision != null && result.revision !== expected.revision) return false;
  if (expected.scene != null && (result.scene ?? null) !== expected.scene) return false;
  if (expected.stepId != null && (result.step_id ?? null) !== expected.stepId) return false;
  if (expected.generation != null && (result.generation ?? null) !== expected.generation) return false;
  return true;
}

export function buildVisualQuery(
  seq: number,
  op: "elements" | "element_at",
  point?: { x: number; y: number },
) {
  if (op === "elements") return { type: "vn-preview-visual" as const, seq, op };
  return {
    type: "vn-preview-visual" as const,
    seq,
    op,
    x: point?.x,
    y: point?.y,
  };
}

export function hitElementAt(
  elements: VisualElementHit[],
  x: number,
  y: number,
): VisualElementHit | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  for (let index = elements.length - 1; index >= 0; index -= 1) {
    const element = elements[index];
    if (element.interactive === false) continue;
    if (element.shape === "polygon" && element.points && element.points.length >= 3) {
      if (pointInPolygon(element.points, x, y)) return element;
      continue;
    }
    const rect = hitTarget(element);
    if (x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h) {
      return element;
    }
  }
  return null;
}

/** Where a pointer picks the element: its `hit_rect` when the player sent a
 * larger target (a thin line), else its drawn rect. */
export function hitTarget(element: Pick<VisualElementHit, "rect" | "hit_rect">): VisualRect {
  return element.hit_rect ?? element.rect;
}

function pointInPolygon(points: Array<{ x: number; y: number }>, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x;
    const yi = points[i].y;
    const xj = points[j].x;
    const yj = points[j].y;
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function resolveHit(
  hit: VisualElementHit | null,
  elements: VisualElementInfo[],
  hits?: VisualElementHit[],
): { element: VisualElementInfo; hit: VisualElementHit } | null {
  if (!hit) return null;
  const direct = elements.find((item) => item.id === hit.id);
  const parent = direct ? undefined : hit.child_of ? elements.find((item) => item.id === hit.child_of) : undefined;
  const element = direct ?? parent;
  if (!element) return null;
  if (parent && hits) {
    const parentHit = hits.find((item) => item.id === parent.id);
    if (parentHit) return { element, hit: parentHit };
  }
  return { element, hit };
}

/** The slots of a save list: the game places its rows, so vn-core gives them no
 * field to move or resize (cards have them). */
export function isGamePlacedList(slots: VisualElementHit, elements: VisualElementInfo[]): boolean {
  const element = elements.find((item) => item.id === slots.id);
  return Boolean(element && element.id === "save.slots" && element.move_fields.length === 0);
}

/** The element that moves for a selected part that can't move by itself: a
 * quick menu button moves with its whole bar (QA M3). The part stays
 * selected; the overlay frames the parent so a click can select it. */
export function movableParent(
  selected: { element: VisualElementInfo; hit: VisualElementHit } | null,
  elements: VisualElementInfo[],
  hits: VisualElementHit[],
): { element: VisualElementInfo; hit: VisualElementHit } | null {
  if (!selected || selected.element.move_fields.length > 0 || !selected.hit.child_of) return null;
  const element = elements.find((item) => item.id === selected.hit.child_of);
  const hit = hits.find((item) => item.id === selected.hit.child_of);
  if (!element || !hit || element.move_fields.length === 0) return null;
  return { element, hit };
}

/** Which top corner of the parent's frame its label takes: the end away
 * from the selected child, whose own tag sits at its top-left, so the two
 * labels never cover each other. */
export function parentLabelSide(
  parent: { x: number; w: number },
  child: { x: number; w: number },
): "left" | "right" {
  return child.x + child.w / 2 > parent.x + parent.w / 2 ? "left" : "right";
}

/** "Put back in the box": the bar loses its free place and stands in the
 * dialogue box again, however many times it was dragged (QA M3). */
export const QUICK_BACK_IN_BOX: readonly { path: string; value: undefined }[] = [
  { path: "quick_bar.positioning", value: undefined },
  { path: "quick_bar.position", value: undefined },
];

/** The first drag of the quick menu takes it out of the dialogue box: the
 * bar gets a place of its own (QA M3 note). */
export function takesQuickBarOutOfBox(
  elementId: string,
  theme: { quick_bar?: { positioning?: unknown; position?: unknown } } | null | undefined,
  patches: { path: string; value: unknown }[],
): boolean {
  if (elementId !== "game.quick.inline") return false;
  const quick = theme?.quick_bar ?? {};
  const inBox = (quick.positioning ?? null) === null && (quick.position ?? "box_bottom") === "box_bottom";
  return inBox && patches.some((patch) => patch.path === "quick_bar.positioning" && patch.value != null);
}

export function cycleElement(
  elements: VisualElementHit[],
  currentId: string | null,
  delta: number,
): VisualElementHit | null {
  if (elements.length === 0) return null;
  const current = currentId ? elements.findIndex((element) => element.id === currentId) : -1;
  const next = current < 0
    ? (delta >= 0 ? 0 : elements.length - 1)
    : (current + delta + elements.length) % elements.length;
  return elements[next] ?? null;
}

export function pathOwnedBy(owned: string, path: string): boolean {
  if (owned.endsWith("[]")) {
    const base = owned.slice(0, -2);
    if (!path.startsWith(`${base}[`)) return false;
    const rest = path.slice(base.length + 1);
    const close = rest.indexOf("]");
    if (close <= 0 || !/^\d+$/.test(rest.slice(0, close))) return false;
    const after = rest.slice(close + 1);
    return after === "" || after.startsWith(".") || after.startsWith("[");
  }
  if (path === owned) return true;
  const rest = path.slice(owned.length);
  return path.startsWith(owned) && (rest.startsWith(".") || rest.startsWith("["));
}

export function pathsOverlap(a: string, b: string): boolean {
  return pathOwnedBy(a, b) || pathOwnedBy(b, a);
}

export function ownsThemePath(element: VisualElementInfo, path: string): boolean {
  return element.theme_paths.some((owned) => pathOwnedBy(owned, path));
}

export function ownsScreensPath(element: VisualElementInfo, path: string): boolean {
  return element.screens_paths.some((owned) => pathOwnedBy(owned, path));
}

export function ownsPath(element: VisualElementInfo, path: string): boolean {
  return ownsThemePath(element, path) || ownsScreensPath(element, path);
}

export function screenFamiliesForPreview(screen: string): string[] {
  switch (screen) {
    case "settings":
      return ["options", "menus"];
    case "save":
    case "load":
      return ["save", "menus"];
    case "pause":
    case "backlog":
      return ["menus"];
    case "help":
      return ["help", "menus"];
    case "extras":
      return ["extras", "menus"];
    case "title":
      return ["title"];
    case "splash":
      return ["splash"];
    case "game":
    default:
      return ["game"];
  }
}

/** A selected element stays selected only while it exists in the registry and
/// belongs to the currently previewed screen (or a shared family of it). */
export function selectionExistsInRegistry(
  selectedId: string | null,
  elements: VisualElementInfo[],
): boolean {
  if (!selectedId) return false;
  const element = elements.find((item) => item.id === selectedId);
  if (!element) return false;
  // Action buttons have library entries even when absent from the theme; they
  // only exist as selected elements while their concrete instance path exists.
  if (selectedId.startsWith("title.button.") || selectedId.startsWith("game.quick.button.")) {
    const prefix = selectedId.startsWith("title.") ? "title.buttons[" : "quick_bar.buttons[";
    return element.theme_paths.some((path) => path.startsWith(prefix));
  }
  return true;
}

export function selectionValidForScreen(
  selectedId: string | null,
  elements: VisualElementInfo[],
  screen: string,
): boolean {
  if (!selectedId) return false;
  const element = elements.find((item) => item.id === selectedId);
  if (!element) return false;
  return screenFamiliesForPreview(screen).includes(element.screen);
}

function reverseMatch(
  elements: VisualElementInfo[],
  kind: "theme" | "screens",
  path: string,
  preferredScreen?: string,
): VisualElementInfo | null {
  const score = (element: VisualElementInfo) => {
    const prefixes = kind === "theme" ? element.theme_paths : element.screens_paths;
    let best = -1;
    for (const prefix of prefixes) {
      if (pathsOverlap(prefix, path)) best = Math.max(best, prefix.length);
    }
    return best;
  };
  const matches = elements
    .map((element) => ({ element, score: score(element) }))
    .filter((entry) => entry.score >= 0);
  if (matches.length === 0) return null;
  const topScore = Math.max(...matches.map((entry) => entry.score));
  const specific = matches.filter((entry) => entry.score === topScore).map((entry) => entry.element);
  if (!preferredScreen) return specific[0];
  const families = screenFamiliesForPreview(preferredScreen);
  for (const family of families) {
    const preferred = specific.find((element) => element.screen === family);
    if (preferred) return preferred;
  }
  return specific[0];
}

export function elementForThemePath(
  elements: VisualElementInfo[],
  path: string,
  preferredScreen?: string,
): VisualElementInfo | null {
  return reverseMatch(elements, "theme", path, preferredScreen);
}

export function elementForScreensPath(
  elements: VisualElementInfo[],
  path: string,
  preferredScreen?: string,
): VisualElementInfo | null {
  return reverseMatch(elements, "screens", path, preferredScreen);
}

export function elementForPath(
  elements: VisualElementInfo[],
  kind: "theme" | "screens",
  path: string,
  preferredScreen?: string,
): VisualElementInfo | null {
  return reverseMatch(elements, kind, path, preferredScreen);
}

export function focusTargetForElement(element: VisualElementInfo): VisualFocusTarget | null {
  const popover = element.popover.find((path) => ownsPath(element, path));
  if (popover) {
    if (ownsThemePath(element, popover)) return { kind: "theme", path: popover };
    if (ownsScreensPath(element, popover)) return { kind: "screens", path: popover };
  }
  const theme = element.theme_paths[0];
  if (theme) return { kind: "theme", path: theme };
  const screens = element.screens_paths[0];
  if (screens) return { kind: "screens", path: screens };
  return null;
}
