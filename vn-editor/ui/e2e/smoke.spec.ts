import { expect, test } from "@playwright/test";

test("open the demo, see scenes, save", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "VN-Maker" })).toBeVisible();
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Rooftop/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Hallway/ })).toBeVisible();

  await page.getByRole("button", { name: /Rooftop/ }).click();
  await expect(page.getByRole("heading", { name: "Rooftop" })).toBeVisible();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved");
});
