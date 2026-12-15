import init, {
  resolve_transition as wasmResolveTransition,
  transition_theme_patch as wasmThemePatch,
  validate_transition as wasmValidateTransition,
} from "../wasm/vn_core_wasm.js";
import type { Theme } from "../api/types";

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

export interface ResolvedTransition {
  kind: string;
  duration_ms: number;
  easing: string;
  direction: string | null;
  color: string;
  phase: string;
  scale_from: number;
  scale_to: number;
  skippable: boolean;
  wait: boolean;
}

export type TransitionContext =
  | "scene"
  | "background"
  | "show"
  | "hide"
  | "move"
  | "expression"
  | "insert";

export interface TransitionContextInfo {
  allowedKinds: readonly string[];
  fullFrame: boolean;
  allowWait: boolean;
  /** Theme category used to resolve inherited defaults (insert uses insert_fallback). */
  themeCategory: TransitionContext;
}

export const TRANSITION_CONTEXTS: Record<TransitionContext, TransitionContextInfo> = {
  scene: {
    allowedKinds: ["none", "fade", "dissolve", "slide", "push", "wipe", "zoom"],
    fullFrame: true,
    allowWait: false,
    themeCategory: "scene",
  },
  background: {
    allowedKinds: ["none", "fade", "dissolve", "slide", "push", "wipe", "zoom"],
    fullFrame: true,
    allowWait: false,
    themeCategory: "background",
  },
  show: {
    allowedKinds: ["none", "fade", "dissolve", "slide", "zoom", "fade_zoom"],
    fullFrame: false,
    allowWait: true,
    themeCategory: "show",
  },
  hide: {
    allowedKinds: ["none", "fade", "dissolve", "slide", "zoom", "fade_zoom"],
    fullFrame: false,
    allowWait: true,
    themeCategory: "hide",
  },
  move: { allowedKinds: ["none", "slide"], fullFrame: false, allowWait: true, themeCategory: "move" },
  expression: { allowedKinds: ["none", "dissolve"], fullFrame: false, allowWait: true, themeCategory: "expression" },
  insert: {
    allowedKinds: ["none", "fade", "dissolve", "slide", "zoom", "fade_zoom"],
    fullFrame: false,
    allowWait: true,
    themeCategory: "insert",
  },
};

export const INSERT_TRANSITION_KINDS = TRANSITION_CONTEXTS.insert.allowedKinds;

export const TRANSITION_KIND_LABEL_KEYS: Record<string, string> = {
  none: "scene.transitionNone",
  fade: "scene.transitionFade",
  dissolve: "scene.transitionDissolve",
  slide: "scene.transitionSlide",
  push: "scene.transitionPush",
  wipe: "scene.transitionWipe",
  zoom: "scene.transitionZoom",
  fade_zoom: "scene.transitionFadeZoom",
};

let ready: Promise<unknown> | null = null;
async function ensureWasm() {
  if (!ready) ready = init();
  await ready;
}

/** Resolve inherited transition values through core (not a TS duplicate). */
export async function loadTransitionInherited(
  theme: Theme | null | undefined,
  category: TransitionContext,
): Promise<ResolvedTransition> {
  await ensureWasm();
  const themeJson = JSON.stringify(theme ?? null);
  const patchJson = wasmThemePatch(themeJson, category);
  const value = JSON.parse(wasmResolveTransition("[]", patchJson)) as ResolvedTransition | { error: string };
  if (value && typeof value === "object" && "error" in value) throw new Error(value.error);
  return value as ResolvedTransition;
}

export async function transitionThemePatch(
  theme: Theme | null | undefined,
  category: TransitionContext,
): Promise<TransitionPatch | null> {
  await ensureWasm();
  const value = JSON.parse(wasmThemePatch(JSON.stringify(theme ?? null), category)) as
    | TransitionPatch
    | null
    | { error: string };
  if (value && typeof value === "object" && "error" in value) throw new Error(value.error);
  return value as TransitionPatch | null;
}

export async function resolveTransition(
  patches: (TransitionPatch | null | undefined)[],
  themeDefault: TransitionPatch | null,
): Promise<ResolvedTransition> {
  await ensureWasm();
  const value = JSON.parse(
    wasmResolveTransition(JSON.stringify(patches.map((patch) => patch ?? null)), JSON.stringify(themeDefault)),
  ) as ResolvedTransition | { error: string };
  if (value && typeof value === "object" && "error" in value) throw new Error(value.error);
  return value as ResolvedTransition;
}

export interface TransitionProblem {
  reason: string;
  message: string;
  value?: string | null;
}

export async function validateTransitionPatch(
  patch: TransitionPatch | null | undefined,
  context: TransitionContext,
): Promise<TransitionProblem[]> {
  await ensureWasm();
  const value = JSON.parse(wasmValidateTransition(JSON.stringify(patch ?? null), context)) as
    | TransitionProblem[]
    | { error: string };
  if (!Array.isArray(value)) throw new Error(value.error ?? "transition validation failed");
  return value;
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

/** Drop fields that are not valid for the newly chosen kind/context. */
export function pruneTransitionPatch(
  patch: TransitionPatch | null | undefined,
  kind: string,
  context: TransitionContext,
): TransitionPatch {
  const info = TRANSITION_CONTEXTS[context];
  const next: Record<string, unknown> = { ...(patch ?? {}), kind };
  const isDirectional = ["slide", "push", "wipe"].includes(kind);
  const isZoom = kind === "zoom" || kind === "fade_zoom";
  if (!isDirectional && !isZoom) delete next.direction;
  if (isZoom && !["in", "out"].includes(String(next.direction ?? ""))) delete next.direction;
  if (isDirectional && ["in", "out"].includes(String(next.direction ?? ""))) delete next.direction;
  if (!(info.fullFrame && kind === "fade")) {
    delete next.color;
    delete next.phase;
  }
  if (!isZoom) {
    delete next.scale_from;
    delete next.scale_to;
  }
  if (!info.allowWait) delete next.wait;
  if (!info.allowedKinds.includes(kind)) delete next.kind;
  return cleanTransitionPatch(next);
}
