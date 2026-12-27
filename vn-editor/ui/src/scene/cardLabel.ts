import type { Step } from "../gen/Step";
import type { Variable } from "../gen/Variable";
import { formatCondition } from "../graph/condition";
import { t, tp, type MessageKey } from "../i18n";
import { variableLabel } from "../variables/variables";
import { plainWords, type SummaryNames } from "./model";
import { cleanAssetName } from "./moments";

/** A step card's words (QA P2-3): its kind in the add menu's words, and what
 * it holds in plain words, both translated, never a raw type or id.
 * `text` joins them as the card says it ("Choice: 2 answers"); a line says
 * who speaks and the start of its words instead. */
export interface StepCardLabel {
  kind: string;
  detail: string;
  text: string;
}

const round = (value: number, places = 2) => String(Math.round(value * 10 ** places) / 10 ** places);

export function stepCardKind(step: Pick<Step, "type"> & { presentation?: unknown }): string {
  const kind = step.type === "line" && step.presentation === "caption" ? "caption" : step.type;
  return t(`strip.add.${kind}` as MessageKey);
}

export function stepCardLabel(step: Step, variables: Variable[] = [], names: SummaryNames = {}): StepCardLabel {
  const who = (id: string | null | undefined) => (id ? names.characters?.[id]?.display_name || id : "");
  const kind = stepCardKind(step);
  const detail = cardDetail(step, variables, names, who);
  if (step.type === "line") {
    // A caption says so; a line says who speaks (its detail already does).
    const captioned = step.presentation === "caption" && plainWords(step.text).trim();
    return { kind, detail, text: captioned ? t("strip.cardLabel", { kind, detail }) : detail };
  }
  return { kind, detail, text: detail ? t("strip.cardLabel", { kind, detail }) : kind };
}

function cardDetail(step: Step, variables: Variable[], names: SummaryNames, who: (id: string | null | undefined) => string): string {
  switch (step.type) {
    case "line": {
      const words = plainWords(step.text).trim();
      if (!words) return t("summary.emptyLine");
      if (step.presentation === "caption" || !step.speaker) return words;
      return t("strip.cardLabel", { kind: who(step.speaker), detail: words });
    }
    case "choice":
      return tp("scene.optionCount", step.options.length);
    case "hotspots": {
      const count = step.views?.length
        ? step.views.reduce((total, view) => total + (view.hotspots?.length ?? 0), 0)
        : step.hotspots?.length ?? 0;
      return tp("card.hotspotCount", count);
    }
    case "background":
      return step.asset ? cleanAssetName(step.asset).replace(/\.anim$/, "") : t("summary.noImage");
    case "show":
      return [who(step.character) || "?", step.expression].filter(Boolean).join(" · ");
    case "hide":
      return who(step.character) || "?";
    case "music":
      return step.asset ? `${cleanAssetName(step.asset)}${step.loop ? ` ${t("summary.loop")}` : ""}` : t("summary.stopMusic");
    case "sound":
      return step.asset ? cleanAssetName(step.asset) : t("summary.noSound");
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
      const variable = variables.find((item) => item.id === step.variable);
      const value = variable?.kind === "bool" || typeof step.value === "boolean"
        ? (step.value ? t("project.yes") : t("project.no"))
        : String(step.value);
      const label = step.variable ? variableLabel({ meta: { variables } }, step.variable) : "?";
      return `${label} = ${value}`;
    }
    case "jump": {
      const condition = formatCondition(step.when, { meta: { variables } });
      const title = names.scenes?.[step.to]?.title || step.to;
      return condition ? `${title} ${t("summary.if", { condition })}` : title;
    }
    case "insert_show":
      return step.asset ? cleanAssetName(step.asset) : step.character ? who(step.character) : step.insert || "?";
    case "insert_hide":
      return step.insert || "?";
    default:
      return "";
  }
}
