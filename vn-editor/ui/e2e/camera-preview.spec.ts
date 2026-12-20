import { expect, test } from "@playwright/test";
import { addStep, panel, selectStepByText, typeLineOnStage } from "./v2";

test("step preview follows the selected step, edits and camera", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await expect(page.getByTestId("step-preview")).toBeVisible();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-scene")).toHaveAttribute("data-scene", "rooftop");

  // Select a dialogue step and verify its line renders in the preview.
  await selectStepByText(page, "Nice");
  await expect(player.locator("#still-line")).toContainText("Nice");
  await typeLineOnStage(page, "Preview check line");
  await expect(player.locator("#still-line")).toContainText("Preview check line", { timeout: 5000 });

  // Add a camera step, zoom it and verify the mock still applies the camera.
  await addStep(page, "camera");
  const zoomNumber = panel(page).getByTestId("camera-zoom").locator("input.v2-number");
  await zoomNumber.fill("2");
  await zoomNumber.press("Enter");
  // A new camera opens its effect on the stage; close the effect to see the
  // settled moment with the camera in the still preview.
  await panel(page).getByTestId("stage-back").click();
  await expect(player.locator("#still-scene")).toHaveAttribute("data-zoom", "2", { timeout: 5000 });
  await expect(page.getByTestId("preview-play")).toBeVisible();

  // Aspect switcher is available and the stage always stays visible.
  await page.locator('[data-aspect="4:3"]').click();
  await expect(page.locator('[data-aspect="4:3"]')).toHaveClass(/active/);
  await expect(page.getByTestId("preview-frame")).toBeVisible();
});
