import { expect, test } from "@playwright/test";

type DesignState = {
  dirty: boolean;
  openPath: (path: string) => Promise<void>;
  snapshot: { theme: any };
};

async function pickImage(page: import("@playwright/test").Page, selector: string) {
  const field = page.locator(selector).first();
  await field.locator("button.small").first().click();
  await page.locator(".asset-picker-tile", { hasText: "theme_panel" }).first().click();
  await page.getByRole("button", { name: "Use selected" }).click();
}

test("Screens Design blocks: ADV + drawer, disabled button art, decoration, save/reopen and invalid asset", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  const frame = page.locator('iframe[title="player-preview"]');

  // Button variant + explicit disabled state via the state switcher.
  const titleButton = page.locator('[data-design-block="button-style"][data-theme-path="title.button"]');
  await expect(titleButton).toBeVisible();
  await titleButton.getByRole("tab", { name: "Disabled" }).click();
  await titleButton.locator('label.theme-field', { hasText: "Flat colour" }).locator('input[type="color"]').fill("#ff00aa");
  await expect(titleButton.locator('[data-implicit-disabled="1"]')).toHaveCount(0);

  // Title decoration add/remove/reorder controls and an invalid image asset.
  const decorations = page.locator('[data-design-block="decorations"][data-theme-path="title.decorations"]');
  await expect(decorations).toBeVisible();
  await decorations.getByRole("button", { name: "Add decoration" }).click();
  const deco = decorations.locator('[data-decoration-index="0"]');
  await expect(deco).toBeVisible();

  // ADV dialogue and drawer quick bar; preview switches to In-game and shows drawer.
  await page.locator('[data-theme-path="dialogue.mode"] select').selectOption("adv");
  await page.locator('[data-theme-path="quick_bar.mode"] select').selectOption("drawer");
  await page.getByLabel("Screen", { exact: true }).selectOption("game");
  await expect(frame).toHaveAttribute("src", /screen=game/);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");

  await deco.locator('select').first().selectOption("center_left");
  const chrome = page.locator('[data-design-block="chrome-options"]').first();
  await chrome.getByRole("button", { name: /Add watermark/ }).click();
  await expect(page.locator('[data-theme-path="menus.chrome.watermark.image"]').first()).toBeVisible();
  await chrome.getByRole("button", { name: /Add close button/ }).click();
  await expect(page.locator('[data-theme-path="menus.chrome.close_button.icon"]').first()).toBeVisible();
  await expect(page.locator('[data-design-block="button-style"][data-theme-path="menus.chrome.close_button.style"]').first()).toBeVisible();
  await pickImage(page, '[data-theme-path^="extras.divider.image"]');
  await pickImage(page, '[data-theme-path="quick_bar.drawer.frame.image"]');
  // The decoration image picker only offers existing assets; inject a missing
  // path so the inline missing-asset issue is still exercised.
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { theme: any }; updateTheme: (theme: any) => void } } }).__VN_EDITOR_STORE__;
    const state = store.getState();
    const theme = structuredClone(state.snapshot.theme);
    theme.title.decorations[0].image = "assets/images/missing-deco.png";
    state.updateTheme(theme);
  });
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { validateNow: () => Promise<void> } } }).__VN_EDITOR_STORE__;
    await store.getState().validateNow();
  });
  await expect(page.locator('[data-design-block="decorations"][data-theme-path="title.decorations"] .theme-issue')).toContainText("theme image or sound is missing");
  const reported = await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { issues: Array<{ kind: string; field?: string; message: string }> } } } }).__VN_EDITOR_STORE__.getState().snapshot.issues.filter((i) => i.kind === "theme_missing_asset"));
  expect(reported.some((i) => i.field === "title.decorations[0].image" && i.message.includes("missing-deco.png"))).toBe(true);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } }).__VN_EDITOR_STORE__;
        return store.getState().dirty;
      }),
    )
    .toBe(false);

  const saved = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.theme;
  });
  expect(saved.title.button.disabled.color).toBe("#ff00aa");
  expect(saved.title.decorations?.length).toBeGreaterThanOrEqual(1);
  expect(saved.title.decorations[0].anchor).toBe("center_left");
  expect(saved.dialogue.mode).toBe("adv");
  expect(saved.quick_bar.mode).toBe("drawer");
  expect(saved.extras.divider.image).toBe("assets/images/theme_panel.png");
  expect(saved.quick_bar.drawer.frame.image).toBe("assets/images/theme_panel.png");

  // Reopen: the edits survive and missing decoration image is reported inline.
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } }).__VN_EDITOR_STORE__;
    await store.getState().openPath("demo");
  });
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("open-legacy-fields").click();
  await expect(page.locator('[data-design-block="button-style"][data-theme-path="title.button"]')).toBeVisible();
  await expect(page.locator('[data-theme-path="dialogue.mode"] select')).toHaveValue("adv");
  await expect(page.locator('[data-theme-path="quick_bar.mode"] select')).toHaveValue("drawer");
  await expect(page.locator('[data-design-block="decorations"][data-theme-path="title.decorations"] [data-decoration-index="0"]')).toBeVisible();
  await expect(page.locator('[data-design-block="decorations"][data-theme-path="title.decorations"] select').first()).toHaveValue("center_left");
  await expect(page.locator('[data-theme-path="extras.divider.image"]')).toBeVisible();
  await expect(page.locator('[data-theme-path="quick_bar.drawer.frame.image"]')).toBeVisible();
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { validateNow: () => Promise<void> } } }).__VN_EDITOR_STORE__;
    await store.getState().validateNow();
  });
  await expect(page.locator('[data-design-block="decorations"][data-theme-path="title.decorations"] .theme-issue')).toContainText("theme image or sound is missing");

});
