/** What «Use this style» does to the project's files (#cy9e4fyb), said in the
 * try-on bar: the artist's own files it keeps, and what it replaces. Field
 * paths come from the core merge (`kept`, `replaced`); here they are named by
 * group, once each, in a fixed order. */
import { t } from "../i18n";

export type FileGroup = "titleBackground" | "logo" | "titleMusic" | "menuBackgrounds" | "fonts" | "sounds" | "icon" | "frames";

const ORDER: FileGroup[] = ["titleBackground", "logo", "titleMusic", "menuBackgrounds", "fonts", "sounds", "icon", "frames"];

/** The group a theme file field belongs to. */
export function fileGroup(field: string): FileGroup {
  if (field === "title.background") return "titleBackground";
  if (field === "title.logo") return "logo";
  if (field === "title.music") return "titleMusic";
  if (field.startsWith("menus.background_images.")) return "menuBackgrounds";
  if (field.startsWith("fonts.")) return "fonts";
  if (field.includes(".sounds.") || field === "dialogue.typewriter_sound.path") return "sounds";
  if (field === "screen.icon") return "icon";
  return "frames";
}

/** Groups of `fields`, each once, in the bar's order. */
export function fileGroups(fields: string[]): FileGroup[] {
  const present = new Set(fields.map(fileGroup));
  return ORDER.filter((group) => present.has(group));
}

/** The names of `groups`: three at most, then "and N more". */
function names(groups: FileGroup[]): string {
  const shown = groups.slice(0, 3).map((group) => t(`visual.styleFile.${group}`)).join(", ");
  return groups.length > 3 ? t("visual.styleFileMore", { list: shown, count: groups.length - 3 }) : shown;
}

/** The bar's two lines, each only when it has something to say: the artist's
 * own files that stay, and their files the style replaces (which stay in the
 * Library). Null when there is none of either. */
export function fileFateText(kept: string[], replaced: string[]): { kept: string | null; replaced: string | null } {
  const keptGroups = fileGroups(kept);
  const replacedGroups = fileGroups(replaced);
  return {
    kept: keptGroups.length ? t("visual.styleKeeps", { list: names(keptGroups) }) : null,
    replaced: replacedGroups.length ? t("visual.styleReplaces", { list: names(replacedGroups) }) : null,
  };
}
