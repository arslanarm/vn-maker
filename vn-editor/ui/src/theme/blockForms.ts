export const BUTTON_STATES = ["normal", "hover", "pressed", "disabled"] as const;
export type ButtonState = (typeof BUTTON_STATES)[number];

export interface DecorationValue {
  image?: string | null;
  color?: string | null;
  anchor: string;
  position: { x: number; y: number };
  width: number;
  height: number;
  opacity: number;
  layer: string;
  slice?: { left: number; right: number; top: number; bottom: number; scale: number } | null;
}

export function defaultDecoration(): DecorationValue {
  return {
    color: "#e0a060",
    anchor: "center",
    position: { x: 0.5, y: 0.5 },
    width: 200,
    height: 200,
    opacity: 0.35,
    layer: "front",
  };
}

export function addDecoration(items: DecorationValue[]): DecorationValue[] {
  return [...items, defaultDecoration()];
}

export function removeDecoration(items: DecorationValue[], index: number): DecorationValue[] {
  return items.filter((_, i) => i !== index);
}

export function moveDecoration(items: DecorationValue[], index: number, delta: number): DecorationValue[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** "Dimmed normal" fallback shown when a button has no explicit disabled state. */
export function dimmedDisabled(normal: Record<string, unknown>): Record<string, unknown> {
  const opacity = typeof normal.opacity === "number" ? normal.opacity : 1;
  return { ...normal, opacity: Math.min(1, Math.max(0, opacity * 0.4)) };
}

/**
 * View of one button state for the state switcher. A missing disabled state is
 * synthesized from normal and flagged so the UI can say it is implicit.
 */
export function buttonStateView(
  button: Record<string, unknown>,
  state: ButtonState,
): { style: Record<string, unknown>; implicitDisabled: boolean } {
  const explicit = button[state] as Record<string, unknown> | undefined;
  if (state === "disabled" && explicit == null) {
    return {
      style: dimmedDisabled((button.normal as Record<string, unknown>) ?? {}),
      implicitDisabled: true,
    };
  }
  return { style: explicit ?? {}, implicitDisabled: false };
}

/** Write a state patch; an explicit disabled state becomes real and canonical. */
export function setButtonState(
  button: Record<string, unknown>,
  state: ButtonState,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const current = buttonStateView(button, state).style;
  return { ...button, [state]: { ...current, ...patch } };
}

/** Reset disabled to absent when it equals the implicit dimmed normal. */
export function canonicalButton(button: Record<string, unknown>): Record<string, unknown> {
  if (button.disabled == null) return button;
  const normal = (button.normal as Record<string, unknown>) ?? {};
  const implicit = dimmedDisabled(normal);
  const disabled = button.disabled as Record<string, unknown>;
  const keys = new Set([...Object.keys(implicit), ...Object.keys(disabled)]);
  for (const key of keys) {
    if (JSON.stringify(implicit[key]) !== JSON.stringify(disabled[key])) return button;
  }
  const { disabled: _omitted, ...rest } = button;
  return rest;
}


export function isButtonStyle(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    v.normal !== null && typeof v.normal === "object" &&
    v.hover !== null && typeof v.hover === "object" &&
    v.pressed !== null && typeof v.pressed === "object" &&
    typeof v.variant === "string"
  );
}

/** Explicit ButtonStyle field paths, synced with vn-core/src/theme.rs. */
export const BUTTON_STYLE_ROOTS = [
  "title.button",
  "menus.button",
  "menus.chrome.side_tab.style",
  "menus.chrome.close_button.style",
  "extras.tabs.style",
  "extras.jukebox.transport_style",
  "help.tabs.style",
  "quick_bar.button",
  "quick_bar.drawer.handle.style",
  "choices.button",
  "options.tabs.style",
  "save_slots.pages.page_arrows",
  "hotspots.hint_button.style", "hotspots.hint_button.hover", "hotspots.hint_button.disabled",
] as const;

export function buttonRootsFromFields(fields: string[], theme: Record<string, unknown>): string[] {
  const get = (path: string): unknown => {
    let value: unknown = theme;
    for (const key of path.split(".")) {
      if (value === null || typeof value !== "object") return undefined;
      value = (value as Record<string, unknown>)[key];
    }
    return value;
  };
  return BUTTON_STYLE_ROOTS.filter(
    (root) => fields.some((field) => field === `${root}.variant`) && isButtonStyle(get(root)),
  );
}

