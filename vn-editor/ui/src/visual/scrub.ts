// The scrub bar under an effect on the stage (design frame 08) and the
// time/pace controls of §13.4. Pure; the player draws the effect itself.

import type { Easing } from "../gen/Easing";

/** spec/transitions §3.1: durations are 0..5000 ms. */
export const EFFECT_MS_MAX = 5000;
/** The seconds slider moves in 0.05 s. */
export const SECONDS_STEP = 0.05;
export const PACES: readonly Easing[] = ["linear", "ease_in", "ease_out", "ease_in_out"];

/** The player's curves (`effects::ease`, `camera::ease`, …): quadratic. */
export function ease(pace: Easing, t: number): number {
  const u = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  switch (pace) {
    case "ease_in":
      return u * u;
    case "ease_out":
      return 1 - (1 - u) * (1 - u);
    case "ease_in_out":
      return u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
    default:
      return u;
  }
}

/** A small curve for the pace buttons: an SVG path in a `width × height` box,
 * time to the right and progress upwards. */
export function pacePath(pace: Easing, width = 28, height = 14, points = 12): string {
  const parts: string[] = [];
  for (let index = 0; index <= points; index += 1) {
    const t = index / points;
    const x = Math.round(t * width * 100) / 100;
    const y = Math.round((1 - ease(pace, t)) * height * 100) / 100;
    parts.push(`${index === 0 ? "M" : "L"}${x} ${y}`);
  }
  return parts.join(" ");
}

/** Where the scrub bar's knob is for a time, 0..1. */
export function progressAt(timeMs: number, durationMs: number): number {
  if (!(durationMs > 0) || !Number.isFinite(timeMs)) return durationMs > 0 ? 0 : 1;
  return Math.min(1, Math.max(0, timeMs / durationMs));
}

/** The time the knob points at; whole milliseconds. */
export function timeAt(progress: number, durationMs: number): number {
  if (!(durationMs > 0)) return 0;
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  return Math.round(p * durationMs);
}

/** A pointer at `x` over a bar from `left` that is `width` wide. */
export function timeAtPointer(x: number, left: number, width: number, durationMs: number): number {
  return timeAt(width > 0 ? (x - left) / width : 0, durationMs);
}

/** Arrow keys on the bar: 1/20 of the effect, or a quarter with Shift. */
export function stepTime(timeMs: number, durationMs: number, direction: 1 | -1, big: boolean): number {
  if (!(durationMs > 0)) return 0;
  const step = durationMs / (big ? 4 : 20);
  return timeAt((timeMs + direction * step) / durationMs, durationMs);
}

/** Playing: the time after `elapsedMs` of wall clock since `fromMs`; stops
 * at the end unless it loops. */
export function playhead(fromMs: number, elapsedMs: number, durationMs: number, loop: boolean): { timeMs: number; ended: boolean } {
  if (!(durationMs > 0)) return { timeMs: 0, ended: true };
  const raw = fromMs + Math.max(0, elapsedMs);
  if (raw < durationMs) return { timeMs: Math.round(raw), ended: false };
  if (loop) return { timeMs: Math.round(raw % durationMs), ended: false };
  return { timeMs: durationMs, ended: true };
}

/** "0.33 / 0.60 s" (the unit is translated by the caller). */
export function scrubLabel(timeMs: number, durationMs: number, locale = "en"): string {
  return `${secondsText(timeMs, locale)} / ${secondsText(durationMs, locale)}`;
}

/** Seconds with two decimals; Russian text uses a decimal comma. */
export function secondsText(ms: number, locale = "en"): string {
  const text = (ms / 1000).toFixed(2);
  return locale === "ru" ? text.replace(".", ",") : text;
}

/** The seconds slider: milliseconds in the file, seconds on screen. */
export function secondsOf(ms: number | null | undefined): number {
  return Math.round((ms ?? 0) / 10) / 100;
}
export function msOfSeconds(seconds: number): number {
  const ms = Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000);
  return Math.min(EFFECT_MS_MAX, Math.max(0, ms));
}
