import { t } from "../i18n";

/** How an expression is called on the screen. The one every character starts
 * with has a word of its own; its name in the files stays `neutral`. */
export function expressionLabel(name: string): string {
  return name === "neutral" ? t("scene.expressionNeutral") : name;
}
