import { expect, test, type Page } from "@playwright/test";

async function openThemePreview(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("visual-edit-toggle").click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  return overlay;
}

async function pointOn(overlay: ReturnType<Page["getByTestId"]>, fx: number, fy: number) {
  const box = await overlay.boundingBox();
  if (!box) throw new Error("visual overlay has no box");
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

test("title preview: hover, select, form highlight, reverse highlight and Esc", async ({ page }) => {
  const overlay = await openThemePreview(page);

  const background = await pointOn(overlay, 0.05, 0.9);
  await page.mouse.move(background.x, background.y);
  const hover = page.getByTestId("visual-outline-hover");
  await expect(hover).toHaveAttribute("data-visual-element-id", "title.background");
  await expect(page.getByTestId("visual-outline-hover-label")).toHaveText("Background");

  await page.mouse.click(background.x, background.y);
  const selected = page.getByTestId("visual-outline-selected");
  await expect(selected).toHaveAttribute("data-visual-element-id", "title.background");
  await expect(page.locator(".theme-forms .issue-focus")).toHaveCount(1);
  await expect(page.locator('[data-theme-path="title.background"]')).toBeVisible();
  const history = await page.evaluate(() => {
    const state = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { dirty: boolean; canUndo: boolean } };
    }).__VN_EDITOR_STORE__.getState();
    return { dirty: state.dirty, canUndo: state.canUndo };
  });
  expect(history).toEqual({ dirty: false, canUndo: false });

  await page.mouse.move(background.x, background.y);
  await page.locator('[data-theme-path="title.background_color"] input').first().focus();
  const reverse = page.getByTestId("visual-outline-reverse");
  await expect(reverse).toHaveAttribute("data-visual-element-id", "title.background");
  await expect(page.getByTestId("visual-outline-reverse-label")).toHaveText("Background");

  await overlay.focus();
  await page.keyboard.press("Escape");
  await expect(selected).toHaveCount(0);
  await expect(page.getByTestId("visual-outline-hover")).toHaveCount(0);

  await overlay.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "title.background",
  );
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "title.logo",
  );
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute(
    "data-visual-element-id",
    "title.logo",
  );
});

test("game preview: dialogue box selection and reverse lookup", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByLabel("Screen", { exact: true }).selectOption("game");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");

  const point = await pointOn(overlay, 0.95, 0.8);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "game.dialogue.box",
  );
  await expect(page.getByTestId("visual-outline-hover-label")).toHaveText("Dialogue box");
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute(
    "data-visual-element-id",
    "game.dialogue.box",
  );
  await expect(page.locator('.theme-forms [data-theme-path="dialogue.box"]').first()).toBeVisible();
  await expect(page.locator(".theme-forms .issue-focus")).toHaveCount(1);

  await page.locator('[data-theme-path="dialogue.box"] input').first().focus();
  await expect(page.getByTestId("visual-outline-reverse")).toHaveAttribute(
    "data-visual-element-id",
    "game.dialogue.box",
  );
});

test("settings preview: heading selection and reverse lookup", async ({ page }) => {
  const overlay = await openThemePreview(page);
  await page.getByLabel("Screen", { exact: true }).selectOption("settings");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");

  const point = await pointOn(overlay, 0.5, 0.08);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "menus.heading",
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute(
    "data-visual-element-id",
    "menus.heading",
  );
  await expect(page.locator('.theme-forms [data-theme-path="menus.heading.color"]')).toBeVisible();
  await expect(page.locator(".theme-forms .issue-focus")).toHaveCount(1);

  await page.locator('[data-theme-path="menus.heading.color"] input').first().focus();
  await expect(page.getByTestId("visual-outline-reverse")).toHaveAttribute(
    "data-visual-element-id",
    "menus.heading",
  );
});

test("step preview: selection switches to the form and highlights it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByTestId("visual-edit-toggle").click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("visual overlay has no box");
  await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "game.dialogue.box",
  );
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByRole("heading", { name: "Screens" })).toBeVisible();
  await expect(page.locator('.theme-forms [data-theme-path="dialogue.box"]').first()).toBeVisible();
  await expect(page.locator(".theme-forms .issue-focus")).toHaveCount(1);
});

test("step preview choice: hover and click select the choices block", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: /Talking with Anna/ }).click();
  await page.locator(".steps .step", { hasText: "? 2 options" }).click();
  await page.getByTestId("visual-edit-toggle").click();
  const overlay = page.getByTestId("visual-overlay");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const point = await pointOn(overlay, 0.5, 0.45);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "game.choice.0",
  );
  await expect(page.getByTestId("visual-outline-hover-label")).toHaveText("Choices");
  await page.mouse.click(point.x, point.y);
  await expect(page.locator(".theme-forms .issue-focus")).toHaveCount(1);
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.locator(".steps .step", { hasText: "? 2 options" }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute(
    "data-visual-element-id",
    "game.choice.0",
  );
});

test("title subtitle selection stays visible while the form is highlighted", async ({ page }) => {
  const overlay = await openThemePreview(page);
  const point = await pointOn(overlay, 0.5, 0.36);
  await page.mouse.move(point.x, point.y);
  await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute(
    "data-visual-element-id",
    "title.subtitle",
  );
  await page.mouse.click(point.x, point.y);
  const selected = page.getByTestId("visual-outline-selected");
  await expect(selected).toHaveAttribute("data-visual-element-id", "title.subtitle");
  await expect(page.locator(".theme-forms .issue-focus")).toHaveCount(1);
  await expect(page.locator('.theme-forms [data-theme-path^="title.subtitle_text"]').first()).toBeVisible();
  await expect(selected).toHaveAttribute("data-visual-element-id", "title.subtitle");
  await expect(selected).toBeVisible();
});
