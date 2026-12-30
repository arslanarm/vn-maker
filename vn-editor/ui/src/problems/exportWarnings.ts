import type { Issue } from "../gen/Issue";
import { t, tp } from "../i18n";

/** Warnings Export lists above its checks (#34vvptaa): they don't block the
 * export, but the artist should see them before publishing. */
export const EXPORT_WARNING_KINDS: readonly string[] = ["empty_scene", "asset_missing_licence", "unrenderable_characters"];

export function exportWarnings(issues: readonly Issue[]): Issue[] {
  return issues.filter((issue) => issue.severity === "warning" && EXPORT_WARNING_KINDS.includes(issue.kind));
}

/** What a finished export says about letters: the same as «Problems», and that
 * the full font was not found when some are missing because of it. */
export function exportLetterWarnings(issues: readonly Issue[]): Issue[] {
  return issues.filter(
    (issue) => issue.kind === "unrenderable_characters" || (issue.kind === "font_fallback" && issue.reason === "detail"),
  );
}

/** Library names of the files an `asset_missing_licence` warning lists:
 * at most three, then "and N more". */
export function licenceFileList(issue: Issue): string {
  const names = (issue.params?.names ?? "").split("\n").filter((name) => name.length > 0);
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? t("visual.styleFileMore", { list: shown, count: names.length - 3 }) : shown;
}

/** The lines under the warning's short text: what the player gets, and for
 * files without a licence what to do before publishing. Empty for other kinds. */
export function exportWarningLines(issue: Issue, sceneTitle?: string): string[] {
  if (issue.kind === "empty_scene") {
    return [t("problems.consequence.emptyScene", { scene: sceneTitle || issue.params?.scene_title || issue.scene || "" })];
  }
  if (issue.kind === "asset_missing_licence") {
    const count = Number(issue.params?.count ?? "0") || 0;
    return [tp("problems.licenceDetail", count, { list: licenceFileList(issue) }), t("problems.consequence.licence")];
  }
  return [];
}
