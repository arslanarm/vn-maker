import type { Screens } from "../gen/Screens";
import type { Theme } from "../api/types";
import { DEFAULT_THEME, themeForEditing } from "../theme/defaults";
import { isColorThemePath, isImageThemePath, OPTIONAL_COLOR_PATHS, OPTIONAL_IMAGE_PATHS } from "../theme/blockForms";
import { sliderRange } from "../theme/controls";
import { themePathLabel, themeWord } from "../theme/labels";
import { t, tp, type PluralKey } from "../i18n";
import { deleteValueAtPath, getValueAtPath, removeThemePaths } from "../theme/themeEdit";
import { emptyScreens } from "../project/screens";
import type { VisualElementHit, VisualElementInfo, VisualRect } from "./types";

export type PopoverFieldKind =
  | "color"
  | "image"
  | "audio"
  | "font"
  | "number"
  | "boolean"
  | "select"
  | "text"
  | "complex";

export interface PopoverField {
  path: string;
  label: string;
  kind: PopoverFieldKind;
  value: unknown;
  screens: boolean;
  options?: string[];
  range?: [number, number, number];
}

const SCREEN_ONLY_KEYS = new Set(["duration_ms", "text", "title"]);
const COMPLEX_KEYS = new Set(["padding", "items", "include", "frame_slice", "slice", "position"]);

