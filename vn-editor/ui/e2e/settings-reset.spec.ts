import { expect, test, type Locator, type Page } from "@playwright/test";

const TEXT = {
  en: { open: "Open demo project", screens: "Screens", reset: "Reset", scroll: "scroll", label: "Scroll automatically", searchToggle: "turn on" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", reset: "Сбросить", scroll: "прокрут", label: "Прокручивать автоматически", searchToggle: "включить" },
} as const;

async function openCredits(page: Page, locale: "en" | "ru") {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.getByRole("button", { name: TEXT[locale].screens, exact: true }).click();
  await page.getByTestId("strip-card-extras").click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId("extras.credits.main");
  });
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "extras.credits.main");
}

async function expectResetUsable(row: Locator, name: string) {
  const reset = row.getByRole("button", { name });
  await expect(reset).toBeVisible();
  const box = await reset.boundingBox();
  expect(box, "Reset has a box").not.toBeNull();
  expect(box!.width).toBeGreaterThan(0);
  expect(box!.height).toBeGreaterThan(0);
  const rowBox = await row.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 1);
  return reset;
}

for (const locale of ["en", "ru"] as const) {
  test(`the auto-scroll Reset button is visible and clickable in the inspector and All settings (${locale})`, async ({ page }) => {
    const t = TEXT[locale];
    await openCredits(page, locale);
    const inspector = page.getByTestId("v2-inspector");
    const toggle = inspector.getByTestId("inspector-setting-extras.credits.auto_scroll");
    await expect(toggle).toContainText(t.label);
    await toggle.getByRole("switch").click();
    await expect.poll(() => page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      return store.getState().snapshot.theme?.extras?.credits?.auto_scroll === true;
    })).toBe(true);
    const reset = await expectResetUsable(toggle, t.reset);
    await reset.click();
    await expect(toggle.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await expect(toggle.getByRole("button", { name: t.reset })).toBeHidden();

    // All settings: the same row with a long label keeps Reset non-zero.
    await toggle.getByRole("switch").click();
    await page.getByTestId("open-all-settings").click();
    await page.getByTestId("all-settings-search").fill(t.scroll);
    const allRow = page.getByTestId("v2-all-settings").getByTestId("all-setting-extras.credits.auto_scroll");
    await expect(allRow).toBeVisible();
    const allReset = await expectResetUsable(allRow, t.reset);
    await allReset.click();
    await expect(allRow.getByRole("switch")).toHaveAttribute("aria-checked", "false");
  });
}

test("ru: every toggle row keeps a non-zero Reset inside the row at 1280", async ({ page }) => {
  await openCredits(page, "ru");
  await page.getByTestId("open-all-settings").click();
  const all = page.getByTestId("v2-all-settings");
  await all.getByTestId("all-settings-search").fill(TEXT.ru.searchToggle);
  const rows = all.locator(".v2-all-row .v2-setting-row:has(.v2-switch)");
  await expect.poll(() => rows.count()).toBeGreaterThan(10);
  const failures = await rows.evaluateAll((elements) =>
    elements.flatMap((row) => {
      const reset = row.querySelector<HTMLElement>(".v2-reset");
      if (!reset) return [`${(row as HTMLElement).dataset.settingPath}: no Reset`];
      const wasHidden = reset.hidden;
      reset.hidden = false;
      const r = reset.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const label = row.querySelector<HTMLElement>(".v2-row-label");
      const labelRect = label?.getBoundingClientRect();
      reset.hidden = wasHidden;
      const path = (row as HTMLElement).dataset.settingPath;
      if (r.width <= 0 || r.height <= 0) return [`${path}: Reset ${r.width}x${r.height}`];
      if (r.right > rowRect.right + 1) return [`${path}: Reset right ${r.right} > row ${rowRect.right}`];
      if (labelRect && r.left < labelRect.right - 1) return [`${path}: Reset overlaps label`];
      return [];
    }),
  );
  expect(failures).toEqual([]);
});
