import type { MessageKey } from "../i18n";
import { DEFAULT_SHAKE, DEFAULT_WAVE } from "./stageRich";

export type Step<T extends string> = { name: T; label: MessageKey; value: number };

/** Movement strength in plain words; the middle one is the player's default. */
export const STRENGTH: Record<"shake" | "wave", Step<"weak" | "medium" | "strong">[]> = {
  shake: [
    { name: "weak", label: "stage.format.weak", value: 4 },
    { name: "medium", label: "stage.format.medium", value: DEFAULT_SHAKE },
    { name: "strong", label: "stage.format.strong", value: 16 },
  ],
  wave: [
    { name: "weak", label: "stage.format.weak", value: 5 },
    { name: "medium", label: "stage.format.medium", value: DEFAULT_WAVE },
    { name: "strong", label: "stage.format.strong", value: 20 },
  ],
};

/** Typing speed in plain words. "Very fast" is the player's fastest (4×):
 * the format has no instant typing, so nothing is called that. */
export const SPEEDS: Step<"slow" | "normal" | "fast" | "veryFast">[] = [
  { name: "slow", label: "stage.format.slow", value: 0.5 },
  { name: "normal", label: "stage.format.normal", value: 1 },
  { name: "fast", label: "stage.format.fast", value: 2 },
  { name: "veryFast", label: "stage.format.veryFast", value: 4 },
];

/** The named step closest to a value (on a ratio scale): a line written by
 * hand with `{shake=6}` still shows one step as chosen. */
export function nearestStep<T extends string>(steps: Step<T>[], value: number): T {
  let best = steps[0];
  for (const step of steps) {
    if (Math.abs(Math.log(step.value / value)) < Math.abs(Math.log(best.value / value))) best = step;
  }
  return best.name;
}

/** Room kept between the bar, the line and the stage's edges, in pixels. */
const BAR_GAP = 6;

/** Where the formatting bar goes, in pixels of the stage: centred on the
 * selection, inside the stage, and never over the line. Above the box and
 * name plate when it fits there, else under the box. */
export function barPlace({ stage, bar, x, top, bottom, avoid }: {
  stage: { width: number; height: number };
  bar: { width: number; height: number };
  /** Middle of the selection, as a share of the stage width. */
  x: number;
  /** Top of the box (or name plate) and bottom of the box, shares of the height. */
  top: number;
  bottom: number;
  /** A label (the selected line's tag) the bar must not cover, in stage pixels. */
  avoid?: { left: number; top: number; width: number; height: number };
}): { left: number; top: number; below: boolean } {
  const centred = Math.min(Math.max(BAR_GAP, x * stage.width - bar.width / 2), Math.max(BAR_GAP, stage.width - bar.width - BAR_GAP));
  const fits = (atLeft: number) => atLeft >= BAR_GAP && atLeft + bar.width <= stage.width - BAR_GAP;
  const covers = (atLeft: number, atTop: number) =>
    avoid !== undefined &&
    atLeft < avoid.left + avoid.width &&
    atLeft + bar.width > avoid.left &&
    atTop < avoid.top + avoid.height &&
    atTop + bar.height > avoid.top;
  const above = top * stage.height - BAR_GAP - bar.height;
  if (above >= 0) {
    const shifted = avoid
      ? [centred, avoid.left - BAR_GAP - bar.width, avoid.left + avoid.width + BAR_GAP]
      : [centred];
    for (const atLeft of shifted) {
      if (fits(atLeft) && !covers(atLeft, above)) return { left: atLeft, top: above, below: false };
    }
  }
  const under = Math.min(bottom * stage.height + BAR_GAP, Math.max(0, stage.height - bar.height));
  for (const atLeft of avoid ? [centred, avoid.left - BAR_GAP - bar.width, avoid.left + avoid.width + BAR_GAP] : [centred]) {
    if (fits(atLeft) && !covers(atLeft, under)) return { left: atLeft, top: under, below: true };
  }
  return { left: centred, top: above >= 0 ? above : under, below: above < 0 };
}
