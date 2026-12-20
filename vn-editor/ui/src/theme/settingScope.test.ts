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
      ["extras.credits", "On Extras › Credits", "На экране «Дополнительно» › «Титры»"],
      ["extras.credits.asset-credits", "On Extras › Credits", "На экране «Дополнительно» › «Титры»"],
      ["extras.credits.auto_scroll", "On Extras › Credits", "На экране «Дополнительно» › «Титры»"],
      ["strings.headings.asset_credits", "On Extras › Credits", "На экране «Дополнительно» › «Титры»"],
      ["credits[].title", "On Extras › Credits", "На экране «Дополнительно» › «Титры»"],
      ["title.logo", "On the Title screen", "На экране «Титул»"],
      ["title.divider", "On the Title screen", "На экране «Титул»"],
      ["title.button.new_game", "On the Title screen", "На экране «Титул»"],
      ["game.dialogue.box", "In-game, every scene", "В игре, в каждой сцене"],
      ["game.quick.button.save", "In-game, every scene", "В игре, в каждой сцене"],
      ["transitions.scene.kind", "In-game, every scene", "В игре, в каждой сцене"],
      ["extras.jukebox", "On the Extras screen", "На экране «Дополнительно»"],
      ["achievements[].title", "On the Extras screen", "На экране «Дополнительно»"],
      ["help.section.keyboard", "On the Help screen", "На экране «Помощь»"],
      ["save.slots", "On the Save and Load screens", "На экранах «Сохранение» и «Загрузка»"],
      ["options.tabs", "On the Settings screen", "На экране «Настройки»"],
      ["splash.text.disclaimer", "On the Splash screen", "На экране «Заставка»"],
      ["menus.buttons", "On all screens", "На всех экранах"],
      ["game.toast", "On all screens", "На всех экранах"],
      ["toasts.color", "On all screens", "На всех экранах"],
      ["fonts.ui.path", "On all screens", "На всех экранах"],
      ["something.new", "On all screens", "На всех экранах"],
    ];
    for (const [id, en, ru] of cases) {
      expect([id, settingScopeLabel(id, false), settingScopeLabel(id, true)]).toEqual([id, en, ru]);
    }
  });
});
