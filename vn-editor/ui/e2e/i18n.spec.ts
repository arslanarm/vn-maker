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
  await expect(page.getByRole("heading", { name: "Создайте визуальную новеллу" })).toBeVisible();
  await language.selectOption("ru");
  await expectNoEnglishUi(page);

  await expect(page.getByRole("button", { name: "Открыть демо-проект" })).toBeVisible();
  await page.getByRole("button", { name: "Открыть демо-проект" }).click();
  await expect(page.getByRole("heading", { name: "Сцены" })).toBeVisible();

  const rail = page.locator(".rail");
  for (const tab of ["Проект", "Персонажи", "Ресурсы", "Экраны"]) {
    await expect(rail.getByRole("button", { name: new RegExp(`^${tab}`) })).toBeVisible();
  }
  for (const tab of ["Проблемы", "Экспорт"]) {
    await expect(page.locator("header").getByRole("button", { name: new RegExp(`^${tab}`) })).toBeVisible();
  }

  await rail.getByRole("button", { name: "Проект" }).click();
  await expect(page.getByRole("heading", { name: "Проект", exact: true })).toBeVisible();
  await expect(page.getByText("Переменные истории")).toBeVisible();
  await expectNoEnglishUi(page);

  await rail.getByRole("button", { name: "Персонажи" }).click();
  await expect(page.getByRole("heading", { name: "Персонажи", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить", exact: true })).toBeVisible();
  await expectNoEnglishUi(page);

  await rail.getByRole("button", { name: "Ресурсы" }).click();
  await expect(page.getByRole("heading", { name: "Ресурсы", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Импорт…" })).toBeVisible();
  await expectNoEnglishUi(page);

  await rail.getByRole("button", { name: "Экраны" }).click();
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.getByRole("heading", { name: "Тема", exact: true })).toBeVisible();
  await expect(page.getByLabel("Поиск настроек темы")).toBeVisible();
  await expect(page.getByRole("button", { name: "Дизайн", exact: true })).toBeVisible();
  await expectNoEnglishUi(page);

  await page.locator("header").getByRole("button", { name: /^Проблемы/ }).click();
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
  await expect(page.getByRole("button", { name: "Редактор сцен" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toBeVisible();
  await expect(page.getByText("Сохранено")).toBeVisible();
  await expectNoEnglishUi(page);

  await page.getByRole("button", { name: "Граф ветвлений" }).click();
  await expect(page.getByRole("button", { name: "Упорядочить" })).toBeVisible();
  await expect(page.getByText(/Слева направо/)).toBeVisible();
  await expectNoEnglishUi(page);
  await page.getByRole("button", { name: "Редактор сцен" }).click();

  await page.getByRole("button", { name: "+ Сцена" }).click();
  await page.locator("header").getByRole("button", { name: /^Проблемы/ }).click();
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
