import { expect, test, type Page } from "@playwright/test";

type StoreState = {
  snapshot: { theme: Record<string, any> } | null;
  getState: () => { snapshot: { theme: Record<string, any> } | null; canUndo: boolean };
};

async function openPreview(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  return overlay;
}

function theme(page: Page) {
  return page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: StoreState }).__VN_EDITOR_STORE__;
    return store.getState().snapshot?.theme ?? {};
  });
}

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function pointOn(overlay: ReturnType<Page["getByTestId"]>, fx: number, fy: number) {
  const box = await overlay.boundingBox();
  if (!box) throw new Error("visual overlay has no box");
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

test("dialogue box click opens the inspector without the old blue popover", async ({ page }) => {
  const overlay = await openPreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.click(box.x, box.y);
  await expect(page.getByTestId("visual-popover")).toHaveCount(0);
  const inspector = page.getByTestId("v2-inspector");
  await expect(inspector).toHaveAttribute("data-owner", "game.dialogue.box");
  await expect(inspector).toContainText("Dialogue box");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");

  const frame = page.locator('iframe[title="player-preview"]');
  const beforeSrc = await frame.getAttribute("src");
  const height = inspector.getByTestId("inspector-setting-dialogue.box.layout.height").locator('input[type="number"]').first();
  const before = (await theme(page)).dialogue?.box?.layout?.height ?? 250;
  await height.fill("600");
  await height.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.height).toBe(600);
  await expect.poll(async () => await frame.getAttribute("src")).not.toBe(beforeSrc);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.height ?? 250).toBe(before);

  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect(page.getByTestId("all-setting-dialogue.box.color")).toBeVisible();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
});

test("choice click selects choices in the inspector and never opens the old popover", async ({ page }) => {
  const overlay = await openPreview(page);
  await page.getByTestId("strip-card-game").click();
  await page.getByTestId("show-with-choice").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const point = await pointOn(overlay, 0.5, 0.38);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-popover")).toHaveCount(0);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.choices");
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.choices");
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
});

test("Esc clears the selected element and a later edit undoes as its own step", async ({ page }) => {
  const overlay = await openPreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const point = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-popover")).toHaveCount(0);
  const before = (await theme(page)).dialogue?.box?.layout?.height ?? 250;
  const height = page.getByTestId("inspector-setting-dialogue.box.layout.height").locator('input[type="number"]').first();
  await height.fill("600");
  await height.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.height).toBe(600);

  await overlay.focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("visual-outline-selected")).toHaveCount(0);
  await expect(page.getByTestId("v2-inspector")).toHaveCount(0);
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.height ?? 250).toBe(before);
});

test("form focus finds Options tabs and a save card without missing anchors", async ({ page }) => {
  const overlay = await openPreview(page);
  await page.getByTestId("strip-card-settings").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  // A drawn tab: the tabs are one element.
  const tab = (await page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-el="options.tabs"] [data-mock-item]').first().boundingBox())!;
  await page.mouse.click(tab.x + tab.width / 2, tab.y + tab.height / 2);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "options.tabs");
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "options.tabs");
  await expect(page.getByTestId("inspector-setting-options.tabs.orientation")).toBeVisible();

  await page.getByTestId("strip-card-save").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const cardPoint = await pointOn(overlay, 0.25, 0.3);
  await page.mouse.click(cardPoint.x, cardPoint.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "save.slot.0");
  await expect(page.getByTestId("v2-inspector")).toBeVisible();
  await page.getByTestId("open-all-settings").click();
  await page.getByTestId("all-settings-search").fill("background");
  await expect(page.getByTestId("all-setting-save_slots.card.background")).toBeVisible();
});
