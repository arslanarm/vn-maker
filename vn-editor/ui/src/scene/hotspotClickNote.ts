import { t, tp } from "../i18n";

/** A zone click in «Как видит игрок», as the preview player reports it
 * (`vn-preview-hotspot-visit`, still_play_version 2, #zaukrwkt). The player
 * applies the game's own completion rule (`Story::preview_visit_hotspot`). */
export interface HotspotVisit {
  scene: string;
  /** Index of the hotspots step in the scene. */
  step: number;
  view_id?: string;
  hotspot_id: string;
  /** The click completes the step: a `continue` would move the story on. */
  step_complete: boolean;
  /** Required zones of the step, in every view, still not visited. */
  required_left: number;
}

export function isHotspotVisit(data: unknown): data is HotspotVisit {
  if (!data || typeof data !== "object") return false;
  const visit = data as Record<string, unknown>;
  return (
    visit.type === "vn-preview-hotspot-visit" &&
    typeof visit.scene === "string" &&
    typeof visit.step === "number" &&
    typeof visit.hotspot_id === "string" &&
    (visit.view_id === undefined || typeof visit.view_id === "string") &&
    typeof visit.step_complete === "boolean" &&
    typeof visit.required_left === "number"
  );
}

type Value = boolean | number | string;

/** The parts of a zone the note reads (project JSON: defaults are omitted). */
export interface ZoneLike {
  id: string;
  effects?: { variable: string; value: Value }[];
  once?: boolean;
  then?: null | "continue" | { goto: string } | { examine: { steps?: { type: string }[] } };
}

export interface ZonesStepLike {
  type: string;
  complete?: string;
  hotspots?: ZoneLike[];
  views?: { id: string; hotspots?: ZoneLike[] }[];
}

/** The clicked zone in its step: in the view the player was showing, if any. */
export function visitedZone(step: ZonesStepLike | undefined, visit: HotspotVisit): ZoneLike | null {
  if (!step || step.type !== "hotspots") return null;
  const list = visit.view_id === undefined ? step.hotspots : step.views?.find((view) => view.id === visit.view_id)?.hotspots;
  return list?.find((zone) => zone.id === visit.hotspot_id) ?? null;
}

function shownValue(value: Value): string {
  if (typeof value === "boolean") return t(value ? "hotspots.clickNote.yes" : "hotspots.clickNote.no");
  if (typeof value === "string") return t("hotspots.clickNote.quoted", { text: value });
  return String(value);
}

/** What the game would do after this click, for the editor's note
 * («В игре: …», texts by @designer in #zaukrwkt): effects, then the action,
 * then `once`, as one line. */
export function hotspotClickNote(
  zone: ZoneLike,
  step: ZonesStepLike,
  visit: Pick<HotspotVisit, "step_complete" | "required_left">,
  sceneTitle: (id: string) => string,
  variableName: (id: string) => string = (id) => id,
): string {
  const effects = zone.effects ?? [];
  const parts: string[] = [];
  if (effects.length > 2) {
    parts.push(tp("hotspots.clickNote.changes", effects.length));
  } else if (effects.length) {
    parts.push(effects.map((effect) => t("hotspots.clickNote.becomes", { variable: variableName(effect.variable), value: shownValue(effect.value) })).join(", "));
  }

  // «, зона исчезнет» only while the player stays on the zones: never after a
  // goto, a step that moves on, or a closer look that moves on.
  let movesOn = false;
  let action: string;
  const then = zone.then;
  if (then && typeof then === "object" && "goto" in then) {
    movesOn = true;
    action = t("hotspots.clickNote.goto", { name: sceneTitle(then.goto) });
  } else if (then && typeof then === "object" && "examine" in then) {
    const steps = then.examine.steps ?? [];
    const lines = steps.length > 0 && steps.every((inner) => inner.type === "line");
    // The game moves on after the closer look only when the last required
    // zone completes an «all required» step (`complete_after` in vn-core).
    movesOn = step.complete === "all_required" && visit.step_complete;
    action =
      tp(lines ? "hotspots.clickNote.examineLines" : "hotspots.clickNote.examineSteps", steps.length) +
      t(movesOn ? "hotspots.clickNote.examineOn" : "hotspots.clickNote.examineBack");
  } else if (visit.step_complete) {
    // `continue` (a valid project always names it; no `then` reads the same).
    movesOn = true;
    action = t("hotspots.clickNote.continues");
  } else {
    action = visit.required_left > 0 ? t("hotspots.clickNote.requiredLeft", { count: visit.required_left }) : t("hotspots.clickNote.waits");
  }
  parts.push(action);

  let what = parts.join(t("hotspots.clickNote.then"));
  if (zone.once && !movesOn) what += t("hotspots.clickNote.disappears");
  return t("hotspots.clickNote.text", { what });
}
