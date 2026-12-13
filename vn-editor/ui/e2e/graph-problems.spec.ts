import { expect, test } from "@playwright/test";

test("branching graph: nodes, choice labels, node click selects the scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Branching graph" }).click();

  await expect(page.getByTestId("scene-node-rooftop")).toBeVisible();
  await expect(page.getByTestId("scene-node-hallway")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  await expect(
    page.locator(".react-flow__edge-text").filter({ hasText: "Say hello" }),
  ).toHaveCount(1);

  await page.getByTestId("scene-node-hallway").click();
  await page.getByRole("button", { name: "Scene editor" }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Hallway");
});

test("problems: filter tabs and jump-to-scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "+ Scene" }).click();

  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();
  const tabs = page.locator(".problems-tabs");
  await expect(tabs.getByRole("button", { name: /^All/ })).toBeVisible();
  await expect(tabs.getByRole("button", { name: /^Story/ })).toBeVisible();
  await expect(tabs.getByRole("button", { name: /^Theme/ })).toBeVisible();
  await expect(tabs.getByRole("button", { name: /^Runtime/ })).toBeVisible();

  const unreachable = page.locator(".issue-row", { hasText: /cannot be reached/i }).first();
  await expect(unreachable).toBeVisible();
  await unreachable.click();

  // Jumped back to the scene editor on the unreachable scene.
  await expect(page.getByLabel("Scene title")).toHaveValue("New Scene");
});