function matchesOwned(owned: string, path: string): boolean {
  const wildcard = owned.indexOf("[]");
  if (wildcard >= 0) {
    const prefix = owned.slice(0, wildcard);
    const suffix = owned.slice(wildcard + 2);
    if (!path.startsWith(`${prefix}[`)) return false;
    const rest = path.slice(prefix.length + 1);
    const close = rest.indexOf("]");
    if (close <= 0 || !/^\d+$/.test(rest.slice(0, close))) return false;
    const tail = rest.slice(close + 1);
    if (!suffix) return tail === "" || tail.startsWith(".") || tail.startsWith("[");
    return tail === suffix || (tail.startsWith(suffix) && /^[.[]/.test(tail.slice(suffix.length)));
  }
  return path === owned || (path.startsWith(owned) && /^[.[]/.test(path.slice(owned.length)));
}

export function isScreensPopoverPath(element: VisualElementInfo, path: string): boolean {
  return element.screens_paths.some((owned) => matchesOwned(owned, path));
}

export function themePopoverPaths(element: VisualElementInfo): string[] {
  return element.popover.filter((path) => !isScreensPopoverPath(element, path));
}

export function screensPopoverPaths(element: VisualElementInfo): string[] {
  return element.popover.filter((path) => isScreensPopoverPath(element, path));
}

function isAudioPath(path: string): boolean {
  return (
    path === "title.music" ||
    path.includes(".sounds.hover") ||
    path.includes(".sounds.click") ||
    path === "dialogue.typewriter_sound.path"
  );
}

function isOptionalImage(path: string): boolean {
  return (OPTIONAL_IMAGE_PATHS as readonly string[]).includes(path);
}

function isOptionalColor(path: string): boolean {
  return (OPTIONAL_COLOR_PATHS as readonly string[]).includes(path);
}

export function popoverEnumOptions(path: string): string[] | undefined {
  if (path === "dialogue.mode") return ["box", "adv"];
  if (path === "quick_bar.position") return ["box_bottom", "screen_bottom"];
  if (path === "quick_bar.mode") return ["inline", "drawer", "hidden"];
  if (path === "quick_bar.align" || path.endsWith(".align")) return ["left", "center", "right"];
  if (path === "choices.layout" || path.endsWith(".button_layout") || path.endsWith(".layout")) {
    if (path === "save_slots.layout") return ["list", "grid"];
    return ["vertical", "horizontal"];
  }
  if (path.endsWith(".orientation")) return ["horizontal", "vertical"];
  if (path === "save_slots.thumbnail") return ["off", "small", "large"];
  if (path === "quick_bar.drawer.side") return ["left", "right"];
  if (path === "save_slots.card.thumb.fit") return ["cover", "contain"];
  if (path === "dialogue.adv.continue_indicator.anchor") {
    return ["top_left", "top_center", "top_right", "center_left", "center", "center_right", "bottom_left", "bottom_center", "bottom_right"];
  }
  return undefined;
}

export function classifyPopoverField(path: string, value: unknown, screens: boolean): {
  kind: PopoverFieldKind;
  options?: string[];
  range?: [number, number, number];
} {
  const key = path.split(".").pop() ?? "";
  if (screens) {
    if (typeof value === "number" || key === "duration_ms") {
      const number = typeof value === "number" ? value : 0;
      return { kind: "number", range: sliderRange(path, number) ?? [0, 5000, 50] };
    }
    return { kind: "text" };
  }
  if (isOptionalImage(path) || isImageThemePath(path)) return { kind: "image" };
  if (isOptionalColor(path) || isColorThemePath(path)) return { kind: "color" };
  if (isAudioPath(path)) return { kind: "audio" };
  if (key === "font" && (typeof value === "string" || value == null)) {
    return { kind: "font", options: ["ui", "dialogue", "name"] };
  }
  if (typeof value === "boolean" || key === "show" || key === "enabled") return { kind: "boolean" };
  if (typeof value === "number") {
    return { kind: "number", range: sliderRange(path, value) ?? undefined };
  }
  const options = popoverEnumOptions(path);
  if (options) return { kind: "select", options: typeof value === "string" && !options.includes(value) ? [...options, value] : options };
  if (COMPLEX_KEYS.has(key) || (value !== null && typeof value === "object")) return { kind: "complex" };
  return { kind: "text" };
}

function popoverFieldLabel(path: string, isScreens: boolean): string {
  if (!isScreens) {
    if (path.endsWith(".normal.color")) return t("visual.field.buttonColor");
    if (path.endsWith(".text.color")) return t("visual.field.textColor");
    if (path.endsWith(".normal.image")) return t("visual.field.buttonImage");
    if (path.endsWith(".text.image")) return t("visual.field.textImage");
    if (path.endsWith(".normal.opacity")) return t("visual.field.buttonOpacity");
  }
  return themePathLabel(path);
}

export function popoverFields(
  element: VisualElementInfo,
  theme: Theme | null,
  screens: Screens | null,
): PopoverField[] {
  const merged = themeForEditing(theme);
  const currentScreens = screens ?? emptyScreens();
  const fields = element.popover.map((path) => {
    const isScreens = isScreensPopoverPath(element, path);
    const value = isScreens ? getValueAtPath(currentScreens, path) : getValueAtPath(merged, path);
    const model = classifyPopoverField(path, value, isScreens);
    return {
      path,
      label: popoverFieldLabel(path, isScreens),
      kind: model.kind,
      value,
      screens: isScreens,
      options: model.options,
      range: model.range,
    };
  });
  const counts = new Map<string, number>();
  for (const field of fields) counts.set(field.label, (counts.get(field.label) ?? 0) + 1);
  return fields.map((field) => {
    if ((counts.get(field.label) ?? 0) < 2) return field;
    const parts = field.path.split(".");
    const context = parts.length > 1 ? themeWord(parts[parts.length - 2]) : "";
    return context ? { ...field, label: `${context} — ${field.label}` } : field;
  });
}

const OPTIONAL_SECTIONS: Record<string, string> = {
  "menus.chrome.watermark": "menus.chrome.watermark",
  "menus.chrome.side_tab": "menus.chrome.side_tab",
  "menus.chrome.close_button": "menus.chrome.close_button",
  "game.toast": "toasts",
};

export function resetPopoverTheme(theme: Theme, element: VisualElementInfo): Theme {
  const paths = themePopoverPaths(element);
  if (paths.length === 0) return theme;
  const section = OPTIONAL_SECTIONS[element.id];
  if (section) return deleteValueAtPath(theme, section);
  return removeThemePaths(theme, paths);
}

export function themePathIsDefault(path: string, current: Theme | null): boolean {
  const merged = themeForEditing(current);
  return JSON.stringify(getValueAtPath(merged, path)) === JSON.stringify(getValueAtPath(DEFAULT_THEME, path));
}

export function canResetPopover(theme: Theme | null, element: VisualElementInfo): boolean {
  const paths = themePopoverPaths(element);
  if (paths.length === 0) return false;
  const section = OPTIONAL_SECTIONS[element.id];
  const merged = themeForEditing(theme);
  if (section) return getValueAtPath(merged, section) !== undefined;
  return paths.some((path) => !themePathIsDefault(path, theme));
}

const SHARED_PATTERNS: Array<{ match: RegExp; prefix: string }> = [
  { match: /^game\.choice(?:s)?(?:\.|$)/, prefix: "game.choice." },
  { match: /^title\.button(?:s)?(?:\.|$)/, prefix: "title.button." },
  { match: /^game\.quick\.(?:button(?:s)?|inline|drawer)(?:\.|$)/, prefix: "game.quick.button." },
  { match: /^menus\.button(?:s)?(?:\.|$)/, prefix: "menus.button." },
  { match: /^save\.(?:slots|slot\.)/, prefix: "save.slot." },
];

export function sharedStyleCount(elementId: string, rects: VisualElementHit[]): number | null {
  const rule = SHARED_PATTERNS.find((item) => item.match.test(elementId));
  if (!rule) return null;
  const count = rects.filter((hit) => hit.id.startsWith(rule.prefix)).length;
  return count > 0 ? count : null;
}

export function sharedStyleNote(
  elementId: string,
  rects: VisualElementHit[],
  plural: (key: PluralKey, count: number) => string = tp,
): string | null {
  const count = sharedStyleCount(elementId, rects);
  if (count == null) return null;
  return plural("visual.sharedStyle", count);
}

export interface PopoverPlacement {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  side: "left" | "right" | "below" | "above";
}

export interface CssRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Place the popover outside the preview frame, preferring the side with room. */
export function placePopoverOutside(
  stage: CssRect,
  viewport: { width: number; height: number },
  anchorTop: number,
  popoverWidth = 320,
  margin = 8,
  idealHeight = 360,
): PopoverPlacement {
  const stageRight = stage.left + stage.width;
  const stageBottom = stage.top + stage.height;
  const spaceLeft = stage.left - margin;
  const spaceRight = viewport.width - stageRight - margin;
  let left: number;
  let side: PopoverPlacement["side"];
  if (spaceLeft >= popoverWidth) {
    left = stage.left - popoverWidth - margin;
    side = "left";
  } else if (spaceRight >= popoverWidth) {
    left = stageRight + margin;
    side = "right";
  } else {
    left = Math.max(margin, Math.min(stage.left, viewport.width - popoverWidth - margin));
    side = viewport.height - stageBottom >= 180 ? "below" : "above";
  }
  if (left + popoverWidth > viewport.width - margin) left = Math.max(margin, viewport.width - popoverWidth - margin);
  let top = side === "below"
    ? stageBottom + margin
    : side === "above"
      ? Math.max(margin, stage.top - idealHeight - margin)
      : Math.max(margin, Math.min(anchorTop - 24, viewport.height - margin - 180));
  const maxHeight = Math.max(160, viewport.height - top - margin);
  if (top + 180 > viewport.height - margin) top = Math.max(margin, viewport.height - margin - 180);
  return { left, top, width: popoverWidth, maxHeight, side };
}

export function fontRoleLabel(role: string): string {
  return themeWord(role);
}
