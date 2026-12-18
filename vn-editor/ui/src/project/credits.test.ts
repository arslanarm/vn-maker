import { describe, expect, it } from "vitest";
import type { AssetEntry } from "../api/types";
import { appendAssetCreditLines, creditAssetNames, creditsHaveText, unfilledCreditLines } from "./credits";

const asset = (path: string, kind: AssetEntry["kind"] = "image", extra: Partial<AssetEntry> = {}): AssetEntry => ({ path, kind, bytes: 1, ...extra });

describe("credits text (M7)", () => {
  it("adds one line per file name to an empty text, ru and en", () => {
    expect(appendAssetCreditLines("", ["bg_rooftop.png", "theme.ogg"], "ru")).toBe(
      "bg_rooftop.png — автор: …, лицензия: …\ntheme.ogg — автор: …, лицензия: …\n",
    );
    expect(appendAssetCreditLines("", ["bg_rooftop.png"], "en")).toBe("bg_rooftop.png — author: …, licence: …\n");
  });

  it("skips files already named in the text and keeps the text as it was, new lines after a blank line", () => {
    const text = "Music: bg_rooftop.png by me";
    const next = appendAssetCreditLines(text, ["bg_rooftop.png", "anna.png"], "en");
    expect(next.startsWith(text)).toBe(true);
    expect(next).toBe(`${text}\n\nanna.png — author: …, licence: …\n`);
    expect(appendAssetCreditLines("a\n", ["b.png"], "en")).toBe("a\n\nb.png — author: …, licence: …\n");
    expect(appendAssetCreditLines("a\n\n", ["b.png"], "en")).toBe("a\n\nb.png — author: …, licence: …\n");
  });

  it("changes nothing when every file is already there", () => {
    const once = appendAssetCreditLines("", ["a.png", "b.png"], "ru");
    expect(appendAssetCreditLines(once, ["a.png", "b.png"], "ru")).toBe(once);
  });

  it("uses file names, not paths, and leaves out licence texts and animation frames", () => {
    expect(creditAssetNames([
      asset("assets/images/bg_rooftop.png"),
      asset("assets/fonts/OFL.txt", "licence"),
      asset("assets/images/walk_01.png", "image", { animation_source: true }),
      asset("assets/images/walk.anim.json", "animation"),
      asset("assets/audio/theme.ogg", "audio"),
    ])).toEqual(["bg_rooftop.png", "walk.anim.json", "theme.ogg"]);
  });

  it("counts the lines still to fill in", () => {
    expect(unfilledCreditLines("")).toBe(0);
    const text = appendAssetCreditLines("", ["a.png", "b.png", "c.png"], "en");
    expect(unfilledCreditLines(text)).toBe(3);
    const filled = text.replace("a.png — author: …, licence: …", "a.png — author: Me, licence: CC0");
    expect(unfilledCreditLines(filled)).toBe(2);
    expect(unfilledCreditLines("x.png — author: ..., licence: CC0")).toBe(1);
  });

  it("treats a blank text as no file", () => {
    expect(creditsHaveText("")).toBe(false);
    expect(creditsHaveText(" \n")).toBe(false);
    expect(creditsHaveText(null)).toBe(false);
    expect(creditsHaveText("x")).toBe(true);
  });
});
