import fs from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale, t } from "../i18n";

// The tutorial story quotes editor buttons; F16 keeps them the same words as the UI.
const story = (lang: "en" | "ru", scene: string) =>
  JSON.parse(fs.readFileSync(`../../examples/tutorial/${lang}/scenes/${scene}.json`, "utf8")) as { steps: { text?: string }[] };
const quote = { en: (s: string) => `“${s}”`, ru: (s: string) => `«${s}»` };

afterEach(() => setCurrentLocale("en"));

describe("the tutorial story names editor buttons as the editor does", () => {
  for (const lang of ["en", "ru"] as const) {
    it(`${lang}: the style lesson says the style bar's button`, () => {
      setCurrentLocale(lang);
      const texts = story(lang, "gallery").steps.map((step) => step.text ?? "").join("\n");
      expect(texts).toContain(quote[lang](t("visual.applyStyle")));
    });
    it(`${lang}: the scenes lesson says the strip's button`, () => {
      setCurrentLocale(lang);
      const texts = story(lang, "welcome").steps.map((step) => step.text ?? "").join("\n");
      expect(texts).toContain(quote[lang](t("strip.showEveryStep")));
    });
  }
});
