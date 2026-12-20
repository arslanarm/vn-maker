import { describe, expect, it } from "vitest";
import { SETTINGS } from "./settingsCatalog";
import { settingScope, settingScopeLabel } from "./settingScope";

describe("setting scope", () => {
  it("knows the owner and the path of every catalog setting", () => {
    expect(SETTINGS.length).toBeGreaterThan(900);
    const unknown = SETTINGS.flatMap((setting) =>
      [setting.owner, setting.path].filter((id): id is string => !!id && settingScope(id) === null),
    );
    expect(unknown).toEqual([]);
  });

  it("never calls a title or credits setting a change to every scene", () => {
    const wrong = SETTINGS.filter((setting) => {
      const ids = [setting.owner, setting.path].filter((id): id is string => !!id);
      const onOneScreen = ids.some((id) => /^(title|extras\.credits)(\.|$)/.test(id));
      return onOneScreen && ids.some((id) => settingScope(id) === "game");
    }).map((setting) => setting.path);
    expect(wrong).toEqual([]);
  });

  it("gives an owner and its own paths the same screen", () => {
    const differ = SETTINGS.filter(
      (setting) =>
        setting.owner &&
        /^(title|extras|help|save_slots|options|splash)\./.test(setting.path) &&
        settingScope(setting.owner) !== settingScope(setting.path),
    ).map((setting) => `${setting.owner} ${setting.path}`);
    expect(differ).toEqual([]);
  });

  it("names the screen of each kind of inspector", () => {
    const cases: [string, string, string][] = [
      ["extras.credits", "Credits screen", "Экран «Титры»"],
      ["extras.credits.asset-credits", "Credits screen", "Экран «Титры»"],
      ["extras.credits.auto_scroll", "Credits screen", "Экран «Титры»"],
      ["strings.headings.asset_credits", "Credits screen", "Экран «Титры»"],
      ["title.logo", "Title screen", "Титульный экран"],
      ["title.divider", "Title screen", "Титульный экран"],
      ["title.button.new_game", "Title screen", "Титульный экран"],
      ["game.dialogue.box", "Changes every scene", "Каждая сцена игры"],
      ["game.quick.button.save", "Changes every scene", "Каждая сцена игры"],
      ["transitions.scene.kind", "Changes every scene", "Каждая сцена игры"],
      ["extras.jukebox", "Extras screen", "Экран «Дополнительно»"],
      ["help.section.keyboard", "Help screen", "Экран «Помощь»"],
      ["save.slots", "Save and Load screens", "Экраны «Сохранение» и «Загрузка»"],
      ["options.tabs", "Settings screen", "Экран «Настройки»"],
      ["splash.text.disclaimer", "Splash screen", "Заставка"],
      ["menus.buttons", "All menu screens", "Все экраны меню"],
      ["fonts.ui.path", "All screens", "Все экраны"],
      ["something.new", "All screens", "Все экраны"],
    ];
    for (const [id, en, ru] of cases) {
      expect([id, settingScopeLabel(id, false), settingScopeLabel(id, true)]).toEqual([id, en, ru]);
    }
  });
});
