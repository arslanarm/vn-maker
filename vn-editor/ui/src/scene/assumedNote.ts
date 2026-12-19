/** The line above the stage that says what the still assumed to get to the
 * selected moment. When the stage stayed in the scene to show the selected
 * step (#29ztwput), its parts name the strip's moment numbers. Other
 * assumptions keep the player's words. One «Shown:» leads them all. Pure. */
import type { Scene } from "../gen/Scene";
import { t } from "../i18n";
import { groupSceneMoments, momentForStep } from "./moments";

/** vn-core's words for a still that stayed in the scene (`visual_state_at`). */
const STAYED = "stayed in this scene: no jump before the selected step was taken";
const ANSWER = /^step (\d+): took answer (\d+) to stay in this scene$/;
const CHOICE = /^step (\d+): passed over the choice to stay in this scene$/;
const ZONES = /^step (\d+): passed over the active zones to stay in this scene$/;

/** The assumptions as parts of the line, in the player's order: a still that
 * stayed in the scene names its moments, other words stay vn-core's. */
export function assumedParts(assumed: string[], scene: Pick<Scene, "steps" | "exit">): string[] {
  const moments = groupSceneMoments(scene.steps, scene.exit);
  const moment = (step: string) => String(momentForStep(moments, Number(step)) + 1);
  return assumed.map((entry) => {
    if (entry === STAYED) return t("preview.stay.jumps");
    const answer = ANSWER.exec(entry);
    if (answer) return t("preview.stay.answer", { moment: moment(answer[1]), answer: answer[2] });
    const choice = CHOICE.exec(entry);
    if (choice) return t("preview.stay.choice", { moment: moment(choice[1]) });
    const zones = ZONES.exec(entry);
    if (zones) return t("preview.stay.zones", { moment: moment(zones[1]) });
    return entry;
  });
}

/** The line for the assumptions alone. */
export function assumedNote(assumed: string[], scene: Pick<Scene, "steps" | "exit">): string {
  return t("preview.shown", { parts: assumedParts(assumed, scene).join("; ") });
}

/** The one line above the stage: one «Shown:», then the parts joined by «; ».
 * First what came over from the scene leading in (`leadIn`: what the stage
 * still shows of it, the scene, and how many scenes lead in), then the other
 * assumptions. */
export function stageAssumedLine(
  leadIn: { what: "background" | "characters" | "both"; scene: string; count: number } | null,
  assumed: string[],
  scene: Pick<Scene, "steps" | "exit">,
): string | null {
  const lead = leadIn
    ? t(`preview.leadIn.${leadIn.what}`, { scene: leadIn.scene }) +
      (leadIn.count > 1 ? t("preview.leadIn.many", { count: leadIn.count }) : "")
    : null;
  const parts = [...(lead ? [lead] : []), ...assumedParts(assumed, scene)];
  return parts.length ? t("preview.shown", { parts: parts.join("; ") }) : null;
}
