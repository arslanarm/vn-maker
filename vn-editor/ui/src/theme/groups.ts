import type { Theme } from "./defaults";

export type ThemeGroupId =
  | "screen"
  | "dialogue"
  | "name"
  | "quick_bar"
  | "title"
  | "menus"
  | "choices"
  | "controls"
  | "saves"
  | "transitions"
  | "fonts"
  | "hotspots_captions"
  | "sounds"
  | "texts";

export const THEME_GROUPS: { id: ThemeGroupId; titleKey: string }[] = [
  { id: "screen", titleKey: "theme.group.screen" },
  { id: "dialogue", titleKey: "theme.group.dialogue" },
  { id: "name", titleKey: "theme.group.name" },
  { id: "quick_bar", titleKey: "theme.group.quick_bar" },
  { id: "title", titleKey: "theme.group.title" },
  { id: "menus", titleKey: "theme.group.menus" },
  { id: "choices", titleKey: "theme.group.choices" },
  { id: "controls", titleKey: "theme.group.controls" },
  { id: "saves", titleKey: "theme.group.saves" },
  { id: "transitions", titleKey: "theme.group.transitions" },
  { id: "fonts", titleKey: "theme.group.fonts" },
  { id: "hotspots_captions", titleKey: "theme.group.hotspots_captions" },
  { id: "sounds", titleKey: "theme.group.sounds" },
  { id: "texts", titleKey: "theme.group.texts" },
];

const ATOMIC_PATHS = new Set([
  "dialogue.typewriter_sound",
  "fonts.dialogue",
  "fonts.name",
  "fonts.ui",
  "title.buttons",
  "quick_bar.buttons",
]);

export function flattenTheme(value: unknown, prefix = "", out: string[] = []): string[] {
  if (Array.isArray(value) || (prefix !== "" && ATOMIC_PATHS.has(prefix))) {
    if (prefix) out.push(prefix);
    return out;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      flattenTheme(child, prefix ? `${prefix}.${key}` : key, out);
    }
    return out;
  }
  if (prefix) out.push(prefix);
  return out;
}

export function groupForPath(path: string): ThemeGroupId | null {
  if (path === "theme_version") return null;
  if (
    path === "dialogue.typewriter_sound" ||
    path === "title.music" ||
    /\.sounds\.(hover|click)$/.test(path)
  ) {
    return "sounds";
  }
  if (path.startsWith("menus.slider.") || path.startsWith("menus.checkbox.")) {
    return "controls";
  }
  if (
    path.startsWith("dialogue.mode") ||
    path.startsWith("dialogue.adv.")
  ) {
    return "dialogue";
  }
  if (path === "options" || path.startsWith("options.")) return "controls";
  if (path.startsWith("inserts.")) return "controls";
  if (
    path.startsWith("menus.") ||
    path.startsWith("extras.") ||
    path.startsWith("help.") ||
    path.startsWith("splash.") ||
    path === "title.buttons"
  ) {
    return "menus";
  }
  if (path.startsWith("title.")) return "title";
  if (path.startsWith("choices.")) return "choices";
  if (path.startsWith("quick_bar.")) return "quick_bar";
  if (path.startsWith("dialogue.name.")) return "name";
  if (
    path.startsWith("dialogue.box.") ||
    path.startsWith("dialogue.text.") ||
    path.startsWith("dialogue.continue_indicator.")
  ) {
    return "dialogue";
  }
  if (path.startsWith("fonts.")) return "fonts";
  if (path.startsWith("hotspots.") || path.startsWith("captions.")) return "hotspots_captions";
  if (path.startsWith("save_slots.")) return "saves";
  if (path.startsWith("toasts.")) return "controls";
  if (path.startsWith("transitions.")) return "transitions";
  if (path.startsWith("strings.")) return "texts";
  if (path.startsWith("screen.")) return "screen";
  return null;
}

export function groupedFields(theme: Theme): Map<ThemeGroupId, string[]> {
  const groups = new Map<ThemeGroupId, string[]>();
  for (const path of flattenTheme(theme)) {
    const group = groupForPath(path);
    if (!group) continue;
    const paths = groups.get(group) ?? [];
    paths.push(path);
    groups.set(group, paths);
  }
  return groups;
}
