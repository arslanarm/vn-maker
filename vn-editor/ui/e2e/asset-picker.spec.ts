import { expect, test } from "@playwright/test";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

test("asset picker searches, previews and imports a background", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.getByRole("button", { name: /Rooftop/ }).click();

  await page.getByRole("button", { name: "Choose Background image" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose image" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Search assets").fill("bg_rooftop");
  await expect(dialog.getByRole("option", { name: /bg_rooftop\.png/ })).toBeVisible();
  await dialog.getByRole("option", { name: /bg_rooftop\.png/ }).dblclick();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-issue-field="asset"]')).toContainText("bg_rooftop.png");
  await expect(page.locator('[data-issue-field="asset"] img')).toBeVisible();

  await page.getByRole("button", { name: "Choose Background image" }).click();
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Import…" }).click();
  await (await chooser).setFiles({
    name: "picked.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(dialog.getByRole("option", { name: "picked.png" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator('[data-issue-field="asset"]')).toContainText("picked.png");
});
