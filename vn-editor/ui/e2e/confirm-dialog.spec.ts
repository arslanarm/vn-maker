import { expect, test, type Locator, type Page } from "@playwright/test";

/** Everything the five places could change. */
const document_ = (page: Page) =>
  page.evaluate(() => {
    const { snapshot } = (window as unknown as { __VN_EDITOR_STORE__: { getState(): { snapshot: Record<string, unknown> } } }).__VN_EDITOR_STORE__.getState();
    return JSON.stringify([snapshot.project, snapshot.theme, snapshot.screens]);
  });

async function openDemo(page: Page, lang: "en" | "ru") {
  // As in the desktop editor, where the native dialogs do not wait (#as4h2wbq):
  // they return a promise, which every `if` takes for a yes.
  await page.addInitScript(() => {
    window.confirm = (() => Promise.resolve(false)) as unknown as typeof window.confirm;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
}

const variable = (page: Page) => page.locator(".variable-row").filter({ has: page.locator('input[aria-label$="met_anna"]') });

type Place = {
  name: string;
  open: (page: Page, ru: boolean) => Promise<unknown>;
  /** What asks the question: a button, or the select of a type. */
  opener: (page: Page, ru: boolean) => Locator;
  ask?: (opener: Locator) => Promise<unknown>;
  title: { en: string; ru: string };
  message: { en: string; ru: string };
  action: { en: string; ru: string };
};

const PLACES: Place[] = [
  {
    name: "delete a scene other scenes lead to",
    open: (page) => page.getByRole("button", { name: /^Hallway/ }).first().click(),
    opener: (page, ru) => page.getByRole("button", { name: ru ? "Удалить сцену" : "Delete scene", exact: true }),
    title: { en: 'Delete the scene "Hallway"?', ru: "Удалить сцену «Hallway»?" },
    message: { en: "This scene is used by:", ru: "Эта сцена используется:" },
    action: { en: "Delete scene", ru: "Удалить сцену" },
  },
  {
    name: "change the type of a used variable",
    open: (page, ru) => page.getByRole("button", { name: ru ? "Проект" : "Project", exact: true }).click(),
    opener: (page) => variable(page).locator("select").first(),
    // A person has the list focused when choosing from it; selectOption alone does not focus it.
    ask: async (opener) => {
      await opener.focus();
      await opener.selectOption("text");
    },
    title: { en: 'Change the type of "met_anna"?', ru: "Сменить тип «met_anna»?" },
    message: { en: "This affects 3 references.", ru: "Это затронет 3 ссылки." },
    action: { en: "Change type", ru: "Сменить тип" },
  },
  {
    name: "delete a used variable",
    open: (page, ru) => page.getByRole("button", { name: ru ? "Проект" : "Project", exact: true }).click(),
    opener: (page, ru) => variable(page).getByRole("button", { name: ru ? /^Удалить/ : /^Delete/ }),
    title: { en: 'Delete the variable "met_anna"?', ru: "Удалить переменную «met_anna»?" },
    message: { en: "It has 3 references.", ru: "На неё есть 3 ссылки." },
    action: { en: "Delete variable", ru: "Удалить переменную" },
  },
  {
    name: "delete an achievement a track needs",
    open: async (page, ru) => {
      await page.getByRole("button", { name: ru ? "Экраны" : "Screens", exact: true }).click();
      await page.getByRole("button", { name: ru ? "Содержимое" : "Content", exact: true }).click();
    },
    opener: (page, ru) => page.locator('[data-screens-field="achievements[0]"]').getByRole("button", { name: ru ? "Удалить" : "Remove", exact: true }),
    title: { en: "Delete the achievement", ru: "Удалить достижение «" },
    message: { en: "1 track is unlocked by", ru: "Этим достижением открывается 1 трек." },
    action: { en: "Delete achievement", ru: "Удалить достижение" },
  },
  {
    name: "reset the whole look",
    open: async (page, ru) => {
      await page.getByRole("button", { name: ru ? "Экраны" : "Screens", exact: true }).click();
      await page.getByTestId("open-all-settings").click();
    },
    opener: (page) => page.getByTestId("reset-all-theme"),
    title: { en: "Reset the look of the whole game?", ru: "Сбросить вид всей игры?" },
    message: {
      en: "The game's texts stay as they are. Undo brings your look back.",
      ru: "Тексты игры не изменятся. Кнопка «Отменить» вернёт ваш вид.",
    },
    action: { en: "Reset the game's look", ru: "Сбросить вид игры" },
  },
];

for (const lang of ["en", "ru"] as const) {
  for (const place of PLACES) {
    test(`${place.name} (${lang}): nothing before the answer, Cancel and Esc keep it, agreeing does it`, async ({ page }) => {
      await openDemo(page, lang);
      await place.open(page, lang === "ru");
      const dialog = page.getByTestId("confirm-dialog");
      const before = await document_(page);

      for (const refuse of [() => page.getByTestId("confirm-cancel").click(), () => page.keyboard.press("Escape")]) {
        await (place.ask ?? ((opener: Locator) => opener.click()))(place.opener(page, lang === "ru"));
        await expect(dialog.getByRole("heading")).toContainText(place.title[lang]);
        await expect(dialog.locator("p")).toContainText(place.message[lang]);
        await expect(page.getByRole("alertdialog", { name: place.title[lang] })).toBeVisible();
        await expect(page.getByTestId("confirm-accept")).toHaveText(place.action[lang]);
        await expect(page.getByTestId("confirm-cancel")).toBeFocused();
        expect(await document_(page)).toBe(before);
        // An open question keeps the editor's own keys away.
        await page.keyboard.press("Control+z");
        await expect(dialog).toBeVisible();
        await refuse();
        await expect(dialog).toHaveCount(0);
        // The focus is back on what asked.
        await expect(place.opener(page, lang === "ru")).toBeFocused();
        expect(await document_(page)).toBe(before);
      }

      await (place.ask ?? ((opener: Locator) => opener.click()))(place.opener(page, lang === "ru"));
      await page.getByTestId("confirm-accept").click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => document_(page)).not.toBe(before);
      // One step of Undo brings all of it back.
      await page.getByRole("button", { name: lang === "ru" ? "Отменить" : "Undo", exact: true }).click();
      await expect.poll(() => document_(page)).toBe(before);
    });
  }
}

test("the question fits a small window and its long list scrolls", async ({ page }) => {
  await openDemo(page, "ru");
  await page.setViewportSize({ width: 480, height: 400 });
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState(): { mutateProject(edit: (project: any) => any): void } } }).__VN_EDITOR_STORE__;
    store.getState().mutateProject((project) => {
      const scenes = { ...project.scenes };
      for (let i = 0; i < 30; i += 1) scenes[`s${i}`] = { ...scenes.hallway, id: `s${i}`, title: `Сцена ${i}`, steps: [], exit: { type: "goto", scene: "hallway" } };
      return { ...project, scenes };
    });
  });
  await page.getByRole("button", { name: /^Hallway/ }).first().click();
  await page.getByRole("button", { name: "Удалить сцену", exact: true }).click();
  await expect(page.getByTestId("confirm-dialog")).toContainText("Сцена 29");
  const box = (await page.getByTestId("confirm-dialog").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(15);
  expect(box.x + box.width).toBeLessThanOrEqual(480 - 15);
  await expect(page.getByTestId("confirm-accept")).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("confirm-cancel")).toBeInViewport({ ratio: 1 });
});
