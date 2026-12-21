import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { StylePreset } from "../api/types";
import { drawnColors } from "./drawnColors";

// #cy9e4fyb (QA P2-5): a style card's stand-in, until its still comes, is
// drawn in the style's own colours (no words), for every built-in style.

const PRESETS = path.resolve(__dirname, "../../../../presets");

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("style card samples (#cy9e4fyb)", () => {
  const files = fs.readdirSync(PRESETS).filter((file) => file.endsWith(".vnstyle.json"));

  it("reads all six built-in styles", () => {
    expect(files).toHaveLength(6);
  });

  for (const file of files) {
    it(`${file}: the stand-in is drawn in the style's own colours, its button set off from the background`, () => {
      const preset = JSON.parse(fs.readFileSync(path.join(PRESETS, file), "utf8")) as StylePreset;
      const colors = drawnColors(preset);
      // Every colour is the style's own, not a stand-in's default.
      expect(colors.background).toBe((preset.theme as any).title.background_color);
      expect(colors.button).toBe((preset.theme as any).title.button.normal.color);
      expect(colors.accent).toBe((preset.theme as any).title.button.normal.border.color);
      // The button's border shows on the background.
      expect(contrast(colors.accent, colors.background)).toBeGreaterThanOrEqual(1.3);
    });
  }
});
