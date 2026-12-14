import { expect, test } from "@playwright/test";

test("declare a variable, use it in a choice condition and rename it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Project" })).toBeVisible();

  await page.getByRole("button", { name: "+ New variable" }).click();
  const name = page.getByLabel("Variable name variable_1");
  await name.fill("trust");
  await name.blur();
  await expect(page.getByLabel("Variable name trust")).toBeVisible();

  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".add-step select").selectOption("choice");
  await page.getByRole("button", { name: "Add step" }).click();
  const form = page.locator(".inspector div.form").first();
  const option1 = form.locator(".nested-item", { hasText: "Option 1" });
  await option1.getByLabel("Only show when conditions hold").check();
  await option1.getByRole("button", { name: "+ Condition" }).click();
  await option1.locator(".condition-row select").first().selectOption("trust");

  await page.getByRole("button", { name: "Project", exact: true }).click();
  const renamed = page.getByLabel("Variable name trust");
  await renamed.fill("courage");
  await renamed.blur();
  await expect(page.getByLabel("Variable name courage")).toBeVisible();

  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps .step", { hasText: "? 1 option" }).click();
  await expect(
    page.locator(".inspector .condition-row select").first(),
  ).toHaveValue("courage");
  await page.screenshot({
    path: "/home/plony/.swarm/swarm-data/worktrees/urany9dj/dev-ui/screenshots/editor-project-variables.png",
  });
});

test("project validates Save ID and keeps integer defaults integer", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Project", exact: true }).click();

  const saveId = page.locator('input[placeholder="my_visual_novel"]');
  await saveId.fill("My Game");
  await saveId.blur();
  await expect(page.locator(".error-text")).toContainText(/Windows device names/);
  await saveId.fill("my_game_1");
  await saveId.blur();
  await expect(page.locator(".error-text")).toBeHidden();

  await page.getByRole("button", { name: "+ New variable" }).click();
  await page.getByLabel("Variable type variable_1").selectOption("int");
  const defaultValue = page.getByLabel("Variable default variable_1");
  await defaultValue.fill("1.5");
  await expect(defaultValue).toHaveValue("1");
});
