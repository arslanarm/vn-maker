// Quick-menu tooltips are game words (#42n8iv8k): a new ru project starts with
// Russian tooltips, and All settings › Texts edits them.
import { expect, test, type Page } from "@playwright/test";

const L = {
  en: {
    create: "Create",
    screens: "Screens",
    search: "tooltip",
    label: "Tooltip: Quick save",
    skipLabel: "Tooltip: Skip",
    hint: "Shown when the player hovers the button",
    quicksave: "Quick save (F5)",
    skip: "Skip read text (hold Ctrl)",
    changed: "Save in one click (F5)",
  },
  ru: {
    create: "Создать",
    screens: "Экраны",
    search: "подсказка",
    label: "Подсказка: Быстро сохранить",
    skipLabel: "Подсказка: Пропуск",
    hint: "Появляется, когда игрок наводит указатель на кнопку",
    quicksave: "Быстрое сохранение (F5)",
    skip: "Пропустить прочитанное (удерживайте Ctrl)",
    changed: "Сохранить одним щелчком (F5)",
  },
} as const;

const quick = (page: Page) =>
  page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return state.snapshot?.theme?.strings?.quick ?? {};
  });

for (const lang of ["en", "ru"] as const) {
  const l = L[lang];

  test(`quick menu tooltips: a new project's words, edited in All settings (${lang})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
    await page.goto("/");
    await page.getByTestId("welcome-new-empty").click();
    await expect(page.getByTestId("welcome-parent")).not.toHaveValue("");
    await page.getByTestId("welcome-title").fill(`Tips ${lang}`);
    await page.getByRole("button", { name: l.create }).click();
    await page.getByRole("button", { name: l.screens, exact: true }).click();
    await expect(page.getByTestId("open-all-settings")).toBeVisible();

    // English keeps the built-in texts and writes nothing; Russian starts in Russian.
    const start = await quick(page);
    if (lang === "en") expect(start.quicksave_tooltip).toBeUndefined();
    else expect(start.quicksave_tooltip).toBe(l.quicksave);

    await page.getByTestId("open-all-settings").click();
    await page.getByTestId("all-settings-search").fill(l.search);
    const all = page.getByTestId("v2-all-settings");
    const row = all.getByTestId("all-setting-strings.quick.quicksave_tooltip");
    await expect(row).toContainText(l.label);
    await expect(row).toContainText(l.hint);
    await expect(row.locator("input")).toHaveValue(l.quicksave);
    const skip = all.getByTestId("all-setting-strings.quick.skip_tooltip");
    await expect(skip).toContainText(l.skipLabel);
    await expect(skip.locator("input")).toHaveValue(l.skip);
    // The side-menu handle word has no tooltip.
    await expect(all.getByTestId("all-setting-strings.quick.menu_tooltip")).toHaveCount(0);

    await row.locator("input").fill(l.changed);
    await row.locator("input").blur();
    await expect.poll(async () => (await quick(page)).quicksave_tooltip).toBe(l.changed);
  });
}
