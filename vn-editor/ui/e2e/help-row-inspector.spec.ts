import { expect, test, type Page } from "@playwright/test";

type Store = {
  getState: () => {
    snapshot: { screens: { help: Array<{ title: string; rows: Array<{ keys: string; action: string }> }> } } | null;
    dirty: boolean;
    canUndo: boolean;
    visualHelpRow: { section: number; row: number } | null;
  };
};

const screens = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot!.screens);
const view = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return { dirty: s.dirty, canUndo: s.canUndo, visualHelpRow: s.visualHelpRow };
  });

/**
 * Clicks the middle of a part of the help screen where the preview drew it
 * (the mock lays it out like the player and reports these same rects).
 */
async function clickDrawn(page: Page, selector: string) {
  const drawn = page.frameLocator('iframe[title="player-preview"]').locator(selector);
  await expect(drawn).toBeVisible();
  const box = (await drawn.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: clicking a help row edits that row with "Row N of M" and a thin frame (no dirty/undo)`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");
    if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
    await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
    await page.getByRole("button", { name: lang === "ru" ? "Экраны" : "Screens", exact: true }).click();
    await page.getByTestId("strip-card-help").click();
    const overlay = page.getByTestId("visual-overlay");
    await expect(overlay).toHaveAttribute("data-visual-supported", "1");
    const before = await screens(page);
    const beforeView = await view(page);
    expect(beforeView.dirty).toBe(false);
    expect(beforeView.canUndo).toBe(false);

    // The third of the five rows of «Клавиши», where the preview drew it.
    await clickDrawn(page, '[data-mock-help-row="2"]');
    await expect.poll(async () => (await view(page)).visualHelpRow).toEqual({ section: 0, row: 2 });
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector).toHaveAttribute("data-owner", "help.rows");
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Строка 3 из 5" : "Row 3 of 5" })).toHaveText(
      lang === "ru" ? "Строка 3 из 5" : "Row 3 of 5",
    );
    await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "2");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "help.rows");
    // Selecting a row is view state only: the project is not dirty and Undo stays empty.
    const afterClick = await view(page);
    expect(afterClick.dirty).toBe(false);
    expect(afterClick.canUndo).toBe(false);

    const key = inspector.locator('[data-setting-path="help[].rows[].keys"] input, [data-setting-path="help[].rows[].keys"] textarea').first();
    await expect(key).toHaveValue(before.help[0].rows[2].keys);
    await key.fill("F5 / F9 edited");
    await expect.poll(async () => (await screens(page)).help[0].rows[2].keys).toBe("F5 / F9 edited");
    const after = await screens(page);
    expect(after.help[0].rows[0]).toEqual(before.help[0].rows[0]);
    expect(after.help[0].rows[1]).toEqual(before.help[0].rows[1]);
    expect(after.help[0].rows[3]).toEqual(before.help[0].rows[3]);
    expect(after.help[0].rows[4]).toEqual(before.help[0].rows[4]);
    await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "2");
  });
}

test("ru: a row opened from Problems selects its section tab and row", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: "Открыть демо-проект" }).click();
  await page.getByRole("button", { name: "Экраны", exact: true }).click();
  await page.getByTestId("strip-card-help").click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { focusIssue: (issue: unknown) => void } } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "screens_invalid", field: "help[1].rows[1].action", severity: "warning", message: "probe" });
  });
  await expect.poll(async () => (await view(page)).visualHelpRow).toEqual({ section: 1, row: 1 });
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: "Строка 2 из 4" })).toHaveText("Строка 2 из 4");
  await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "1");
  await expect(page.frameLocator('iframe[title="player-preview"]').locator("#still-stage")).toBeVisible();
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /help_tab=1/);
});

test("en: Add element → Help row selects the new row, switches the preview to its tab and frames it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("strip-card-help").click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
  await page.getByTestId("palette-add-help_row").click();
  await expect.poll(async () => (await view(page)).visualHelpRow).toEqual({ section: 1, row: 4 });
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: "Row 5 of 5" })).toHaveText("Row 5 of 5");
  await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "4");
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /help_tab=1/);
  const rows = (await screens(page)).help[1].rows;
  expect(rows[4]).toEqual({ keys: "Enter", action: "Continue" });
});

test("en: clicking the Tips tab in the preview switches the help tab and edits its rows", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("strip-card-help").click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  // The second of the two tabs, where the preview drew it.
  await clickDrawn(page, '[data-mock-help-tab="1"]');
  await expect.poll(async () => {
    const s = await page.evaluate(() => {
      const st = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { visualSelectedId: string | null; visualHelpTab: number; visualHelpRow: unknown; dirty: boolean; canUndo: boolean } } }).__VN_EDITOR_STORE__.getState();
      return { sel: st.visualSelectedId, tab: st.visualHelpTab, row: st.visualHelpRow, dirty: st.dirty, canUndo: st.canUndo };
    });
    return s;
  }).toEqual({ sel: "help.tabs", tab: 1, row: null, dirty: false, canUndo: false });
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /help_tab=1/);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "help.tabs");
  await expect(page.getByTestId("visual-outline-row")).toHaveCount(0);
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: "Page 2 of 2" })).toHaveText("Page 2 of 2");
  const before = await screens(page);
  const pageName = inspector.locator('[data-setting-path="help[].title"] input, [data-setting-path="help[].title"] textarea').first();
  await expect(pageName).toHaveValue(before.help[1].title);
  await pageName.fill("Tips renamed");
  await expect.poll(async () => (await screens(page)).help[1].title).toBe("Tips renamed");
  expect((await screens(page)).help[0].title).toBe(before.help[0].title);
  // Choosing another element on Help resets the row but keeps the tab.
  await clickDrawn(page, '[data-mock-help="back"]');
  await expect.poll(async () => (await view(page)).visualHelpRow).toBeNull();
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /help_tab=1/);
  // After the tab1 preview loads, its third row is row 3 of 4 and has the thin frame.
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await expect(page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-help="tabs"]')).toHaveAttribute("data-mock-help-shown", "1");
  await clickDrawn(page, '[data-mock-help-row="2"]');
  await expect.poll(async () => (await view(page)).visualHelpRow).toEqual({ section: 1, row: 2 });
  await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: "Row 3 of 4" })).toHaveText("Row 3 of 4");
  await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "2");
});

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: a centre click on Help Back selects help.back, never menus.hint`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");
    if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
    await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
    await page.getByRole("button", { name: lang === "ru" ? "Экраны" : "Screens", exact: true }).click();
    await page.getByTestId("strip-card-help").click();
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    await clickDrawn(page, '[data-mock-help="back"]');
    await expect.poll(async () => {
      const s = await page.evaluate(() => {
        const st = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { visualSelectedId: string | null; dirty: boolean; canUndo: boolean } } }).__VN_EDITOR_STORE__.getState();
        return { sel: st.visualSelectedId, dirty: st.dirty, canUndo: st.canUndo };
      });
      return s;
    }).toEqual({ sel: "help.back", dirty: false, canUndo: false });
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "help.back");
  });
}
