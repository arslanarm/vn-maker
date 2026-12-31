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
    it(`${lang}: the map and the browser are named as in the editor, and no old names are left`, () => {
      setCurrentLocale(lang);
      const texts = (scene: string) => story(lang, scene).steps.map((step) => step.text ?? "").join("\n");
      expect(texts("workshop")).toContain(lang === "ru" ? "«Карту»" : t("shell.tab.map"));
      expect(texts("finale")).toContain(lang === "ru" ? `«${t("export.targetLabel.web")}»` : t("export.targetLabel.web"));
      expect(texts("finale").toLowerCase()).toContain(t("tutorial.step.export_web").toLowerCase());
      expect(t("tutorial.step.export_web")).not.toMatch(/веб|web/i);
      for (const scene of ["welcome", "workshop", "gallery", "finale"]) {
        expect(texts(scene)).not.toMatch(/граф|«Веб»|Настроить|Правка на превью|наведи|graph|Configure|Edit on preview|choose Web|web build|веб-сборк|point at/);
      }
    });
    it(`${lang}: the scenes lesson says the strip's button`, () => {
      setCurrentLocale(lang);
      const texts = story(lang, "welcome").steps.map((step) => step.text ?? "").join("\n");
      expect(texts).toContain(quote[lang](t("strip.showEveryStep")));
    });
  }
});
