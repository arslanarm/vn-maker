import { expect, test } from "@playwright/test";

test("scene transition picker drives graph badge, lock and shared fields", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.getByTestId("scene-transitions").locator("summary").click();
  const pickers = page.locator(".scene-transitions .insert-transition");
  await expect(pickers).toHaveCount(2);
  const exit = pickers.nth(1);
  const kind = exit.getByLabel("Transition kind");
  await kind.selectOption("fade");
  await expect(exit.getByLabel("Colour", { exact: true })).toBeVisible();
  await expect(exit.getByLabel("Phase", { exact: true })).toBeVisible();
  await expect(exit.getByLabel("Direction", { exact: true })).toHaveCount(0);
  await kind.selectOption("slide");
  await expect(exit.getByLabel("Direction", { exact: true })).toBeVisible();
  await expect(exit.getByLabel("Colour", { exact: true })).toHaveCount(0);
  await kind.selectOption("zoom");
  await expect(exit.getByLabel("Scale from", { exact: true })).toBeVisible();
  await kind.selectOption("slide");
  await exit.getByLabel("Direction", { exact: true }).selectOption("left");
  await exit.getByLabel("Transition duration (ms)").fill("400");
  await exit.getByLabel("Skippable (click skips)").uncheck();

  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const badge = page.getByTestId("edge-transition-rooftop:choice:0");
  await expect(badge).toBeVisible();
  await expect(badge).toContainText(/Slide/i);
  await expect(badge).toContainText("400 ms");
  await expect(badge.locator(".transition-lock")).toBeVisible();
  await expect(badge).toHaveClass(/locked/);
});

test("insert transition inherits core theme resolve (show none -> none placeholder)", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { updateTheme: (theme: unknown) => void } };
    }).__VN_EDITOR_STORE__;
    store.getState().updateTheme({
      theme_version: 3,
      transitions: {
        color: "#000000",
        show: { kind: "none", duration_ms: 0, easing: "linear", skippable: true, wait: false },
      },
    });
  });
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".add-step select").selectOption("insert_show");
  await page.getByRole("button", { name: "Add step" }).click();
  const editor = page.locator(".inspector .insert-transition").first();
  await editor.getByLabel("Transition kind").selectOption("fade");
  await expect(editor.getByLabel("Transition duration (ms)")).toHaveAttribute("placeholder", "0");
  await expect(editor.getByTestId("transition-inherited")).toContainText(/None/i);

  // Field-wise inheritance: explicit duration works without kind; resetting
  // kind to inherit keeps the configured duration.
  const transitionOf = () =>
    page.evaluate(() => {
      const store = (window as unknown as {
        __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: Array<{ type: string; transition?: unknown }> }> } } } };
      }).__VN_EDITOR_STORE__;
      const steps = store.getState().snapshot.project.scenes.rooftop.steps;
      return steps.find((step) => step.type === "insert_show")?.transition ?? null;
    });
  await editor.getByLabel("Transition kind").selectOption("");
  await editor.getByLabel("Transition duration (ms)").fill("800");
  await expect.poll(transitionOf).toEqual({ duration_ms: 800 });
  await editor.getByLabel("Transition kind").selectOption("fade");
  await expect.poll(transitionOf).toEqual({ kind: "fade", duration_ms: 800 });
  await editor.getByLabel("Transition kind").selectOption("");
  await expect.poll(transitionOf).toEqual({ duration_ms: 800 });
  await editor.getByLabel("Transition duration (ms)").fill("");
  await expect.poll(transitionOf).toBeNull();
});

test("play transition button replays previous settled state into the step", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();
  const button = page.getByTestId("preview-play-transition");
  await expect(button).toBeVisible();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toBeVisible();
  await button.click();
  await expect.poll(async () => button.isDisabled()).toBe(false);
  await expect(player.locator("#still-line")).toBeVisible();
});
