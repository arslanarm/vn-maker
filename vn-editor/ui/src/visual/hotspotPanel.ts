// The hotspot panel's decisions (§13.2, #uda4n6az): zone values in % and
// what the closed «Переходы» fold says. Pure; HotspotFields draws them.

import { EFFECTS } from "../theme/settingsCatalog";
import { decimalText } from "../v2/controls";
import { cleanPatch, effectiveEffect, HOTSPOT_EFFECT_FIELD, type EffectPatch, type HotspotEffect, type ThemeTransition } from "./effectChoice";
import { secondsOf } from "./scrub";

/** A 0..1 fraction as the panel shows it: percent with one decimal. */
export function percentOf(fraction: number): number {
  return Math.round((Number(fraction) || 0) * 1000) / 10;
}

/** A typed percent back to the stored 0..1 fraction (clamped, one decimal). */
export function fractionOf(percent: number): number {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  return Math.round(clamped * 10) / 1000;
}

/** The step's own transitions, in panel order. "View change" only with views. */
export function hotspotEffects(step: { views?: unknown[] | null }): HotspotEffect[] {
  return step.views?.length ? ["zonesIn", "hoverIn", "viewChange"] : ["zonesIn", "hoverIn"];
}

export type HotspotThemeDefaults = Record<"appear_transition" | "hover_transition" | "view_transition", ThemeTransition>;

/** One changed transition for the closed fold: «Появление зон — Затухание · 0,6 с». */
export function changedTransitions(
  step: Record<string, unknown> & { views?: unknown[] | null },
  defaults: HotspotThemeDefaults,
  names: Record<HotspotEffect, string>,
  ru: boolean,
): string[] {
  const lang = ru ? "ru" : "en";
  return hotspotEffects(step).flatMap((effect) => {
    const field = HOTSPOT_EFFECT_FIELD[effect];
    const patch = cleanPatch(step[field] as EffectPatch | null | undefined);
    if (!patch) return [];
    const value = effectiveEffect(patch, defaults[field]);
    const kind = EFFECTS[value.kind]?.[lang] ?? value.kind;
    const time = value.kind === "none" ? "" : ` · ${decimalText(secondsOf(value.duration_ms), ru)} ${ru ? "с" : "s"}`;
    return [`${names[effect]} — ${kind}${time}`];
  });
}

/** The zone of an issue field (`steps[6].hotspots[2].area`,
 * `views[1].hotspots[0]`), if it is one of step `stepIndex`'s zones. */
export function zoneOfField(field: string | null, stepIndex: number): { path: string; index: number; rest: string } | null {
  const match = field ? /^(?:steps\[(\d+)\]\.)?((?:views\[\d+\]\.)?hotspots)\[(\d+)\](.*)$/.exec(field) : null;
  if (!match || (match[1] != null && Number(match[1]) !== stepIndex)) return null;
  return { path: match[2], index: Number(match[3]), rest: match[4] };
}
