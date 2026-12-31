import { describe, expect, it } from "vitest";
import { fileKind } from "./fileKind";
import { fontsOf, guessImportKind, importCount, importRefusal, licencesOf, type ImportFile, type ImportKind } from "./importPlan";

const file = (name: string, kind: ImportKind | null = guessImportKind(name), more: Partial<ImportFile> = {}): ImportFile => ({ name, kind, ...more });
const why = (files: ImportFile[]) => files.map((item) => importRefusal(item, files));

describe("the Library's import (#9efjegsa)", () => {
  it("takes a file for the same type as the shelf", () => {
    for (const name of ["a.PNG", "b.jpeg", "c.ogg", "d.mp3", "e.ttf", "f.txt", "g.pdf"]) {
      expect(guessImportKind(name) ?? "other").toBe(fileKind({ name }));
    }
    expect(["bg.png", "rain.ogg", "Own.otf", "OFL.txt", "book.pdf"].map(guessImportKind)).toEqual(["image", "audio", "font", "licence", null]);
  });

  it("keeps back what doesn't fit its type, and says why", () => {
    expect(why([file("a.png"), file("a.ogg"), file("book.pdf"), file("a.png", "audio"), file("a.flac")])).toEqual([null, null, "unknown", "audio", "audio"]);
    expect(why([file("Own.ttf", "licence")])).toEqual(["font_as_licence"]);
  });

  it("asks for a licence only with a font: found or listed", () => {
    expect(why([file("OFL.txt")])).toEqual(["licence_alone"]);
    expect(why([file("Own.ttf")])).toEqual(["font_needs_licence"]);
    expect(why([file("Own.ttf", "font", { licence: "/fonts/OFL.txt" }), file("Other.ttf")])).toEqual([null, "font_needs_licence"]);
    expect(why([file("Own.ttf"), file("OFL.txt")])).toEqual([null, null]);
    expect(why([file("Torn.ttf", "font", { refused: "damaged" }), file("OFL.txt")])).toEqual([null, "licence_alone"]);
  });

  it("tells which font a licence is for, and loses none", () => {
    const ofl = file("OFL.txt", "licence", { path: "/a/OFL.txt" }), own = file("Own.ttf");
    const beside = file("Bold.ttf", "font", { licence: "/b/Bold.txt" }), same = file("Same.ttf", "font", { licence: "/a/OFL.txt" });
    // Bold keeps the one next to it; the listed one is for the font without.
    expect(licencesOf(beside, [own, beside, ofl])).toEqual({ listed: [], found: "/b/Bold.txt" });
    expect(fontsOf(ofl, [own, beside, ofl])).toEqual([own]);
    // The same file, found and listed, is one licence.
    expect(licencesOf(same, [same, ofl])).toEqual({ listed: [ofl], found: null });
    expect(licencesOf(beside, [beside, ofl])).toEqual({ listed: [ofl], found: "/b/Bold.txt" });
    expect(fontsOf(ofl, [own, same, ofl])).toEqual([own, same]);
  });

  it("counts what goes in, without licences and refused files", () => {
    const files = [file("a.png"), file("a.ogg"), file("book.pdf"), file("Own.ttf"), file("OFL.txt"), file("Torn.ttf", "font", { refused: "damaged" })];
    expect(importCount(files)).toBe(3);
    expect(importCount([file("Own.ttf")])).toBe(0);
  });
});
