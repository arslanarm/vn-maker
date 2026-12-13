import type { Theme } from "../api/types";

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
  | "sounds"
  | "texts";

export const THEME_GROUPS: { id: ThemeGroupId; title: string }[] = [
  { id: "screen", title: "Screen" },
  { id: "dialogue", title: "Dialogue window" },
  { id: "name", title: "Speaker name" },
  { id: "quick_bar", title: "Quick bar" },
  { id: "title", title: "Title screen" },
  { id: "menus", title: "Menus and buttons" },
  { id: "choices", title: "Choices" },
  { id: "controls", title: "Sliders and switches" },
  { id: "saves", title: "Save slots" },
  { id: "transitions", title: "Transitions" },
  { id: "fonts", title: "Fonts" },
  { id: "sounds", title: "Sounds" },
  { id: "texts", title: "Texts" },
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
  if (path.startsWith("menus.") || path === "title.buttons") return "menus";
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
  if (path.startsWith("save_slots.")) return "saves";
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
