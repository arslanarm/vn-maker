import { describe, expect, it } from "vitest";
import type { AssetEntry, Theme } from "../api/types";
import { knownFontLicence, licenceBesideFont, roleFontPath, roleReach, withRoleFont } from "./fontLicence";

const PATHS = [
  "assets/fonts/Мой шрифт.ttf",
  "assets/fonts/Мой шрифт_LICENSE.txt",
  "assets/fonts/Old-Font.otf",
  "assets/fonts/old_font_LICENSE.txt",
  "assets/fonts/alone.ttf",
  "assets/fonts/OFL.txt",
];
const ASSETS = PATHS.map((path) => ({ path, kind: path.endsWith(".txt") ? "licence" : "font", bytes: 1 })) as AssetEntry[];
const theme = (fonts: unknown) => ({ fonts }) as unknown as Theme;

describe("the licence of a font (#7rpcdwri)", () => {
  it("is the file added with the font, by the same rule as vn-core", () => {
    expect(licenceBesideFont(PATHS[0], PATHS)).toBe(PATHS[1]);
    expect(licenceBesideFont(PATHS[2], PATHS)).toBe(PATHS[3]);
    expect(licenceBesideFont("assets/fonts/alone.ttf", PATHS)).toBeNull();
    expect(licenceBesideFont("assets/images/old_font.png", PATHS)).toBeNull();
  });

  it("a font for the lines is for all text, until names or menus have their own", () => {
    const own = { path: PATHS[0], license: PATHS[1] };
    expect(roleReach(null, "dialogue")).toBe("dialogue");
    expect(roleReach(theme({ dialogue: own, name: null, ui: null }), "dialogue")).toBe("dialogue");
    expect(roleReach(theme({ name: own }), "dialogue")).toBe("dialogue.rest");
    expect(roleReach(theme({ ui: own }), "dialogue")).toBe("dialogue.rest");
    expect(roleReach(theme({ ui: own }), "ui")).toBe("ui");
  });

  it("is the one the theme already gives the font, while that file is there", () => {
    const used = theme({ name: { path: PATHS[4], license: PATHS[5] } });
    expect(knownFontLicence(used, ASSETS, PATHS[4])).toBe(PATHS[5]);
    expect(knownFontLicence(used, ASSETS.slice(0, 5), PATHS[4])).toBeNull();
    expect(knownFontLicence(null, ASSETS, PATHS[0])).toBe(PATHS[1]);
  });

  it("goes to the role with the font, replacing the old font's bold and italic", () => {
    const before = theme({ dialogue: { path: "a.ttf", license: "a.txt", bold: { path: "b.ttf", license: "a.txt" } }, name: null });
    const after = withRoleFont(before, "dialogue", { path: PATHS[0], license: PATHS[1] });
    expect(after.fonts).toEqual({ dialogue: { path: PATHS[0], license: PATHS[1] }, name: null });
    expect(roleFontPath(after, "name")).toBe(PATHS[0]);
    expect(roleFontPath(withRoleFont(after, "dialogue", null), "name")).toBeNull();
  });
});
