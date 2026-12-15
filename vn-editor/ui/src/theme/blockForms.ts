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

/** ButtonStyle roots discovered by their full shape (normal+hover+pressed+variant). */
export function buttonRootsFromFields(fields: string[], theme: Record<string, unknown>): string[] {
  const roots = new Set<string>();
  for (const path of fields) {
    const match = path.match(/^(.*)\.variant$/);
    if (!match) continue;
    const root = match[1];
    let value: unknown = theme;
    for (const key of root.split(".")) {
      if (value === null || typeof value !== "object") { value = undefined; break; }
      value = (value as Record<string, unknown>)[key];
    }
    if (isButtonStyle(value)) roots.add(root);
  }
  return [...roots];
}
