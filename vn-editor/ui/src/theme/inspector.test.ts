import { describe, expect, it } from "vitest";
import { themeForEditing } from "./defaults";
import { settingFor } from "./settingsCatalog";
import {
  allSettingsForOwner,
  inspectorRows,
  inspectorSettings,
  materializePath,
  searchSettings,
  settingChanged,
  shownSettingValue,
  updateSettingDocument,
} from "./inspector";
import type { Theme } from "../api/types";

describe("settings inspector", () => {
  it("selects 5–12 main settings for the dialogue box", () => {
    const rows = inspectorRows("game.dialogue.box");
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.length).toBeLessThanOrEqual(12);
    const settings = inspectorSettings("game.dialogue.box");
    expect(settings.map((item) => item.path)).toContain("dialogue.box.color");
    expect(settings.some((item) => item.path.startsWith("dialogue.box.padding"))).toBe(true);
    expect(settings.every((item) => !item.inactive)).toBe(true);
    const all = allSettingsForOwner("game.dialogue.box");
    expect(all.length).toBeGreaterThan(settings.length);
  });

  it("converts see-through opacity with shownValue/storedValue", () => {
    const setting = settingFor("dialogue.box.opacity")!;
    expect(setting.show).toBe("see_through");
    const theme = themeForEditing(null) as Theme;
    expect(shownSettingValue(theme, setting)).toBe(12);
    const next = updateSettingDocument(theme, setting, 40, false) as Theme;
    expect(next.dialogue.box.opacity).toBeCloseTo(0.6, 5);
    expect(settingChanged(next, setting)).toBe(true);
    expect(settingChanged(theme, setting)).toBe(false);
  });

  it("converts seconds and keeps plain numbers", () => {
    const theme = themeForEditing(null) as Theme;
    const width = settingFor("dialogue.box.layout.width")!;
    const edited = updateSettingDocument(theme, width, 600, false) as Theme;
    expect(edited.dialogue.box.layout.width).toBe(600);
    const fade = settingFor("transitions.scene.duration_ms")!;
    if (fade?.show === "seconds") {
      const next = updateSettingDocument(theme, fade, 0.4, false) as Theme;
      expect(next.transitions.scene.duration_ms).toBe(400);
      expect(shownSettingValue(next, fade)).toBe(0.4);
    }
  });

  it("searches everyday and technical words and names the owner", () => {
    const margin = searchSettings("margin", false);
    expect(margin.some((item) => /dialogue\.box\.padding/.test(item.path))).toBe(true);
    const technical = searchSettings("see_through", false);
    expect(technical.length).toBeGreaterThan(0);
    expect(technical.some((item) => item.owner !== null)).toBe(true);
  });

  it("materializes list wildcards for editing", () => {
    const theme = themeForEditing(null) as Theme;
    expect(materializePath("fonts.player_choices[].id", theme)).toBe("fonts.player_choices[0].id");
  });
});
