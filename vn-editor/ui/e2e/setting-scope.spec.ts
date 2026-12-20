// The scope band above an inspector names the screen the settings act on
// (#246fxkby): Credits and Title rows no longer say "every scene"; the
// dialogue box still does.
import { expect, test, type Page } from "@playwright/test";

const L = {
  en: {
    open: "Open demo project",
    screens: "Screens",
    credits: "On Extras › Credits",
    title: "On the Title screen",
    game: "In-game, every scene",
    save: "On the Save and Load screens",
    menus: "On all screens",
  },
  ru: {
    open: "Открыть демо-проект",
    screens: "Экраны",
    credits: "На экране «Дополнительно» › «Титры»",
    title: "На экране «Титул»",
    game: "В игре, в каждой сцене",
    save: "На экранах «Сохранение» и «Загрузка»",
    menus: "На всех экранах",
  },
} as const;

async function inspect(page: Page, card: string, owner: string) {
  await page.getByTestId(`strip-card-${card}`).click();
  await page.evaluate((id) => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    state.setVisualSelectedId(id);
  }, owner);
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", owner);
  return page.getByTestId("v2-scope-band");
}

for (const lang of ["en", "ru"] as const) {
  const l = L[lang];

  test(`scope band names the screen of the setting (${lang})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
    await page.goto("/");
    await page.getByRole("button", { name: l.open }).click();
    await page.getByRole("button", { name: l.screens, exact: true }).click();

    // Credits: the auto-scroll row lives in this inspector.
    const credits = await inspect(page, "extras", "extras.credits.main");
    await expect(page.getByTestId("inspector-setting-extras.credits.auto_scroll")).toBeVisible();
    await expect(credits).toHaveText(l.credits);
    await expect(credits).toHaveAttribute("data-scope", "credits");

    const title = await inspect(page, "title", "title.logo");
    await expect(title).toHaveText(l.title);
    await expect(title).toHaveAttribute("data-scope", "title");

    const box = await inspect(page, "game", "game.dialogue.box");
    await expect(box).toHaveText(l.game);
    await expect(box).toHaveAttribute("data-scope", "game");

    const save = await inspect(page, "save", "save.slots");
    await expect(save).toHaveText(l.save);
    await expect(save).toHaveAttribute("data-scope", "save_load");

    const menus = await inspect(page, "settings", "menus.buttons");
    await expect(menus).toHaveText(l.menus);
    await expect(menus).toHaveAttribute("data-scope", "all");
  });
}
