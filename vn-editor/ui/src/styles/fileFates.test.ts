import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import { fileFateText, fileGroup, fileGroups } from "./fileFates";

afterEach(() => setCurrentLocale("en"));

describe("style file fates in the try-on bar (#cy9e4fyb)", () => {
  it("names each field by its group", () => {
    expect(fileGroup("title.background")).toBe("titleBackground");
    expect(fileGroup("title.logo")).toBe("logo");
    expect(fileGroup("title.music")).toBe("titleMusic");
    expect(fileGroup("menus.background_images.pause")).toBe("menuBackgrounds");
    expect(fileGroup("fonts.ui")).toBe("fonts");
    expect(fileGroup("menus.button.sounds.click")).toBe("sounds");
    expect(fileGroup("dialogue.typewriter_sound.path")).toBe("sounds");
    expect(fileGroup("screen.icon")).toBe("icon");
    expect(fileGroup("title.button.normal.image")).toBe("frames");
    expect(fileGroup("dialogue.box.image")).toBe("frames");
  });

  it("lists each group once, in a fixed order", () => {
    expect(fileGroups(["fonts.ui", "title.logo", "fonts.dialogue", "menus.background_images.load", "title.background"])).toEqual([
      "titleBackground",
      "logo",
      "menuBackgrounds",
      "fonts",
    ]);
  });

  it("says what stays and what is replaced, en and ru; nothing when no file is touched", () => {
    const kept = ["title.background", "title.logo", "fonts.dialogue"];
    const replaced = ["title.button.normal.image", "dialogue.box.image"];
    expect(fileFateText(kept, replaced)).toEqual({
      kept: "Kept: title background, logo, fonts",
      replaced: "Replaced: button and dialogue-box frames — your pictures stay in the Library",
    });
    setCurrentLocale("ru");
    expect(fileFateText(kept, replaced)).toEqual({
      kept: "Останутся ваши: фон титула, логотип, шрифты",
      replaced: "Заменит: рамки кнопок и окна диалога — ваши картинки останутся в Библиотеке",
    });
    expect(fileFateText([], [])).toEqual({ kept: null, replaced: null });
    expect(fileFateText(kept, [])).toEqual({ kept: "Останутся ваши: фон титула, логотип, шрифты", replaced: null });
  });

  it("names three groups at most, then how many more", () => {
    const kept = ["title.background", "title.logo", "title.music", "fonts.ui", "screen.icon"];
    expect(fileFateText(kept, []).kept).toBe("Kept: title background, logo, title music and 2 more");
    setCurrentLocale("ru");
    expect(fileFateText(kept, []).kept).toBe("Останутся ваши: фон титула, логотип, музыка титула и ещё 2");
  });
});
