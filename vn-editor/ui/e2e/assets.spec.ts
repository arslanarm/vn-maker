import { expect, test } from "@playwright/test";

test("assets: import, use in a character, and refuse deleting a referenced file", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Assets", exact: true }).click();
  await page.getByRole("button", { name: "Import…" }).click();
  await page.getByLabel("Files").setInputFiles({
    name: "e2e.png",
    mimeType: "image/png",
    buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.locator(".asset-card", { hasText: "e2e" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("New expression name").fill("logo");
  await page.getByRole("button", { name: "Choose New expression image" }).click();
  await page.getByRole("option", { name: "e2e.png" }).dblclick();
  await page.getByRole("button", { name: "Add expression" }).click();
  await expect(page.locator(".sprite-preview")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Assets", exact: true }).click();
  const card = page.locator(".asset-card", { hasText: "e2e" });
  await card.getByRole("button", { name: "Delete" }).click();
  await expect(card.getByText("Used by:")).toBeVisible();
  await expect(card.getByText(/character/)).toBeVisible();
  await expect(card.getByRole("button", { name: "Delete anyway" })).toBeVisible();
});
