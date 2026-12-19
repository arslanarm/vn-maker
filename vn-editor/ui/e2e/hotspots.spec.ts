import { expect, test } from "@playwright/test";
import { addStep, panel } from "./v2";

test("hotspots step: required/goto, preview overlay, views/nav and graph edge", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  const form = panel(page).locator(".hotspots-form");
  await form.getByRole("radio", { name: "All required hotspots" }).click();
  await panel(page).getByTestId("add-hotspot-hotspots").click();
  const item = panel(page).getByTestId("hotspot-fields");
  await item.getByRole("switch", { name: "Required" }).click();
  await item.getByLabel("On activation").selectOption("goto");
  const target = item.getByLabel("Target scene");
  await target.selectOption("hallway");

  // R8: the stage draws its zones over the picture; "Show as player sees"
  // takes them away so the player's own hotspot can be clicked.
  await page.getByTestId("hotspot-tool-player").click();
  await expect(page.getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "true");
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  const hotspot = player.locator('[data-hotspot="hotspot_1"]');
  await expect(hotspot).toBeVisible({ timeout: 5000 });
  await hotspot.click();
  await expect(hotspot).toHaveClass(/visited/);

  // Switch to views, add view, link nav, add camera substep in examine.
  await form.getByRole("button", { name: "Multiple views…" }).click();
  await panel(page).getByTestId("add-hotspot-view").click();
  await expect(panel(page).getByTestId("hotspot-view-1")).toBeVisible();
  const view1 = panel(page).getByTestId("hotspot-view-0");
  await view1.getByLabel(/Navigation links Right/).selectOption("view_2");
  await view1.getByTestId("add-hotspot-views[0].hotspots").click();
  // The new zone is chosen: its fields follow the zone cards.
  await expect(view1.getByTestId("hotspot-views[0].hotspots[1]")).toHaveClass(/selected/);
  const second = panel(page).getByTestId("hotspot-fields");
  await expect(second).toHaveAttribute("data-zone", "views[0].hotspots[1]");
  await second.getByLabel("On activation").selectOption("examine");
  await second.getByRole("button", { name: "+ Substep" }).click();
  await expect(second.locator(".hotspot-substep")).toBeVisible();

  // Graph shows hotspot goto edge.
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.locator('[data-testid^="edge-label-"]').filter({ hasText: /hotspot_1|Open/ }).first()).toBeVisible();
});
