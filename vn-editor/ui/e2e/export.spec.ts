import { expect, test } from "@playwright/test";

test("export dialog lists targets, streams progress and reports success", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Export" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /web/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /Linux/ })).toBeDisabled();

  await page.getByLabel("Output folder").fill("/mock/exports");
  await page.getByRole("button", { name: "Export for browser" }).click();

  await expect(page.getByLabel("Export progress")).toContainText("Validating the story");
  await expect(page.locator(".export-result[role=\"status\"]")).toContainText("Export finished");
  await expect(page.locator(".export-result[role=\"status\"]")).toContainText("web");
  await expect(page.getByRole("button", { name: "Open folder" })).toBeVisible();
});
