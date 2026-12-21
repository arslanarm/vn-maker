import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { StylePreset } from "../api/types";
import { drawnColors } from "./drawnColors";

// #cy9e4fyb (QA P2-5): a style card's sample words are readable on the style's
// own colours, for every built-in style.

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
    it(`${file}: sample words and title are at least 4.5:1 on the style's colours`, () => {
      const preset = JSON.parse(fs.readFileSync(path.join(PRESETS, file), "utf8")) as StylePreset;
      const colors = drawnColors(preset);
      // Every colour is the style's own, not a stand-in.
      for (const value of Object.values(colors)) expect(value).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(contrast(colors.text, colors.box)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.title, colors.background)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
