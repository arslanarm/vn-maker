/** The line above the stage that says what the still assumed to get to the
 * selected moment. When the stage stayed in the scene to show the selected
 * step (#29ztwput), it reads as one plain sentence with the strip's moment
 * numbers. Other assumptions keep the player's words. Pure. */
import type { Scene } from "../gen/Scene";
import { t } from "../i18n";
import { groupSceneMoments, momentForStep } from "./moments";

/** vn-core's words for a still that stayed in the scene (`visual_state_at`). */
const STAYED = "stayed in this scene: no jump before the selected step was taken";
const ANSWER = /^step (\d+): took answer (\d+) to stay in this scene$/;
const CHOICE = /^step (\d+): passed over the choice to stay in this scene$/;
const ZONES = /^step (\d+): passed over the active zones to stay in this scene$/;

export function assumedNote(assumed: string[], scene: Pick<Scene, "steps" | "exit">): string {
  const moments = groupSceneMoments(scene.steps, scene.exit);
  const moment = (step: string) => String(momentForStep(moments, Number(step)) + 1);
  const stays = assumed.some((entry) => entry === STAYED || ANSWER.test(entry) || CHOICE.test(entry) || ZONES.test(entry));
  if (!stays) return t("preview.assumed", { assumed: assumed.join("; ") });
  const parts = assumed.map((entry) => {
    if (entry === STAYED) return t("preview.stay.jumps");
    const answer = ANSWER.exec(entry);
    if (answer) return t("preview.stay.answer", { moment: moment(answer[1]), answer: answer[2] });
    const choice = CHOICE.exec(entry);
    if (choice) return t("preview.stay.choice", { moment: moment(choice[1]) });
    const zones = ZONES.exec(entry);
    if (zones) return t("preview.stay.zones", { moment: moment(zones[1]) });
    return entry;
  });
  return t("preview.stay", { parts: parts.join("; ") });
}

/** The one line above the stage: where the carried-over stage comes from
 * (`leadIn`: the scene leading in and how many lead in, when the stage still
 * shows something of it), then the other assumptions, joined by «; ». */
export function stageAssumedLine(
  leadIn: { scene: string; count: number } | null,
  assumed: string[],
  scene: Pick<Scene, "steps" | "exit">,
): string | null {
  const lead = leadIn
    ? leadIn.count > 1
      ? t("preview.leadInMany", { scene: leadIn.scene, count: leadIn.count })
      : t("preview.leadIn", { scene: leadIn.scene })
    : null;
  const rest = assumed.length ? assumedNote(assumed, scene) : null;
  if (lead && rest) return `${lead}; ${rest}`;
  if (lead) return `${lead}.`;
  return rest;
}
