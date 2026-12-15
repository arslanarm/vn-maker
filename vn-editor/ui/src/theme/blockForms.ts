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
  "extras.tabs.style", "extras.tabs.hover", "extras.tabs.disabled",
  "extras.jukebox.transport_style",
  "help.tabs.style", "help.tabs.hover", "help.tabs.disabled",
  "quick_bar.button",
  "quick_bar.drawer.handle.style",
  "choices.button",
  "options.tabs.style", "options.tabs.hover", "options.tabs.disabled",
  "save_slots.pages.page_arrows",
  "hotspots.hint_button.style", "hotspots.hint_button.hover", "hotspots.hint_button.disabled",
] as const;

/** Dynamic TabItem.style paths (one per item) for every TabBarSpec. */
export const BUTTON_STYLE_ITEM_ROOTS = [
  "options.tabs.items[].style",
  "extras.tabs.items[].style",
  "help.tabs.items[].style",
] as const;

export function buttonRootsFromFields(fields: string[], theme: Record<string, unknown>): string[] {
  const roots: string[] = [];
  const get = (path: string): unknown => {
    let value: unknown = theme;
    for (const token of path.match(/[^.[\]]+|\[\d+\]/g) ?? []) {
      if (value === null || typeof value !== "object") return undefined;
      const key = token.startsWith("[") ? Number(token.slice(1, -1)) : token;
      value = (value as Record<string | number, unknown>)[key];
    }
    return value;
  };
  for (const root of BUTTON_STYLE_ROOTS) {
    if (fields.some((field) => field === `${root}.variant`) && isButtonStyle(get(root))) roots.push(root);
  }
  for (const pattern of BUTTON_STYLE_ITEM_ROOTS) {
    const [prefix, suffix] = pattern.split("[]");
    for (const field of fields) {
      if (!field.endsWith(".variant")) continue;
      const root = field.slice(0, -".variant".length);
      if (root.startsWith(prefix) && root.endsWith(suffix) && isButtonStyle(get(root)) && !roots.includes(root)) {
        roots.push(root);
      }
    }
  }
  return roots;
}

/** Create an Option<ButtonStyle> slot as a copy of the ButtonStyle's normal state. */
export function customizeOptionalStyle(theme: Record<string, any>, parent: string, state: "hover" | "disabled"): Record<string, any> {
  const base = theme[parent.split(".")[0]];
  const normal = getIn(theme, `${parent}.style.normal`) ?? getIn(theme, "menus.button.normal") ?? {};
  void base;
  return setIn(theme, `${parent}.${state}`, structuredClone(normal));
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
