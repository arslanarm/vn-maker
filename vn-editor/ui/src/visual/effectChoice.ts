// The effect panel of design frame 08: which kinds a moment may use, what the
// moment really plays (its own patch over the theme default) and what
// "Use for every …" does. Pure; the panel and the store call these.

import type { Easing } from "../gen/Easing";
import type { Transition } from "../../../../vn-core/bindings/Transition";
import type { TransitionKind } from "../../../../vn-core/bindings/TransitionKind";

/** A moment chip that has an effect panel. Inserts use the show/hide defaults
 * (vn-core `insert_fallback`). */
export type EffectChip = "entrance" | "exit" | "move" | "expression" | "background" | "insertIn" | "insertOut" | "sceneIn" | "sceneOut";
/** A hotspots step's own transitions (no chip: they sit in its panel). Their
 * defaults are theme.json `hotspots.<field>`, not `transitions.*`. */
export type HotspotEffect = "zonesIn" | "hoverIn" | "viewChange";
/** Anything the effect panel can edit. */
export type PanelEffect = EffectChip | HotspotEffect;

/** The step field and the theme `hotspots.*` default of each hotspot effect. */
export const HOTSPOT_EFFECT_FIELD: Record<HotspotEffect, "appear_transition" | "hover_transition" | "view_transition"> = {
  zonesIn: "appear_transition",
  hoverIn: "hover_transition",
  viewChange: "view_transition",
};
/** theme.json `transitions.<category>`. */
export type ThemeCategory = "show" | "hide" | "move" | "expression" | "background" | "scene";

/** A theme default: every field is present (vn-core `theme::Transition`). */
export interface ThemeTransition {
  kind: TransitionKind;
  duration_ms: number;
  easing: Easing;
  skippable: boolean;
  wait?: boolean;
  direction?: Transition["direction"];
  color?: string | null;
  phase?: Transition["phase"];
  scale_from?: number | null;
  scale_to?: number | null;
}

/** The step's own patch, with only the fields it sets. */
export type EffectPatch = Partial<{ [K in keyof Transition]: NonNullable<Transition[K]> }>;

/** The four fields this panel edits. */
export interface EffectValue {
  kind: TransitionKind;
  duration_ms: number;
  easing: Easing;
  skippable: boolean;
}

const CATEGORY: Record<EffectChip, ThemeCategory> = {
  entrance: "show",
  exit: "hide",
  move: "move",
  expression: "expression",
  background: "background",
  insertIn: "show",
  insertOut: "hide",
  sceneIn: "scene",
  sceneOut: "scene",
};

export function themeCategory(chip: EffectChip): ThemeCategory {
  return CATEGORY[chip];
}

/** spec/transitions §3.2 (vn-core `TransitionContext::allows`), in catalog order. */
export function allowedKinds(chip: PanelEffect): TransitionKind[] {
  switch (chip) {
    case "viewChange":
    case "move":
      return ["none", "slide"];
    case "expression":
      return ["none", "dissolve"];
    case "background":
    case "sceneIn":
    case "sceneOut":
      return ["none", "fade", "dissolve", "slide", "push", "wipe", "zoom"];
    default:
      return ["none", "fade", "dissolve", "slide", "zoom", "fade_zoom"];
  }
}

/** Drop absent fields; `null` when nothing is left. */
export function cleanPatch(patch: Transition | EffectPatch | null | undefined): EffectPatch | null {
  if (!patch) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) if (value !== null && value !== undefined) out[key] = value;
  return Object.keys(out).length ? (out as EffectPatch) : null;
}

/** What the moment plays: field-wise, the patch wins over the theme (vn-core
 * `transitions::resolve`). `none` plays for 0 s. */
export function effectiveEffect(patch: Transition | EffectPatch | null | undefined, theme: ThemeTransition): EffectValue {
  const own = cleanPatch(patch) ?? {};
  const kind = own.kind ?? theme.kind;
  return {
    kind,
    duration_ms: kind === "none" ? 0 : own.duration_ms ?? theme.duration_ms,
    easing: own.easing ?? theme.easing,
    skippable: own.skippable ?? theme.skippable,
  };
}

/** Set one field of the step's own patch. */
export function withField<K extends keyof EffectValue>(patch: Transition | EffectPatch | null | undefined, key: K, value: EffectValue[K]): EffectPatch {
  return { ...(cleanPatch(patch) ?? {}), [key]: value } as EffectPatch;
}

export type UseForEvery =
  /** The moment has no patch: the button is faded, with a hint. */
  | { kind: "nothing" }
  /** The patch says what the theme already says: drop the patch only. */
  | { kind: "same" }
  /** Write the patch into the theme default and drop the patch. */
  | { kind: "write"; theme: ThemeTransition };

/** design/editor-v2 frame 08, "Use for every entrance". */
export function useForEvery(patch: Transition | EffectPatch | null | undefined, theme: ThemeTransition): UseForEvery {
  const own = cleanPatch(patch);
  if (!own) return { kind: "nothing" };
  const next = { ...theme } as Record<string, unknown>;
  for (const [key, value] of Object.entries(own)) next[key] = value;
  const changed = Object.keys(next).some((key) => next[key] !== (theme as unknown as Record<string, unknown>)[key]);
  return changed ? { kind: "write", theme: next as unknown as ThemeTransition } : { kind: "same" };
}

/** Seconds as the panel shows them: "0.6", "1.25", "7". */
export function secondsText(ms: number): string {
  return String(Math.round(ms / 10) / 100);
}

/** A step, or the scene for its enter / exit, with its patch set to `patch`
 * (removed when null). */
export function withPatch<T extends object>(owner: T, field: string, patch: EffectPatch | null): T {
  const next = { ...owner } as Record<string, unknown>;
  if (patch) next[field] = patch;
  else delete next[field];
  return next as T;
}

/** The theme with `transitions.<category>` replaced. */
export function withThemeDefault<T extends object>(theme: T, category: ThemeCategory, value: ThemeTransition): T {
  const source = theme as { transitions?: Record<string, unknown> };
  const clean = Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== null));
  return { ...theme, transitions: { ...(source.transitions ?? {}), [category]: clean } } as T;
}

/** The theme with `hotspots.<field>` replaced. */
export function withHotspotThemeDefault<T extends object>(theme: T, effect: HotspotEffect, value: ThemeTransition): T {
  const source = theme as { hotspots?: Record<string, unknown> };
  const clean = Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== null));
  return { ...theme, hotspots: { ...(source.hotspots ?? {}), [HOTSPOT_EFFECT_FIELD[effect]]: clean } } as T;
}
