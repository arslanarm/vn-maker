import type { StylePreset } from "../api/types";

/** The colours of a style card's stand-in (#cy9e4fyb): the style's title
 * background, its title button and that button's border as the accent. */
export function drawnColors(preset: StylePreset) {
  return {
    background: swatchColor(preset, "title.background_color", "#1a0e18"),
    button: swatchColor(preset, "title.button.normal.color", "#2a2f3a"),
    accent: swatchColor(preset, "title.button.normal.border.color", "#7896d2"),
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
