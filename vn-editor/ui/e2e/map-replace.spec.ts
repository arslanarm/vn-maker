import { expect, test, type Page } from "@playwright/test";
import { mapSettled } from "./map";

// A scene that already goes somewhere is dropped on another scene: the menu
// names the scene it goes to now, which "Go here instead of" would replace.

const TEXT = {
  en: { open: "Open demo project", map: "Map", replace: "Go here instead of “Talking with Anna”", choose: "Let the player choose" },
  ru: { open: "Открыть демо-проект", map: "Карта", replace: "Перейти сюда вместо «Talking with Anna»", choose: "Дать игроку выбор" },
} as const;

type Exit = { type: string; scene?: string };
const exitOf = (page: Page, id: string) =>
  page.evaluate((scene) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { exit: Exit }> } } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes[scene].exit;
  }, id);

async function dropOn(page: Page, from: string, to: string) {
  await mapSettled(page);
  const a = (await page.getByTestId(`scene-node-${from}`).boundingBox())!;
  const b = (await page.getByTestId(`scene-node-${to}`).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];
  test(`the replace menu names where the scene goes now (${locale})`, async ({ page }) => {
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByRole("button", { name: text.open }).click();
    await page.locator(".rail").getByRole("button", { name: text.map, exact: true }).click();
    await expect(page.getByTestId("scene-node-hallway")).toBeVisible();

    // Hallway → Talking with Anna first, then Hallway is dropped on Rooftop.
    await dropOn(page, "hallway", "talk");
    await expect.poll(() => exitOf(page, "hallway")).toEqual({ type: "goto", scene: "talk" });
    await dropOn(page, "hallway", "rooftop");
    const menu = page.getByTestId("map-connect-menu");
    await expect(menu.getByRole("menuitem").first()).toHaveText(text.replace);
    await expect(menu.getByRole("menuitem", { name: text.choose })).toBeVisible();

    await menu.getByRole("menuitem").first().click();
    await expect.poll(() => exitOf(page, "hallway")).toEqual({ type: "goto", scene: "rooftop" });
  });
}
