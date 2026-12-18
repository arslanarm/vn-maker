import { expect, test, type Page } from "@playwright/test";
import { openAllSettingsFor, searchAllSettings } from "./design";

type DesignState = {
  dirty: boolean;
  openPath: (path: string) => Promise<void>;
  snapshot: { theme: any };
};

async function pickImage(page: Page, row: ReturnType<Page["getByTestId"]>) {
  await row.getByRole("button", { name: /^Choose / }).first().click();
  await page.locator(".asset-picker-tile", { hasText: "theme_panel" }).first().click();
  await page.getByRole("button", { name: "Use selected" }).click();
}

const decorationIssue = (page: Page) =>
  page.getByTestId("v2-inspector").locator('.error-text[data-theme-issue-field="title.decorations[0].image"]');

test("Screens Design blocks: ADV + drawer, disabled button art, decoration, save/reopen and invalid asset", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  const frame = page.locator('iframe[title="player-preview"]');

  // Title decoration from the palette; its anchor on the inspector's pad.
  await page.getByTestId("palette-add-title_decoration").click();
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "title.decoration.0");
  await inspector.getByRole("button", { name: /\sleft$/ }).first().click();

  // Title buttons: the "Not available" state has its own colour.
  let all = await openAllSettingsFor(page, "title.buttons");
  await all.getByTestId("all-setting-title.button.disabled.color").locator('input[type="color"]').fill("#ff00aa");

  // ADV dialogue and drawer quick bar; preview switches to In-game.
  await page.getByTestId("strip-card-game").click();
  all = await openAllSettingsFor(page, "game.dialogue.box");
  await all.getByTestId("all-setting-dialogue.mode").getByRole("radio", { name: "Full width" }).click();
  all = await openAllSettingsFor(page, "game.quick.inline");
  await all.getByTestId("all-setting-quick_bar.mode").getByRole("radio", { name: "Side menu" }).click();
  await expect(frame).toHaveAttribute("src", /screen=game/);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");

  // Menu chrome: setting a watermark picture or a close-button word adds it
  // (the old forms had "Add watermark" / "Add close button" buttons).
  await page.getByTestId("strip-card-settings").click();
  all = await openAllSettingsFor(page, "menus.chrome.watermark");
  await pickImage(page, all.getByTestId("all-setting-menus.chrome.watermark.image"));
  all = await openAllSettingsFor(page, "menus.chrome.close_button");
  const closeWord = all.getByTestId("all-setting-menus.chrome.close_button.label_key").locator("input").first();
  await closeWord.fill("menu.back");
  await closeWord.press("Tab");
  await expect(all.getByTestId("all-setting-menus.chrome.close_button.style.normal.color")).toBeVisible();
  all = await searchAllSettings(page, "extras.divider.image");
  await pickImage(page, all.getByTestId("all-setting-extras.divider.image"));
  all = await searchAllSettings(page, "quick_bar.drawer.frame.image");
  await pickImage(page, all.getByTestId("all-setting-quick_bar.drawer.frame.image"));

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
  await page.getByTestId("strip-card-title").click();
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId(id: string): void } } }).__VN_EDITOR_STORE__.getState().setVisualSelectedId("title.decoration.0"));
  await expect(decorationIssue(page)).toContainText("theme image or sound is missing");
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
  expect(saved.menus.chrome.watermark.image).toBe("assets/images/theme_panel.png");
  expect(saved.menus.chrome.close_button.label_key).toBe("menu.back");

  // Reopen: the edits survive and missing decoration image is reported inline.
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => DesignState } }).__VN_EDITOR_STORE__;
    await store.getState().openPath("demo");
  });
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  all = await openAllSettingsFor(page, "title.buttons");
  await expect(all.getByTestId("all-setting-title.button.disabled.color").locator('input[type="color"]')).toHaveValue("#ff00aa");
  await page.getByTestId("strip-card-game").click();
  all = await openAllSettingsFor(page, "game.dialogue.box");
  await expect(all.getByTestId("all-setting-dialogue.mode").getByRole("radio", { name: "Full width" })).toHaveAttribute("aria-checked", "true");
  all = await searchAllSettings(page, "quick_bar.mode");
  await expect(all.getByTestId("all-setting-quick_bar.mode").getByRole("radio", { name: "Side menu" })).toHaveAttribute("aria-checked", "true");
  all = await searchAllSettings(page, "extras.divider.image");
  await expect(all.getByTestId("all-setting-extras.divider.image")).toContainText("theme_panel.png");
  all = await searchAllSettings(page, "quick_bar.drawer.frame.image");
  await expect(all.getByTestId("all-setting-quick_bar.drawer.frame.image")).toContainText("theme_panel.png");
  await page.getByTestId("strip-card-title").click();
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId(id: string): void } } }).__VN_EDITOR_STORE__.getState().setVisualSelectedId("title.decoration.0"));
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "title.decoration.0");
  await expect(page.getByTestId("v2-inspector").getByRole("button", { name: /\sleft$/ }).first()).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { validateNow: () => Promise<void> } } }).__VN_EDITOR_STORE__;
    await store.getState().validateNow();
  });
  await expect(decorationIssue(page)).toContainText("theme image or sound is missing");
});
