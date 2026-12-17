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

test("dialogue box popover: live colour, undo, reset, all settings and validation", async ({ page }) => {
  const overlay = await openPreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.click(box.x, box.y);
  const popover = page.getByTestId("visual-popover");
  await expect(popover).toBeVisible();
  await expect(popover).toContainText("Dialogue box");
  await expect(page.getByTestId("visual-shared-note")).toHaveCount(0);
  const popupBox = await popover.boundingBox();
  const selectedBox = await page.getByTestId("visual-outline-selected").boundingBox();
  if (!popupBox || !selectedBox) throw new Error("popover or selected outline has no box");
  expect(overlaps(popupBox, selectedBox)).toBe(false);
  const colorField = popover.locator('[data-visual-field="dialogue.box.color"]');
  await expect(colorField).toBeVisible();
  const hex = colorField.locator("input.hex");
  const frame = page.locator('iframe[title="player-preview"]');
  const frameBox = await frame.boundingBox();
  if (!frameBox) throw new Error("preview iframe has no box");
  expect(overlaps(popupBox, frameBox)).toBe(false);

  const beforeSrc = await frame.getAttribute("src");
  const originalColor = (await theme(page)).dialogue?.box?.color;
  await hex.fill("#ff00aa");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe("#ff00aa");
  await expect.poll(async () => await frame.getAttribute("src")).not.toBe(beforeSrc);
  await expect(hex).toHaveValue("#ff00aa");

  // Invalid text is kept (not dropped) and reported inline.
  await hex.fill("not-a-colour");
  await expect(hex).toHaveValue("not-a-colour");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe("not-a-colour");
  await expect(popover.locator(".theme-issue").first()).toBeVisible();
  await hex.fill("#ff00aa");
  await expect(pollTheme(page, "dialogue.box.color")).resolves.toBe("#ff00aa");

  // One undo restores the pre-change colour and preview.
  const changedSrc = await frame.getAttribute("src");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe(originalColor);
  await expect.poll(async () => await frame.getAttribute("src")).not.toBe(changedSrc);
  await expect(hex).not.toHaveValue("#ff00aa");

  // Change again, then Reset removes the popover field as one step.
  await hex.fill("#00cc88");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe("#00cc88");
  await page.getByTestId("visual-reset").click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBeUndefined();
  await expect(page.getByTestId("visual-reset")).toBeDisabled();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe("#00cc88");
  await page.getByTestId("visual-reset").click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBeUndefined();

  // All settings closes the popover and opens the catalog beside the stage.
  await page.getByTestId("visual-all-settings").click();
  await expect(popover).toHaveCount(0);
  await expect(page.getByTestId("v2-all-settings")).toBeVisible();
  await expect(page.getByTestId("all-setting-dialogue.box.color")).toBeVisible();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
});

async function pollTheme(page: Page, path: string): Promise<unknown> {
  const root = await theme(page);
  return path.split(".").reduce<any>((value, key) => value?.[key], root);
}

test("choice popover shows the shared-style note; Esc closes and returns focus", async ({ page }) => {
  const overlay = await openPreview(page);
  await page.getByTestId("strip-card-game").click();
  await page.getByTestId("show-with-choice").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const point = await pointOn(overlay, 0.5, 0.38);
  await page.mouse.click(point.x, point.y);
  const popover = page.getByTestId("visual-popover");
  await expect(popover).toBeVisible();
  await expect(page.getByTestId("visual-shared-note")).toHaveText("This style is shared by all 2 items");
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.locator('[data-visual-field="choices.button.normal.color"] .visual-popover-label')).toHaveText("Цвет кнопки");
  await expect(page.locator('[data-visual-field="choices.button.text.color"] .visual-popover-label')).toHaveText("Цвет текста");
  await expect(page.getByTestId("visual-shared-note")).toHaveText("Этот стиль общий для всех: 2 элемента");
  const choicePopup = await popover.boundingBox();
  const choiceSelected = await page.getByTestId("visual-outline-selected").boundingBox();
  if (!choicePopup || !choiceSelected) throw new Error("choice popover or outline has no box");
  expect(overlaps(choicePopup, choiceSelected)).toBe(false);
  await expect(popover.locator('[data-visual-field="choices.button.normal.color"]')).toBeVisible();
  await expect(popover).not.toContainText("choices.position");

  // Focus stays inside the popover while tabbing.
  await popover.locator("input, select, button").first().focus();
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press("Tab");
    const inside = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[data-testid="visual-popover"]')),
    );
    expect(inside).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.choices");
  await expect(overlay).toBeFocused();
});

test("Esc in popover releases the history group so a later form edit undoes separately", async ({ page }) => {
  const overlay = await openPreview(page);
  await page.getByTestId("strip-card-game").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const point = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.click(point.x, point.y);
  const popover = page.getByTestId("visual-popover");
  await expect(popover).toBeVisible();
  const originalColor = (await theme(page)).dialogue?.box?.color;
  const popHex = popover.locator('[data-visual-field="dialogue.box.color"] input.hex');
  await popHex.focus();
  await popHex.fill("#aa1122");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe("#aa1122");

  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(overlay).toBeFocused();

  const height = page.getByTestId("inspector-setting-dialogue.box.layout.height").locator('input[type="number"]').first();
  const beforeHeight = (await theme(page)).dialogue?.box?.layout?.height ?? 250;
  await height.fill("600");
  await height.press("Tab");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.height).toBe(600);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe("#aa1122");
  await expect.poll(async () => (await theme(page)).dialogue?.box?.layout?.height ?? 250).toBe(beforeHeight);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await theme(page)).dialogue?.box?.color).toBe(originalColor);
});

test("form focus finds Options tabs and a save card without missing anchors", async ({ page }) => {
  const overlay = await openPreview(page);
  await page.getByTestId("strip-card-settings").click();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const tabsPoint = await pointOn(overlay, 0.5, 0.19);
  await page.mouse.click(tabsPoint.x, tabsPoint.y);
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
