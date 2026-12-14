import { expect, test } from "@playwright/test";

test("step preview follows the selected step, edits and camera", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.getByRole("button", { name: /Rooftop/ }).click();
  await expect(page.getByTestId("step-preview")).toBeVisible();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-scene")).toHaveAttribute("data-scene", "rooftop");

  // Select a dialogue step and verify its line renders in the preview.
  const steps = page.locator(".steps li button.step");
  const lineStep = steps.filter({ hasText: "Nice" }).first();
  await lineStep.click();
  await expect(player.locator("#still-line")).toContainText("Nice");
  await page.getByLabel("Text").fill("Preview check line");
  await expect(player.locator("#still-line")).toContainText("Preview check line", { timeout: 5000 });

  // Add a camera step, zoom it and verify the mock still applies the camera.
  await page.locator(".add-step select").selectOption("camera");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.locator(".steps li button.step").last().click();
  const zoomNumber = page.locator('.inspector input[type="number"][aria-label="Zoom"]').first();
  await zoomNumber.fill("2");
  await expect(player.locator("#still-scene")).toHaveAttribute("data-zoom", "2", { timeout: 5000 });
  await expect(page.getByTestId("preview-play")).toBeVisible();

  // Aspect switcher and preview toggle are available.
  await page.locator('[data-aspect="4:3"]').click();
  await expect(page.locator('[data-aspect="4:3"]')).toHaveClass(/active/);
  await page.getByTestId("preview-toggle").click();
  await expect(page.getByTestId("preview-frame")).toHaveCount(0);
  await page.getByTestId("preview-toggle").click();
  await expect(page.getByTestId("preview-frame")).toBeVisible();
});
