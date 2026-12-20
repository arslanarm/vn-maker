import { describe, expect, it } from "vitest";
import { themeForEditing } from "./defaults";
import { settingFor } from "./settingsCatalog";
import { absentSettingValue, settingChanged, storedSettingValue, updateSettingDocument } from "./inspector";
import { resetPaths } from "../v2/settingsEdit";

// #gcqrk45y: "Show" of the title divider line has three states. No value
// keeps the old rule (shown while the logo has no reflection); a click stores
// the artist's choice; Reset removes it again.
describe("title divider Show switch", () => {
  const show = settingFor("title.divider.enabled")!;
  const PATH = "title.divider.enabled";

  it("is in the catalog with the line's other settings", () => {
    expect(show.control).toBe("switch");
    expect(show.owner).toBe("title.divider");
    expect(show.whenAbsent).toEqual({ notOf: "title.logo_reflection.enabled" });
    for (const path of ["title.divider.color", "title.divider.thickness_px", "title.divider.y_pct"]) {
      expect(settingFor(path)?.owner).toBe("title.divider");
    }
    expect(settingFor("title.divider.thickness_px")).toMatchObject({ min: 1, max: 40 });
    expect(settingFor("title.divider.y_pct")).toMatchObject({ min: 0, max: 100 });
  });

  it("shows what the game draws until the artist chooses", () => {
    const plain = themeForEditing({ theme_version: 4 });
    expect(absentSettingValue(plain, show, PATH)).toBe(true);
    expect(storedSettingValue(plain, show)).toBe(true);
    expect(settingChanged(plain, show)).toBe(false);

    const mirrored = themeForEditing({ theme_version: 4, title: { logo_reflection: { enabled: true } } });
    expect(storedSettingValue(mirrored, show)).toBe(false);
    expect(settingChanged(mirrored, show)).toBe(false);
  });

  it("stores an explicit choice, which then wins over the reflection, and Reset removes it", () => {
    const mirrored = themeForEditing({ theme_version: 4, title: { logo_reflection: { enabled: true } } });
    const shown = updateSettingDocument(mirrored, show, true, false);
    expect(shown.title.divider.enabled).toBe(true);
    expect(storedSettingValue(shown, show)).toBe(true);
    expect(settingChanged(shown, show)).toBe(true);

    const hidden = updateSettingDocument(themeForEditing({ theme_version: 4 }), show, false, false);
    expect(storedSettingValue(hidden, show)).toBe(false);
    expect(settingChanged(hidden, show)).toBe(true);

    const reset = resetPaths({ paths: [PATH], setting: show, document: shown, isScreens: false }) as any;
    expect(reset.title.divider).not.toHaveProperty("enabled");
    expect(storedSettingValue(reset, show)).toBe(false);
    expect(settingChanged(reset, show)).toBe(false);
  });
});
