import { expect, test, type Page } from "@playwright/test";

async function openGame(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  await page.getByLabel("Screen", { exact: true }).selectOption("game");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("overlay has no box");
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByTestId("visual-popover")).toBeVisible();
  return overlay;
}

function theme(page: Page) {
  return page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { theme: Record<string, any> } } } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.theme;
  });
}

test("inspector: selecting the dialogue box, changing and undoing a main setting", async ({ page }) => {
  await openGame(page);
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toBeVisible();
  await expect(inspector).toHaveAttribute("data-owner", "game.dialogue.box");
  await expect(inspector).toContainText("Changes every scene");
  const width = inspector.getByTestId("inspector-setting-dialogue.box.layout.width");
  await expect(width).toBeVisible();
  const input = width.locator('input[type="number"]').first();
  const original = (await theme(page)).dialogue?.box?.layout?.width ?? null;
  await input.fill("640");
  await input.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue.box.layout.width).toBe(640);
  await expect(width).toHaveClass(/changed/);
  await page.getByTestId("history-undo").click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.width ?? null).toBe(original);
});

test("all settings opens beside the stage with every listed setting and search", async ({ page }) => {
  await openGame(page);
  await page.getByTestId("open-all-settings").click();
  const panel = page.getByTestId("v2-all-settings");
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(320);
  const search = page.getByTestId("all-settings-search");
  await search.fill("margin");
  const margin = page.getByTestId("all-setting-dialogue.box.padding.left");
  await expect(margin).toBeVisible();
  await expect(margin.locator(".v2-all-owner")).toContainText("Dialogue window");
  await search.fill("see-through");
  await expect(panel.locator(".v2-setting-row").first()).toBeVisible();
  await search.fill("zzzz-no-such-setting");
  await expect(page.getByTestId("all-settings-empty")).toBeVisible();
});

test("show it with switches the in-game state from the strip", async ({ page }) => {
  await openGame(page);
  const withBox = page.getByTestId("show-it-with");
  await expect(withBox).toContainText("Show it with");
  await page.getByTestId("show-with-choice").click();
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-state", "choice");
  await page.getByTestId("show-with-end").click();
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-state", "end");
});

test("add element has no unsupported rows and styles try-on still previews without writing", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("palette-unsupported")).toHaveCount(0);
  await expect(page.getByTestId("add-element-palette")).not.toContainText("Not supported yet");
  await page.getByRole("button", { name: "Styles", exact: true }).click();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  const before = await frame.getAttribute("src");
  await page.getByTestId("style-card-warm_ink").locator("button.style-card-main").hover();
  await expect.poll(() => frame.getAttribute("src")).not.toBe(before);
  await page.mouse.move(5, 5);
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color ?? null).not.toBe("#00ff00");
});
