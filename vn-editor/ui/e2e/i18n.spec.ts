import { expect, test } from "@playwright/test";

test("switch to Russian, walk the main tabs, stay Russian after reload", async ({ page }) => {
  await page.goto("/");
  const language = page.getByTestId("language-switch");
  await expect(page.getByRole("heading", { name: "VN-Maker" })).toBeVisible();
  await language.selectOption("ru");

  await expect(page.getByRole("button", { name: "Открыть демо-проект" })).toBeVisible();
  await page.getByRole("button", { name: "Открыть демо-проект" }).click();
  await expect(page.getByRole("heading", { name: "Сцены" })).toBeVisible();

  const rail = page.locator(".rail");
  for (const tab of ["Проект", "Персонажи", "Ресурсы", "Тема", "Проблемы", "Экспорт"]) {
    await expect(rail.getByRole("button", { name: new RegExp(`^${tab}`) })).toBeVisible();
  }

  await rail.getByRole("button", { name: "Проект" }).click();
  await expect(page.getByRole("heading", { name: "Проект", exact: true })).toBeVisible();
  await expect(page.getByText("Переменные истории")).toBeVisible();

  await rail.getByRole("button", { name: "Персонажи" }).click();
  await expect(page.getByRole("heading", { name: "Персонажи", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить", exact: true })).toBeVisible();

  await rail.getByRole("button", { name: "Ресурсы" }).click();
  await expect(page.getByRole("heading", { name: "Ресурсы", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Импорт…" })).toBeVisible();

  await rail.getByRole("button", { name: "Тема" }).click();
  await expect(page.getByRole("heading", { name: "Тема", exact: true })).toBeVisible();
  await expect(page.getByLabel("Поиск настроек темы")).toBeVisible();
  await expect(page.getByText("Живое превью")).toBeVisible();

  await rail.getByRole("button", { name: "Проблемы" }).click();
  await expect(page.getByRole("heading", { name: "Проблемы", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Все/ })).toBeVisible();

  await rail.getByRole("button", { name: "Экспорт" }).click();
  await expect(page.getByRole("heading", { name: "Экспорт", exact: true })).toBeVisible();
  await expect(page.getByText("Папка экспорта")).toBeVisible();

  await rail.getByRole("button", { name: "Сцены" }).click();
  await expect(page.getByRole("heading", { name: "Сцены" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить шаг" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Редактор сцен" })).toBeVisible();

  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toBeVisible();
  await expect(page.getByText("Сохранено")).toBeVisible();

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
  ]) {
    expect(body).not.toContain(english);
  }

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
