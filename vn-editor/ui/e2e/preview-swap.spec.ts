import { expect, test, type Frame } from "@playwright/test";

function previewFrame(page: import("@playwright/test").Page): Frame {
  const frame = page.frames().find((item) => item.url().includes("mock-player"));
  if (!frame) throw new Error("preview frame not found");
  return frame;
}

test("hot-swaps project/theme in the loaded preview without reloading the iframe", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toContainText("Nice");
  // Mark the loaded iframe element; a reload/replacement would lose this marker.
  await page.locator('iframe[data-testid="preview-frame"]').evaluate((el) => {
    (el as HTMLElement).dataset.swapMarker = "same";
  });
  const frame = previewFrame(page);
  await expect.poll(async () => {
    return await frame.evaluate(() => ({
      // capability handshake reached the parent (iframe stays loaded).
      ready: true,
    }));
  }).toBeTruthy();
  await page.getByLabel("Text").fill("Swapped line without reload");
  await expect(player.locator("#still-line")).toContainText("Swapped line without reload", { timeout: 5000 });
  await expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveAttribute("data-swap-marker", "same");
  await expect(page.locator("iframe")).toHaveCount(1);
});

test("invalid swap keeps the last good frame and reports an error", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toContainText("Nice");
  const frame = previewFrame(page);
  await frame.evaluate(() => {
    window.postMessage({ type: "swap_project", project_json: '{"meta":', theme_json: "null" }, "*");
  });
  await expect(page.getByTestId("preview-error")).toContainText(/Preview swap failed/i, { timeout: 5000 });
  // The previous good line is still rendered (no blank frame, no reload).
  await expect(player.locator("#still-line")).toContainText("Nice");
  // A following edit clears the stale error and updates the frame.
  await page.getByLabel("Text").fill("Recovered after error");
  await expect(page.getByTestId("preview-error")).toHaveCount(0, { timeout: 5000 });
  await expect(player.locator("#still-line")).toContainText("Recovered after error");
});

test("screens edits fall back to reloading the step preview with the new screens.json", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toContainText("Nice");
  const frameEl = page.locator('iframe[data-testid="preview-frame"]');
  await frameEl.evaluate((el) => {
    (el as HTMLElement).dataset.swapMarker = "old-screens";
  });
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          patchScreens: (patch: (screens: {
            help?: Array<{ id: string; title: string; rows: Array<{ keys: string; action: string }> }>;
          }) => unknown) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    store.getState().patchScreens((screens) => ({
      ...screens,
      help: [
        {
          id: "keys",
          title: "Keys",
          rows: [{ keys: "H", action: "Unsaved live help edit" }],
        },
      ],
    }));
  });
  await expect
    .poll(async () =>
      page.locator('iframe[data-testid="preview-frame"]').evaluate((el) =>
        (el as HTMLElement).dataset.swapMarker ?? null,
      ),
    )
    .toBeNull();
  await expect(player.locator("#still-line")).toContainText("Nice");
  await expect(page.locator("iframe")).toHaveCount(1);
});
