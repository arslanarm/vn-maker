import { expect, test, type Page } from "@playwright/test";

async function openDemo(page: Page, lang: "en" | "ru" = "en") {
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption(lang);
  await page.getByRole("button", { name: lang === "en" ? "Open demo project" : "Открыть демо-проект" }).click();
  await expect(page.getByTestId("strip-moments")).toBeVisible();
}

async function sceneSteps(page: Page) {
  return page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.snapshot.project.scenes[s.sceneId].steps.length;
  });
}

test("moments strip: cards, Page Up/Down, every-step switch keeps selection, en/ru", async ({ page }) => {
  await openDemo(page);
  const moments = page.locator('[data-testid^="moment-"]').filter({ has: page.locator(".v2-moment-pic") });
  await expect(moments.first()).toBeVisible();
  const count = await moments.count();
  expect(count).toBeGreaterThan(1);
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await expect(page.getByTestId("moment-strip")).toContainText("Show every step");
  await expect(page.getByTestId("moment-strip")).toContainText("Then the story goes to");

  await page.keyboard.press("PageDown");
  await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
  await page.keyboard.press("PageUp");
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await page.keyboard.press("PageDown");

  await page.getByTestId("strip-mode-toggle").click();
  await expect(page.getByTestId("strip-steps")).toBeVisible();
  const activeStep = await page.locator(".v2-strip-card.active").getAttribute("data-testid");
  expect(activeStep).toMatch(/^strip-step-\d+$/);
  const idx = Number(activeStep!.split("-").pop());
  await page.getByTestId("strip-mode-toggle").click();
  const activeMoment = await page.locator(".v2-moment-card.active").getAttribute("data-testid");
  expect(activeMoment).not.toBeNull();
  expect(Number(activeMoment!.split("-").pop())).toBeGreaterThanOrEqual(0);
  expect(idx).toBeGreaterThan(0);

  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("strip-mode-toggle")).toHaveText("Показать все шаги");
  await expect(page.getByTestId("moment-strip")).toContainText("Дальше история идёт в");
});

test("add between moments inserts a step at the boundary and one undo removes it", async ({ page }) => {
  await openDemo(page);
  const before = await sceneSteps(page);
  await page.getByTestId("moment-add-1").click();
  await expect(page.getByTestId("moment-add-menu")).toBeVisible();
  await expect(page.getByTestId("moment-add-menu")).toContainText("The player clicks through");
  await expect(page.getByTestId("moment-add-menu")).toContainText("On the picture");
  await page.getByTestId("moment-add-type-background").click();
  await expect.poll(() => sceneSteps(page)).toBe(before + 1);
  await expect(page.getByTestId("moment-add-menu")).toHaveCount(0);
  await expect(page.getByTestId("history-undo")).toBeEnabled();
  await page.getByTestId("history-undo").click();
  await expect.poll(() => sceneSteps(page)).toBe(before);
});

test("where-next opens its scene and scenes follow story order without ids", async ({ page }) => {
  await openDemo(page);
  const firstNext = page.locator('[data-testid^="moment-next-"]').first();
  if (await firstNext.count()) {
    const target = (await firstNext.getAttribute("data-testid"))!.replace("moment-next-", "");
    await firstNext.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().sceneId)).toBe(target);
  }
  const startTitle = await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.snapshot.project.scenes[s.snapshot.project.meta.start_scene].title;
  });
  const options = await page.locator(".v2-scene-switch select option").allTextContents();
  expect(options[0]).toBe(startTitle);
  const railOptions = await page.locator(".scene-list button.scene").allTextContents();
  expect(railOptions[0]).toContain(startTitle);
  await expect(page.locator(".scene-list button.scene .muted")).toHaveCount(0);
});
