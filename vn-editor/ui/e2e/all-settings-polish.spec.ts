import { expect, test, type Page } from "@playwright/test";

async function openScreensDesign(page: Page) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-design-panel")).toBeVisible();
}

async function openAllSettingsFor(page: Page, owner: string) {
  await page.evaluate((id) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId(id);
  }, owner);
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", owner);
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
}

test("inactive rows fold into one line in the hotspot group; search still finds them with reasons", async ({ page }) => {
  await openScreensDesign(page);
  await openAllSettingsFor(page, "game.hotspots.overlay");
  const folded = page.getByTestId("all-settings-inactive");
  await expect(folded).toHaveCount(1);
  await expect(folded.locator("summary")).toContainText("Not used by the game yet:");
  const hiddenRow = page.getByTestId("all-setting-hotspots.hint_button.style.hover.color");
  await expect(hiddenRow).not.toBeVisible();
  await folded.locator("summary").click();
  await expect(hiddenRow).toBeVisible();
  await expect(hiddenRow).toHaveClass(/v2-inactive/);
  await expect(hiddenRow.locator(".v2-inactive-note")).toContainText("does not use this setting yet");

  await page.getByTestId("all-settings-search").fill("hotspots.hint_button.style.hover.color");
  await expect(page.getByTestId("all-settings-inactive")).toHaveCount(0);
  const searched = page.locator('.v2-all-settings [data-setting-path="hotspots.hint_button.style.hover.color"]');
  await expect(searched).toBeVisible();
  await expect(page.locator(".v2-all-settings .v2-inactive-note")).toContainText("does not use this setting yet");
});

test("a missing image shows our picture placeholder, not a broken image", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = structuredClone(state.snapshot.theme);
    theme.hotspots = { ...(theme.hotspots ?? {}), hover_image: "assets/images/does_not_exist_hover.png" };
    state.updateTheme(theme);
  });
  await openAllSettingsFor(page, "game.hotspots.overlay");
  const row = page.getByTestId("all-setting-hotspots.hover_image");
  await expect(row.getByTestId("asset-image-placeholder")).toBeVisible();
  await expect(row.locator("img")).toHaveCount(0);
});

test("an unset optional colour uses the catalog text; black and a second pick both write through the same input", async ({ page }) => {
  await openScreensDesign(page);
  const background = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      return store.getState().snapshot.theme?.hotspots?.progress?.background ?? null;
    });
  expect(await background()).toBeNull();
  await openAllSettingsFor(page, "game.hotspots.overlay");
  const row = page.getByTestId("all-setting-hotspots.progress.background");
  await expect(row.locator(".v2-swatch-empty")).toContainText("No fill");
  await expect(row.locator(".v2-swatch-empty")).toBeVisible();
  const input = row.locator('input[type="color"]');
  const handle = await input.elementHandle();
  expect(handle).not.toBeNull();
  const pick = (value: string) =>
    handle!.evaluate((node: HTMLInputElement, next: string) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(node, next);
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  await pick("#000000");
  await expect.poll(background).toBe("#000000");
  expect(await handle!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(row.locator(".v2-swatch-empty")).toHaveCount(0);
  await expect(row.locator(".v2-hex")).toHaveValue("#000000");
  await pick("#123456");
  await expect.poll(background).toBe("#123456");
  expect(await handle!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(row.locator(".v2-hex")).toHaveValue("#123456");
});

test("unset outline colour uses its own catalog text", async ({ page }) => {
  await openScreensDesign(page);
  await openAllSettingsFor(page, "game.hotspots.overlay");
  await page.getByTestId("all-settings-search").fill("hotspots.highlight.outline");
  const row = page.locator('.v2-all-settings [data-setting-path="hotspots.highlight.outline"]');
  await expect(row.locator(".v2-swatch-empty")).toContainText("The usual outline");
});

test("opening the inactive block manually does not jump back to the focused row", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "theme_invalid", field: "hotspots.progress.background", severity: "warning", message: "probe" });
  });
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect(page.locator('.v2-all-settings [data-setting-path="hotspots.progress.background"]')).toHaveClass(/issue-focus/);
  const list = page.locator(".v2-all-list");
  const before = await list.evaluate((node) => node.scrollTop);
  const block = page.getByTestId("all-settings-inactive");
  await block.locator("summary").click();
  await expect(block).toHaveAttribute("open", "");
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const after = await list.evaluate((node) => node.scrollTop);
  expect(Math.abs(after - before)).toBeLessThan(2);
});

test("Problems focus on an inactive setting opens the block and focuses its first control", async ({ page }) => {
  await openScreensDesign(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().focusIssue({ kind: "theme_invalid", field: "hotspots.hint_button.style.hover.color", severity: "warning", message: "probe" });
  });
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  const block = page.getByTestId("all-settings-inactive");
  await expect(block).toHaveAttribute("open", "");
  const row = page.locator('.v2-all-settings [data-setting-path="hotspots.hint_button.style.hover.color"]');
  await expect(row).toBeVisible();
  await expect(row).toHaveClass(/issue-focus/);
  await expect.poll(async () =>
    row.evaluate((element) => {
      const control = element.querySelector<HTMLElement>(
        "input:not([type=checkbox]):not(:disabled), select:not(:disabled), textarea:not(:disabled), input:not(:disabled), button:not(:disabled)",
      );
      return Boolean(control && document.activeElement === control);
    }),
  ).toBe(true);
  const focusedPath = await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-setting-path]")?.dataset.settingPath ?? null,
  );
  expect(focusedPath).toBe("hotspots.hint_button.style.hover.color");
});

test("the selected screen card stays visible when All settings opens at 1280", async ({ page }) => {
  await openScreensDesign(page);
  await page.getByTestId("strip-card-backlog").click();
  await expect(page.getByTestId("strip-card-backlog")).toHaveClass(/active/);
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('[data-testid="strip-card-backlog"]')!;
        const scroller = card.closest<HTMLElement>(".v2-strip-cards")!;
        const a = card.getBoundingClientRect();
        const b = scroller.getBoundingClientRect();
        return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
      }),
    )
    .toBe(true);
});
