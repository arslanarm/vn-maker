import { expect, test } from "@playwright/test";

test("Design edits do not log React update-while-rendering errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" || text.includes("Cannot update a component")) {
      problems.push(`${message.type()}: ${text}`);
    }
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.locator('[data-theme-path="screen.base_width"]')).toBeVisible();

  await page.locator('[data-theme-path="screen.base_width"] input[type="number"]').fill("1200");
  await page.locator('[data-theme-path="screen.base_height"] input[type="number"]').fill("800");
  await page.locator('[data-theme-path="dialogue.mode"] select').selectOption("adv");
  await page.locator('[data-theme-path="screen.base_width"] input[type="number"]').fill("1280");
  await page.locator(".theme-reset-section").first().click();
  await page.waitForTimeout(400);
  expect(problems).toEqual([]);
});

test("generic theme field shows inline issue, focuses from Problems and clears when fixed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const input = page.locator('[data-theme-path="screen.base_width"] input[type="number"]');
  await expect(input).toHaveValue("1280");

  await input.fill("0");
  const inline = page.locator('[data-theme-issues="screen.base_width"]');
  await expect(inline).toBeVisible({ timeout: 5000 });
  await expect(inline).toContainText(/base_width/);
  await expect(inline).not.toContainText("[object Object]");

  await page.locator(".rail").getByRole("button", { name: /^Problems/ }).click();
  await page.locator(".issue-row", { hasText: "screen.base_width" }).first().click();
  await expect(page.getByRole("heading", { name: "Theme" })).toBeVisible();
  await expect(input).toBeFocused();
  await expect(inline).toBeVisible();

  await input.fill("1280");
  await expect(page.locator('[data-theme-issues="screen.base_width"]')).toHaveCount(0, { timeout: 5000 });
});
