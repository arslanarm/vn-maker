import { expect, test, type Page } from "@playwright/test";
import { everyStep, showMoments } from "./v2";

const strip = (page: Page) => page.getByTestId("moment-strip");

test("the strip mode is explicit and the helpers retry a swallowed toggle click", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();

  await expect(strip(page)).toHaveAttribute("data-strip-mode", "moments");
  // Repeating a mode change is idempotent: already there means no click.
  await showMoments(page);
  await expect(strip(page)).toHaveAttribute("data-strip-mode", "moments");

  // Lose the first click as a capture listener: the helper must see the mode
  // did not change, click again, and converge.
  await page.evaluate(() => {
    const button = document.querySelector('[data-testid="strip-mode-toggle"]')!;
    button.addEventListener("click", (event) => event.stopImmediatePropagation(), { capture: true, once: true });
  });
  await everyStep(page);
  await expect(strip(page)).toHaveAttribute("data-strip-mode", "steps");
  await expect(page.getByTestId("strip-steps")).toBeVisible();

  await page.evaluate(() => {
    const button = document.querySelector('[data-testid="strip-mode-toggle"]')!;
    button.addEventListener("click", (event) => event.stopImmediatePropagation(), { capture: true, once: true });
  });
  await showMoments(page);
  await expect(strip(page)).toHaveAttribute("data-strip-mode", "moments");
  await expect(page.getByTestId("strip-moments")).toBeVisible();
});