/** Create Option<ButtonStyle> hover/disabled as a full copy of the button's style. */
export function customizeOptionalStyle(theme: Record<string, any>, parent: string, state: "hover" | "disabled"): Record<string, any> {
  const source = getIn(theme, `${parent}.style`);
  return setIn(theme, `${parent}.${state}`, structuredClone(source ?? getIn(theme, "menus.button")));
}

export function clearOptionalStyle(theme: Record<string, any>, parent: string, state: "hover" | "disabled"): Record<string, any> {
  const copy = structuredClone(theme);
  const keys = `${parent}.${state}`.split(".");
  let current: any = copy;
  for (const key of keys.slice(0, -1)) current = current?.[key];
  if (current) delete current[keys[keys.length - 1]];
  return copy;
}

function getIn(value: any, path: string): any {
  return path.split(".").reduce((current, key) => current?.[key], value);
}
function setIn(value: any, path: string, next: any): any {
  const copy = structuredClone(value);
  const keys = path.split(".");
  let current = copy;
  for (const key of keys.slice(0, -1)) current = current[key];
  current[keys[keys.length - 1]] = next;
  return copy;
}


export const DECORATION_ANCHORS = [
  "top_left", "top_center", "top_right",
  "center_left", "center", "center_right",
  "bottom_left", "bottom_center", "bottom_right",
] as const;

const IMAGE_KEYS = new Set([
  "image", "logo", "icon", "frame_image", "knob_image", "track_image", "fill_image",
  "knob_hover_image", "knob_active_image", "off_image", "on_image",
  "knob_off_image", "knob_on_image", "hover_image",
]);

/** Explicit image-vs-colour classification (never by `background` suffix alone). */
export function isImageThemePath(path: string): boolean {
  if (path.startsWith("menus.background_images.")) return true;
  if (path === "title.background") return true;
  return IMAGE_KEYS.has(path.split(".").pop() ?? "");
}

export function isColorThemePath(path: string): boolean {
  if (isImageThemePath(path)) return false;
  const key = path.split(".").pop() ?? "";
  return key === "color" || key.endsWith("_color") || key === "background";
}

/** Optional image/colour fields whose keys are skipped when None, so their
 * explicit controls must render on a clean theme too. */
export const OPTIONAL_IMAGE_PATHS = [
  "dialogue.adv.continue_indicator.image",
  "extras.achievements.card.image",
  "extras.achievements.card.thumb.frame_image",
  "extras.divider.image",
  "hotspots.focus.image",
  "hotspots.highlight.image",
  "hotspots.hint_button.hover_image",
  "hotspots.hint_button.image",
  "hotspots.hover_image",
  "hotspots.visited.mark",
  "menus.chrome.close_button.icon",
  "menus.chrome.watermark.image",
  "quick_bar.drawer.frame.image",
] as const;

export const OPTIONAL_COLOR_PATHS = [
  "hotspots.focus.fill",
  "hotspots.focus.glow",
  "hotspots.focus.outline",
  "hotspots.highlight.fill",
  "hotspots.highlight.glow",
  "hotspots.highlight.outline",
  "hotspots.outline.fill",
  "hotspots.progress.background",
  "hotspots.visited.tint",
] as const;

export const EXPLICIT_OPTIONAL_PATHS: ReadonlySet<string> = new Set([
  "dialogue.adv.continue_indicator.image",
  "extras.achievements.card.image",
  "extras.achievements.card.thumb.frame_image",
  "hotspots.focus.fill",
  "hotspots.focus.glow",
  "hotspots.focus.image",
  "hotspots.focus.outline",
  "hotspots.highlight.fill",
  "hotspots.highlight.glow",
  "hotspots.highlight.image",
  "hotspots.highlight.outline",
  "hotspots.hint_button.hover_image",
  "hotspots.hint_button.image",
  "hotspots.hover_image",
  "hotspots.outline.fill",
  "hotspots.progress.background",
  "hotspots.visited.mark",
  "hotspots.visited.tint",
]);
