import { expect, test, type Page } from "@playwright/test";

type Store = {
  getState: () => {
    snapshot: { theme: { options?: { tabs?: { items?: Array<{ id: string; label_key: string }> } } } } | null;
    dirty: boolean;
    canUndo: boolean;
    visualSelectedId: string | null;
    visualOptionsTab: number;
    focusIssue: (issue: unknown) => void;
  };
};

const store = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return {
      sel: s.visualSelectedId,
      tab: s.visualOptionsTab,
      dirty: s.dirty,
      canUndo: s.canUndo,
    };
  });

const tabsOf = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return s.snapshot!.theme.options!.tabs!.items!;
  });

async function openSettings(page: Page, lang: "en" | "ru") {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.getByRole("button", { name: lang === "ru" ? "Экраны" : "Screens", exact: true }).click();
  await page.getByTestId("strip-card-settings").click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
}

async function clickDrawn(page: Page, selector: string) {
  // A press while the page of another tab loads starts nothing.
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-player", "ready");
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
  const drawn = page.frameLocator('iframe[title="player-preview"]').locator(selector);
  await expect(drawn).toBeVisible();
  const box = (await drawn.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: clicking each Settings tab edits that tab with "Tab N of M" and a thin frame (no dirty/undo)`, async ({ page }) => {
    await openSettings(page, lang);
    const overlay = page.getByTestId("visual-overlay");
    const inspector = page.getByTestId("v2-inspector");
    const heading = lang === "ru" ? "Вкладка 2 из 3" : "Tab 2 of 3";

    for (const tab of [1, 2, 0]) {
      const frame = page.frameLocator('iframe[title="player-preview"]');
      await expect(frame.locator(`[data-mock-settings-tab="${tab}"]`)).toBeVisible();
      await clickDrawn(page, `[data-mock-settings-tab="${tab}"]`);
      await expect.poll(async () => (await store(page)).tab).toBe(tab);
      if (tab > 0) await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", new RegExp(`options_tab=${tab}`));
      else await expect(page.locator('iframe[title="player-preview"]')).not.toHaveAttribute("src", /options_tab=/);
      await expect(overlay).toHaveAttribute("data-visual-supported", "1");
      await expect(frame.locator(`[data-mock-settings-shown="${tab}"]`)).toBeVisible();
      const state = await store(page);
      expect(state).toEqual({ sel: "options.tabs", tab, dirty: false, canUndo: false });
      await expect(inspector).toHaveAttribute("data-owner", "options.tabs");
      const title = lang === "ru" ? `Вкладка ${tab + 1} из 3` : `Tab ${tab + 1} of 3`;
      await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: title })).toHaveText(title);
      const outline = page.getByTestId("visual-outline-row");
      await expect(outline).toHaveAttribute("data-visual-options-tab", String(tab));
      const drawnBox = (await frame.locator(`[data-mock-settings-tab="${tab}"]`).boundingBox())!;
      const frameBox = (await outline.boundingBox())!;
      expect(Math.abs(frameBox.x - drawnBox.x)).toBeLessThan(4);
      expect(Math.abs(frameBox.y - drawnBox.y)).toBeLessThan(4);
      expect(Math.abs(frameBox.width - drawnBox.width)).toBeLessThan(4);
      expect(Math.abs(frameBox.height - drawnBox.height)).toBeLessThan(4);
    }

    // Selecting another element on Settings keeps the shown tab.
    await clickDrawn(page, '[data-mock-settings-tab="1"]');
    await expect.poll(async () => (await store(page)).tab).toBe(1);
    await clickDrawn(page, '[data-mock-el="menus.heading"]');
    await expect.poll(async () => (await store(page)).sel).toBe("menus.heading");
    await expect.poll(async () => (await store(page)).tab).toBe(1);
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /options_tab=1/);
    await expect(page.getByTestId("visual-outline-row")).toHaveCount(0);

    // The name field edits the selected tab only. A built-in key is hidden:
    // the field is empty with the player's word as its placeholder, a typed
    // word replaces the key, and Reset brings the key back.
    await clickDrawn(page, '[data-mock-settings-tab="1"]');
    await expect.poll(async () => (await store(page)).tab).toBe(1);
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
    const frameLoc = page.frameLocator('iframe[title="player-preview"]');
    const drawnLabel = (await frameLoc.locator('[data-mock-settings-tab="1"]').innerText()).trim();
    const before = await tabsOf(page);
    const row = inspector.locator('[data-setting-path="options.tabs.items[].label_key"]');
    const word = row.locator("input").first();
    await expect(word).toHaveValue("");
    await expect(word).not.toHaveValue(before[1].label_key);
    await expect(word).toHaveAttribute("placeholder", drawnLabel);
    await expect(word).not.toHaveAttribute("placeholder", /options\.tab\./);
    await word.fill("My tab");
    await expect.poll(async () => (await tabsOf(page))[1].label_key).toBe("My tab");
    await expect(word).toHaveValue("My tab");
    let after = await tabsOf(page);
    expect(after[0]).toEqual(before[0]);
    expect(after[2]).toEqual(before[2]);
    expect((await store(page)).dirty).toBe(true);
    await row.locator("button.v2-reset").click();
    await expect.poll(async () => (await tabsOf(page))[1].label_key).toBe("options.tab.text");
    await expect(word).toHaveValue("");
    await expect(word).toHaveAttribute("placeholder", drawnLabel);
    await expect(row.locator("button.v2-reset")).toBeHidden();
    after = await tabsOf(page);
    expect(after[0]).toEqual(before[0]);
    expect(after[2]).toEqual(before[2]);

    // Leaving Settings resets the shown tab to the first.
    await page.getByTestId("strip-card-title").click();
    await expect.poll(async () => (await store(page)).tab).toBe(0);
    await page.getByTestId("strip-card-settings").click();
    await expect(page.locator('iframe[title="player-preview"]')).not.toHaveAttribute("src", /options_tab=/);
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    await clickDrawn(page, '[data-mock-settings-tab="1"]');
    await expect.poll(async () => (await store(page)).tab).toBe(1);
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: heading })).toHaveText(heading);
  });

  test(`${lang}: Problems and All settings open the Settings tab of the field`, async ({ page }) => {
    await openSettings(page, lang);
    await page.evaluate(() => {
      const s = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
      s.focusIssue({ kind: "theme_invalid", field: "options.tabs.items[2].label_key", severity: "warning", message: "probe" });
    });
    await expect.poll(async () => (await store(page)).tab).toBe(2);
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /options_tab=2/);
    const title = lang === "ru" ? "Вкладка 3 из 3" : "Tab 3 of 3";
    await expect(page.locator(".v2-inspector-group h4, .v2-all-part").filter({ hasText: title }).first()).toHaveText(title);
    const allButton = page.getByRole("button", { name: lang === "ru" ? "Все настройки…" : "All settings…", exact: true });
    if (await allButton.isVisible()) await allButton.click();
    await expect(page.getByTestId("v2-all-settings")).toBeVisible();
    await expect(page.locator(".v2-all-part").filter({ hasText: title }).first()).toHaveText(title);
    await expect.poll(async () => (await store(page)).tab).toBe(2);
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /options_tab=2/);
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    await expect(page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-settings-shown="2"]')).toBeVisible();
  });
}
