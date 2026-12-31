import { describe, expect, it } from "vitest";
import { fileKind } from "./fileKind";
import { guessImportKind, importCount, importRefusal, needsLicence, type ImportFile, type ImportKind } from "./importPlan";

const file = (name: string, kind: ImportKind | null = guessImportKind(name), more: Partial<ImportFile> = {}): ImportFile => ({ name, kind, ...more });
const why = (files: ImportFile[], chosen = 0) => files.map((item) => importRefusal(item, files, chosen));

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

  it("asks for a licence only with a font: found, listed or chosen", () => {
    expect(needsLicence([file("a.png")])).toBe(false);
    expect(why([file("OFL.txt")])).toEqual(["licence_alone"]);
    expect(why([file("Own.ttf")])).toEqual(["font_needs_licence"]);
    expect(why([file("Own.ttf")], 1)).toEqual([null]);
    expect(why([file("Own.ttf", "font", { licence: "/fonts/OFL.txt" }), file("Other.ttf")])).toEqual([null, "font_needs_licence"]);
    expect(why([file("Own.ttf"), file("OFL.txt")])).toEqual([null, null]);
  });

  it("counts what goes in, without licences and refused files", () => {
    const files = [file("a.png"), file("a.ogg"), file("book.pdf"), file("Own.ttf"), file("OFL.txt"), file("Torn.ttf", "font", { refused: "damaged" })];
    expect(importCount(files, 0)).toBe(3);
    expect(importCount([file("Own.ttf")], 0)).toBe(0);
  });
});
