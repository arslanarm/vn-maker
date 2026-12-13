import { expect, test } from "@playwright/test";

test("open the demo, see scenes, save", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "VN-Maker" })).toBeVisible();
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Rooftop/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Hallway/ })).toBeVisible();

  await page.getByRole("button", { name: /Rooftop/ }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Rooftop");

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved");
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
