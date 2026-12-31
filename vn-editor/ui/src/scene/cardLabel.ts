import { expressionLabel } from "./expressionLabel";
import type { Step } from "../gen/Step";
import type { Variable } from "../gen/Variable";
import { formatCondition } from "../graph/condition";
import { t, tp, type MessageKey } from "../i18n";
import { assetDisplayName } from "../project/assetNames";
import { variableLabel } from "../variables/variables";
import { plainWords, type SummaryNames } from "./model";

/** A step card's words (QA P2-3): its kind in the "New moment" menu's words,
 * and what it holds in plain words, both translated, never a raw type, id or
 * value. `text` joins them as a moment card says it ("Choice: 2 answers"); a
 * line says who speaks and the start of its words. `missing`: the step points
 * at a scene that is gone (shown in the warning colour). */
export interface StepCardLabel {
  kind: string;
  detail: string;
  text: string;
  missing?: boolean;
}

/** About this many letters of a line on a card. */
export const CARD_LETTERS = 40;

/** A line's words cut near `max` letters at a word boundary, with "…". */
export function cardWords(text: string, max = CARD_LETTERS): string {
  const words = plainWords(text).replace(/\s+/g, " ").trim();
  if (words.length <= max) return words;
  const cut = words.slice(0, max);
  const space = cut.lastIndexOf(" ");
  // A very long first word is cut where it is.
  return `${(space >= max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const round = (value: number, places = 2) => String(Math.round(value * 10 ** places) / 10 ** places);

export function stepCardKind(step: Pick<Step, "type"> & { presentation?: unknown }): string {
  const kind = step.type === "line" && step.presentation === "caption" ? "caption" : step.type;
  return t(`strip.add.${kind}` as MessageKey);
}

/** A file by the name the Library shows for it; "not chosen" without one. */
function fileName(path: string | null | undefined): string {
  return path ? assetDisplayName(path) : t("card.notChosen");
}

export function stepCardLabel(step: Step, variables: Variable[] = [], names: SummaryNames = {}): StepCardLabel {
  const who = (id: string | null | undefined) => (id ? names.characters?.[id]?.display_name || id : "");
  const kind = stepCardKind(step);
  if (step.type === "line") {
    const words = cardWords(step.text);
    // "Line · Empty" on a step's card: the kind already says what is empty.
    if (!words) return { kind, detail: t("card.empty"), text: t("card.emptyLine") };
    const caption = step.presentation === "caption";
    const detail = !caption && step.speaker ? t("strip.cardLabel", { kind: who(step.speaker), detail: words }) : words;
    return { kind, detail, text: caption ? t("strip.cardLabel", { kind, detail: words }) : detail };
  }
  if (step.type === "jump" && step.to && names.scenes && !names.scenes[step.to]) {
    const detail = t("strip.sceneDeleted");
    return { kind, detail, text: t("strip.cardLabel", { kind, detail }), missing: true };
  }
  const detail = cardDetail(step, variables, names, who);
  return { kind, detail, text: detail ? t("strip.cardLabel", { kind, detail }) : kind };
}

function cardDetail(step: Step, variables: Variable[], names: SummaryNames, who: (id: string | null | undefined) => string): string {
  switch (step.type) {
    case "choice":
      return tp("scene.optionCount", step.options.length);
    case "hotspots": {
      const count = step.views?.length
        ? step.views.reduce((total, view) => total + (view.hotspots?.length ?? 0), 0)
        : step.hotspots?.length ?? 0;
      return String(count);
    }
    case "background":
      return fileName(step.asset);
    case "show":
      return [who(step.character) || "?", expressionLabel(step.expression)].filter(Boolean).join(" · ");
    case "hide":
      return who(step.character) || "?";
    case "music":
      return step.asset ? `${assetDisplayName(step.asset)}${step.loop ? ` ${t("summary.loop")}` : ""}` : t("summary.stopMusic");
    case "sound":
      return fileName(step.asset);
    case "camera": {
      const parts = [t("card.zoom", { zoom: round(step.zoom ?? 1) })];
      if (step.duration_ms) parts.push(t("card.ms", { ms: step.duration_ms }));
      return parts.join(" · ");
    }
    case "camera_shake":
      return t("card.ms", { ms: step.duration_ms });
    case "scene_effect": {
      const parts: string[] = [];
      if (step.blur != null) parts.push(t("card.blur", { value: round(step.blur, 1) }));
      if (step.dim != null) parts.push(t("card.dim", { value: round(step.dim) }));
      if (step.tint) parts.push(t("card.tint"));
      if (step.desaturate != null) parts.push(t("card.desaturate", { value: round(step.desaturate) }));
      return parts.length ? parts.join(" · ") : t("summary.emptyEffect");
    }
    case "set": {
      // Yes/no in the conditions' own words (shared with #tmjdp3h2).
      const value = typeof step.value === "boolean" ? t(step.value ? "condition.yes" : "condition.no") : String(step.value);
      const label = step.variable ? variableLabel({ meta: { variables } }, step.variable) : "?";
      return `${label} = ${value}`;
    }
    case "jump": {
      const condition = formatCondition(step.when, { meta: { variables } });
      const title = names.scenes?.[step.to]?.title || step.to || t("scene.pickScene");
      return condition ? `${title} ${t("summary.if", { condition })}` : title;
    }
    case "insert_show":
      return step.asset ? assetDisplayName(step.asset) : step.character ? who(step.character) : step.insert || "?";
    case "insert_hide":
      return step.insert || "?";
    default:
      return "";
  }
}
