import { expect, test, type Page } from "@playwright/test";

type State = {
  snapshot: { theme: any } | null;
  dirty: boolean;
  canUndo: boolean;
  historyRevision: number;
  visualSelectedId: string | null;
};
const state = (page: Page): Promise<State> =>
  page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState());
const focusIssue = (page: Page, field: string) =>
  page.evaluate((field) => {
    (window as any).__VN_EDITOR_STORE__.getState().focusIssue({ kind: "theme_invalid", field, severity: "warning", message: "probe" });
  }, field);

async function openGame(page: Page, lang: "en" | "ru", card = "game") {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.locator(".rail").getByRole("button", { name: lang === "ru" ? "Экраны" : "Screens", exact: true }).click();
  await page.getByTestId(`strip-card-${card}`).click();
  const preview = page.locator('iframe[title="player-preview"]');
  await expect(preview).toHaveAttribute("data-preview-screen", card);
  await expect(preview).toHaveAttribute("data-preview-ready", "1");
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
}

const thinSelected = (page: Page) =>
  page.getByTestId("visual-outline-selected").evaluate((el) => getComputedStyle(el).borderTopWidth);

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: clicking a quick-bar button selects it, hiding another renumbers the drawn ones, a hidden one reads Hidden button`, async ({ page }) => {
    await openGame(page, lang);
    const frame = page.frameLocator('iframe[title="player-preview"]');
    const buttons = frame.locator("[data-mock-quick-button]");
    await expect(buttons).toHaveCount(8);
    const clickAction = async (action: string) => {
      const box = (await frame.locator(`[data-mock-quick-button="${action}"]`).boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    const inspector = page.getByTestId("v2-inspector");

    // Click the 3rd drawn button (Auto): inspector + thin frame, view state only.
    await clickAction("auto");
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("game.quick.button.auto");
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-screen", "game");
    const heading = inspector.locator("h4").filter({ hasText: lang === "ru" ? "Кнопка 3 из 8" : "Button 3 of 8" });
    await expect(heading).toHaveText(lang === "ru" ? "Кнопка 3 из 8" : "Button 3 of 8");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.button.auto");
    expect(await thinSelected(page)).toBe("1px");
    const clean = await state(page);
    expect(clean.dirty).toBe(false);
    expect(clean.canUndo).toBe(false);

    // Hide the 2nd button (Skip): the drawn buttons become 7 and Auto is 2 of 7.
    await page.evaluate(() => {
      const store = (window as any).__VN_EDITOR_STORE__.getState();
      const theme = store.snapshot.theme;
      const buttons = theme.quick_bar.buttons
        ?? ["backlog", "skip", "auto", "save", "load", "quicksave", "quickload", "settings"].map((action) => ({ action, label: null, show: true }));
      store.updateTheme({
        ...theme,
        quick_bar: { ...theme.quick_bar, buttons: buttons.map((button: any, i: number) => (i === 1 ? { ...button, show: false } : button)) },
      });
    });
    await expect(buttons).toHaveCount(7);
    const beforeClick = await state(page);
    await clickAction("auto");
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("game.quick.button.auto");
    await expect(inspector.locator("h4").filter({ hasText: lang === "ru" ? "Кнопка 2 из 7" : "Button 2 of 7" })).toHaveText(lang === "ru" ? "Кнопка 2 из 7" : "Button 2 of 7");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.button.auto");
    const afterClick = await state(page);
    expect(afterClick.dirty).toBe(beforeClick.dirty);
    expect(afterClick.canUndo).toBe(beforeClick.canUndo);
    expect(afterClick.historyRevision).toBe(beforeClick.historyRevision);

    // The hidden button opened from Problems: "Hidden button", no frame, Show on top.
    await focusIssue(page, "quick_bar.buttons[1].label");
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("game.quick.button.skip");
    await expect(inspector.locator("h4").filter({ hasText: lang === "ru" ? "Скрытая кнопка" : "Hidden button" })).toHaveText(lang === "ru" ? "Скрытая кнопка" : "Hidden button");
    await expect(page.getByTestId("visual-outline-selected")).toHaveCount(0);
    const showRow = inspector.getByTestId("inspector-setting-quick_bar.buttons[].show");
    await expect(showRow).toBeVisible();
    const showSwitch = showRow.getByRole("switch");
    await expect(showSwitch).toHaveAttribute("aria-checked", "false");
    // Enabling it makes it drawn: 2 of 8 with a frame.
    await showSwitch.click();
    await expect.poll(async () => (await state(page)).snapshot?.theme.quick_bar.buttons[1].show).toBe(true);
    await expect(buttons).toHaveCount(8);
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.button.skip");
    await expect(inspector.locator("h4").filter({ hasText: lang === "ru" ? "Кнопка 2 из 8" : "Button 2 of 8" })).toHaveText(lang === "ru" ? "Кнопка 2 из 8" : "Button 2 of 8");
    expect(await thinSelected(page)).toBe("1px");
  });

  test(`${lang}: a drawer quick-bar item is selected by click with its number and thin frame`, async ({ page }) => {
    await openGame(page, lang);
    await page.evaluate(() => {
      const store = (window as any).__VN_EDITOR_STORE__.getState();
      store.updateTheme({ ...store.snapshot.theme, quick_bar: { ...store.snapshot.theme.quick_bar, mode: "drawer" } });
    });
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /drawer=1/);
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
    const frame = page.frameLocator('iframe[title="player-preview"]');
    const buttons = frame.locator("[data-mock-quick-button]");
    await expect(buttons).toHaveCount(8);
    const before = await state(page);
    const box = (await frame.locator('[data-mock-quick-button="auto"]').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("game.quick.button.auto");
    await expect(page.getByTestId("v2-inspector").locator("h4").filter({ hasText: lang === "ru" ? "Кнопка 3 из 8" : "Button 3 of 8" })).toHaveText(lang === "ru" ? "Кнопка 3 из 8" : "Button 3 of 8");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.button.auto");
    expect(await thinSelected(page)).toBe("1px");
    const after = await state(page);
    expect(after.dirty).toBe(before.dirty);
    expect(after.canUndo).toBe(before.canUndo);
    expect(after.historyRevision).toBe(before.historyRevision);
  });

  test(`${lang}: Problems opens the clicked quick button on the Game preview, with Button N of M in All settings`, async ({ page }) => {
    await openGame(page, lang, "extras");
    await focusIssue(page, "quick_bar.buttons[2].label");
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("game.quick.button.auto");
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-screen", "game");
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector.locator("h4").filter({ hasText: lang === "ru" ? "Кнопка 3 из 8" : "Button 3 of 8" })).toBeVisible();
    await inspector.getByRole("button", { name: lang === "ru" ? /Все настройки/ : /All settings/ }).click();
    const all = page.getByTestId("v2-all-settings");
    await expect(all).toBeVisible();
    await expect(all.locator(".v2-all-part").filter({ hasText: lang === "ru" ? "Кнопка 3 из 8" : "Button 3 of 8" })).toHaveText(lang === "ru" ? "Кнопка 3 из 8" : "Button 3 of 8");
  });
}
