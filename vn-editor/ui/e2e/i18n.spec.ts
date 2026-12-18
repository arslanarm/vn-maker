import { expect, test, type Page } from "@playwright/test";

async function expectNoEnglishUi(page: Page) {
  const body = await page.locator("body").innerText();
  for (const english of [
    "Open demo project",
    "Scene editor",
    "Branching graph",
    "Add step",
    "After the last step",
    "Story variables",
    "Import assets",
    "Live preview",
    "Search theme settings",
    "Output folder",
    "Start export",
    "No problems",
    "Target scene",
    "Only when conditions hold",
    "Arrange",
    "Left to right",
  ]) {
    expect(body).not.toContain(english);
  }
}

test("switch to Russian, walk the main tabs, stay Russian after reload", async ({ page }) => {
  await page.goto("/");
  const language = page.getByTestId("language-switch");
  await expect(page.getByRole("heading", { name: "Make a visual novel" })).toBeVisible();
  await language.selectOption("ru");
  await expectNoEnglishUi(page);

  await expect(page.getByRole("button", { name: "Открыть демо-проект" })).toBeVisible();
  await page.getByRole("button", { name: "Открыть демо-проект" }).click();
  await expect(page.getByRole("heading", { name: "Сцены" })).toBeVisible();

  const rail = page.locator(".rail");
  for (const tab of ["Карта", "Проект", "Библиотека", "Экраны"]) {
    await expect(rail.getByRole("button", { name: new RegExp(`^${tab}`) })).toBeVisible();
  }
  await expect(rail.getByRole("button", { name: /^Проблемы/ })).toBeVisible();
  await expect(page.locator("header").getByRole("button", { name: /^Экспорт/ })).toBeVisible();

  await rail.getByRole("button", { name: "Проект" }).click();
  await expect(page.getByRole("heading", { name: "Проект", exact: true })).toBeVisible();
  await expect(page.getByText("Переменные истории")).toBeVisible();
  await expectNoEnglishUi(page);

  await rail.getByRole("button", { name: "Библиотека" }).click();
  await expect(page.getByRole("heading", { name: "Библиотека", exact: true })).toBeVisible();
  await expect(page.getByLabel("Поиск персонажей и ресурсов")).toBeVisible();
  for (const tab of ["Персонажи", "Фоны", "Картинки", "Музыка и звуки", "Шрифты"]) {
    await expect(page.getByRole("button", { name: tab, exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "Персонажи", exact: true }).click();
  await page.getByRole("button", { name: "Импорт", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Новый персонаж", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Импортировать анимацию…", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Импорт", exact: true }).click();
  await expectNoEnglishUi(page);

  await page.getByRole("button", { name: "Фоны", exact: true }).click();
  await expect(page.getByRole("button", { name: "Импорт", exact: true })).toBeVisible();
  await expectNoEnglishUi(page);

  await rail.getByRole("button", { name: "Экраны" }).click();
  // v2 Design panel: the empty state with the palette, then All settings.
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  await expect(page.getByTestId("add-element-palette")).toContainText("Добавить элемент");
  await expect(page.getByRole("button", { name: "Дизайн", exact: true })).toBeVisible();
  await expectNoEnglishUi(page);
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect(page.getByTestId("all-settings-search")).toHaveAttribute("placeholder", "Поиск: поля, прозрачность…");
  await expectNoEnglishUi(page);

  await page.locator(".rail").getByRole("button", { name: /Проблемы/ }).click();
  await expect(page.getByRole("heading", { name: "Проблемы", exact: true })).toBeVisible();
  await expect(page.getByTestId("problems-panel")).toBeVisible();
  await expectNoEnglishUi(page);

  await page.locator("header").getByRole("button", { name: "Экспорт", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Экспорт", exact: true })).toBeVisible();
  await expect(page.getByLabel("Папка экспорта")).toBeVisible();
  await expectNoEnglishUi(page);

  await page.getByTestId("export-close").click();
  await rail.getByRole("button", { name: "Сцены" }).click();
  await expect(page.getByRole("heading", { name: "Сцены" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить шаг" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toBeVisible();
  await expect(page.getByText("Сохранено")).toBeVisible();
  await expectNoEnglishUi(page);

  await page.locator(".rail").getByRole("button", { name: "Карта", exact: true }).click();
  await expect(page.getByRole("button", { name: "Упорядочить" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Новая сцена" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Показать всё" })).toBeVisible();
  await expectNoEnglishUi(page);
  await page.locator(".rail").getByRole("button", { name: "Сцены" }).click();

  await page.getByRole("button", { name: "+ Сцена" }).click();
  await page.locator(".rail").getByRole("button", { name: /Проблемы/ }).click();
  await expect(page.getByText(/нельзя достичь из стартовой/)).toBeVisible();
  await expect(page.locator(".issue-message").first()).toContainText("Сцену «");
  const severity = page.locator(".v2-problem-card .badge").first();
  await expect(severity).not.toHaveText(/^(error|warning)$/);

  await page.reload();
  await expect(page.getByTestId("language-switch")).toHaveValue("ru");
  await expect(page.getByRole("button", { name: "Открыть демо-проект" })).toBeVisible();
});

test("English stays the default outside Russian locales", async ({ page }) => {
  await page.goto("/");
  const language = page.getByTestId("language-switch");
  await expect(language).toHaveValue("en");
  await expect(page.getByRole("button", { name: "Open demo project" })).toBeVisible();
});
