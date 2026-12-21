import type { StylePreset } from "../api/types";

/** The colours of a style's drawn stand-in card: its title screen and
 * dialogue box (#cy9e4fyb: its sample words must read on them). */
export function drawnColors(preset: StylePreset) {
  return {
    background: swatchColor(preset, "title.background_color", "#1a0e18"),
    title: swatchColor(preset, "title.title_text.color", "#e4eaf8"),
    box: swatchColor(preset, "dialogue.box.color", "#080a12"),
    text: swatchColor(preset, "dialogue.text.color", "#f6e7cf"),
    border: swatchColor(preset, "dialogue.box.border.color", "#7896d2"),
  };
}

export function swatchColor(preset: StylePreset, path: string, fallback: string): string {
  let value: unknown = preset.theme;
  for (const key of path.split(".")) {
    if (typeof value !== "object" || value === null) return fallback;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === "string" ? value : fallback;
}
