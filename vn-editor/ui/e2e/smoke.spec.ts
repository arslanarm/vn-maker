import { expect, test } from "@playwright/test";

test("open the demo, see scenes, save", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "VN-Maker" })).toBeVisible();
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Rooftop/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Hallway/ })).toBeVisible();

  await page.getByRole("button", { name: /Rooftop/ }).click();
  const title = page.getByLabel("Scene title");
  await expect(title).toHaveValue("Rooftop");

  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await page.keyboard.press("Control+s");
  await expect(save).toBeDisabled();

  await title.fill("Rooftop revised");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByRole("status")).toContainText("Saved");
  await expect(save).toBeDisabled();
});

test("scene editor: edit a line, add a choice option, delete a step, flag and save", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: /Rooftop/ }).click();

  // Add a dialogue line and edit its text.
  await page.getByRole("button", { name: "Add step" }).click();
  const text = page.getByLabel("Text");
  await text.fill("An edited line");
  await expect(text).toHaveValue("An edited line");

  // Add a choice option (the demo rooftop already ends with a choice).
  const optionButtons = page.getByRole("button", { name: "+ Option" });
  await optionButtons.first().click();
  await expect(page.getByText("Option 3", { exact: true })).toBeVisible();

  // Delete the added step via its list button.
  await page.locator('.step-buttons button[title="Delete"]').last().click();

  // A new scene is unreachable, so Problems must update after debounce.
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByText(/cannot be reached/i)).toBeVisible();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved");
});

test("theme tab and mock preview bridge: ended, stuck and error", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Theme", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Theme" })).toBeVisible();
  const color = page.locator('.theme-forms input[type="color"]').first();
  await color.fill("#ff0000");
  await expect(page.getByText("Live preview")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved");

  await page.getByRole("button", { name: "Play from here" }).click();
  await expect(page.getByRole("dialog", { name: "Mock preview" })).toBeVisible();
  await expect(page.locator('iframe[title="Mock player"]')).toHaveAttribute(
    "src",
    /\/mock-player\/index\.html\?scene=/,
  );
  const player = page.frameLocator('iframe[title="Mock player"]');
  await expect(player.getByText(/Scene:/)).toBeVisible();
  await player.getByRole("button", { name: "Play to end" }).click();
  await expect(page.getByRole("heading", { name: "The End" })).toBeVisible();
  await player.getByRole("button", { name: "Force stuck" }).click();
  await page.getByRole("button", { name: "Open Problems" }).click();
  await expect(page.getByText(/got stuck in scene/i)).toBeVisible();
  await player.getByRole("button", { name: "Unknown scene" }).click();
  await expect(page.getByRole("alert")).toContainText(/Could not start the story/);
  await page.getByRole("button", { name: "Close preview" }).click();
  // ProblemsPanel's Runtime tab reads the separate runtimeIssues list.
  await page.locator(".problems-tabs").getByRole("button", { name: /^Runtime/ }).click();
  await expect(page.getByText(/got stuck in scene/i)).toBeVisible();
});
