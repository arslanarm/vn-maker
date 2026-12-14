/** A shared Transition patch: absent/null fields inherit from theme defaults. */
export interface TransitionPatch {
  kind?: string | null;
  duration_ms?: number | null;
  easing?: string | null;
  direction?: string | null;
  color?: string | null;
  phase?: string | null;
  scale_from?: number | null;
  scale_to?: number | null;
  skippable?: boolean | null;
  wait?: boolean | null;
}

export interface ResolvedTransitionValues {
  kind: string | null;
  duration_ms: number;
  easing: string;
}

export const INSERT_TRANSITION_KINDS = [
  "none",
  "fade",
  "dissolve",
  "slide",
  "zoom",
  "fade_zoom",
] as const;

export const TRANSITION_KIND_LABEL_KEYS: Record<string, string> = {
  none: "scene.transitionNone",
  fade: "scene.transitionFade",
  dissolve: "scene.transitionDissolve",
  slide: "scene.transitionSlide",
  zoom: "scene.transitionZoom",
  fade_zoom: "scene.transitionFadeZoom",
};

export const BUILTIN_INSERT_TRANSITION: ResolvedTransitionValues = {
  kind: "fade",
  duration_ms: 200,
  easing: "ease_in_out",
};

/** Resolve the inherited show/insert transition from theme.transitions.show
 * with the spec fallback (built-in fade 200 ms, ease_in_out) when the theme
 * default is absent or `none`. */
export function resolveShowTransitionInherited(
  theme: { transitions?: { show?: Record<string, unknown> } } | null | undefined,
): ResolvedTransitionValues {
  const show = theme?.transitions?.show ?? {};
  const kind = typeof show.kind === "string" ? show.kind : null;
  if (!kind || kind === "none") return { ...BUILTIN_INSERT_TRANSITION };
  return {
    kind,
    duration_ms: Number(show.duration_ms ?? BUILTIN_INSERT_TRANSITION.duration_ms),
    easing: String(show.easing ?? BUILTIN_INSERT_TRANSITION.easing),
  };
}

/** Remove null/undefined fields so the patch never overrides inheritance. */
export function cleanTransitionPatch(patch: Record<string, unknown>): TransitionPatch {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined && value !== null) cleaned[key] = value;
  }
  return cleaned as TransitionPatch;
}

/** Set/clear one field in a patch while keeping only explicit fields. */
export function updateTransitionPatch(
  patch: TransitionPatch | null | undefined,
  changes: Partial<TransitionPatch>,
): TransitionPatch {
  const merged: Record<string, unknown> = { ...(patch ?? {}) };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || value === null) delete merged[key];
    else merged[key] = value;
  }
  return cleanTransitionPatch(merged);
}
