/** The words about a look that comes from a built-in style (#82baaisc). */
import type { ConfirmQuestion } from "../confirm";
import { t } from "../i18n";
import type { StyleElement, StyleOrigin } from "./style";

/** "Custom, based on “Paper”", with a word about the artist's own changes. */
export function originLabel(origin: StyleOrigin, name: string): string {
  return t(origin.edited ? "visual.styleBasedOnEdited" : "visual.styleBasedOn", { name });
}

/** Names of what stays the artist's: three at most, then "and N more". */
function keptNames(kept: StyleElement[]): string {
  const list = kept.slice(0, 3).map((id) => t(`visual.styleElement.${id}`)).join(", ");
  return kept.length > 3 ? t("visual.styleFileMore", { list, count: kept.length - 3 }) : list;
}

export function newVersionQuestion(name: string, kept: StyleElement[]): ConfirmQuestion {
  const message = t("visual.styleNewVersionConfirm");
  return {
    title: t("visual.styleNewVersionTitle", { name }),
    message: kept.length ? `${message}\n${t("visual.styleNewVersionKept", { list: keptNames(kept) })}` : message,
    action: t("visual.styleNewVersionAction"),
  };
}
