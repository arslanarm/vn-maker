/** The line above the stage that says what the still assumed to get to the
 * selected moment, in plain words (QA D3, @designer): each part names the
 * strip's card number (1-based, as on the card), never vn-core's step index,
 * and a scene by its title. One «Shown:» leads them all. Pure. */
import type { Scene } from "../gen/Scene";
import { t } from "../i18n";
import { answerInNote } from "../visual/stageChoices";
import { groupSceneMoments, momentForStep } from "./moments";
import type { WayOut } from "./targets";

/** vn-core's words for a still that stayed in the scene (`visual_state_at`). */
const STAYED = "stayed in this scene: no jump before the selected step was taken";
const ANSWER = /^step (\d+): took answer (\d+) to stay in this scene$/;
const CHOICE = /^step (\d+): passed over the choice to stay in this scene$/;
const ZONES = /^step (\d+): passed over the active zones to stay in this scene$/;
const FIRST_ANSWER = /^step (\d+): took the first visible choice option$/;
const FIRST_ZONE = /^step (\d+): took the first visible hotspot$/;
const JUMPED = /^step (\d+) jumped to scene "(.*)"$/;
const TOO_MANY = "stopped after too many transitions";

/** The assumptions as parts of the line, in the player's order. `titles`
 * gives scene titles by id; words vn-core adds later stay as they are. */
export function assumedParts(
  assumed: string[],
  scene: Pick<Scene, "steps" | "exit">,
  titles: Record<string, string> = {},
): string[] {
  const moments = groupSceneMoments(scene.steps, scene.exit);
  const moment = (step: string) => String(momentForStep(moments, Number(step)) + 1);
  // One fact is said once, however many times the replay met it.
  return [...new Set(assumed)].map((entry) => {
    if (entry === STAYED) return t("preview.stay.jumps");
    const answer = ANSWER.exec(entry);
    if (answer) return t("preview.stay.answer", { moment: moment(answer[1]), answer: answer[2] });
    const choice = CHOICE.exec(entry);
    if (choice) return t("preview.stay.choice", { moment: moment(choice[1]) });
    const zones = ZONES.exec(entry);
    if (zones) return t("preview.stay.zones", { moment: moment(zones[1]) });
    const firstAnswer = FIRST_ANSWER.exec(entry);
    if (firstAnswer) return t("preview.part.firstAnswer", { moment: moment(firstAnswer[1]) });
    const firstZone = FIRST_ZONE.exec(entry);
    if (firstZone) return t("preview.part.firstZone", { moment: moment(firstZone[1]) });
    const jumped = JUMPED.exec(entry);
    if (jumped) return t("preview.part.jumped", { moment: moment(jumped[1]), scene: titles[jumped[2]]?.trim() || jumped[2] });
    if (entry === TOO_MANY) return t("preview.part.tooMany");
    return entry;
  });
}

/** Adds `afterChoice` (the still went past a choice before this moment)
 * unless vn-core already said which answer it took: never the same fact
 * twice in one line. Pure. */
export function withAfterChoice(assumed: string[], afterChoice: string): string[] {
  const named = assumed.some((entry) => FIRST_ANSWER.test(entry) || ANSWER.test(entry) || CHOICE.test(entry));
  return named ? assumed : [...assumed, afterChoice];
}

/** The line for the assumptions alone. */
export function assumedNote(assumed: string[], scene: Pick<Scene, "steps" | "exit">, titles: Record<string, string> = {}): string {
  return t("preview.shown", { parts: assumedParts(assumed, scene, titles).join("; ") });
}

/** What the stage still shows of the scene leading in, and the way it came. */
export interface LeadInNote {
  what: "background" | "characters" | "both";
  /** The title of the scene it comes from. */
  scene: string;
  way: Pick<WayOut, "kind" | "answer" | "option" | "zone">;
  /** How many ways lead in, when their pictures differ; else 0. */
  ways: number;
}

/** The lead-in's part of the line. `full`: with the whole answer, for the hint
 * under the pointer. */
export function leadInPart({ what, scene, way, ways }: LeadInNote, full = false): string {
  const quoted = (text: string | undefined) => {
    const words = answerInNote(text ?? "");
    return words && full ? words.full ?? words.text : words?.text;
  };
  const zone = quoted(way.zone);
  const at =
    way.kind === "jump" ? t("preview.leadIn.jump", { scene })
    : way.kind === "answer" ? t("preview.leadIn.answer", { scene, answer: quoted(way.answer) ?? (way.option ?? 0) + 1 })
    : way.kind === "zone" ? (zone ? t("preview.leadIn.zoneNamed", { scene, zone }) : t("preview.leadIn.zone", { scene }))
    : t("preview.leadIn.exit", { scene });
  return t("preview.leadIn", { what: t(`preview.leadIn.${what}`), at }) + (ways > 1 ? t("preview.leadIn.many", { count: ways }) : "");
}

/** The one line above the stage: one «Shown:», then the parts joined by «; ».
 * First what came over from the scene leading in, then the other
 * assumptions. */
export function stageAssumedLine(
  leadIn: LeadInNote | null,
  assumed: string[],
  scene: Pick<Scene, "steps" | "exit">,
  titles: Record<string, string> = {},
  full = false,
): string | null {
  const parts = [...(leadIn ? [leadInPart(leadIn, full)] : []), ...assumedParts(assumed, scene, titles)];
  return parts.length ? t("preview.shown", { parts: parts.join("; ") }) : null;
}
