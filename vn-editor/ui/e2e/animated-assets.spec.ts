import { expect, test } from "@playwright/test";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEElEQVR4nGP4z8DwHwohFABFzAf5Zsv/OQAAAABJRU5ErkJggg==",
  "base64",
);

test("imports a PNG frame sequence, animates the thumbnail and sets talk", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByTestId("import-animation").click();
  const dialog = page.getByRole("dialog", { name: "Import animation" });
  await dialog.getByLabel("Source").selectOption("sequence");
  await dialog.getByLabel("Animation files").setInputFiles([
    { name: "frame1.png", mimeType: "image/png", buffer: PNG },
    { name: "frame2.png", mimeType: "image/png", buffer: PNG },
  ]);
  await expect(dialog.getByText("2. frame2.png")).toBeVisible();
  await dialog.getByLabel("Animation name").fill("talk_seq");
  await dialog.getByLabel("Mode").selectOption("loop");
  await dialog.getByLabel("Scale").last().fill("0.5");
  await expect(dialog.getByTestId("animation-estimate")).toContainText("2 frames");
  await expect(dialog.getByText(/full-screen background is expensive/i)).toBeVisible();

  await dialog.getByRole("button", { name: "Import animation" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  await expect(page.getByTestId("animation-summary")).toContainText("2 frames");
  await expect(page.getByTestId("animation-summary")).toContainText("loop");

  // Source frames are visible in Assets but hidden from the image picker.
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "BACKGROUND" }).first().click();
  await page.getByRole("button", { name: "Choose Background image" }).click();
  const picker = page.getByRole("dialog", { name: "Choose image" });
  await expect(picker.getByRole("option", { name: /talk_seq\.anim\.json/ })).toBeVisible();
  await expect(picker.getByRole("option", { name: /frame1\.png/ })).toHaveCount(0);
  await picker.getByLabel("Close").click();

  // Animated thumbnail cycles frames (not a single static image).
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Pictures", exact: true }).click();
  const thumb = page.locator('[data-animation-thumb="assets/images/talk_seq.anim.json"]').first();
  await expect(thumb).toBeVisible();
  await expect.poll(async () => Number(await thumb.getAttribute("data-frame-index"))).toBe(1);

  // Set talk for Anna's neutral expression; the picker keeps the value and shows
  // the animated talk preview.
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await page.getByTestId("emotion-neutral").click();
  const talk = page.getByLabel("Talk animation for neutral");
  await talk.selectOption("assets/images/talk_seq.anim.json");
  await expect(talk).toHaveValue("assets/images/talk_seq.anim.json");
  await expect(page.locator('img.talk-preview[data-animation-thumb="assets/images/talk_seq.anim.json"]')).toBeVisible();

  // Preview plays the speaker's talk animation on the sprite while the line is shown.
  await page.getByRole("button", { name: "Scenes", exact: true }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  const talkSprite = player.locator('#still-sprites img[data-talk="true"]');
  await expect(talkSprite).toBeVisible({ timeout: 5000 });
  await expect(talkSprite).toHaveAttribute("data-animation", "true");
});

test("insert_show can bind to a character expression without an asset", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".add-step select").selectOption("insert_show");
  await page.getByRole("button", { name: "Add step" }).click();
  await expect(page.getByRole("button", { name: "Choose Insert image" })).toBeVisible();
  await page.getByTestId("insert-bind-character").check();
  await expect(page.getByRole("button", { name: "Choose Insert image" })).toHaveCount(0);
  await expect(page.locator('.inspector select[data-issue-field="character"]')).toBeVisible();
  await expect(page.locator('.inspector .expression-picker[data-issue-field="expression"]')).toBeVisible();
  const state = await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { steps: Array<Record<string, unknown>> }> } } } };
    }).__VN_EDITOR_STORE__;
    const steps = store.getState().snapshot.project.scenes.rooftop.steps;
    return steps.find((step) => step.type === "insert_show") ?? null;
  });
  expect(state?.character).toBeTruthy();
  expect(state?.expression).toBeTruthy();
  expect(state?.asset ?? null).toBeNull();
});

test("animation import errors show plain text with closed Details folds", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: any }).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    store.setState({ api: { ...api, async animationImport() {
      throw { code: "asset.import.invalid_animation", params: {}, message: "raw animation failure", raw: "frame 3: bad delay" };
    } } });
  });
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByTestId("import-animation").click();
  const dialog = page.getByRole("dialog", { name: "Import animation" });
  await dialog.getByLabel("Source").selectOption("sequence");
  await dialog.getByLabel("Animation files").setInputFiles([
    { name: "frame1.png", mimeType: "image/png", buffer: PNG },
    { name: "frame2.png", mimeType: "image/png", buffer: PNG },
  ]);
  await dialog.getByLabel("Animation name").fill("broken_seq");
  await dialog.getByRole("button", { name: "Import animation" }).click();
  const error = dialog.locator(".error[role=\"alert\"]");
  await expect(error.locator(".error-notice-message")).toContainText("The animation settings or frames aren’t valid");
  await expect(error).not.toContainText("raw animation failure");
  const fold = error.getByTestId("details-fold");
  await expect(fold).not.toHaveAttribute("open", "");
  await fold.locator("summary").click();
  await expect(fold.getByTestId("details-text")).toContainText("code: asset.import.invalid_animation");
  await expect(fold.getByTestId("details-text")).toContainText("raw: frame 3: bad delay");
});
